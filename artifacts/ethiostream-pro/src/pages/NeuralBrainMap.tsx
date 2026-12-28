import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLocation } from 'wouter';
import {
  Brain, Activity, Zap, TrendingUp, Calendar, Target, Crosshair, Layers,
  Radio, Globe, BarChart2, Shield, Cpu, Eye, BookOpen, Award, Flame,
  ArrowRight, ChevronLeft, Search, Sparkles, Network, FileText,
  Timer, Heart, Map, Star, ChevronRight, RefreshCcw
} from 'lucide-react';
import { GlowCard, StatBadge, SectionHeader } from '../components/shared/GlowCard';
import { loadConfluenceContext, type ConfluenceContext } from '@/utils/confluenceContext';
import { analyzeMsnr, type MsnrAnalysis } from '@/utils/msnrEngine';

const ICON_MAP: Record<string, any> = {
  Brain, Activity, Zap, TrendingUp, Calendar, Target, Crosshair, Layers,
  Radio, Globe, BarChart2, Shield, Cpu, Eye, BookOpen, Award, Flame,
  Sparkles, Network, FileText, Timer, Heart, Map, Star, ArrowRight,
  ChevronLeft, ChevronRight, Search, RefreshCcw,
};

const GROUP_COLORS: Record<string, string> = {
  MAIN: '#D4AF37',
  TRADING: '#22c55e',
  'AI TOOLS': '#a855f7',
  STREAMING: '#f97316',
  'MARKET INTEL': '#06b6d4',
  COMMUNITY: '#ec4899',
  'HEDGE FUND': '#ef4444',
  FUNDED: '#f59e0b',
  MASTERY: '#14b8a6',
};

interface NodeData {
  id: string;
  label: string;
  icon: string;
  group: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  liveData: boolean;
  route: string;
}

interface EdgeData {
  source: string;
  target: string;
  label: string;
}

const INITIAL_NODES: NodeData[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'Activity', group: 'MAIN', x: 0, y: 0, vx: 0, vy: 0, liveData: true, route: '/' },
  { id: 'morning-briefing', label: 'Morning Briefing', icon: 'Radio', group: 'MAIN', x: 120, y: -40, vx: 0, vy: 0, liveData: true, route: '/morning-briefing' },
  { id: 'alchemist', label: 'Alchemist', icon: 'Sparkles', group: 'TRADING', x: -180, y: -160, vx: 0, vy: 0, liveData: true, route: '/alchemist' },
  { id: 'fundamental-analysis', label: 'Fundamentals', icon: 'BookOpen', group: 'TRADING', x: -280, y: -80, vx: 0, vy: 0, liveData: false, route: '/fundamental-analysis' },
  { id: 'backtest', label: 'Backtest', icon: 'Timer', group: 'TRADING', x: -200, y: 60, vx: 0, vy: 0, liveData: true, route: '/backtest' },
  { id: 'chart-tools', label: 'Chart Tools', icon: 'TrendingUp', group: 'TRADING', x: -100, y: 140, vx: 0, vy: 0, liveData: false, route: '/chart-tools' },
  { id: 'watchlist', label: 'Watchlist', icon: 'Eye', group: 'TRADING', x: 40, y: 160, vx: 0, vy: 0, liveData: true, route: '/watchlist' },
  { id: 'journal', label: 'Journal', icon: 'BookOpen', group: 'TRADING', x: -40, y: 80, vx: 0, vy: 0, liveData: true, route: '/journal' },
  { id: 'trade-statistics', label: 'Trade Stats', icon: 'BarChart2', group: 'TRADING', x: -160, y: -240, vx: 0, vy: 0, liveData: true, route: '/trade-statistics' },
  { id: 'trade-setup-scanner', label: 'Setup Scanner', icon: 'Crosshair', group: 'AI TOOLS', x: 200, y: -160, vx: 0, vy: 0, liveData: true, route: '/trade-setup-scanner' },
  { id: 'ghost-copilot', label: 'Ghost CoPilot', icon: 'Cpu', group: 'AI TOOLS', x: 300, y: -80, vx: 0, vy: 0, liveData: true, route: '/ghost-copilot' },
  { id: 'sniper-alerts', label: 'Sniper Alerts', icon: 'Target', group: 'AI TOOLS', x: 280, y: 40, vx: 0, vy: 0, liveData: false, route: '/sniper-alerts' },
  { id: 'session-oracle', label: 'Session Oracle', icon: 'Globe', group: 'AI TOOLS', x: 200, y: 120, vx: 0, vy: 0, liveData: true, route: '/session-oracle' },
  { id: 'seasonality', label: 'Seasonality', icon: 'Calendar', group: 'AI TOOLS', x: 320, y: 160, vx: 0, vy: 0, liveData: false, route: '/seasonality' },
  { id: 'streaming-cc', label: 'Streaming HQ', icon: 'Radio', group: 'STREAMING', x: -360, y: -200, vx: 0, vy: 0, liveData: false, route: '/streaming-command-center' },
  { id: 'streaming-studio', label: 'Stream Studio', icon: 'Flame', group: 'STREAMING', x: -380, y: -120, vx: 0, vy: 0, liveData: false, route: '/streaming-studio' },
  { id: 'teleprompter', label: 'Teleprompter', icon: 'Eye', group: 'STREAMING', x: -400, y: -40, vx: 0, vy: 0, liveData: false, route: '/teleprompter' },
  { id: 'currency-heatmap', label: 'Currency Heatmap', icon: 'Map', group: 'MARKET INTEL', x: 160, y: -260, vx: 0, vy: 0, liveData: true, route: '/currency-heatmap' },
  { id: 'economic-calendar', label: 'Econ Calendar', icon: 'Calendar', group: 'MARKET INTEL', x: 260, y: -260, vx: 0, vy: 0, liveData: true, route: '/economic-calendar' },
  { id: 'war-room', label: 'War Room', icon: 'Shield', group: 'COMMUNITY', x: 360, y: -180, vx: 0, vy: 0, liveData: false, route: '/war-room' },
  { id: 'telegram-bot', label: 'Telegram Cpu', icon: 'Cpu', group: 'COMMUNITY', x: 400, y: -100, vx: 0, vy: 0, liveData: false, route: '/telegram-bot' },
  { id: 'order-flow', label: 'Order Flow', icon: 'Layers', group: 'HEDGE FUND', x: -300, y: 180, vx: 0, vy: 0, liveData: true, route: '/order-flow' },
  { id: 'quant-lab', label: 'Quant Lab', icon: 'Cpu', group: 'HEDGE FUND', x: -180, y: 220, vx: 0, vy: 0, liveData: true, route: '/quant-lab' },
  { id: 'health-report', label: 'Health Report', icon: 'Heart', group: 'HEDGE FUND', x: -60, y: 260, vx: 0, vy: 0, liveData: true, route: '/health-report' },
  { id: 'divergence', label: 'Divergence Det.', icon: 'Zap', group: 'HEDGE FUND', x: 80, y: 240, vx: 0, vy: 0, liveData: false, route: '/divergence-detector' },
  { id: 'mtf-confluence', label: 'MTF Confluence', icon: 'Layers', group: 'HEDGE FUND', x: 200, y: 220, vx: 0, vy: 0, liveData: true, route: '/mtf-confluence' },
  { id: 'liquidity-map', label: 'Liquidity Map', icon: 'Map', group: 'HEDGE FUND', x: 340, y: 260, vx: 0, vy: 0, liveData: true, route: '/liquidity-map' },
  { id: 'kill-zone', label: 'Kill Zone Sniper', icon: 'Crosshair', group: 'HEDGE FUND', x: -340, y: 260, vx: 0, vy: 0, liveData: true, route: '/kill-zone-sniper' },
  { id: 'trade-planner', label: 'Trade Planner', icon: 'Target', group: 'HEDGE FUND', x: 120, y: -320, vx: 0, vy: 0, liveData: false, route: '/trade-planner' },
  { id: 'alert-cc', label: 'Alert Command', icon: 'Zap', group: 'HEDGE FUND', x: 420, y: 40, vx: 0, vy: 0, liveData: false, route: '/alert-command-center' },
  { id: 'backtest-replay', label: 'Backtest Replay', icon: 'RefreshCcw', group: 'HEDGE FUND', x: -400, y: 100, vx: 0, vy: 0, liveData: false, route: '/backtest-replay' },
  { id: 'performance', label: 'Performance', icon: 'TrendingUp', group: 'HEDGE FUND', x: 60, y: 320, vx: 0, vy: 0, liveData: true, route: '/performance-analytics' },
  { id: 'funded', label: 'Funded Account', icon: 'Award', group: 'FUNDED', x: -260, y: 320, vx: 0, vy: 0, liveData: true, route: '/funded-account' },
  { id: 'discipline', label: 'Discipline', icon: 'Shield', group: 'MASTERY', x: 180, y: 320, vx: 0, vy: 0, liveData: false, route: '/discipline-tracker' },
  { id: 'market-mechanics', label: 'Market Mech.', icon: 'Cpu', group: 'MASTERY', x: 300, y: 340, vx: 0, vy: 0, liveData: false, route: '/market-mechanics' },
  { id: 'api-connections', label: 'API Connections', icon: 'Zap', group: 'MAIN', x: 260, y: 60, vx: 0, vy: 0, liveData: true, route: '/api-connections' },
  { id: 'neural-brain', label: 'Neural Brain', icon: 'Brain', group: 'AI TOOLS', x: 0, y: -320, vx: 0, vy: 0, liveData: true, route: '/neural-brain-map' },
];

const EDGES: EdgeData[] = [
  { source: 'journal', target: 'backtest', label: 'Trade history feeds metrics' },
  { source: 'journal', target: 'performance', label: 'P&L data flows to analytics' },
  { source: 'journal', target: 'discipline', label: 'Trade records build discipline' },
  { source: 'economic-calendar', target: 'morning-briefing', label: 'Events feed briefing' },
  { source: 'kill-zone', target: 'sniper-alerts', label: 'Session times trigger alerts' },
  { source: 'order-flow', target: 'quant-lab', label: 'COT data feeds quant models' },
  { source: 'watchlist', target: 'trade-setup-scanner', label: 'Watched pairs scanned' },
  { source: 'backtest', target: 'funded', label: 'Metrics feed funded tracker' },
  { source: 'ghost-copilot', target: 'alchemist', label: 'AI analysis enriches signals' },
  { source: 'divergence', target: 'trade-setup-scanner', label: 'Divergence signals scanned' },
  { source: 'mtf-confluence', target: 'journal', label: 'Confluence data logged' },
  { source: 'liquidity-map', target: 'kill-zone', label: 'Liquidity levels feed zones' },
  { source: 'session-oracle', target: 'kill-zone', label: 'Session predictions trigger zones' },
  { source: 'seasonality', target: 'trade-planner', label: 'Seasonal patterns inform plans' },
  { source: 'currency-heatmap', target: 'watchlist', label: 'Currency strength updates pairs' },
  { source: 'performance', target: 'health-report', label: 'Health metrics derived' },
  { source: 'sniper-alerts', target: 'alert-cc', label: 'Sniper alerts routed' },
  { source: 'streaming-cc', target: 'streaming-studio', label: 'Stream data syncs' },
  { source: 'telegram-bot', target: 'alert-cc', label: 'Cpu alerts forwarded' },
  { source: 'trade-planner', target: 'journal', label: 'Plans become trade records' },
  { source: 'chart-tools', target: 'backtest', label: 'Chart data feeds backtest' },
  { source: 'market-mechanics', target: 'fundamental-analysis', label: 'Mechanics insights enrich analysis' },
  { source: 'discipline', target: 'health-report', label: 'Discipline score feeds health' },
  { source: 'quant-lab', target: 'order-flow', label: 'Quant signals overlay order flow' },
  { source: 'backtest-replay', target: 'backtest', label: 'Replay data feeds backtest' },
  { source: 'morning-briefing', target: 'war-room', label: 'Briefing data shared' },
  { source: 'dashboard', target: 'morning-briefing', label: 'Dashboard triggers briefing' },
  { source: 'dashboard', target: 'watchlist', label: 'Dashboard loads watchlist' },
  { source: 'alchemist', target: 'trade-setup-scanner', label: 'Alchemist generates setups' },
  { source: 'currency-heatmap', target: 'alchemist', label: 'Strength confluence feeds Alchemist' },
  { source: 'fundamental-analysis', target: 'alchemist', label: 'Macro scores confluence analysis' },
  { source: 'economic-calendar', target: 'alchemist', label: 'Surprise engine feeds chat context' },
  { source: 'api-connections', target: 'journal', label: 'Exness sync feeds journal' },
  { source: 'api-connections', target: 'backtest', label: 'Broker trades merge into backtester' },
  { source: 'neural-brain', target: 'dashboard', label: 'Live intel summarised' },
];

const AI_SUGGESTIONS: Array<{ icon: string; text: string; priority: string }> = [];

export default function NeuralBrainMap() {
  const [, navigate] = useLocation();
  const svgRef = useRef<SVGSVGElement>(null);
  const animFrameRef = useRef<number>(0);
  const particleRef = useRef<number>(0);
  const [nodes, setNodes] = useState<NodeData[]>(INITIAL_NODES);
  const [zoom, setZoom] = useState(0.7);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [draggingNode, setDraggingNode] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });
  const [particles, setParticles] = useState<{ edgeIdx: number; t: number; forward: boolean }[]>([]);
  const [brainStatus, setBrainStatus] = useState('Learning');
  const [syncTime, setSyncTime] = useState(Date.now());
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [svgSize, setSvgSize] = useState({ w: 800, h: 600 });
  const [confluenceCtx, setConfluenceCtx] = useState<ConfluenceContext | null>(null);
  const [goldMsnr, setGoldMsnr] = useState<MsnrAnalysis | null>(null);
  const [journalStats, setJournalStats] = useState<any>(null);
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  useEffect(() => {
    loadConfluenceContext().then(setConfluenceCtx).catch(() => {});
    analyzeMsnr('XAUUSD', 'H4').then(setGoldMsnr).catch(() => {});
    fetch('/api/journal/stats').then(r => r.ok ? r.json() : null).then(setJournalStats).catch(() => {});
  }, []);
  const liveSuggestions = useMemo(() => {
    const out: Array<{ icon: string; text: string; priority: string }> = [];
    if (confluenceCtx) {
      const sorted = [...confluenceCtx.currencies].sort((a, b) => b.score - a.score);
      out.push({ icon: 'TrendingUp', priority: 'high', text: `Strongest ${sorted[0].code} (${sorted[0].score >= 0 ? '+' : ''}${sorted[0].score}) vs weakest ${sorted[sorted.length - 1].code} (${sorted[sorted.length - 1].score}) — heatmap differential is the day's cleanest fundamental trend.` });
      const next = confluenceCtx.upcomingHigh[0];
      if (next) out.push({ icon: 'Calendar', priority: next.hoursAway <= 6 ? 'high' : 'medium', text: `Next HIGH risk: ${next.country} ${next.title} in ~${next.hoursAway}h — Morning Briefing + Econ Calendar nodes are armed.` });
      const gold = confluenceCtx.pairBias('XAUUSD');
      out.push({ icon: 'Brain', priority: 'medium', text: `Gold fundamental ${gold.bias} (${gold.score}). ${gold.detail}` });
    }
    if (goldMsnr) out.push({ icon: 'Target', priority: goldMsnr.pattern !== 'NONE' ? 'high' : 'medium', text: `Gold MSNR H4: ${goldMsnr.storyline}` });
    if (journalStats?.totalTrades > 0) out.push({ icon: 'Award', priority: 'low', text: `Journal: ${journalStats.totalTrades} trades, ${Math.round(journalStats.winRate ?? 0)}% win rate, ${journalStats.netPips >= 0 ? '+' : ''}${Number(journalStats.netPips ?? 0).toFixed(1)} net pips — Performance + Health Report nodes updated.` });
    return out.length ? out : AI_SUGGESTIONS;
  }, [confluenceCtx, goldMsnr, journalStats]);

  const nodeMap = useMemo(() => {
    const m: Record<string, NodeData> = {};
    nodes.forEach((n) => { m[n.id] = n; });
    return m;
  }, [nodes]);

  const connectedEdges = useMemo(() => {
    if (!selectedNode && !hoveredNode) return [];
    const active = selectedNode || hoveredNode;
    return EDGES.map((e, i) => ({ ...e, idx: i })).filter((e) => e.source === active || e.target === active);
  }, [selectedNode, hoveredNode]);

  const connectedNodeIds = useMemo(() => {
    const ids = new Set<string>();
    const active = selectedNode || hoveredNode;
    if (active) ids.add(active);
    connectedEdges.forEach((e) => { ids.add(e.source); ids.add(e.target); });
    return ids;
  }, [connectedEdges, selectedNode, hoveredNode]);

  const liveNodes = useMemo(() => nodes.filter((n) => n.liveData).length, [nodes]);

  const filteredNodes = useMemo(() => {
    if (!searchQuery) return nodes;
    const q = searchQuery.toLowerCase();
    return nodes.map((n) => ({
      ...n,
      _match: n.label.toLowerCase().includes(q) || n.group.toLowerCase().includes(q) || n.id.includes(q),
    }));
  }, [nodes, searchQuery]);

  useEffect(() => {
    const interval = setInterval(() => setSyncTime(Date.now()), 3000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      setSvgSize({ w: width, h: height });
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const runForceSimulation = useCallback(() => {
    const simNodes = [...INITIAL_NODES];
    const centerX = 0;
    const centerY = 0;
    let iteration = 0;
    const maxIterations = 200;

    const simulate = () => {
      const alpha = Math.max(0.01, 1 - iteration / maxIterations);

      for (let i = 0; i < simNodes.length; i++) {
        for (let j = i + 1; j < simNodes.length; j++) {
          const dx = simNodes[j].x - simNodes[i].x;
          const dy = simNodes[j].y - simNodes[i].y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const force = (8000 * alpha) / (dist * dist);
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          simNodes[i].vx -= fx;
          simNodes[i].vy -= fy;
          simNodes[j].vx += fx;
          simNodes[j].vy += fy;
        }
      }

      EDGES.forEach((edge) => {
        const src = simNodes.find((n) => n.id === edge.source);
        const tgt = simNodes.find((n) => n.id === edge.target);
        if (!src || !tgt) return;
        const dx = tgt.x - src.x;
        const dy = tgt.y - src.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const force = (dist - 120) * 0.005 * alpha;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        src.vx += fx;
        src.vy += fy;
        tgt.vx -= fx;
        tgt.vy -= fy;
      });

      simNodes.forEach((n) => {
        const dx = centerX - n.x;
        const dy = centerY - n.y;
        n.vx += dx * 0.0003 * alpha;
        n.vy += dy * 0.0003 * alpha;
        n.vx *= 0.85;
        n.vy *= 0.85;
        n.x += n.vx;
        n.y += n.vy;
      });

      iteration++;
      setNodes(simNodes.map((n) => ({ ...n })));

      if (iteration < maxIterations) {
        animFrameRef.current = requestAnimationFrame(simulate);
      }
    };

    animFrameRef.current = requestAnimationFrame(simulate);
    return () => cancelAnimationFrame(animFrameRef.current);
  }, []);

  useEffect(() => {
    const cleanup = runForceSimulation();
    return cleanup;
  }, [runForceSimulation]);

  useEffect(() => {
    if (!selectedNode) {
      setParticles([]);
      cancelAnimationFrame(particleRef.current);
      return;
    }
    const activeEdges = EDGES.map((e, i) => ({ ...e, idx: i })).filter((e) => e.source === selectedNode || e.target === selectedNode);
    let ps: { edgeIdx: number; t: number; forward: boolean }[] = [];
    activeEdges.forEach((e) => {
      for (let i = 0; i < 3; i++) {
        ps.push({ edgeIdx: e.idx, t: i * 0.33, forward: e.source === selectedNode });
      }
    });

    const animate = () => {
      ps = ps.map((p) => ({
        ...p,
        t: p.t + (p.forward ? 0.008 : -0.008),
      }));
      ps = ps.map((p) => ({
        ...p,
        t: p.t > 1 ? p.t - 1 : p.t < 0 ? p.t + 1 : p.t,
      }));
      setParticles([...ps]);
      particleRef.current = requestAnimationFrame(animate);
    };
    particleRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(particleRef.current);
  }, [selectedNode]);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    setZoom((prev) => Math.max(0.2, Math.min(3, prev - e.deltaY * 0.001)));
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if ((e.target as Element).closest('.node-group')) return;
    setIsPanning(true);
    setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  }, [pan]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (isPanning) {
      setPan({ x: e.clientX - panStart.x, y: e.clientY - panStart.y });
    }
    if (draggingNode && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      const svgX = (e.clientX - rect.left - rect.width / 2 - pan.x) / zoom;
      const svgY = (e.clientY - rect.top - rect.height / 2 - pan.y) / zoom;
      setNodes((prev) => prev.map((n) => n.id === draggingNode ? { ...n, x: svgX, y: svgY, vx: 0, vy: 0 } : n));
    }
  }, [isPanning, panStart, draggingNode, pan, zoom]);

  const handleMouseUp = useCallback(() => {
    setIsPanning(false);
    setDraggingNode(null);
  }, []);

  const handleNodeClick = useCallback((node: NodeData) => {
    setSelectedNode((prev) => prev === node.id ? null : node.id);
  }, []);

  const handleNodeDoubleClick = useCallback((node: NodeData) => {
    navigate(node.route);
  }, [navigate]);

  const handleNodeHover = useCallback((node: NodeData, e: React.MouseEvent) => {
    setHoveredNode(node.id);
    const rect = svgRef.current?.getBoundingClientRect();
    if (rect) {
      setTooltipPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }
  }, []);

  const getEdgePath = useCallback((edge: EdgeData) => {
    const src = nodeMap[edge.source];
    const tgt = nodeMap[edge.target];
    if (!src || !tgt) return '';
    const dx = tgt.x - src.x;
    const dy = tgt.y - src.y;
    const dist = Math.sqrt(dx * dx + dy * dy) || 1;
    const mx = (src.x + tgt.x) / 2;
    const my = (src.y + tgt.y) / 2;
    const offset = Math.min(dist * 0.15, 30);
    const cx = mx + (-dy / dist) * offset;
    const cy = my + (dx / dist) * offset;
    return `M ${src.x} ${src.y} Q ${cx} ${cy} ${tgt.x} ${tgt.y}`;
  }, [nodeMap]);

  const getQuadraticPoint = useCallback((x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, t: number) => {
    const mt = 1 - t;
    return {
      x: mt * mt * x0 + 2 * mt * t * cx + t * t * x1,
      y: mt * mt * y0 + 2 * mt * t * cy + t * t * y1,
    };
  }, []);

  const formatSyncTime = (ts: number) => {
    const diff = Math.floor((Date.now() - ts) / 1000);
    return diff < 5 ? 'Just now' : `${diff}s ago`;
  };

  const activeOrHovered = selectedNode || hoveredNode;

  return (
    <div className="h-full flex flex-col bg-[#0a0a0a] overflow-hidden">
      {/* Brain Activity Monitor Header */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-[rgba(212,175,55,0.12)] bg-black/40 shrink-0 z-10">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Brain className="w-5 h-5 text-[var(--gold)]" />
            <span className="text-white font-bold text-sm tracking-wide">NEURAL BRAIN MAP</span>
          </div>
          <div className="h-4 w-px bg-[rgba(212,175,55,0.2)]" />
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
            <span className="text-[#888] text-xs">{EDGES.length} connections</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-green-400" />
            <span className="text-[#888] text-xs">{liveNodes} live</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <Activity className="w-3 h-3 text-purple-400 animate-pulse" />
            <span className="text-purple-400 text-xs font-bold uppercase tracking-wider">{confluenceCtx ? `Confluence live · ${confluenceCtx.currencies.length} currencies` : 'Loading confluence…'}</span>
          </div>
          <div className="h-4 w-px bg-[rgba(212,175,55,0.2)]" />
          <span className="text-[#555] text-xs">Sync: {formatSyncTime(syncTime)}</span>
          <button
            onClick={() => setShowSuggestions((p) => !p)}
            className="px-2.5 py-1 rounded-lg bg-[rgba(212,175,55,0.1)] border border-[rgba(212,175,55,0.25)] text-[var(--gold)] text-xs font-bold hover:bg-[rgba(212,175,55,0.2)] transition-colors"
          >
            AI Insights
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="px-4 py-2 border-b border-[rgba(212,175,55,0.08)] bg-black/20 shrink-0 z-10">
        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#555]" />
          <input
            type="text"
            placeholder="Search nodes... (e.g. Journal, AI Tools, Order Flow)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-black/60 border border-[rgba(212,175,55,0.12)] text-white text-xs placeholder-[#555] focus:outline-none focus:border-[rgba(212,175,55,0.3)] transition-colors"
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-[#555] hover:text-white text-xs">
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Live intel strip + group filter */}
      <div className="px-4 py-2 border-b border-[rgba(212,175,55,0.08)] bg-black/30 shrink-0 z-10 flex flex-wrap items-center gap-1.5">
        {['ALL', ...Object.keys(GROUP_COLORS)].map(g => (
          <button key={g} onClick={() => { setGroupFilter(g); setSearchQuery(g === 'ALL' ? '' : g); }}
            className={`px-2 py-1 rounded-full text-[9px] font-black border transition-colors ${groupFilter === g ? 'bg-[rgba(212,175,55,0.2)] text-[var(--gold)] border-[rgba(212,175,55,0.5)]' : 'text-gray-500 border-white/10 hover:text-white'}`}>
            {g}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-[rgba(212,175,55,0.2)]" />
        {(confluenceCtx?.currencies ?? []).map(c => (
          <span key={c.code} className={`px-1.5 py-0.5 rounded text-[9px] font-black ${c.score >= 15 ? 'text-emerald-300 bg-emerald-500/10' : c.score <= -15 ? 'text-red-300 bg-red-500/10' : 'text-yellow-300 bg-yellow-500/10'}`}>
            {c.code} {c.score >= 0 ? '+' : ''}{c.score}
          </span>
        ))}
        {goldMsnr && <span className="px-1.5 py-0.5 rounded text-[9px] font-black text-white bg-white/10">🇲🇾 Gold {goldMsnr.trend} · {goldMsnr.pattern}</span>}
        {confluenceCtx?.upcomingHigh[0] && <span className="px-1.5 py-0.5 rounded text-[9px] font-bold text-red-300 bg-red-500/10">⚠ {confluenceCtx.upcomingHigh[0].country} {confluenceCtx.upcomingHigh[0].title} ~{confluenceCtx.upcomingHigh[0].hoursAway}h</span>}
      </div>

      {/* Main Content */}
      <div className="flex-1 flex relative overflow-hidden">
        {/* SVG Graph Area */}
        <div className="flex-1 relative" style={{ cursor: isPanning ? 'grabbing' : draggingNode ? 'move' : 'grab' }}>
          <svg
            ref={svgRef}
            className="w-full h-full"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onWheel={handleWheel}
            style={{ background: 'radial-gradient(ellipse at center, #0f0f0f 0%, #0a0a0a 70%)' }}
          >
            <defs>
              <filter id="glow-gold" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="4" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
              <filter id="glow-strong" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="8" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
              <filter id="glow-particle" x="-100%" y="-100%" width="300%" height="300%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
              <radialGradient id="bg-vignette" cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#111" stopOpacity="0.3" />
                <stop offset="100%" stopColor="#0a0a0a" stopOpacity="0" />
              </radialGradient>
              {Object.entries(GROUP_COLORS).map(([group, color]) => (
                <radialGradient key={group} id={`node-grad-${group}`}>
                  <stop offset="0%" stopColor={color} stopOpacity="0.3" />
                  <stop offset="100%" stopColor={color} stopOpacity="0" />
                </radialGradient>
              ))}
            </defs>

            <g transform={`translate(${svgSize.w / 2}, ${svgSize.h / 2})`}>
              <g transform={`translate(${pan.x}, ${pan.y})`}>
                <g transform={`scale(${zoom})`}>
                  <g>
                    {/* Center the graph in viewport */}
                    <rect x="-2000" y="-2000" width="4000" height="4000" fill="url(#bg-vignette)" />

                    {/* Grid dots */}
                    {Array.from({ length: 21 }).map((_, i) =>
                      Array.from({ length: 21 }).map((_, j) => (
                        <circle
                          key={`grid-${i}-${j}`}
                          cx={-500 + i * 50}
                          cy={-500 + j * 50}
                          r="0.5"
                          fill="#222"
                        />
                      ))
                    )}

                    {/* EDGES */}
                    {EDGES.map((edge, idx) => {
                      const path = getEdgePath(edge);
                      const isActive = connectedEdges.some((ce) => ce.idx === idx);
                      const isDimmed = activeOrHovered && !isActive;
                      return (
                        <g key={`edge-${idx}`}>
                          <path
                            d={path}
                            fill="none"
                            stroke={isDimmed ? '#1a1a1a' : isActive ? GROUP_COLORS[nodeMap[edge.source]?.group || 'MAIN'] : '#252525'}
                            strokeWidth={isActive ? 2 : 1}
                            strokeDasharray={isActive ? 'none' : '4 4'}
                            opacity={isDimmed ? 0.2 : isActive ? 0.9 : 0.4}
                            style={{ transition: 'all 0.3s ease' }}
                          />
                          {isActive && (
                            <path
                              d={path}
                              fill="none"
                              stroke={GROUP_COLORS[nodeMap[edge.source]?.group || 'MAIN']}
                              strokeWidth={4}
                              opacity={0.15}
                              filter="url(#glow-strong)"
                            />
                          )}
                          {/* Edge label on active edges */}
                          {isActive && (() => {
                            const src = nodeMap[edge.source];
                            const tgt = nodeMap[edge.target];
                            if (!src || !tgt) return null;
                            const mx = (src.x + tgt.x) / 2;
                            const my = (src.y + tgt.y) / 2;
                            const dx = tgt.x - src.x;
                            const dy = tgt.y - src.y;
                            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
                            const offset = Math.min(dist * 0.15, 30);
                            const cx = mx + (-dy / dist) * offset;
                            const cy = my + (dx / dist) * offset;
                            return (
                              <g>
                                <rect
                                  x={cx - 80}
                                  y={cy - 8}
                                  width="160"
                                  height="16"
                                  rx="4"
                                  fill="rgba(0,0,0,0.85)"
                                  stroke={GROUP_COLORS[nodeMap[edge.source]?.group || 'MAIN']}
                                  strokeWidth="0.5"
                                  opacity="0.9"
                                />
                                <text
                                  x={cx}
                                  y={cy + 1}
                                  textAnchor="middle"
                                  fill="#999"
                                  fontSize="7"
                                  fontFamily="monospace"
                                >
                                  {edge.label}
                                </text>
                              </g>
                            );
                          })()}
                        </g>
                      );
                    })}

                    {/* PARTICLES */}
                    {particles.map((p, i) => {
                      const edge = EDGES[p.edgeIdx];
                      const src = nodeMap[edge.source];
                      const tgt = nodeMap[edge.target];
                      if (!src || !tgt) return null;
                      const dx = tgt.x - src.x;
                      const dy = tgt.y - src.y;
                      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
                      const mx = (src.x + tgt.x) / 2;
                      const my = (src.y + tgt.y) / 2;
                      const offset = Math.min(dist * 0.15, 30);
                      const cx = mx + (-dy / dist) * offset;
                      const cy = my + (dx / dist) * offset;
                      const pt = getQuadraticPoint(src.x, src.y, cx, cy, tgt.x, tgt.y, p.t);
                      const color = GROUP_COLORS[nodeMap[edge.source]?.group || 'MAIN'];
                      return (
                        <circle
                          key={`particle-${i}`}
                          cx={pt.x}
                          cy={pt.y}
                          r="3"
                          fill={color}
                          opacity="0.9"
                          filter="url(#glow-particle)"
                        />
                      );
                    })}

                    {/* NODES */}
                    {filteredNodes.map((node) => {
                      const color = GROUP_COLORS[node.group] || '#D4AF37';
                      const isConnected = connectedNodeIds.has(node.id);
                      const isHovered = hoveredNode === node.id;
                      const isSelected = selectedNode === node.id;
                      const isDimmed = activeOrHovered && !isConnected;
                      const isMatch = searchQuery && (node as any)._match;
                      const isSearchDim = searchQuery && !(node as any)._match;
                      const IconComp = ICON_MAP[node.icon];
                      const nodeW = 110;
                      const nodeH = 36;

                      return (
                        <g
                          key={node.id}
                          className="node-group"
                          transform={`translate(${node.x - nodeW / 2}, ${node.y - nodeH / 2})`}
                          style={{ cursor: 'pointer' }}
                          onClick={() => handleNodeClick(node)}
                          onDoubleClick={() => handleNodeDoubleClick(node)}
                          onMouseDown={(e) => {
                            if (e.button === 0) {
                              setDraggingNode(node.id);
                              e.stopPropagation();
                            }
                          }}
                          onMouseEnter={(e) => handleNodeHover(node, e)}
                          onMouseLeave={() => setHoveredNode(null)}
                          opacity={isSearchDim ? 0.15 : isDimmed ? 0.2 : 1}
                        >
                          {/* Glow background for active nodes */}
                          {(isSelected || isHovered) && (
                            <rect
                              x="-4"
                              y="-4"
                              width={nodeW + 8}
                              height={nodeH + 8}
                              rx="14"
                              fill={color}
                              opacity="0.12"
                              filter="url(#glow-strong)"
                            />
                          )}
                          {/* Live data pulse */}
                          {node.liveData && (
                            <rect
                              x="-2"
                              y="-2"
                              width={nodeW + 4}
                              height={nodeH + 4}
                              rx="12"
                              fill="none"
                              stroke={color}
                              strokeWidth="1"
                              opacity="0.3">
                              <animate attributeName="opacity" values="0.3;0.05;0.3" dur="3s" repeatCount="indefinite" />
                              <animate attributeName="strokeWidth" values="1;3;1" dur="3s" repeatCount="indefinite" />
                            </rect>
                          )}
                          {/* Node body */}
                          <rect
                            x="0"
                            y="0"
                            width={nodeW}
                            height={nodeH}
                            rx="10"
                            fill={isSelected ? `${color}15` : isHovered ? '#1a1a1a' : '#111'}
                            stroke={isSelected ? color : isHovered ? `${color}80` : isMatch ? color : `${color}30`}
                            strokeWidth={isSelected || isMatch ? 1.5 : 0.5}
                            style={{ transition: 'all 0.2s ease' }}
                          />
                          {/* Left color bar */}
                          <rect
                            x="0"
                            y="0"
                            width="3"
                            height={nodeH}
                            rx="1.5"
                            fill={color}
                            opacity={isSelected || isHovered ? 1 : 0.6}
                          />
                          {/* Icon placeholder */}
                          <circle
                            cx="16"
                            cy={nodeH / 2}
                            r="6"
                            fill={`${color}20`}
                          />
                          <text
                            x="16"
                            y={nodeH / 2 + 1}
                            textAnchor="middle"
                            dominantBaseline="middle"
                            fill={color}
                            fontSize="7"
                          >
                            {IconComp ? String.fromCharCode(0x25CF) : '●'}
                          </text>
                          {/* Label */}
                          <text
                            x="28"
                            y={nodeH / 2 + 1}
                            dominantBaseline="middle"
                            fill={isSelected || isHovered ? '#fff' : '#ccc'}
                            fontSize="9"
                            fontWeight="bold"
                            style={{ transition: 'fill 0.2s ease' }}
                          >
                            {node.label.length > 14 ? node.label.slice(0, 13) + '…' : node.label}
                          </text>
                          {/* Live dot */}
                          {node.liveData && (
                            <circle
                              cx={nodeW - 10}
                              cy="8"
                              r="2.5"
                              fill="#22c55e"
                            >
                              <animate attributeName="opacity" values="1;0.4;1" dur="2s" repeatCount="indefinite" />
                            </circle>
                          )}
                          {/* Search match highlight */}
                          {isMatch && (
                            <rect
                              x="0"
                              y="0"
                              width={nodeW}
                              height={nodeH}
                              rx="10"
                              fill="none"
                              stroke={color}
                              strokeWidth="2"
                              opacity="0.8">
                              <animate attributeName="opacity" values="0.8;0.3;0.8" dur="1s" repeatCount="indefinite" />
                            </rect>
                          )}
                        </g>
                      );
                    })}
                  </g>
                </g>
              </g>
            </g>
          </svg>

          {/* Tooltip */}
          <AnimatePresence>
            {hoveredNode && nodeMap[hoveredNode] && !selectedNode && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.95 }}
                transition={{ duration: 0.15 }}
                className="absolute pointer-events-none z-50"
                style={{ left: tooltipPos.x + 16, top: tooltipPos.y - 10 }}
              >
                <div className="rounded-lg border bg-black/90 backdrop-blur-sm px-3 py-2 border-[rgba(212,175,55,0.25)] shadow-xl max-w-[220px]">
                  <div className="flex items-center gap-2 mb-1">
                    <div className="w-2 h-2 rounded-full" style={{ background: GROUP_COLORS[nodeMap[hoveredNode].group] }} />
                    <span className="text-white text-xs font-bold">{nodeMap[hoveredNode].label}</span>
                    <span className="text-[#555] text-[9px] ml-auto">{nodeMap[hoveredNode].group}</span>
                  </div>
                  <div className="text-[#777] text-[10px] mb-1.5">
                    {connectedEdges.length} connection{connectedEdges.length !== 1 ? 's' : ''}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[#555] text-[9px]">Double-click to navigate</span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Zoom controls */}
          <div className="absolute bottom-4 left-4 flex items-center gap-2 z-20">
            <button
              onClick={() => setZoom((z) => Math.min(3, z + 0.15))}
              className="w-8 h-8 rounded-lg bg-black/60 border border-[rgba(212,175,55,0.15)] text-[#888] flex items-center justify-center hover:text-white hover:border-[rgba(212,175,55,0.3)] transition-colors text-sm font-bold"
            >
              +
            </button>
            <div className="px-2 py-1 rounded-lg bg-black/60 border border-[rgba(212,175,55,0.1)] text-[#555] text-[10px] font-mono min-w-[50px] text-center">
              {(zoom * 100).toFixed(0)}%
            </div>
            <button
              onClick={() => setZoom((z) => Math.max(0.2, z - 0.15))}
              className="w-8 h-8 rounded-lg bg-black/60 border border-[rgba(212,175,55,0.15)] text-[#888] flex items-center justify-center hover:text-white hover:border-[rgba(212,175,55,0.3)] transition-colors text-sm font-bold"
            >
              −
            </button>
            <button
              onClick={() => { setZoom(0.7); setPan({ x: 0, y: 0 }); }}
              className="ml-1 px-2.5 py-1.5 rounded-lg bg-black/60 border border-[rgba(212,175,55,0.15)] text-[#888] flex items-center justify-center hover:text-white hover:border-[rgba(212,175,55,0.3)] transition-colors text-[10px]"
            >
              Reset
            </button>
          </div>

          {/* Legend */}
          <div className="absolute bottom-4 right-4 z-20">
            <div className="rounded-lg border border-[rgba(212,175,55,0.1)] bg-black/70 backdrop-blur-sm p-3">
              <p className="text-[#555] text-[9px] font-bold uppercase tracking-widest mb-2">Groups</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                {Object.entries(GROUP_COLORS).map(([group, color]) => (
                  <div key={group} className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-sm" style={{ background: color }} />
                    <span className="text-[#777] text-[9px]">{group}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* AI Suggestion Panel */}
        <AnimatePresence>
          {showSuggestions && (
            <motion.div
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 320, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.3, ease: 'easeInOut' }}
              className="shrink-0 border-l border-[rgba(212,175,55,0.12)] bg-black/40 overflow-hidden"
            >
              <div className="w-[320px] h-full flex flex-col p-4 overflow-y-auto">
                <SectionHeader title="AI Neural Insights" badge="Live" icon={Brain} />

                <div className="space-y-3 mt-2">
                  {liveSuggestions.map((sug, i) => {
                    const SugIcon = ICON_MAP[sug.icon] || Sparkles;
                    const priorityColor = sug.priority === 'high' ? '#ef4444' : sug.priority === 'medium' ? '#f59e0b' : '#22c55e';
                    return (
                      <motion.div
                        key={i}
                        initial={{ opacity: 0, x: 20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.1 }}
                        className="rounded-lg border border-[rgba(212,175,55,0.1)] bg-black/40 p-3 hover:border-[rgba(212,175,55,0.25)] transition-colors cursor-pointer group"
                      >
                        <div className="flex items-start gap-2.5">
                          <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5" style={{ background: `${priorityColor}15` }}>
                            <SugIcon className="w-3.5 h-3.5" style={{ color: priorityColor }} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-[9px] font-bold uppercase tracking-widest" style={{ color: priorityColor }}>
                                {sug.priority}
                              </span>
                              <ChevronRight className="w-3 h-3 text-[#444] group-hover:text-[var(--gold)] transition-colors" />
                            </div>
                            <p className="text-[#999] text-[11px] leading-relaxed">{sug.text}</p>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>

                {/* Cross-Page Data Flow Summary */}
                <div className="mt-6">
                  <SectionHeader title="Data Flow Summary" icon={Network} />
                  <div className="space-y-2 mt-2">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[#666]">Active data streams</span>
                      <span className="text-[var(--gold)] font-bold">{liveNodes} / {nodes.length}</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[#1a1a1a] overflow-hidden">
                      <motion.div
                        className="h-full rounded-full"
                        style={{ background: 'linear-gradient(90deg, #D4AF37, #22c55e)' }}
                        initial={{ width: 0 }}
                        animate={{ width: `${(liveNodes / nodes.length) * 100}%` }}
                        transition={{ duration: 1, ease: 'easeOut' }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] mt-2">
                      <span className="text-[#666]">Connection density</span>
                      <span className="text-[var(--gold)] font-bold">{EDGES.length}</span>
                    </div>
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[#666]">Neural pathways</span>
                      <span className="text-[var(--gold)] font-bold">{EDGES.length * 2}</span>
                    </div>
                  </div>
                </div>

                {/* Selected Node Detail */}
                <AnimatePresence>
                  {selectedNode && nodeMap[selectedNode] && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="mt-6 overflow-hidden"
                    >
                      <SectionHeader title="Selected Node" icon={Crosshair} />
                      <div className="rounded-lg border border-[rgba(212,175,55,0.2)] bg-black/50 p-3 mt-2">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="w-3 h-3 rounded-full" style={{ background: GROUP_COLORS[nodeMap[selectedNode].group] }} />\n                          <span className="text-white text-xs font-bold">{nodeMap[selectedNode].label}</span>
                        </div>
                        <div className="text-[#777] text-[10px] space-y-1">
                          <div className="flex justify-between">
                            <span>Group</span>
                            <span className="text-[#999]">{nodeMap[selectedNode].group}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Connections</span>
                            <span className="text-[#999]">{connectedEdges.length}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Live Data</span>
                            <span className={nodeMap[selectedNode].liveData ? 'text-green-400' : 'text-[#555]'}>
                              {nodeMap[selectedNode].liveData ? '● Active' : '○ Inactive'}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span>Route</span>
                            <span className="text-[var(--gold)] font-mono text-[9px]">{nodeMap[selectedNode].route}</span>
                          </div>
                        </div>
                        <button
                          onClick={() => navigate(nodeMap[selectedNode].route)}
                          className="w-full mt-3 py-1.5 rounded-lg bg-[rgba(212,175,55,0.1)] border border-[rgba(212,175,55,0.25)] text-[var(--gold)] text-[10px] font-bold hover:bg-[rgba(212,175,55,0.2)] transition-colors flex items-center justify-center gap-1.5"
                        >
                          Navigate <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Instructions */}
                <div className="mt-auto pt-6">
                  <div className="rounded-lg border border-[rgba(212,175,55,0.08)] bg-black/30 p-3">
                    <p className="text-[#555] text-[9px] font-bold uppercase tracking-widest mb-2">Controls</p>
                    <div className="space-y-1.5 text-[#666] text-[10px]">
                      <div className="flex items-center gap-2">
                        <span className="text-[#444] w-16 shrink-0">Click</span>
                        <span>Select node & show data flow</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[#444] w-16 shrink-0">Double-click</span>
                        <span>Navigate to page</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[#444] w-16 shrink-0">Drag node</span>
                        <span>Reposition in graph</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[#444] w-16 shrink-0">Drag bg</span>
                        <span>Pan the canvas</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[#444] w-16 shrink-0">Scroll</span>
                        <span>Zoom in / out</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}