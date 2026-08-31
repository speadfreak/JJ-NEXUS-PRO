import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  Crosshair, Clock, Zap, Target, TrendingUp, BarChart2, Brain,
  RefreshCcw, Settings, AlertTriangle, CheckCircle, ArrowRight,
  Sun, Globe, Timer, Flame, Calendar, ChevronDown, ChevronRight, Sparkles
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell, ReferenceLine } from 'recharts';
import { GlowCard, StatBadge, SectionHeader } from '../components/shared/GlowCard';

/* ─── Types ─── */
type Trade = { pair: string; direction: string; result: string; pips: number; strategy: string; session: string; createdAt: string; grade: string };
type HourData = { hour: number; label: string; winRate: number; trades: number; wins: number; totalPips: number; bestStrat: string };
type KillZone = { strategy: string; startHour: number; endHour: number; zoneLabel: string; winRate: number; overallWR: number; trades: number; wins: number; improvement: number; totalPips: number };
type Insight = { icon: any; text: string; type: 'success' | 'warning' | 'info' };
type ScheduleSlot = { hour: number; label: string; strategies: string[]; isOptimal: boolean; expectedWR: number };

/* ─── Constants ─── */
const SESSIONS = [
  { start: 0, end: 3, label: 'Tokyo', color: '#8B5CF6' },
  { start: 3, end: 7, label: 'Late Asia', color: '#6366F1' },
  { start: 7, end: 9, label: 'London Open', color: '#D4AF37' },
  { start: 9, end: 13, label: 'London', color: '#F59E0B' },
  { start: 13, end: 15, label: 'London Close', color: '#EF4444' },
  { start: 15, end: 17, label: 'NY Open', color: '#10B981' },
  { start: 17, end: 21, label: 'New York', color: '#22D3EE' },
  { start: 21, end: 24, label: 'Late NY', color: '#64748B' },
];
const STORAGE_KEY = 'jjnexus_kill_zones';

/* ─── Helpers ─── */
const pad = (n: number) => String(n).padStart(2, '0');
const isWin = (t: Trade) => t.result === 'win' || (t.pips != null && t.pips > 0);
const getHour = (t: Trade) => new Date(t.createdAt).getUTCHours();
const getSessionForHour = (h: number) => SESSIONS.find(s => h >= s.start && h < s.end) || SESSIONS[7];
const wr = (w: number, t: number) => t > 0 ? Math.round((w / t) * 1000) / 10 : 0;
const barColor = (w: number, top: boolean) => top ? '#D4AF37' : w >= 65 ? '#22C55E' : w >= 50 ? '#D4AF37' : '#EF4444';

const Tip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const s = getSessionForHour(d.hour);
  return (
    <div className='bg-black/90 border border-[rgba(212,175,55,0.2)] rounded-lg px-3 py-2 text-xs'>
      <div className='text-white font-semibold'>{pad(d.hour)}:00 UTC — {s.label}</div>
      <div className='text-[#777]'>WR: <span className='text-white'>{d.winRate}%</span> · Trades: <span className='text-white'>{d.trades}</span></div>
      <div className='text-[#777]'>Pips: <span className={d.totalPips >= 0 ? 'text-green-400' : 'text-red-400'}>{d.totalPips >= 0 ? '+' : ''}{d.totalPips}</span></div>
      {d.bestStrat && <div className='text-[#777]'>Best: <span className='text-[#D4AF37]'>{d.bestStrat}</span></div>}
    </div>
  );
};

/* ─── Main ─── */
export default function SmartKillZone() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showCfg, setShowCfg] = useState(false);
  const [minTrades, setMinTrades] = useState(5);
  const [winSz, setWinSz] = useState(2);
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch('/api/journal/trades');
        const d: any[] = await r.json();
        setTrades((Array.isArray(d) ? d : []).filter((t: any) => t.createdAt && (t.result || t.pips != null))
          .map((t: any) => ({ ...t, pips: Number(t.pips) || 0, result: (t.result || '').toLowerCase() })));
      } catch { setTrades([]); }
      finally { setLoading(false); }
    })();
  }, []);

  useEffect(() => { const iv = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(iv); }, []);

  const hourlyData: HourData[] = useMemo(() => {
    const b: Record<number, { w: number; t: number; p: number; s: Record<string, number> }> = {};
    for (let h = 0; h < 24; h++) b[h] = { w: 0, t: 0, p: 0, s: {} };
    for (const t of trades) {
      const h = getHour(t); b[h].t++; b[h].p += t.pips;
      if (isWin(t)) { b[h].w++; const sn = t.strategy || 'Untagged'; b[h].s[sn] = (b[h].s[sn] || 0) + 1; }
    }
    return Array.from({ length: 24 }, (_, h) => {
      const x = b[h]; const best = Object.entries(x.s).sort((a, b) => b[1] - a[1])[0];
      return { hour: h, label: pad(h) + ':00', winRate: wr(x.w, x.t), trades: x.t, wins: x.w, totalPips: Math.round(x.p * 10) / 10, bestStrat: best?.[0] || '' };
    });
  }, [trades]);

  const topHours = useMemo(() =>
    hourlyData.filter(h => h.trades >= minTrades).sort((a, b) => b.winRate - a.winRate).slice(0, 3).map(h => h.hour), [hourlyData, minTrades]);

  const killZones: KillZone[] = useMemo(() => {
    const sm = new Map<string, Trade[]>();
    for (const t of trades) { const s = t.strategy || 'Untagged'; if (!sm.has(s)) sm.set(s, []); sm.get(s)!.push(t); }
    const res: KillZone[] = [];
    for (const [strat, st] of sm) {
      if (st.length < minTrades) continue;
      const ow = st.filter(isWin).length, owr = wr(ow, st.length);
      let best: KillZone | null = null;
      for (let s = 0; s < 24; s++) {
        const e = (s + winSz) % 24;
        const zt = st.filter(t => { const h = getHour(t); return e > s ? h >= s && h < e : h >= s || h < e; });
        if (zt.length < minTrades) continue;
        const zw = zt.filter(isWin).length, zwr = wr(zw, zt.length), imp = Math.round((zwr - owr) * 10) / 10;
        const zp = Math.round(zt.reduce((a, t) => a + t.pips, 0) * 10) / 10;
        if (!best || zwr > best.winRate || (zwr === best.winRate && zt.length > best.trades))
          best = { strategy: strat, startHour: s, endHour: e, zoneLabel: e > s ? `${pad(s)}:00-${pad(e)}:00 UTC` : `${pad(s)}:00-${pad(e)}:00 UTC`, winRate: zwr, overallWR: owr, trades: zt.length, wins: zw, improvement: imp, totalPips: zp };
      }
      if (best && best.improvement > 0) res.push(best);
    }
    res.sort((a, b) => b.improvement - a.improvement);
    if (res.length) try { localStorage.setItem(STORAGE_KEY, JSON.stringify(res)); } catch { /* noop */ }
    return res;
  }, [trades, minTrades, winSz]);

  const sessionBreakdown = useMemo(() => {
    if (!trades.length) return [];
    const sessSet = new Set(trades.map(t => t.session).filter(Boolean));
    const out: any[] = [];
    for (const sn of sessSet) {
      const st = trades.filter(t => t.session === sn); if (st.length < minTrades) continue;
      const sw = st.filter(isWin).length, swr = wr(sw, st.length);
      const bk: Record<string, { w: number; t: number }> = {};
      for (const t of st) {
        const d = new Date(t.createdAt), sl = pad(d.getUTCHours()) + ':' + pad(Math.floor(d.getUTCMinutes() / 15) * 15);
        if (!bk[sl]) bk[sl] = { w: 0, t: 0 }; bk[sl].t++; if (isWin(t)) bk[sl].w++;
      }
      const slots = Object.entries(bk).sort(([a], [b]) => a.localeCompare(b)).map(([slot, d]) => ({ slot, winRate: wr(d.w, d.t), trades: d.t }));
      const best = slots.length ? slots.reduce((a, b) => a.winRate > b.winRate ? a : b) : null;
      out.push({ session: sn, winRate: swr, trades: st.length, slots, best });
    }
    return out;
  }, [trades, minTrades]);

  const schedule: ScheduleSlot[] = useMemo(() => {
    return Array.from({ length: 24 }, (_, h) => {
      const strats: string[] = []; let maxW = 0;
      for (const kz of killZones) {
        const inZ = kz.endHour > kz.startHour ? h >= kz.startHour && h < kz.endHour : h >= kz.startHour || h < kz.endHour;
        if (inZ && !strats.includes(kz.strategy)) { strats.push(kz.strategy); if (kz.winRate > maxW) maxW = kz.winRate; }
      }
      return { hour: h, label: pad(h) + ':00', strategies: strats, isOptimal: strats.length > 0, expectedWR: maxW || hourlyData[h].winRate };
    });
  }, [hourlyData, killZones, now]);

  const nextWindow = useMemo(() => {
    const ch = now.getUTCHours();
    for (let o = 0; o < 24; o++) {
      const s = schedule[(ch + o) % 24]; if (s.isOptimal && s.strategies.length) return { slot: s, minsUntil: o * 60 };
    } return null;
  }, [schedule, now]);

  const insights: Insight[] = useMemo(() => {
    const r: Insight[] = [];
    if (trades.length < minTrades) { r.push({ icon: AlertTriangle, text: `Need at least ${minTrades} trades to discover patterns. Have ${trades.length}.`, type: 'warning' }); return r; }
    if (sessionBreakdown.length) {
      const all = sessionBreakdown.flatMap((s: any) => s.slots.filter((sl: any) => sl.trades >= minTrades));
      if (all.length) { const b = all.reduce((a: any, b: any) => a.winRate > b.winRate ? a : b); r.push({ icon: Target, text: `Best 15-min window: ${b.slot} UTC with ${b.winRate}% WR (${b.trades} trades).`, type: 'success' }); }
    }
    const sm = new Map<string, Trade[]>();
    for (const t of trades) { const s = t.strategy || 'Untagged'; if (!sm.has(s)) sm.set(s, []); sm.get(s)!.push(t); }
    for (const [strat, st] of sm) {
      const jm = new Map<string, Trade[]>();
      for (const t of st) { const j = t.session || 'Unknown'; if (!jm.has(j)) jm.set(j, []); jm.get(j)!.push(t); }
      for (const [sess, st2] of jm) {
        if (st2.length >= minTrades) { const w = wr(st2.filter(isWin).length, st2.length); if (w < 40) r.push({ icon: AlertTriangle, text: `Avoid ${strat} during ${sess} — only ${w}% WR across ${st2.length} trades.`, type: 'warning' }); }
      }
    }
    if (killZones.length) {
      const b = killZones[0];
      r.push({ icon: Sparkles, text: `Switching to ${b.strategy} during ${b.zoneLabel} improves edge by +${b.improvement}% over overall ${b.overallWR}% WR.`, type: 'info' });
      r.push({ icon: Brain, text: `Discovered ${killZones.length} strategy-specific kill zones. Focus on these windows for maximum edge.`, type: 'success' });
    }
    return r.slice(0, 6);
  }, [trades, killZones, sessionBreakdown, minTrades]);

  const bestWR = useMemo(() => hourlyData.filter(h => h.trades >= minTrades).sort((a, b) => b.winRate - a.winRate)[0]?.winRate ?? 0, [hourlyData, minTrades]);
  const avgImp = useMemo(() => killZones.length ? Math.round(killZones.reduce((s, k) => s + k.improvement, 0) / killZones.length * 10) / 10 : 0, [killZones]);
  const curH = now.getUTCHours();

  /* ─── Loading ─── */
  if (loading) return (
    <div className='min-h-screen bg-[#0a0a0a] flex items-center justify-center'>
      <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}><RefreshCcw size={32} className='text-[#D4AF37]' /></motion.div>
    </div>);

  /* ─── Empty ─── */
  if (!trades.length) return (
    <div className='min-h-screen bg-[#0a0a0a] p-6'><div className='max-w-5xl mx-auto'><GlowCard className='text-center py-16'>
      <Crosshair size={48} className='text-[#444] mx-auto mb-4' />
      <h2 className='text-white text-xl font-bold mb-2'>No Trade Data Found</h2>
      <p className='text-[#777] max-w-md mx-auto'>Add trades to your journal to unlock AI-powered kill zone discovery.</p>
    </GlowCard></div></div>);

  /* ─── Render ─── */
  return (
    <div className='min-h-screen bg-[#0a0a0a] text-white p-4 md:p-6 space-y-5'><div className='max-w-6xl mx-auto'>

      {/* Header */}
      <div className='flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5'>
        <div className='flex items-center gap-3'>
          <motion.div animate={{ scale: [1, 1.15, 1] }} transition={{ repeat: Infinity, duration: 2 }}><Crosshair size={28} className='text-[#D4AF37]' /></motion.div>
          <div>
            <h1 className='text-xl md:text-2xl font-bold text-white flex items-center gap-2'>
              Smart Kill Zone Scheduler
              <span className='text-[10px] font-medium bg-[rgba(212,175,55,0.15)] text-[#D4AF37] px-2 py-0.5 rounded-full flex items-center gap-1'><Brain size={10} /> AI LEARNING</span>
            </h1>
            <p className='text-[#777] text-xs mt-0.5'>Discovers your strategy-specific optimal time windows</p>
          </div>
        </div>
        <div className='flex items-center gap-2'>
          <button onClick={() => setShowCfg(!showCfg)} className='flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[rgba(255,255,255,0.08)] bg-black/30 text-[#777] hover:text-white hover:border-[rgba(212,175,55,0.3)] transition-colors text-sm'><Settings size={14} /> Config</button>
          <button onClick={async () => {
            setLoading(true);
            try { const r = await fetch('/api/journal/trades'); const d: any[] = await r.json(); setTrades((Array.isArray(d) ? d : []).filter((t: any) => t.createdAt).map((t: any) => ({ ...t, pips: Number(t.pips) || 0, result: (t.result || '').toLowerCase() }))); } catch { setTrades([]); }
            setLoading(false);
          }} className='flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[rgba(212,175,55,0.2)] bg-[rgba(212,175,55,0.06)] text-[#D4AF37] hover:bg-[rgba(212,175,55,0.12)] transition-colors text-sm'><RefreshCcw size={14} /> Refresh</button>
        </div>
      </div>

      {/* Config */}
      {showCfg && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}><GlowCard className='mb-5'>
          <div className='flex flex-wrap gap-6'>
            <div><label className='text-[#777] text-xs uppercase tracking-wider block mb-1.5'>Min Trades</label>
              <input type='number' value={minTrades} min={1} max={50} onChange={e => setMinTrades(Math.max(1, +e.target.value))}
                className='w-24 bg-black/60 border border-[rgba(255,255,255,0.1)] rounded-lg px-3 py-1.5 text-white text-sm focus:outline-none focus:border-[#D4AF37]' /></div>
            <div><label className='text-[#777] text-xs uppercase tracking-wider block mb-1.5'>Window Size</label>
              <div className='flex gap-1'>{[1, 2, 3].map(w => (
                <button key={w} onClick={() => setWinSz(w)} className={`px-3 py-1.5 rounded-lg text-sm transition-colors ${winSz === w ? 'bg-[#D4AF37] text-black font-semibold' : 'bg-black/60 border border-[rgba(255,255,255,0.1)] text-[#777] hover:text-white'}`}>{w}h</button>
              ))}</div></div>
          </div>
        </GlowCard></motion.div>)}

      {/* Stats */}
      <div className='grid grid-cols-2 md:grid-cols-4 gap-3 mb-5'>
        <StatBadge icon={BarChart2} label='Trades Analyzed' value={trades.length} />
        <StatBadge icon={Zap} label='Zones Found' value={killZones.length} accent />
        <StatBadge icon={Target} label='Best Hourly WR' value={`${bestWR}%`} accent />
        <StatBadge icon={TrendingUp} label='Avg Improvement' value={`+${avgImp}%`} />
      </div>

      {/* 24h Performance Grid */}
      <GlowCard className='mb-5'>
        <SectionHeader icon={Clock} title='24-Hour Performance Grid' subtitle='Win rate by hour — gold bars = your top 3' />
        <div className='h-64 md:h-72'><ResponsiveContainer width='100%' height='100%'>
          <BarChart data={hourlyData} margin={{ top: 10, right: 10, left: -10, bottom: 5 }}>
            <CartesianGrid strokeDasharray='3 3' stroke='rgba(255,255,255,0.04)' />
            <XAxis dataKey='label' tick={{ fill: '#777', fontSize: 10 }} axisLine={{ stroke: 'rgba(255,255,255,0.06)' }} tickLine={false} />
            <YAxis domain={[0, 100]} tick={{ fill: '#777', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(v: number) => `${v}%`} />
            <Tooltip content={<Tip />} cursor={{ fill: 'rgba(212,175,55,0.04)' }} />
            <ReferenceLine y={50} stroke='rgba(255,255,255,0.1)' strokeDasharray='4 4' />
            <ReferenceLine y={65} stroke='rgba(34,197,94,0.3)' strokeDasharray='4 4' />
            <Bar dataKey='winRate' radius={[3, 3, 0, 0]} maxBarSize={28}>
              {hourlyData.map((e, i) => <Cell key={i} fill={e.trades === 0 ? 'rgba(255,255,255,0.03)' : barColor(e.winRate, topHours.includes(e.hour))} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer></div>
        <div className='flex flex-wrap gap-3 mt-3'>
          {SESSIONS.map(s => (<div key={s.label} className='flex items-center gap-1.5 text-[11px] text-[#777]'><div className='w-2.5 h-2.5 rounded-sm' style={{ backgroundColor: s.color, opacity: 0.7 }} />{s.label} ({pad(s.start)}-{pad(s.end)})</div>))}
        </div>
      </GlowCard>

      {/* Per-Strategy Kill Zones */}
      <GlowCard className='mb-5'>
        <SectionHeader icon={Crosshair} title='Per-Strategy Kill Zone Discovery' subtitle='Sliding window finds your optimal time ranges per strategy' />
        {!killZones.length ? (
          <div className='text-center py-10'><Flame size={36} className='text-[#444] mx-auto mb-3' /><p className='text-[#777] text-sm'>{trades.length < minTrades ? `Need ≥${minTrades} trades.` : 'No improving zones found. Try lowering min trades.'}</p></div>
        ) : (
          <div className='space-y-2.5 max-h-[400px] overflow-y-auto pr-1' style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(212,175,55,0.2) transparent' }}>
            {killZones.map((kz, i) => {
              const exp = expanded === kz.strategy;
              return (
                <motion.div key={kz.strategy} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }}>
                  <button onClick={() => setExpanded(exp ? null : kz.strategy)} className={`w-full text-left rounded-lg border p-3.5 transition-all ${exp ? 'border-[rgba(212,175,55,0.3)] bg-[rgba(212,175,55,0.06)]' : 'border-[rgba(255,255,255,0.06)] bg-black/30 hover:border-[rgba(212,175,55,0.15)]'}`}>
                    <div className='flex items-center justify-between'>
                      <div className='flex items-center gap-3'>
                        <div className='w-8 h-8 rounded-md bg-[rgba(212,175,55,0.1)] flex items-center justify-center text-[#D4AF37] font-bold text-sm'>#{i + 1}</div>
                        <div><div className='text-white font-semibold text-sm'>{kz.strategy}</div><div className='text-[#D4AF37] text-xs font-medium flex items-center gap-1.5'><Timer size={11} />{kz.zoneLabel}</div></div>
                      </div>
                      <div className='flex items-center gap-4'>
                        <div className='text-right'><div className={`text-lg font-bold ${kz.winRate >= 65 ? 'text-green-400' : kz.winRate >= 50 ? 'text-[#D4AF37]' : 'text-red-400'}`}>{kz.winRate}%</div><div className='text-[#777] text-[10px]'>zone WR</div></div>
                        <div className='text-right'><div className='text-white/60 text-sm'>{kz.overallWR}%</div><div className='text-[#777] text-[10px]'>overall</div></div>
                        <div className={`px-2 py-1 rounded-md text-xs font-bold ${kz.improvement >= 15 ? 'bg-green-500/15 text-green-400' : 'bg-[rgba(212,175,55,0.1)] text-[#D4AF37]'}`}>+{kz.improvement}%</div>
                        {exp ? <ChevronRight size={16} className='text-[#777]' /> : <ChevronDown size={16} className='text-[#777]' />}
                      </div>
                    </div>
                  </button>
                  {exp && (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className='ml-11 mt-1.5 space-y-1.5 text-xs'>
                      <div className='flex gap-4 text-[#777]'><span>Sample: <span className='text-white'>{kz.trades} trades</span> ({kz.wins}W/{kz.trades - kz.wins}L)</span><span>Pips: <span className={kz.totalPips >= 0 ? 'text-green-400' : 'text-red-400'}>{kz.totalPips >= 0 ? '+' : ''}{kz.totalPips}</span></span></div>
                      <div className='flex gap-1 mt-1'>
                        {Array.from({ length: winSz }, (_, idx) => {
                          const h = (kz.startHour + idx) % 24;
                          const st = trades.filter(t => (t.strategy || 'Untagged') === kz.strategy && getHour(t) === h);
                          const w = wr(st.filter(isWin).length, st.length);
                          return (<div key={h} className='flex-1 bg-black/40 rounded px-2 py-1.5 border border-[rgba(255,255,255,0.04)]'>
                            <div className='text-[#777]'>{pad(h)}:00</div><div className={`font-semibold ${w >= 65 ? 'text-green-400' : w >= 50 ? 'text-[#D4AF37]' : 'text-red-400'}`}>{w}%</div><div className='text-[#444]'>{st.length}t</div></div>);
                        })}
                      </div>
                    </motion.div>)}
                </motion.div>);
            })}
          </div>)}
      </GlowCard>

      {/* Today's Smart Schedule */}
      <GlowCard className='mb-5'>
        <SectionHeader icon={Calendar} title="Today's Smart Schedule" subtitle='Optimal windows highlighted with recommended strategies' />
        <div className='space-y-1 max-h-[320px] overflow-y-auto pr-1' style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(212,175,55,0.2) transparent' }}>
          {nextWindow && (
            <motion.div animate={{ opacity: [0.7, 1, 0.7] }} transition={{ repeat: Infinity, duration: 2.5 }} className='flex items-center gap-3 px-3 py-2.5 rounded-lg border border-[rgba(212,175,55,0.3)] bg-[rgba(212,175,55,0.06)] mb-2'>
              <Zap size={18} className='text-[#D4AF37] shrink-0' /><div className='text-sm'>
                <span className='text-white font-semibold'>Next Window: </span><span className='text-[#D4AF37]'>{nextWindow.slot.label} UTC</span>
                <span className='text-[#777]'> — {nextWindow.slot.strategies.join(', ')}</span>
                {nextWindow.minsUntil > 0 && <span className='text-[#777] ml-2'>({nextWindow.minsUntil} min away)</span>}
                {nextWindow.minsUntil === 0 && <span className='text-green-400 ml-2 font-semibold'>● LIVE NOW</span>}
              </div>
            </motion.div>)}
          {schedule.map((sl) => {
            const isCur = sl.hour === curH;
            const sess = getSessionForHour(sl.hour);
            return (
              <div key={sl.hour} className={`flex items-center gap-3 px-3 py-1.5 rounded-lg border transition-all ${isCur ? 'border-[rgba(212,175,55,0.4)] bg-[rgba(212,175,55,0.08)]' : sl.isOptimal ? 'border-[rgba(212,175,55,0.12)] bg-[rgba(212,175,55,0.03)]' : 'border-transparent'}`}>
                <div className={`w-12 text-right text-xs font-mono shrink-0 ${isCur ? 'text-[#D4AF37] font-bold' : 'text-[#777]'}`}>{sl.label}</div>
                {isCur && <div className='w-1.5 h-1.5 rounded-full bg-[#D4AF37] animate-pulse shrink-0' />}
                <div className='h-5 w-1 rounded-full shrink-0' style={{ backgroundColor: sess.color, opacity: sl.isOptimal ? 0.9 : 0.3 }} />
                <div className='flex-1 min-w-0'>
                  <div className='flex items-center gap-1.5'><span className='text-xs text-[#777]'>{sess.label}</span>
                    {sl.isOptimal && <span className='text-[10px] bg-[rgba(212,175,55,0.15)] text-[#D4AF37] px-1.5 py-0.5 rounded font-medium'>{sl.strategies.join(', ')}</span>}
                  </div>
                </div>
                <div className='text-right shrink-0'>
                  {sl.isOptimal ? <span className='text-green-400 text-xs font-semibold flex items-center gap-1'><CheckCircle size={12} />{sl.expectedWR}%</span>
                    : hourlyData[sl.hour].trades > 0 ? <span className='text-[#444] text-xs'>{hourlyData[sl.hour].winRate}%</span>
                    : <span className='text-[#333] text-xs'>—</span>}
                </div>
              </div>);
          })}
        </div>
      </GlowCard>

      {/* Session 15-min Breakdown */}
      {sessionBreakdown.length > 0 && (
        <GlowCard className='mb-5'>
          <SectionHeader icon={Globe} title='Session 15-Minute Breakdown' subtitle='Granular performance within each session' />
          <div className='space-y-4'>
            {sessionBreakdown.map((sess: any) => (
              <div key={sess.session} className='rounded-lg border border-[rgba(255,255,255,0.06)] bg-black/30 p-3.5'>
                <div className='flex items-center justify-between mb-2.5'>
                  <div className='flex items-center gap-2'><Sun size={14} className='text-[#D4AF37]' /><span className='text-white font-semibold text-sm'>{sess.session}</span><span className='text-[#777] text-xs'>{sess.trades}t · {sess.winRate}% WR</span></div>
                  {sess.best && <div className='flex items-center gap-1.5 text-xs'><span className='text-[#777]'>Peak:</span><span className='text-[#D4AF37] font-semibold'>{sess.best.slot}</span><span className='text-green-400 font-semibold'>{sess.best.winRate}%</span></div>}
                </div>
                <div className='flex gap-1 overflow-x-auto pb-1'>
                  {sess.slots.map((sl: any, idx: number) => (
                    <div key={idx} className={`flex-shrink-0 w-16 rounded-md px-2 py-2 text-center border ${sess.best && sl.slot === sess.best.slot ? 'border-[rgba(212,175,55,0.4)] bg-[rgba(212,175,55,0.08)]' : 'border-[rgba(255,255,255,0.04)] bg-black/30'}`}>
                      <div className='text-[10px] text-[#777] font-mono'>{sl.slot}</div>
                      <div className={`text-sm font-bold mt-0.5 ${sl.winRate >= 65 ? 'text-green-400' : sl.winRate >= 50 ? 'text-[#D4AF37]' : 'text-red-400'}`}>{sl.trades ? `${sl.winRate}%` : '—'}</div>
                      <div className='text-[9px] text-[#444]'>{sl.trades}t</div>
                    </div>))}
                </div>
              </div>))}
          </div>
        </GlowCard>)}

      {/* Insights */}
      <GlowCard>
        <SectionHeader icon={Sparkles} title='Learning Insights' subtitle='AI recommendations based on your patterns' />
        <div className='space-y-2.5'>
          {insights.map((ins, i) => {
            const Ic = ins.icon;
            return (
              <motion.div key={i} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }}
                className={`flex items-start gap-3 px-3.5 py-3 rounded-lg border ${ins.type === 'success' ? 'border-green-500/15 bg-green-500/5' : ins.type === 'warning' ? 'border-red-500/15 bg-red-500/5' : 'border-[rgba(212,175,55,0.12)] bg-[rgba(212,175,55,0.04)]'}`}>
                <Ic size={16} className={`mt-0.5 shrink-0 ${ins.type === 'success' ? 'text-green-400' : ins.type === 'warning' ? 'text-red-400' : 'text-[#D4AF37]'}`} />
                <p className='text-sm text-[#ccc] leading-relaxed'>{ins.text}</p>
              </motion.div>);
          })}
        </div>
      </GlowCard>

    </div></div>);
}
