import { Router, type IRouter } from "express";
import Anthropic from "@anthropic-ai/sdk";

const router: IRouter = Router();

// ── In-memory caches ──────────────────────────────────────────────────────────
let ratesCache: { data: Record<string, number>; timestamp: number; source: string } | null = null;
const RATES_TTL = 30 * 60 * 1000;

let calendarCache: { data: any[]; timestamp: number; source: string } | null = null;
let actualsCache: { data: Record<string, string>; timestamp: number } | null = null;
const CALENDAR_TTL = 5 * 60 * 1000; // 5 minutes — keep data fresh (actuals release throughout the day)
const ACTUALS_TTL = 3 * 60 * 1000; // 3 minutes — actuals update frequently during news hours

const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

// ── FF Website Scraper (extracts actual values from embedded JSON) ─────────────
async function scrapeFFWebsiteActuals(): Promise<Record<string, string>> {
  try {
    const resp = await fetch("https://www.forexfactory.com/calendar/", {
      headers: {
        "User-Agent": BROWSER_UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!resp.ok) return {};
    const html = await resp.text();
    if (!html || html.length < 10000) return {};

    // FF embeds each event as a flat JSON object in the HTML.
    // We locate them via the unique "dateline" field (unix timestamp), then
    // bracket-match to extract the full object and JSON.parse it.
    const actuals: Record<string, string> = {};
    const datelineRe = /"dateline":(\d{10})/g;
    let dm: RegExpExecArray | null;
    while ((dm = datelineRe.exec(html)) !== null) {
      const pos = dm.index;
      // Find object start {
      let depth = 0, objStart = pos;
      for (let i = pos; i >= Math.max(0, pos - 2000); i--) {
        if (html[i] === "}") depth++;
        else if (html[i] === "{") {
          if (depth === 0) { objStart = i; break; }
          depth--;
        }
      }
      // Find object end }
      depth = 0;
      let objEnd = pos;
      for (let i = pos; i < Math.min(html.length, pos + 2000); i++) {
        if (html[i] === "{") depth++;
        else if (html[i] === "}") {
          if (depth === 0) { objEnd = i + 1; break; }
          depth--;
        }
      }
      try {
        const ev = JSON.parse(html.slice(objStart, objEnd));
        const actual = (ev.actual || "").trim();
        if (!actual) continue;
        const dateISO = new Date((ev.dateline || 0) * 1000).toISOString().slice(0, 10);
        const key = `${ev.name}|${ev.currency}|${dateISO}`;
        actuals[key] = JSON.stringify({
          actual,
          forecast: ev.forecast || "",
          previous: ev.previous || "",
          impactName: ev.impactName || "",
          date: ev.date || "",
        });
      } catch {}
    }
    return actuals;
  } catch {
    return {};
  }
}

async function getActuals(): Promise<Record<string, string>> {
  const now = Date.now();
  if (actualsCache && (now - actualsCache.timestamp) < ACTUALS_TTL) {
    return actualsCache.data;
  }
  const data = await scrapeFFWebsiteActuals();
  actualsCache = { data, timestamp: now };
  return data;
}

// ── FF JSON API (structure: title, country, date, impact, forecast, previous) ─────
async function fetchCalendarWeek(week: "thisweek" | "nextweek"): Promise<any[]> {
  const urls = [
    `https://nfs.faireconomy.media/ff_calendar_${week}.json`,
    `https://cdn-nfs.faireconomy.media/ff_calendar_${week}.json`,
  ];
  for (const url of urls) {
    try {
      const resp = await fetch(url, {
        headers: { "Accept": "application/json, text/plain, */*", "User-Agent": BROWSER_UA },
        signal: AbortSignal.timeout(12000),
      });
      if (!resp.ok) continue;
      // Validate content-type to avoid HTML rate-limit pages
      const ct = resp.headers.get("content-type") || "";
      if (!ct.includes("json")) continue;
      const data = await resp.json();
      if (Array.isArray(data) && data.length > 0) return data;
    } catch {}
  }
  throw new Error(`Calendar ${week} unavailable`);
}

// Normalize impact to FF standard (HIGH/MEDIUM/LOW)
function normalizeImpact(impact: string): string {
  const i = (impact || "").toLowerCase();
  if (i.includes("high") || i.includes("red")) return "HIGH";
  if (i.includes("med") || i.includes("orange") || i.includes("yel")) return "MEDIUM";
  return "LOW";
}

async function getCalendarData(force = false): Promise<any[]> {
  const now = Date.now();
  if (!force && calendarCache && (now - calendarCache.timestamp) < CALENDAR_TTL) {
    return calendarCache.data;
  }

  // Fetch calendar structure (JSON API) + actuals (website scrape) in parallel
  const [calResult, actuals] = await Promise.all([
    Promise.allSettled([fetchCalendarWeek("thisweek"), fetchCalendarWeek("nextweek")]),
    getActuals(),
  ]);

  const combined: any[] = [];
  let source = "fallback";
  if (calResult[0].status === "fulfilled") combined.push(...calResult[0].value);
  if (calResult[1].status === "fulfilled") combined.push(...calResult[1].value);
  if (combined.length > 0) source = "ff-api";

  if (combined.length === 0) throw new Error("Calendar data unavailable");

  // Merge actuals from website scrape into JSON API data
  let mergedActuals = 0;
  for (const ev of combined) {
    if (ev.actual) continue; // already has actual from JSON (unlikely but handle it)
    const evDate = new Date(ev.date).toISOString().slice(0, 10);
    // Primary key: title|country|date
    let key = `${ev.title}|${ev.country}|${evDate}`;
    let scraped = actuals[key];
    // Fallback: try the date 1 day off (timezone edge cases between JSON API and website)
    if (!scraped) {
      const d = new Date(ev.date);
      d.setDate(d.getDate() - 1);
      key = `${ev.title}|${ev.country}|${d.toISOString().slice(0, 10)}`;
      scraped = actuals[key];
    }
    if (!scraped) {
      const d2 = new Date(ev.date);
      d2.setDate(d2.getDate() + 1);
      key = `${ev.title}|${ev.country}|${d2.toISOString().slice(0, 10)}`;
      scraped = actuals[key];
    }
    // Last resort: match by title+country only (if unique)
    if (!scraped) {
      const titleCountry = `${ev.title}|${ev.country}|`;
      const candidates = Object.keys(actuals).filter(k => k.startsWith(titleCountry));
      if (candidates.length === 1) scraped = actuals[candidates[0]];
    }
    if (scraped) {
      try {
        const parsed = JSON.parse(scraped);
        ev.actual = parsed.actual || "";
        if (parsed.impactName) ev.impact = normalizeImpact(parsed.impactName);
        mergedActuals++;
      } catch {}
    }
  }

  if (mergedActuals > 0) source = `ff-api+actuals(${mergedActuals})`;

  // Sort by date ascending
  combined.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  // Deduplicate by title+date
  const seen = new Set<string>();
  const deduped = combined.filter(ev => {
    const key = `${ev.title}|${ev.date}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  calendarCache = { data: deduped, timestamp: now, source };
  return deduped;
}

router.get("/calendar", async (req, res) => {
  try {
    const force = req.query.force === "true";
    const data = await getCalendarData(force);
    const meta = calendarCache ? { source: calendarCache.source, actualsCount: data.filter(e => e.actual).length, total: data.length } : {};
    res.json({ events: data, _meta: meta });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/calendar-thisweek", async (_req, res) => {
  try {
    res.json(await fetchCalendarWeek("thisweek"));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/calendar-nextweek", async (_req, res) => {
  try {
    res.json(await fetchCalendarWeek("nextweek"));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});


// ── Currency strength from real Yahoo daily closes (28 crosses) ─────────────
// Strength = mean signed log-return across every cross containing the
// currency (base +, quote -), per horizon. No price-level thresholds.
let strengthCache: { data: any; timestamp: number } | null = null;
const STRENGTH_TTL = 5 * 60 * 1000;
const STRENGTH_CURRENCIES = ["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD"];
const STRENGTH_PAIRS = [
  "EURUSD","GBPUSD","USDJPY","USDCHF","AUDUSD","NZDUSD","USDCAD",
  "EURGBP","EURJPY","GBPJPY","AUDJPY","EURCHF","GBPCHF","AUDCAD","AUDNZD",
  "NZDCAD","CHFJPY","EURAUD","EURNZD","EURCAD","GBPAUD","GBPNZD","GBPCAD",
  "AUDCHF","NZDCHF","CADCHF","NZDJPY","CADJPY",
];

async function fetchDailyCloses(pair: string): Promise<number[]> {
  let lastError = "";
  for (const host of ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]) {
    try {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(pair + "=X")}?range=3mo&interval=1d`;
      const resp = await fetch(url, { headers: { "User-Agent": BROWSER_UA, Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
      if (!resp.ok) { lastError = `Yahoo ${resp.status} ${pair}`; continue; }
      const json = (await resp.json()) as any;
      const closes = json?.chart?.result?.[0]?.indicators?.quote?.[0]?.close ?? [];
      const clean = closes.filter((v: any) => typeof v === "number" && v > 0);
      if (clean.length > 22) return clean;
      lastError = `Yahoo short series ${pair}`;
    } catch (e: any) { lastError = e?.message || `Yahoo failed ${pair}`; }
  }
  throw new Error(lastError);
}

/** ECB reference-rate fallback (Frankfurter): one request, derive all crosses. */
async function fetchFrankfurterSeries(): Promise<{ pair: string; closes: number[] }[]> {
  const end = new Date();
  const start = new Date(Date.now() - 45 * 86400_000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const url = `https://api.frankfurter.dev/v1/${fmt(start)}..${fmt(end)}?base=USD&symbols=EUR,GBP,JPY,CHF,AUD,NZD,CAD`;
  const resp = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  if (!resp.ok) throw new Error(`Frankfurter ${resp.status}`);
  const json = (await resp.json()) as any;
  const dates = Object.keys(json.rates ?? {}).sort();
  if (dates.length < 23) throw new Error(`Frankfurter short series ${dates.length}`);
  // USD value of one unit of each currency per date (USD itself = 1).
  const usdValue = (code: string, date: string) => code === "USD" ? 1 : 1 / json.rates[date][code];
  return STRENGTH_PAIRS.map(pair => ({
    pair,
    closes: dates.map(date => usdValue(pair.slice(0, 3), date) / usdValue(pair.slice(3), date)),
  }));
}

router.get("/currency-strength", async (req, res) => {
  try {
    if (req.query.force !== "true" && strengthCache && Date.now() - strengthCache.timestamp < STRENGTH_TTL) {
      res.json({ ...strengthCache.data, cached: true });
      return;
    }
    // Batched Yahoo (7 at a time — 28 parallel requests get throttled on some hosts),
    // then ECB reference-rate fallback in a single request.
    let series: { pair: string; closes: number[] }[] = [];
    let source = "Yahoo Finance daily closes";
    for (let i = 0; i < STRENGTH_PAIRS.length; i += 7) {
      const batch = STRENGTH_PAIRS.slice(i, i + 7);
      const settled = await Promise.allSettled(batch.map(async pair => ({ pair, closes: await fetchDailyCloses(pair) })));
      series.push(...settled.flatMap(r => (r.status === "fulfilled" ? [r.value] : [])));
    }
    if (series.length < 14) {
      series = await fetchFrankfurterSeries();
      source = "ECB reference rates (Frankfurter)";
    }
    if (series.length < 7) throw new Error(`Only ${series.length}/28 crosses available`);
    const horizons = { d1: 1, w1: 5, m1: 21 } as const;
    const pairReturns: Record<string, Record<keyof typeof horizons, number>> = {};
    const totals: Record<string, Record<keyof typeof horizons, { sum: number; count: number }>> = {};
    for (const c of STRENGTH_CURRENCIES) totals[c] = { d1: { sum: 0, count: 0 }, w1: { sum: 0, count: 0 }, m1: { sum: 0, count: 0 } };
    for (const { pair, closes } of series) {
      const base = pair.slice(0, 3); const quote = pair.slice(3);
      pairReturns[pair] = { d1: 0, w1: 0, m1: 0 };
      for (const [key, days] of Object.entries(horizons) as [keyof typeof horizons, number][]) {
        const now = closes[closes.length - 1]!;
        const then = closes[closes.length - 1 - days]!;
        const ret = Math.log(now / then) * 100; // % log return
        pairReturns[pair][key] = Math.round(ret * 1000) / 1000;
        totals[base]![key].sum += ret; totals[base]![key].count += 1;
        totals[quote]![key].sum -= ret; totals[quote]![key].count += 1;
      }
    }
    const currencies = STRENGTH_CURRENCIES.map(code => {
      const raw = {
        d1: totals[code]!.d1.sum / Math.max(1, totals[code]!.d1.count),
        w1: totals[code]!.w1.sum / Math.max(1, totals[code]!.w1.count),
        m1: totals[code]!.m1.sum / Math.max(1, totals[code]!.m1.count),
      };
      return { code, ...Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Math.round(v * 1000) / 1000])) };
    });
    // 0-100 score per horizon: tanh squash of cross-sectional z-score.
    for (const key of Object.keys(horizons) as (keyof typeof horizons)[]) {
      const vals = currencies.map(c => (c as any)[key] as number);
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length) || 1;
      for (const c of currencies) (c as any)[`${key}Score`] = Math.round(50 + 50 * Math.tanh(((c as any)[key] - mean) / (1.4 * sd)));
    }
    // Pair confluence: strength differential aligned across horizons.
    const byCode = Object.fromEntries(currencies.map(c => [c.code, c]));
    const confluence = series.map(({ pair }) => {
      const base = byCode[pair.slice(0, 3)] as any; const quote = byCode[pair.slice(3)] as any;
      const diffs = { d1: base.d1 - quote.d1, w1: base.w1 - quote.w1, m1: base.m1 - quote.m1 };
      const aligned = [diffs.d1, diffs.w1, diffs.m1].filter(v => Math.sign(v) === Math.sign(diffs.w1) && v !== 0).length;
      const score = Math.round(Math.min(100, Math.abs(diffs.w1) * 14 + Math.abs(diffs.d1) * 10 + aligned * 9) * 10) / 10;
      return { pair, direction: diffs.w1 >= 0 ? "BUY" : "SELL", score, alignment: aligned, diffs: Object.fromEntries(Object.entries(diffs).map(([k, v]) => [k, Math.round(v * 1000) / 1000])), returns: pairReturns[pair] };
    }).sort((a, b) => b.score - a.score);
    const data = {
      source,
      pairsUsed: series.length,
      fetchedAt: new Date().toISOString(),
      currencies: currencies.sort((a: any, b: any) => b.w1 - a.w1),
      pairReturns,
      confluence: confluence.slice(0, 10),
    };
    strengthCache = { data, timestamp: Date.now() };
    res.json({ ...data, cached: false });
  } catch (err: any) {
    if (strengthCache) { res.json({ ...strengthCache.data, cached: true, stale: true }); return; }
    res.status(502).json({ error: err.message || "Currency strength unavailable" });
  }
});

router.get("/sentiment", async (req, res) => {
  const pair = (req.query.pair as string) || "EURUSD";
  try {
    const url = `https://www.myfxbook.com/api/get-community-outlook.json?pair=${encodeURIComponent(pair)}`;
    const resp = await fetch(url, {
      headers: { "Accept": "application/json", "User-Agent": "JJNexusPro/2.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) { res.status(resp.status).json({ error: "Sentiment fetch failed" }); return; }
    const data = await resp.json();
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

const YAHOO_SYMBOL_MAP: Record<string, string> = {
  XAUUSD: "GC=F", XAGUSD: "SI=F", BTCUSD: "BTC-USD", ETHUSD: "ETH-USD",
  BNBUSD: "BNB-USD", SOLUSD: "SOL-USD", EURUSD: "EURUSD=X", GBPUSD: "GBPUSD=X",
  USDJPY: "JPY=X", USDCHF: "CHF=X", AUDUSD: "AUDUSD=X", NZDUSD: "NZDUSD=X",
  USDCAD: "CAD=X", EURJPY: "EURJPY=X", GBPJPY: "GBPJPY=X", EURGBP: "EURGBP=X",
  USOIL: "CL=F", UKOIL: "BZ=F", US30: "YM=F", NAS100: "NQ=F", SPX500: "ES=F",
  DXY: "DX-Y.NYB", VIX: "^VIX",
};

const INTERVAL_RANGE_MAP: Record<string, { yahooInterval: string; range: string }> = {
  M1: { yahooInterval: "1m", range: "1d" },
  M5: { yahooInterval: "5m", range: "5d" },
  M15: { yahooInterval: "15m", range: "5d" },
  M30: { yahooInterval: "30m", range: "5d" },
  H1: { yahooInterval: "1h", range: "5d" },
  H4: { yahooInterval: "1h", range: "60d" },
  D1: { yahooInterval: "1d", range: "1y" },
  W1: { yahooInterval: "1wk", range: "2y" },
  MN: { yahooInterval: "1mo", range: "5y" },
};

router.get("/ohlc", async (req, res) => {
  const symbol = (req.query.symbol as string) || "XAUUSD";
  const interval = (req.query.interval as string) || "H1";
  const yahooSym = YAHOO_SYMBOL_MAP[symbol] ?? `${symbol}=X`;
  const { yahooInterval, range } = INTERVAL_RANGE_MAP[interval] ?? { yahooInterval: "1h", range: "5d" };

  for (const host of ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]) {
    try {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(yahooSym)}?interval=${yahooInterval}&range=${range}`;
      const resp = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; JJNexusPro/2.0)", "Accept": "application/json" },
        signal: AbortSignal.timeout(12000),
      });
      if (!resp.ok) continue;
      const data = await resp.json() as any;
      const result = data?.chart?.result?.[0];
      if (!result) continue;

      const timestamps: number[] = result.timestamp ?? [];
      const quote = result.indicators?.quote?.[0] ?? {};
      const opens: number[] = quote.open ?? [];
      const highs: number[] = quote.high ?? [];
      const lows: number[] = quote.low ?? [];
      const closes: number[] = quote.close ?? [];
      const volumes: number[] = quote.volume ?? [];

      const candles = timestamps
        .map((t, i) => ({
          time: t,
          open: opens[i] ?? null,
          high: highs[i] ?? null,
          low: lows[i] ?? null,
          close: closes[i] ?? null,
          volume: volumes[i] ?? 0,
        }))
        .filter(c => c.open !== null && c.high !== null && c.low !== null && c.close !== null)
        .map(c => ({
          time: c.time,
          open: +c.open!.toFixed(4),
          high: +c.high!.toFixed(4),
          low: +c.low!.toFixed(4),
          close: +c.close!.toFixed(4),
          volume: c.volume,
        }));

      if (candles.length === 0) continue;

      res.setHeader("Cache-Control", "public, max-age=60");
      res.json({ symbol, interval, candles, meta: { yahooSymbol: yahooSym, currency: result.meta?.currency ?? "USD" } });
      return;
    } catch { continue; }
  }
  res.status(503).json({ error: "OHLC data unavailable", symbol, interval });
});

router.get("/forex-rates", async (_req, res) => {
  try {
    const resp = await fetch("https://api.frankfurter.app/latest?from=USD&to=EUR,GBP,JPY,CHF,AUD,NZD,CAD", {
      headers: { "Accept": "application/json" }
    });
    if (!resp.ok) { res.status(resp.status).json({ error: "Forex rate fetch failed" }); return; }
    const data = await resp.json();
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/gold-price", async (_req, res) => {
  const sources = [
    "https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1m&range=1d",
    "https://query2.finance.yahoo.com/v8/finance/chart/GC=F?interval=1m&range=1d",
  ];
  for (const url of sources) {
    try {
      const resp = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; JJNexusPro/2.0)", "Accept": "application/json" }
      });
      if (!resp.ok) continue;
      const data = await resp.json() as any;
      const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
      if (price && price > 1500 && price < 15000) {
        res.json({ price: +price.toFixed(2), source: "yahoo" });
        return;
      }
    } catch { continue; }
  }
  try {
    const resp = await fetch("https://metals.live/api/spot", { headers: { "Accept": "application/json" } });
    if (resp.ok) {
      const data = await resp.json() as any[];
      if (Array.isArray(data)) {
        const gold = data.find((i: any) => i.metal === "gold" || i.symbol === "XAU");
        const price = gold?.price || gold?.ask;
        if (price && price > 1500) { res.json({ price: +price.toFixed(2), source: "metals.live" }); return; }
      }
    }
  } catch {}
  res.status(503).json({ error: "Gold price unavailable" });
});

router.get("/yahoo-price", async (req, res) => {
  const symbol = (req.query.symbol as string) || "";
  if (!symbol) { res.status(400).json({ error: "symbol required" }); return; }
  for (const host of ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]) {
    try {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1m&range=1d`;
      const resp = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; JJNexusPro/2.0)", "Accept": "application/json" }
      });
      if (!resp.ok) continue;
      const data = await resp.json() as any;
      const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
      if (price && price > 0) { res.json({ price: +price.toFixed(4), symbol }); return; }
    } catch { continue; }
  }
  res.status(503).json({ error: "Price unavailable", symbol });
});

router.get("/crypto", async (_req, res) => {
  try {
    const url = "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana,ripple,binancecoin,cardano,dogecoin,polkadot&vs_currencies=usd&include_24hr_change=true";
    const resp = await fetch(url, {
      headers: { "Accept": "application/json", "User-Agent": "JJNexusPro/2.0" },
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) { res.status(resp.status).json({ error: "Crypto fetch failed" }); return; }
    const data = await resp.json();
    res.setHeader("Cache-Control", "public, max-age=30");
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/cftc", async (req, res) => {
  try {
    const limit = req.query.limit || 500;
    const url = `https://publicreporting.cftc.gov/api/views/6dca-aqww/rows.json?$limit=${limit}&$order=report_date_as_yyyy_mm_dd+DESC`;
    const resp = await fetch(url, {
      headers: { "Accept": "application/json", "User-Agent": "JJNexusPro/2.0" }
    });
    if (!resp.ok) {
      res.status(resp.status).json({ error: "CFTC fetch failed", status: resp.status });
      return;
    }
    const data = await resp.json();
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── CFTC Contract-Filtered Proxy — fetches data for a single market by code ──
// Uses Socrata REST API which supports filtering by cftc_contract_market_code.
// This avoids downloading all 80k+ rows when only one market is needed.
router.get("/cftc-contract", async (req, res) => {
  try {
    const code = (req.query.code as string | undefined)?.trim();
    const limit = parseInt((req.query.limit as string) || "200", 10);
    if (!code) {
      res.status(400).json({ error: "Missing required query param: code" });
      return;
    }
    // Socrata JSON API — filtered, ordered, limited
    const url = `https://publicreporting.cftc.gov/resource/6dca-aqww.json?cftc_contract_market_code=${encodeURIComponent(code)}&$order=report_date_as_yyyy_mm_dd+DESC&$limit=${limit}`;
    const resp = await fetch(url, {
      headers: { "Accept": "application/json", "User-Agent": "JJNexusPro/2.0" },
      signal: AbortSignal.timeout(20000),
    });
    if (!resp.ok) {
      res.status(resp.status).json({ error: "CFTC fetch failed", status: resp.status });
      return;
    }
    const data = await resp.json();
    res.setHeader("Cache-Control", "public, max-age=3600"); // 1-hour cache — data released weekly
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── Central Bank Rates — Official APIs first, AI web_search second ────────────
router.get("/central-bank-rates", async (req, res) => {
  const forceRefresh = req.query.force === "true";
  // Serve from cache if still fresh (30 min TTL) — unless force=true busts the cache
  if (!forceRefresh && ratesCache && Date.now() - ratesCache.timestamp < RATES_TTL) {
    res.json({
      rates: ratesCache.data,
      cached: true,
      source: ratesCache.source,
      cacheAgeMinutes: Math.round((Date.now() - ratesCache.timestamp) / 60000),
      fetchedAt: new Date(ratesCache.timestamp).toISOString(),
    });
    return;
  }
  if (forceRefresh) {
    ratesCache = null;
    console.log("[central-bank-rates] Cache cleared by force=true — fetching fresh rates");
  }

  const today = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  console.log(`[central-bank-rates] Fetching live rates for ${today}...`);

  // ── Step 1: Hit official central bank APIs (free, no auth, real-time) ────────
  const [ecbRate, bocRate, rbaRate, rbnzRate] = await Promise.all([
    fetchECBRate(),      // EUR — ECB official data portal
    fetchBoCRate(),      // CAD — Bank of Canada Valet API
    fetchRBARate(),      // AUD — Reserve Bank of Australia
    fetchRBNZRate(),     // NZD — Reserve Bank of New Zealand
  ]);

  const officialRates: Record<string, number> = {};
  if (ecbRate !== null) { officialRates.EUR = ecbRate; console.log(`[central-bank-rates] ECB official: ${ecbRate}%`); }
  if (bocRate !== null) { officialRates.CAD = bocRate; console.log(`[central-bank-rates] BoC official: ${bocRate}%`); }
  if (rbaRate !== null) { officialRates.AUD = rbaRate; console.log(`[central-bank-rates] RBA official: ${rbaRate}%`); }
  if (rbnzRate !== null) { officialRates.NZD = rbnzRate; console.log(`[central-bank-rates] RBNZ official: ${rbnzRate}%`); }

  // ── Step 2: Anthropic web_search for the remaining currencies (USD, GBP, JPY, CHF) ─
  const integrationKey = process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY;
  const integrationBaseUrl = process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL;
  const groqKey = process.env.GROQ_API_KEY;

  const missingCurrencies = ["USD", "GBP", "JPY", "CHF"].filter(c => !(c in officialRates));
  const allCurrencies = ["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD"];

  if (integrationKey && integrationBaseUrl) {
    try {
      const client = new Anthropic({
        apiKey: integrationKey,
        baseURL: integrationBaseUrl,
        defaultHeaders: { "anthropic-beta": "web-search-2025-03-05" },
      });

      // Force web_search by asking for SPECIFIC searches — prevents training data fallback
      const searchTargets = missingCurrencies.length > 0
        ? missingCurrencies.map(c => {
            const names: Record<string, string> = {
              USD: "Federal Reserve federal funds rate",
              GBP: "Bank of England base rate",
              JPY: "Bank of Japan policy interest rate",
              CHF: "Swiss National Bank SNB policy rate",
            };
            return names[c] ?? c;
          })
        : ["Federal Reserve rate", "Bank of England rate", "Bank of Japan rate", "Swiss National Bank rate"];

      const prompt = `TODAY IS ${today}. You MUST use the web_search tool to find CURRENT official central bank policy rates.

REQUIRED SEARCHES (do not skip any):
${searchTargets.map((s, i) => `${i + 1}. Search for: "${s} ${new Date().getFullYear()} current"`).join("\n")}

After performing web searches, return ONLY this JSON (no markdown, no explanation):
{"USD":X.XX,"EUR":X.XX,"GBP":X.XX,"JPY":X.XX,"CHF":X.XX,"AUD":X.XX,"NZD":X.XX,"CAD":X.XX}

Rules:
- Values are decimal numbers (e.g. 4.25, not "4.25%")
- DO NOT use your training data — only use information found by web_search
- If you cannot find a rate via search, use null for that currency
- Japan BOJ rate is near 0% (0.1–0.5% range in 2026)
- Do not hallucinate rates`;

      const msg = await client.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 1024,
        tools: [{ type: "web_search_20250305" as any, name: "web_search" } as any],
        messages: [{ role: "user", content: prompt }],
      });

      let text = "";
      for (const b of msg.content) { if (b.type === "text") text += b.text; }

      const jsonMatch = text.match(/\{[^}]*"USD"[^}]*\}/s);
      if (jsonMatch) {
        const aiRates = JSON.parse(jsonMatch[0]) as Record<string, number>;
        // Merge: official APIs override AI for the currencies we have
        const merged: Record<string, number> = {};
        for (const c of allCurrencies) {
          if (officialRates[c] !== undefined) {
            merged[c] = officialRates[c];
          } else if (aiRates[c] !== undefined && aiRates[c] !== null) {
            merged[c] = aiRates[c];
          }
        }
        if (Object.keys(merged).length >= 6) {
          ratesCache = { data: merged, timestamp: Date.now(), source: "official_apis+web_search" };
          res.json({ rates: merged, cached: false, source: "official_apis+web_search", fetchedAt: new Date().toISOString() });
          return;
        }
      }
    } catch (e: any) {
      console.error("[central-bank-rates] Anthropic web_search failed:", e.message);
    }
  }

  // ── Step 3: If we got at least ECB + BoC from official APIs, use Groq for rest ─
  if (groqKey) {
    try {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "openai/gpt-oss-120b",
          max_tokens: 256,
          messages: [{
            role: "user",
            content: `Today is ${today}. Based on your knowledge of central bank policies and recent rate decisions, what are the current official policy rates for: Federal Reserve (USD), Bank of England (GBP), Bank of Japan (JPY), Swiss National Bank (CHF)? (Note: ECB EUR=${ecbRate ?? "unknown"}, RBA AUD=${rbaRate ?? "unknown"}, RBNZ NZD=${rbnzRate ?? "unknown"}, BoC CAD=${bocRate ?? "unknown"} are already known from official sources.) Return ONLY valid JSON: {"USD":X.XX,"GBP":X.XX,"JPY":X.XX,"CHF":X.XX}`
          }],
        }),
      });
      if (response.ok) {
        const d = await response.json() as any;
        const groqText = d.choices?.[0]?.message?.content || "";
        const jsonMatch = groqText.match(/\{[^}]*(?:"USD"|"GBP"|"JPY")[^}]*\}/s);
        if (jsonMatch) {
          const groqRates = JSON.parse(jsonMatch[0]) as Record<string, number>;
          const merged: Record<string, number> = { ...groqRates, ...officialRates };
          ratesCache = { data: merged, timestamp: Date.now(), source: "official_apis+groq" };
          res.json({ rates: merged, cached: false, source: "official_apis+groq", fetchedAt: new Date().toISOString() });
          return;
        }
      }
    } catch (e: any) {
      console.error("[central-bank-rates] Groq fallback failed:", e.message);
    }
  }

  // ── Step 4: Final fallback — May 2026 data merged with official API results ───
  const fallback: Record<string, number> = {
    USD: 3.75, EUR: ecbRate ?? 2.15, GBP: 4.00, JPY: 0.75,
    CHF: 0.00, AUD: rbaRate ?? 3.85, NZD: rbnzRate ?? 3.00, CAD: bocRate ?? 2.50,
  };
  ratesCache = { data: fallback, timestamp: Date.now(), source: "fallback" };
  res.json({ rates: fallback, cached: false, source: "fallback", fetchedAt: new Date().toISOString() });
});




// ── Arvis neural voice: fast TTS proxy with cache ──────────────────────────
const ttsCache = new Map<string, { buf: Buffer; at: number }>();
router.get("/tts", async (req, res) => {
  const text = String(req.query.text || "").slice(0, 220).trim();
  const voiceMap: Record<string, string> = { aria: "en", sonia: "en-GB", aussie: "en-AU", priya: "en-IN" };
  const tl = voiceMap[String(req.query.voice || "sonia")] || "en-GB";
  const cacheKey = `${tl}:${text}`;
  if (!text) { res.status(400).json({ error: "text required" }); return; }
  const cached = ttsCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 24 * 3600 * 1000) {
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(cached.buf);
    return;
  }
  try {
    const resp = await fetch(
      `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${tl}&q=${encodeURIComponent(text)}`,
      { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36" }, signal: AbortSignal.timeout(10000) },
    );
    if (!resp.ok) { res.status(502).json({ error: `TTS upstream ${resp.status}` }); return; }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (ttsCache.size > 300) ttsCache.clear();
    ttsCache.set(cacheKey, { buf, at: Date.now() });
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(buf);
  } catch (e: any) {
    res.status(502).json({ error: e.message || "TTS failed" });
  }
});

// ── YouTube playlist import (no API key): parse public playlist page ───────
router.get("/youtube-playlist", async (req, res) => {
  const raw = String(req.query.id || req.query.url || "");
  const listMatch = raw.match(/[?&]list=([A-Za-z0-9_-]+)/) || raw.match(/^([A-Za-z0-9_-]{10,})$/);
  const videoMatch = raw.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([A-Za-z0-9_-]{11})/);
  if (!listMatch && !videoMatch) { res.status(400).json({ error: "Paste a YouTube playlist or video URL" }); return; }
  const headers = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36", "Accept-Language": "en-US,en;q=0.9" };
  try {
    if (listMatch) {
      const listId = listMatch[1];
      const resp = await fetch(`https://www.youtube.com/playlist?list=${listId}`, { headers, signal: AbortSignal.timeout(15000) });
      if (!resp.ok) { res.status(502).json({ error: `YouTube returned ${resp.status}` }); return; }
      const html = await resp.text();
      const titleMatch = html.match(/<title>([^<]+) - YouTube<\/title>/);
      const tracks: Array<{ youtubeId: string; title: string; artist: string }> = [];
      const seen = new Set<string>();
      for (const block of html.split('"playlistVideoRenderer"').slice(1)) {
        if (tracks.length >= 200) break;
        const idMatch = block.match(/"videoId":"([A-Za-z0-9_-]{11})"/);
        if (!idMatch || seen.has(idMatch[1])) continue;
        const titleMatch2 = block.match(/"title":\{"runs":\[\{"text":"([^"]+)"/);
        const artistMatch = block.match(/"shortBylineText":\{"runs":\[\{"text":"([^"]+)"/);
        seen.add(idMatch[1]);
        tracks.push({
          youtubeId: idMatch[1],
          title: (titleMatch2?.[1] || `Video ${idMatch[1]}`).replace(/\\u0026/g, "&"),
          artist: artistMatch?.[1] || "YouTube",
        });
      }
      if (!tracks.length) {
        const ids = [...html.matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g)].map(x => x[1]);
        for (const id of [...new Set(ids)].slice(0, 200)) tracks.push({ youtubeId: id, title: `Video ${id}`, artist: "YouTube" });
      }
      if (!tracks.length) { res.status(502).json({ error: "No videos found — playlist may be private" }); return; }
      res.json({ playlistId: listId, name: titleMatch?.[1]?.trim() || "Imported Playlist", tracks });
      return;
    }
    const videoId = videoMatch![1];
    const resp = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`, { headers, signal: AbortSignal.timeout(10000) });
    const meta = resp.ok ? await resp.json() as any : null;
    res.json({ playlistId: null, name: meta?.title || "Single Video", tracks: [{ youtubeId: videoId, title: meta?.title || `Video ${videoId}`, artist: meta?.author_name || "YouTube" }] });
  } catch (e: any) {
    res.status(502).json({ error: e.message || "YouTube import failed" });
  }
});

// ── Macro data: policy rates + last change + CPI + GDP + unemployment ──────
// Sources: FRED (Federal Reserve Bank of St. Louis) CSV, official central
// bank APIs (ECB/BoC/RBA/RBNZ overrides), World Bank. No AI-guessed numbers.
let macroCache: { data: any; timestamp: number } | null = null;
const MACRO_TTL = 6 * 60 * 60 * 1000;

async function fetchFredSeries(seriesId: string, attempt = 0): Promise<Array<{ date: string; value: number }>> {
  try {
    const start = new Date(Date.now() - 4 * 365 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const resp = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${seriesId}&cosd=${start}`, {
      headers: { "User-Agent": "JJNexusPro/2.0", Accept: "text/csv" },
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) {
      if (attempt < 1) { await new Promise(r => setTimeout(r, 500)); return fetchFredSeries(seriesId, attempt + 1); }
      return [];
    }
    const text = await resp.text();
    const rows: Array<{ date: string; value: number }> = [];
    for (const line of text.trim().split("\n").slice(1)) {
      const [date, raw] = line.split(",");
      const value = Number(raw);
      if (date && Number.isFinite(value)) rows.push({ date, value });
    }
    if (!rows.length && attempt < 1) { await new Promise(r => setTimeout(r, 500)); return fetchFredSeries(seriesId, attempt + 1); }
    return rows;
  } catch {
    if (attempt < 1) { await new Promise(r => setTimeout(r, 500)); return fetchFredSeries(seriesId, attempt + 1); }
    return [];
  }
}

function lastChange(rows: Array<{ date: string; value: number }>) {
  if (!rows.length) return null;
  const current = rows[rows.length - 1];
  for (let i = rows.length - 2; i >= 0; i--) {
    if (Math.abs(rows[i].value - current.value) > 0.001) {
      return {
        current: current.value, currentDate: current.date,
        previous: rows[i].value,
        changeBps: Math.round((current.value - rows[i].value) * 100),
        changeDate: rows[i + 1].date,
      };
    }
  }
  return { current: current.value, currentDate: current.date, previous: current.value, changeBps: 0, changeDate: rows[0].date };
}

async function fetchWorldBank(country: string, indicator: string): Promise<{ value: number; year: string } | null> {
  try {
    const resp = await fetch(`https://api.worldbank.org/v2/country/${country}/indicator/${indicator}?format=json&per_page=8`, {
      headers: { Accept: "application/json", "User-Agent": "JJNexusPro/2.0" },
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) return null;
    const data = await resp.json() as any;
    const rows = Array.isArray(data?.[1]) ? data[1] : [];
    const hit = rows.find((r: any) => r?.value !== null && r?.value !== undefined);
    return hit ? { value: +Number(hit.value).toFixed(2), year: String(hit.date) } : null;
  } catch { return null; }
}

const MACRO_MAP: Record<string, { policy: string[]; cpi: string[]; wb: string }> = {
  USD: { policy: ["DFEDTARU", "IRSTCI01USM156N"], cpi: ["CPIAUCSL"], wb: "USA" },
  EUR: { policy: ["ECBDFR", "IRSTCI01EZM156N"], cpi: ["CP0000EZ19M086NEST"], wb: "EMU" },
  GBP: { policy: ["IRSTCI01GBM156N"], cpi: ["GBRCPIALLMINMEI"], wb: "GBR" },
  JPY: { policy: ["IRSTCI01JPM156N"], cpi: ["JPNCPIALLMINMEI"], wb: "JPN" },
  CHF: { policy: ["IRSTCI01CHM156N"], cpi: ["CHECPIALLMINMEI"], wb: "CHE" },
  AUD: { policy: ["IRSTCI01AUM156N"], cpi: ["AUSCPIALLQINMEI"], wb: "AUS" },
  NZD: { policy: ["IRSTCI01NZM156N"], cpi: ["NZLCPIALLQINMEI"], wb: "NZL" },
  CAD: { policy: ["IRSTCI01CAM156N"], cpi: ["CANCPIALLMINMEI"], wb: "CAN" },
};

async function fetchBoERate(): Promise<number | null> {
  try {
    const resp = await fetch("https://www.bankofengland.co.uk/boeapps/database/fromshowcolumns.asp?Travel=SU&into=GBP&SeriesCodes=IUDBEDR&UsingCodes=Y&CSVF=TN&UsingCodes=Y&VPD=Y", {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; JJNexusPro/2.0)", Accept: "text/csv" },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) return null;
    const lines = (await resp.text()).trim().split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      const parts = lines[i].split(",");
      if (!/\d/.test(parts[0] || "")) continue;
      const v = Number(parts[1]);
      if (Number.isFinite(v) && v > 0 && v < 20) return v;
    }
    return null;
  } catch { return null; }
}
async function fetchSNBRate(): Promise<number | null> {
  try {
    const resp = await fetch("https://data.snb.ch/api/cube/snbgwdzid/data/csv/en?dimSel=D0(LZ)", {
      headers: { "User-Agent": "JJNexusPro/2.0", Accept: "text/csv" },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) return null;
    const lines = (await resp.text()).trim().split("\n").filter(l => l.includes(";"));
    for (let i = lines.length - 1; i >= 0; i--) {
      const parts = lines[i].split(";");
      const v = Number(parts[parts.length - 1].replace(/"/g, ""));
      if (Number.isFinite(v) && v > -2 && v < 20) return v;
    }
    return null;
  } catch { return null; }
}

router.get("/macro-data", async (req, res) => {
  const force = req.query.force === "true";
  if (!force && macroCache && Date.now() - macroCache.timestamp < MACRO_TTL) {
    res.json({ ...macroCache.data, cached: true });
    return;
  }
  const [ecbRate, bocRate, rbaRate, rbnzRate, boeRate, snbRate] = await Promise.all([
    fetchECBRate(), fetchBoCRate(), fetchRBARate(), fetchRBNZRate(), fetchBoERate(), fetchSNBRate(),
  ]);
  const official: Record<string, number | null> = { EUR: ecbRate, CAD: bocRate, AUD: rbaRate, NZD: rbnzRate, GBP: boeRate, CHF: snbRate };
  const currencies: Record<string, any> = {};
  await Promise.all(Object.entries(MACRO_MAP).map(async ([code, cfg]) => {
    let policyRows: Array<{ date: string; value: number }> = [];
    let policySeries = "";
    for (const series of cfg.policy) {
      policyRows = await fetchFredSeries(series);
      if (policyRows.length) { policySeries = series; break; }
    }
    let cpiRows: Array<{ date: string; value: number }> = [];
    let cpiSeries = "";
    for (const series of cfg.cpi) {
      cpiRows = await fetchFredSeries(series);
      if (cpiRows.length) { cpiSeries = series; break; }
    }
    const [gdp, unemployment, cpiAnnual] = await Promise.all([
      fetchWorldBank(cfg.wb, "NY.GDP.MKTP.KD.ZG"),
      fetchWorldBank(cfg.wb, "SL.UEM.TOTL.ZS"),
      fetchWorldBank(cfg.wb, "FP.CPI.TOTL.ZG"),
    ]);
    const change = lastChange(policyRows);
    const officialRate = official[code];
    const policyRate = officialRate ?? change?.current ?? null;
    const cpiYoy = (() => {
      if (cpiRows.length < 13) return null;
      const latest = cpiRows[cpiRows.length - 1];
      const target = new Date(latest.date); target.setFullYear(target.getFullYear() - 1);
      const prior = [...cpiRows].reverse().find(r => Math.abs(new Date(r.date).getTime() - target.getTime()) < 45 * 24 * 3600 * 1000);
      return prior && prior.value > 0 ? +(((latest.value - prior.value) / prior.value) * 100).toFixed(2) : null;
    })();
    const cpi = cpiYoy !== null
      ? { value: cpiYoy, date: cpiRows[cpiRows.length - 1].date, source: `FRED ${cpiSeries} CPI index, y/y computed` }
      : cpiAnnual
        ? { value: cpiAnnual.value, date: cpiAnnual.year, source: "World Bank annual CPI" }
        : null;
    currencies[code] = {
      policyRate,
      policyRateDate: officialRate !== null && officialRate !== undefined ? new Date().toISOString().slice(0, 10) : change?.currentDate ?? null,
      policySource: officialRate !== null && officialRate !== undefined ? "Official central bank API" : policySeries ? `FRED ${policySeries}` : null,
      previousRate: change?.previous ?? null,
      lastChangeBps: change?.changeBps ?? null,
      lastChangeDate: change?.changeDate ?? null,
      lastDecision: change ? (change.changeBps > 0 ? "Hike" : change.changeBps < 0 ? "Cut" : "Hold") : null,
      cpi,
      gdpGrowth: gdp ? { value: gdp.value, year: gdp.year, source: "World Bank annual GDP growth" } : null,
      unemployment: unemployment ? { value: unemployment.value, year: unemployment.year, source: "World Bank annual unemployment" } : null,
      realRate: policyRate !== null && cpi ? +(policyRate - cpi.value).toFixed(2) : null,
    };
  }));
  const data = { currencies, fetchedAt: new Date().toISOString(), cached: false };
  macroCache = { data, timestamp: Date.now() };
  res.json(data);
});

// ── Volatility radar: ATR, realised vol, range expansion per pair ──────────
let volCache: { data: any; timestamp: number } | null = null;
const VOL_TTL = 5 * 60 * 1000;
async function fetchYahooCandles(symbol: string, interval: string, range: string) {
  const yahooSym = YAHOO_SYMBOL_MAP[symbol] ?? `${symbol}=X`;
  for (const host of ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]) {
    try {
      const resp = await fetch(`https://${host}/v8/finance/chart/${encodeURIComponent(yahooSym)}?interval=${interval}&range=${range}`, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; JJNexusPro/2.0)", Accept: "application/json" },
        signal: AbortSignal.timeout(12000),
      });
      if (!resp.ok) continue;
      const data = await resp.json() as any;
      const result = data?.chart?.result?.[0];
      if (!result) continue;
      const q = result.indicators?.quote?.[0] ?? {};
      const candles = (result.timestamp ?? []).map((t: number, i: number) => ({
        time: t, open: q.open?.[i], high: q.high?.[i], low: q.low?.[i], close: q.close?.[i],
      })).filter((c: any) => [c.open, c.high, c.low, c.close].every((v: any) => typeof v === "number"));
      if (candles.length) return candles;
    } catch { continue; }
  }
  return [];
}
router.get("/volatility", async (_req, res) => {
  if (volCache && Date.now() - volCache.timestamp < VOL_TTL) { res.json({ ...volCache.data, cached: true }); return; }
  const pairs = ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "USDCHF", "AUDUSD", "USDCAD", "NZDUSD", "GBPJPY", "BTCUSD"];
  const pipSize = (p: string) => p === "XAUUSD" ? 0.1 : p === "BTCUSD" ? 1 : p.includes("JPY") ? 0.01 : 0.0001;
  const results: any[] = [];
  for (let i = 0; i < pairs.length; i += 5) {
    await Promise.all(pairs.slice(i, i + 5).map(async pair => {
      const [daily, hourly] = await Promise.all([
        fetchYahooCandles(pair, "1d", "6mo"),
        fetchYahooCandles(pair, "1h", "5d"),
      ]);
      if (daily.length < 30) return;
      const trs = daily.slice(1).map((c: any, j: number) => Math.max(c.high - c.low, Math.abs(c.high - daily[j].close), Math.abs(c.low - daily[j].close)));
      const atr14 = trs.slice(-14).reduce((a: number, b: number) => a + b, 0) / Math.min(14, trs.length);
      const atrSeries = trs.map((_: number, j: number) => {
        const window = trs.slice(Math.max(0, j - 13), j + 1);
        return window.reduce((a: number, b: number) => a + b, 0) / window.length;
      });
      const atrPctile = Math.round(100 * atrSeries.filter((v: number) => v <= atr14).length / atrSeries.length);
      const ranges = daily.map((c: any) => c.high - c.low);
      const todayRange = ranges[ranges.length - 1];
      const avgRange20 = ranges.slice(-21, -1).reduce((a: number, b: number) => a + b, 0) / Math.min(20, ranges.length - 1);
      const returns = daily.slice(1).map((c: any, j: number) => Math.log(c.close / daily[j].close));
      const mean = returns.slice(-20).reduce((a: number, b: number) => a + b, 0) / 20;
      const realisedVol20 = Math.sqrt(returns.slice(-20).reduce((a: number, b: number) => a + (b - mean) ** 2, 0) / 19) * Math.sqrt(252) * 100;
      const hourlyRanges = hourly.slice(-24).map((c: any) => (c.high - c.low) / pipSize(pair));
      const last = daily[daily.length - 1];
      const prev = daily[daily.length - 2];
      results.push({
        pair,
        price: last.close,
        dayChangePct: +(((last.close - prev.close) / prev.close) * 100).toFixed(3),
        atrPips: +(atr14 / pipSize(pair)).toFixed(1),
        atrPercentile: atrPctile,
        todayRangePips: +(todayRange / pipSize(pair)).toFixed(1),
        rangeExpansion: avgRange20 > 0 ? +(todayRange / avgRange20).toFixed(2) : null,
        realisedVol20Pct: +realisedVol20.toFixed(2),
        hourlyHeatPips: hourlyRanges.length ? +Math.max(...hourlyRanges).toFixed(1) : null,
        regime: atrPctile >= 80 ? "EXPANDING" : atrPctile >= 55 ? "ACTIVE" : atrPctile >= 30 ? "NORMAL" : "COMPRESSED",
        candles: daily.length,
      });
    }));
  }
  results.sort((a, b) => b.atrPercentile - a.atrPercentile);
  const data = { pairs: results, fetchedAt: new Date().toISOString(), source: "Yahoo Finance daily/hourly candles", cached: false };
  volCache = { data, timestamp: Date.now() };
  res.json(data);
});

// ── Official central bank API fetchers — free, no auth needed ─────────────────

async function fetchECBRate(): Promise<number | null> {
  try {
    const url = "https://data-api.ecb.europa.eu/service/data/FM/B.U2.EUR.4F.KR.MRR_FR.LEV?lastNObservations=1&format=jsondata";
    const resp = await fetch(url, {
      headers: { "Accept": "application/json", "User-Agent": "JJNexusPro/2.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const data = await resp.json() as any;
    const obs = data?.dataSets?.[0]?.series?.["0:0:0:0:0:0"]?.observations;
    if (!obs) return null;
    const keys = Object.keys(obs).sort((a, b) => +b - +a);
    const latest = obs[keys[0]]?.[0];
    if (typeof latest === "number" && latest >= 0 && latest < 20) return latest;
    return null;
  } catch { return null; }
}

async function fetchBoCRate(): Promise<number | null> {
  // Bank of Canada Valet API — official, free, JSON
  // V39079 = Target for the overnight rate
  try {
    const url = "https://www.bankofcanada.ca/valet/observations/V39079/json?recent=1";
    const resp = await fetch(url, {
      headers: { "Accept": "application/json", "User-Agent": "JJNexusPro/2.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const data = await resp.json() as any;
    const obs = data?.observations;
    if (!Array.isArray(obs) || obs.length === 0) return null;
    const val = obs[obs.length - 1]?.V39079?.v;
    if (val !== undefined && !isNaN(+val)) return +val;
    return null;
  } catch { return null; }
}

async function fetchRBARate(): Promise<number | null> {
  // Reserve Bank of Australia — F1 table (cash rate target)
  try {
    const url = "https://www.rba.gov.au/statistics/tables/json/f1.json";
    const resp = await fetch(url, {
      headers: { "Accept": "application/json", "User-Agent": "JJNexusPro/2.0" },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) return null;
    const data = await resp.json() as any;
    // RBA F1 JSON: find cash rate target series
    const series = data?.series ?? data?.data;
    if (!series) return null;
    // Look for the cash rate target
    for (const key of Object.keys(series)) {
      const s = series[key];
      const title = (s?.title ?? s?.name ?? "").toLowerCase();
      if (title.includes("cash rate") && title.includes("target")) {
        const obs = s?.observations ?? s?.values;
        if (Array.isArray(obs) && obs.length > 0) {
          const last = obs[obs.length - 1];
          const v = Array.isArray(last) ? last[1] : last?.value;
          if (v !== undefined && !isNaN(+v) && +v >= 0 && +v < 20) return +v;
        }
      }
    }
    return null;
  } catch { return null; }
}

async function fetchRBNZRate(): Promise<number | null> {
  // Reserve Bank of New Zealand — B2 table (official cash rate)
  try {
    const url = "https://www.rbnz.govt.nz/api/v1/series/B2/observations?recent=1";
    const resp = await fetch(url, {
      headers: { "Accept": "application/json", "User-Agent": "JJNexusPro/2.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const data = await resp.json() as any;
    // Try to extract the latest OCR value
    const observations = data?.observations ?? data?.data;
    if (Array.isArray(observations) && observations.length > 0) {
      const last = observations[observations.length - 1];
      const v = last?.value ?? last?.[1];
      if (v !== undefined && !isNaN(+v) && +v >= 0 && +v < 20) return +v;
    }
    return null;
  } catch { return null; }
}

// ── RSS proxy — fetch RSS feeds server-side to avoid CORS ────────────────────
router.get("/rss", async (req, res) => {
  const url = (req.query.url as string) || "";
  if (!url) { res.status(400).json({ error: "url required" }); return; }
  try {
    const resp = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; JJNexusPro/2.0; RSS Reader)",
        "Accept": "application/rss+xml, application/xml, text/xml, */*",
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) { res.status(resp.status).json({ error: "RSS fetch failed" }); return; }
    const xml = await resp.text();
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.send(xml);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── FX News Headlines (multi-source with fallback) ────────────────────────────
let newsCache: { data: any[]; timestamp: number } | null = null;
const NEWS_TTL = 30 * 1000; // 30 seconds — fast refresh for market-sensitive news

// ── All news sources fetched simultaneously in parallel ───────────────────────
// Only sources confirmed reachable from the server are listed here.
// Note: FinancialJuice has no public RSS (WebSocket-only feed).
//       FXStreet, DailyFX, CNBC, BabyPips block server-side requests (403).
const FX_NEWS_SOURCES = [
  // FX-specific — highest signal, fastest-moving
  { name: "ForexLive",     url: "https://www.forexlive.com/feed/news",                         category: "FX News",    timeout: 6000 },
  { name: "ForexCrunch",   url: "https://www.forexcrunch.com/feed/",                            category: "FX Analysis", timeout: 8000 },
  // Macro / markets
  { name: "Investing.com", url: "https://www.investing.com/rss/news.rss",                      category: "Markets",    timeout: 6000 },
  { name: "MarketWatch",   url: "https://feeds.content.dowjones.io/public/rss/mw_topstories",  category: "Markets",    timeout: 6000 },
  { name: "WSJ Markets",   url: "https://feeds.a.dj.com/rss/RSSMarketsMain.xml",               category: "Markets",    timeout: 6000 },
  { name: "Yahoo Finance", url: "https://finance.yahoo.com/rss/topfinstories",                 category: "Markets",    timeout: 6000 },
  { name: "ZeroHedge",     url: "https://feeds.feedburner.com/zerohedge/feed",                 category: "Markets",    timeout: 6000 },
  // General business
  { name: "Reuters",       url: "https://feeds.reuters.com/reuters/businessNews",               category: "Business",   timeout: 6000 },
  { name: "BBC Business",  url: "https://feeds.bbci.co.uk/news/business/rss.xml",              category: "Business",   timeout: 6000 },
];

const HTML_ENTITIES: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#039;": "'",
  "&apos;": "'", "&nbsp;": " ", "&#8217;": "'", "&#8216;": "'",
  "&#8220;": '"', "&#8221;": '"', "&#8211;": "–", "&#8212;": "—",
};

function decodeHtml(str: string): string {
  return str.replace(/&[a-zA-Z0-9#]+;/g, e => HTML_ENTITIES[e] ?? e);
}

function stripTags(str: string): string {
  return str.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

// Parses both RSS <item> and Atom <entry> formats
function parseXmlFeed(xml: string, sourceName: string, defaultCategory: string): any[] {
  const items: any[] = [];
  // Detect format: Atom uses <entry>, RSS uses <item>
  const isAtom = xml.includes("<feed") || xml.includes("<entry>");
  const blockTag = isAtom ? "entry" : "item";
  const blockRegex = new RegExp(`<${blockTag}[^>]*>([\\s\\S]*?)<\\/${blockTag}>`, "g");
  let match;

  while ((match = blockRegex.exec(xml)) !== null && items.length < 15) {
    const block = match[1];

    const getText = (tag: string): string => {
      // CDATA
      const cdataM = block.match(new RegExp(`<${tag}(?:[^>]*)><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>`));
      if (cdataM) return cdataM[1].trim();
      // Normal tag
      const normM = block.match(new RegExp(`<${tag}(?:[^>]*)>([\\s\\S]*?)<\\/${tag}>`));
      if (normM) return stripTags(normM[1]).trim();
      return "";
    };

    const getAttr = (tag: string, attr: string): string => {
      const m = block.match(new RegExp(`<${tag}[^>]+${attr}="([^"]+)"`));
      return m ? m[1] : "";
    };

    const title = decodeHtml(getText("title")).slice(0, 200);
    if (!title || title.length < 4) continue;

    // Link: Atom uses <link href="..."> or <link>url</link>; RSS uses <link>
    const link = getAttr("link", "href") ||
      getText("link") ||
      block.match(/<link>([^<\s][^<]*)<\/link>/)?.[1]?.trim() || "";

    // Date: try multiple fields
    const rawDate = getText("pubDate") || getText("dc:date") ||
      getText("published") || getText("updated") || "";
    const ts = rawDate ? new Date(rawDate).getTime() : Date.now();

    // Description/summary
    const desc = decodeHtml(
      stripTags(getText("description") || getText("summary") || getText("content") || "")
    ).slice(0, 220);

    const category = decodeHtml(getText("category") || getText("dc:subject") || defaultCategory);

    items.push({
      title,
      link,
      pubDate: rawDate,
      description: desc,
      category,
      source: sourceName,
      timestamp: isNaN(ts) ? Date.now() : ts,
    });
  }
  return items;
}

// Fetch a single source with its own configured timeout
async function fetchSource(source: { name: string; url: string; category: string; timeout?: number }): Promise<any[]> {
  try {
    const resp = await fetch(source.url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept": "application/rss+xml, application/xml, text/xml, application/atom+xml, */*",
        "Accept-Language": "en-US,en;q=0.9",
        "Cache-Control": "no-cache",
        "Referer": new URL(source.url).origin,
      },
      signal: AbortSignal.timeout(source.timeout ?? 6000),
    });
    if (!resp.ok) {
      return [];
    }
    const xml = await resp.text();
    return parseXmlFeed(xml, source.name, source.category);
  } catch {
    return [];
  }
}

router.get("/fxstreet-news", async (_req, res) => {
  // Serve from cache if fresh
  if (newsCache && Date.now() - newsCache.timestamp < NEWS_TTL) {
    res.setHeader("Cache-Control", "public, max-age=15");
    res.json(newsCache.data);
    return;
  }

  // Fetch ALL sources simultaneously in parallel — fastest possible
  const results = await Promise.allSettled(FX_NEWS_SOURCES.map(fetchSource));

  const allItems: any[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") allItems.push(...r.value);
  }

  if (allItems.length === 0) {
    // All sources failed — return stale cache if available
    if (newsCache) { res.json(newsCache.data); return; }
    res.status(503).json({ error: "All news sources unavailable" });
    return;
  }

  // Deduplicate by title (normalized), sort newest first
  const seen = new Set<string>();
  const deduped = allItems
    .filter(item => {
      const key = item.title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 60); // cap at 60 articles

  newsCache = { data: deduped, timestamp: Date.now() };
  res.setHeader("Cache-Control", "public, max-age=15");
  res.json(deduped);
});

export default router;
