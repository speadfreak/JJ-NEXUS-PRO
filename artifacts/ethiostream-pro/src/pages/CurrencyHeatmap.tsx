import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Flame, RefreshCcw, TrendingUp, TrendingDown, Brain, Target } from 'lucide-react'
import { useLivePrices, formatPriceForSymbol } from '@/utils/priceEngine'
import { callAlchemistAI } from '@/utils/freeAI'
import ReactMarkdown from 'react-markdown'

const FLAGS: Record<string, string> = { USD: '🇺🇸', EUR: '🇪🇺', GBP: '🇬🇧', JPY: '🇯🇵', CHF: '🇨🇭', AUD: '🇦🇺', NZD: '🇳🇿', CAD: '🇨🇦' }
type Horizon = 'd1' | 'w1' | 'm1'
const HORIZONS: { key: Horizon; label: string }[] = [
  { key: 'd1', label: '1 Day' },
  { key: 'w1', label: '1 Week' },
  { key: 'm1', label: '1 Month' },
]

interface CurrencyRow { code: string; d1: number; w1: number; m1: number; d1Score: number; w1Score: number; m1Score: number }
interface ConfluenceRow {
  pair: string; direction: 'BUY' | 'SELL'; score: number; alignment: number
  diffs: Record<Horizon, number>; returns: Record<Horizon, number>
}
interface StrengthData {
  source: string; pairsUsed: number; fetchedAt: string; cached?: boolean
  currencies: CurrencyRow[]; pairReturns: Record<string, Record<Horizon, number>>; confluence: ConfluenceRow[]
}

function heatStyle(diff: number, maxAbs: number): React.CSSProperties {
  const intensity = Math.min(1, Math.abs(diff) / Math.max(maxAbs, 0.01))
  if (Math.abs(diff) < 0.02) return { background: '#1a1d24', color: '#6b7280' }
  return diff > 0
    ? { background: `rgba(34,197,94,${0.12 + intensity * 0.55})`, color: intensity > 0.55 ? '#052e12' : '#86efac' }
    : { background: `rgba(248,113,113,${0.12 + intensity * 0.55})`, color: intensity > 0.55 ? '#450a0a' : '#fca5a5' }
}

export default function CurrencyHeatmap() {
  const { prices } = useLivePrices()
  const [data, setData] = useState<StrengthData | null>(null)
  const [horizon, setHorizon] = useState<Horizon>('w1')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<{ c1: string; c2: string } | null>(null)
  const [commentary, setCommentary] = useState('')
  const [loadingCommentary, setLoadingCommentary] = useState(false)

  const load = useCallback(async (force = false) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/proxy/currency-strength${force ? '?force=true' : ''}`, { signal: AbortSignal.timeout(30000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      setData(await res.json())
      setError(null)
    } catch (e: any) {
      setError(e?.message || 'Strength feed unavailable')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    const iv = setInterval(() => load(), 5 * 60 * 1000)
    return () => clearInterval(iv)
  }, [load])

  const currencies = useMemo(
    () => [...(data?.currencies ?? [])].sort((a, b) => b[horizon] - a[horizon]),
    [data, horizon],
  )
  const byCode = useMemo(() => Object.fromEntries(currencies.map(c => [c.code, c])), [currencies])
  const maxAbsDiff = useMemo(() => {
    let max = 0.01
    for (const a of currencies) for (const b of currencies) max = Math.max(max, Math.abs(a[horizon] - b[horizon]))
    return max
  }, [currencies, horizon])
  const strongest = currencies[0]
  const weakest = currencies[currencies.length - 1]

  const handleCommentary = async () => {
    if (!data) return
    setLoadingCommentary(true)
    setCommentary('')
    try {
      const res = await callAlchemistAI(`
Currency strength from REAL Yahoo daily closes across ${data.pairsUsed} crosses (mean signed log-return per currency). Source time ${data.fetchedAt}.

Rankings (1D / 1W / 1M % strength, score 0-100):
${currencies.map((c, i) => `${i + 1}. ${c.code}: ${c.d1}% / ${c.w1}% / ${c.m1}% (scores ${c.d1Score}/${c.w1Score}/${c.m1Score})`).join('\n')}

Top confluence pairs (strength differential aligned across horizons):
${data.confluence.slice(0, 6).map(c => `${c.pair} ${c.direction} score ${c.score}/100 alignment ${c.alignment}/3 diffs 1D ${c.diffs.d1}% 1W ${c.diffs.w1}% 1M ${c.diffs.m1}%`).join('\n')}

XAUUSD live: ${prices.XAUUSD ? formatPriceForSymbol('XAUUSD', prices.XAUUSD) : 'N/A'}

Give concise, actionable commentary grounded ONLY in these numbers:
## Currency Strength Summary
**Strongest / Weakest:** with the actual % values
**Momentum shifts:** where 1D disagrees with 1W/1M (rotation warning)
**Best confluence setup:** pair, direction, why the alignment matters, invalidation idea
**Avoid:** conflicting pair and why
`, prices.XAUUSD || 0, 'XAUUSD')
      setCommentary(res)
    } catch {
      setCommentary('⚠️ Commentary unavailable. The strength data above is live — try AI again shortly.')
    }
    setLoadingCommentary(false)
  }

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-5 pb-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Flame className="w-7 h-7 text-[var(--gold)]" />
          <div>
            <h1 className="font-serif font-bold text-2xl text-[var(--gold)]">CURRENCY STRENGTH HEATMAP</h1>
            <p className="text-xs text-gray-500">
              {data
                ? <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Real daily closes · {data.pairsUsed} crosses · {data.source} · {new Date(data.fetchedAt).toLocaleTimeString()}</span>
                : 'Loading real cross data…'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-white/10 overflow-hidden">
            {HORIZONS.map(h => (
              <button key={h.key} onClick={() => setHorizon(h.key)}
                className={`px-3 py-1.5 text-xs font-bold transition-colors ${horizon === h.key ? 'bg-[rgba(212,175,55,0.25)] text-[var(--gold)]' : 'text-gray-500 hover:text-white'}`}>
                {h.label}
              </button>
            ))}
          </div>
          <button onClick={() => load(true)} disabled={loading} className="p-2 rounded-lg border border-[rgba(212,175,55,0.25)] text-[var(--gold)] disabled:opacity-40" title="Force refresh">
            <RefreshCcw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && !data && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-300">
          Strength feed unavailable ({error}). No fake data shown — hit refresh.
        </div>
      )}

      {strongest && weakest && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Strongest', value: `${FLAGS[strongest.code]} ${strongest.code}`, sub: `${strongest[horizon] >= 0 ? '+' : ''}${strongest[horizon]}% · score ${strongest[`${horizon}Score` as const]}`, color: '#22c55e' },
            { label: 'Weakest', value: `${FLAGS[weakest.code]} ${weakest.code}`, sub: `${weakest[horizon] >= 0 ? '+' : ''}${weakest[horizon]}% · score ${weakest[`${horizon}Score` as const]}`, color: '#f87171' },
            { label: 'Max divergence', value: `${(strongest[horizon] - weakest[horizon]).toFixed(2)}%`, sub: `${strongest.code} vs ${weakest.code}`, color: '#D4AF37' },
            { label: 'Top confluence', value: data?.confluence[0] ? `${data.confluence[0].pair} ${data.confluence[0].direction}` : '—', sub: data?.confluence[0] ? `score ${data.confluence[0].score}/100 · ${data.confluence[0].alignment}/3 aligned` : '', color: '#60a5fa' },
          ].map(card => (
            <div key={card.label} className="rounded-xl border border-white/[0.07] bg-[hsl(var(--card))] p-3">
              <p className="text-[9px] font-black uppercase tracking-widest text-gray-600">{card.label}</p>
              <p className="text-lg font-black mt-1" style={{ color: card.color }}>{card.value}</p>
              <p className="text-[10px] text-gray-500">{card.sub}</p>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 flex flex-col gap-5">
          <div className="border border-[rgba(212,175,55,0.2)] rounded-xl bg-[hsl(var(--card))] overflow-hidden">
            <div className="px-4 py-3 border-b border-[rgba(212,175,55,0.1)] bg-black/40 flex items-center justify-between">
              <span className="font-bold text-sm text-white">STRENGTH DIFFERENTIAL MATRIX · {HORIZONS.find(h => h.key === horizon)?.label}</span>
              <span className="text-[10px] text-gray-600">cell = row − column % · click a pair</span>
            </div>
            <div className="p-3 overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr>
                    <th className="w-14 p-1" />
                    {currencies.map(c => <th key={c.code} className="p-1 text-center text-gray-500 font-bold">{c.code}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {currencies.map(row => (
                    <tr key={row.code}>
                      <td className="p-1 text-gray-400 font-bold whitespace-nowrap">{FLAGS[row.code]} {row.code}</td>
                      {currencies.map(col => {
                        if (row.code === col.code) return <td key={col.code} className="p-0.5"><div className="h-9 bg-gray-900 rounded flex items-center justify-center text-gray-700">—</div></td>
                        const diff = row[horizon] - col[horizon]
                        const isSel = selected?.c1 === row.code && selected?.c2 === col.code
                        return (
                          <td key={col.code} className="p-0.5">
                            <button onClick={() => setSelected(isSel ? null : { c1: row.code, c2: col.code })}
                              title={`${row.code}/${col.code} differential ${diff.toFixed(2)}%`}
                              className={`w-full h-9 rounded text-[11px] font-black transition-transform hover:scale-110 ${isSel ? 'ring-2 ring-[var(--gold)]' : ''}`}
                              style={heatStyle(diff, maxAbsDiff)}>
                              {diff > 0 ? '+' : ''}{diff.toFixed(2)}
                            </button>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              {selected && byCode[selected.c1] && byCode[selected.c2] && (
                <div className="mt-3 rounded-lg border border-[rgba(212,175,55,0.3)] bg-black/40 p-3 text-xs text-gray-300">
                  <span className="font-black text-white">{selected.c1}/{selected.c2}</span>
                  {' '}· differential 1D <b>{(byCode[selected.c1].d1 - byCode[selected.c2].d1).toFixed(2)}%</b>
                  {' '}· 1W <b>{(byCode[selected.c1].w1 - byCode[selected.c2].w1).toFixed(2)}%</b>
                  {' '}· 1M <b>{(byCode[selected.c1].m1 - byCode[selected.c2].m1).toFixed(2)}%</b>
                  {' '}· bias <b className={byCode[selected.c1][horizon] >= byCode[selected.c2][horizon] ? 'text-emerald-400' : 'text-red-400'}>
                    {byCode[selected.c1][horizon] >= byCode[selected.c2][horizon] ? `LONG ${selected.c1}` : `SHORT ${selected.c1}`}</b>
                </div>
              )}
            </div>
          </div>

          <div className="border border-[rgba(212,175,55,0.2)] rounded-xl bg-[hsl(var(--card))] overflow-hidden">
            <div className="px-4 py-3 border-b border-[rgba(212,175,55,0.1)] bg-black/40 flex items-center gap-2">
              <Target className="w-4 h-4 text-[var(--gold)]" />
              <span className="font-bold text-sm text-white">CONFLUENCE LEADERBOARD</span>
              <span className="text-[10px] text-gray-600">differential × horizon alignment</span>
            </div>
            <div className="divide-y divide-white/[0.04]">
              {(data?.confluence ?? []).map((row, i) => (
                <div key={row.pair} className="flex items-center gap-3 px-4 py-2.5 text-xs">
                  <span className="font-mono text-gray-600 w-5">#{i + 1}</span>
                  <span className="font-black text-white w-16">{row.pair}</span>
                  <span className={`font-black w-12 ${row.direction === 'BUY' ? 'text-emerald-400' : 'text-red-400'}`}>{row.direction}</span>
                  <div className="flex-1 h-2 rounded-full bg-[#161616] overflow-hidden">
                    <motion.div className="h-full rounded-full" style={{ background: row.direction === 'BUY' ? 'linear-gradient(90deg,#14532d,#22c55e)' : 'linear-gradient(90deg,#7f1d1d,#f87171)' }}
                      initial={{ width: 0 }} animate={{ width: `${Math.min(100, row.score)}%` }} transition={{ duration: 0.7, delay: i * 0.05 }} />
                  </div>
                  <span className="font-mono font-black text-[var(--gold)] w-14 text-right">{row.score}/100</span>
                  <span className="hidden md:inline text-gray-500 w-36 text-right">1D {row.diffs.d1}% · 1W {row.diffs.w1}% · 1M {row.diffs.m1}%</span>
                  <span className="hidden sm:inline px-1.5 py-0.5 rounded border border-white/10 text-gray-400">{row.alignment}/3</span>
                </div>
              ))}
              {!data && <p className="px-4 py-6 text-xs text-gray-600 text-center">Loading confluence from real crosses…</p>}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <div className="border border-[rgba(212,175,55,0.2)] rounded-xl bg-[hsl(var(--card))] p-4">
            <h3 className="font-bold text-sm text-[var(--gold)] mb-3">STRENGTH RANKING · {HORIZONS.find(h => h.key === horizon)?.label}</h3>
            <div className="space-y-2.5">
              {currencies.map((c, i) => {
                const score = c[`${horizon}Score` as const]
                const momentum = c.d1 - c.w1 / 5
                return (
                  <div key={c.code}>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-gray-600 font-mono w-4">{i + 1}</span>
                      <span>{FLAGS[c.code]}</span>
                      <span className="font-black text-white w-10">{c.code}</span>
                      <span className={`font-mono font-bold ${c[horizon] >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{c[horizon] >= 0 ? '+' : ''}{c[horizon]}%</span>
                      <span className="ml-auto flex items-center gap-1 text-[10px] text-gray-500" title="Momentum: 1D vs average daily pace of 1W">
                        {momentum >= 0 ? <TrendingUp className="w-3 h-3 text-emerald-400" /> : <TrendingDown className="w-3 h-3 text-red-400" />}
                        {momentum >= 0 ? '+' : ''}{momentum.toFixed(2)}
                      </span>
                      <span className="font-mono text-gray-400 w-8 text-right">{score}</span>
                    </div>
                    <div className="mt-1 ml-6 h-2 rounded-full bg-[#161616] overflow-hidden">
                      <motion.div className="h-full rounded-full"
                        style={{ background: score >= 50 ? 'linear-gradient(90deg,#14532d,#22c55e,#a3e635)' : 'linear-gradient(90deg,#7f1d1d,#f87171,#fbbf24)' }}
                        initial={{ width: 0 }} animate={{ width: `${score}%` }} transition={{ duration: 0.7, delay: i * 0.05 }} />
                    </div>
                    <p className="ml-6 mt-0.5 text-[9px] text-gray-600">1D {c.d1}% · 1W {c.w1}% · 1M {c.m1}%</p>
                  </div>
                )
              })}
            </div>
            <p className="mt-3 text-[9px] leading-relaxed text-gray-600">
              Method: mean signed log-return across all 28 crosses per currency (base +, quote −).
              Score = tanh-squashed cross-sectional z-score. Momentum = 1D minus average daily pace of 1W.
            </p>
          </div>

          <div className="border border-[rgba(212,175,55,0.2)] rounded-xl bg-[hsl(var(--card))] p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-sm text-[var(--gold)] flex items-center gap-2"><Brain className="w-4 h-4" /> AI CONFLUENCE READ</h3>
              <button onClick={handleCommentary} disabled={loadingCommentary || !data}
                className="px-3 py-1.5 rounded-lg bg-[rgba(212,175,55,0.18)] border border-[rgba(212,175,55,0.4)] text-[var(--gold)] text-xs font-black disabled:opacity-40">
                {loadingCommentary ? 'Analyzing…' : 'Analyze'}
              </button>
            </div>
            {commentary
              ? <div className="prose prose-invert prose-sm max-w-none text-gray-300"><ReactMarkdown>{commentary}</ReactMarkdown></div>
              : <p className="text-xs text-gray-600">AI reads the real strength + confluence numbers above — no invented data.</p>}
          </div>

          <div className="border border-[rgba(212,175,55,0.2)] rounded-xl bg-[hsl(var(--card))] p-4">
            <h3 className="font-bold text-sm text-[var(--gold)] mb-3">🥇 KEY MARKETS</h3>
            <div className="space-y-2">
              {[['XAUUSD', 'Gold'], ['XAGUSD', 'Silver'], ['USOIL', 'WTI Oil'], ['DXY', 'DXY Index'], ['VIX', 'VIX'], ['NAS100', 'NASDAQ']].map(([sym, label]) => (
                <div key={sym} className="flex items-center gap-3 p-2 rounded-lg bg-black/30 border border-[rgba(212,175,55,0.08)]">
                  <div className="flex-1"><div className="text-xs font-bold text-white">{label}</div><div className="text-[10px] text-gray-500">{sym}</div></div>
                  <div className="font-mono text-sm font-bold text-[var(--gold)]">{prices[sym] ? formatPriceForSymbol(sym, prices[sym]) : '—'}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  )
}
