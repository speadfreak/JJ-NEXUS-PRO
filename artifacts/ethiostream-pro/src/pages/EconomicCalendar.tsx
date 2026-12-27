import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Calendar, Clock, Brain, TrendingUp, TrendingDown, Minus,
  RefreshCcw, Zap, BarChart2, Activity, ArrowUpRight, ArrowDownRight,
  Globe, X, Radio, AlertTriangle, ChevronRight, Flame, Target, Newspaper, ExternalLink
} from 'lucide-react';

// ─── Interfaces ──────────────────────────────────────────────────────────────

interface CalendarEvent {
  title: string;
  country: string;
  date: string;
  impact: string;
  forecast: string;
  previous: string;
  actual: string;
}

interface PipImpact {
  pair: string;
  bearPips: number;
  bullPips: number;
  direction: 'bull' | 'bear' | 'neutral';
  correlation: 'direct' | 'inverse';
  note: string;
}

interface HistoricalPrecedent {
  date: string;
  actual: string;
  forecast: string;
  beat: boolean;
  pairMoves: { pair: string; pips: number; direction: 'up' | 'down' }[];
}

interface ImpactAnalysis {
  loading: boolean;
  aiText: string;
  pipImpacts: PipImpact[];
  precedents: HistoricalPrecedent[];
  surprise: SurpriseAnalysis;
  tradeSetup: {
    pair: string;
    bias: 'BUY' | 'SELL' | 'WAIT';
    entry: string;
    sl: string;
    tp1: string;
    tp2: string;
    rr: string;
    confidence: number;
    rationale: string;
  } | null;
}

interface NewsItem {
  title: string;
  link: string;
  pubDate: string;
  description: string;
  category: string;
  timestamp: number;
}

// ─── Static Data ─────────────────────────────────────────────────────────────

const CURRENCY_FLAGS: Record<string, string> = {
  USD: '🇺🇸', EUR: '🇪🇺', GBP: '🇬🇧', JPY: '🇯🇵', AUD: '🇦🇺',
  CAD: '🇨🇦', CHF: '🇨🇭', NZD: '🇳🇿', CNY: '🇨🇳'
};

const HIGH_IMPACT_KEYWORDS = ['NFP', 'Non-Farm', 'CPI', 'FOMC', 'GDP', 'PMI', 'Retail Sales', 'Interest Rate', 'Rate Decision', 'Unemployment'];

const EVENT_PIP_DATABASE: Record<string, { pairs: PipImpact[]; precedents: HistoricalPrecedent[]; primaryPair: string }> = {
  'NFP': {
    primaryPair: 'XAUUSD',
    pairs: [
      { pair: 'XAUUSD', bearPips: 380, bullPips: 420, direction: 'neutral', correlation: 'inverse', note: 'Strong jobs = USD up = Gold down. Weak jobs = Gold surges.' },
      { pair: 'EURUSD', bearPips: 90, bullPips: 100, direction: 'neutral', correlation: 'inverse', note: 'Beat NFP = USD strength = EURUSD drops.' },
      { pair: 'GBPUSD', bearPips: 95, bullPips: 105, direction: 'neutral', correlation: 'inverse', note: 'Highly sensitive to USD strength.' },
      { pair: 'USDJPY', bearPips: 80, bullPips: 85, direction: 'neutral', correlation: 'direct', note: 'Beat = USDJPY rallies toward 150+.' },
      { pair: 'USDCAD', bearPips: 70, bullPips: 75, direction: 'neutral', correlation: 'direct', note: 'CAD is oil-linked but reacts strongly.' },
    ],
    precedents: [
      { date: 'Apr 2026', actual: '228K', forecast: '185K', beat: true, pairMoves: [{ pair: 'XAUUSD', pips: -412, direction: 'down' }, { pair: 'EURUSD', pips: -98, direction: 'down' }] },
      { date: 'Mar 2026', actual: '151K', forecast: '160K', beat: false, pairMoves: [{ pair: 'XAUUSD', pips: 340, direction: 'up' }, { pair: 'EURUSD', pips: 72, direction: 'up' }] },
      { date: 'Feb 2026', actual: '206K', forecast: '195K', beat: true, pairMoves: [{ pair: 'XAUUSD', pips: -290, direction: 'down' }, { pair: 'EURUSD', pips: -84, direction: 'down' }] },
    ]
  },
  'CPI': {
    primaryPair: 'XAUUSD',
    pairs: [
      { pair: 'XAUUSD', bearPips: 280, bullPips: 310, direction: 'neutral', correlation: 'direct', note: 'High CPI = Fed hike fears = Gold drops initially, then rallies.' },
      { pair: 'EURUSD', bearPips: 65, bullPips: 75, direction: 'neutral', correlation: 'inverse', note: 'Hot CPI = USD strength = EURUSD lower.' },
      { pair: 'GBPUSD', bearPips: 70, bullPips: 80, direction: 'neutral', correlation: 'inverse', note: 'Sensitive to inflation expectations.' },
      { pair: 'USDJPY', bearPips: 55, bullPips: 65, direction: 'neutral', correlation: 'direct', note: 'Hot CPI pushes USDJPY higher on rate differential.' },
      { pair: 'USDCHF', bearPips: 45, bullPips: 55, direction: 'neutral', correlation: 'direct', note: 'CHF is safe haven like gold — moves inversely.' },
    ],
    precedents: [
      { date: 'Apr 2026', actual: '0.3%', forecast: '0.2%', beat: true, pairMoves: [{ pair: 'XAUUSD', pips: -245, direction: 'down' }, { pair: 'USDJPY', pips: 68, direction: 'up' }] },
      { date: 'Mar 2026', actual: '0.1%', forecast: '0.3%', beat: false, pairMoves: [{ pair: 'XAUUSD', pips: 280, direction: 'up' }, { pair: 'EURUSD', pips: 72, direction: 'up' }] },
      { date: 'Feb 2026', actual: '0.4%', forecast: '0.3%', beat: true, pairMoves: [{ pair: 'XAUUSD', pips: -190, direction: 'down' }, { pair: 'EURUSD', pips: -58, direction: 'down' }] },
    ]
  },
  'FOMC': {
    primaryPair: 'XAUUSD',
    pairs: [
      { pair: 'XAUUSD', bearPips: 550, bullPips: 600, direction: 'neutral', correlation: 'inverse', note: 'Hawkish = massive Gold dump. Dovish pivot = explosive Gold rally.' },
      { pair: 'EURUSD', bearPips: 130, bullPips: 150, direction: 'neutral', correlation: 'inverse', note: 'Largest single-event mover for EURUSD after NFP.' },
      { pair: 'GBPUSD', bearPips: 120, bullPips: 140, direction: 'neutral', correlation: 'inverse', note: 'Volatile — can move 150+ pips in minutes.' },
      { pair: 'USDJPY', bearPips: 100, bullPips: 120, direction: 'neutral', correlation: 'direct', note: 'Rate differential play — massive moves.' },
      { pair: 'USDCHF', bearPips: 90, bullPips: 110, direction: 'neutral', correlation: 'direct', note: 'Reacts strongly on rate path signals.' },
    ],
    precedents: [
      { date: 'Mar 2026', actual: 'Hold 4.25%', forecast: 'Hold', beat: true, pairMoves: [{ pair: 'XAUUSD', pips: 380, direction: 'up' }, { pair: 'EURUSD', pips: 95, direction: 'up' }] },
      { date: 'Jan 2026', actual: 'Hold 4.25%', forecast: 'Hold', beat: false, pairMoves: [{ pair: 'XAUUSD', pips: -420, direction: 'down' }, { pair: 'USDJPY', pips: 88, direction: 'up' }] },
      { date: 'Dec 2025', actual: 'Cut 25bp', forecast: 'Hold', beat: true, pairMoves: [{ pair: 'XAUUSD', pips: 520, direction: 'up' }, { pair: 'EURUSD', pips: 130, direction: 'up' }] },
    ]
  },
  'GDP': {
    primaryPair: 'EURUSD',
    pairs: [
      { pair: 'EURUSD', bearPips: 60, bullPips: 70, direction: 'neutral', correlation: 'direct', note: 'Beat = currency of origin strengthens.' },
      { pair: 'GBPUSD', bearPips: 55, bullPips: 65, direction: 'neutral', correlation: 'direct', note: 'UK GDP is high-impact for GBP pairs.' },
      { pair: 'XAUUSD', bearPips: 120, bullPips: 130, direction: 'neutral', correlation: 'inverse', note: 'Strong GDP = risk-on = Gold slightly lower.' },
      { pair: 'USDJPY', bearPips: 40, bullPips: 50, direction: 'neutral', correlation: 'direct', note: 'USD GDP beat = USDJPY higher.' },
    ],
    precedents: [
      { date: 'Q1 2026', actual: '2.4%', forecast: '2.1%', beat: true, pairMoves: [{ pair: 'EURUSD', pips: 58, direction: 'up' }, { pair: 'USDJPY', pips: 42, direction: 'up' }] },
      { date: 'Q4 2025', actual: '2.3%', forecast: '2.5%', beat: false, pairMoves: [{ pair: 'EURUSD', pips: -65, direction: 'down' }, { pair: 'XAUUSD', pips: 145, direction: 'up' }] },
    ]
  },
  'ECB': {
    primaryPair: 'EURUSD',
    pairs: [
      { pair: 'EURUSD', bearPips: 120, bullPips: 130, direction: 'neutral', correlation: 'direct', note: 'Hawkish ECB = EUR strength. Dovish = sell EURUSD.' },
      { pair: 'GBPUSD', bearPips: 40, bullPips: 50, direction: 'neutral', correlation: 'inverse', note: 'Indirect — EUR moves affect GBP correlation.' },
      { pair: 'XAUUSD', bearPips: 150, bullPips: 180, direction: 'neutral', correlation: 'inverse', note: 'ECB dovish = USD relatively stronger = Gold pressure.' },
      { pair: 'EURGBP', bearPips: 55, bullPips: 65, direction: 'neutral', correlation: 'direct', note: 'Most direct ECB play.' },
    ],
    precedents: [
      { date: 'Apr 2026', actual: 'Cut 25bp', forecast: 'Cut', beat: true, pairMoves: [{ pair: 'EURUSD', pips: -80, direction: 'down' }, { pair: 'XAUUSD', pips: 95, direction: 'up' }] },
      { date: 'Mar 2026', actual: 'Hold 3.75%', forecast: 'Cut', beat: true, pairMoves: [{ pair: 'EURUSD', pips: 125, direction: 'up' }, { pair: 'EURGBP', pips: 48, direction: 'up' }] },
    ]
  },
  'BOE': {
    primaryPair: 'GBPUSD',
    pairs: [
      { pair: 'GBPUSD', bearPips: 130, bullPips: 145, direction: 'neutral', correlation: 'direct', note: 'Hawkish BOE = GBP surge. Dovish = heavy sell-off.' },
      { pair: 'EURGBP', bearPips: 65, bullPips: 75, direction: 'neutral', correlation: 'inverse', note: 'BOE hike = EURGBP drops.' },
      { pair: 'GBPJPY', bearPips: 180, bullPips: 200, direction: 'neutral', correlation: 'direct', note: 'High volatility — 200+ pip moves common.' },
      { pair: 'XAUUSD', bearPips: 80, bullPips: 90, direction: 'neutral', correlation: 'inverse', note: 'Indirect USD reaction.' },
    ],
    precedents: [
      { date: 'May 2026', actual: 'Cut 25bp', forecast: 'Hold', beat: false, pairMoves: [{ pair: 'GBPUSD', pips: -135, direction: 'down' }, { pair: 'GBPJPY', pips: -198, direction: 'down' }] },
      { date: 'Mar 2026', actual: 'Hold 4.75%', forecast: 'Cut', beat: true, pairMoves: [{ pair: 'GBPUSD', pips: 142, direction: 'up' }, { pair: 'EURGBP', pips: -68, direction: 'down' }] },
    ]
  },
  'PMI': {
    primaryPair: 'EURUSD',
    pairs: [
      { pair: 'EURUSD', bearPips: 35, bullPips: 45, direction: 'neutral', correlation: 'direct', note: 'Above 50 = expansion = currency strength.' },
      { pair: 'GBPUSD', bearPips: 35, bullPips: 42, direction: 'neutral', correlation: 'direct', note: 'UK PMI directly impacts GBP.' },
      { pair: 'USDJPY', bearPips: 25, bullPips: 30, direction: 'neutral', correlation: 'direct', note: 'US PMI = USD direction.' },
      { pair: 'XAUUSD', bearPips: 80, bullPips: 90, direction: 'neutral', correlation: 'inverse', note: 'Strong PMI = risk-on = Gold softer.' },
    ],
    precedents: [
      { date: 'May 2026', actual: '51.2', forecast: '49.8', beat: true, pairMoves: [{ pair: 'EURUSD', pips: 38, direction: 'up' }, { pair: 'XAUUSD', pips: -85, direction: 'down' }] },
      { date: 'Apr 2026', actual: '48.7', forecast: '50.1', beat: false, pairMoves: [{ pair: 'EURUSD', pips: -42, direction: 'down' }, { pair: 'XAUUSD', pips: 98, direction: 'up' }] },
    ]
  },
  'Retail Sales': {
    primaryPair: 'EURUSD',
    pairs: [
      { pair: 'EURUSD', bearPips: 40, bullPips: 50, direction: 'neutral', correlation: 'inverse', note: 'US Retail Sales beat = USD up = EURUSD down.' },
      { pair: 'GBPUSD', bearPips: 38, bullPips: 48, direction: 'neutral', correlation: 'inverse', note: 'Consumer spending gauge.' },
      { pair: 'USDJPY', bearPips: 30, bullPips: 40, direction: 'neutral', correlation: 'direct', note: 'Consumer strength = rate hike expectations.' },
      { pair: 'XAUUSD', bearPips: 120, bullPips: 140, direction: 'neutral', correlation: 'inverse', note: 'Strong economy = reduced Gold safe-haven demand.' },
    ],
    precedents: [
      { date: 'Apr 2026', actual: '0.4%', forecast: '0.3%', beat: true, pairMoves: [{ pair: 'EURUSD', pips: -45, direction: 'down' }, { pair: 'XAUUSD', pips: -130, direction: 'down' }] },
      { date: 'Mar 2026', actual: '-0.2%', forecast: '0.1%', beat: false, pairMoves: [{ pair: 'EURUSD', pips: 48, direction: 'up' }, { pair: 'XAUUSD', pips: 155, direction: 'up' }] },
    ]
  },
  'Unemployment': {
    primaryPair: 'EURUSD',
    pairs: [
      { pair: 'EURUSD', bearPips: 45, bullPips: 55, direction: 'neutral', correlation: 'inverse', note: 'Lower unemployment = USD strength = EURUSD lower.' },
      { pair: 'GBPUSD', bearPips: 40, bullPips: 50, direction: 'neutral', correlation: 'inverse', note: 'Labor market health.' },
      { pair: 'XAUUSD', bearPips: 180, bullPips: 200, direction: 'neutral', correlation: 'inverse', note: 'Higher unemployment = recession fears = Gold safe-haven demand.' },
      { pair: 'USDJPY', bearPips: 38, bullPips: 45, direction: 'neutral', correlation: 'direct', note: 'Strong jobs = rate path higher.' },
    ],
    precedents: [
      { date: 'May 2026', actual: '4.2%', forecast: '4.0%', beat: false, pairMoves: [{ pair: 'EURUSD', pips: 55, direction: 'up' }, { pair: 'XAUUSD', pips: 195, direction: 'up' }] },
      { date: 'Apr 2026', actual: '4.0%', forecast: '4.1%', beat: true, pairMoves: [{ pair: 'EURUSD', pips: -42, direction: 'down' }, { pair: 'XAUUSD', pips: -168, direction: 'down' }] },
    ]
  },
};

// ─── Forex Trading Sessions (UTC times) ──────────────────────────────────────

const SESSIONS = [
  { name: 'Sydney',   flag: '🇦🇺', open: 21, close: 6,  color: '#4ade80' },  // 21:00–06:00 UTC
  { name: 'Tokyo',    flag: '🇯🇵', open: 0,  close: 9,  color: '#60a5fa' },  // 00:00–09:00 UTC
  { name: 'London',   flag: '🇬🇧', open: 7,  close: 16, color: '#f472b6' },  // 07:00–16:00 UTC
  { name: 'New York', flag: '🇺🇸', open: 12, close: 21, color: '#fbbf24' },  // 12:00–21:00 UTC
];

function getActiveSessions(now: Date) {
  const utcH = now.getUTCHours() + now.getUTCMinutes() / 60;
  return SESSIONS.map(s => {
    let active: boolean;
    if (s.open > s.close) {
      active = utcH >= s.open || utcH < s.close;
    } else {
      active = utcH >= s.open && utcH < s.close;
    }
    return { ...s, active };
  });
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getEventDatabase(title: string) {
  const keys = Object.keys(EVENT_PIP_DATABASE);
  const match = keys.find(k => title.includes(k));
  return match ? EVENT_PIP_DATABASE[match] : null;
}

function getDefaultPipImpacts(country: string): PipImpact[] {
  const pairMap: Record<string, string[]> = {
    USD: ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY'],
    EUR: ['EURUSD', 'EURGBP', 'EURJPY', 'XAUUSD'],
    GBP: ['GBPUSD', 'EURGBP', 'GBPJPY', 'XAUUSD'],
    JPY: ['USDJPY', 'GBPJPY', 'EURJPY', 'XAUUSD'],
    AUD: ['AUDUSD', 'AUDNZD', 'AUDJPY', 'XAUUSD'],
    CAD: ['USDCAD', 'CADJPY', 'EURCAD', 'XAUUSD'],
  };
  const sensitivity: Record<string, number> = { XAUUSD: 140, GBPJPY: 90, EURJPY: 70, USDJPY: 55, GBPUSD: 50, EURUSD: 45 };
  return (pairMap[country] || ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD']).map(pair => ({
    pair,
    bearPips: sensitivity[pair] ?? 40,
    bullPips: Math.round((sensitivity[pair] ?? 40) * 1.1),
    direction: 'neutral' as const,
    correlation: 'direct' as const,
    note: `Moderate sensitivity to ${country} economic data releases.`
  }));
}

function getLivePrice(pair: string): number {
  try {
    const stored = localStorage.getItem('jjnexus_prices');
    if (stored) {
      const prices = JSON.parse(stored);
      if (prices[pair]) return prices[pair];
    }
  } catch {}
  const defaults: Record<string, number> = {
    XAUUSD: 4725, EURUSD: 1.0845, GBPUSD: 1.2634, USDJPY: 149.5,
    AUDUSD: 0.6421, USDCAD: 1.3654, USDCHF: 0.8932, GBPJPY: 188.4
  };
  return defaults[pair] || 1.0;
}


// ─── Surprise + confidence engine (real values only) ─────────────────────────
export interface SurpriseAnalysis {
  released: boolean;
  actual: number | null;
  forecast: number | null;
  previous: number | null;
  surprise: number | null;          // actual - forecast, native units
  surprisePct: number | null;       // surprise relative to forecast/previous scale
  currencyBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'PENDING';
  magnitude: 'HUGE' | 'STRONG' | 'MODERATE' | 'SMALL' | 'IN LINE' | 'PENDING';
  confidence: number;               // 0-92, computed — never hardcoded
  breakdown: { label: string; points: number; max: number }[];
  verdict: string;
}

export function parseEconomicValue(raw: string): number | null {
  if (!raw) return null;
  const text = raw.trim().replace(/,/g, '');
  const match = text.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  let value = parseFloat(match[0]);
  const suffix = text.slice((match.index ?? 0) + match[0].length).trim().toUpperCase();
  if (suffix.startsWith('K')) value *= 1_000;
  else if (suffix.startsWith('M')) value *= 1_000_000;
  else if (suffix.startsWith('B')) value *= 1_000_000_000;
  else if (suffix.startsWith('T')) value *= 1_000_000_000_000;
  return Number.isFinite(value) ? value : null;
}

/** +1 when a higher print strengthens the currency, -1 when it weakens it. */
function eventPolarity(title: string): number {
  const t = title.toLowerCase();
  if (/unemployment rate|jobless claims|continuing claims|initial claims/.test(t)) return -1;
  return 1; // growth, jobs added, inflation (hawkish), PMI, sales, rates...
}

export function analyzeSurprise(event: CalendarEvent, now = new Date()): SurpriseAnalysis {
  const actual = parseEconomicValue(event.actual);
  const forecast = parseEconomicValue(event.forecast);
  const previous = parseEconomicValue(event.previous);
  const impactPoints = event.impact === 'HIGH' ? 25 : event.impact === 'MEDIUM' ? 15 : 8;
  const breakdown: { label: string; points: number; max: number }[] = [
    { label: `Impact (${event.impact})`, points: impactPoints, max: 25 },
  ];

  if (actual === null) {
    const ms = new Date(event.date).getTime() - now.getTime();
    const proximity = ms <= 0 ? 12 : ms < 3600_000 ? 15 : ms < 6 * 3600_000 ? 10 : ms < 24 * 3600_000 ? 6 : 3;
    breakdown.push(
      { label: 'Forecast available', points: forecast !== null ? 15 : 0, max: 15 },
      { label: 'Previous available', points: previous !== null ? 10 : 0, max: 10 },
      { label: 'Release proximity', points: proximity, max: 15 },
    );
    const confidence = Math.min(65, breakdown.reduce((sum, b) => sum + b.points, 0));
    return {
      released: false, actual, forecast, previous, surprise: null, surprisePct: null,
      currencyBias: 'PENDING', magnitude: 'PENDING', confidence, breakdown,
      verdict: `Pre-release readiness ${confidence}% — directional confidence unlocks when the actual prints.`,
    };
  }

  const surprise = forecast !== null ? actual - forecast : null;
  const scale = Math.max(Math.abs(forecast ?? 0), Math.abs(previous ?? 0), 0.1);
  const surprisePct = surprise !== null ? (surprise / scale) * 100 : null;
  const signed = (surprisePct ?? 0) * eventPolarity(event.title);
  const absPct = Math.abs(surprisePct ?? 0);
  const magnitude: SurpriseAnalysis['magnitude'] =
    surprise === null ? 'MODERATE' : absPct >= 40 ? 'HUGE' : absPct >= 20 ? 'STRONG' : absPct >= 8 ? 'MODERATE' : absPct >= 2 ? 'SMALL' : 'IN LINE';
  const currencyBias: SurpriseAnalysis['currencyBias'] =
    surprise === null || absPct < 2 ? 'NEUTRAL' : signed > 0 ? 'BULLISH' : 'BEARISH';

  const surprisePoints = surprise === null ? 8 : Math.min(35, Math.round(6 + Math.sqrt(absPct) * 5.2));
  const ageHours = Math.max(0, (now.getTime() - new Date(event.date).getTime()) / 3600_000);
  const freshness = ageHours < 2 ? 15 : ageHours < 24 ? 10 : ageHours < 72 ? 5 : 2;
  const trendAlign = previous !== null && forecast !== null && Math.sign(actual - previous) === Math.sign(surprise ?? 0) && surprise !== 0 ? 10 : 4;
  breakdown.push(
    { label: `Surprise size (${magnitude.toLowerCase()})`, points: surprisePoints, max: 35 },
    { label: 'Forecast benchmark', points: forecast !== null ? 12 : 0, max: 12 },
    { label: 'Trend vs previous', points: trendAlign, max: 10 },
    { label: 'Freshness', points: freshness, max: 15 },
  );
  const confidence = Math.max(5, Math.min(92, breakdown.reduce((sum, b) => sum + b.points, 0)));
  return {
    released: true, actual, forecast, previous, surprise, surprisePct,
    currencyBias, magnitude, confidence, breakdown,
    verdict: surprise === null
      ? `Released at ${event.actual} with no forecast benchmark — ${event.country} bias ${currencyBias.toLowerCase()}, confidence ${confidence}%.`
      : `${event.title} printed ${event.actual} vs ${event.forecast} forecast (${surprisePct !== null && surprisePct >= 0 ? '+' : ''}${surprisePct?.toFixed(1)}% surprise, ${magnitude.toLowerCase()}) → ${event.country} ${currencyBias.toLowerCase()} with ${confidence}% confidence.`,
  };
}

function buildTradeSetup(event: CalendarEvent, pipData: PipImpact[]): ImpactAnalysis['tradeSetup'] {
  const db = getEventDatabase(event.title);
  if (!db && !pipData.length) return null;
  const primary = db?.primaryPair || pipData[0]?.pair || 'XAUUSD';
  const price = getLivePrice(primary);
  const surprise = analyzeSurprise(event);
  let bias: 'BUY' | 'SELL' | 'WAIT' = 'WAIT';
  if (surprise.currencyBias === 'BULLISH' || surprise.currencyBias === 'BEARISH') {
    const bullish = surprise.currencyBias === 'BULLISH';
    if (primary === 'XAUUSD') bias = bullish && event.country === 'USD' ? 'SELL' : bullish ? 'BUY' : event.country === 'USD' ? 'BUY' : 'SELL';
    else if (primary.startsWith(event.country)) bias = bullish ? 'BUY' : 'SELL';
    else if (primary.endsWith(event.country)) bias = bullish ? 'SELL' : 'BUY';
    else {
      const d = pipData.find(p => p.pair === primary);
      bias = (d?.correlation === 'inverse') === bullish ? 'SELL' : 'BUY';
    }
  }
  const volScale = surprise.magnitude === 'HUGE' ? 1.8 : surprise.magnitude === 'STRONG' ? 1.4 : surprise.magnitude === 'MODERATE' ? 1.15 : 1;
  const slPips = (primary === 'XAUUSD' ? 25 : primary.includes('JPY') ? 0.35 : 0.0035) * volScale;
  const tp1Pips = slPips * 1.5;
  const tp2Pips = slPips * 3;
  const dec = (n: number) => primary === 'XAUUSD' ? n.toFixed(2) : primary.includes('JPY') ? n.toFixed(3) : n.toFixed(5);
  return {
    pair: primary, bias, rr: '1:2', confidence: surprise.confidence,
    entry: dec(price),
    sl: bias === 'BUY' ? dec(price - slPips) : dec(price + slPips),
    tp1: bias === 'BUY' ? dec(price + tp1Pips) : dec(price - tp1Pips),
    tp2: bias === 'BUY' ? dec(price + tp2Pips) : dec(price - tp2Pips),
    rationale: surprise.verdict + (bias === 'WAIT' ? ' Wait for the print, then trade the surprise direction.' : ` Setup: ${bias} ${primary}, stop scaled ×${volScale} for ${surprise.magnitude.toLowerCase()} surprise volatility.`),
  };
}

function getResultColor(actual: string, forecast: string) {
  if (!actual || !forecast) return '';
  const a = parseFloat(actual.replace(/[^0-9.-]/g, ''));
  const f = parseFloat(forecast.replace(/[^0-9.-]/g, ''));
  if (isNaN(a) || isNaN(f)) return 'text-gray-400';
  return a > f ? 'text-emerald-400' : 'text-red-400';
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return '';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 48) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h > 0) return `${h}h ${m}m ${String(sec).padStart(2, '0')}s`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}

type EventStatus = 'upcoming' | 'live' | 'awaiting' | 'beat' | 'miss' | 'neutral';

function getEventStatus(ev: CalendarEvent, now: Date): EventStatus {
  const evTime = new Date(ev.date).getTime();
  const diff = evTime - now.getTime();
  const actual = (ev.actual || '').trim();
  if (actual) {
    const rc = getResultColor(actual, ev.forecast);
    if (rc === 'text-emerald-400') return 'beat';
    if (rc === 'text-red-400') return 'miss';
    return 'neutral';
  }
  if (diff > 0 && diff <= 5 * 60 * 1000) return 'live';
  if (diff <= 0) return 'awaiting';
  return 'upcoming';
}

const STATUS_CONFIG: Record<EventStatus, { label: string; color: string; pulse: boolean; bg: string }> = {
  upcoming: { label: 'UPCOMING',  color: 'text-gray-400',    pulse: false, bg: 'bg-gray-500/10' },
  live:     { label: '🔴 LIVE',   color: 'text-red-300',     pulse: true,  bg: 'bg-red-500/15' },
  awaiting: { label: 'PENDING',   color: 'text-amber-400',   pulse: false, bg: 'bg-amber-500/10' },
  beat:     { label: '✓ BEAT',    color: 'text-emerald-400', pulse: false, bg: 'bg-emerald-500/10' },
  miss:     { label: '✗ MISS',    color: 'text-red-400',     pulse: false, bg: 'bg-red-500/10' },
  neutral:  { label: 'RELEASED',  color: 'text-gray-400',    pulse: false, bg: 'bg-gray-500/10' },
};

const IMPACT_BORDER: Record<string, string> = {
  HIGH:   'border-l-red-500',
  MEDIUM: 'border-l-amber-500',
  LOW:    'border-l-gray-600',
};

const IMPACT_DOT: Record<string, string> = {
  HIGH:   'bg-red-500',
  MEDIUM: 'bg-amber-500',
  LOW:    'bg-gray-500',
};

// ─── Main Component ───────────────────────────────────────────────────────────

export default function EconomicCalendar() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [dataSource, setDataSource] = useState<'live' | 'fallback'>('live');
  const [calendarMeta, setCalendarMeta] = useState<{ source?: string; actualsCount?: number; total?: number }>({});
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [currencyFilter, setCurrencyFilter] = useState<string>('ALL');
  const [impactFilter, setImpactFilter] = useState<string>('ALL');
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [impactAnalysis, setImpactAnalysis] = useState<ImpactAnalysis | null>(null);
  const [now, setNow] = useState(new Date());
  const [sessions, setSessions] = useState(() => getActiveSessions(new Date()));
  const [news, setNews] = useState<NewsItem[]>([]);
  const [newsLoading, setNewsLoading] = useState(true);
  const [newsError, setNewsError] = useState<string | null>(null);

  // Second-precision clock (drives countdown + live session detection)
  useEffect(() => {
    const tick = setInterval(() => {
      const n = new Date();
      setNow(n);
      setSessions(getActiveSessions(n));
    }, 1000);
    return () => clearInterval(tick);
  }, []);

  const fetchCalendar = useCallback(async (force = false) => {
    setLoading(true);
    setFetchError(null);
    try {
      const url = force ? '/api/proxy/calendar?force=true' : '/api/proxy/calendar';
      const res = await fetch(url, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = await res.json();
      // Handle new { events, _meta } response format
      const data = Array.isArray(raw) ? raw : (raw.events || []);
      const meta = raw._meta || {};
      if (meta.source) setCalendarMeta(meta);
      if (!Array.isArray(data) || data.length === 0) throw new Error('Empty response');
      setEvents(data.map((ev: any) => ({
        ...ev,
        country: (() => {
          const c = (ev.country || '').trim();
          if (!c || c.toLowerCase() === 'all') return 'WORLD';
          return c.toUpperCase();
        })(),
        impact: ev.impact?.toUpperCase() || 'LOW',
        actual: ev.actual || '',
      })));
      setDataSource('live');
    } catch (e: any) {
      // Honest failure: no invented events. Keep any previously loaded real data.
      setDataSource('fallback');
      setFetchError(e.message);
    }
    setLoading(false);
  }, []);

  const fetchNews = useCallback(async () => {
    setNewsLoading(true);
    setNewsError(null);
    try {
      const res = await fetch('/api/proxy/fxstreet-news', {
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data) || data.length === 0) throw new Error('No news available');
      setNews(data.sort((a: NewsItem, b: NewsItem) => b.timestamp - a.timestamp));
    } catch (e: any) {
      setNewsError(e.message);
    } finally {
      setNewsLoading(false);
    }
  }, []);

  // Auto-refresh every 5 minutes
  useEffect(() => {
    fetchCalendar();
    const iv = setInterval(() => fetchCalendar(), 5 * 60 * 1000);
    return () => clearInterval(iv);
  }, [fetchCalendar]);

  // News auto-refresh every 90 seconds
  useEffect(() => {
    fetchNews();
    const iv = setInterval(() => fetchNews(), 90 * 1000);
    return () => clearInterval(iv);
  }, [fetchNews]);

  const analyzeImpact = async (event: CalendarEvent) => {
    setSelectedEvent(event);
    const db = getEventDatabase(event.title);
    const pipImpacts = db?.pairs || getDefaultPipImpacts(event.country);
    const surprise = analyzeSurprise(event);
    const currencyBullish = surprise.currencyBias === 'BULLISH' ? true : surprise.currencyBias === 'BEARISH' ? false : null;
    const directedImpacts = pipImpacts.map(p => {
      if (currencyBullish === null) return { ...p, direction: 'neutral' as const };
      let pairBullish: boolean;
      if (p.pair === 'XAUUSD') pairBullish = event.country === 'USD' ? !currencyBullish : currencyBullish;
      else if (p.pair.startsWith(event.country)) pairBullish = currencyBullish;
      else if (p.pair.endsWith(event.country)) pairBullish = !currencyBullish;
      else pairBullish = (p.correlation === 'inverse') !== currencyBullish;
      return { ...p, direction: pairBullish ? 'bull' as const : 'bear' as const };
    });
    const tradeSetup = buildTradeSetup(event, directedImpacts);
    const precedents = db?.precedents || [];
    setImpactAnalysis({ loading: true, aiText: '', pipImpacts: directedImpacts, precedents, tradeSetup, surprise });

    try {
      const response = await fetch('/api/analysis/event-impact', {
        method: 'POST',
        headers: (() => {
          const h: Record<string, string> = { 'Content-Type': 'application/json' };
          if (typeof window !== 'undefined') {
            const ant = localStorage.getItem('jjnexus_api_key') || localStorage.getItem('jjnexus_anthropic_key');
            if (ant) h['x-anthropic-key'] = ant;
            const groq = localStorage.getItem('jjnexus_groq_key');
            if (groq) h['x-groq-key'] = groq;
          }
          return h;
        })(),
        body: JSON.stringify({
          eventTitle: event.title, country: event.country, impact: event.impact,
          forecast: event.forecast, previous: event.previous, actual: event.actual,
          pair: db?.primaryPair || (event.country === 'USD' ? 'XAUUSD' : `${event.country}USD`),
          surprise: surprise.verdict,
        }),
      });
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let text = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const line of decoder.decode(value).split('\n')) {
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6));
              if (data.content) {
                text += data.content;
                setImpactAnalysis(prev => prev ? { ...prev, loading: false, aiText: text } : prev);
              }
            } catch {}
          }
        }
      }
    } catch {
      setImpactAnalysis(prev => prev ? { ...prev, loading: false, aiText: 'AI analysis temporarily unavailable — use the pip impact data and trade setup above.' } : prev);
    }
  };

  // Derived data
  const filtered = useMemo(() => {
    return events
      .filter(ev => {
        if (currencyFilter !== 'ALL' && ev.country !== currencyFilter) return false;
        if (impactFilter !== 'ALL' && ev.impact !== impactFilter) return false;
        return true;
      })
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [events, currencyFilter, impactFilter]);

  const currencies = useMemo(() =>
    ['ALL', ...Array.from(new Set(events.map(e => e.country))).sort()],
    [events]
  );

  // Group events by local date string (e.g. "Mon Jun 13")
  const groupedByDay = useMemo(() => {
    const groups: Record<string, CalendarEvent[]> = {};
    for (const ev of filtered) {
      const key = new Date(ev.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      if (!groups[key]) groups[key] = [];
      groups[key].push(ev);
    }
    return Object.entries(groups);
  }, [filtered]);

  // Next high-impact upcoming event
  const nextHigh = useMemo(() =>
    events
      .filter(ev => ev.impact === 'HIGH' && !ev.actual && new Date(ev.date) > now)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())[0],
    [events, now]
  );

  const nextHighMs = nextHigh ? new Date(nextHigh.date).getTime() - now.getTime() : 0;

  // Stats
  const todayStr = now.toDateString();
  const todayHigh = events.filter(ev => new Date(ev.date).toDateString() === todayStr && ev.impact === 'HIGH').length;
  const weekHigh  = events.filter(ev => ev.impact === 'HIGH').length;
  const released  = events.filter(ev => !!(ev.actual || '').trim()).length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col gap-4 max-w-[1400px] mx-auto w-full"
    >
      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div className="bg-[hsl(var(--card))] rounded-xl border border-[rgba(212,175,55,0.2)] overflow-hidden">
        {/* Top strip: title + sessions */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 pb-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[rgba(212,175,55,0.12)] border border-[rgba(212,175,55,0.25)] flex items-center justify-center">
              <Calendar className="w-5 h-5 text-[var(--gold)]" />
            </div>
            <div>
              <h1 className="font-serif text-lg text-[var(--gold)] font-bold tracking-widest leading-none">ECONOMIC CALENDAR</h1>
              <p className="text-xs text-gray-500 mt-0.5 leading-none">
                {dataSource === 'live'
                  ? <span className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      Live · {calendarMeta.source || 'ForexFactory'}
                      {calendarMeta.actualsCount !== undefined && (
                        <span className="text-emerald-500/80">{calendarMeta.actualsCount}/{calendarMeta.total} released</span>
                      )}
                    </span>
                  : <span className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                      Feed unavailable — retrying
                    </span>}
                &nbsp;·&nbsp;Auto-refresh 5m
              </p>
            </div>
          </div>

          {/* Trading Sessions */}
          <div className="flex items-center gap-2 flex-wrap">
            {sessions.map(s => (
              <div
                key={s.name}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium transition-all ${
                  s.active
                    ? 'border-transparent text-black'
                    : 'border-white/10 text-gray-600 bg-black/20'
                }`}
                style={s.active ? { backgroundColor: s.color + '33', borderColor: s.color + '66', color: s.color } : {}}
              >
                {s.active && <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: s.color }} />}
                {s.flag} {s.name}
              </div>
            ))}
            <button
              onClick={() => fetchCalendar(true)}
              disabled={loading}
              className="ml-1 p-1.5 rounded-lg border border-[rgba(212,175,55,0.2)] text-[var(--gold)] hover:bg-[rgba(212,175,55,0.1)] transition-colors disabled:opacity-40"
              title="Force refresh"
            >
              <RefreshCcw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Next high-impact countdown hero */}
        {nextHigh && (
          <div className="mx-4 mb-4 rounded-lg bg-gradient-to-r from-red-950/60 via-red-900/30 to-transparent border border-red-500/30 p-3 flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <div className="flex items-center gap-2 shrink-0">
              <Flame className="w-4 h-4 text-red-400" />
              <span className="text-xs font-bold text-red-400 uppercase tracking-wider">Next HIGH</span>
            </div>
            <div className="flex-1 min-w-0">
              <span className="text-sm font-bold text-white">{CURRENCY_FLAGS[nextHigh.country] || '🌐'} {nextHigh.title}</span>
              <span className="text-xs text-gray-400 ml-2">
                {new Date(nextHigh.date).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
            <div className="font-mono text-xl font-black text-red-300 shrink-0 tabular-nums">
              {formatCountdown(nextHighMs)}
            </div>
            {/* Progress bar */}
            <div className="hidden sm:block w-24 h-1.5 bg-red-900/40 rounded-full overflow-hidden shrink-0">
              <motion.div
                className="h-full bg-red-500 rounded-full"
                style={{ width: `${Math.max(3, Math.min(100, 100 - (nextHighMs / (24 * 3600 * 1000)) * 100))}%` }}
              />
            </div>
          </div>
        )}

        {/* Stats strip */}
        <div className="grid grid-cols-3 divide-x divide-white/5 border-t border-white/5">
          {[
            { label: 'HIGH TODAY', value: todayHigh, color: 'text-red-400' },
            { label: 'HIGH THIS WEEK', value: weekHigh, color: 'text-amber-400' },
            { label: 'RELEASED', value: released, color: 'text-emerald-400' },
          ].map(stat => (
            <div key={stat.label} className="px-4 py-2 text-center">
              <div className={`text-lg font-black font-mono ${stat.color}`}>{stat.value}</div>
              <div className="text-[10px] uppercase tracking-widest text-gray-600">{stat.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Filter Bar ──────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Currency pills */}
        <div className="flex items-center gap-1 flex-wrap">
          <Globe className="w-3.5 h-3.5 text-gray-500 mr-1" />
          {currencies.map(c => (
            <button
              key={c}
              onClick={() => setCurrencyFilter(c)}
              className={`px-2.5 py-1 rounded-full text-xs font-bold transition-all border ${
                currencyFilter === c
                  ? 'bg-[rgba(212,175,55,0.2)] text-[var(--gold)] border-[rgba(212,175,55,0.4)]'
                  : 'text-gray-500 border-white/10 hover:border-white/20 hover:text-white'
              }`}
            >
              {c !== 'ALL' && CURRENCY_FLAGS[c] ? `${CURRENCY_FLAGS[c]} ` : ''}{c}
            </button>
          ))}
        </div>
        <div className="h-4 w-px bg-white/10 mx-1" />
        {/* Impact pills */}
        {[
          { label: 'ALL', color: '' },
          { label: 'HIGH', color: 'text-red-400 border-red-500/40 bg-red-500/10' },
          { label: 'MEDIUM', color: 'text-amber-400 border-amber-500/40 bg-amber-500/10' },
          { label: 'LOW', color: 'text-gray-400 border-gray-600/40 bg-gray-600/10' },
        ].map(({ label, color }) => (
          <button
            key={label}
            onClick={() => setImpactFilter(label)}
            className={`px-2.5 py-1 rounded-full text-xs font-bold transition-all border ${
              impactFilter === label
                ? (color || 'bg-[rgba(212,175,55,0.2)] text-[var(--gold)] border-[rgba(212,175,55,0.4)]')
                : 'text-gray-500 border-white/10 hover:border-white/20 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
        {fetchError && (
          <span className="text-xs text-amber-500 flex items-center gap-1 ml-2">
            <AlertTriangle className="w-3 h-3" />
            Live feed unavailable — no data shown, retrying automatically
          </span>
        )}
      </div>

      {/* ── Live News Feed ───────────────────────────────────────────────────── */}
      <div className="bg-[hsl(var(--card))] rounded-xl border border-[rgba(212,175,55,0.15)] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/5">
          <div className="flex items-center gap-2">
            <Newspaper className="w-4 h-4 text-[var(--gold)]" />
            <span className="text-xs font-black uppercase tracking-widest text-[var(--gold)]">Live Market News</span>
            {!newsLoading && !newsError && (
              <span className="text-[10px] text-gray-600 font-mono">ForexLive · FXStreet · Reuters · BBC · {news.length} headlines</span>
            )}
          </div>
          <button
            onClick={fetchNews}
            disabled={newsLoading}
            className="p-1 rounded text-gray-600 hover:text-[var(--gold)] transition-colors disabled:opacity-40"
            title="Refresh news"
          >
            <RefreshCcw className={`w-3 h-3 ${newsLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {newsLoading && news.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-4 text-gray-600 text-xs">
            <RefreshCcw className="w-3.5 h-3.5 animate-spin" />
            Fetching live headlines…
          </div>
        ) : newsError && news.length === 0 ? (
          <div className="flex items-center gap-2 px-4 py-3 text-amber-500 text-xs">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            News feed temporarily unavailable — check back shortly
          </div>
        ) : (
          <div className="divide-y divide-white/[0.04] max-h-52 overflow-y-auto">
            {news.slice(0, 10).map((item, i) => {
              const ageMs = Date.now() - item.timestamp;
              const ageMins = Math.floor(ageMs / 60000);
              const ageStr = ageMins < 1 ? 'just now' : ageMins < 60 ? `${ageMins}m ago` : `${Math.floor(ageMins / 60)}h ago`;
              return (
                <motion.div
                  key={item.title + item.timestamp}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: i * 0.03 }}
                  className="flex items-start gap-3 px-4 py-2.5 hover:bg-white/[0.025] transition-colors group"
                >
                  <div className="shrink-0 mt-0.5">
                    <div className="w-1.5 h-1.5 rounded-full bg-[var(--gold)] opacity-60 mt-1" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-gray-200 leading-snug group-hover:text-white transition-colors line-clamp-2">
                      {item.title}
                    </div>
                    {item.description && (
                      <div className="text-[10px] text-gray-600 mt-0.5 line-clamp-1">{item.description}</div>
                    )}
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[10px] text-gray-700 font-mono">{ageStr}</span>
                      <span className="text-[10px] text-gray-700">·</span>
                      <span className="text-[10px] text-gray-700">{item.category}</span>
                    </div>
                  </div>
                  {item.link && (
                    <a
                      href={item.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={e => e.stopPropagation()}
                      className="shrink-0 p-1 rounded opacity-0 group-hover:opacity-100 text-gray-600 hover:text-[var(--gold)] transition-all"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Main area: timeline + impact panel ──────────────────────────────── */}
      <div className="flex gap-4 items-start">

        {/* Event timeline */}
        <div className="flex-1 min-w-0 space-y-4">
          {loading && events.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 gap-3 bg-[hsl(var(--card))] rounded-xl border border-white/5">
              <RefreshCcw className="w-7 h-7 animate-spin text-[var(--gold)]" />
              <p className="text-sm text-gray-500">Fetching live economic data…</p>
            </div>
          ) : groupedByDay.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 gap-3 bg-[hsl(var(--card))] rounded-xl border border-white/5">
              <Globe className="w-7 h-7 text-gray-600" />
              <p className="text-sm text-gray-500">No events match the current filters</p>
            </div>
          ) : groupedByDay.map(([dayLabel, dayEvents]) => {
            const isToday = dayEvents.some(ev => new Date(ev.date).toDateString() === now.toDateString());
            return (
              <div key={dayLabel}>
                {/* Day header */}
                <div className="flex items-center gap-3 mb-2">
                  <div className={`text-xs font-black uppercase tracking-widest px-3 py-1 rounded-full ${
                    isToday
                      ? 'bg-[rgba(212,175,55,0.15)] text-[var(--gold)] border border-[rgba(212,175,55,0.3)]'
                      : 'text-gray-600 bg-black/30'
                  }`}>
                    {isToday ? '⚡ TODAY' : dayLabel}
                  </div>
                  <div className="flex-1 h-px bg-white/5" />
                  <span className="text-xs text-gray-700">{dayEvents.length} event{dayEvents.length !== 1 ? 's' : ''}</span>
                </div>

                {/* Event cards */}
                <div className="space-y-1.5">
                  {dayEvents.map((ev, i) => {
                    const status = getEventStatus(ev, now);
                    const cfg = STATUS_CONFIG[status];
                    const ms = new Date(ev.date).getTime() - now.getTime();
                    const hasPipData = !!getEventDatabase(ev.title);
                    const isSelected = selectedEvent?.title === ev.title && selectedEvent?.date === ev.date;

                    return (
                      <motion.div
                        key={ev.title + ev.date}
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.02 }}
                        onClick={() => analyzeImpact(ev)}
                        className={`group relative flex items-center gap-3 p-3.5 rounded-lg bg-[hsl(var(--card))] border-l-4 border border-white/5 cursor-pointer transition-all hover:border-white/15 hover:bg-white/[0.03] ${
                          IMPACT_BORDER[ev.impact] || 'border-l-gray-600'
                        } ${isSelected ? 'ring-1 ring-[rgba(212,175,55,0.4)] bg-[rgba(212,175,55,0.03)]' : ''}`}
                      >
                        {/* Time */}
                        <div className="shrink-0 w-14 text-center">
                          <div className="font-mono text-xs font-bold text-gray-400">
                            {new Date(ev.date).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}
                          </div>
                          <div className="text-[10px] text-gray-600 mt-0.5">
                            {new Date(ev.date).toLocaleDateString('en-US', { timeZone: 'UTC', hour12: false }).split('/').slice(0, 2).join('/')}
                          </div>
                        </div>

                        <div className="h-8 w-px bg-white/5 shrink-0" />

                        {/* Impact dot + flag */}
                        <div className="flex items-center gap-2 shrink-0">
                          <div className={`w-2 h-2 rounded-full ${IMPACT_DOT[ev.impact] || 'bg-gray-600'} ${
                            status === 'live' ? 'animate-pulse ring-2 ring-red-500/40' : ''
                          }`} />
                          <span className="text-base">{CURRENCY_FLAGS[ev.country] || '🌐'}</span>
                        </div>

                        {/* Title + country */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-white truncate">{ev.title}</span>
                            {hasPipData && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[rgba(212,175,55,0.1)] text-[var(--gold)] border border-[rgba(212,175,55,0.2)] font-mono leading-none shrink-0">pip data ✓</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-gray-500 font-mono">
                            <span>{ev.country}</span>
                            {ev.forecast && <span className="text-gray-600">Fcst: <span className="text-gray-400">{ev.forecast}</span></span>}
                            {ev.previous && <span className="text-gray-600">Prev: <span className="text-gray-500">{ev.previous}</span></span>}
                          </div>
                        </div>

                        {/* Status + result */}
                        <div className="flex items-center gap-3 shrink-0">
                          {/* Actual result (if released) */}
                          {ev.actual && (
                            <div className="text-center hidden sm:block">
                              <div className="text-[10px] text-gray-600 uppercase tracking-wider">Actual</div>
                              <div className={`font-mono font-black text-sm flex items-center gap-0.5 ${getResultColor(ev.actual, ev.forecast)}`}>
                                {status === 'beat' ? <ArrowUpRight className="w-3 h-3" /> : status === 'miss' ? <ArrowDownRight className="w-3 h-3" /> : null}
                                {ev.actual}
                              </div>
                            </div>
                          )}

                          {/* Countdown or status badge */}
                          <div className={`px-2.5 py-1 rounded-full text-xs font-bold border ${cfg.bg} ${cfg.color} border-current/30 flex items-center gap-1`}>
                            {cfg.pulse && <span className="w-1.5 h-1.5 rounded-full animate-pulse bg-current" />}
                            {status === 'upcoming' && ms > 0
                              ? <span className="font-mono tabular-nums">{formatCountdown(ms)}</span>
                              : cfg.label
                            }
                          </div>

                          {/* Analyze arrow */}
                          <ChevronRight className="w-4 h-4 text-gray-700 group-hover:text-[var(--gold)] transition-colors shrink-0" />
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* ── Impact Analyzer Panel ──────────────────────────────────────────── */}
        <AnimatePresence mode="wait">
          {selectedEvent && (
            <motion.div
              key={selectedEvent.title + selectedEvent.date}
              initial={{ opacity: 0, x: 40, width: 0 }}
              animate={{ opacity: 1, x: 0, width: 'clamp(320px, 40vw, 440px)' }}
              exit={{ opacity: 0, x: 40, width: 0 }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
              className="shrink-0 overflow-hidden"
            >
              <div className="w-[clamp(320px,40vw,440px)] space-y-3 sticky top-4">

                {/* Panel header */}
                <div className="bg-[hsl(var(--card))] rounded-xl border border-[rgba(212,175,55,0.25)] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">{CURRENCY_FLAGS[selectedEvent.country] || '🌐'}</span>
                      <div>
                        <h2 className="font-bold text-white text-sm leading-tight">{selectedEvent.title}</h2>
                        <div className="text-xs text-gray-500 font-mono mt-0.5">
                          {new Date(selectedEvent.date).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => { setSelectedEvent(null); setImpactAnalysis(null); }}
                      className="p-1 rounded-lg hover:bg-white/10 text-gray-500 hover:text-white transition-colors shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Forecast / Previous / Actual row */}
                  <div className="grid grid-cols-3 gap-2 mt-3">
                    {[
                      { label: 'Forecast', value: selectedEvent.forecast, color: 'text-white' },
                      { label: 'Previous', value: selectedEvent.previous, color: 'text-gray-400' },
                      { label: 'Actual', value: selectedEvent.actual || '—', color: getResultColor(selectedEvent.actual, selectedEvent.forecast) || 'text-amber-400' },
                    ].map(({ label, value, color }) => (
                      <div key={label} className="bg-black/30 rounded-lg p-2 text-center">
                        <div className="text-[10px] text-gray-600 uppercase tracking-wider">{label}</div>
                        <div className={`font-mono font-bold text-sm mt-0.5 ${color}`}>{value || '—'}</div>
                      </div>
                    ))}
                  </div>

                  {/* Status + countdown */}
                  {(() => {
                    const status = getEventStatus(selectedEvent, now);
                    const ms = new Date(selectedEvent.date).getTime() - now.getTime();
                    const cfg = STATUS_CONFIG[status];
                    return (
                      <div className={`mt-3 flex items-center justify-between px-3 py-2 rounded-lg ${cfg.bg} border border-current/20`}>
                        <div className={`flex items-center gap-1.5 text-xs font-bold ${cfg.color}`}>
                          {cfg.pulse && <Radio className="w-3 h-3 animate-pulse" />}
                          {cfg.label}
                        </div>
                        {status === 'upcoming' && ms > 0 && (
                          <div className="font-mono text-sm font-black text-[var(--gold)] tabular-nums">
                            {formatCountdown(ms)}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Surprise + confidence engine */}
                {impactAnalysis?.surprise && (
                  <div className="rounded-xl border border-[rgba(212,175,55,0.25)] bg-black/40 p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-white text-sm flex items-center gap-2"><Zap className="w-4 h-4 text-[var(--gold)]" /> Surprise Engine</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                        impactAnalysis.surprise.currencyBias === 'BULLISH' ? 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10'
                        : impactAnalysis.surprise.currencyBias === 'BEARISH' ? 'text-red-300 border-red-500/40 bg-red-500/10'
                        : 'text-amber-300 border-amber-500/40 bg-amber-500/10'}`}>
                        {selectedEvent.country} {impactAnalysis.surprise.currencyBias} · {impactAnalysis.surprise.magnitude}
                      </span>
                    </div>
                    <div className="flex items-end gap-2">
                      <span className="font-mono font-black text-3xl text-[var(--gold)] leading-none">{impactAnalysis.surprise.confidence}%</span>
                      <span className="text-[10px] uppercase tracking-widest text-gray-500 pb-0.5">{impactAnalysis.surprise.released ? 'directional confidence' : 'pre-release readiness'}</span>
                      {impactAnalysis.surprise.surprisePct !== null && (
                        <span className="ml-auto font-mono text-xs text-gray-400">surprise {impactAnalysis.surprise.surprisePct >= 0 ? '+' : ''}{impactAnalysis.surprise.surprisePct.toFixed(1)}%</span>
                      )}
                    </div>
                    <div className="mt-2 h-2.5 rounded-full bg-[#161616] overflow-hidden">
                      <motion.div className="h-full rounded-full" style={{ background: 'linear-gradient(90deg,#8a6d1f,#D4AF37,#22c55e)', boxShadow: '0 0 14px rgba(212,175,55,0.6)' }}
                        initial={{ width: 0 }} animate={{ width: `${impactAnalysis.surprise.confidence}%` }} transition={{ duration: 0.8, ease: 'easeOut' }} />
                    </div>
                    <div className="mt-3 space-y-1.5">
                      {impactAnalysis.surprise.breakdown.map(b => (
                        <div key={b.label} className="flex items-center gap-2 text-[10px]">
                          <span className="w-36 text-gray-500 truncate">{b.label}</span>
                          <div className="flex-1 h-1.5 rounded-full bg-[#161616] overflow-hidden">
                            <div className="h-full rounded-full bg-[var(--gold)]" style={{ width: `${b.max ? (b.points / b.max) * 100 : 0}%` }} />
                          </div>
                          <span className="font-mono text-gray-400 w-12 text-right">{b.points}/{b.max}</span>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-gray-400 mt-3 leading-relaxed">{impactAnalysis.surprise.verdict}</p>
                  </div>
                )}

                {/* Trade Setup */}
                {impactAnalysis?.tradeSetup && (
                  <div className={`rounded-xl border p-4 ${
                    impactAnalysis.tradeSetup.bias === 'BUY'
                      ? 'bg-emerald-950/40 border-emerald-500/30'
                      : impactAnalysis.tradeSetup.bias === 'SELL'
                        ? 'bg-red-950/40 border-red-500/30'
                        : 'bg-black/40 border-white/10'
                  }`}>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <Target className="w-4 h-4 text-[var(--gold)]" />
                        <span className="font-bold text-white text-sm">AI Trade Setup</span>
                      </div>
                      <div className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black border ${
                        impactAnalysis.tradeSetup.bias === 'BUY'
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : impactAnalysis.tradeSetup.bias === 'SELL'
                            ? 'bg-red-500/20 text-red-300 border-red-500/40'
                            : 'bg-gray-500/20 text-gray-300 border-gray-500/40'
                      }`}>
                        {impactAnalysis.tradeSetup.bias === 'BUY' ? <TrendingUp className="w-3 h-3" /> : impactAnalysis.tradeSetup.bias === 'SELL' ? <TrendingDown className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                        {impactAnalysis.tradeSetup.bias}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 mb-3">
                      <div className="bg-black/30 rounded-lg p-2">
                        <div className="text-[10px] text-gray-600 uppercase tracking-wider">Pair</div>
                        <div className="font-mono font-bold text-white text-sm">{impactAnalysis.tradeSetup.pair}</div>
                      </div>
                      <div className="bg-black/30 rounded-lg p-2">
                        <div className="text-[10px] text-gray-600 uppercase tracking-wider">Confidence</div>
                        <div className="font-mono font-bold text-[var(--gold)] text-sm">{impactAnalysis.tradeSetup.confidence}%</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 text-center">
                      {[
                        { label: 'Entry', val: impactAnalysis.tradeSetup.entry, color: 'text-white' },
                        { label: 'SL', val: impactAnalysis.tradeSetup.sl, color: 'text-red-400' },
                        { label: 'TP1', val: impactAnalysis.tradeSetup.tp1, color: 'text-emerald-400' },
                        { label: 'TP2', val: impactAnalysis.tradeSetup.tp2, color: 'text-emerald-300' },
                      ].map(({ label, val, color }) => (
                        <div key={label} className="bg-black/30 rounded p-1.5">
                          <div className="text-[10px] text-gray-600">{label}</div>
                          <div className={`font-mono font-bold text-[11px] ${color}`}>{val}</div>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-gray-400 mt-3 leading-relaxed">{impactAnalysis.tradeSetup.rationale}</p>
                  </div>
                )}

                {/* Pip Impact */}
                {impactAnalysis && impactAnalysis.pipImpacts.length > 0 && (
                  <div className="bg-[hsl(var(--card))] rounded-xl border border-[rgba(212,175,55,0.15)] p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <Activity className="w-4 h-4 text-[var(--gold)]" />
                      <h3 className="font-bold text-white text-sm">Pip Impact — Correlated Pairs</h3>
                    </div>
                    <div className="space-y-2">
                      {impactAnalysis.pipImpacts.map((p, i) => (
                        <motion.div
                          key={p.pair}
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: i * 0.04 }}
                          className="bg-black/30 rounded-lg p-2.5 border border-white/5"
                        >
                          <div className="flex items-center justify-between mb-1.5">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-white text-xs w-14">{p.pair}</span>
                              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold border ${
                                p.direction === 'bull' ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
                                : p.direction === 'bear' ? 'text-red-400 border-red-500/30 bg-red-500/10'
                                : 'text-gray-400 border-gray-500/30 bg-gray-500/10'
                              }`}>
                                {p.direction === 'bull' ? '▲ BULL' : p.direction === 'bear' ? '▼ BEAR' : '— NEUTRAL'}
                              </span>
                            </div>
                            <span className="text-[var(--gold)] font-bold font-mono text-xs">
                              ±{Math.max(p.bearPips, p.bullPips)}p
                            </span>
                          </div>
                          <div className="h-1 bg-black/40 rounded-full overflow-hidden">
                            <motion.div
                              className={`h-full rounded-full ${p.direction === 'bull' ? 'bg-emerald-500' : p.direction === 'bear' ? 'bg-red-500' : 'bg-gray-600'}`}
                              initial={{ width: 0 }}
                              animate={{ width: `${Math.min(100, Math.max(p.bearPips, p.bullPips) / 6)}%` }}
                              transition={{ duration: 0.5, delay: i * 0.04 }}
                            />
                          </div>
                          <p className="text-[10px] text-gray-500 mt-1.5 leading-snug">{p.note}</p>
                        </motion.div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Historical Precedents */}
                {impactAnalysis && impactAnalysis.precedents.length > 0 && (
                  <div className="bg-[hsl(var(--card))] rounded-xl border border-[rgba(212,175,55,0.15)] p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <BarChart2 className="w-4 h-4 text-[var(--gold)]" />
                      <h3 className="font-bold text-white text-sm">Historical Precedents</h3>
                    </div>
                    <div className="space-y-2">
                      {impactAnalysis.precedents.map((prec, i) => (
                        <div key={i} className="bg-black/30 rounded-lg p-2.5 border border-white/5">
                          <div className="flex items-center justify-between mb-1.5">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-medium text-gray-400">{prec.date}</span>
                              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${prec.beat ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30' : 'bg-red-500/15 text-red-400 border border-red-500/30'}`}>
                                {prec.beat ? '✓ BEAT' : '✗ MISS'}
                              </span>
                            </div>
                            <span className="text-[10px] text-gray-500 font-mono">{prec.actual} vs {prec.forecast}</span>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {prec.pairMoves.map((move, j) => (
                              <span key={j} className={`text-[10px] font-mono px-1.5 py-0.5 rounded border flex items-center gap-0.5 ${
                                move.direction === 'up' ? 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5' : 'text-red-400 border-red-500/20 bg-red-500/5'
                              }`}>
                                {move.direction === 'up' ? <ArrowUpRight className="w-2.5 h-2.5" /> : <ArrowDownRight className="w-2.5 h-2.5" />}
                                {move.pair}: {move.direction === 'up' ? '+' : ''}{move.pips}p
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* AI Analysis */}
                {impactAnalysis && (
                  <div className="bg-[hsl(var(--card))] rounded-xl border border-[rgba(212,175,55,0.15)] p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <Brain className="w-4 h-4 text-[var(--gold)]" />
                      <h3 className="font-bold text-white text-sm">Alchemist AI Analysis</h3>
                      {impactAnalysis.loading && (
                        <div className="flex gap-0.5 ml-auto">
                          {[0, 1, 2].map(i => (
                            <motion.div
                              key={i}
                              className="w-1 h-1 rounded-full bg-[var(--gold)]"
                              animate={{ opacity: [0.3, 1, 0.3] }}
                              transition={{ repeat: Infinity, duration: 1.2, delay: i * 0.2 }}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                    {impactAnalysis.aiText ? (
                      <p className="text-xs text-gray-300 leading-relaxed whitespace-pre-wrap">{impactAnalysis.aiText}</p>
                    ) : impactAnalysis.loading ? (
                      <div className="space-y-2">
                        {[80, 60, 90, 50].map((w, i) => (
                          <div key={i} className="h-2.5 bg-white/5 rounded-full animate-pulse" style={{ width: `${w}%` }} />
                        ))}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
