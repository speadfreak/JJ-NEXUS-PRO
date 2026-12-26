import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { and, desc, eq } from "drizzle-orm";
import { db, trades } from "@workspace/db";
import {
  ExnessClient,
  ExnessError,
  getExnessStatus,
  isSyncInFlight,
  maskAccountId,
  num,
  resolveExnessConfig,
  syncExnessTrades,
} from "../../lib/exness";
import { requireAdminToken } from "../../lib/adminGuard";

const router: IRouter = Router();

router.use(requireAdminToken);

function sendError(res: Response, err: any): void {
  if (err instanceof ExnessError) {
    const status =
      err.code === "NOT_CONFIGURED" ? 503 : err.status && err.status >= 400 ? err.status : 502;
    res.status(status).json({ error: err.message, code: err.code });
    return;
  }
  console.error("[Exness] error:", err);
  res.status(500).json({ error: String(err?.message || err), code: "INTERNAL" });
}

router.get("/status", async (_req, res) => {
  try {
    res.json(await getExnessStatus());
  } catch (err) {
    sendError(res, err);
  }
});

router.get("/account", async (_req, res) => {
  try {
    const resolved = await resolveExnessConfig({ ignoreEnabled: true });
    if (!resolved) {
      const status = await getExnessStatus();
      res.status(503).json({
        error: "Exness is not configured on the server",
        code: "NOT_CONFIGURED",
        missingVars: status.missingVars,
      });
      return;
    }
    const client = new ExnessClient(resolved.config);
    const [account, snapshot] = await Promise.all([
      client.getAccount().catch(() => null),
      client.getSnapshot(),
    ]);
    res.json({
      accountIdMasked: maskAccountId(client.accountId),
      account,
      balance: snapshot.account_state.balance == null ? null : num(snapshot.account_state.balance),
      equity: snapshot.account_state.equity == null ? null : num(snapshot.account_state.equity),
      usedMargin:
        snapshot.account_state.used_margin == null ? null : num(snapshot.account_state.used_margin),
      openPositions: snapshot.positions.map((p) => ({
        positionId: String(p.position_id),
        pair: String(p.instrument || "").toUpperCase(),
        direction: String(p.direction || "").toLowerCase(),
        volume: num(p.volume),
        openPrice: num(p.open_price),
        commission: num(p.commission),
        swap: num(p.swap),
        createdAt: p.create_time ?? null,
      })),
      openOrders: snapshot.orders.map((o) => ({
        orderId: String(o.order_id),
        pair: String(o.instrument || "").toUpperCase(),
        direction: String(o.direction || "").toLowerCase(),
        type: o.order_type ?? null,
        state: o.state ?? null,
        price: num(o.price),
        volume: num(o.volume),
        stopLoss: num(o.stop_loss_price),
        takeProfit: num(o.take_profit_price),
        createdAt: o.create_time ?? null,
      })),
    });
  } catch (err) {
    sendError(res, err);
  }
});

let lastSyncStartedAt = 0;
const MIN_SYNC_INTERVAL_MS = 30_000;

router.post("/sync", async (req, res) => {
  try {
    if (isSyncInFlight()) {
      res.status(409).json({ error: "An Exness sync is already running", code: "SYNC_IN_FLIGHT" });
      return;
    }
    const now = Date.now();
    if (now - lastSyncStartedAt < MIN_SYNC_INTERVAL_MS) {
      res.status(429).json({
        error: "Sync was just run — wait a few seconds before syncing again",
        code: "SYNC_TOO_SOON",
      });
      return;
    }
    const daysRaw = Number((req.body as any)?.days ?? 90);
    const days = Number.isFinite(daysRaw) ? Math.min(Math.max(Math.floor(daysRaw), 1), 730) : 90;
    lastSyncStartedAt = now;
    const result = await syncExnessTrades({ days });
    res.json(result);
  } catch (err) {
    sendError(res, err);
  }
});

router.get("/trades", async (_req, res) => {
  try {
    const accountId = (await resolveExnessConfig({ ignoreEnabled: true }).catch(() => null))?.config.accountId || process.env.EXNESS_ACCOUNT_ID?.trim();
    const where = accountId
      ? and(eq(trades.source, "exness"), eq(trades.externalAccountId, accountId))
      : eq(trades.source, "exness");
    const rows = await db
      .select()
      .from(trades)
      .where(where)
      .orderBy(desc(trades.closedAt), desc(trades.openedAt), desc(trades.createdAt));
    res.json(
      rows.map((t: any) => ({
        id: t.id,
        positionId: t.externalId,
        pair: t.pair,
        direction: t.direction,
        entryPrice: Number(t.entryPrice),
        exitPrice: t.actualExit == null ? null : Number(t.actualExit),
        stopLoss: Number(t.stopLoss),
        takeProfit: Number(t.takeProfit),
        lotSize: t.lotSize == null ? null : Number(t.lotSize),
        status: t.status,
        result: t.result,
        pips: t.pips == null ? null : Number(t.pips),
        profit: t.profit == null ? null : Number(t.profit),
        commission: t.commission == null ? null : Number(t.commission),
        swap: t.swap == null ? null : Number(t.swap),
        currency: t.currency,
        session: t.session,
        strategy: t.strategy,
        notes: t.notes,
        grade: t.grade,
        timeframe: t.timeframe,
        openedAt: t.openedAt?.toISOString() ?? null,
        closedAt: t.closedAt?.toISOString() ?? null,
        createdAt: t.createdAt.toISOString(),
      })),
    );
  } catch (err) {
    sendError(res, err);
  }
});

export default router;
