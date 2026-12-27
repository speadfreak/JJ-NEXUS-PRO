/**
 * Exness Trading API integration (READ-ONLY).
 *
 * Connects Joseph's Exness personal trading account (Exness-platform
 * accounts only — not standard MT4/MT5) to JJ Nexus Pro:
 *   - Ed25519-signed requests (EXN-* headers), private key server-only
 *   - Access-point discovery via the DNS Gateway host (env-configured)
 *   - Deals history + snapshot import into Postgres (raw deals preserved)
 *   - Position reconstruction -> journal trades (source='exness')
 *
 * No order-placement endpoints are used anywhere. Nothing here can trade.
 * Docs: docs/EXNESS.md. API reference: https://www.exness-api.com
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign as cryptoSign,
  timingSafeEqual,
  type KeyObject,
} from "node:crypto";
import { getPipSize } from "../routes/journal/pipCalculation";
import { decryptSecret, getVaultKey, isVaultAvailable } from "./vault";

// ─── Config ──────────────────────────────────────────────────────────────────

export interface ExnessConfig {
  apiKey: string;
  privateKey: string;
  accountId: string;
  discoveryBaseUrl: string;
  autoSyncMinutes: number;
}

const REQUIRED_VARS = [
  "EXNESS_API_KEY",
  "EXNESS_PRIVATE_KEY",
  "EXNESS_ACCOUNT_ID",
  "EXNESS_DISCOVERY_BASE_URL",
] as const;

export function exnessMissingVars(env: NodeJS.ProcessEnv = process.env): string[] {
  return REQUIRED_VARS.filter((name) => !env[name]?.trim());
}

export function isExnessConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return exnessMissingVars(env).length === 0;
}

export function getExnessConfig(env: NodeJS.ProcessEnv = process.env): ExnessConfig {
  const missing = exnessMissingVars(env);
  if (missing.length > 0) {
    throw new ExnessError(
      `Exness is not configured. Missing environment variables: ${missing.join(", ")}`,
      "NOT_CONFIGURED",
    );
  }
  const minutes = Number(env.EXNESS_AUTO_SYNC_MINUTES);
  return {
    apiKey: env.EXNESS_API_KEY!.trim(),
    // PEM keys pasted into env UIs often arrive with literal \n escapes.
    privateKey: env.EXNESS_PRIVATE_KEY!.trim().replace(/\\n/g, "\n"),
    accountId: env.EXNESS_ACCOUNT_ID!.trim(),
    discoveryBaseUrl: env.EXNESS_DISCOVERY_BASE_URL!.trim().replace(/\/+$/, ""),
    autoSyncMinutes: Number.isFinite(minutes) && minutes > 0 ? minutes : 15,
  };
}


export interface ResolvedExnessConfig {
  config: ExnessConfig;
  source: "vault" | "env";
  enabled: boolean;
}

/**
 * Config resolution order: encrypted vault (api_connections, when enabled
 * and decryptable) first, then environment variables. Returns null when
 * neither is usable. Secrets never leave the server.
 */
export async function resolveExnessConfig(
  options: { ignoreEnabled?: boolean } = {},
): Promise<ResolvedExnessConfig | null> {
  try {
    const { db, apiConnections } = await loadDb();
    const { eq } = await import("drizzle-orm");
    const [row] = await db
      .select()
      .from(apiConnections)
      .where(eq(apiConnections.provider, "exness"))
      .limit(1);
    const vaultKey = getVaultKey();
    if (row?.encryptedPayload && vaultKey && row.accountId && row.discoveryBaseUrl) {
      if (row.enabled || options.ignoreEnabled) {
        const secrets = JSON.parse(decryptSecret(row.encryptedPayload, vaultKey));
        if (secrets?.apiKey && secrets?.privateKey) {
          return {
            source: "vault",
            enabled: row.enabled,
            config: {
              apiKey: String(secrets.apiKey),
              privateKey: String(secrets.privateKey).replace(/\\n/g, "\n"),
              accountId: row.accountId,
              discoveryBaseUrl: row.discoveryBaseUrl.replace(/\/+$/, ""),
              autoSyncMinutes: row.autoSyncMinutes || 15,
            },
          };
        }
      } else if (!options.ignoreEnabled) {
        // Vault connection exists but is disabled: do not silently fall
        // back to env — disabled means disabled.
        return null;
      }
    }
  } catch {
    // DB/vault unavailable: fall through to env mode.
  }
  if (isExnessConfigured()) {
    return { source: "env", enabled: true, config: getExnessConfig() };
  }
  return null;
}

/** Mask an account id for display: only the last 4 characters survive. */
export function maskAccountId(accountId: string): string {
  if (!accountId) return "";
  return accountId.length <= 4 ? "••••" : `••••${accountId.slice(-4)}`;
}

// ─── Errors ──────────────────────────────────────────────────────────────────

export class ExnessError extends Error {
  code: string;
  status?: number;
  constructor(message: string, code = "EXNESS_ERROR", status?: number) {
    super(message);
    this.name = "ExnessError";
    this.code = code;
    this.status = status;
  }
}

// ─── Signing (pure, unit-tested) ─────────────────────────────────────────────

/**
 * Load an Ed25519 signing key from either:
 *   - 128 hex chars (32-byte seed + 32-byte public key, Exness format)
 *   - 64 hex chars (seed only)
 *   - unencrypted PKCS#8 PEM
 * For the 128-hex form the public half is verified against the seed.
 */
export function loadSigningKey(text: string): KeyObject {
  const input = String(text || "").trim();
  let key: KeyObject;
  if (input.includes("BEGIN")) {
    key = createPrivateKey(input);
  } else {
    const hex = input.replace(/\s+/g, "");
    if (!/^[0-9a-fA-F]+$/.test(hex) || (hex.length !== 128 && hex.length !== 64)) {
      throw new ExnessError(
        "EXNESS_PRIVATE_KEY must be 128 hex characters or a PKCS#8 PEM Ed25519 key",
        "BAD_PRIVATE_KEY",
      );
    }
    const raw = Buffer.from(hex, "hex");
    // RFC 8410 PKCS#8 DER wrapper for a 32-byte Ed25519 seed.
    key = createPrivateKey({
      key: Buffer.concat([
        Buffer.from("302e020100300506032b657004220420", "hex"),
        raw.subarray(0, 32),
      ]),
      format: "der",
      type: "pkcs8",
    });
    if (hex.length === 128) {
      const expectedPublic = raw.subarray(32, 64);
      const spki = createPublicKey(key).export({ format: "der", type: "spki" });
      const actualPublic = spki.subarray(spki.length - 32);
      if (!timingSafeEqual(Buffer.from(expectedPublic), Buffer.from(actualPublic))) {
        throw new ExnessError(
          "EXNESS_PRIVATE_KEY public half does not match the seed — key is corrupted or mismatched",
          "BAD_PRIVATE_KEY",
        );
      }
    }
  }
  if (key.asymmetricKeyType !== "ed25519") {
    throw new ExnessError("Expected an Ed25519 private key", "BAD_PRIVATE_KEY");
  }
  return key;
}

export interface SignedHeadersInput {
  apiKey: string;
  privateKey: KeyObject;
  method: string;
  /** Path including query string, exactly as sent. */
  path: string;
  body?: string | Buffer;
  timestamp?: number;
  idempotencyKey?: string;
}

/** Build the six EXN-* signing headers for one request. */
export function buildSignedHeaders(input: SignedHeadersInput): Record<string, string> {
  const timestamp = input.timestamp ?? Date.now();
  const idempotencyKey = input.idempotencyKey ?? "";
  const bodyBytes =
    input.body == null
      ? Buffer.alloc(0)
      : Buffer.isBuffer(input.body)
        ? input.body
        : Buffer.from(input.body, "utf8");
  const payload = Buffer.from(
    JSON.stringify({
      api_key: input.apiKey,
      idempotency_key: idempotencyKey,
      timestamp,
      sign_version: 1,
      method: input.method.toUpperCase(),
      path: input.path,
      body_hash: createHash("sha256").update(bodyBytes).digest("base64url"),
    }),
    "utf8",
  );
  return {
    "EXN-API-KEY": input.apiKey,
    "EXN-IDEMPOTENCY-KEY": idempotencyKey,
    "EXN-TIMESTAMP": String(timestamp),
    "EXN-SIGN-VERSION": "1",
    "EXN-DATA": payload.toString("base64url"),
    "EXN-SIGN": cryptoSign(null, payload, input.privateKey).toString("base64url"),
  };
}

// ─── API shapes (decimal strings, parsed defensively) ───────────────────────

export interface ExnessDeal {
  deal_id: string;
  order_id?: string | null;
  position_id?: string | null;
  type: string;
  direction?: string | null;
  instrument?: string | null;
  volume?: string | number | null;
  price?: string | number | null;
  profit?: { amount?: string | number; currency?: string } | string | number | null;
  commission?: string | number | null;
  create_time?: string | null;
  [key: string]: unknown;
}

export interface ExnessDealItem {
  event_time?: string | null;
  deal: ExnessDeal;
}

export interface ExnessPosition {
  position_id: string;
  direction?: string | null;
  instrument?: string | null;
  initial_volume?: string | number | null;
  volume?: string | number | null;
  open_price?: string | number | null;
  state?: string | null;
  margin_rate?: string | number | null;
  create_time?: string | null;
  commission?: string | number | null;
  swap?: string | number | null;
  stop_loss_price?: string | number | null;
  take_profit_price?: string | number | null;
  [key: string]: unknown;
}

export interface ExnessOrder {
  order_id: string;
  order_type?: string | null;
  state?: string | null;
  direction?: string | null;
  instrument?: string | null;
  price?: string | number | null;
  volume?: string | number | null;
  stop_loss_price?: string | number | null;
  take_profit_price?: string | number | null;
  create_time?: string | null;
  [key: string]: unknown;
}

export interface ExnessSnapshot {
  orders: ExnessOrder[];
  positions: ExnessPosition[];
  account_state: {
    balance?: string | number | null;
    equity?: string | number | null;
    used_margin?: string | number | null;
    [key: string]: unknown;
  };
}

export function num(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === "object") {
    const amount = (value as { amount?: unknown }).amount;
    return amount == null ? 0 : num(amount);
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function profitCurrency(deal: ExnessDeal): string | null {
  if (deal.profit && typeof deal.profit === "object") {
    return deal.profit.currency ? String(deal.profit.currency) : null;
  }
  return null;
}

/**
 * Parse history age/range from the limits payload.
 * Limits are PER-OPERATION (limits.rest.endpoints[].limits), so the deals
 * operation's own values win; otherwise fall back to the smallest values
 * seen anywhere (conservative — never request a window Exness rejects with
 * REQUEST_INVALID_TIME_RANGE).
 */
export function parseHistoryLimits(limits: unknown): { ageDays: number; rangeDays: number } {
  const ages: number[] = [];
  const ranges: number[] = [];
  let dealsAge: number | null = null;
  let dealsRange: number | null = null;

  const readPair = (node: any): { age: number | null; range: number | null } => {
    if (!node || typeof node !== "object") return { age: null, range: null };
    const age = Number(node.history_age_days);
    const range = Number(node.history_range_days);
    return {
      age: Number.isFinite(age) && age > 0 ? Math.floor(age) : null,
      range: Number.isFinite(range) && range > 0 ? Math.floor(range) : null,
    };
  };

  const walk = (node: unknown): void => {
    if (node == null || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const obj = node as Record<string, any>;
    const { age, range } = readPair(obj);
    if (age) ages.push(age);
    if (range) ranges.push(range);
    // Operation entry: { path/method..., limits: { history_age_days, history_range_days } }
    const pathHint = String(obj.path ?? obj.operation ?? obj.name ?? "");
    if (pathHint.includes("/deals") && obj.limits) {
      const pair = readPair(obj.limits);
      if (pair.age) dealsAge = pair.age;
      if (pair.range) dealsRange = pair.range;
    }
    Object.values(obj).forEach(walk);
  };
  walk(limits);

  const ageDays = dealsAge ?? (ages.length ? Math.min(...ages) : 365);
  const rangeDays = dealsRange ?? (ranges.length ? Math.min(...ranges) : 31);
  return {
    ageDays: Math.min(Math.max(ageDays, 1), 3650),
    rangeDays: Math.min(Math.max(rangeDays, 1), 366),
  };
}

/** RFC3339 UTC without fractional seconds, matching Exness examples. */
export function rfc3339(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

// ─── Client ──────────────────────────────────────────────────────────────────

export class ExnessClient {
  private config: ExnessConfig;
  private signingKey: KeyObject;
  private accessPoint: string | null = null;

  constructor(config: ExnessConfig = getExnessConfig()) {
    this.config = config;
    this.signingKey = loadSigningKey(config.privateKey);
  }

  get accountId(): string {
    return this.config.accountId;
  }

  private async signedGet(baseUrl: string, path: string): Promise<any> {
    const headers = buildSignedHeaders({
      apiKey: this.config.apiKey,
      privateKey: this.signingKey,
      method: "GET",
      path,
    });
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method: "GET",
        headers: { ...headers, "User-Agent": "JJ-Nexus-Pro/1.0", Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
    } catch (err: any) {
      throw new ExnessError(
        `Exness request failed (${path.split("?")[0]}): ${err?.message || "network error"}`,
        "NETWORK_ERROR",
      );
    }
    const text = await response.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!response.ok) {
      const code = json?.code ? String(json.code) : `HTTP_${response.status}`;
      const message =
        json?.error_message || json?.description || `Exness API error (HTTP ${response.status})`;
      // 429 is explicitly non-retryable automatically — surface it honestly.
      throw new ExnessError(String(message), code, response.status);
    }
    return json;
  }

  /** Resolve (and cache) the account access point via the DNS Gateway. */
  async discoverAccessPoint(force = false): Promise<string> {
    if (this.accessPoint && !force) return this.accessPoint;
    const path = `/v1/trading/access-point?account_id=${encodeURIComponent(this.config.accountId)}`;
    const json = await this.signedGet(this.config.discoveryBaseUrl, path);
    const accessPoint = json?.access_point;
    if (!accessPoint || typeof accessPoint !== "string") {
      throw new ExnessError("Exness discovery returned no access_point", "DISCOVERY_FAILED");
    }
    this.accessPoint = accessPoint.replace(/\/+$/, "");
    return this.accessPoint;
  }

  private async accountGet(path: string): Promise<any> {
    const base = await this.discoverAccessPoint();
    return this.signedGet(base, path);
  }

  async getAccount(): Promise<any> {
    return this.accountGet(
      `/v1/configuration/accounts/${encodeURIComponent(this.config.accountId)}/account`,
    );
  }

  async getLimits(): Promise<{ raw: any; ageDays: number; rangeDays: number }> {
    const raw = await this.accountGet(
      `/v1/configuration/accounts/${encodeURIComponent(this.config.accountId)}/limits`,
    );
    return { raw, ...parseHistoryLimits(raw) };
  }

  async getSnapshot(): Promise<ExnessSnapshot> {
    const json = await this.accountGet(
      `/v1/trading/accounts/${encodeURIComponent(this.config.accountId)}/snapshot`,
    );
    return {
      orders: Array.isArray(json?.orders) ? json.orders : [],
      positions: Array.isArray(json?.positions) ? json.positions : [],
      account_state: json?.account_state ?? {},
    };
  }

  /**
   * Fetch deals for [from, to], chunking into history-range windows and
   * following cursor pagination inside each window. Ascending event_time.
   */
  async getDeals(from: Date, to: Date, rangeDays: number): Promise<ExnessDealItem[]> {
    const items: ExnessDealItem[] = [];
    const windowMs = Math.max(60 * 60 * 1000, Math.max(1, rangeDays) * 24 * 60 * 60 * 1000 - 60 * 60 * 1000); // stay strictly inside history_range_days
    let cursorFrom = from.getTime();
    const end = to.getTime();
    while (cursorFrom < end) {
      const windowTo = Math.min(cursorFrom + windowMs, end);
      let cursor: string | null = null;
      // Cursor pages within one window; hard cap prevents infinite loops.
      for (let page = 0; page < 500; page++) {
        const params = new URLSearchParams();
        if (cursor) {
          params.set("cursor", cursor);
        } else {
          params.set("from", rfc3339(new Date(cursorFrom)));
          params.set("to", rfc3339(new Date(windowTo)));
        }
        params.set("limit", "200");
        const path = `/v1/history/accounts/${encodeURIComponent(this.config.accountId)}/deals?${params.toString()}`;
        const json = await this.accountGet(path);
        const pageItems: ExnessDealItem[] = Array.isArray(json?.items) ? json.items : [];
        items.push(...pageItems);
        cursor = json?.has_more && json?.next_cursor ? String(json.next_cursor) : null;
        if (!cursor) break;
      }
      cursorFrom = windowTo;
    }
    return items;
  }

  /** Orders history — optional enrichment (SL/TP). Never throws fatally. */
  async getOrdersHistory(from: Date, to: Date, rangeDays: number): Promise<any[]> {
    const items: any[] = [];
    const windowMs = Math.max(60 * 60 * 1000, Math.max(1, rangeDays) * 24 * 60 * 60 * 1000 - 60 * 60 * 1000); // stay strictly inside history_range_days
    let cursorFrom = from.getTime();
    const end = to.getTime();
    while (cursorFrom < end) {
      const windowTo = Math.min(cursorFrom + windowMs, end);
      let cursor: string | null = null;
      for (let page = 0; page < 200; page++) {
        const params = new URLSearchParams();
        if (cursor) params.set("cursor", cursor);
        else {
          params.set("from", rfc3339(new Date(cursorFrom)));
          params.set("to", rfc3339(new Date(windowTo)));
        }
        params.set("limit", "200");
        const path = `/v1/history/accounts/${encodeURIComponent(this.config.accountId)}/orders?${params.toString()}`;
        const json = await this.accountGet(path);
        const pageItems = Array.isArray(json?.items) ? json.items : [];
        items.push(...pageItems);
        cursor = json?.has_more && json?.next_cursor ? String(json.next_cursor) : null;
        if (!cursor) break;
      }
      cursorFrom = windowTo;
    }
    return items;
  }
}

// ─── Reconstruction (pure, unit-tested) ──────────────────────────────────────

export interface ReconstructedTrade {
  positionId: string;
  pair: string;
  direction: "buy" | "sell";
  entryPrice: number;
  exitPrice: number | null;
  lotSize: number;
  closedVolume: number;
  status: "open" | "closed";
  result: "win" | "loss" | "be" | null;
  pips: number | null;
  profit: number;
  commission: number;
  swap: number;
  currency: string | null;
  stopLoss: number;
  takeProfit: number;
  openedAt: Date | null;
  closedAt: Date | null;
  durationMinutes: number | null;
  session: string | null;
}

export function sessionFromUtcHour(hour: number): string {
  if (hour >= 13 && hour < 21) return "NY Session";
  if (hour >= 7 && hour < 13) return "London Session";
  return "Asian Session";
}

function dealTime(item: ExnessDealItem): Date | null {
  const raw = item.event_time || item.deal?.create_time;
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function vwap(deals: ExnessDeal[]): { price: number; volume: number } {
  let volume = 0;
  let weighted = 0;
  for (const deal of deals) {
    const v = Math.abs(num(deal.volume));
    const p = num(deal.price);
    if (v > 0 && p > 0) {
      volume += v;
      weighted += v * p;
    }
  }
  return { price: volume > 0 ? weighted / volume : 0, volume };
}

const FEE_TYPES = new Set(["swap_fee", "admin_fee"]);

/**
 * Reconstruct journal trades from raw deals (+ optional snapshot for
 * still-open positions and SL/TP enrichment from orders history).
 *
 * - open deals -> VWAP entry; close deals -> VWAP exit (partials handled)
 * - net profit = close-deal profits + commission fields + position-linked
 *   swap_fee/admin_fee deal profits
 * - balance/dividend/exness_dollar/null_compensation deals never become
 *   journal trades (they are stored raw only)
 * - pips use the app convention (journal/pipCalculation.ts): XAU 0.10,
 *   XAG 0.01, JPY 0.01, indices/crypto 1, FX 0.0001
 */
export function reconstructTrades(
  items: ExnessDealItem[],
  snapshot?: ExnessSnapshot | null,
  ordersHistory?: any[] | null,
): ReconstructedTrade[] {
  // SL/TP by order_id from orders history (loose parsing, optional).
  const slTpByOrder = new Map<string, { sl: number; tp: number }>();
  for (const entry of ordersHistory ?? []) {
    const order = entry?.order ?? entry;
    const orderId = order?.order_id ? String(order.order_id) : null;
    if (!orderId) continue;
    const sl = num(order.stop_loss_price ?? order.stop_loss ?? order.sl);
    const tp = num(order.take_profit_price ?? order.take_profit ?? order.tp);
    if (sl > 0 || tp > 0) slTpByOrder.set(orderId, { sl, tp });
  }
  // SL/TP from live snapshot orders, keyed by instrument as a fallback.
  const snapshotPositions = new Map<string, ExnessPosition>();
  for (const position of snapshot?.positions ?? []) {
    if (position.position_id) snapshotPositions.set(String(position.position_id), position);
  }

  interface Group {
    opens: ExnessDealItem[];
    closes: ExnessDealItem[];
    fees: ExnessDealItem[];
  }
  const groups = new Map<string, Group>();
  for (const item of items) {
    const deal = item.deal;
    if (!deal || !deal.position_id) continue;
    const type = String(deal.type || "").toLowerCase();
    if (type !== "open" && type !== "close" && !FEE_TYPES.has(type)) continue;
    const key = String(deal.position_id);
    if (!groups.has(key)) groups.set(key, { opens: [], closes: [], fees: [] });
    const group = groups.get(key)!;
    if (type === "open") group.opens.push(item);
    else if (type === "close") group.closes.push(item);
    else group.fees.push(item);
  }
  // Still-open positions may have no deals inside the synced window.
  for (const positionId of snapshotPositions.keys()) {
    if (!groups.has(positionId)) groups.set(positionId, { opens: [], closes: [], fees: [] });
  }

  const trades: ReconstructedTrade[] = [];
  for (const [positionId, group] of groups) {
    const snapshotPosition = snapshotPositions.get(positionId);
    const firstDeal =
      group.opens[0]?.deal ?? group.closes[0]?.deal ?? group.fees[0]?.deal ?? null;
    const pair = String(
      firstDeal?.instrument ?? snapshotPosition?.instrument ?? "",
    ).toUpperCase();
    if (!pair) continue;
    const rawDirection = String(
      group.opens[0]?.deal.direction ??
        snapshotPosition?.direction ??
        firstDeal?.direction ??
        "buy",
    ).toLowerCase();
    const direction: "buy" | "sell" = rawDirection === "sell" ? "sell" : "buy";

    const entry = vwap(group.opens.map((i) => i.deal));
    const exit = vwap(group.closes.map((i) => i.deal));
    const entryPrice =
      entry.price > 0 ? entry.price : num(snapshotPosition?.open_price);
    if (entryPrice <= 0) continue;
    const lotSize =
      entry.volume > 0
        ? entry.volume
        : num(snapshotPosition?.initial_volume) || num(snapshotPosition?.volume);
    const closedVolume = exit.volume;
    const isOpen = Boolean(snapshotPosition) || closedVolume < lotSize - 1e-9;
    const status: "open" | "closed" = isOpen && closedVolume < lotSize - 1e-9 ? "open" : snapshotPosition ? "open" : "closed";

    let commission = 0;
    let swap = 0;
    let profit = 0;
    let currency: string | null = null;
    for (const item of [...group.opens, ...group.closes]) {
      commission += num(item.deal.commission);
      currency = currency ?? profitCurrency(item.deal);
    }
    for (const item of group.closes) profit += num(item.deal.profit);
    for (const item of group.fees) {
      const feeProfit = num(item.deal.profit);
      if (String(item.deal.type).toLowerCase() === "swap_fee") swap += feeProfit;
      else commission += feeProfit;
      currency = currency ?? profitCurrency(item.deal);
    }
    if (snapshotPosition) {
      commission += num(snapshotPosition.commission);
      swap += num(snapshotPosition.swap);
    }
    const netProfit = profit + commission + swap;

    const openTimes = group.opens.map(dealTime).filter(Boolean) as Date[];
    const closeTimes = group.closes.map(dealTime).filter(Boolean) as Date[];
    const openedAt =
      openTimes.length > 0
        ? new Date(Math.min(...openTimes.map((d) => d.getTime())))
        : snapshotPosition?.create_time
          ? new Date(snapshotPosition.create_time)
          : null;
    const closedAt =
      status === "closed" && closeTimes.length > 0
        ? new Date(Math.max(...closeTimes.map((d) => d.getTime())))
        : null;

    const exitPrice = exit.price > 0 ? exit.price : null;
    let pips: number | null = null;
    if (exitPrice != null) {
      const signedMove = direction === "sell" ? entryPrice - exitPrice : exitPrice - entryPrice;
      pips = signedMove / getPipSize(pair);
    }

    let stopLoss = num(snapshotPosition?.stop_loss_price);
    let takeProfit = num(snapshotPosition?.take_profit_price);
    for (const item of group.opens) {
      const orderId = item.deal.order_id ? String(item.deal.order_id) : null;
      const found = orderId ? slTpByOrder.get(orderId) : undefined;
      if (found) {
        if (stopLoss <= 0) stopLoss = found.sl;
        if (takeProfit <= 0) takeProfit = found.tp;
      }
    }

    const epsilon = 0.005;
    const result: ReconstructedTrade["result"] =
      status === "open" && closedVolume === 0
        ? null
        : netProfit > epsilon
          ? "win"
          : netProfit < -epsilon
            ? "loss"
            : "be";

    trades.push({
      positionId,
      pair,
      direction,
      entryPrice,
      exitPrice,
      lotSize,
      closedVolume,
      status,
      result,
      pips: pips == null ? null : Math.round(pips * 100) / 100,
      profit: Math.round(netProfit * 100) / 100,
      commission: Math.round(commission * 100) / 100,
      swap: Math.round(swap * 100) / 100,
      currency,
      stopLoss,
      takeProfit,
      openedAt: openedAt && !Number.isNaN(openedAt.getTime()) ? openedAt : null,
      closedAt,
      durationMinutes:
        openedAt && closedAt
          ? Math.round((closedAt.getTime() - openedAt.getTime()) / 60000)
          : null,
      session: openedAt ? sessionFromUtcHour(openedAt.getUTCHours()) : null,
    });
  }

  trades.sort((a, b) => {
    const at = (a.closedAt ?? a.openedAt)?.getTime() ?? 0;
    const bt = (b.closedAt ?? b.openedAt)?.getTime() ?? 0;
    return at - bt;
  });
  return trades;
}

// ─── Sync ────────────────────────────────────────────────────────────────────

export interface ExnessSyncResult {
  accountIdMasked: string;
  days: number;
  dealsFetched: number;
  dealsImported: number;
  tradesImported: number;
  openPositions: number;
  balance: number | null;
  equity: number | null;
  usedMargin: number | null;
  lastDealTime: string | null;
  syncedAt: string;
}

let syncInFlight: Promise<ExnessSyncResult> | null = null;
export function isSyncInFlight(): boolean {
  return syncInFlight !== null;
}

async function loadDb() {
  // Lazy import: @workspace/db throws without DATABASE_URL, and the pure
  // signing/reconstruction helpers above must stay importable in tests.
  return import("@workspace/db");
}

function dec(value: number | null | undefined, scale = 8): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  return value.toFixed(scale);
}

/**
 * Full sync: discovery -> limits -> deals window -> raw upsert ->
 * reconstruction -> journal upsert -> sync-state update.
 * Concurrent calls share one in-flight promise (no double syncs).
 */
export function syncExnessTrades(options: { days?: number } = {}): Promise<ExnessSyncResult> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = doSync(options).finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

async function doSync(options: { days?: number }): Promise<ExnessSyncResult> {
  const resolved = await resolveExnessConfig();
  if (!resolved) {
    throw new ExnessError(
      "Exness is not configured (no enabled vault connection, env vars incomplete) or the connection is disabled",
      "NOT_CONFIGURED",
    );
  }
  const config = resolved.config;
  const client = new ExnessClient(config);
  const { db, trades, exnessDeals, exnessSyncState } = await loadDb();
  const { eq, and } = await import("drizzle-orm");

  const requestedDays = Math.min(Math.max(Math.floor(options.days ?? 90), 1), 730);
  const syncedAt = new Date();

  try {
    const accessPoint = await client.discoverAccessPoint();
    const limits = await client.getLimits().catch(() => ({ raw: null, ageDays: 365, rangeDays: 31 }));
    const days = Math.min(requestedDays, limits.ageDays);
    // End 2 minutes in the past (server clock skew) and start 1 hour inside
    // the history-age boundary so Exness never rejects the range.
    const to = new Date(Date.now() - 2 * 60 * 1000);
    const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000 + 60 * 60 * 1000);

    const [dealItems, snapshot] = await Promise.all([
      client.getDeals(from, to, limits.rangeDays),
      client.getSnapshot(),
    ]);
    // Orders history is enrichment only — failure must not fail the sync.
    const ordersHistory = await client
      .getOrdersHistory(from, to, limits.rangeDays)
      .catch(() => [] as any[]);

    // 1) Raw deals upsert (every deal type, including balance/dividend).
    let dealsImported = 0;
    let lastDealTime: Date | null = null;
    for (const item of dealItems) {
      const deal = item.deal;
      if (!deal?.deal_id) continue;
      const eventTime = dealTime(item);
      if (eventTime && (!lastDealTime || eventTime > lastDealTime)) lastDealTime = eventTime;
      const values = {
        accountId: config.accountId,
        dealId: String(deal.deal_id),
        positionId: deal.position_id ? String(deal.position_id) : null,
        orderId: deal.order_id ? String(deal.order_id) : null,
        type: String(deal.type || "unknown"),
        direction: deal.direction ? String(deal.direction) : null,
        instrument: deal.instrument ? String(deal.instrument).toUpperCase() : null,
        volume: dec(deal.volume == null ? null : num(deal.volume)),
        price: dec(deal.price == null ? null : num(deal.price)),
        profit: dec(deal.profit == null ? null : num(deal.profit), 2),
        currency: profitCurrency(deal),
        commission: dec(deal.commission == null ? null : num(deal.commission), 2),
        eventTime,
        raw: item as unknown as Record<string, unknown>,
        updatedAt: syncedAt,
      };
      await db
        .insert(exnessDeals)
        .values(values)
        .onConflictDoUpdate({
          target: [exnessDeals.accountId, exnessDeals.dealId],
          set: { ...values, updatedAt: syncedAt },
        });
      dealsImported++;
    }

    // 2) Reconstruct from ALL stored deals for this account (not just this
    //    window) so positions opened before the window still complete.
    const stored = await db
      .select()
      .from(exnessDeals)
      .where(eq(exnessDeals.accountId, config.accountId));
    const allItems: ExnessDealItem[] = stored.map((row: any) => {
      const raw = row.raw as ExnessDealItem;
      return raw?.deal ? raw : { event_time: row.eventTime?.toISOString() ?? null, deal: raw as unknown as ExnessDeal };
    });
    const reconstructed = reconstructTrades(allItems, snapshot, ordersHistory);

    // 3) Journal upsert. Broker fields update; Joseph's own notes,
    //    strategy, grade and timeframe are preserved on conflict.
    let tradesImported = 0;
    for (const trade of reconstructed) {
      const brokerFields = {
        pair: trade.pair,
        direction: trade.direction,
        entryPrice: dec(trade.entryPrice) ?? "0",
        stopLoss: dec(trade.stopLoss) ?? "0",
        takeProfit: dec(trade.takeProfit) ?? "0",
        actualExit: dec(trade.exitPrice),
        lotSize: dec(trade.lotSize),
        result: trade.result,
        pips: dec(trade.pips, 2),
        status: trade.status,
        session: trade.session,
        source: "exness",
        externalId: trade.positionId,
        externalAccountId: config.accountId,
        profit: dec(trade.profit, 2),
        commission: dec(trade.commission, 2),
        swap: dec(trade.swap, 2),
        currency: trade.currency,
        openedAt: trade.openedAt,
        closedAt: trade.closedAt,
      };
      await db
        .insert(trades)
        .values({
          ...brokerFields,
          strategy: "Exness",
          notes: null,
          grade: null,
          timeframe: null,
          riskReward: null,
        })
        .onConflictDoUpdate({
          target: [trades.source, trades.externalAccountId, trades.externalId],
          set: brokerFields,
        });
      tradesImported++;
    }

    // 4) Sync state.
    const stateValues = {
      accountId: config.accountId,
      accessPoint,
      lastSyncAt: syncedAt,
      lastDealTime,
      status: "ok",
      lastError: null,
      dealsImported,
      tradesImported,
      updatedAt: syncedAt,
    };
    await db
      .insert(exnessSyncState)
      .values(stateValues)
      .onConflictDoUpdate({ target: exnessSyncState.accountId, set: stateValues });

    void and; // (kept for future scoped queries; avoids unused import churn)
    return {
      accountIdMasked: maskAccountId(config.accountId),
      days,
      dealsFetched: dealItems.length,
      dealsImported,
      tradesImported,
      openPositions: snapshot.positions.length,
      balance: snapshot.account_state.balance == null ? null : num(snapshot.account_state.balance),
      equity: snapshot.account_state.equity == null ? null : num(snapshot.account_state.equity),
      usedMargin:
        snapshot.account_state.used_margin == null ? null : num(snapshot.account_state.used_margin),
      lastDealTime: lastDealTime?.toISOString() ?? null,
      syncedAt: syncedAt.toISOString(),
    };
  } catch (err: any) {
    // Record the failure honestly, then rethrow for the caller to surface.
    try {
      const failure = {
        accountId: config.accountId,
        status: "error",
        lastError: String(err?.message || err).slice(0, 500),
        lastSyncAt: syncedAt,
        updatedAt: syncedAt,
      };
      await db
        .insert(exnessSyncState)
        .values(failure)
        .onConflictDoUpdate({ target: exnessSyncState.accountId, set: failure });
    } catch {
      /* state write is best-effort; original error matters more */
    }
    throw err instanceof ExnessError
      ? err
      : new ExnessError(String(err?.message || err), "SYNC_FAILED");
  }
}

/** Status snapshot for the UI: config, last sync, DB counts. No secrets. */
export async function getExnessStatus(): Promise<Record<string, unknown>> {
  const missing = exnessMissingVars();
  const resolved = await resolveExnessConfig({ ignoreEnabled: true }).catch(() => null);
  const configured = resolved !== null;
  const accountId = resolved?.config.accountId || process.env.EXNESS_ACCOUNT_ID?.trim() || "";
  let syncState: Record<string, unknown> | null = null;
  let counts = { deals: 0, trades: 0, openTrades: 0 };
  if (accountId) {
    try {
      const { db, trades, exnessDeals, exnessSyncState } = await loadDb();
      const { eq, and, count } = await import("drizzle-orm");
      const [state] = await db
        .select()
        .from(exnessSyncState)
        .where(eq(exnessSyncState.accountId, accountId))
        .limit(1);
      if (state) {
        syncState = {
          status: state.status,
          lastSyncAt: state.lastSyncAt?.toISOString() ?? null,
          lastDealTime: state.lastDealTime?.toISOString() ?? null,
          lastError: state.lastError,
          dealsImported: state.dealsImported,
          tradesImported: state.tradesImported,
        };
      }
      const [dealCount] = await db
        .select({ value: count() })
        .from(exnessDeals)
        .where(eq(exnessDeals.accountId, accountId));
      const [tradeCount] = await db
        .select({ value: count() })
        .from(trades)
        .where(and(eq(trades.source, "exness"), eq(trades.externalAccountId, accountId)));
      const [openCount] = await db
        .select({ value: count() })
        .from(trades)
        .where(
          and(
            eq(trades.source, "exness"),
            eq(trades.externalAccountId, accountId),
            eq(trades.status, "open"),
          ),
        );
      counts = {
        deals: Number(dealCount?.value ?? 0),
        trades: Number(tradeCount?.value ?? 0),
        openTrades: Number(openCount?.value ?? 0),
      };
    } catch {
      // DB unavailable: report config state only, counts stay zero.
    }
  }
  return {
    configured,
    configSource: resolved?.source ?? null,
    enabled: resolved?.enabled ?? false,
    autoSyncMinutes: resolved?.config.autoSyncMinutes ?? null,
    vaultAvailable: isVaultAvailable(),
    missingVars: configured ? [] : missing,
    accountIdMasked: accountId ? maskAccountId(accountId) : null,
    syncInFlight: isSyncInFlight(),
    syncState,
    counts,
  };
}
