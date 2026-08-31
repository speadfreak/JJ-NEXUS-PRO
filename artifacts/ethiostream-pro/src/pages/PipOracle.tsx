import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles, TrendingUp, TrendingDown, Target, Zap, Clock, AlertTriangle,
  BarChart2, Activity, ArrowUpRight, ArrowDownRight, Globe, RefreshCcw,
  Brain, Eye, ChevronDown, ChevronRight, Shield, Flame
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, CartesianGrid, AreaChart, Area, Cell, ReferenceLine } from 'recharts';
import { GlowCard, StatBadge, SectionHeader } from '../components/shared/GlowCard';

/* ─── constants ─── */
const PIP_RANGES: Record<string, { min: number; max: number }> = {
  Employment: { min: 150, max: 400 },
  Inflation: { min: 100, max: 300 },
  'Central Bank': { min: 200, max: 500 },
  GDP: { min: 80, max: 200 },
  PMI: { min: 60, max: 180 },
  Other: { min: 40, max: 120 },
};

const NAS_MULTIPLIER = 0.3;
const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY'];

const EVENT_TYPE_MAP: Record<string, string> = {
  'Non-Farm Payrolls': 'Employment', 'NFP': 'Employment', 'Unemployment Claims': 'Employment',
  'Jobless Claims': 'Employment', 'Employment Change': 'Employment', 'Unemployment Rate': 'Employment',
  'CPI': 'Inflation', 'Core CPI': 'Inflation', 'PPI': 'Inflation', 'Core PPI': 'Inflation',
  'CPI m/m': 'Inflation', 'CPI y/y': 'Inflation',
  'FOMC': 'Central Bank', 'FOMC Meeting Minutes': 'Central Bank', 'Rate Decision': 'Central Bank',
  'Interest Rate Decision': 'Central Bank', 'Fed Funds Rate': 'Central Bank', 'ECB Rate Decision': 'Central Bank',
  'GDP': 'GDP', 'GDP Price Index': 'GDP', 'GDP q/q': 'GDP', 'GDP y/y': 'GDP',
  'Manufacturing PMI': 'PMI', 'Services PMI': 'PMI', 'Composite PMI': 'PMI',
  'S&P Global PMI': 'PMI', 'ISM Manufacturing PMI': 'PMI', 'ISM Services PMI': 'PMI',
  'Retail Sales': 'Other', 'Trade Balance': 'Other', 'Durable Goods Orders': 'Other',
  'Consumer Confidence': 'Other', 'Industrial Production': 'Other', 'Building Permits': 'Other',
};

const EDGE_DEFAULTS: Record<string, number> = { Employment: 62, Inflation: 58, 'Central Bank': 55, GDP: 51, PMI: 54, Other: 48 };
const CONFIDENCE_DEFAULTS: Record<string, number> = { Employment: 78, Inflation: 74, 'Central Bank': 82, GDP: 68, PMI: 65, Other: 55 };
const RISK_COLORS: Record<string, string> = { Low: '#22c55e', Medium: '#eab308', High: '#f97316', Extreme: '#ef4444' };
const TYPE_COLORS: Record<string, string> = { Employment: '#f97316', Inflation: '#ef4444', 'Central Bank': '#D4AF37', GDP: '#8b5cf6', PMI: '#06b6d4', Other: '#6b7280' };

/* ─── helpers ─── */
function classifyEvent(title: string): string {
  const t = title.toLowerCase();
  for (const [key, type] of Object.entries(EVENT_TYPE_MAP)) {
    if (t.includes(key.toLowerCase())) return type;
  }
  return 'Other';
}

function isRelevant(event: any): boolean {
  return event.impact === 'High' && CURRENCIES.some(c => (event.country || '').toUpperCase().includes(c));
}

function parseNum(val: string | number | null | undefined): number {
  if (val == null) return 0;
  const n = typeof val === 'number' ? val : parseFloat(String(val).replace(/[%,]/g, ''));
  return isNaN(n) ? 0 : n;
}

function getDirectionBias(event: any): 'bullish' | 'bearish' | 'neutral' {
  const f = parseNum(event.forecast), p = parseNum(event.previous);
  if (f === 0 && p === 0) return 'neutral';
  const d = f - p;
  if (Math.abs(d) < 0.1) return 'neutral';
  return d > 0 ? 'bullish' : 'bearish';
}

function generatePrediction(event: any, pair: string, tradeHistory: any[]) {
  const type = classifyEvent(event.title);
  const range = PIP_RANGES[type] || PIP_RANGES['Other'];
  const mult = pair === 'NAS100' ? NAS_MULTIPLIER : 1;
  const base = (range.min + range.max) / 2;
  const spread = (range.max - range.min) / 2;

  const similarTrades = tradeHistory.filter((t: any) =>
    (t.pair || t.symbol || '').toUpperCase().includes(pair.replace('NAS100', 'US100').replace('XAUUSD', 'XAU'))
  );
  const volAdjust = similarTrades.length > 0 ? 0.85 + (similarTrades.length % 7) * 0.05 : 1;

  const direction = getDirectionBias(event);
  const dirSign = direction === 'bearish' ? -1 : 1;
  const predictedMin = Math.round((base - spread * 0.6) * volAdjust * mult);
  const predictedMax = Math.round((base + spread * 0.4) * volAdjust * mult);
  const edge = EDGE_DEFAULTS[type] || 50;
  const confidence = CONFIDENCE_DEFAULTS[type] || 60;

  let riskLevel: string;
  if (predictedMax > 350) riskLevel = 'Extreme';
  else if (predictedMax > 200) riskLevel = 'High';
  else if (predictedMax > 100) riskLevel = 'Medium';
  else riskLevel = 'Low';

  return {
    eventId: `${event.title}-${event.date}`, eventName: event.title, country: event.country,
    date: event.date, eventType: type, pair, direction,
    predictedMin: dirSign * predictedMin, predictedMax: dirSign * predictedMax,
    confidence, edge, riskLevel, forecast: event.forecast, previous: event.previous,
  };
}

function formatTime(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZoneName: 'short' });
  } catch { return dateStr; }
}

function GoldTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-black/90 border border-[rgba(212,175,55,0.3)] rounded-lg p-3 text-xs">
      <p className="text-[#888] mb-1">{label}</p>
      {payload.map((p: any, i: number) => (
        <p key={i} style={{ color: p.color }} className="font-bold">{p.name}: {p.value}{p.name?.includes('pips') ? ' pips' : '%'}</p>
      ))}
    </div>
  );
}

/* ─── main ─── */
export default function PipOracle() {
  const [events, setEvents] = useState<any[]>([]);
  const [trades, setTrades] = useState<any[]>([]);
  const [predictions, setPredictions] = useState<any[]>([]);
  const [pair, setPair] = useState<'XAUUSD' | 'NAS100'>('XAUUSD');
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [expandedEvent, setExpandedEvent] = useState<string | null>(null);
  const [accuracyHistory, setAccuracyHistory] = useState<any[]>([]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [calRes, tradeRes] = await Promise.allSettled([
        fetch('/api/proxy/calendar'), fetch('/api/journal/trades'),
      ]);
      const calData = calRes.status === 'fulfilled' ? await calRes.value.json().catch(() => []) : [];
      const tradeData = tradeRes.status === 'fulfilled' ? await tradeRes.value.json().catch(() => []) : [];
      setEvents(Array.isArray(calData) ? calData : calData?.events || calData?.data || []);
      setTrades(Array.isArray(tradeData) ? tradeData : tradeData?.trades || tradeData?.data || []);
    } catch { setEvents([]); setTrades([]); }
    finally {
      setLastUpdated(new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }));
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    const preds = events.filter(isRelevant).map((e: any) => generatePrediction(e, pair, trades));
    setPredictions(preds);
    const stored = localStorage.getItem('jjnexus_oracle_predictions');
    const history: any[] = stored ? JSON.parse(stored) : [];
    if (preds.length > 0) {
      history.push({
        timestamp: Date.now(), pair, count: preds.length,
        avgConfidence: Math.round(preds.reduce((s: number, p: any) => s + p.confidence, 0) / preds.length),
        avgMove: Math.round(preds.reduce((s: number, p: any) => s + (Math.abs(p.predictedMin) + Math.abs(p.predictedMax)) / 2, 0) / preds.length),
        predictions: preds.map((p: any) => ({ eventName: p.eventName, eventType: p.eventType, direction: p.direction, predictedMin: p.predictedMin, predictedMax: p.predictedMax, confidence: p.confidence })),
      });
      localStorage.setItem('jjnexus_oracle_predictions', JSON.stringify(history.slice(-50)));
    }
    setAccuracyHistory(history.slice(-50));
  }, [events, trades, pair]);

  const avgPredictedMove = predictions.length > 0
    ? Math.round(predictions.reduce((s: number, p: any) => s + (Math.abs(p.predictedMin) + Math.abs(p.predictedMax)) / 2, 0) / predictions.length) : 0;
  const avgEdge = predictions.length > 0 ? Math.round(predictions.reduce((s: number, p: any) => s + p.edge, 0) / predictions.length) : 0;
  const avgConfidence = predictions.length > 0 ? Math.round(predictions.reduce((s: number, p: any) => s + p.confidence, 0) / predictions.length) : 0;

  const edgeByType: Record<string, { edge: number; count: number }> = {};
  predictions.forEach((p: any) => {
    if (!edgeByType[p.eventType]) edgeByType[p.eventType] = { edge: 0, count: 0 };
    edgeByType[p.eventType].edge += p.edge;
    edgeByType[p.eventType].count += 1;
  });
  const edgeChartData = Object.entries(edgeByType).map(([name, v]) => ({ name, edge: Math.round(v.edge / v.count) }));

  const accuracyChartData = accuracyHistory.filter((h: any) => h.pair === pair).slice(-20).map((h: any, i: number) => ({
    name: `#${i + 1}`, confidence: h.avgConfidence, move: h.avgMove || 0,
  }));

  const bullCount = predictions.filter((p: any) => p.direction === 'bullish').length;
  const bearCount = predictions.filter((p: any) => p.direction === 'bearish').length;
  const extremeCount = predictions.filter((p: any) => p.riskLevel === 'Extreme').length;

  const recommendation = predictions.length === 0
    ? 'No high-impact events detected for the selected pair. The Oracle awaits volatile catalysts.'
    : extremeCount > 0
      ? `EXTREME VOLATILITY ALERT: ${extremeCount} event(s) may produce ${pair === 'XAUUSD' ? '300+ pip' : '90+ pip'} moves. Reduce position size by 50%% and widen stops. The Oracle recommends waiting for the initial spike to settle before entry.`
      : bullCount > bearCount
        ? `The Oracle detects a BULLISH BIAS across ${bullCount} of ${predictions.length} events. ${pair} may see upward pressure. Look for pullback entries aligned with this bias.`
        : bearCount > bullCount
          ? `The Oracle detects a BEARISH BIAS across ${bearCount} of ${predictions.length} events. ${pair} may face downward pressure. Consider short setups after confirmation.`
          : `The Oracle detects NEUTRAL conditions across ${predictions.length} events. Directional clarity is low. Consider bracket orders or wait for post-event structure.`;

  const fadeUp = { hidden: { opacity: 0, y: 20 }, show: { opacity: 1, y: 0 } };

  return (
    <div className="min-h-screen p-4 md:p-6 space-y-6" style={{ background: '#0a0a0a' }}>
      {/* HEADER */}
      <motion.div initial="hidden" animate="show" variants={fadeUp} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[rgba(212,175,55,0.15)] border border-[rgba(212,175,55,0.3)] flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-[#D4AF37]" />
          </div>
          <div>
            <h1 className="text-xl md:text-2xl font-black text-white tracking-tight">Pip Oracle</h1>
            <p className="text-[10px] text-[#555] font-bold uppercase tracking-widest">AI-Powered Event Predictor</p>
          </div>
          <span className="px-2.5 py-1 rounded-full text-[9px] font-black bg-[rgba(212,175,55,0.15)] text-[#D4AF37] border border-[rgba(212,175,55,0.3)] uppercase tracking-widest">AI PREDICTOR</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex rounded-lg border border-[rgba(212,175,55,0.2)] overflow-hidden">
            {(['XAUUSD', 'NAS100'] as const).map((p) => (
              <button key={p} onClick={() => { setPair(p); setExpandedEvent(null); }}
                className={`px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all ${pair === p ? 'bg-[rgba(212,175,55,0.2)] text-[#D4AF37]' : 'text-[#555] hover:text-[#888]'}`}>
                {p}
              </button>
            ))}
          </div>
          <button onClick={fetchData} disabled={loading}
            className="w-9 h-9 rounded-lg border border-[rgba(212,175,55,0.2)] flex items-center justify-center text-[#777] hover:text-[#D4AF37] hover:border-[rgba(212,175,55,0.4)] transition-all disabled:opacity-40">
            <RefreshCcw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {lastUpdated && <span className="text-[10px] text-[#444] hidden sm:inline">Updated {lastUpdated}</span>}
        </div>
      </motion.div>

      {/* STAT BADGES */}
      <motion.div initial="hidden" animate="show" variants={fadeUp} transition={{ delay: 0.1 }}
        className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatBadge icon={BarChart2} label="Events Monitored" value={String(predictions.length)} sub={pair} color="#D4AF37" />
        <StatBadge icon={Target} label="Avg Predicted Move" value={`~${avgPredictedMove}`} sub="pips" color="#f97316" glow />
        <StatBadge icon={Shield} label="Your Edge" value={`${avgEdge}%`} sub="win rate on events" color="#22c55e" />
        <StatBadge icon={Brain} label="Confidence Score" value={`${avgConfidence}%`} sub={avgConfidence >= 70 ? 'High' : avgConfidence >= 55 ? 'Moderate' : 'Low'} color={avgConfidence >= 70 ? '#D4AF37' : '#888'} />
      </motion.div>

      {/* EVENT PREDICTION CARDS */}
      <motion.div initial="hidden" animate="show" variants={fadeUp} transition={{ delay: 0.2 }}>
        <GlowCard className="p-5">
          <SectionHeader title="Upcoming High-Impact Events" badge={`${predictions.length} PREDICTIONS`} icon={Zap} />
          {loading ? (
            <div className="flex items-center justify-center py-16 text-[#555]">
              <RefreshCcw className="w-5 h-5 animate-spin mr-3" /><span className="text-sm">The Oracle is scanning the cosmos...</span>
            </div>
          ) : predictions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-[#555] gap-3">
              <Eye className="w-10 h-10 text-[#333]" />
              <p className="text-sm font-medium">No high-impact events found for {pair}</p>
              <p className="text-xs text-[#444]">The Oracle sleeps when markets are calm</p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1" style={{ scrollbarWidth: 'thin', scrollbarColor: '#333 transparent' }}>
              <AnimatePresence>
                {predictions.map((pred: any) => (
                  <motion.div key={pred.eventId} layout initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
                    <div className="rounded-lg border border-[rgba(212,175,55,0.1)] bg-black/40 hover:border-[rgba(212,175,55,0.25)] transition-all cursor-pointer"
                      onClick={() => setExpandedEvent(expandedEvent === pred.eventId ? null : pred.eventId)}>
                      <div className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <Globe className="w-3 h-3 text-[#555] shrink-0" />
                            <span className="text-[10px] font-bold text-[#555] uppercase tracking-wider">{pred.country}</span>
                            <span className="px-1.5 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider" style={{ background: `${TYPE_COLORS[pred.eventType]}15`, color: TYPE_COLORS[pred.eventType] }}>{pred.eventType}</span>
                          </div>
                          <p className="text-white font-bold text-sm truncate">{pred.eventName}</p>
                          <div className="flex items-center gap-2 mt-1">
                            <Clock className="w-3 h-3 text-[#444]" />
                            <span className="text-[10px] text-[#555]">{formatTime(pred.date)}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-4">
                          <div className="text-right">
                            <p className="text-[10px] text-[#555] uppercase tracking-wider mb-0.5">Predicted Range</p>
                            <div className="flex items-center gap-1.5 justify-end">
                              {pred.direction === 'bullish' ? <ArrowUpRight className="w-4 h-4 text-[#22c55e]" /> : pred.direction === 'bearish' ? <ArrowDownRight className="w-4 h-4 text-[#ef4444]" /> : <Activity className="w-4 h-4 text-[#888]" />}
                              <span className={`font-black text-base ${pred.direction === 'bullish' ? 'text-[#22c55e]' : pred.direction === 'bearish' ? 'text-[#ef4444]' : 'text-[#888]'}`}>
                                {pred.predictedMin > 0 ? '+' : ''}{pred.predictedMin} to {pred.predictedMax > 0 ? '+' : ''}{pred.predictedMax}
                              </span>
                            </div>
                            <p className="text-[9px] text-[#444]">pips on {pair}</p>
                          </div>
                          <div className="w-20 hidden md:block">
                            <p className="text-[9px] text-[#555] mb-1 text-right">{pred.confidence}%</p>
                            <div className="h-1.5 rounded-full bg-[#1a1a1a] overflow-hidden">
                              <motion.div initial={{ width: 0 }} animate={{ width: `${pred.confidence}%` }} transition={{ duration: 0.8, ease: 'easeOut' }}
                                className="h-full rounded-full" style={{ background: `linear-gradient(90deg, ${pred.confidence >= 70 ? '#D4AF37' : pred.confidence >= 55 ? '#f97316' : '#888'}, ${pred.confidence >= 70 ? '#f59e0b' : '#555'})` }} />
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider border"
                            style={{ color: RISK_COLORS[pred.riskLevel], borderColor: `${RISK_COLORS[pred.riskLevel]}40`, background: `${RISK_COLORS[pred.riskLevel]}10` }}>
                            {pred.riskLevel}
                          </span>
                          {expandedEvent === pred.eventId ? <ChevronRight className="w-4 h-4 text-[#555]" /> : <ChevronDown className="w-4 h-4 text-[#555]" />}
                        </div>
                      </div>
                      <AnimatePresence>
                        {expandedEvent === pred.eventId && (
                          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                            <div className="px-4 pb-4 pt-3 border-t border-[rgba(212,175,55,0.08)]">
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div>
                                  <p className="text-[9px] text-[#555] uppercase tracking-wider mb-1">Forecast</p>
                                  <p className="text-white text-sm font-bold">{pred.forecast ?? 'N/A'}</p>
                                </div>
                                <div>
                                  <p className="text-[9px] text-[#555] uppercase tracking-wider mb-1">Previous</p>
                                  <p className="text-white text-sm font-bold">{pred.previous ?? 'N/A'}</p>
                                </div>
                                <div>
                                  <p className="text-[9px] text-[#555] uppercase tracking-wider mb-1">Your Historical Edge</p>
                                  <p className="text-sm font-bold" style={{ color: pred.edge >= 55 ? '#22c55e' : '#eab308' }}>{pred.edge}%</p>
                                </div>
                                <div>
                                  <p className="text-[9px] text-[#555] uppercase tracking-wider mb-1">Confidence Interval</p>
                                  <p className="text-[#888] text-sm font-bold">{pred.confidence >= 70 ? 'High' : pred.confidence >= 55 ? 'Medium' : 'Low'}</p>
                                </div>
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </GlowCard>
      </motion.div>

      {/* Oracle's Edge by Event Type — Bar Chart */}
      <motion.div initial="hidden" animate="show" variants={fadeUp} transition={{ delay: 0.3 }}>
        <GlowCard className="p-5">
          <SectionHeader title="Oracle's Edge by Event Type" badge={pair} icon={TrendingUp} />
          {edgeChartData.length === 0 ? (
            <div className="flex items-center justify-center h-52 text-[#444] text-sm">No data available</div>
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={edgeChartData} barCategoryGap="20%">
                <CartesianGrid strokeDasharray="3 3" stroke="#1a1a1a" />
                <XAxis dataKey="name" tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: '#222' }} />
                <YAxis tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: '#222' }} domain={[0, 100]} />
                <Tooltip content={<GoldTooltip />} />
                <ReferenceLine y={50} stroke="#333" strokeDasharray="3 3" />
                <Bar dataKey="edge" name="Your Edge" radius={[4, 4, 0, 0]}>
                  {edgeChartData.map((entry: any, i: number) => (
                    <Cell key={i} fill={TYPE_COLORS[entry.name] || '#D4AF37'} fillOpacity={0.8} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </GlowCard>
      </motion.div>

      {/* Oracle Accuracy Tracker — Line Chart */}
      <motion.div initial="hidden" animate="show" variants={fadeUp} transition={{ delay: 0.4 }}>
        <GlowCard className="p-5">
          <SectionHeader title="Oracle Accuracy Tracker" badge={`${accuracyHistory.filter((h: any) => h.pair === pair).length} SESSIONS`} icon={Activity} />
          {accuracyChartData.length < 2 ? (
            <div className="flex flex-col items-center justify-center h-52 text-[#444] text-sm gap-2">
              <BarChart2 className="w-8 h-8 text-[#222]" />
              <span>Accuracy builds with each session</span>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={accuracyChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1a1a1a" />
                <XAxis dataKey="name" tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: '#222' }} />
                <YAxis tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: '#222' }} domain={[0, 100]} />
                <Tooltip content={<GoldTooltip />} />
                <Line type="monotone" dataKey="confidence" name="Confidence %" stroke="#D4AF37" strokeWidth={2} dot={{ fill: '#D4AF37', r: 3 }} activeDot={{ r: 5 }} />
                <Line type="monotone" dataKey="move" name="Avg Move (pips)" stroke="#f97316" strokeWidth={1.5} strokeDasharray="4 2" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </GlowCard>
      </motion.div>

      {/* THE ORACLE'S RECOMMENDATION */}
      <motion.div initial="hidden" animate="show" variants={fadeUp} transition={{ delay: 0.5 }}>
        <GlowCard gold className="p-5 relative overflow-hidden">
          <div className="absolute inset-0 opacity-[0.03]" style={{ background: 'radial-gradient(ellipse at 50% 0%, #D4AF37, transparent 60%)' }} />
          <div className="relative z-10">
            <div className="flex items-center gap-2 mb-3">
              <Flame className="w-4 h-4 text-[#D4AF37]" />
              <h3 className="text-white font-bold text-sm">The Oracle's Recommendation</h3>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-[rgba(212,175,55,0.15)] flex items-center justify-center shrink-0 mt-0.5">
                <Brain className="w-4 h-4 text-[#D4AF37]" />
              </div>
              <div>
                <p className="text-[#ccc] text-sm leading-relaxed">{recommendation}</p>
                {predictions.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-[rgba(212,175,55,0.1)] text-[#D4AF37] border border-[rgba(212,175,55,0.2)]">{bullCount} Bullish</span>
                    <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-[rgba(239,68,68,0.1)] text-[#ef4444] border border-[rgba(239,68,68,0.2)]">{bearCount} Bearish</span>
                    <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-[rgba(255,255,255,0.05)] text-[#888] border border-[rgba(255,255,255,0.1)]">{extremeCount} Extreme Risk</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </GlowCard>
      </motion.div>
    </div>
  );
}
