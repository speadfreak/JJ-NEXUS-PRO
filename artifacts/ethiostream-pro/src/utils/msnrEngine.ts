/**
 * Malaysian Support & Resistance (MSNR) engine over real OHLC candles.
 * Detects swing zones, Classic A / Classic V shapes, SBR/RBS flips,
 * fresh vs unfresh levels, and builds the price storyline.
 */

export interface Candle { time: number; open: number; high: number; low: number; close: number; volume: number }

export interface MsnrLevel {
  price: number;
  kind: 'SUPPORT' | 'RESISTANCE' | 'SBR' | 'RBS';
  touches: number;
  fresh: boolean;
  distancePct: number;
  strength: number; // 0-100
}

export interface MsnrAnalysis {
  pair: string;
  timeframe: string;
  candles: number;
  lastPrice: number;
  trend: 'BULLISH' | 'BEARISH' | 'RANGING';
  pattern: 'CLASSIC A' | 'CLASSIC V' | 'NONE';
  patternDetail: string;
  levels: MsnrLevel[];
  nearestSupport: MsnrLevel | null;
  nearestResistance: MsnrLevel | null;
  storyline: string;
  score: number; // -100..100 MSNR bias score
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  brief: string;
}

interface Swing { index: number; price: number; type: 'high' | 'low' }

function findSwings(candles: Candle[], wing = 3): Swing[] {
  const swings: Swing[] = [];
  for (let i = wing; i < candles.length - wing; i++) {
    const c = candles[i]!;
    let isHigh = true;
    let isLow = true;
    for (let j = i - wing; j <= i + wing; j++) {
      if (j === i) continue;
      if (candles[j]!.high >= c.high) isHigh = false;
      if (candles[j]!.low <= c.low) isLow = false;
    }
    if (isHigh) swings.push({ index: i, price: c.high, type: 'high' });
    if (isLow) swings.push({ index: i, price: c.low, type: 'low' });
  }
  return swings;
}

export async function analyzeMsnr(pair: string, timeframe: string): Promise<MsnrAnalysis | null> {
  let candles: Candle[] = [];
  try {
    const res = await fetch(`/api/proxy/ohlc?symbol=${encodeURIComponent(pair)}&interval=${encodeURIComponent(timeframe)}`, {
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    candles = data.candles ?? [];
  } catch {
    return null;
  }
  if (candles.length < 40) return null;

  const last = candles[candles.length - 1]!;
  const price = last.close;
  const atr = candles.slice(-14).reduce((sum, c) => sum + (c.high - c.low), 0) / 14;
  const tolerance = Math.max(atr * 0.35, price * 0.0006);
  const swings = findSwings(candles);

  // Cluster swing prices into zones.
  interface Zone { price: number; highs: number; lows: number; lastIndex: number; firstIndex: number }
  const zones: Zone[] = [];
  for (const swing of swings) {
    const zone = zones.find(z => Math.abs(z.price - swing.price) <= tolerance);
    if (zone) {
      zone.price = (zone.price * (zone.highs + zone.lows) + swing.price) / (zone.highs + zone.lows + 1);
      if (swing.type === 'high') zone.highs += 1; else zone.lows += 1;
      zone.lastIndex = Math.max(zone.lastIndex, swing.index);
    } else {
      zones.push({
        price: swing.price,
        highs: swing.type === 'high' ? 1 : 0,
        lows: swing.type === 'low' ? 1 : 0,
        lastIndex: swing.index,
        firstIndex: swing.index,
      });
    }
  }

  const levels: MsnrLevel[] = zones
    .map(zone => {
      const touches = zone.highs + zone.lows;
      const above = zone.price > price;
      // SBR: was support (lows), price now below it -> resistance. RBS: inverse.
      const kind: MsnrLevel['kind'] = above
        ? zone.lows > zone.highs ? 'SBR' : 'RESISTANCE'
        : zone.highs > zone.lows ? 'RBS' : 'SUPPORT';
      const recency = zone.lastIndex / candles.length;
      const strength = Math.round(Math.min(100, touches * 16 + recency * 30 + (kind === 'SBR' || kind === 'RBS' ? 12 : 0)));
      return {
        price: zone.price,
        kind,
        touches,
        fresh: touches <= 1,
        distancePct: ((zone.price - price) / price) * 100,
        strength,
      };
    })
    .filter(l => Math.abs(l.distancePct) < 6)
    .sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct))
    .slice(0, 8);

  const nearestSupport = levels.filter(l => l.price < price).sort((a, b) => b.price - a.price)[0] ?? null;
  const nearestResistance = levels.filter(l => l.price > price).sort((a, b) => a.price - b.price)[0] ?? null;

  // Trend from swing structure (HH/HL vs LH/LL) + EMA-ish slope.
  const highs = swings.filter(s => s.type === 'high').slice(-3);
  const lows = swings.filter(s => s.type === 'low').slice(-3);
  const hh = highs.length >= 2 && highs[highs.length - 1]!.price > highs[highs.length - 2]!.price;
  const hl = lows.length >= 2 && lows[lows.length - 1]!.price > lows[lows.length - 2]!.price;
  const lh = highs.length >= 2 && highs[highs.length - 1]!.price < highs[highs.length - 2]!.price;
  const ll = lows.length >= 2 && lows[lows.length - 1]!.price < lows[lows.length - 2]!.price;
  const trend: MsnrAnalysis['trend'] = hh && hl ? 'BULLISH' : lh && ll ? 'BEARISH' : 'RANGING';

  // Classic A: strong impulse away from a fresh zone with minimal retracement.
  // Classic V: sharp rejection spike (long wick) at a zone + immediate reversal.
  const recent = candles.slice(-12);
  const impulse = Math.abs(last.close - recent[0]!.open);
  const retracement = trend === 'BULLISH'
    ? (Math.max(...recent.map(c => c.high)) - price)
    : (price - Math.min(...recent.map(c => c.low)));
  let pattern: MsnrAnalysis['pattern'] = 'NONE';
  let patternDetail = 'No clean Classic A/V signature in the last 12 candles — trade the nearest fresh zone reaction.';
  const lastWick = Math.max(last.high - Math.max(last.open, last.close), Math.min(last.open, last.close) - last.low);
  const lastBody = Math.abs(last.close - last.open) || atr * 0.1;
  if (lastWick > lastBody * 2.2 && lastWick > atr * 0.7) {
    pattern = 'CLASSIC V';
    patternDetail = `Classic V rejection: last candle wick ${(lastWick / atr).toFixed(1)}× ATR vs body — aggressive rejection, watch retest of the V origin.`;
  } else if (impulse > atr * 4 && retracement < impulse * 0.35 && trend !== 'RANGING') {
    pattern = 'CLASSIC A';
    patternDetail = `Classic A impulse: ${(impulse / atr).toFixed(1)}× ATR move with shallow ${(retracement / impulse * 100).toFixed(0)}% retracement — fresh origin zone, sniper entry on first retest.`;
  }

  // Bias score: trend + position between nearest levels + pattern.
  let score = trend === 'BULLISH' ? 35 : trend === 'BEARISH' ? -35 : 0;
  if (nearestSupport && nearestResistance) {
    const range = nearestResistance.price - nearestSupport.price;
    const position = range > 0 ? (price - nearestSupport.price) / range : 0.5;
    score += Math.round((0.5 - position) * 30); // near support = long value, near resistance = short value
    score += Math.round((nearestSupport.strength - nearestResistance.strength) * 0.25);
  }
  if (pattern === 'CLASSIC A') score += trend === 'BULLISH' ? 15 : trend === 'BEARISH' ? -15 : 0;
  score = Math.max(-100, Math.min(100, score));
  const bias: MsnrAnalysis['bias'] = score >= 20 ? 'BULLISH' : score <= -20 ? 'BEARISH' : 'NEUTRAL';

  const fmt = (n: number) => pair === 'XAUUSD' || price > 100 ? n.toFixed(2) : pair.includes('JPY') ? n.toFixed(3) : n.toFixed(5);
  const storyline = [
    `${pair} ${timeframe} structure is ${trend.toLowerCase()} (${hh ? 'HH' : lh ? 'LH' : 'flat highs'}/${hl ? 'HL' : ll ? 'LL' : 'flat lows'}).`,
    nearestSupport ? `Nearest ${nearestSupport.kind} at ${fmt(nearestSupport.price)} (${nearestSupport.distancePct.toFixed(2)}%, ${nearestSupport.touches} touches, ${nearestSupport.fresh ? 'FRESH' : 'unfresh'}, strength ${nearestSupport.strength}).` : 'No mapped support within 6%.',
    nearestResistance ? `Nearest ${nearestResistance.kind} at ${fmt(nearestResistance.price)} (+${nearestResistance.distancePct.toFixed(2)}%, ${nearestResistance.touches} touches, ${nearestResistance.fresh ? 'FRESH' : 'unfresh'}, strength ${nearestResistance.strength}).` : 'No mapped resistance within 6%.',
    patternDetail,
  ].join(' ');

  const brief = [
    `MSNR ENGINE (${pair} ${timeframe}, ${candles.length} real candles, ATR ${fmt(atr)}):`,
    `Trend ${trend}, pattern ${pattern}, MSNR bias ${bias} score ${score}/100.`,
    `Storyline: ${storyline}`,
    `All mapped levels: ${levels.map(l => `${l.kind} ${fmt(l.price)} (${l.distancePct >= 0 ? '+' : ''}${l.distancePct.toFixed(2)}%, ${l.touches} touches, ${l.fresh ? 'fresh' : 'unfresh'}, strength ${l.strength})`).join('; ')}`,
    'Use Malaysian S/R logic: fresh zones first, SBR/RBS flips as continuation, Classic A origin retest, Classic V rejection confirmation. Invalidate beyond the zone, not inside it.',
  ].join('\n');

  return {
    pair, timeframe, candles: candles.length, lastPrice: price, trend,
    pattern, patternDetail, levels, nearestSupport, nearestResistance,
    storyline, score, bias, brief,
  };
}
