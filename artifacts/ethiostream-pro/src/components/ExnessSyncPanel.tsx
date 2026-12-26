import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCcw, ShieldCheck, AlertTriangle, PlugZap } from 'lucide-react';

/**
 * Exness account sync panel (Journal + Backtester).
 * Read-only broker connection: status, balance/equity, open positions,
 * manual sync. The admin token lives in sessionStorage only and is sent
 * as x-nexus-admin-token; Exness keys never reach the browser.
 */

const GOLD = '#D4AF37';
const TOKEN_KEY = 'nexus_admin_token';

export function getNexusAdminToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export async function exnessFetch(path: string, init: RequestInit = {}): Promise<any> {
  const token = getNexusAdminToken();
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'x-nexus-admin-token': token } : {}),
      ...(init.headers || {}),
    },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err: any = new Error(json?.error || `Request failed (HTTP ${res.status})`);
    err.code = json?.code;
    err.status = res.status;
    err.missingVars = json?.missingVars;
    throw err;
  }
  return json;
}

interface Status {
  configured: boolean;
  missingVars: string[];
  accountIdMasked: string | null;
  syncInFlight: boolean;
  syncState: {
    status: string;
    lastSyncAt: string | null;
    lastDealTime: string | null;
    lastError: string | null;
    dealsImported: number;
    tradesImported: number;
  } | null;
  counts: { deals: number; trades: number; openTrades: number };
}

interface Account {
  accountIdMasked: string;
  balance: number | null;
  equity: number | null;
  usedMargin: number | null;
  openPositions: Array<{
    positionId: string;
    pair: string;
    direction: string;
    volume: number;
    openPrice: number;
    swap: number;
  }>;
  openOrders: unknown[];
}

const fmtMoney = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ExnessSyncPanel({ onSynced }: { onSynced?: () => void }) {
  const [token, setToken] = useState(getNexusAdminToken());
  const [status, setStatus] = useState<Status | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsToken, setNeedsToken] = useState(false);

  const refresh = useCallback(async () => {
    if (!getNexusAdminToken()) {
      setNeedsToken(true);
      return;
    }
    setNeedsToken(false);
    try {
      const s = await exnessFetch('/api/exness/status');
      setStatus(s);
      setError(null);
      if (s.configured) {
        const a = await exnessFetch('/api/exness/account').catch(() => null);
        setAccount(a);
      }
    } catch (err: any) {
      if (err.status === 401) setNeedsToken(true);
      setError(err.message || 'Failed to load Exness status');
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const saveToken = () => {
    try {
      sessionStorage.setItem(TOKEN_KEY, token.trim());
    } catch { /* sessionStorage unavailable */ }
    setNotice(null);
    refresh();
    onSynced?.();
  };

  const sync = async (days: number) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await exnessFetch('/api/exness/sync', {
        method: 'POST',
        body: JSON.stringify({ days }),
      });
      setNotice(
        `Synced ${days}d: ${r.dealsImported} deals → ${r.tradesImported} journal trades (${r.openPositions} open). Balance ${fmtMoney(r.balance)} · Equity ${fmtMoney(r.equity)}`,
      );
      await refresh();
      onSynced?.();
    } catch (err: any) {
      setError(err.message || 'Sync failed');
    } finally {
      setBusy(false);
    }
  };

  const box: React.CSSProperties = {
    border: '1px solid rgba(212,175,55,0.30)',
    background: 'linear-gradient(135deg, rgba(212,175,55,0.08), rgba(0,0,0,0.55))',
  };

  return (
    <div className="rounded-2xl p-4 space-y-3" style={box}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: 'rgba(212,175,55,0.12)', border: '1px solid rgba(212,175,55,0.35)' }}>
            <PlugZap className="w-4 h-4" style={{ color: GOLD }} />
          </span>
          <div>
            <p className="text-sm font-black text-white leading-none">
              EXNESS <span style={{ color: GOLD }}>REAL ACCOUNT</span>
              {status?.accountIdMasked && (
                <span className="text-gray-500 font-mono text-xs ml-2">{status.accountIdMasked}</span>
              )}
            </p>
            <p className="text-[10px] text-gray-500 font-bold uppercase tracking-widest mt-1">
              Read-only API sync · trades land in your journal automatically
            </p>
          </div>
        </div>
        {status && (
          <span
            className="px-2.5 py-1 rounded-full text-[10px] font-black tracking-widest uppercase border"
            style={
              status.configured
                ? { color: '#22c55e', borderColor: 'rgba(34,197,94,0.35)', background: 'rgba(34,197,94,0.10)' }
                : { color: '#f97316', borderColor: 'rgba(249,115,22,0.35)', background: 'rgba(249,115,22,0.10)' }
            }
          >
            {status.configured ? '● Connected config' : '○ Not configured'}
          </span>
        )}
      </div>

      {needsToken && (
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && saveToken()}
            placeholder="Nexus admin token (NEXUS_ADMIN_TOKEN)"
            className="flex-1 min-w-[220px] px-3 py-2 rounded-lg bg-black/60 border border-white/10 text-sm text-white placeholder:text-gray-600 outline-none focus:border-[rgba(212,175,55,0.5)]"
          />
          <button
            onClick={saveToken}
            className="px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider"
            style={{ background: GOLD, color: '#000' }}
          >
            Unlock
          </button>
          <span className="text-[10px] text-gray-600 flex items-center gap-1">
            <ShieldCheck className="w-3 h-3" /> Stored for this browser session only. Exness keys stay on the server.
          </span>
        </div>
      )}

      {status && !status.configured && (
        <div className="text-xs text-gray-400 space-y-1.5 rounded-xl p-3" style={{ background: 'rgba(0,0,0,0.45)', border: '1px solid rgba(249,115,22,0.25)' }}>
          <p className="font-bold text-orange-400 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" /> Server setup needed — add these env vars on Render, then redeploy:
          </p>
          <ul className="font-mono text-[11px] text-gray-300 list-disc pl-5">
            {status.missingVars.map((v) => (
              <li key={v}>{v}</li>
            ))}
            <li>NEXUS_ADMIN_TOKEN</li>
          </ul>
          <p className="text-gray-500">
            Create a read-only Trading API key in Exness Personal Area → API Management
            (Exness-platform account, not MT4/MT5). Full guide: docs/EXNESS.md in the repo.
          </p>
        </div>
      )}

      {status?.configured && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              ['Balance', fmtMoney(account?.balance)],
              ['Equity', fmtMoney(account?.equity)],
              ['Used margin', fmtMoney(account?.usedMargin)],
              ['Open positions', String(account?.openPositions.length ?? status.counts.openTrades)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl px-3 py-2" style={{ background: 'rgba(0,0,0,0.45)', border: '1px solid rgba(212,175,55,0.15)' }}>
                <p className="text-[9px] font-bold uppercase tracking-widest text-gray-600">{label}</p>
                <p className="text-sm font-mono font-black text-white">{value}</p>
              </div>
            ))}
          </div>

          {account && account.openPositions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {account.openPositions.map((p) => (
                <span key={p.positionId} className="text-[11px] font-mono px-2 py-1 rounded-md border border-white/10 bg-black/50 text-gray-300">
                  <b className={p.direction === 'buy' ? 'text-green-400' : 'text-red-400'}>{p.direction.toUpperCase()}</b>{' '}
                  {p.pair} {p.volume} @ {p.openPrice}
                </span>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            {[30, 90, 365].map((days) => (
              <button
                key={days}
                disabled={busy}
                onClick={() => sync(days)}
                className="px-3.5 py-2 rounded-lg text-xs font-black uppercase tracking-wider disabled:opacity-50 flex items-center gap-1.5"
                style={days === 90 ? { background: GOLD, color: '#000' } : { border: '1px solid rgba(212,175,55,0.4)', color: GOLD }}
              >
                <RefreshCcw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                Sync {days === 365 ? 'Full (1y)' : `${days}d`}
              </button>
            ))}
            <span className="text-[11px] text-gray-500 font-mono">
              {status.counts.trades} exness trades · {status.counts.deals} raw deals in DB
              {status.syncState?.lastSyncAt &&
                ` · last sync ${new Date(status.syncState.lastSyncAt).toLocaleString()}`}
            </span>
          </div>
          {status.syncState?.status === 'error' && status.syncState.lastError && (
            <p className="text-xs text-red-400">Last sync error: {status.syncState.lastError}</p>
          )}
        </>
      )}

      {notice && <p className="text-xs text-green-400 font-bold">{notice}</p>}
      {error && <p className="text-xs text-red-400 font-bold">{error}</p>}
    </div>
  );
}
