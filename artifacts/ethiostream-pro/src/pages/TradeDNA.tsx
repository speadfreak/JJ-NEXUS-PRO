import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useLocation } from 'wouter';
import {
  Dna, Target, Clock, TrendingUp, Brain, Heart, Zap, BarChart3,
  Award, Flame, Activity, Sun, Moon, Globe, Fingerprint, Sparkles,
  ArrowRight, RefreshCw, AlertTriangle, CheckCircle
} from 'lucide-react';
import { RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, PieChart, Pie, Cell, LineChart, Line, CartesianGrid } from 'recharts';
import { GlowCard, StatBadge, SectionHeader } from '../components/shared/GlowCard';

const GOLD = '#D4AF37';
const G10 = 'rgba(212,175,55,0.10)';
const G20 = 'rgba(212,175,55,0.20)';
const G30 = 'rgba(212,175,55,0.30)';
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const SESSIONS = ['London Open', 'London Session', 'NY Open', 'NY Session', 'London-NY Overlap', 'Asian Session'];
const EMOTIONS = ['Confident', 'Neutral', 'Cautious', 'Excited', 'Fearful', 'Frustrated', 'Calm'];
const RADAR_AXES = ['Aggression', 'Discipline', 'Consistency', 'Patience', 'Risk Mgmt', 'Session Mastery', 'Emotional Ctrl', 'Adaptability'];

interface Trade {
  id: string; pair: string; direction: string; entryPrice: number; stopLoss: number;
  takeProfit: number; actualExit: number; lotSize: number; result: string;
  pips: string; riskReward: number; strategy: string; notes: string;
  status: string; session: string; grade: string; timeframe: string;
  createdAt: string; emotionBefore: string; emotionAfter: string; confluences: string[];
}

function clamp(v: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, v)); }
function pct(part: number, total: number) { return total === 0 ? 0 : Math.round((part / total) * 100); }

const fadeIn = { hidden: { opacity: 0, y: 12 }, visible: (i: number) => ({ opacity: 1, y: 0, transition: { delay: i * 0.06, duration: 0.4 } }) };

const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-black/90 border border-[rgba(212,175,55,0.25)] rounded-lg px-3 py-2 text-xs">
      <p className="text-white font-bold mb-1">{label}</p>
      {payload.map((p: any, i: number) => (
        <p key={i} style={{ color: p.color }}>{p.name}: {typeof p.value === 'number' ? p.value.toFixed(1) : p.value}{p.name?.includes('Rate') || p.name?.includes('Win') ? '%' : ''}</p>
      ))}
    </div>
  );
};

export default function TradeDNA() {
  const [, setLocation] = useLocation();
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/journal/trades', { cache: 'no-store' });
        const data = await res.json();
        const arr = Array.isArray(data) ? data : data.trades || [];
        setTrades(arr.slice(0, 50).map((t: any) => ({ ...t, pips: String(t.pips ?? 0), result: String(t.result ?? '').toUpperCase(), confluences: Array.isArray(t.confluences) ? t.confluences : [], emotionBefore: t.emotionBefore || 'Neutral', emotionAfter: t.emotionAfter || 'Neutral' })));
      } catch { setTrades([]); }
      finally { setLoading(false); }
    })();
  }, []);

  const last50 = useMemo(() => trades.slice(0, 50), [trades]);

  // ===== RADAR DATA =====
  const radarData = useMemo(() => {
    if (!last50.length) return RADAR_AXES.map(a => ({ axis: a, value: 0 }));
    const wins = last50.filter(t => t.result === 'WIN');
    const winRate = pct(wins.length, last50.length);

    const avgRR = last50.reduce((s, t) => s + (parseFloat(String(t.riskReward)) || 0), 0) / last50.length;
    const aggression = clamp((avgRR / 5) * 100, 0, 100);

    const gradeWins = last50.filter(t => t.result === 'WIN' && (t.grade === 'A' || t.grade === 'A+'));
    const discipline = clamp(pct(gradeWins.length, wins.length || 1), 0, 100);

    const byMonth: Record<string, { w: number; t: number }> = {};
    last50.forEach(t => {
      const m = t.createdAt?.slice(0, 7) || 'unknown';
      if (!byMonth[m]) byMonth[m] = { w: 0, t: 0 };
      byMonth[m].t++;
      if (t.result === 'WIN') byMonth[m].w++;
    });
    const monthWRs = Object.values(byMonth).map(m => pct(m.w, m.t));
    const avgWR = monthWRs.reduce((a, b) => a + b, 0) / (monthWRs.length || 1);
    const variance = monthWRs.length > 1 ? monthWRs.reduce((s, v) => s + (v - avgWR) ** 2, 0) / monthWRs.length : 0;
    const consistency = clamp(100 - Math.sqrt(variance) * 2, 0, 100);

    const byDay: Record<string, number> = {};
    last50.forEach(t => { const d = t.createdAt?.slice(0, 10) || 'x'; byDay[d] = (byDay[d] || 0) + 1; });
    const avgPerDay = Object.values(byDay).reduce((a, b) => a + b, 0) / (Object.keys(byDay).length || 1);
    const patience = clamp(100 - (avgPerDay / 5) * 100, 0, 100);

    const avgSL = last50.reduce((s, t) => s + (Math.abs(parseFloat(String(t.stopLoss)) - parseFloat(String(t.entryPrice))) || 0), 0) / last50.length;
    const riskMgmt = clamp(100 - (avgSL / 100) * 100, 0, 100);

    const bySession: Record<string, { w: number; t: number }> = {};
    last50.forEach(t => {
      const s = t.session || 'Unknown';
      if (!bySession[s]) bySession[s] = { w: 0, t: 0 };
      bySession[s].t++;
      if (t.result === 'WIN') bySession[s].w++;
    });
    const bestSessionWR = Math.max(...Object.values(bySession).map(s => pct(s.w, s.t)));
    const sessionMastery = clamp(bestSessionWR, 0, 100);

    const byEmotion: Record<string, { w: number; t: number }> = {};
    last50.forEach(t => {
      const e = t.emotionBefore || 'Neutral';
      if (!byEmotion[e]) byEmotion[e] = { w: 0, t: 0 };
      byEmotion[e].t++;
      if (t.result === 'WIN') byEmotion[e].w++;
    });
    const confidentWR = byEmotion['Confident'] ? pct(byEmotion['Confident'].w, byEmotion['Confident'].t) : 0;
    const otherWR = Object.entries(byEmotion).filter(([k]) => k !== 'Confident').reduce((s, [, v]) => s + pct(v.w, v.t), 0) / (Object.keys(byEmotion).filter(k => k !== 'Confident').length || 1);
    const emotionalCtrl = clamp(confidentWR > 0 ? (confidentWR / Math.max(otherWR, 1)) * 50 : 50, 0, 100);

    const strategies = new Set(last50.map(t => t.strategy || 'Unknown'));
    const adaptability = clamp((strategies.size / 6) * 100, 0, 100);

    return [
      { axis: 'Aggression', value: Math.round(aggression) },
      { axis: 'Discipline', value: Math.round(discipline) },
      { axis: 'Consistency', value: Math.round(consistency) },
      { axis: 'Patience', value: Math.round(patience) },
      { axis: 'Risk Mgmt', value: Math.round(riskMgmt) },
      { axis: 'Session Mastery', value: Math.round(sessionMastery) },
      { axis: 'Emotional Ctrl', value: Math.round(emotionalCtrl) },
      { axis: 'Adaptability', value: Math.round(adaptability) },
    ];
  }, [last50]);

  // ===== PERSONALITY =====
  const personality = useMemo(() => {
    if (!radarData.length || !last50.length) return null;
    const vals: Record<string, number> = {};
    radarData.forEach(r => { vals[r.axis] = r.value; });
    const { Aggression, Discipline, Consistency, Patience, 'Risk Mgmt': Risk, 'Session Mastery': Session, 'Emotional Ctrl': Emotion, Adaptability } = vals;

    if (Aggression >= 60 && Risk >= 60) return {
      name: 'The Sniper', icon: Target, color: '#ef4444',
      desc: 'You strike with precision and conviction. High risk-reward trades are your weapon of choice — you wait for the perfect setup and commit heavily when you see it.',
      strengths: ['Exceptional R:R ratios', 'Strong conviction on entries', 'Capitalizes on high-probability setups'],
      weaknesses: ['Can over-leverage on single trades', 'May miss smaller consistent wins'],
    };
    if (Discipline >= 60 && Consistency >= 60) return {
      name: 'The Machine', icon: Activity, color: '#3b82f6',
      desc: 'Your trading is systematic and repeatable. You follow your plan with mechanical precision, producing steady results month after month.',
      strengths: ['Highly repeatable process', 'Strong plan adherence', 'Emotionally detached execution'],
      weaknesses: ['May miss discretionary opportunities', 'Could be too rigid in changing markets'],
    };
    if (Patience >= 60 && Emotion >= 60) return {
      name: 'The Zen Master', icon: Brain, color: '#22c55e',
      desc: 'You embody calm discipline. Waiting hours for the right setup doesn\'t faze you — you trade from a place of emotional equilibrium.',
      strengths: ['Excellent emotional regulation', 'Fewer but higher-quality trades', 'Strong under pressure'],
      weaknesses: ['May under-trade in good conditions', 'Opportunity cost from waiting too long'],
    };
    if (Session >= 60 && Adaptability >= 60) return {
      name: 'The Chameleon', icon: Globe, color: '#a855f7',
      desc: 'You adapt your approach to whatever the market gives you. Different sessions, different pairs, different strategies — you flow with the market.',
      strengths: ['Versatile across conditions', 'Finds edges everywhere', 'Never stuck in one approach'],
      weaknesses: ['May lack a core edge', 'Strategy switching can reduce consistency'],
    };
    return {
      name: 'The Alchemist', icon: Sparkles, color: GOLD,
      desc: 'A balanced trader with no extreme biases. You blend multiple skills into a well-rounded approach — the foundation of long-term success.',
      strengths: ['Balanced skill set', 'No major blind spots', 'Room to specialize and excel'],
      weaknesses: ['No standout competitive edge yet', 'May benefit from deeper focus in one area'],
    };
  }, [radarData, last50]);

  // ===== SESSION ANALYSIS =====
  const sessionData = useMemo(() => {
    if (!last50.length) return [];
    const map: Record<string, { w: number; t: number }> = {};
    SESSIONS.forEach(s => { map[s] = { w: 0, t: 0 }; });
    last50.forEach(t => {
      const s = t.session || 'Unknown';
      if (map[s]) { map[s].t++; if (t.result === 'WIN') map[s].w++; }
    });
    return SESSIONS.map(s => ({ session: s.replace(' Session', '').replace(' Open', ' Open'), winRate: pct(map[s].w, map[s].t), trades: map[s].t }))
      .sort((a, b) => b.winRate - a.winRate);
  }, [last50]);

  const bestSession = sessionData[0]?.session || '';

  // ===== PAIR ANALYSIS =====
  const pairData = useMemo(() => {
    if (!last50.length) return [];
    const map: Record<string, { w: number; t: number; pips: number }> = {};
    last50.forEach(t => {
      const p = t.pair || 'Unknown';
      if (!map[p]) map[p] = { w: 0, t: 0, pips: 0 };
      map[p].t++;
      if (t.result === 'WIN') map[p].w++;
      map[p].pips += parseFloat(t.pips) || 0;
    });
    return Object.entries(map)
      .map(([pair, v]) => ({ pair, winRate: pct(v.w, v.t), trades: v.t, avgPips: Math.round(v.pips / v.t) }))
      .sort((a, b) => b.winRate - a.winRate);
  }, [last50]);

  // ===== CONFLUENCE COMBOS =====
  const confluenceCombos = useMemo(() => {
    if (!last50.length) return [];
    const map: Record<string, { w: number; t: number }> = {};
    last50.forEach(t => {
      if (!t.confluences?.length) return;
      const key = [...t.confluences].sort().join(' + ');
      if (!map[key]) map[key] = { w: 0, t: 0 };
      map[key].t++;
      if (t.result === 'WIN') map[key].w++;
    });
    return Object.entries(map)
      .map(([combo, v]) => ({ combo, winRate: pct(v.w, v.t), trades: v.t }))
      .filter(c => c.trades >= 1)
      .sort((a, b) => b.winRate - a.winRate)
      .slice(0, 5);
  }, [last50]);

  // ===== EMOTION PATTERNS =====
  const emotionData = useMemo(() => {
    if (!last50.length) return [];
    const map: Record<string, { w: number; t: number }> = {};
    EMOTIONS.forEach(e => { map[e] = { w: 0, t: 0 }; });
    last50.forEach(t => {
      const e = t.emotionBefore || 'Neutral';
      if (map[e]) { map[e].t++; if (t.result === 'WIN') map[e].w++; }
    });
    return EMOTIONS.map(e => ({ emotion: e, winRate: map[e].t > 0 ? pct(map[e].w, map[e].t) : 0, trades: map[e].t }))
      .filter(e => e.trades > 0)
      .sort((a, b) => b.winRate - a.winRate);
  }, [last50]);

  const emotionInsight = useMemo(() => {
    if (emotionData.length < 2) return null;
    const best = emotionData[0];
    const worst = emotionData[emotionData.length - 1];
    const diff = best.winRate - worst.winRate;
    return { best: best.emotion, worst: worst.emotion, diff, bestWR: best.winRate, worstWR: worst.winRate };
  }, [emotionData]);

  // ===== TIME-OF-DAY HEATMAP =====
  const heatmapData = useMemo(() => {
    const grid: Record<string, Record<number, { w: number; t: number }>> = {};
    DAYS.forEach(d => { grid[d] = {}; for (let h = 0; h < 24; h++) grid[d][h] = { w: 0, t: 0 }; });
    last50.forEach(t => {
      const date = new Date(t.createdAt);
      if (isNaN(date.getTime())) return;
      const dayIdx = (date.getUTCDay() + 6) % 7;
      if (dayIdx > 4) return;
      const hour = date.getUTCHours();
      const day = DAYS[dayIdx];
      if (grid[day]?.[hour]) {
        grid[day][hour].t++;
        if (t.result === 'WIN') grid[day][hour].w++;
      }
    });
    return grid;
  }, [last50]);

  // ===== HOLD TIME ESTIMATION =====
  const holdTimeData = useMemo(() => {
    if (!last50.length) return [];
    const sessionDurations: Record<string, number> = {
      'Asian Session': 3, 'London Open': 2, 'London Session': 4,
      'NY Open': 2, 'NY Session': 4, 'London-NY Overlap': 3,
    };
    const buckets: Record<string, number> = { '< 30min': 0, '30min-1h': 0, '1-2h': 0, '2-4h': 0, '> 4h': 0 };
    last50.forEach(t => {
      const dur = sessionDurations[t.session] || 2;
      if (dur <= 0.5) buckets['< 30min']++;
      else if (dur <= 1) buckets['30min-1h']++;
      else if (dur <= 2) buckets['1-2h']++;
      else if (dur <= 4) buckets['2-4h']++;
      else buckets['> 4h']++;
    });
    return Object.entries(buckets).map(([label, count]) => ({ label, count }));
  }, [last50]);

  // ===== EMPTY STATE =====
  if (!loading && !last50.length) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center p-4">
        <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="text-center">
          <div className="w-20 h-20 rounded-2xl bg-black/50 border border-[rgba(212,175,55,0.15)] flex items-center justify-center mx-auto mb-6">
            <Dna className="w-10 h-10 text-[var(--gold)]" />
          </div>
          <h2 className="text-white text-2xl font-bold mb-2">No Trade Data Found</h2>
          <p className="text-[#777] max-w-md mx-auto mb-6">We need at least 1 trade in your journal to build your DNA fingerprint. Start logging your trades to unlock your behavioral insights.</p>
          <button onClick={() => setLocation('/journal')} className="px-6 py-2.5 rounded-lg bg-[var(--gold)] text-black font-bold text-sm hover:brightness-110 transition-all flex items-center gap-2 mx-auto">
            Go to Journal <ArrowRight className="w-4 h-4" />
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a0a] p-4 md:p-6 space-y-6">
      {/* ===== HEADER ===== */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-black/50 border border-[rgba(212,175,55,0.25)] flex items-center justify-center">
            <Fingerprint className="w-5 h-5 text-[var(--gold)]" />
          </div>
          <div>
            <h1 className="text-white text-xl md:text-2xl font-bold flex items-center gap-2">
              Trade DNA Fingerprint <Dna className="w-5 h-5 text-[var(--gold)]" />
            </h1>
            <p className="text-[#777] text-xs mt-0.5">Behavioral analysis of your last {last50.length} trades</p>
          </div>
          <span className="hidden sm:inline-flex px-2.5 py-1 rounded-full text-[9px] font-black bg-[rgba(212,175,55,0.15)] text-[var(--gold)] border border-[rgba(212,175,55,0.3)] uppercase tracking-widest">Behavioral AI</span>
        </div>
        <button onClick={() => window.location.reload()} className="flex items-center gap-2 px-4 py-2 rounded-lg border border-[rgba(212,175,55,0.2)] text-[#888] text-xs font-bold hover:border-[var(--gold)] hover:text-[var(--gold)] transition-all self-start">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </motion.div>

      {loading ? (
        <div className="flex items-center justify-center h-96">
          <div className="w-8 h-8 border-2 border-[var(--gold)] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <>
          {/* ===== ROW 1: RADAR + PERSONALITY ===== */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            <motion.div variants={fadeIn} initial="hidden" animate="visible" custom={0} className="lg:col-span-3">
              <GlowCard gold className="p-4 md:p-6">
                <SectionHeader title="Trading Personality Radar" badge="DNA Core" icon={Dna} />
                <div className="h-[350px] md:h-[400px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="75%">
                      <PolarGrid stroke="rgba(212,175,55,0.12)" />
                      <PolarAngleAxis dataKey="axis" tick={{ fill: '#888', fontSize: 11, fontWeight: 600 }} />
                      <PolarRadiusAxis angle={90} domain={[0, 100]} tick={false} axisLine={false} />
                      <Radar name="Your DNA" dataKey="value" stroke={GOLD} fill={GOLD} fillOpacity={0.2} strokeWidth={2} dot={{ r: 4, fill: GOLD, stroke: '#0a0a0a', strokeWidth: 2 }} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex flex-wrap gap-3 mt-4 justify-center">
                  {radarData.map((r, i) => (
                    <div key={i} className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/40 border border-[rgba(212,175,55,0.1)]">
                      <span className="text-[10px] text-[#555] uppercase tracking-wider">{r.axis}</span>
                      <span className="text-xs font-bold" style={{ color: r.value >= 60 ? '#22c55e' : r.value >= 40 ? GOLD : '#ef4444' }}>{r.value}</span>
                    </div>
                  ))}
                </div>
              </GlowCard>
            </motion.div>

            <motion.div variants={fadeIn} initial="hidden" animate="visible" custom={1} className="lg:col-span-2">
              <GlowCard gold className="p-4 md:p-6 h-full flex flex-col">
                {personality && (
                  <>
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ background: `${personality.color}20`, border: `1px solid ${personality.color}40` }}>
                        <personality.icon className="w-6 h-6" style={{ color: personality.color }} />
                      </div>
                      <div>
                        <h3 className="text-white font-bold text-lg">{personality.name}</h3>
                        <p className="text-[10px] uppercase tracking-widest font-bold" style={{ color: personality.color }}>Personality Type</p>
                      </div>
                    </div>
                    <p className="text-[#888] text-sm leading-relaxed mb-5">{personality.desc}</p>
                    <div className="space-y-3 flex-1">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-[#555] mb-2 flex items-center gap-1.5"><CheckCircle className="w-3 h-3 text-[#22c55e]" /> Strengths</p>
                        {personality.strengths.map((s, i) => (
                          <p key={i} className="text-xs text-[#888] ml-4 mb-1">• {s}</p>
                        ))}
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-[#555] mb-2 flex items-center gap-1.5"><AlertTriangle className="w-3 h-3 text-[#f59e0b]" /> Weaknesses</p>
                        {personality.weaknesses.map((w, i) => (
                          <p key={i} className="text-xs text-[#888] ml-4 mb-1">• {w}</p>
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 mt-4 pt-4 border-t border-[rgba(212,175,55,0.08)]">
                      <StatBadge icon={Target} label="Total Trades" value={String(last50.length)} color={GOLD} />
                      <StatBadge icon={TrendingUp} label="Win Rate" value={`${pct(last50.filter(t => t.result === 'WIN').length, last50.length)}%`} color={pct(last50.filter(t => t.result === 'WIN').length, last50.length) >= 50 ? '#22c55e' : '#ef4444'} />
                    </div>
                  </>
                )}
              </GlowCard>
            </motion.div>
          </div>

          {/* ===== ROW 2: SESSION + PAIR ===== */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <motion.div variants={fadeIn} initial="hidden" animate="visible" custom={2}>
              <GlowCard className="p-4 md:p-6">
                <SectionHeader title="Optimal Session Analysis" badge="Session Edge" icon={Clock} />
                <div className="h-[280px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={sessionData} layout="vertical" margin={{ left: 10, right: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(212,175,55,0.06)" horizontal={false} />
                      <XAxis type="number" domain={[0, 100]} tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} />
                      <YAxis type="category" dataKey="session" width={110} tick={{ fill: '#888', fontSize: 11, fontWeight: 600 }} axisLine={false} tickLine={false} />
                      <Tooltip content={<CustomTooltip />} />
                      <Bar dataKey="winRate" name="Win Rate" radius={[0, 6, 6, 0]} barSize={20}>
                        {sessionData.map((entry, i) => (
                          <Cell key={i} fill={entry.session === bestSession ? GOLD : 'rgba(212,175,55,0.25)'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex gap-4 mt-3 text-[10px]">
                  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: GOLD }} /> Best Session</span>
                  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: 'rgba(212,175,55,0.25)' }} /> Other Sessions</span>
                </div>
                {sessionData.length > 0 && (
                  <div className="mt-3 px-3 py-2 rounded-lg bg-black/40 border border-[rgba(212,175,55,0.1)]">
                    <p className="text-[11px] text-[#888]"><span className="text-[var(--gold)] font-bold">{bestSession}</span> is your strongest session with <span className="text-white font-bold">{sessionData[0]?.winRate}%</span> win rate across <span className="text-white font-bold">{sessionData[0]?.trades}</span> trades</p>
                  </div>
                )}
              </GlowCard>
            </motion.div>

            <motion.div variants={fadeIn} initial="hidden" animate="visible" custom={3}>
              <GlowCard className="p-4 md:p-6">
                <SectionHeader title="Best Pair Analysis" badge="Pair Edge" icon={Globe} />
                <div className="h-[280px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={pairData} layout="vertical" margin={{ left: 10, right: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(212,175,55,0.06)" horizontal={false} />
                      <XAxis type="number" domain={[0, 100]} tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} />
                      <YAxis type="category" dataKey="pair" width={80} tick={{ fill: '#888', fontSize: 11, fontWeight: 600 }} axisLine={false} tickLine={false} />
                      <Tooltip content={<CustomTooltip />} />
                      <Bar dataKey="winRate" name="Win Rate" radius={[0, 6, 6, 0]} barSize={18}>
                        {pairData.map((_, i) => (
                          <Cell key={i} fill={i < 3 ? GOLD : 'rgba(212,175,55,0.2)'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex gap-4 mt-3 text-[10px]">
                  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: GOLD }} /> Top 3 Pairs</span>
                  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: 'rgba(212,175,55,0.2)' }} /> Others</span>
                </div>
                {pairData.length > 0 && (
                  <div className="mt-3 px-3 py-2 rounded-lg bg-black/40 border border-[rgba(212,175,55,0.1)]">
                    <p className="text-[11px] text-[#888]"><span className="text-[var(--gold)] font-bold">{pairData[0]?.pair}</span> leads with <span className="text-white font-bold">{pairData[0]?.winRate}%</span> win rate and avg <span className="text-white font-bold">{pairData[0]?.avgPips}</span> pips</p>
                  </div>
                )}
              </GlowCard>
            </motion.div>
          </div>

          {/* ===== ROW 3: HEATMAP + EMOTIONS ===== */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <motion.div variants={fadeIn} initial="hidden" animate="visible" custom={4}>
              <GlowCard className="p-4 md:p-6">
                <SectionHeader title="Time-of-Day Edge" badge="Heatmap" icon={Sun} />
                <div className="overflow-x-auto">
                  <div className="min-w-[600px]">
                    <div className="grid grid-cols-[60px_repeat(24,1fr)] gap-px">
                      <div />
                      {Array.from({ length: 24 }, (_, h) => (
                        <div key={h} className="text-center text-[9px] text-[#555] font-bold py-1">{h}h</div>
                      ))}
                      {DAYS.map(day => (
                        <>
                          <div key={day} className="text-[11px] text-[#888] font-bold flex items-center pr-2">{day}</div>
                          {Array.from({ length: 24 }, (_, h) => {
                            const cell = heatmapData[day]?.[h];
                            const wr = cell?.t > 0 ? pct(cell.w, cell.t) : -1;
                            const bg = wr < 0 ? 'rgba(255,255,255,0.02)' : wr >= 60 ? `rgba(34,197,94,${0.15 + (wr - 60) / 80})` : wr >= 40 ? `rgba(212,175,55,${0.1 + wr / 300})` : `rgba(239,68,68,${0.15 + (40 - wr) / 80})`;
                            return (
                              <div key={`${day}-${h}`} className="h-9 rounded-sm flex items-center justify-center text-[10px] font-bold transition-all hover:scale-110 cursor-default"
                                style={{ background: bg, color: wr < 0 ? '#333' : '#fff' }}
                                title={wr >= 0 ? `${day} ${h}:00 UTC — ${wr}% WR (${cell.t} trades)` : 'No data'}>
                                {cell?.t > 0 ? cell.t : ''}
                              </div>
                            );
                          })}
                        </>
                      ))}
                    </div>
                    <div className="flex items-center gap-4 mt-3 justify-center text-[10px]">
                      <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm" style={{ background: 'rgba(34,197,94,0.5)' }} /> High WR (60%+)</span>
                      <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm" style={{ background: 'rgba(212,175,55,0.3)' }} /> Mid WR</span>
                      <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm" style={{ background: 'rgba(239,68,68,0.5)' }} /> Low WR (&lt;40%)</span>
                    </div>
                  </div>
                </div>
              </GlowCard>
            </motion.div>

            <motion.div variants={fadeIn} initial="hidden" animate="visible" custom={5}>
              <GlowCard className="p-4 md:p-6">
                <SectionHeader title="Emotional State Patterns" badge="Psychology" icon={Brain} />
                <div className="h-[200px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={emotionData} margin={{ left: -10, right: 10 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(212,175,55,0.06)" />
                      <XAxis dataKey="emotion" tick={{ fill: '#888', fontSize: 10 }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} />
                      <YAxis domain={[0, 100]} tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} />
                      <Tooltip content={<CustomTooltip />} />
                      <Bar dataKey="winRate" name="Win Rate" radius={[6, 6, 0, 0]} barSize={28}>
                        {emotionData.map((entry, i) => (
                          <Cell key={i} fill={i === 0 ? '#22c55e' : i === emotionData.length - 1 ? '#ef4444' : 'rgba(212,175,55,0.35)'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                {emotionInsight && (
                  <div className="space-y-2 mt-3">
                    <div className="px-3 py-2 rounded-lg bg-[rgba(34,197,94,0.08)] border border-[rgba(34,197,94,0.2)]">
                      <p className="text-[11px] text-[#888]">
                        <CheckCircle className="w-3 h-3 inline text-[#22c55e] mr-1" />
                        You perform <span className="text-white font-bold">{emotionInsight.diff}%</span> better when <span className="text-[#22c55e] font-bold">{emotionInsight.best}</span> ({emotionInsight.bestWR}% WR)
                      </p>
                    </div>
                    <div className="px-3 py-2 rounded-lg bg-[rgba(239,68,68,0.08)] border border-[rgba(239,68,68,0.2)]">
                      <p className="text-[11px] text-[#888]">
                        <AlertTriangle className="w-3 h-3 inline text-[#ef4444] mr-1" />
                        Avoid trading when <span className="text-[#ef4444] font-bold">{emotionInsight.worst}</span> — only {emotionInsight.worstWR}% WR
                      </p>
                    </div>
                  </div>
                )}
              </GlowCard>
            </motion.div>
          </div>

          {/* ===== ROW 4: CONFLUENCE COMBOS + HOLD TIME ===== */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <motion.div variants={fadeIn} initial="hidden" animate="visible" custom={6} className="lg:col-span-2">
              <GlowCard className="p-4 md:p-6">
                <SectionHeader title="Confluence Combo Analysis" badge="Top Combos" icon={Zap} />
                {confluenceCombos.length === 0 ? (
                  <p className="text-[#555] text-sm py-8 text-center">No confluence data available in your trades</p>
                ) : (
                  <div className="space-y-2">
                    {confluenceCombos.map((c, i) => (
                      <motion.div key={i} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }}
                        className="flex items-center gap-3 px-4 py-3 rounded-lg bg-black/40 border border-[rgba(212,175,55,0.08)] hover:border-[rgba(212,175,55,0.25)] transition-all">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-black shrink-0"
                          style={{ background: i === 0 ? `${GOLD}25` : 'rgba(255,255,255,0.05)', color: i === 0 ? GOLD : '#555', border: `1px solid ${i === 0 ? 'rgba(212,175,55,0.3)' : 'rgba(255,255,255,0.05)'}` }}>
                          {i === 0 ? <Award className="w-4 h-4" /> : `#${i + 1}`}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-white text-xs font-bold truncate">{c.combo}</p>
                          <p className="text-[#555] text-[10px]">{c.trades} trade{c.trades > 1 ? 's' : ''}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-black" style={{ color: c.winRate >= 60 ? '#22c55e' : c.winRate >= 40 ? GOLD : '#ef4444' }}>{c.winRate}%</p>
                          <p className="text-[9px] text-[#555] uppercase tracking-widest">Win Rate</p>
                        </div>
                        <div className="w-16 h-2 rounded-full bg-black/60 overflow-hidden shrink-0 hidden sm:block">
                          <div className="h-full rounded-full transition-all" style={{ width: `${c.winRate}%`, background: c.winRate >= 60 ? '#22c55e' : c.winRate >= 40 ? GOLD : '#ef4444' }} />
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
              </GlowCard>
            </motion.div>

            <motion.div variants={fadeIn} initial="hidden" animate="visible" custom={7}>
              <GlowCard className="p-4 md:p-6">
                <SectionHeader title="Hold Time Distribution" badge="Estimate" icon={Clock} />
                <div className="h-[200px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={holdTimeData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(212,175,55,0.06)" />
                      <XAxis dataKey="label" tick={{ fill: '#888', fontSize: 9 }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} />
                      <YAxis tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} />
                      <Tooltip content={<CustomTooltip />} />
                      <Bar dataKey="count" name="Trades" radius={[6, 6, 0, 0]} barSize={30} fill="rgba(212,175,55,0.35)" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[10px] text-[#444] mt-3 text-center">Estimated from session duration data</p>
              </GlowCard>
            </motion.div>
          </div>
        </>
      )}
    </div>
  );
}