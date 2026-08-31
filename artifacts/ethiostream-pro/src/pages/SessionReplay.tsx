import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play, Pause, SkipForward, SkipBack, RefreshCw, Clock, Target,
  TrendingUp, TrendingDown, Zap, Eye, Calendar, ArrowRight,
  AlertTriangle, CheckCircle, XCircle, Minus, Film, Camera,
  FastForward, Rewind, Volume2, Maximize, BarChart3, Activity, Flame
} from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine } from 'recharts';
import { GlowCard, StatBadge, SectionHeader } from '../components/shared/GlowCard';

const GOLD = '#D4AF37';
const SPEEDS = [1, 2, 5, 10];
const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

type Trade = any;
interface Session { date: string; trades: Trade[] }

export default function SessionReplay() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selDate, setSelDate] = useState('');
  const [cIdx, setCIdx] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [done, setDone] = useState(false);
  const [calM, setCalM] = useState(new Date().getMonth());
  const [calY, setCalY] = useState(new Date().getFullYear());
  const ivRef = useRef<any>(null);

  const sess = sessions.find(s => s.date === selDate);
  const sTrades = sess?.trades || [];
  const cur = sTrades[cIdx] || null;

  useEffect(() => {
    fetch('/api/journal/trades').then(r => r.json()).then((d: any) => {
      const all: Trade[] = Array.isArray(d) ? d : d.trades || [];
      setTrades(all);
      const grp: Record<string, Trade[]> = {};
      all.forEach((t: any) => {
        const dt = (t.createdAt || t.date || '').slice(0, 10);
        if (!dt) return;
        (grp[dt] = grp[dt] || []).push(t);
      });
      const ss = Object.entries(grp)
        .map(([date, ts]) => ({ date, trades: ts.sort((a, b) => new Date(a.createdAt || a.date).getTime() - new Date(b.createdAt || b.date).getTime()) }))
        .sort((a, b) => b.date.localeCompare(a.date));
      setSessions(ss);
      if (ss.length) setSelDate(ss[0].date);
    }).catch(() => {});
  }, []);

  const pnl = (t: any) => { const r = t.result ?? t.pnl ?? 0; return typeof r === 'string' ? parseFloat(r) || 0 : r || 0; };
  const grd = (t: any) => t.grade || t.setupGrade || 'B';
  const dr = (t: any) => ((t.direction || t.type || '') as string).toUpperCase();

  const isRevenge = (i: number) => {
    if (i <= 0) return false;
    const pv = sTrades[i - 1];
    if (pnl(pv) >= 0) return false;
    const dt = new Date(pv.createdAt || pv.date).getTime();
    const ct = new Date(sTrades[i].createdAt || sTrades[i].date).getTime();
    return (ct - dt) < 1800000;
  };

  const isOvertrade = (i: number) => {
    const t = sTrades[i]; if (!t) return false;
    const ct = new Date(t.createdAt || t.date).getTime();
    return sTrades.slice(0, i + 1).filter(tr => {
      const tt = new Date(tr.createdAt || tr.date).getTime();
      return tt >= ct - 3600000 && tt <= ct;
    }).length > 5;
  };

  const dq = (t: any) => {
    const p = pnl(t), g = grd(t);
    if (p > 0 && (g === 'A' || g === 'A+')) return { l: 'Excellent', c: '#22c55e', I: CheckCircle };
    if (p > 0) return { l: 'Good', c: '#86efac', I: CheckCircle };
    if (p === 0) return { l: 'Break Even', c: '#facc15', I: Minus };
    if ('CDF'.includes(g)) return { l: 'Bad Decision', c: '#ef4444', I: XCircle };
    return { l: 'Acceptable Loss', c: '#f97316', I: AlertTriangle };
  };

  const eqData = sTrades.slice(0, cIdx + 1).reduce((a: any[], t, i) => {
    a.push({ i: i + 1, v: (i === 0 ? 0 : a[i - 1].v) + pnl(t) });
    return a;
  }, []);

  const cPnl = sTrades.slice(0, cIdx + 1).reduce((s, t) => s + pnl(t), 0);
  const cWins = sTrades.slice(0, cIdx + 1).filter(t => pnl(t) > 0).length;
  const wStreak = (() => { let s = 0; for (let i = cIdx; i >= 0; i--) { if (pnl(sTrades[i]) > 0) s++; else break; } return s; })();
  const lStreak = (() => { let s = 0; for (let i = cIdx; i >= 0; i--) { if (pnl(sTrades[i]) < 0) s++; else break; } return s; })();

  const sGrade = () => {
    if (cIdx < 2) return '—';
    const n = cIdx + 1, wr = cWins / n, avg = cPnl / n;
    if (wr >= 0.7 && avg > 5) return 'A+';
    if (wr >= 0.6 && avg > 2) return 'A';
    if (wr >= 0.5 && avg > 0) return 'B';
    if (wr >= 0.4) return 'C';
    return 'D';
  };

  const best = cIdx >= 0 ? sTrades.slice(0, cIdx + 1).reduce((b, t) => pnl(t) > pnl(b) ? t : b, sTrades[0]) : null;
  const worst = cIdx >= 0 ? sTrades.slice(0, cIdx + 1).reduce((w, t) => pnl(t) < pnl(w) ? t : w, sTrades[0]) : null;
  const dqScore = cIdx >= 0 ? Math.round(sTrades.slice(0, cIdx + 1).filter(t => { const g = grd(t); return 'AB'.includes(g) || g === 'A+'; }).length / (cIdx + 1) * 100) : 0;

  const calDays = (() => {
    const start = new Date(calY, calM, 1).getDay();
    const dim = new Date(calY, calM + 1, 0).getDate();
    const days: { d: number; s?: Session }[] = [];
    for (let i = 0; i < start; i++) days.push({ d: 0 });
    for (let d = 1; d <= dim; d++) {
      const ds = `${calY}-${String(calM + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({ d, s: sessions.find(s => s.date === ds) });
    }
    return days;
  })();

  const sessColor = (s: Session) => { const p = s.trades.reduce((a, t) => a + pnl(t), 0); return p > 0 ? '#22c55e' : p < 0 ? '#ef4444' : GOLD; };

  const togglePlay = useCallback(() => {
    if (playing) { clearInterval(ivRef.current); setPlaying(false); }
    else { if (done) { setCIdx(-1); setDone(false); } setPlaying(true); }
  }, [playing, done]);

  useEffect(() => {
    if (!playing || !sTrades.length) { clearInterval(ivRef.current); return; }
    ivRef.current = setInterval(() => {
      setCIdx(p => {
        if (p >= sTrades.length - 1) { clearInterval(ivRef.current); setPlaying(false); setDone(true); return p; }
        return p + 1;
      });
    }, 1500 / speed);
    return () => clearInterval(ivRef.current);
  }, [playing, speed, sTrades.length]);

  const pickSession = (date: string) => { clearInterval(ivRef.current); setPlaying(false); setDone(false); setSelDate(date); setCIdx(-1); };
  const reset = () => { clearInterval(ivRef.current); setPlaying(false); setDone(false); setCIdx(-1); };

  const avgSc = sessions.length ? (sessions.reduce((s, ss) => s + ss.trades.reduce((a, t) => a + (pnl(t) > 0 ? 1 : 0), 0) / (ss.trades.length || 1), 0) / sessions.length * 100).toFixed(0) : '0';
  const bestS = sessions.reduce((b: any, s) => { const p = s.trades.reduce((a, t) => a + pnl(t), 0); return p > (b?.p ?? -Infinity) ? { d: s.date, p } : b; }, null);
  const tStyle = { contentStyle: { background: '#111', border: '1px solid rgba(212,175,55,0.2)', borderRadius: 8, fontSize: 11 } };

  if (!trades.length) return (
    <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center">
        <Film className="w-16 h-16 mx-auto mb-4 text-[#333]" />
        <p className="text-[#555] text-sm">No trading sessions recorded yet.</p>
        <p className="text-[#444] text-xs mt-1">Complete trades in your journal to generate replays.</p>
      </motion.div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0a0a0a] p-4 md:p-6 space-y-5 max-w-[1440px] mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#D4AF37] to-[#8B6914] flex items-center justify-center">
            <Film className="w-5 h-5 text-black" />
          </div>
          <div>
            <h1 className="text-white font-bold text-lg tracking-tight">Session Replay</h1>
            <p className="text-[#555] text-[10px] uppercase tracking-[0.2em] font-semibold">Timelapse Engine</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-black/60 border border-[rgba(212,175,55,0.15)]">
            <Calendar className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span className="text-white text-xs font-medium">{selDate || 'No session'}</span>
          </div>
          <motion.button whileTap={{ scale: 0.95 }} onClick={reset}
            className="p-2 rounded-lg bg-black/60 border border-[rgba(212,175,55,0.15)] text-[#777] hover:text-[#D4AF37] transition-colors">
            <RefreshCw className="w-4 h-4" />
          </motion.button>
        </div>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatBadge icon={Camera} label="Sessions Recorded" value={String(sessions.length)} sub="Total captured" color={GOLD} />
        <StatBadge icon={BarChart3} label="Total Trades" value={String(trades.length)} sub="Across all sessions" color="#60a5fa" />
        <StatBadge icon={Activity} label="Avg Session Score" value={`${avgSc}%`} sub="Win rate average" color="#a78bfa" />
        <StatBadge icon={TrendingUp} label="Best Session" value={bestS ? bestS.d.slice(5) : '—'} sub={bestS ? `+${bestS.p.toFixed(1)} pips` : 'N/A'} color="#22c55e" glow />
      </div>

      {/* Calendar | Timeline | Decision */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Calendar */}
        <GlowCard className="lg:col-span-3 p-4">
          <SectionHeader title="Session Calendar" badge="Select" icon={Calendar} />
          <div className="flex items-center justify-between mb-3">
            <button onClick={() => { if (!calM) { setCalM(11); setCalY(y => y - 1); } else setCalM(m => m - 1); }} className="text-[#555] hover:text-[#D4AF37] text-xs">‹ Prev</button>
            <span className="text-white text-xs font-semibold">{MONTHS[calM]} {calY}</span>
            <button onClick={() => { if (calM === 11) { setCalM(0); setCalY(y => y + 1); } else setCalM(m => m + 1); }} className="text-[#555] hover:text-[#D4AF37] text-xs">Next ›</button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center mb-1">{DAYS.map(d => <div key={d} className="text-[9px] text-[#444] font-bold uppercase py-1">{d}</div>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {calDays.map((cd, i) => {
              if (!cd.d) return <div key={i} />;
              const isSel = cd.s?.date === selDate;
              const c = cd.s ? sessColor(cd.s) : '';
              return (
                <button key={i} onClick={() => cd.s && pickSession(cd.s.date)}
                  className={`relative w-full aspect-square rounded-md text-[10px] font-semibold flex items-center justify-center transition-all ${isSel ? 'ring-1 ring-[#D4AF37]' : ''} ${cd.s ? 'hover:scale-110 cursor-pointer' : 'text-[#333] cursor-default'}`}
                  style={cd.s ? { background: `${c}20`, color: c, border: `1px solid ${c}40` } : {}}>
                  {cd.d}
                  {cd.s && <div className="absolute -bottom-0.5 w-1 h-1 rounded-full" style={{ background: c }} />}
                </button>
              );
            })}
          </div>
          <div className="mt-4 space-y-1.5 max-h-48 overflow-y-auto">
            {sessions.slice(0, 8).map(s => {
              const sp = s.trades.reduce((a, t) => a + pnl(t), 0);
              const sc = sessColor(s);
              return (
                <button key={s.date} onClick={() => pickSession(s.date)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition-all ${s.date === selDate ? 'bg-[rgba(212,175,55,0.1)] border border-[rgba(212,175,55,0.3)]' : 'bg-black/30 border border-transparent hover:border-[rgba(212,175,55,0.1)]'}`}>
                  <div>
                    <p className="text-white text-[11px] font-medium">{s.date}</p>
                    <p className="text-[#555] text-[9px]">{s.trades.length} trades</p>
                  </div>
                  <span className="text-[11px] font-bold" style={{ color: sc }}>{sp > 0 ? '+' : ''}{sp.toFixed(1)}</span>
                </button>
              );
            })}
          </div>
        </GlowCard>

        {/* Timeline & Controls */}
        <GlowCard className="lg:col-span-6 p-4">
          <SectionHeader title="Replay Timeline" badge={`${sTrades.length} trades`} icon={Film} />
          <div className="flex items-center justify-center gap-3 mb-4">
            <motion.button whileTap={{ scale: 0.9 }} onClick={() => { setCIdx(i => Math.max(-1, i - 1)); setDone(false); }} className="p-2 rounded-lg bg-black/60 border border-[rgba(212,175,55,0.15)] text-[#777] hover:text-white transition-colors"><SkipBack className="w-4 h-4" /></motion.button>
            <motion.button whileTap={{ scale: 0.9 }} onClick={togglePlay}
              className="w-12 h-12 rounded-full bg-gradient-to-br from-[#D4AF37] to-[#8B6914] flex items-center justify-center text-black shadow-lg shadow-[rgba(212,175,55,0.2)]">
              {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
            </motion.button>
            <motion.button whileTap={{ scale: 0.9 }} onClick={() => { setCIdx(i => Math.min(sTrades.length - 1, i + 1)); setDone(false); }} className="p-2 rounded-lg bg-black/60 border border-[rgba(212,175,55,0.15)] text-[#777] hover:text-white transition-colors"><SkipForward className="w-4 h-4" /></motion.button>
            <div className="flex items-center gap-1 ml-3">
              {SPEEDS.map(s => (
                <button key={s} onClick={() => setSpeed(s)} className={`px-2 py-1 rounded text-[10px] font-bold transition-all ${speed === s ? 'bg-[#D4AF37] text-black' : 'bg-black/60 text-[#555] border border-[rgba(212,175,55,0.15)] hover:text-[#D4AF37]'}`}>{s}x</button>
              ))}
            </div>
          </div>

          {/* Timeline Bar */}
          <div className="relative h-14 bg-black/40 rounded-xl border border-[rgba(212,175,55,0.08)] overflow-hidden mb-4">
            {sTrades.map((t, i) => {
              const pos = sTrades.length > 1 ? (i / (sTrades.length - 1)) * 100 : 50;
              const p = pnl(t), isCur = i === cIdx, vis = i <= cIdx;
              const rev = vis && isRevenge(i), ovr = vis && isOvertrade(i);
              return (
                <motion.div key={i} initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute flex flex-col items-center" style={{ left: `${pos}%`, top: 4, transform: 'translateX(-50%)' }}>
                  {rev && <motion.div animate={{ scale: [1, 1.4, 1] }} transition={{ repeat: Infinity, duration: 0.8 }} className="absolute -top-2.5 text-[7px] font-black text-red-400 bg-red-400/20 px-1 rounded whitespace-nowrap">REVENGE</motion.div>}
                  {ovr && <motion.div animate={{ scale: [1, 1.4, 1] }} transition={{ repeat: Infinity, duration: 0.8 }} className="absolute -top-2.5 text-[7px] font-black text-orange-400 bg-orange-400/20 px-1 rounded whitespace-nowrap">OVER</motion.div>}
                  <div className={`rounded-full border-2 transition-all ${isCur ? 'w-4 h-4' : 'w-2.5 h-2.5'}`}
                    style={{ background: vis ? (p > 0 ? '#22c55e' : p < 0 ? '#ef4444' : '#facc15') : '#222',
                      borderColor: isCur ? '#fff' : vis ? (p > 0 ? '#22c55e80' : p < 0 ? '#ef444480' : '#facc1580') : '#333',
                      boxShadow: isCur ? `0 0 12px ${p > 0 ? '#22c55e80' : p < 0 ? '#ef444480' : '#facc1580'}` : 'none', marginTop: rev || ovr ? 8 : 0 }} />
                </motion.div>
              );
            })}
            {sTrades.length > 0 && cIdx >= 0 && (
              <motion.div className="absolute top-0 bottom-0 left-0 pointer-events-none" animate={{ width: `${sTrades.length > 1 ? (cIdx / (sTrades.length - 1)) * 100 : 0}%` }}>
                <div className="h-full bg-gradient-to-r from-transparent via-[rgba(212,175,55,0.08)] to-transparent" />
              </motion.div>
            )}
          </div>

          {/* Current Trade Card */}
          <AnimatePresence mode="wait">
            {cur ? (
              <motion.div key={cIdx} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
                className="rounded-xl p-4 border" style={{
                  background: pnl(cur) > 0 ? 'rgba(34,197,94,0.06)' : pnl(cur) < 0 ? 'rgba(239,68,68,0.06)' : 'rgba(250,204,21,0.06)',
                  borderColor: pnl(cur) > 0 ? 'rgba(34,197,94,0.3)' : pnl(cur) < 0 ? 'rgba(239,68,68,0.3)' : 'rgba(250,204,21,0.3)' }}>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-white font-bold text-sm">{cur.pair || cur.symbol || '—'}</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${dr(cur) === 'LONG' || dr(cur) === 'BUY' ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'}`}>{dr(cur) || '—'}</span>
                    <span className="text-[9px] text-[#555]">#{cIdx + 1}</span>
                  </div>
                  <span className={`font-bold text-lg ${pnl(cur) > 0 ? 'text-green-400' : pnl(cur) < 0 ? 'text-red-400' : 'text-yellow-400'}`}>{pnl(cur) > 0 ? '+' : ''}{pnl(cur).toFixed(1)} pips</span>
                </div>
                <div className="grid grid-cols-4 gap-2 text-[10px]">
                  <div><span className="text-[#555]">Entry</span><p className="text-white font-medium">{cur.entry || cur.entryPrice || '—'}</p></div>
                  <div><span className="text-[#555]">SL</span><p className="text-red-400 font-medium">{cur.stopLoss || cur.sl || '—'}</p></div>
                  <div><span className="text-[#555]">TP</span><p className="text-green-400 font-medium">{cur.takeProfit || cur.tp || '—'}</p></div>
                  <div><span className="text-[#555]">Grade</span><p className="text-[#D4AF37] font-medium">{grd(cur)}</p></div>
                </div>
              </motion.div>
            ) : (
              <div className="h-[88px] flex items-center justify-center border border-dashed border-[rgba(212,175,55,0.1)] rounded-xl">
                <p className="text-[#444] text-xs">Press <span className="text-[#D4AF37]">▶ Play</span> to start the session replay</p>
              </div>
            )}
          </AnimatePresence>

          {sTrades.length > 0 && (
            <div className="mt-3 flex items-center gap-2">
              <span className="text-[9px] text-[#555] font-medium">{cIdx + 1}/{sTrades.length}</span>
              <div className="flex-1 h-1 bg-black/40 rounded-full overflow-hidden">
                <motion.div className="h-full rounded-full" animate={{ width: `${sTrades.length > 0 ? ((cIdx + 1) / sTrades.length) * 100 : 0}%` }} style={{ background: cPnl >= 0 ? '#22c55e' : '#ef4444' }} />
              </div>
              {done && <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[9px] text-[#D4AF37] font-bold">REPLAY COMPLETE</motion.span>}
            </div>
          )}
        </GlowCard>

        {/* Decision Panel */}
        <GlowCard className="lg:col-span-3 p-4">
          <SectionHeader title="Decision Analysis" badge={cIdx >= 0 ? `#${cIdx + 1}` : undefined} icon={Target} />
          {cIdx >= 0 && cur ? (
            <div className="space-y-3">
              {(() => { const dqResult = dq(cur); return (
              <div className="flex items-center gap-2 p-3 rounded-lg" style={{ background: `${dqResult.c}10`, border: `1px solid ${dqResult.c}30` }}>
                <dqResult.I className="w-4 h-4" style={{ color: dqResult.c }} />
                <div><p className="text-[10px] text-[#555]">Decision Quality</p><p className="text-xs font-bold" style={{ color: dqResult.c }}>{dqResult.l}</p></div>
              </div>
              ); })()}
              {isRevenge(cIdx) && (
                <motion.div initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className="flex items-center gap-2 p-2 rounded-lg bg-red-400/10 border border-red-400/20">
                  <Zap className="w-3.5 h-3.5 text-red-400" /><div><p className="text-[9px] text-red-400/70">Flag Detected</p><p className="text-[11px] text-red-400 font-bold">Revenge Trade</p></div>
                </motion.div>
              )}
              {isOvertrade(cIdx) && (
                <motion.div initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className="flex items-center gap-2 p-2 rounded-lg bg-orange-400/10 border border-orange-400/20">
                  <Flame className="w-3.5 h-3.5 text-orange-400" /><div><p className="text-[9px] text-orange-400/70">Flag Detected</p><p className="text-[11px] text-orange-400 font-bold">Overtrading</p></div>
                </motion.div>
              )}
              <div className="space-y-2 text-[10px]">
                <div className="flex justify-between"><span className="text-[#555]">Emotion Before</span><span className="text-white font-medium">{cur.emotion || cur.emotionalState || cur.mood || 'Neutral'}</span></div>
                <div className="flex justify-between"><span className="text-[#555]">Setup Grade</span><span className="font-medium" style={{ color: grd(cur).includes('A') ? '#22c55e' : grd(cur) === 'B' ? '#facc15' : '#ef4444' }}>{grd(cur)}</span></div>
                <div className="flex justify-between"><span className="text-[#555]">Result</span><span className={`font-bold ${pnl(cur) > 0 ? 'text-green-400' : pnl(cur) < 0 ? 'text-red-400' : 'text-yellow-400'}`}>{pnl(cur) > 0 ? 'WIN' : pnl(cur) < 0 ? 'LOSS' : 'BE'}</span></div>
                <div className="flex justify-between"><span className="text-[#555]">Session P&L</span><span className={`font-bold ${cPnl > 0 ? 'text-green-400' : cPnl < 0 ? 'text-red-400' : 'text-white'}`}>{cPnl > 0 ? '+' : ''}{cPnl.toFixed(1)}</span></div>
              </div>
              <div className="pt-2 border-t border-[rgba(212,175,55,0.08)]">
                <p className="text-[9px] text-[#444] uppercase tracking-wider font-bold mb-1.5">Recent Trades</p>
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {sTrades.slice(Math.max(0, cIdx - 4), cIdx + 1).reverse().map((t, ri) => {
                    const realI = cIdx - ri;
                    return (
                      <div key={ri} className={`flex items-center justify-between px-2 py-1 rounded text-[10px] ${realI === cIdx ? 'bg-white/5' : ''}`}>
                        <div className="flex items-center gap-1.5">
                          <div className={`w-1.5 h-1.5 rounded-full ${pnl(t) > 0 ? 'bg-green-500' : pnl(t) < 0 ? 'bg-red-500' : 'bg-yellow-500'}`} />
                          <span className="text-[#777]">#{realI + 1}</span><span className="text-white">{t.pair || t.symbol || '—'}</span>
                        </div>
                        <span className={`font-medium ${pnl(t) > 0 ? 'text-green-400' : pnl(t) < 0 ? 'text-red-400' : 'text-yellow-400'}`}>{pnl(t) > 0 ? '+' : ''}{pnl(t).toFixed(1)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="h-40 flex items-center justify-center"><p className="text-[#444] text-xs">Start replay to see decisions</p></div>
          )}
        </GlowCard>
      </div>

      {/* Equity Curve Replay */}
      <GlowCard className="p-4">
        <SectionHeader title="Equity Curve Replay" badge={cIdx >= 0 ? `${cIdx + 1} trades` : 'Waiting'} icon={Activity} />
        {eqData.length > 0 ? (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={eqData} margin={{ top: 10, right: 20, left: 10, bottom: 0 }}>
                <defs>
                  <linearGradient id="eqG" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={cPnl >= 0 ? '#22c55e' : '#ef4444'} stopOpacity={0.3} />
                    <stop offset="100%" stopColor={cPnl >= 0 ? '#22c55e' : '#ef4444'} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(212,175,55,0.06)" />
                <XAxis dataKey="i" tick={{ fontSize: 10, fill: '#555' }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} />
                <YAxis tick={{ fontSize: 10, fill: '#555' }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} />
                <Tooltip {...tStyle} formatter={(v: any) => [`${v.toFixed(1)} pips`, 'Cumulative P&L']} />
                <ReferenceLine y={0} stroke="rgba(212,175,55,0.2)" strokeDasharray="4 4" />
                <Area type="monotone" dataKey="v" stroke={cPnl >= 0 ? '#22c55e' : '#ef4444'} strokeWidth={2} fill="url(#eqG)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="h-56 flex items-center justify-center border border-dashed border-[rgba(212,175,55,0.08)] rounded-xl">
            <div className="text-center">
              <Eye className="w-8 h-8 mx-auto mb-2 text-[#333]" />
              <p className="text-[#444] text-xs">Play the replay to watch the equity curve draw in real time</p>
            </div>
          </div>
        )}
      </GlowCard>

      {/* Session Stats + Key Moments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Session Stats */}
        <GlowCard className="p-4">
          <SectionHeader title="Session Statistics" badge={sGrade()} icon={BarChart3} />
          {cIdx >= 0 ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-lg bg-black/40 border border-[rgba(212,175,55,0.08)]">
                <p className="text-[9px] text-[#555] uppercase tracking-wider font-bold">Session Date</p>
                <p className="text-white font-bold text-sm mt-1">{selDate}</p>
              </div>
              <div className="p-3 rounded-lg bg-black/40 border border-[rgba(212,175,55,0.08)]">
                <p className="text-[9px] text-[#555] uppercase tracking-wider font-bold">Trades Taken</p>
                <p className="text-white font-bold text-sm mt-1">{cIdx + 1} <span className="text-[#555] font-normal">/ {sTrades.length}</span></p>
              </div>
              <div className="p-3 rounded-lg bg-black/40 border border-[rgba(212,175,55,0.08)]">
                <p className="text-[9px] text-[#555] uppercase tracking-wider font-bold">Running P&L</p>
                <p className={`font-bold text-sm mt-1 ${cPnl > 0 ? 'text-green-400' : cPnl < 0 ? 'text-red-400' : 'text-white'}`}>{cPnl > 0 ? '+' : ''}{cPnl.toFixed(1)} <span className="text-[#555] font-normal text-[10px]">pips</span></p>
              </div>
              <div className="p-3 rounded-lg bg-black/40 border border-[rgba(212,175,55,0.08)]">
                <p className="text-[9px] text-[#555] uppercase tracking-wider font-bold">Win Rate</p>
                <p className="text-[#D4AF37] font-bold text-sm mt-1">{cIdx >= 0 ? ((cWins / (cIdx + 1)) * 100).toFixed(0) : 0}%</p>
              </div>
              <div className="p-3 rounded-lg bg-black/40 border border-[rgba(212,175,55,0.08)]">
                <p className="text-[9px] text-[#555] uppercase tracking-wider font-bold">Win Streak</p>
                <p className="text-green-400 font-bold text-sm mt-1">{wStreak > 0 ? `🔥 ${wStreak} in a row` : '—'}</p>
              </div>
              <div className="p-3 rounded-lg bg-black/40 border border-[rgba(212,175,55,0.08)]">
                <p className="text-[9px] text-[#555] uppercase tracking-wider font-bold">Loss Streak</p>
                <p className="text-red-400 font-bold text-sm mt-1">{lStreak > 0 ? `⚠ ${lStreak} in a row` : '—'}</p>
              </div>
            </div>
          ) : (
            <div className="h-48 flex items-center justify-center"><p className="text-[#444] text-xs">Session stats appear during replay</p></div>
          )}
        </GlowCard>

        {/* Key Moments Summary */}
        <GlowCard className="p-4">
          <SectionHeader title="Key Moments" badge={done ? 'Complete' : undefined} icon={Zap} />
          {cIdx >= 2 ? (
            <div className="space-y-3">
              {/* Best Trade */}
              {best && (
                <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className="flex items-center gap-3 p-3 rounded-lg bg-green-500/5 border border-green-500/15">
                  <div className="w-8 h-8 rounded-lg bg-green-500/20 flex items-center justify-center shrink-0"><TrendingUp className="w-4 h-4 text-green-400" /></div>
                  <div className="min-w-0">
                    <p className="text-[9px] text-green-400/60 uppercase tracking-wider font-bold">Best Trade</p>
                    <p className="text-white text-xs font-bold truncate">{best.pair || best.symbol || '—'} — <span className="text-green-400">+{pnl(best).toFixed(1)} pips</span></p>
                    <p className="text-[9px] text-[#555]">Grade {grd(best)} • {dr(best)}</p>
                  </div>
                </motion.div>
              )}
              {/* Worst Trade */}
              {worst && pnl(worst) < 0 && (
                <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 }} className="flex items-center gap-3 p-3 rounded-lg bg-red-500/5 border border-red-500/15">
                  <div className="w-8 h-8 rounded-lg bg-red-500/20 flex items-center justify-center shrink-0"><TrendingDown className="w-4 h-4 text-red-400" /></div>
                  <div className="min-w-0">
                    <p className="text-[9px] text-red-400/60 uppercase tracking-wider font-bold">Worst Trade</p>
                    <p className="text-white text-xs font-bold truncate">{worst.pair || worst.symbol || '—'} — <span className="text-red-400">{pnl(worst).toFixed(1)} pips</span></p>
                    <p className="text-[9px] text-[#555]">Grade {grd(worst)} • {dr(worst)}</p>
                  </div>
                </motion.div>
              )}
              {/* Emotional Swing */}
              {(() => {
                let maxSwing = 0, si = 0;
                for (let i = 1; i <= cIdx; i++) { const sw = Math.abs(pnl(sTrades[i]) - pnl(sTrades[i - 1])); if (sw > maxSwing) { maxSwing = sw; si = i; } }
                const swingTrade = sTrades[si];
                const from = pnl(sTrades[si - 1]) > 0 ? 'Confident' : 'Anxious';
                const to = pnl(swingTrade) > 0 ? 'Euphoric' : 'Frustrated';
                return maxSwing > 0 ? (
                  <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 }} className="flex items-center gap-3 p-3 rounded-lg bg-purple-500/5 border border-purple-500/15">
                    <div className="w-8 h-8 rounded-lg bg-purple-500/20 flex items-center justify-center shrink-0"><Eye className="w-4 h-4 text-purple-400" /></div>
                    <div className="min-w-0">
                      <p className="text-[9px] text-purple-400/60 uppercase tracking-wider font-bold">Biggest Emotional Swing</p>
                      <p className="text-white text-xs font-bold">{from} → {to}</p>
                      <p className="text-[9px] text-[#555]">{swingTrade?.pair || swingTrade?.symbol || '—'} • {maxSwing.toFixed(1)} pip swing</p>
                    </div>
                  </motion.div>
                ) : null;
              })()}
              {/* Decision Quality Score */}
              <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 }} className="flex items-center gap-3 p-3 rounded-lg bg-[rgba(212,175,55,0.05)] border border-[rgba(212,175,55,0.15)]">
                <div className="w-8 h-8 rounded-lg bg-[rgba(212,175,55,0.2)] flex items-center justify-center shrink-0"><Target className="w-4 h-4 text-[#D4AF37]" /></div>
                <div className="min-w-0 flex-1">
                  <p className="text-[9px] text-[#D4AF37]/60 uppercase tracking-wider font-bold">Decision Quality Score</p>
                  <div className="flex items-center gap-3 mt-1">
                    <p className="text-white text-lg font-black">{dqScore}%</p>
                    <div className="flex-1 h-2 bg-black/40 rounded-full overflow-hidden">
                      <motion.div className="h-full rounded-full" animate={{ width: `${dqScore}%` }} style={{ background: dqScore >= 70 ? '#22c55e' : dqScore >= 50 ? '#facc15' : '#ef4444' }} />
                    </div>
                  </div>
                  <p className="text-[9px] text-[#555]">{dqScore >= 70 ? 'Disciplined session — excellent decisions' : dqScore >= 50 ? 'Mixed quality — room for improvement' : 'Poor decision quality — review required'}</p>
                </div>
              </motion.div>
              {/* Revenge & Overtrade counts */}
              {(() => {
                const revCount = sTrades.slice(0, cIdx + 1).filter((_, i) => isRevenge(i)).length;
                const ovrCount = sTrades.slice(0, cIdx + 1).filter((_, i) => isOvertrade(i)).length;
                return (revCount > 0 || ovrCount > 0) ? (
                  <div className="flex gap-2">
                    {revCount > 0 && <div className="flex-1 p-2 rounded-lg bg-red-500/10 border border-red-500/15 text-center"><p className="text-[9px] text-red-400/60 font-bold">REVENGE</p><p className="text-red-400 font-black text-sm">{revCount}</p></div>}
                    {ovrCount > 0 && <div className="flex-1 p-2 rounded-lg bg-orange-500/10 border border-orange-500/15 text-center"><p className="text-[9px] text-orange-400/60 font-bold">OVERTRADED</p><p className="text-orange-400 font-black text-sm">{ovrCount}</p></div>}
                  </div>
                ) : null;
              })()}
            </div>
          ) : (
            <div className="h-48 flex items-center justify-center"><p className="text-[#444] text-xs">Key moments appear after 3+ trades</p></div>
          )}
        </GlowCard>
      </div>
    </div>
  );
}
