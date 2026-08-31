import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  Brain, Heart, TrendingUp, TrendingDown, Zap, Target, Activity,
  Smile, Frown, Meh, AlertTriangle, CheckCircle, RefreshCw, ArrowRight,
  Flame, Sparkles, BarChart3, Eye, Thermometer, Shield, Award
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, CartesianGrid, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, Cell, PieChart, Pie } from 'recharts';
import { GlowCard, StatBadge, SectionHeader } from '../components/shared/GlowCard';

// ── Constants ──────────────────────────────────────────────────────────────────
const EMOTIONS = ['Confident','Neutral','Cautious','Excited','Fearful','Frustrated','Calm'] as const;
const CONFIDENCE_MAP: Record<string, number> = { Confident: 9, Calm: 8, Excited: 7, Neutral: 5, Cautious: 4, Fearful: 3, Frustrated: 2 };
const EMOTION_ICONS: Record<string, any> = { Confident: Sparkles, Calm: Smile, Excited: Zap, Neutral: Meh, Cautious: Eye, Fearful: AlertTriangle, Frustrated: Frown };
const EMOTION_COLORS: Record<string, string> = { Confident: '#22c55e', Calm: '#3b82f6', Excited: '#f59e0b', Neutral: '#8b8b8b', Cautious: '#a78bfa', Fearful: '#ef4444', Frustrated: '#f97316' };
const MOOD_EMOJIS = ['😊','😌','😐','😬','😰','😤','🔥'];
const NEGATIVE_EMOTIONS = new Set(['Fearful','Frustrated']);

const fadeUp = { initial: { opacity: 0, y: 20 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.5 } };
const stagger = { animate: { transition: { staggerChildren: 0.06 } } };

const GoldTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-black/90 border border-[rgba(212,175,55,0.3)] rounded-lg px-3 py-2 text-xs">
      <p className="text-white font-bold mb-1">{label}</p>
      {payload.map((p: any, i: number) => (
        <p key={i} style={{ color: p.color }} className="flex items-center gap-1">
          <span className="w-2 h-2 rounded-full inline-block" style={{ background: p.color }} />{p.name}: {typeof p.value === 'number' ? (p.value < 0 ? '' : '+') + p.value.toFixed(1) : p.value}
        </p>
      ))}
    </div>
  );
};

// ── Helpers ────────────────────────────────────────────────────────────────────
function groupBy<T>(arr: T[], fn: (item: T) => string): Record<string, T[]> {
  const r: Record<string, T[]> = {};
  arr.forEach(item => { const k = fn(item); (r[k] = r[k] || []).push(item); });
  return r;
}

function avg(arr: number[]) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }

// ── Mood Log Persistence ───────────────────────────────────────────────────────
function getMoodLog(): any[] {
  try { return JSON.parse(localStorage.getItem('jjnexus_mood_log') || '[]'); } catch { return []; }
}
function saveMoodLog(log: any[]) { localStorage.setItem('jjnexus_mood_log', JSON.stringify(log)); }

// ── Main Component ─────────────────────────────────────────────────────────────
export default function PsychologyEngine() {
  const [trades, setTrades] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [moodLog, setMoodLog] = useState<any[]>(getMoodLog());
 const moodEmojis = [
    { emoji: "😊", label: "Confident" }, { emoji: "😌", label: "Calm" }, { emoji: "😐", label: "Neutral" },
    { emoji: "😏", label: "Excited" }, { emoji: "😰", label: "Cautious" }, { emoji: "😨", label: "Fearful" }, { emoji: "😤", label: "Frustrated" },
  ];
  const [moodInput, setMoodInput] = useState({ mood: "Confident", confidence: 7 });
  const logMood = () => {
    const entry = { date: new Date().toISOString().slice(0, 10), mood: moodInput.mood, confidence: moodInput.confidence };
    const prev = JSON.parse(localStorage.getItem("jjnexus_mood_log") || "[]");
    localStorage.setItem("jjnexus_mood_log", JSON.stringify([...prev, entry]));
    setMoodLog((prev: any) => [...prev, entry]);
  };

  useEffect(() => {
    fetch('/api/journal/trades')
      .then(r => r.json())
      .then((d: any) => { setTrades(Array.isArray(d) ? d : d.trades || []); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  const emotionalTrades = useMemo(() => trades.filter((t: any) => t.emotionBefore), [trades]);

  // ── 1. Emotion Performance Matrix ──────────────────────────────────────────
  const emotionMatrix = useMemo(() => {
    const grouped = groupBy(emotionalTrades, (t: any) => t.emotionBefore);
    return EMOTIONS.map(em => {
      const bucket = grouped[em] || [];
      const wins = bucket.filter((t: any) => t.result === 'win').length;
      const wr = bucket.length ? (wins / bucket.length) * 100 : 0;
      const pips = bucket.map((t: any) => Number(t.pips) || 0);
      const pairGroups = groupBy(bucket, (t: any) => t.pair || 'N/A');
      let bestPair = 'N/A', bestPairWR = 0;
      Object.entries(pairGroups).forEach(([pair, pts]) => {
        const pwr = pts.filter((t: any) => t.result === 'win').length / pts.length * 100;
        if (pwr > bestPairWR) { bestPairWR = pwr; bestPair = pair; }
      });
      return { emotion: em, winRate: wr, avgPips: avg(pips), count: bucket.length, bestPair };
    }).sort((a, b) => b.winRate - a.winRate);
  }, [emotionalTrades]);

  // ── 2. Before vs After Transition ──────────────────────────────────────────
  const transitionData = useMemo(() => {
    const grouped = groupBy(emotionalTrades, (t: any) => `${t.emotionBefore} → ${t.emotionAfter}`);
    const result: any[] = [];
    Object.entries(grouped).forEach(([key, bucket]) => {
      const wins = bucket.filter((t: any) => t.result === 'win').length;
      const losses = bucket.filter((t: any) => t.result === 'loss').length;
      if (bucket.length >= 1) result.push({ name: key, Wins: wins, Losses: losses, Total: bucket.length });
    });
    return result.sort((a, b) => b.Total - a.Total).slice(0, 10);
  }, [emotionalTrades]);

  // ── 3. Confidence Correlation ──────────────────────────────────────────────
  const confidenceData = useMemo(() => {
    const groups: Record<string, any[]> = { High: [], Medium: [], Low: [] };
    emotionalTrades.forEach((t: any) => {
      const c = CONFIDENCE_MAP[t.emotionBefore] ?? 5;
      if (c >= 8) groups.High.push(t);
      else if (c >= 5) groups.Medium.push(t);
      else groups.Low.push(t);
    });
    return ['High','Medium','Low'].map(g => {
      const b = groups[g];
      const wins = b.filter((t: any) => t.result === 'win').length;
      return { group: g, winRate: b.length ? (wins / b.length) * 100 : 0, trades: b.length, avgPips: avg(b.map((t: any) => Number(t.pips) || 0)) };
    });
  }, [emotionalTrades]);

  const confidenceHeadline = useMemo(() => {
    const high = confidenceData.find(d => d.group === 'High');
    const low = confidenceData.find(d => d.group === 'Low');
    if (!high?.trades || !low?.trades) return null;
    const diff = high.winRate - low.winRate;
    return diff > 0 ? `You perform ${diff.toFixed(0)}% better when confidence is HIGH` : null;
  }, [confidenceData]);

  // ── 4. Streak Analysis ─────────────────────────────────────────────────────
  const streaks = useMemo(() => {
    if (!emotionalTrades.length) return { longestPos: 0, longestNeg: 0, tiltScore: 0, tiltWarning: false };
    let maxPos = 0, curPos = 0, maxNeg = 0, curNeg = 0;
    emotionalTrades.forEach((t: any) => {
      const neg = NEGATIVE_EMOTIONS.has(t.emotionBefore);
      if (neg) { curNeg++; curPos = 0; maxNeg = Math.max(maxNeg, curNeg); }
      else { curPos++; curNeg = 0; maxPos = Math.max(maxPos, curPos); }
    });
    const negCount = emotionalTrades.filter((t: any) => NEGATIVE_EMOTIONS.has(t.emotionBefore)).length;
    return { longestPos: maxPos, longestNeg: maxNeg, tiltScore: (negCount / emotionalTrades.length) * 100, tiltWarning: maxNeg >= 3 };
  }, [emotionalTrades]);

  // ── 5. Radar Chart Data ────────────────────────────────────────────────────
  const radarData = useMemo(() => {
    const posEmotions = new Set(['Confident','Calm','Excited']);
    // Emotional Control
    const posTrades = emotionalTrades.filter((t: any) => posEmotions.has(t.emotionBefore));
    const negTrades = emotionalTrades.filter((t: any) => NEGATIVE_EMOTIONS.has(t.emotionBefore));
    const posWR = posTrades.length ? posTrades.filter((t: any) => t.result === 'win').length / posTrades.length * 100 : 50;
    const negWR = negTrades.length ? negTrades.filter((t: any) => t.result === 'win').length / negTrades.length * 100 : 50;
    const emotionalControl = Math.min(100, Math.max(0, (posWR - negWR + 50)));

    // Consistency — inverse of emotion variance (normalized)
    const confScores = emotionalTrades.map((t: any) => CONFIDENCE_MAP[t.emotionBefore] ?? 5);
    const variance = confScores.length ? confScores.reduce((s: number, v: number) => s + (v - avg(confScores)) ** 2, 0) / confScores.length : 25;
    const consistency = Math.min(100, Math.max(0, 100 - variance * 4));

    // Recovery Speed
    let recoverySum = 0, recoveryCount = 0;
    for (let i = 1; i < emotionalTrades.length; i++) {
      if (emotionalTrades[i - 1].result === 'loss' && emotionalTrades[i].emotionBefore === 'Confident') {
        recoveryCount++; recoverySum++;
      } else if (emotionalTrades[i - 1].result === 'loss') {
        recoveryCount++;
        let j = i;
        while (j < emotionalTrades.length && emotionalTrades[j].emotionBefore !== 'Confident') j++;
        if (j < emotionalTrades.length) recoverySum += (j - i + 1);
      }
    }
    const recoverySpeed = recoveryCount ? Math.min(100, Math.max(0, 100 - (recoverySum / recoveryCount - 1) * 15)) : 50;

    // Self-Awareness
    let awareCorrect = 0, awareTotal = 0;
    emotionalTrades.forEach((t: any) => {
      if (['Cautious','Fearful'].includes(t.emotionBefore)) { awareTotal++; if (t.result === 'loss' || t.result === 'be') awareCorrect++; }
      if (['Confident','Calm'].includes(t.emotionBefore)) { awareTotal++; if (t.result === 'win') awareCorrect++; }
    });
    const selfAwareness = awareTotal ? (awareCorrect / awareTotal) * 100 : 50;

    // Discipline
    const discGood = emotionalTrades.filter((t: any) => !NEGATIVE_EMOTIONS.has(t.emotionBefore)).length;
    const discipline = emotionalTrades.length ? (discGood / emotionalTrades.length) * 100 : 50;

    // Resilience
    let resWins = 0, resTotal = 0;
    for (let i = 1; i < emotionalTrades.length; i++) {
      if (emotionalTrades[i - 1].result === 'loss') { resTotal++; if (emotionalTrades[i].result === 'win') resWins++; }
    }
    const resilience = resTotal ? (resWins / resTotal) * 100 : 50;

    return [
      { axis: 'Emotional Control', value: Math.round(emotionalControl) },
      { axis: 'Consistency', value: Math.round(consistency) },
      { axis: 'Recovery', value: Math.round(recoverySpeed) },
      { axis: 'Self-Awareness', value: Math.round(selfAwareness) },
      { axis: 'Discipline', value: Math.round(discipline) },
      { axis: 'Resilience', value: Math.round(resilience) },
    ];
  }, [emotionalTrades]);

  // ── 6. AI Insights ─────────────────────────────────────────────────────────
  const insights = useMemo(() => {
    if (!emotionalTrades.length) return [];
    const list: string[] = [];
    // Best vs worst emotion
    if (emotionMatrix.length >= 2) {
      const best = emotionMatrix[0], worst = emotionMatrix[emotionMatrix.length - 1];
      if (best.count > 0 && worst.count > 0)
        list.push(`Your best trades come when you're ${best.emotion} — ${best.winRate.toFixed(0)}% win rate vs ${worst.winRate.toFixed(0)}% when ${worst.emotion}.`);
    }
    // Post-loss performance
    let postLossWins = 0, postLossTotal = 0;
    for (let i = 1; i < emotionalTrades.length; i++) {
      if (emotionalTrades[i - 1].result === 'loss') { postLossTotal++; if (emotionalTrades[i].result === 'win') postLossWins++; }
    }
    if (postLossTotal >= 3) {
      const plWR = (postLossWins / postLossTotal * 100).toFixed(0);
      list.push(`After a loss, your next-trade win rate is ${plWR}%. ${Number(plWR) < 40 ? 'Consider taking a break after consecutive losses.' : 'Good bounce-back discipline.'}`);
    }
    // Consecutive loss streak
    let maxConsLoss = 0, cur = 0;
    emotionalTrades.forEach((t: any) => { if (t.result === 'loss') { cur++; maxConsLoss = Math.max(maxConsLoss, cur); } else cur = 0; });
    if (maxConsLoss >= 2) {
      const afterStreakTrades = emotionalTrades.filter((_, i) => {
        for (let j = Math.max(0, i - maxConsLoss); j < i; j++) if (emotionalTrades[j].result === 'win') return false;
        return i >= maxConsLoss;
      });
      const asWins = afterStreakTrades.filter((t: any) => t.result === 'win').length;
      if (afterStreakTrades.length >= 2)
        list.push(`After ${maxConsLoss}+ consecutive losses, your win rate drops to ${(asWins / afterStreakTrades.length * 100).toFixed(0)}%. Pause and reset.`);
    }
    // Session emotion pattern
    const sessionEmotions = groupBy(emotionalTrades, (t: any) => t.session || 'Unknown');
    const bestSession = Object.entries(sessionEmotions).map(([s, ts]) => {
      const confCount = ts.filter((t: any) => t.emotionBefore === 'Confident' || t.emotionBefore === 'Calm').length;
      return { session: s, confPct: (confCount / ts.length) * 100, wr: ts.filter((t: any) => t.result === 'win').length / ts.length * 100 };
    }).sort((a, b) => b.confPct - a.confPct)[0];
    if (bestSession && bestSession.confPct > 50)
      list.push(`You trade most confidently during ${bestSession.session} (${bestSession.confPct.toFixed(0)}% positive state) — front-load your risk there.`);
    // Tilt trigger
    if (streaks.tiltWarning)
      list.push(`⚠️ Tilt detected: ${streaks.longestNeg} consecutive trades in a negative emotional state. Your tilt score is ${streaks.tiltScore.toFixed(0)}%. Implement a cooling-off rule.`);
    return list.slice(0, 5);
  }, [emotionalTrades, emotionMatrix, streaks]);

  // ── Mood Calendar ──────────────────────────────────────────────────────────
  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const moodByDay: Record<number, any> = {};
  moodLog.forEach((m: any) => { const d = new Date(m.date); if (d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()) moodByDay[d.getDate()] = m; });

  const handleLogMood = () => {
    const entry = { date: new Date().toISOString(), mood: MOOD_EMOJIS[newMood - 1], confidence: newMood, notes: newNotes };
    const updated = [...moodLog, entry];
    setMoodLog(updated); saveMoodLog(updated); setNewNotes('');
  };

  // ── Best emotion for stats ─────────────────────────────────────────────────
  const bestEmotion = emotionMatrix.find(e => e.count > 0)?.emotion || 'N/A';

  if (loading) return (
    <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center">
      <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 2, ease: 'linear' }}>
        <Brain className="w-8 h-8 text-[#D4AF37]" />
      </motion.div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white p-4 md:p-6 max-w-[1400px] mx-auto">
      {/* Header */}
      <motion.div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6" {...fadeUp}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#D4AF37] to-[#8B6914] flex items-center justify-center">
            <Brain className="w-5 h-5 text-black" />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight">Psychology Engine</h1>
            <p className="text-[11px] text-[#555] uppercase tracking-[0.2em]">Behavioral AI · Emotional Intelligence</p>
          </div>
        </div>
        <motion.button whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
          onClick={() => { setLoading(true); fetch('/api/journal/trades').then(r => r.json()).then((d: any) => { setTrades(Array.isArray(d) ? d : d.trades || []); setLoading(false); }); }}
          className="flex items-center gap-2 px-4 py-2 rounded-lg border border-[rgba(212,175,55,0.2)] bg-[rgba(212,175,55,0.05)] text-[#D4AF37] text-xs font-bold hover:bg-[rgba(212,175,55,0.1)] transition-colors">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </motion.button>
      </motion.div>

      {/* Stats Row */}
      <motion.div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6" variants={stagger} initial="initial" animate="animate">
        <StatBadge icon={BarChart3} label="Trades Analyzed" value={String(emotionalTrades.length)} sub="with emotion data" />
        <StatBadge icon={Sparkles} label="Best Emotion" value={bestEmotion} color={EMOTION_COLORS[bestEmotion] || '#D4AF37'} glow />
        <StatBadge icon={Flame} label="Tilt Score" value={`${streaks.tiltScore.toFixed(0)}%`} sub={streaks.tiltWarning ? '⚠️ Tilt detected' : 'Within normal'} color={streaks.tiltWarning ? '#ef4444' : '#22c55e'} glow={streaks.tiltWarning} />
        <StatBadge icon={Shield} label="Recovery Speed" value={`${radarData[2]?.value || 0}/100`} sub="post-loss bounce back" />
      </motion.div>

      {!emotionalTrades.length ? (
        <GlowCard className="p-12 text-center">
          <Brain className="w-12 h-12 text-[#333] mx-auto mb-4" />
          <p className="text-[#777] text-sm">No trades with emotional data found.</p>
          <p className="text-[#444] text-xs mt-1">Log emotions before/after trades in your Journal to activate the Psychology Engine.</p>
        </GlowCard>
      ) : (
        <>
          {/* Emotion Performance Matrix */}
          <motion.div {...fadeUp} transition={{ delay: 0.1 }} className="mb-6">
            <GlowCard className="p-4 md:p-6">
              <SectionHeader title="Emotion Performance Matrix" badge="CORE" icon={Target} />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {emotionMatrix.filter(e => e.count > 0).map((em, i) => {
                  const Icon = EMOTION_ICONS[em.emotion] || Meh;
                  const isBest = i === 0;
                  return (
                    <motion.div key={em.emotion} whileHover={{ scale: 1.02 }}
                      className={`relative rounded-xl p-4 border transition-all ${isBest ? 'border-[rgba(212,175,55,0.5)] bg-gradient-to-br from-[rgba(212,175,55,0.1)] to-transparent' : 'border-[rgba(212,175,55,0.08)] bg-[rgba(255,255,255,0.02)]'}`}>
                      {isBest && <div className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-gradient-to-br from-[#D4AF37] to-[#8B6914] flex items-center justify-center text-[10px]">👑</div>}
                      <div className="flex items-center gap-2 mb-3">
                        <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: `${EMOTION_COLORS[em.emotion]}20` }}>
                          <Icon className="w-4 h-4" style={{ color: EMOTION_COLORS[em.emotion] }} />
                        </div>
                        <span className="text-xs font-bold text-white">{em.emotion}</span>
                        <span className="text-[10px] text-[#555] ml-auto">{em.count} trades</span>
                      </div>
                      <div className="flex items-end justify-between">
                        <div>
                          <p className="text-2xl font-black" style={{ color: em.winRate >= 55 ? '#22c55e' : em.winRate >= 45 ? '#D4AF37' : '#ef4444' }}>{em.winRate.toFixed(0)}%</p>
                          <p className="text-[10px] text-[#555]">win rate</p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-bold" style={{ color: em.avgPips >= 0 ? '#22c55e' : '#ef4444' }}>{em.avgPips >= 0 ? '+' : ''}{em.avgPips.toFixed(1)}</p>
                          <p className="text-[10px] text-[#555]">avg pips</p>
                        </div>
                      </div>
                      <div className="mt-2 pt-2 border-t border-[rgba(212,175,55,0.06)]">
                        <p className="text-[10px] text-[#666]">Best pair: <span className="text-[#999] font-bold">{em.bestPair}</span></p>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </GlowCard>
          </motion.div>

          {/* Confidence Correlation + Radar — side by side */}
          <motion.div {...fadeUp} transition={{ delay: 0.15 }} className="mb-6">
            <GlowCard className="p-4 md:p-6">
              <div className="flex flex-col lg:flex-row gap-6">
                {/* Confidence Correlation */}
                <div className="lg:w-[60%]">
                  <SectionHeader title="Confidence-Outcome Correlation" badge="INSIGHT" icon={TrendingUp} />
                  {confidenceHeadline && (
                    <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }}
                      className="mb-4 p-3 rounded-lg bg-gradient-to-r from-[rgba(212,175,55,0.1)] to-transparent border border-[rgba(212,175,55,0.2)]">
                      <p className="text-sm font-bold text-[#D4AF37] flex items-center gap-2"><Zap className="w-4 h-4" />{confidenceHeadline}</p>
                    </motion.div>
                  )}
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={confidenceData} barCategoryGap="20%">
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                        <XAxis dataKey="group" tick={{ fill: '#666', fontSize: 11 }} axisLine={{ stroke: '#333' }} />
                        <YAxis tick={{ fill: '#666', fontSize: 11 }} axisLine={{ stroke: '#333' }} domain={[0, 100]} unit="%" />
                        <Tooltip content={<GoldTooltip />} />
                        <Bar dataKey="winRate" name="Win Rate" radius={[4, 4, 0, 0]}>
                          {confidenceData.map((d, i) => <Cell key={i} fill={d.group === 'High' ? '#22c55e' : d.group === 'Medium' ? '#D4AF37' : '#ef4444'} fillOpacity={0.85} />)}
                        </Bar>
                        <Line type="monotone" dataKey="avgPips" name="Avg Pips" stroke="#3b82f6" dot={{ fill: '#3b82f6', r: 4 }} strokeWidth={2} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                {/* Radar */}
                <div className="lg:w-[40%]">
                  <SectionHeader title="Psychology Profile" badge="RADAR" icon={Activity} />
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadarChart data={radarData} outerRadius="70%">
                        <PolarGrid stroke="rgba(212,175,55,0.1)" />
                        <PolarAngleAxis dataKey="axis" tick={{ fill: '#777', fontSize: 9 }} />
                        <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fill: '#444', fontSize: 8 }} />
                        <Radar name="Score" dataKey="value" stroke="#D4AF37" fill="rgba(212,175,55,0.15)" strokeWidth={2} dot={{ fill: '#D4AF37', r: 3 }} />
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </GlowCard>
          </motion.div>

          {/* Before vs After Flow */}
          <motion.div {...fadeUp} transition={{ delay: 0.2 }} className="mb-6">
            <GlowCard className="p-4 md:p-6">
              <SectionHeader title="Before → After Emotion Flow" badge="TRANSITIONS" icon={ArrowRight} />
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={transitionData} layout="vertical" barCategoryGap="15%">
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                    <XAxis type="number" tick={{ fill: '#666', fontSize: 10 }} axisLine={{ stroke: '#333' }} />
                    <YAxis type="category" dataKey="name" width={140} tick={{ fill: '#999', fontSize: 10 }} axisLine={{ stroke: '#333' }} />
                    <Tooltip content={<GoldTooltip />} />
                    <Bar dataKey="Wins" stackId="a" fill="#22c55e" fillOpacity={0.8} radius={[0, 0, 0, 0]} />
                    <Bar dataKey="Losses" stackId="a" fill="#ef4444" fillOpacity={0.8} radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </GlowCard>
          </motion.div>

          {/* Emotional Streaks */}
          <motion.div {...fadeUp} transition={{ delay: 0.25 }} className="mb-6">
            <GlowCard className="p-4 md:p-6">
              <SectionHeader title="Emotional Streak Analysis" badge="STREAKS" icon={Flame} />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                <div className="rounded-xl border border-[rgba(34,197,94,0.2)] bg-[rgba(34,197,94,0.05)] p-4 text-center">
                  <CheckCircle className="w-6 h-6 text-[#22c55e] mx-auto mb-2" />
                  <p className="text-2xl font-black text-[#22c55e]">{streaks.longestPos}</p>
                  <p className="text-[10px] text-[#666] uppercase tracking-wider">Longest Positive Streak</p>
                </div>
                <div className="rounded-xl border border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.05)] p-4 text-center">
                  <AlertTriangle className={`w-6 h-6 mx-auto mb-2 ${streaks.tiltWarning ? 'text-[#ef4444] animate-pulse' : 'text-[#f97316]'}`} />
                  <p className="text-2xl font-black text-[#ef4444]">{streaks.longestNeg}</p>
                  <p className="text-[10px] text-[#666] uppercase tracking-wider">Longest Negative Streak</p>
                </div>
                <div className="rounded-xl border border-[rgba(212,175,55,0.2)] bg-[rgba(212,175,55,0.05)] p-4 text-center">
                  <Thermometer className="w-6 h-6 text-[#D4AF37] mx-auto mb-2" />
                  <p className="text-2xl font-black text-[#D4AF37]">{streaks.tiltScore.toFixed(0)}%</p>
                  <p className="text-[10px] text-[#666] uppercase tracking-wider">Tilt Score</p>
                </div>
              </div>
              {streaks.tiltWarning && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                  className="flex items-center gap-3 p-3 rounded-lg bg-[rgba(239,68,68,0.08)] border border-[rgba(239,68,68,0.2)]">
                  <AlertTriangle className="w-5 h-5 text-[#ef4444] shrink-0" />
                  <div>
                    <p className="text-sm font-bold text-[#ef4444]">Tilt Warning Active</p>
                    <p className="text-[11px] text-[#888]">{streaks.longestNeg} consecutive trades in a negative emotional state detected. Consider implementing a mandatory cooldown after 2 negative-emotion trades.</p>
                  </div>
                </motion.div>
              )}
              {/* Streak timeline */}
              <div className="mt-4 flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {emotionalTrades.slice(0, 60).map((t: any, i: number) => {
                  const neg = NEGATIVE_EMOTIONS.has(t.emotionBefore);
                  const won = t.result === 'win';
                  return (
                    <motion.div key={i} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: i * 0.01 }}
                      title={`${t.emotionBefore} → ${t.result} (${t.pips} pips)`}
                      className={`w-3 h-3 rounded-sm cursor-default ${won ? 'bg-[#22c55e]' : t.result === 'loss' ? 'bg-[#ef4444]' : 'bg-[#D4AF37]'} ${neg ? 'ring-1 ring-[#ef4444]/60' : ''}`} />
                  );
                })}
              </div>
              <div className="flex items-center gap-4 mt-2 text-[10px] text-[#555]">
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#22c55e]" /> Win</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#ef4444]" /> Loss</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#D4AF37]" /> BE</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-transparent ring-1 ring-[#ef4444]/60" /> Negative emotion</span>
              </div>
            </GlowCard>
          </motion.div>

          {/* Mood Tracker */}
          <motion.div {...fadeUp} transition={{ delay: 0.3 }} className="mb-6">
            <GlowCard className="p-4 md:p-6">
              <SectionHeader title="Mood Tracker" icon={Smile} badge="DAILY LOG" />
              <div className="flex items-center gap-3 mb-4">
                {moodEmojis.map(m => (
                  <button key={m.label} onClick={() => setMoodInput(p => ({ ...p, mood: m.label }))}
                    className={`text-2xl p-2 rounded-lg transition-all ${moodInput.mood === m.label ? 'bg-[rgba(212,175,55,0.2)] ring-1 ring-[var(--gold)] scale-110' : 'hover:bg-white/5'}`}>
                    {m.emoji}
                  </button>
                ))}
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-[10px] text-[#555] uppercase">Confidence</span>
                  <input type="range" min="1" max="10" value={moodInput.confidence} onChange={e => setMoodInput(p => ({ ...p, confidence: +e.target.value }))}
                    className="w-24 accent-[var(--gold)]" />
                  <span className="text-sm font-bold text-white w-6">{moodInput.confidence}</span>
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={logMood} className="px-4 py-2 rounded-lg bg-[var(--gold)] text-black font-bold text-xs hover:brightness-110 transition">
                  Log Today's Mood
                </button>
                <span className="text-[10px] text-[#555] self-center">{moodLog.length} entries logged</span>
              </div>
              <div className="mt-4 grid grid-cols-7 gap-1 max-w-md">
                {Array.from({ length: 30 }, (_, i) => {
                  const d = new Date(); d.setDate(d.getDate() - 29 + i);
                  const key = d.toISOString().slice(0, 10);
                  const entry = moodLog.find(m => m.date === key);
                  return <div key={i} title={entry ? `${entry.mood} (${entry.confidence}/10)` : 'No log'}
                    className={`w-full aspect-square rounded-sm text-[8px] flex items-center justify-center ${entry ? 'bg-[rgba(212,175,55,0.2)]' : 'bg-white/[0.02]'}`}>
                    {entry ? moodEmojis.find(m => m.label === entry.mood)?.emoji || '?' : ''}
                  </div>;
                })}
              </div>
            </GlowCard>
          </motion.div>

          {/* AI Psychology Insights */}
          <motion.div {...fadeUp} transition={{ delay: 0.35 }} className="mb-6">
            <GlowCard className="p-4 md:p-6">
              <SectionHeader title="AI Psychology Insights" icon={Sparkles} badge="NEURAL ANALYSIS" />
              <div className="grid gap-3">
                {insights.map((ins, i) => (
                  <motion.div key={i} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }}
                    className="flex items-start gap-3 p-3 rounded-lg bg-black/40 border border-[rgba(212,175,55,0.08)]">
                    <Sparkles className="w-4 h-4 text-[var(--gold)] shrink-0 mt-0.5" />
                    <p className="text-xs text-[#aaa] leading-relaxed">{ins}</p>
                  </motion.div>
                ))}
                {insights.length === 0 && <p className="text-[#555] text-xs">Add trades with emotions to generate insights.</p>}
              </div>
            </GlowCard>
          </motion.div>
        </>
      )}
    </div>
  );
}