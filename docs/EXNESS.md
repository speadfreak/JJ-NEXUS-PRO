# Exness Trading API Integration — JJ Nexus Pro

Connects Joseph's Exness personal trading account to JJ Nexus Pro, **read-only**:
all trades/pips are tracked through the API, saved accurately into the Journal,
and the Strategy Backtester computes metrics from the real broker data.

## What it does

- **Sync** (manual buttons in Journal/Backtester + auto-sync every
  `EXNESS_AUTO_SYNC_MINUTES`, default 15): discovers the account access point,
  reads API limits, pulls deals history (30d / 90d / full-year windows, chunked
  to the account's history range limit, cursor-paginated), pulls the live
  snapshot (balance/equity/margin/open positions/orders), and optionally
  orders history for SL/TP enrichment.
- **Raw deals** are stored verbatim in `exness_deals` (every type, including
  balance/dividend/swap-fee deals). Re-syncs upsert — never duplicate.
- **Reconstruction**: deals are grouped by `position_id`. Open deals give the
  VWAP entry, close deals the VWAP exit (partial closes handled), net profit =
  close profits + commission fields + position-linked swap/admin fees.
  Still-open positions from the snapshot are journal trades with status `open`.
- **Journal**: reconstructed trades upsert into `trades` with `source='exness'`
  (unique on source+account+position). Your own notes/strategy/grade/timeframe
  edits are preserved across re-syncs; broker fields always refresh.
  `repair-pips` never rewrites Exness rows.
- **Backtester**: a REAL EXNESS DATA section computes win rate, net pips,
  net profit, profit factor, expectancy, max drawdown (pips) and an
  equity-by-trade chart from closed Exness trades only. The old 457-trade
  baseline is labeled **SIMULATED** and excluded from headline metrics unless
  you explicitly toggle it in.

## Pip convention

Pips use the existing app convention (`journal/pipCalculation.ts`), shown in
the UI: **XAUUSD $0.10 = 1 pip**, XAGUSD 0.01, JPY pairs 0.01, indices/crypto
1 point, other FX 0.0001. Profit/commission/swap are the broker's own numbers
in account currency — those are exact regardless of pip convention.

## Setup (one time)

### 1. Create the API key in Exness

1. Log in to your **Exness Personal Area** → **API Management**.
2. Create an API key with **Trading read-only** scope ("view account, position
   and trading data"). Do **not** grant trading/order permissions — Nexus Pro
   never places orders.
3. The Trading API works with **Exness-platform accounts**, **not** standard
   MT4/MT5 accounts. If your account is MT5, create/link an Exness-platform
   account for API tracking.
4. Note the **DNS Gateway host** shown in API Management — that is your
   `EXNESS_DISCOVERY_BASE_URL` (e.g. `https://<gateway-host>`). It is
   account/region specific; never guess it.
5. Save the **private key** (128 hex characters) somewhere safe. It is shown
   once. Anyone holding it + the API key can read your account data.

### 2. Set environment variables on Render

In the Render dashboard → your service → **Environment**, add:

| Variable | Value |
| --- | --- |
| `EXNESS_API_KEY` | Public API key identifier from API Management |
| `EXNESS_PRIVATE_KEY` | 128-hex private key (or PKCS#8 PEM). **Server-only secret.** |
| `EXNESS_ACCOUNT_ID` | Your Exness trading account id (1–10 accounts per key; Nexus tracks one) |
| `EXNESS_DISCOVERY_BASE_URL` | DNS Gateway host from API Management, with `https://` |
| `NEXUS_ADMIN_TOKEN` | A long random string you invent — gates every `/api/exness/*` and `/api/connections/*` endpoint |
| `NEXUS_VAULT_KEY` | Vault encryption key for credentials saved in the UI. Generate: `openssl rand -hex 32` |
| `EXNESS_AUTO_SYNC_MINUTES` | Optional, default `15` |

Generate the admin token with e.g.
`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

Redeploy. The build runs `drizzle-kit push`, which creates the new tables/
columns additively (`exness_deals`, `exness_sync_state`, broker columns on
`trades`).

### Two credential modes: vault vs env

- **Vault mode (recommended):** set `NEXUS_VAULT_KEY` + `NEXUS_ADMIN_TOKEN` on
  Render, then manage everything from **API Connections** (`/api-connections`,
  also linked from Settings → API & Keys): account ID, Gateway URL, API key,
  private key, enabled toggle, auto-sync interval, Test / Sync / Delete.
  Secrets are encrypted AES-256-GCM in the `api_connections` table and are
  never returned to the browser (only masked identifiers). Blank secret
  fields on save keep the existing values.
- **Env mode:** set the `EXNESS_*` variables directly on Render. Works with
  no vault key; the UI then shows status but cannot edit credentials.
- Resolution order: enabled vault connection first, then env vars. A disabled
  vault connection blocks sync/auto-sync (it does not silently fall back).

### 3. Unlock in the app

Open **Journal** or **Strategy Backtester**, paste your `NEXUS_ADMIN_TOKEN`
into the Exness panel (stored in `sessionStorage` for that browser session
only), then hit **Sync 90d** (or Full 1y for the first import). Auto-sync then
keeps it fresh every 15 minutes.

## Security model

- The rest of the Nexus API historically had no auth. Real account data is
  different: **every `/api/exness/*` endpoint requires the
  `x-nexus-admin-token` header and fails closed (503) when
  `NEXUS_ADMIN_TOKEN` is unset.** Auto-sync also refuses to run without it.
- The Exness private key lives **only** in server env vars. It is never sent
  to the browser, never logged, and must never be committed to this repo.
- Requests are Ed25519-signed per the official spec (`EXN-*` headers,
  `sign_version 1`, body hash, path+query exactly as sent). Account ids are
  masked to the last 4 digits in every API response/UI.
- HTTP 429 from Exness is surfaced honestly, never retried in a storm.
  Manual sync is rate-limited (30s) and concurrent syncs share one run.

## History limits & honesty notes

- Deal history is bounded by your account's API limits (history age/range,
  read from `/v1/configuration/accounts/{id}/limits` at sync time; defaults
  365d age / 31d range if absent). Sync windows are chunked to fit.
- Open positions are not in deals history — they come from the snapshot, so a
  position opened before the sync window still appears, and completes when it
  closes (reconstruction runs over **all** stored deals, not just the window).
- Balance/dividend/Exness-dollar deals are stored raw but never become journal
  trades — deposits are not performance.
- If Exness is unreachable or unconfigured, the panel says so plainly with the
  missing variable names. There are no fake "connected" states.

## API reference

Official docs: https://www.exness-api.com (Trading API, request signing,
code examples). Endpoints used (all GET, read-only):

- `GET /v1/trading/access-point?account_id=…` (discovery, on Gateway host)
- `GET /v1/configuration/accounts/{id}/account`
- `GET /v1/configuration/accounts/{id}/limits`
- `GET /v1/trading/accounts/{id}/snapshot`
- `GET /v1/history/accounts/{id}/deals?from&to&limit=200` (+ cursor)
- `GET /v1/history/accounts/{id}/orders` (optional SL/TP enrichment)

Nexus endpoints (admin-token gated): `GET /api/connections`,
`PUT /api/connections/exness`, `POST /api/connections/exness/test`,
`POST /api/connections/exness/toggle`, `DELETE /api/connections/exness`,
`GET /api/exness/status`,
`GET /api/exness/account`, `POST /api/exness/sync {days}`,
`GET /api/exness/trades`.
