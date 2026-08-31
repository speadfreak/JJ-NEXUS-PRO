import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  Map, Layers, Eye, RefreshCcw, Zap, Target, Activity, Globe,
  BarChart2, ArrowUpRight, ArrowDownRight, TrendingUp, Crosshair,
  AlertTriangle, Shield, Flame, Sparkles, Maximize2, Eye as SearchIcon
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { GlowCard, StatBadge, SectionHeader } from '../components/shared/GlowCard';

const PAIRS = ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'NAS100', 'GBPJPY', 'AUDUSD'];
const SESSIONS = ['London', 'New York', 'Asian'] as const;

interface LiquidityZone {
  pair: string;
  price: number;
  score: number;
  type: 'buy' | 'sell';
  session: string;
}

function generateLiquidityZones(trades: any[]): LiquidityZone[] {
  const zones: LiquidityZone[] = [];
  const ranges: Record<string, { min: number; max: number; pipSize: number }> = {
    XAUUSD: { min: 2250, max: 2450, pipSize: 10 },
    EURUSD: { min: 1.0800, max: 1.1200, pipSize: 0.002 },
    GBPUSD: { min: 1.2600, max: 1.3000, pipSize: 0.002 },
    USDJPY: { min: 140, max: 155, pipSize: 0.5 },
    NAS100: { min: 18000, max: 20000, pipSize: 50 },
    GBPJPY: { min: 190, max: 205, pipSize: 0.5 },
    AUDUSD: { min: 0.6500, max: 0.6900, pipSize: 0.002 },
  };

  PAIRS.forEach(pair => {
    const r = ranges[pair];
    if (!r) return;
    const pairTrades = trades.filter((t: any) => t.pair === pair);
    const roundNums: number[] = [];
    const step = r.pipSize * 25;
    for (let p = r.min; p <= r.max; p += step) {
      roundNums.push(Math.round(p * 10000) / 10000);
    }
    SESSIONS.forEach(session => {
      const sessionMultiplier = session === 'London' ? 1.2 : session === 'New York' ? 1.0 : 0.6;
      roundNums.forEach(price => {
        const isRound = pair === 'XAUUSD' ? price % 50 === 0 : pair === 'NAS100' ? price % 500 === 0 : true;
        const baseScore = isRound ? 60 + Math.random() * 40 : 20 + Math.random() * 50;
        const tradeBonus = pairTrades.reduce((s: number, t: any) => {
          const sl = parseFloat(t.stopLoss);
          const tp = parseFloat(t.takeProfit);
          if (Math.abs(sl - price) < step * 2) return s + 15;
          if (Math.abs(tp - price) < step * 2) return s + 10;
          return s;
        }, 0);
        const score = Math.min(100, (baseScore + tradeBonus) * sessionMultiplier);
        if (score > 30) {
          zones.push({ pair, price, score, type: Math.random() > 0.5 ? 'buy' : 'sell', session });
        }
      });
    });
  });
  return zones;
}

function scoreToColor(score: number, alpha = 1): string {
  if (score > 80) return `rgba(239, 68, 68, ${alpha})`;
  if (score > 60) return `rgba(249, 115, 22, ${alpha})`;
  if (score > 40) return `rgba(234, 179, 8, ${alpha})`;
  if (score > 20) return `rgba(34, 197, 94, ${alpha})`;
  return `rgba(59, 130, 246, ${alpha})`;
}

export default function LiquidityHeatmap() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [trades, setTrades] = useState<any[]>([]);
  const [selectedSession, setSelectedSession] = useState<string>('London');
  const [hoveredZone, setHoveredZone] = useState<LiquidityZone | null>(null);
  const [selectedPairs, setSelectedPairs] = useState<Set<string>>(new Set(PAIRS));
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });
  const allZones = useMemo(() => generateLiquidityZones(trades), [trades]);
  const filteredZones = useMemo(() =>
    allZones.filter(z => z.session === selectedSession && selectedPairs.has(z.pair)),
    [allZones, selectedSession, selectedPairs]
  );

  useEffect(() => {
    fetch('/api/journal/trades', { cache: 'no-store' })
      .then(r => r.json()).then((d: any) => setTrades(Array.isArray(d) ? d : d.trades || [])).catch(() => {});
  }, []);

  const drawHeatmap = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const activePairs = PAIRS.filter(p => selectedPairs.has(p));
    if (activePairs.length === 0) return;

    const marginLeft = 90;
    const marginTop = 30;
    const cellW = (rect.width - marginLeft - 20) / 20;
    const cellH = Math.min(50, (rect.height - marginTop - 20) / activePairs.length);
    const gap = 2;

    ctx.font = '11px Inter, system-ui, sans-serif';
    activePairs.forEach((pair, yi) => {
      const y = marginTop + yi * (cellH + gap);
      ctx.fillStyle = '#777';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(pair, marginLeft - 10, y + cellH / 2);

      const pairZones = filteredZones.filter(z => z.pair === pair);
      for (let xi = 0; xi < 20; xi++) {
        const x = marginLeft + xi * (cellW + gap);
        const zoneIdx = Math.floor((xi / 20) * pairZones.length);
        const zone = pairZones[zoneIdx];
        const score = zone ? zone.score : 0;

        const isHovered = hoveredZone && hoveredZone.pair === pair && zone && hoveredZone.price === zone.price;

        const color = scoreToColor(score, isHovered ? 0.95 : 0.7);
        ctx.fillStyle = color;
        const r = 3;
        const x2 = x + cellW - gap;
        const y2 = y + cellH - gap;
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x2 - r, y);
        ctx.quadraticCurveTo(x2, y, x2, y + r);
        ctx.lineTo(x2, y2 - r);
        ctx.quadraticCurveTo(x2, y2, x2 - r, y2);
        ctx.lineTo(x + r, y2);
        ctx.quadraticCurveTo(x, y2, x, y2 - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
        ctx.fill();

        if (score > 0 && zone) {
          const grad = ctx.createRadialGradient(x + cellW / 2, y + cellH / 2, 0, x + cellW / 2, y + cellH / 2, cellW / 2);
          grad.addColorStop(0, `rgba(255, 255, 255, ${isHovered ? 0.25 : 0.12})`);
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = grad;
          ctx.fill();

          if (score > 70) {
            ctx.fillStyle = 'rgba(255,255,255,0.6)';
            ctx.font = '8px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`${score.toFixed(0)}`, x + cellW / 2, y + cellH / 2 + 3);
            ctx.font = '11px Inter, system-ui, sans-serif';
          }
        }
      }
    });
  }, [filteredZones, selectedPairs, hoveredZone]);

  useEffect(() => { drawHeatmap(); }, [drawHeatmap]);
  useEffect(() => {
    const handleResize = () => drawHeatmap();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [drawHeatmap]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const activePairs = PAIRS.filter(p => selectedPairs.has(p));
    const cellH = Math.min(50, (rect.height - 30 - 20) / Math.max(1, activePairs.length));
    const gap = 2;
    const pairIdx = Math.floor((y - 30) / (cellH + gap));
    if (pairIdx >= 0 && pairIdx < activePairs.length) {
      const pair = activePairs[pairIdx];
      const pairZones = filteredZones.filter(z => z.pair === pair);
      const cellIdx = Math.floor((x - 90) / ((rect.width - 110) / 20));
      const zoneIdx = Math.floor((cellIdx / 20) * pairZones.length);
      if (pairZones[zoneIdx]) {
        setHoveredZone(prev => prev?.price === pairZones[zoneIdx].price ? null : pairZones[zoneIdx]);
        setTooltipPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      }
    }
  };

  const topZones = useMemo(() =>
    [...filteredZones].sort((a, b) => b.score - a.score).slice(0, 10), [filteredZones]);

  const sessionStats = useMemo(() => SESSIONS.map(s => {
    const zones = allZones.filter(z => z.session === s);
    return {
      session: s,
      count: zones.length,
      avgScore: zones.length ? zones.reduce((sum, z) => sum + z.score, 0) / zones.length : 0,
      buySide: zones.filter(z => z.type === 'buy').length,
      sellSide: zones.filter(z => z.type === 'sell').length,
    };
  }), [allZones]);

  const togglePair = (pair: string) => {
    setSelectedPairs(prev => {
      const next = new Set(prev);
      if (next.has(pair)) next.delete(pair); else next.add(pair);
      return next;
    });
  };

  return (
    <div className="h-full overflow-y-auto">
      <motion.div className="flex flex-col items-start sm:flex-row items-center justify-between gap-3 mb-6"
        initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[rgba(212,175,55,0.15)] flex items-center justify-center">
            <Map className="w-5 h-5 text-[var(--gold)]" />
          </div>
          <div>
            <h1 className="text-white font-bold text-xl flex items-center gap-2">
              Global Liquidity Heatmap
              <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-[rgba(212,175,55,0.15)] text-[var(--gold)] border border-[rgba(212,175,55,0.3)]">3D VISUALIZATION</span>
            </h1>
            <p className="text-[#555] text-xs">Where stop losses and liquidity pools cluster across pairs</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-[rgba(212,175,55,0.2)] overflow-hidden">
            {SESSIONS.map(s => (
              <button key={s} onClick={() => setSelectedSession(s)}
                className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider transition-colors ${selectedSession === s ? 'bg-[var(--gold)] text-black' : 'text-[#666] hover:text-white hover:bg-white/5'}`}>
                {s}
              </button>
            ))}
          </div>
          <button onClick={() => { setTrades([]); fetch('/api/journal/trades', { cache: 'no-store' }).then(r => r.json()).then((d: any) => setTrades(Array.isArray(d) ? d : [])); }}
            className="p-2 rounded-lg border border-[rgba(212,175,55,0.2)] text-[#666] hover:text-[var(--gold)] hover:border-[var(--gold)] transition-colors">
            <RefreshCcw className="w-4 h-4" />
          </button>
        </div>
      </motion.div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <StatBadge icon={Layers} label="Zones Detected" value={filteredZones.length.toString()} color="#3b82f6" />
        <StatBadge icon={Target} label="Densest Zone" value={topZones[0] ? `${topZones[0].pair}` : '—'} sub={topZones[0] ? `Score ${topZones[0].score.toFixed(0)}` : ''} color="#D4AF37" glow />
        <StatBadge icon={Activity} label="Avg Density" value={filteredZones.length ? (filteredZones.reduce((s, z) => s + z.score, 0) / filteredZones.length).toFixed(0) : '0'} color="#22c55e" />
        <StatBadge icon={Zap} label="Buy/Sell Ratio" value={filteredZones.length ? (filteredZones.filter(z => z.type === 'buy').length / Math.max(1, filteredZones.filter(z => z.type === 'sell').length)).toFixed(2) : '—'} color="#f97316" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <motion.div className="lg:col-span-2" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
          <GlowCard className="p-4">
            <div className="flex items-center justify-between mb-3">
              <SectionHeader title="Liquidity Density Map" icon={Globe} badge={selectedSession.toUpperCase()} />
              <div className="flex items-center gap-2 flex-wrap">
                {PAIRS.map(p => (
                  <button key={p} onClick={() => togglePair(p)}
                    className={`px-2 py-0.5 rounded text-[9px] font-bold transition-all ${selectedPairs.has(p) ? 'bg-[rgba(212,175,55,0.2)] text-[var(--gold)] border border-[rgba(212,175,55,0.3)]' : 'text-[#444] hover:text-[#666]'}`}>
                    {p}
                  </button>
                ))}
              </div>
            </div>
            <div className="relative" style={{ height: `${Math.max(300, PAIRS.filter(p => selectedPairs.has(p)).length * 52 + 40)}px` }}>
              <canvas ref={canvasRef} onClick={handleCanvasClick} className="w-full h-full rounded-lg cursor-crosshair" style={{ background: '#050505' }} />
              {hoveredZone && (
                <div className="absolute pointer-events-none z-10 px-3 py-2 rounded-lg bg-black/90 border border-[rgba(212,175,55,0.3)] text-xs"
                  style={{ left: Math.min(tooltipPos.x + 10, 400), top: tooltipPos.y - 10 }}>
                  <p className="text-white font-bold">{hoveredZone.pair} @ {hoveredZone.price}</p>
                  <p className="text-[#888]">Density: <span style={{ color: scoreToColor(hoveredZone.score) }}>{hoveredZone.score.toFixed(0)}</span></p>
                  <p className="text-[#555]">{hoveredZone.type === 'buy' ? 'Buy-side' : 'Sell-side'} liquidity</p>
                </div>
              )}
              <div className="flex items-center gap-4 mt-2 text-[9px] text-[#555]">
                <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm" style={{ background: scoreToColor(90) }} /> High</span>
                <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm" style={{ background: scoreToColor(50) }} /> Medium</span>
                <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm" style={{ background: scoreToColor(15) }} /> Low</span>
              </div>
            </div>
          </GlowCard>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}>
          <GlowCard className="p-4 h-full">
            <SectionHeader title="Top Liquidity Zones" icon={Target} />
            <div className="flex flex-col gap-2">
              {topZones.map((z, i) => (
                <motion.div key={`${z.pair}-${z.price}-${i}`} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }}
                  className={`flex items-center gap-3 p-2 rounded-lg border transition-colors cursor-pointer hover:bg-white/5 ${hoveredZone?.price === z.price ? 'border-[var(--gold)] bg-[rgba(212,175,55,0.05)]' : 'border-transparent'}`}
                  onClick={() => setHoveredZone(z)}>
                  <span className="text-[10px] font-bold text-[#444] w-4">{i + 1}</span>
                  <div className="w-3 h-3 rounded-sm" style={{ background: scoreToColor(z.score) }} />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-white">{z.pair}</p>
                    <p className="text-[10px] text-[#555]">{z.price}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-bold" style={{ color: scoreToColor(z.score) }}>{z.score.toFixed(0)}</p>
                    <p className="text-[9px] text-[#444]">{z.type === 'buy' ? 'BUY' : 'SELL'}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          </GlowCard>
        </motion.div>
      </div>

      <motion.div className="mb-6" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
        <GlowCard className="p-4">
          <SectionHeader title="Session Comparison" icon={BarChart2} />
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sessionStats}>
                <XAxis dataKey="session" tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: '#222' }} />
                <YAxis tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: '#222' }} />
                <Tooltip contentStyle={{ background: '#111', border: '1px solid rgba(212,175,55,0.2)', borderRadius: 8, fontSize: 11 }} />
                <Bar dataKey="avgScore" name="Avg Density" radius={[4, 4, 0, 0]}>
                  {sessionStats.map((s, i) => (
                    <Cell key={i} fill={selectedSession === s.session ? '#D4AF37' : 'rgba(212,175,55,0.25)'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlowCard>
      </motion.div>
    </div>
  );
}
