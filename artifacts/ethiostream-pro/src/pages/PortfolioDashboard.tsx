import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Wallet, TrendingUp, TrendingDown, Plus, Trash2, RefreshCw, ArrowUpRight,
  ArrowDownRight, PieChart as PieIcon, BarChart3, Activity, Shield, AlertTriangle,
  CheckCircle, Globe, DollarSign, Percent, Target, Layers, Zap, Eye, EyeOff, Crown
} from 'lucide-react';
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, CartesianGrid, AreaChart, Area, Legend } from 'recharts';
import { GlowCard, StatBadge, SectionHeader } from '../components/shared/GlowCard';

interface Account {
  id: string;
  name: string;
  broker: string;
  balance: number;
  equity: number;
  startBalance: number;
  currency: string;
  accountType: 'Challenge' | 'Phase 2' | 'Funded';
  dateAdded: string;
  trades: any[];
}

const STORAGE_KEY = 'jjnexus_accounts';
const COLORS = ['#D4AF37', '#4ade80', '#f87171', '#60a5fa', '#c084fc', '#fb923c', '#2dd4bf', '#f472b6'];

const demoAccounts: Account[] = [
  { id: 'demo1', name: 'FTMO Challenge', broker: 'FTMO', balance: 10450, equity: 10450, startBalance: 10000, currency: 'USD', accountType: 'Challenge', dateAdded: new Date(Date.now() - 12 * 86400000).toISOString(), trades: [] },
  { id: 'demo2', name: 'MyForexFunds', broker: 'MFF', balance: 4820, equity: 4820, startBalance: 5000, currency: 'USD', accountType: 'Phase 2', dateAdded: new Date(Date.now() - 22 * 86400000).toISOString(), trades: [] },
  { id: 'demo3', name: 'Prop Firm X', broker: 'PropFirmX', balance: 52100, equity: 52100, startBalance: 50000, currency: 'USD', accountType: 'Funded', dateAdded: new Date(Date.now() - 5 * 86400000).toISOString(), trades: [] },
];

function loadAccounts(): Account[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch { return []; }
}

function saveAccounts(accs: Account[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(accs));
}

function generateEquityCurve(start: number, end: number, points: number = 30): any[] {
  const data: any[] = [];
  const trend = (end - start) / points;
  let val = start;
  for (let i = 0; i < points; i++) {
    const noise = (Math.random() - 0.5) * Math.abs(trend) * 1.8;
    val = start + trend * (i + 1) + noise;
    data.push({ day: i + 1, equity: Math.round(val * 100) / 100 });
  }
  data[data.length - 1].equity = end;
  return data;
}

function getHealthStatus(acc: Account) {
  const pnlPct = ((acc.equity - acc.startBalance) / acc.startBalance) * 100;
  const daysSince = Math.max(1, Math.floor((Date.now() - new Date(acc.dateAdded).getTime()) / 86400000));
  const daysLeft = Math.max(0, 30 - daysSince);
  const target = 8 + Math.random() * 2;
  const dailyNeeded = daysLeft > 0 ? ((target - pnlPct) / daysLeft) : (pnlPct >= target ? 0 : -1);
  const progress = Math.min(100, (pnlPct / target) * 100);
  let status: 'ON TRACK' | 'AT RISK' | 'BREACHED' = 'ON TRACK';
  if (pnlPct < -3 || dailyNeeded > 0.8) status = 'BREACHED';
  else if (pnlPct < 0 || dailyNeeded > 0.4 || daysLeft < 7) status = 'AT RISK';
  return { pnlPct, daysLeft, dailyNeeded, target, progress, status };
}

function getDrawdown(acc: Account) {
  const peak = Math.max(acc.startBalance, acc.equity);
  const dd = ((peak - acc.equity) / peak) * 100;
  let level: 'safe' | 'warning' | 'danger' = 'safe';
  if (dd > 4) level = 'danger';
  else if (dd > 3) level = 'warning';
  return { dd: Math.max(0, dd), level };
}

const cardAnim = { initial: { opacity: 0, y: 20 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.4 } };
const goldText = 'text-[#D4AF37]';
const fmt = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const fmtPct = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(2) + '%';

export default function PortfolioDashboard() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [hideValues, setHideValues] = useState(false);
  const [form, setForm] = useState({ name: '', broker: '', startBalance: '10000', equity: '10000', accountType: 'Challenge' as Account['accountType'] });
  const [, setSeed] = useState(0);

  useEffect(() => {
    const loaded = loadAccounts();
    if (loaded.length === 0) { setAccounts(demoAccounts); saveAccounts(demoAccounts); }
    else setAccounts(loaded);
  }, []);

  const refresh = () => setSeed(s => s + 1);

  const addAccount = () => {
    if (!form.name.trim()) return;
    const newAcc: Account = {
      id: Date.now().toString(), name: form.name.trim(), broker: form.broker.trim(),
      balance: Number(form.equity), equity: Number(form.equity),
      startBalance: Number(form.startBalance), currency: 'USD',
      accountType: form.accountType, dateAdded: new Date().toISOString(), trades: [],
    };
    const updated = [...accounts, newAcc];
    setAccounts(updated); saveAccounts(updated);
    setForm({ name: '', broker: '', startBalance: '10000', equity: '10000', accountType: 'Challenge' });
    setShowForm(false);
  };

  const removeAccount = (id: string) => {
    const updated = accounts.filter(a => a.id !== id);
    setAccounts(updated); saveAccounts(updated);
  };

  const updateField = (id: string, field: keyof Account, value: string) => {
    const updated = accounts.map(a => a.id === id ? { ...a, [field]: Number(value) } : a);
    setAccounts(updated); saveAccounts(updated);
  };

  const totalEquity = useMemo(() => accounts.reduce((s, a) => s + a.equity, 0), [accounts]);
  const totalStart = useMemo(() => accounts.reduce((s, a) => s + a.startBalance, 0), [accounts]);
  const totalReturn = totalStart > 0 ? ((totalEquity - totalStart) / totalStart) * 100 : 0;
  const bestPerformer = useMemo(() => {
    if (!accounts.length) return '—';
    return accounts.reduce((best, a) => {
      const r = ((a.equity - a.startBalance) / a.startBalance) * 100;
      const br = ((best.equity - best.startBalance) / best.startBalance) * 100;
      return r > br ? a : best;
    }).name;
  }, [accounts]);
  const combinedDD = useMemo(() => Math.max(...accounts.map(a => getDrawdown(a).dd), 0), [accounts]);

  const comparisonData = useMemo(() => accounts.map(a => ({
    name: a.name.length > 12 ? a.name.slice(0, 12) + '…' : a.name,
    'Start Balance': a.startBalance, 'Current Equity': a.equity,
    isProfit: a.equity >= a.startBalance,
  })), [accounts]);

  const pieData = useMemo(() => accounts.map((a, i) => ({
    name: a.name, value: a.equity, color: COLORS[i % COLORS.length],
  })), [accounts]);

  const curveData = useMemo(() => {
    const points = 30;
    const merged: any[] = [];
    for (let i = 0; i < points; i++) merged.push({ day: i + 1 });
    accounts.forEach(acc => {
      const curve = generateEquityCurve(acc.startBalance, acc.equity, points);
      curve.forEach((p, i) => { merged[i][acc.name] = p.equity; });
    });
    return merged;
  }, [accounts]);

  const ddData = useMemo(() => accounts.map(a => {
    const dd = getDrawdown(a);
    return { name: a.name.length > 14 ? a.name.slice(0, 14) + '…' : a.name, dd: dd.dd, level: dd.level };
  }), [accounts]);

  const statusIcon = (s: string) => s === 'ON TRACK' ? <CheckCircle className="w-3 h-3 text-green-400" /> : s === 'AT RISK' ? <AlertTriangle className="w-3 h-3 text-yellow-400" /> : <Shield className="w-3 h-3 text-red-400" />;
  const statusColor = (s: string) => s === 'ON TRACK' ? 'text-green-400' : s === 'AT RISK' ? 'text-yellow-400' : 'text-red-400';

  return (
    <div className="min-h-screen" style={{ background: '#0a0a0a' }}>
      <div className="max-w-7xl mx-auto px-4 py-6 space-y-5">
        {/* Header */}
        <motion.div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3" {...cardAnim}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[rgba(212,175,55,0.12)] border border-[rgba(212,175,55,0.25)] flex items-center justify-center">
              <Layers className="w-5 h-5 text-[#D4AF37]" />
            </div>
            <div>
              <h1 className="text-xl font-black text-white tracking-tight">Portfolio Dashboard</h1>
              <p className="text-[11px] text-[#555] tracking-wider uppercase">Multi-Account Command Center</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setHideValues(v => !v)} className="p-2 rounded-lg bg-black/60 border border-[rgba(212,175,55,0.12)] text-[#777] hover:text-[#D4AF37] hover:border-[rgba(212,175,55,0.3)] transition-all">
              {hideValues ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
            <button onClick={refresh} className="p-2 rounded-lg bg-black/60 border border-[rgba(212,175,55,0.12)] text-[#777] hover:text-[#D4AF37] hover:border-[rgba(212,175,55,0.3)] transition-all">
              <RefreshCw className="w-4 h-4" />
            </button>
            <button onClick={() => setShowForm(f => !f)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#D4AF37] text-black font-bold text-xs hover:bg-[#e6c44a] transition-all">
              <Plus className="w-3.5 h-3.5" /> Add Account
            </button>
          </div>
        </motion.div>

        {/* Add Form */}
        <AnimatePresence>
          {showForm && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
              <GlowCard gold className="p-4">
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <input placeholder="Account Name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="col-span-2 md:col-span-1 bg-black/60 border border-[rgba(212,175,55,0.2)] rounded-lg px-3 py-2 text-xs text-white placeholder-[#555] focus:outline-none focus:border-[#D4AF37] transition" />
                  <input placeholder="Broker" value={form.broker} onChange={e => setForm(f => ({ ...f, broker: e.target.value }))} className="bg-black/60 border border-[rgba(212,175,55,0.2)] rounded-lg px-3 py-2 text-xs text-white placeholder-[#555] focus:outline-none focus:border-[#D4AF37] transition" />
                  <input placeholder="Start Balance" type="number" value={form.startBalance} onChange={e => setForm(f => ({ ...f, startBalance: e.target.value }))} className="bg-black/60 border border-[rgba(212,175,55,0.2)] rounded-lg px-3 py-2 text-xs text-white placeholder-[#555] focus:outline-none focus:border-[#D4AF37] transition" />
                  <input placeholder="Current Equity" type="number" value={form.equity} onChange={e => setForm(f => ({ ...f, equity: e.target.value }))} className="bg-black/60 border border-[rgba(212,175,55,0.2)] rounded-lg px-3 py-2 text-xs text-white placeholder-[#555] focus:outline-none focus:border-[#D4AF37] transition" />
                  <select value={form.accountType} onChange={e => setForm(f => ({ ...f, accountType: e.target.value as any }))} className="bg-black/60 border border-[rgba(212,175,55,0.2)] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#D4AF37] transition">
                    <option value="Challenge">Challenge</option><option value="Phase 2">Phase 2</option><option value="Funded">Funded</option>
                  </select>
                  <button onClick={addAccount} className="col-span-2 md:col-span-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#D4AF37] text-black font-bold text-xs hover:bg-[#e6c44a] transition">
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </div>
              </GlowCard>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Stats Row */}
        <motion.div className="grid grid-cols-2 lg:grid-cols-5 gap-3" {...cardAnim}>
          <StatBadge icon={Wallet} label="Total Equity" value={hideValues ? '•••••' : fmt(totalEquity)} sub={`${accounts.length} account${accounts.length !== 1 ? 's' : ''}`} glow color="#D4AF37" />
          <StatBadge icon={totalReturn >= 0 ? TrendingUp : TrendingDown} label="Combined Return" value={hideValues ? '•••' : fmtPct(totalReturn)} sub={`from ${hideValues ? '•••••' : fmt(totalStart)}`} color={totalReturn >= 0 ? '#4ade80' : '#f87171'} glow />
          <StatBadge icon={Globe} label="Accounts" value={String(accounts.length)} sub={accounts.filter(a => a.accountType === 'Funded').length + ' funded'} color="#60a5fa" />
          <StatBadge icon={Crown} label="Best Performer" value={bestPerformer.length > 12 ? bestPerformer.slice(0, 12) + '…' : bestPerformer} sub="highest return" color="#c084fc" />
          <StatBadge icon={Shield} label="Max Drawdown" value={combinedDD.toFixed(1) + '%'} sub={combinedDD > 3 ? '⚠ caution' : 'within limits'} color={combinedDD > 4 ? '#f87171' : combinedDD > 3 ? '#fb923c' : '#4ade80'} glow={combinedDD > 3} />
        </motion.div>

        {/* Account Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <AnimatePresence mode="popLayout">
            {accounts.map((acc, idx) => {
              const health = getHealthStatus(acc);
              const dd = getDrawdown(acc);
              const pnlPct = health.pnlPct;
              return (
                <motion.div key={acc.id} layout initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.3 }}>
                  <GlowCard className={`p-4 relative overflow-hidden group hover:border-[rgba(212,175,55,0.3)] transition-all ${editingId === acc.id ? 'ring-1 ring-[#D4AF37]/40' : ''}`}>
                    <div className="absolute top-0 left-0 w-1 h-full" style={{ background: COLORS[idx % COLORS.length] }} />
                    <div className="flex items-start justify-between mb-3 pl-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-bold text-white truncate">{acc.name}</h3>
                          <span className="px-1.5 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider bg-[rgba(212,175,55,0.1)] text-[#D4AF37] border border-[rgba(212,175,55,0.2)]">{acc.accountType}</span>
                        </div>
                        <p className="text-[10px] text-[#555] mt-0.5">{acc.broker} · {acc.currency}</p>
                      </div>
                      <button onClick={() => removeAccount(acc.id)} className="p-1 rounded text-[#444] hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="pl-2 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-[#555] uppercase tracking-wider">Equity</span>
                        {editingId === acc.id ? (
                          <input type="number" value={acc.equity} onChange={e => updateField(acc.id, 'equity', e.target.value)} onBlur={() => setEditingId(null)} autoFocus className="w-24 text-right bg-black/80 border border-[#D4AF37] rounded px-1.5 py-0.5 text-xs text-white focus:outline-none" />
                        ) : (
                          <button onClick={() => setEditingId(acc.id)} className={`text-sm font-bold ${pnlPct >= 0 ? 'text-green-400' : 'text-red-400'} hover:underline cursor-text`}>
                            {hideValues ? '•••••' : fmt(acc.equity)}
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {pnlPct >= 0 ? <ArrowUpRight className="w-3 h-3 text-green-400" /> : <ArrowDownRight className="w-3 h-3 text-red-400" />}
                        <span className={`text-xs font-bold ${pnlPct >= 0 ? 'text-green-400' : 'text-red-400'}`}>{hideValues ? '•••' : fmtPct(pnlPct)}</span>
                        <span className="text-[10px] text-[#444] ml-auto flex items-center gap-1">{statusIcon(health.status)}<span className={statusColor(health.status)}>{health.status}</span></span>
                      </div>
                      <div className="space-y-1">
                        <div className="flex justify-between text-[9px] text-[#555] uppercase tracking-wider">
                          <span>Target {health.target.toFixed(1)}%</span><span>{health.progress.toFixed(0)}%</span>
                        </div>
                        <div className="h-1.5 bg-black/60 rounded-full overflow-hidden border border-[rgba(212,175,55,0.1)]">
                          <motion.div initial={{ width: 0 }} animate={{ width: `${Math.min(100, health.progress)}%` }} transition={{ duration: 0.8, delay: idx * 0.1 }}
                            className="h-full rounded-full" style={{ background: `linear-gradient(90deg, ${COLORS[idx % COLORS.length]}, ${COLORS[idx % COLORS.length]}cc)` }} />
                        </div>
                      </div>
                      <div className="flex justify-between text-[9px] text-[#444]">
                        <span>{health.daysLeft}d remaining</span>
                        <span className={dd.level === 'danger' ? 'text-red-400 font-bold' : dd.level === 'warning' ? 'text-yellow-400' : ''}>DD {dd.dd.toFixed(1)}%</span>
                      </div>
                    </div>
                  </GlowCard>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>

        {/* Comparison + Pie */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <GlowCard className="p-4">
            <SectionHeader title="Account Comparison" badge="Balance vs Equity" icon={BarChart3} />
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={comparisonData} barGap={2} barCategoryGap="20%">
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(212,175,55,0.06)" />
                  <XAxis dataKey="name" tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} />
                  <YAxis tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} tickFormatter={(v: any) => '$' + (v / 1000).toFixed(0) + 'k'} />
                  <Tooltip contentStyle={{ background: '#111', border: '1px solid rgba(212,175,55,0.2)', borderRadius: 8, fontSize: 11 }} labelStyle={{ color: '#D4AF37' }} formatter={(v: any) => '$' + Number(v).toLocaleString()} />
                  <Bar dataKey="Start Balance" fill="#333" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Current Equity" radius={[4, 4, 0, 0]}>
                    {comparisonData.map((entry: any, i: number) => (
                      <Cell key={i} fill={entry.isProfit ? '#4ade80' : '#f87171'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlowCard>

          <GlowCard className="p-4">
            <SectionHeader title="Portfolio Allocation" badge="Equity Split" icon={PieIcon} />
            <div className="h-64 relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={pieData} cx="50%" cy="50%" innerRadius={55} outerRadius={85} paddingAngle={2} dataKey="value" stroke="none">
                    {pieData.map((entry: any, i: number) => <Cell key={i} fill={entry.color} />)}
                  </Pie>
                  <Tooltip contentStyle={{ background: '#111', border: '1px solid rgba(212,175,55,0.2)', borderRadius: 8, fontSize: 11 }} formatter={(v: any) => '$' + Number(v).toLocaleString()} />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-[9px] text-[#555] uppercase tracking-widest">Total Equity</span>
                <span className={`text-lg font-black ${goldText}`}>{hideValues ? '•••••' : fmt(totalEquity)}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mt-2">
              {pieData.map((d: any, i: number) => (
                <div key={i} className="flex items-center gap-1.5">
                  <div className="w-2 h-2 rounded-full" style={{ background: d.color }} />
                  <span className="text-[10px] text-[#777]">{d.name} {totalEquity > 0 ? ((d.value / totalEquity) * 100).toFixed(0) : 0}%</span>
                </div>
              ))}
            </div>
          </GlowCard>
        </div>

        {/* Equity Curve */}
        <GlowCard className="p-4">
          <SectionHeader title="Combined Equity Curve" badge="30-Day Projection" icon={Activity} />
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={curveData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(212,175,55,0.06)" />
                <XAxis dataKey="day" tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} label={{ value: 'Days', position: 'insideBottomRight', fill: '#444', fontSize: 10 }} />
                <YAxis tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} tickFormatter={(v: any) => '$' + (v / 1000).toFixed(0) + 'k'} />
                <Tooltip contentStyle={{ background: '#111', border: '1px solid rgba(212,175,55,0.2)', borderRadius: 8, fontSize: 11 }} formatter={(v: any) => '$' + Number(v).toLocaleString()} />
                <Legend wrapperStyle={{ fontSize: 11, color: '#777' }} />
                {accounts.map((acc, i) => (
                  <Line key={acc.id} type="monotone" dataKey={acc.name} stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 0 }} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </GlowCard>

        {/* Drawdown Monitor */}
        <GlowCard className="p-4">
          <SectionHeader title="Drawdown Monitor" badge="Risk Control" icon={Shield} />
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={ddData} layout="vertical" barCategoryGap="25%">
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(212,175,55,0.06)" horizontal={false} />
                <XAxis type="number" domain={[0, 6]} tick={{ fill: '#555', fontSize: 10 }} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} tickFormatter={(v: any) => v + '%'} />
                <YAxis type="category" dataKey="name" tick={{ fill: '#777', fontSize: 10 }} width={110} axisLine={{ stroke: 'rgba(212,175,55,0.1)' }} />
                <Tooltip contentStyle={{ background: '#111', border: '1px solid rgba(212,175,55,0.2)', borderRadius: 8, fontSize: 11 }} formatter={(v: any) => v.toFixed(2) + '%'} />
                <Bar dataKey="dd" radius={[0, 4, 4, 0]}>
                  {ddData.map((entry: any, i: number) => (
                    <Cell key={i} fill={entry.level === 'danger' ? '#f87171' : entry.level === 'warning' ? '#fb923c' : '#4ade80'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex items-center gap-4 mt-2 pl-2">
            <div className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-green-400" /><span className="text-[9px] text-[#555]">Safe (&lt;3%)</span></div>
            <div className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-orange-400" /><span className="text-[9px] text-[#555]">Warning (&gt;3%)</span></div>
            <div className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-red-400" /><span className="text-[9px] text-[#555]">Danger (&gt;4%)</span></div>
            <div className="ml-auto flex items-center gap-1"><Target className="w-3 h-3 text-[#D4AF37]" /><span className="text-[9px] text-[#444]">Max allowed: 5%</span></div>
          </div>
        </GlowCard>
      </div>
    </div>
  );
}
