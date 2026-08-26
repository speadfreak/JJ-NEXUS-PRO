/**
 * Real Trading Metrics Engine
 *
 * Computes all Strategy Backtester metrics from raw trade data.
 * Works with both simulated backtest trades and live journal trades.
 * Every metric is calculated from actual trade-level pip data — no hardcoded values.
 */

// ── Types ─────────────────────────────────────────────────────────────────────

export interface Trade {
  pips: number;
  outcome: 'WIN' | 'LOSS' | 'BE' | string;
  dateISO?: string;
  pair?: string;
  month?: string;
  year?: number;
  day?: number;
  source?: string;
  isReal?: boolean;
}

export interface MetricsResult {
  winRate: number;          // %
  profitFactor: number;    // ratio
  sharpeRatio: number;     // annualized
  sortinoRatio: number;    // annualized
  maxDrawdown: number;     // %
  netPips: number;         // sum
  expectancy: number;      // pips/trade
  calmarRatio: number;     // annualized return / max DD
  totalTrades: number;
  wins: number;
  losses: number;
  be: number;
  avgWin: number;          // pips
  avgLoss: number;         // pips (negative)
  largestWin: number;      // pips
  largestLoss: number;     // pips (negative)
  consecutiveWins: number; // max streak
  consecutiveLosses: number;
  monthlyReturns: { month: string; year: number; pips: number }[];
  equityCurve: number[];
  annualizedReturn: number;
}

// ── Core Computation ───────────────────────────────────────────────────────────

export function computeMetrics(trades: Trade[]): MetricsResult {
  const EMPTY: MetricsResult = {
    winRate: 0, profitFactor: 0, sharpeRatio: 0, sortinoRatio: 0,
    maxDrawdown: 0, netPips: 0, expectancy: 0, calmarRatio: 0,
    totalTrades: 0, wins: 0, losses: 0, be: 0,
    avgWin: 0, avgLoss: 0, largestWin: 0, largestLoss: 0,
    consecutiveWins: 0, consecutiveLosses: 0,
    monthlyReturns: [], equityCurve: [0], annualizedReturn: 0,
  };

  if (!trades || trades.length === 0) return EMPTY;

  // ── Basic counts ────────────────────────────────────────────────────────
  const wins = trades.filter(t => t.outcome === 'WIN').length;
  const losses = trades.filter(t => t.outcome === 'LOSS').length;
  const be = trades.filter(t => t.outcome === 'BE').length;
  const totalTrades = trades.length;
  const winRate = totalTrades > 0 ? (wins / totalTrades) * 100 : 0;

  // ── Pip aggregations ────────────────────────────────────────────────────
  const winPips = trades.filter(t => t.outcome === 'WIN').map(t => Number(t.pips) || 0);
  const lossPips = trades.filter(t => t.outcome === 'LOSS').map(t => Number(t.pips) || 0);
  const allPips = trades.map(t => Number(t.pips) || 0);

  const netPips = allPips.reduce((a, b) => a + b, 0);
  const grossWin = winPips.reduce((a, b) => a + b, 0);   // positive
  const grossLoss = Math.abs(lossPips.reduce((a, b) => a + b, 0)); // positive

  const avgWin = winPips.length > 0 ? grossWin / winPips.length : 0;
  const avgLoss = lossPips.length > 0 ? -(grossLoss / lossPips.length) : 0;
  const largestWin = winPips.length > 0 ? Math.max(...winPips) : 0;
  const largestLoss = lossPips.length > 0 ? Math.min(...lossPips) : 0;

  // ── Profit Factor ───────────────────────────────────────────────────────
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss
    : grossWin > 0 ? Infinity : 0;

  // ── Expectancy ──────────────────────────────────────────────────────────
  // Expected pips per trade = (WR% * avgWin) + ((1-WR%) * avgLoss)
  const winRateFrac = wins / totalTrades;
  const lossRateFrac = losses / totalTrades;
  const expectancy = (winRateFrac * avgWin) + (lossRateFrac * avgLoss);

  // ── Equity curve (cumulative pips) ──────────────────────────────────────
  const equityCurve: number[] = [0];
  let running = 0;
  for (const t of trades) {
    running += Number(t.pips) || 0;
    equityCurve.push(running);
  }

  // ── Max Drawdown (%) ────────────────────────────────────────────────────
  // Peak-to-trough decline as % of peak equity (in pips)
  let peak = 0;
  let maxDD = 0;
  for (const eq of equityCurve) {
    if (eq > peak) peak = eq;
    if (peak > 0) {
      const dd = ((peak - eq) / peak) * 100;
      if (dd > maxDD) maxDD = dd;
    }
  }

  // ── Sharpe Ratio (annualized) ──────────────────────────────────────────
  // Use per-trade pip returns. Assume ~20 trading days/month, ~2 trades/day average
  // Annualization factor: sqrt(trades_per_year)
  const mean = allPips.reduce((a, b) => a + b, 0) / allPips.length;
  const variance = allPips.reduce((sum, p) => sum + (p - mean) ** 2, 0) / allPips.length;
  const stdDev = Math.sqrt(variance);

  // Estimate trades per year from data
  const firstDate = trades[0]?.dateISO || trades[0]?.year
    ? `${trades[0].year}-${String(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(trades[0].month || 'Jan') + 1).padStart(2,'0')}-01` : null;
  const lastDate = trades[trades.length - 1]?.dateISO || trades[trades.length - 1]?.year
    ? `${trades[trades.length - 1].year}-${String(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(trades[trades.length - 1].month || 'Jan') + 1).padStart(2,'0')}-01` : null;

  let tradesPerYear = 500; // reasonable default for a strategy trading ~2/day
  if (firstDate && lastDate) {
    const start = new Date(firstDate).getTime();
    const end = new Date(lastDate).getTime();
    const years = Math.max((end - start) / (365.25 * 86400000), 0.01);
    tradesPerYear = Math.max(totalTrades / years, 1);
  }

  const sharpeRatio = stdDev > 0
    ? (mean / stdDev) * Math.sqrt(tradesPerYear)
    : 0;

  // ── Sortino Ratio (annualized, downside deviation only) ────────────────
  const downsideReturns = allPips.filter(p => p < 0);
  const downsideVariance = downsideReturns.length > 0
    ? downsideReturns.reduce((sum, p) => sum + p ** 2, 0) / allPips.length
    : 0;
  const downsideDev = Math.sqrt(downsideVariance);

  const sortinoRatio = downsideDev > 0
    ? (mean / downsideDev) * Math.sqrt(tradesPerYear)
    : (mean > 0 ? Infinity : 0);

  // ── Calmar Ratio ────────────────────────────────────────────────────────
  // Annualized return / Max Drawdown
  // Annualized return from cumulative pips, assuming pip ≈ 0.01% of account per pip
  // More precisely: use the total return over the period and annualize it
  let annualizedReturn = 0;
  if (firstDate && lastDate) {
    const start = new Date(firstDate).getTime();
    const end = new Date(lastDate).getTime();
    const years = Math.max((end - start) / (365.25 * 86400000), 0.01);
    // Total return in pips, annualized. For Calmar we use the pip return.
    // Simple annualization: (netPips / totalPipsTraded) per year, then ratio to DD
    const totalPipsTraded = allPips.reduce((a, b) => a + Math.abs(b), 0);
    const avgReturnPerTrade = totalPipsTraded > 0 ? netPips / totalTrades : 0;
    annualizedReturn = avgReturnPerTrade * tradesPerYear;
  }

  const calmarRatio = maxDD > 0 ? annualizedReturn / maxDD : 0;

  // ── Streaks ─────────────────────────────────────────────────────────────
  let maxConsecWins = 0, maxConsecLosses = 0;
  let curWins = 0, curLosses = 0;
  for (const t of trades) {
    if (t.outcome === 'WIN') { curWins++; curLosses = 0; }
    else if (t.outcome === 'LOSS') { curLosses++; curWins = 0; }
    else { curWins = 0; curLosses = 0; }
    if (curWins > maxConsecWins) maxConsecWins = curWins;
    if (curLosses > maxConsecLosses) maxConsecLosses = curLosses;
  }

  // ── Monthly returns ─────────────────────────────────────────────────────
  const monthlyMap = new Map<string, { month: string; year: number; pips: number }>();
  for (const t of trades) {
    const key = `${t.year || 2025}-${t.month || 'Jan'}`;
    const existing = monthlyMap.get(key) || { month: t.month || 'Jan', year: t.year || 2025, pips: 0 };
    existing.pips += Number(t.pips) || 0;
    monthlyMap.set(key, existing);
  }
  const monthlyReturns = Array.from(monthlyMap.values());

  return {
    winRate: Math.round(winRate * 10) / 10,
    profitFactor: profitFactor === Infinity ? 99.99 : Math.round(profitFactor * 100) / 100,
    sharpeRatio: Math.round(sharpeRatio * 100) / 100,
    sortinoRatio: sortinoRatio === Infinity ? 99.99 : Math.round(sortinoRatio * 100) / 100,
    maxDrawdown: Math.round(maxDD * 10) / 10,
    netPips: Math.round(netPips),
    expectancy: Math.round(expectancy * 10) / 10,
    calmarRatio: Math.round(calmarRatio * 100) / 100,
    totalTrades,
    wins,
    losses,
    be,
    avgWin: Math.round(avgWin * 10) / 10,
    avgLoss: Math.round(avgLoss * 10) / 10,
    largestWin,
    largestLoss,
    consecutiveWins: maxConsecWins,
    consecutiveLosses: maxConsecLosses,
    monthlyReturns,
    equityCurve,
    annualizedReturn: Math.round(annualizedReturn),
  };
}

/**
 * Recalculate pips for a journal trade using the proper pipCalculation logic.
 * This ensures live trades always show accurate pip values.
 */
export function recalcTradePips(
  symbol: string,
  result: string,
  entryPrice: number,
  stopLoss: number,
  takeProfit: number,
  direction?: string,
  actualExit?: number,
): number {
  const resultKey = (result || '').toUpperCase();
  if (resultKey === 'BE' || resultKey === 'BREAKEVEN') return 0;

  const entry = Number(entryPrice);
  const sl = Number(stopLoss);
  const tp = Number(takeProfit);
  if (!Number.isFinite(entry)) return 0;

  const exit = Number(actualExit);
  const resolvedExit = Number.isFinite(exit) && exit > 0
    ? exit
    : resultKey === 'LOSS' ? sl : resultKey === 'WIN' ? tp : 0;
  if (!Number.isFinite(resolvedExit) || resolvedExit <= 0) return 0;

  const isSell = (direction || '').toUpperCase() === 'SELL';
  const signedMove = isSell ? entry - resolvedExit : resolvedExit - entry;
  if (resultKey === 'WIN' && signedMove < 0 && !actualExit) return 0;
  if (resultKey === 'LOSS' && signedMove > 0 && !actualExit) return 0;

  return priceDistanceToPips(symbol, signedMove);
}

// ── Pip Size helpers (from pipCalculation, inlined for self-containment) ──

const GOLD_SYMBOLS = new Set(['XAUUSD', 'GOLD', 'XPTUSD', 'XPDUSD']);
const SILVER_SYMBOLS = new Set(['XAGUSD']);
const CRYPTO_SYMBOLS = new Set(['BTCUSD', 'ETHUSD', 'SOLUSD', 'BNBUSD']);
const INDEX_SYMBOLS = new Set([
  'NAS100', 'US100', 'NDX', 'US30', 'DJ30', 'DOW', 'SPX500', 'US500',
  'UK100', 'DE40', 'GER40', 'JP225', 'AUS200', 'HK50',
]);

function getPipSize(symbol: string): number {
  const s = (symbol || '').toUpperCase().replace('/', '');
  if (GOLD_SYMBOLS.has(s)) return 0.10;
  if (SILVER_SYMBOLS.has(s)) return 0.01;
  if (s.includes('JPY')) return 0.01;
  if (INDEX_SYMBOLS.has(s)) return 1;
  if (CRYPTO_SYMBOLS.has(s)) return 1;
  return 0.0001;
}

function priceDistanceToPips(symbol: string, distance: number): number {
  const d = Number(distance);
  if (!Number.isFinite(d)) return 0;
  return d / getPipSize(symbol);
}

/**
 * Parse an uploaded Excel trade log into the backtest trade format.
 * Expects columns: Pair, Direction, Entry, SL, TP, Result, Pips (optional), Date (optional)
 */
export function parseExcelTrades(data: any[]): Trade[] {
  return data
    .map((row: any, i: number) => {
      const pair = String(row['Pair'] || row['pair'] || row['Symbol'] || row['symbol'] || 'XAUUSD');
      const dir = String(row['Direction'] || row['direction'] || row['Dir'] || row['dir'] || 'LONG').toUpperCase();
      const entry = Number(row['Entry'] || row['entry'] || row['Entry Price'] || 0);
      const sl = Number(row['SL'] || row['sl'] || row['Stop Loss'] || 0);
      const tp = Number(row['TP'] || row['tp'] || row['Take Profit'] || 0);
      const resultRaw = String(row['Result'] || row['result'] || row['Outcome'] || row['outcome'] || '').toUpperCase();
      const result = resultRaw.includes('WIN') ? 'WIN' : resultRaw.includes('LOSS') ? 'LOSS' : resultRaw.includes('BE') ? 'BE' : '';
      const rawPips = Number(row['Pips'] || row['pips'] || 0);

      // If we have prices, recalculate pips accurately
      let pips = rawPips;
      if (entry && sl && tp && result) {
        const direction = dir === 'SHORT' || dir === 'SELL' ? 'SELL' : 'BUY';
        const exit = result === 'WIN' ? tp : result === 'LOSS' ? sl : entry;
        pips = recalcTradePips(pair, result, entry, sl, tp, direction, exit);
      }

      // Try to parse date
      let dateISO: string | undefined;
      let month = 'Jan';
      let year = 2025;
      let day = 1;
      const dateVal = row['Date'] || row['date'] || row['dateISO'] || null;
      if (dateVal) {
        try {
          const d = new Date(dateVal);
          if (!isNaN(d.getTime())) {
            dateISO = d.toISOString();
            month = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()];
            year = d.getFullYear();
            day = d.getDate();
          }
        } catch {}
      }

      return {
        pips,
        outcome: result,
        dateISO,
        pair,
        month,
        year,
        day,
        source: 'IMPORTED EXCEL',
        isReal: false,
      };
    })
    .filter((t: Trade) => t.outcome === 'WIN' || t.outcome === 'LOSS' || t.outcome === 'BE');
}
