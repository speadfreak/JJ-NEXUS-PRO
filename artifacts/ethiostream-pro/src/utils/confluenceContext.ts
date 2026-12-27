/**
 * Shared real-data confluence context for Alchemist AI, Fundamental Analysis
 * and Morning Briefing. Every number comes from a live endpoint; missing
 * sources are reported as missing, never invented.
 */

export interface CurrencyFundamental {
  code: string;
  policyRate: number | null;
  strength1D: number | null;
  strength1W: number | null;
  strength1M: number | null;
  score: number; // -100..100 fundamental+strength score
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
}

export interface CalendarRisk {
  title: string;
  country: string;
  date: string;
  impact: string;
  forecast: string;
  previous: string;
  actual: string;
  hoursAway: number;
}

export interface ConfluenceContext {
  fetchedAt: string;
  sources: string[];
  currencies: CurrencyFundamental[];
  upcomingHigh: CalendarRisk[];
  recentSurprises: CalendarRisk[];
  headlines: string[];
  strengthSource: string | null;
  pairBias: (pair: string) => { bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL'; score: number; detail: string };
  brief: (pair?: string) => string;
}

const CODES = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'NZD', 'CAD'];

async function getJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function parseVal(raw: string): number | null {
  if (!raw) return null;
  const m = raw.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  let v = parseFloat(m[0]);
  const suffix = raw.slice((m.index ?? 0) + m[0].length).trim().toUpperCase();
  if (suffix.startsWith('K')) v *= 1_000;
  else if (suffix.startsWith('M')) v *= 1_000_000;
  else if (suffix.startsWith('B')) v *= 1_000_000_000;
  return Number.isFinite(v) ? v : null;
}

export async function loadConfluenceContext(): Promise<ConfluenceContext> {
  const [strength, calendar, rates, news] = await Promise.all([
    getJson('/api/proxy/currency-strength'),
    getJson('/api/proxy/calendar'),
    getJson('/api/proxy/central-bank-rates'),
    getJson('/api/proxy/fxstreet-news'),
  ]);
  const sources: string[] = [];
  if (strength?.currencies) sources.push(`currency strength (${strength.source}, ${strength.pairsUsed} crosses)`);
  if (calendar?.events) sources.push(`economic calendar (${calendar._meta?.source ?? 'ForexFactory'})`);
  if (rates?.rates) sources.push(`central bank policy rates (${rates.source})`);
  if (Array.isArray(news) && news.length) sources.push(`live headlines (${news.length})`);

  const strengthByCode = Object.fromEntries((strength?.currencies ?? []).map((c: any) => [c.code, c]));
  const rateByCode: Record<string, number> = rates?.rates ?? {};
  const rateVals = CODES.map(c => rateByCode[c]).filter((v): v is number => typeof v === 'number');
  const rateMean = rateVals.length ? rateVals.reduce((a, b) => a + b, 0) / rateVals.length : 0;

  // Recent calendar surprises per currency (last 72h, HIGH/MEDIUM with actual+forecast).
  const events: any[] = calendar?.events ?? [];
  const now = Date.now();
  const surpriseByCode: Record<string, number> = {};
  const recentSurprises: CalendarRisk[] = [];
  for (const ev of events) {
    const t = new Date(ev.date).getTime();
    const actual = parseVal(ev.actual ?? '');
    const forecast = parseVal(ev.forecast ?? '');
    if (actual === null || forecast === null || t > now || now - t > 72 * 3600_000) continue;
    if (!['HIGH', 'MEDIUM'].includes((ev.impact ?? '').toUpperCase())) continue;
    const scale = Math.max(Math.abs(forecast), 0.1);
    let pct = ((actual - forecast) / scale) * 100;
    if (/unemployment|jobless claims/i.test(ev.title)) pct = -pct;
    surpriseByCode[ev.country] = (surpriseByCode[ev.country] ?? 0) + Math.max(-30, Math.min(30, pct));
    recentSurprises.push({
      title: ev.title, country: ev.country, date: ev.date, impact: ev.impact,
      forecast: ev.forecast, previous: ev.previous, actual: ev.actual,
      hoursAway: Math.round((t - now) / 3600_000),
    });
  }

  const currencies: CurrencyFundamental[] = CODES.map(code => {
    const s = strengthByCode[code];
    const rate = typeof rateByCode[code] === 'number' ? rateByCode[code] : null;
    const rateScore = rate !== null ? Math.max(-25, Math.min(25, (rate - rateMean) * 8)) : 0;
    const strengthScore = s ? Math.max(-40, Math.min(40, s.w1 * 22 + s.d1 * 12)) : 0;
    const surpriseScore = Math.max(-25, Math.min(25, (surpriseByCode[code] ?? 0) * 0.8));
    const score = Math.round(Math.max(-100, Math.min(100, rateScore + strengthScore + surpriseScore)));
    return {
      code,
      policyRate: rate,
      strength1D: s?.d1 ?? null,
      strength1W: s?.w1 ?? null,
      strength1M: s?.m1 ?? null,
      score,
      bias: score >= 15 ? 'BULLISH' as const : score <= -15 ? 'BEARISH' as const : 'NEUTRAL' as const,
    };
  }).sort((a, b) => b.score - a.score);

  const upcomingHigh: CalendarRisk[] = events
    .filter((ev: any) => (ev.impact ?? '').toUpperCase() === 'HIGH' && !ev.actual && new Date(ev.date).getTime() > now)
    .sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .slice(0, 6)
    .map((ev: any) => ({
      title: ev.title, country: ev.country, date: ev.date, impact: ev.impact,
      forecast: ev.forecast, previous: ev.previous, actual: ev.actual ?? '',
      hoursAway: Math.round((new Date(ev.date).getTime() - now) / 3600_000),
    }));

  const headlines: string[] = Array.isArray(news)
    ? news.slice(0, 8).map((n: any) => n.title).filter(Boolean)
    : [];

  const byCode = Object.fromEntries(currencies.map(c => [c.code, c]));
  const pairBias = (pair: string) => {
    if (pair === 'XAUUSD') {
      const usd = byCode.USD;
      const score = usd ? -usd.score : 0;
      return {
        bias: score >= 15 ? 'BULLISH' as const : score <= -15 ? 'BEARISH' as const : 'NEUTRAL' as const,
        score,
        detail: `Gold inverse-USD fundamental score ${score} (USD score ${usd?.score ?? 'n/a'}, USD policy rate ${usd?.policyRate ?? 'n/a'}%, USD 1W strength ${usd?.strength1W ?? 'n/a'}%)`,
      };
    }
    const base = byCode[pair.slice(0, 3)];
    const quote = byCode[pair.slice(3, 6)];
    if (!base || !quote) return { bias: 'NEUTRAL' as const, score: 0, detail: 'No fundamental data for pair' };
    const score = base.score - quote.score;
    return {
      bias: score >= 20 ? 'BULLISH' as const : score <= -20 ? 'BEARISH' as const : 'NEUTRAL' as const,
      score,
      detail: `${base.code} score ${base.score} (rate ${base.policyRate ?? 'n/a'}%, 1W strength ${base.strength1W ?? 'n/a'}%) vs ${quote.code} score ${quote.score} (rate ${quote.policyRate ?? 'n/a'}%, 1W strength ${quote.strength1W ?? 'n/a'}%)`,
    };
  };

  const brief = (pair?: string) => {
    const lines = [
      `REAL CONFLUENCE DATA (fetched ${new Date().toISOString()}, sources: ${sources.join('; ') || 'none reachable'}):`,
      `Currency fundamental scores (-100..100 = policy-rate level + 1D/1W strength + 72h calendar surprises):`,
      ...currencies.map(c => `- ${c.code}: score ${c.score} ${c.bias}, policy rate ${c.policyRate ?? 'n/a'}%, strength 1D ${c.strength1D ?? 'n/a'}% 1W ${c.strength1W ?? 'n/a'}% 1M ${c.strength1M ?? 'n/a'}%`),
    ];
    if (pair) {
      const pb = pairBias(pair);
      lines.push(`${pair} fundamental bias: ${pb.bias} (differential score ${pb.score}). ${pb.detail}.`);
    }
    if (recentSurprises.length) {
      lines.push('Recent data surprises (72h): ' + recentSurprises.slice(0, 6).map(e => `${e.country} ${e.title} actual ${e.actual} vs forecast ${e.forecast}`).join('; '));
    }
    if (upcomingHigh.length) {
      lines.push('Upcoming HIGH-impact risk: ' + upcomingHigh.map(e => `${e.country} ${e.title} in ~${e.hoursAway}h (forecast ${e.forecast || 'n/a'}, previous ${e.previous || 'n/a'})`).join('; '));
    }
    if (headlines.length) lines.push('Live headlines: ' + headlines.slice(0, 5).join(' | '));
    lines.push('Ground every claim in these numbers. If a source is missing above, say so instead of inventing it.');
    return lines.join('\n');
  };

  return {
    fetchedAt: new Date().toISOString(),
    sources,
    currencies,
    upcomingHigh,
    recentSurprises,
    headlines,
    strengthSource: strength?.source ?? null,
    pairBias,
    brief,
  };
}
