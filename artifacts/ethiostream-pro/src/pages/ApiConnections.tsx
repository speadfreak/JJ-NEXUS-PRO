import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  PlugZap, ShieldCheck, RefreshCcw, Save, Trash2, Activity,
  CheckCircle2, XCircle, AlertTriangle, Lock, Power,
} from 'lucide-react';
import ExnessSyncPanel, { exnessFetch, getNexusAdminToken } from '../components/ExnessSyncPanel';

/**
 * API Connections Control Center.
 * Exness gets full control (encrypted vault: save/test/sync/toggle/delete).
 * Every other provider is status-only — env presence, never values — with a
 * note on where it is actually managed. No fake controls.
 */

const GOLD = '#D4AF37';

interface Connection {
  provider: string;
  label: string;
  kind: string;
  configured: boolean;
  source: string | null;
  enabled: boolean;
  managedVia: string;
  envVars: string[];
  // exness extras
  vaultAvailable?: boolean;
  accountId?: string | null;
  accountIdMasked?: string | null;
  discoveryBaseUrl?: string | null;
  apiKeyIdMasked?: string | null;
  autoSyncMinutes?: number;
  lastTestAt?: string | null;
  lastTestStatus?: string | null;
  lastError?: string | null;
  lastSyncAt?: string | null;
  syncStatus?: string | null;
  counts?: { deals: number; trades: number; openTrades: number } | null;
}

const inputCls =
  'w-full px-3 py-2.5 rounded-xl bg-black/60 border border-white/10 text-sm text-white placeholder:text-gray-600 outline-none focus:border-[rgba(212,175,55,0.55)]';
const labelCls = 'text-[10px] font-black uppercase tracking-widest text-gray-500';

function StatusPill({ c }: { c: Connection }) {
  const [text, color] = !c.configured
    ? ['Not configured', '#f97316']
    : c.enabled === false
      ? ['Disabled', '#9ca3af']
      : c.lastTestStatus === 'error' || c.syncStatus === 'error'
        ? ['Error', '#ef4444']
        : ['Connected', '#22c55e'];
  return (
    <span
      className="px-2.5 py-1 rounded-full text-[10px] font-black tracking-widest uppercase border shrink-0"
      style={{ color, borderColor: `${color}55`, background: `${color}14` }}
    >
      ● {text}
    </span>
  );
}

export default function ApiConnections() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [vaultAvailable, setVaultAvailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [needsToken, setNeedsToken] = useState(!getNexusAdminToken());
  const [token, setToken] = useState(getNexusAdminToken());
  const [panelRefresh, setPanelRefresh] = useState(0);

  // Exness form
  const [accountId, setAccountId] = useState('');
  const [discoveryBaseUrl, setDiscoveryBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [autoSyncMinutes, setAutoSyncMinutes] = useState(15);

  const exness = connections.find((c) => c.provider === 'exness');
  const others = connections.filter((c) => c.provider !== 'exness');
  const hasSavedSecrets = exness?.source === 'vault';

  const refresh = useCallback(async () => {
    if (!getNexusAdminToken()) {
      setNeedsToken(true);
      return;
    }
    setNeedsToken(false);
    try {
      const data = await exnessFetch('/api/connections');
      setConnections(Array.isArray(data.connections) ? data.connections : []);
      setVaultAvailable(Boolean(data.vaultAvailable));
      setError(null);
      const ex = (data.connections as Connection[]).find((c) => c.provider === 'exness');
      if (ex) {
        setAccountId((prev) => prev || ex.accountId || '');
        setDiscoveryBaseUrl((prev) => prev || ex.discoveryBaseUrl || '');
        setEnabled(ex.enabled !== false);
        setAutoSyncMinutes(ex.autoSyncMinutes || 15);
      }
    } catch (err: any) {
      if (err.status === 401) setNeedsToken(true);
      setError(err.message || 'Failed to load connections');
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const unlock = () => {
    try {
      sessionStorage.setItem('nexus_admin_token', token.trim());
    } catch { /* ignore */ }
    setPanelRefresh((n) => n + 1);
    refresh();
  };

  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      setNotice(await fn());
      await refresh();
      setPanelRefresh((n) => n + 1);
    } catch (err: any) {
      setError(err.message || 'Action failed');
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    run('save', async () => {
      const r = await exnessFetch('/api/connections/exness', {
        method: 'PUT',
        body: JSON.stringify({ accountId, discoveryBaseUrl, apiKey, privateKey, enabled, autoSyncMinutes }),
      });
      setApiKey('');
      setPrivateKey('');
      return `Saved to encrypted vault. Account ${r.accountIdMasked}, key ${r.apiKeyIdMasked}. Secrets are never shown again.`;
    });

  const test = () =>
    run('test', async () => {
      const r = await exnessFetch('/api/connections/exness/test', { method: 'POST', body: '{}' });
      return `Connection OK (${r.source} mode) via ${r.accessPointHost} — balance ${r.balance ?? '—'}, equity ${r.equity ?? '—'}, ${r.openPositions} open positions.`;
    });

  const syncNow = () =>
    run('sync', async () => {
      const r = await exnessFetch('/api/exness/sync', {
        method: 'POST',
        body: JSON.stringify({ days: 90 }),
      });
      return `Synced: ${r.dealsImported} deals → ${r.tradesImported} journal trades (${r.openPositions} open).`;
    });

  const toggle = () =>
    run('toggle', async () => {
      const next = !(exness?.enabled ?? true);
      await exnessFetch('/api/connections/exness/toggle', {
        method: 'POST',
        body: JSON.stringify({ enabled: next }),
      });
      setEnabled(next);
      return next ? 'Exness connection enabled — auto-sync active.' : 'Exness connection disabled — auto-sync paused, sync blocked.';
    });

  const remove = () => {
    if (!confirm('Delete the saved Exness credentials from the vault? Journal trades already imported stay.')) return;
    run('delete', async () => {
      await exnessFetch('/api/connections/exness', { method: 'DELETE' });
      setApiKey('');
      setPrivateKey('');
      return 'Vault credentials deleted. Env-var mode (if configured) takes over.';
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="h-full overflow-y-auto custom-scrollbar"
    >
      <div className="max-w-[1300px] mx-auto p-4 flex flex-col gap-5 pb-10">
        <div>
          <h1 className="font-serif font-black text-3xl tracking-tight" style={{ color: GOLD }}>
            API CONNECTIONS
          </h1>
          <p className="text-[11px] text-gray-500 font-bold uppercase tracking-[0.18em] mt-1">
            Control center · manage, edit, save &amp; control every API connection
          </p>
        </div>

        {needsToken && (
          <div className="rounded-2xl p-4 flex items-center gap-2 flex-wrap" style={{ border: '1px solid rgba(212,175,55,0.35)', background: 'rgba(212,175,55,0.06)' }}>
            <Lock className="w-4 h-4" style={{ color: GOLD }} />
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && unlock()}
              placeholder="Nexus admin token (NEXUS_ADMIN_TOKEN)"
              className={`${inputCls} flex-1 min-w-[240px]`}
            />
            <button onClick={unlock} className="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider" style={{ background: GOLD, color: '#000' }}>
              Unlock control center
            </button>
            <span className="text-[10px] text-gray-500">Session-only storage. All connection endpoints fail closed without this token.</span>
          </div>
        )}

        {notice && <p className="text-sm text-green-400 font-bold flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{notice}</p>}
        {error && <p className="text-sm text-red-400 font-bold flex items-center gap-2"><XCircle className="w-4 h-4" />{error}</p>}

        {/* ── EXNESS FULL CONTROL ─────────────────────────────────────── */}
        <section className="rounded-2xl p-5 space-y-4" style={{ border: '1px solid rgba(212,175,55,0.35)', background: 'linear-gradient(135deg, rgba(212,175,55,0.08), rgba(0,0,0,0.55))' }}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: 'rgba(212,175,55,0.12)', border: '1px solid rgba(212,175,55,0.35)' }}>
                <PlugZap className="w-5 h-5" style={{ color: GOLD }} />
              </span>
              <div>
                <h2 className="font-black text-white text-lg leading-none">
                  EXNESS <span style={{ color: GOLD }}>TRADING API</span>
                  {exness?.accountIdMasked && <span className="text-gray-500 font-mono text-xs ml-2">{exness.accountIdMasked}</span>}
                </h2>
                <p className="text-[10px] text-gray-500 font-bold uppercase tracking-widest mt-1">
                  Read-only broker connection · {exness?.source === 'vault' ? 'encrypted vault mode' : exness?.source === 'env' ? 'env-var mode' : 'not configured'}
                  {exness?.apiKeyIdMasked && <> · key <span className="font-mono">{exness.apiKeyIdMasked}</span></>}
                </p>
              </div>
            </div>
            {exness && <StatusPill c={exness} />}
          </div>

          {!vaultAvailable && (
            <div className="text-xs text-orange-300 rounded-xl p-3 flex gap-2" style={{ background: 'rgba(249,115,22,0.08)', border: '1px solid rgba(249,115,22,0.30)' }}>
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Vault saving is disabled: <b className="font-mono">NEXUS_VAULT_KEY</b> is not set on the server.
                Add it on Render (<span className="font-mono">openssl rand -hex 32</span>) to manage credentials here,
                or keep using <span className="font-mono">EXNESS_*</span> env vars — both modes work.
              </span>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="space-y-1.5">
              <span className={labelCls}>Exness account ID</span>
              <input value={accountId} onChange={(e) => setAccountId(e.target.value)} placeholder="e.g. 123456789" className={inputCls} />
            </label>
            <label className="space-y-1.5">
              <span className={labelCls}>Gateway discovery URL (DNS widget host)</span>
              <input value={discoveryBaseUrl} onChange={(e) => setDiscoveryBaseUrl(e.target.value)} placeholder="https://<gateway-host from API Management>" className={inputCls} />
            </label>
            <label className="space-y-1.5">
              <span className={labelCls}>API key ID {hasSavedSecrets && <span className="text-gray-600 normal-case">(saved: {exness?.apiKeyIdMasked})</span>}</span>
              <input
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={hasSavedSecrets ? 'Leave blank to keep existing' : 'Public API key identifier'}
                className={inputCls}
                autoComplete="off"
              />
            </label>
            <label className="space-y-1.5">
              <span className={labelCls}>Private key (128 hex) — never shown again</span>
              <input
                type="password"
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                placeholder={hasSavedSecrets ? 'Leave blank to keep existing' : 'Paste the Ed25519 private key'}
                className={inputCls}
                autoComplete="off"
              />
            </label>
            <label className="space-y-1.5">
              <span className={labelCls}>Auto-sync interval</span>
              <select value={autoSyncMinutes} onChange={(e) => setAutoSyncMinutes(Number(e.target.value))} className={inputCls}>
                {[5, 15, 30, 60, 240, 1440].map((m) => (
                  <option key={m} value={m} className="bg-black">{m >= 1440 ? 'Daily' : m >= 60 ? `Every ${m / 60}h` : `Every ${m} min`}</option>
                ))}
              </select>
            </label>
            <div className="flex items-end pb-1">
              <button
                onClick={() => setEnabled((v) => !v)}
                className="flex items-center gap-2 text-sm font-bold text-gray-300"
              >
                <span className={`relative w-11 h-6 rounded-full transition-colors ${enabled ? 'bg-[#D4AF37]' : 'bg-gray-800 border border-gray-700'}`}>
                  <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-6' : 'translate-x-1'}`} />
                </span>
                Connection {enabled ? 'enabled' : 'disabled'}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button disabled={busy !== null || !vaultAvailable} onClick={save}
              className="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider disabled:opacity-40 flex items-center gap-1.5"
              style={{ background: GOLD, color: '#000' }}>
              <Save className="w-3.5 h-3.5" /> Save credentials
            </button>
            <button disabled={busy !== null} onClick={test}
              className="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider disabled:opacity-40 flex items-center gap-1.5 border border-[rgba(212,175,55,0.45)]" style={{ color: GOLD }}>
              <Activity className={`w-3.5 h-3.5 ${busy === 'test' ? 'animate-pulse' : ''}`} /> Test connection
            </button>
            <button disabled={busy !== null} onClick={syncNow}
              className="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider disabled:opacity-40 flex items-center gap-1.5 border border-[rgba(34,197,94,0.45)] text-green-400">
              <RefreshCcw className={`w-3.5 h-3.5 ${busy === 'sync' ? 'animate-spin' : ''}`} /> Sync now (90d)
            </button>
            {hasSavedSecrets && (
              <>
                <button disabled={busy !== null} onClick={toggle}
                  className="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider disabled:opacity-40 flex items-center gap-1.5 border border-white/15 text-gray-300">
                  <Power className="w-3.5 h-3.5" /> {exness?.enabled ? 'Disable' : 'Enable'}
                </button>
                <button disabled={busy !== null} onClick={remove}
                  className="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider disabled:opacity-40 flex items-center gap-1.5 border border-[rgba(239,68,68,0.45)] text-red-400">
                  <Trash2 className="w-3.5 h-3.5" /> Delete credentials
                </button>
              </>
            )}
          </div>

          <div className="text-[11px] text-gray-500 font-mono flex flex-wrap gap-x-4 gap-y-1">
            {exness?.lastTestAt && <span>last test: {new Date(exness.lastTestAt).toLocaleString()} ({exness.lastTestStatus})</span>}
            {exness?.lastSyncAt && <span>last sync: {new Date(exness.lastSyncAt).toLocaleString()} ({exness.syncStatus})</span>}
            {exness?.counts && <span>{exness.counts.trades} journal trades · {exness.counts.deals} raw deals</span>}
            {exness?.lastError && <span className="text-red-400">last error: {exness.lastError}</span>}
          </div>

          <p className="text-[11px] text-gray-500 flex gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: GOLD }} />
            Security: use a <b className="text-gray-300">read-only</b> Trading API key (Exness-platform account, not MT4/MT5).
            Secrets are encrypted AES-256-GCM server-side with NEXUS_VAULT_KEY, never returned to the browser, and
            Nexus Pro has no order-placement code at all.
          </p>
        </section>

        {/* Live account panel (balance/positions/sync) */}
        <ExnessSyncPanel key={panelRefresh} onSynced={refresh} />

        {/* ── OTHER CONNECTIONS (status only) ─────────────────────────── */}
        <section className="space-y-3">
          <h2 className="font-black text-white tracking-wide">ALL CONNECTIONS</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {others.map((c) => (
              <div key={c.provider} className="rounded-2xl p-4 space-y-2" style={{ border: '1px solid rgba(212,175,55,0.15)', background: 'rgba(0,0,0,0.45)' }}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-black text-white text-sm">{c.label}</p>
                    <p className="text-[9px] font-bold uppercase tracking-widest text-gray-600">{c.kind} · {c.source ?? 'not set'}</p>
                  </div>
                  <StatusPill c={c} />
                </div>
                <p className="text-[11px] text-gray-500">{c.managedVia}</p>
                <p className="text-[10px] font-mono text-gray-600">{c.envVars.join(' · ')}</p>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-gray-600">
            Status cards reflect server environment presence only (variable names, never values).
            Browser BYO keys in Settings → API &amp; Keys keep working exactly as before.
          </p>
        </section>
      </div>
    </motion.div>
  );
}
