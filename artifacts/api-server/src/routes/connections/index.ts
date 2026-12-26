import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, apiConnections } from "@workspace/db";
import { requireAdminToken } from "../../lib/adminGuard";
import { decryptSecret, encryptSecret, getVaultKey, isVaultAvailable, maskApiKey } from "../../lib/vault";
import {
  ExnessClient,
  ExnessError,
  exnessMissingVars,
  getExnessStatus,
  loadSigningKey,
  maskAccountId,
  num,
  resolveExnessConfig,
} from "../../lib/exness";

const router: IRouter = Router();
router.use(requireAdminToken);

function envConfigured(names: string[]): boolean {
  return names.some((name) => Boolean(process.env[name]?.trim()));
}

/**
 * Registry of every API connection Nexus knows about. Status only for
 * non-Exness providers: env presence (names, never values) + where each
 * is managed. Exness gets full vault control below.
 */
router.get("/", async (_req, res) => {
  try {
    const [row] = await db
      .select()
      .from(apiConnections)
      .where(eq(apiConnections.provider, "exness"))
      .limit(1)
      .catch(() => [undefined]);
    const exnessStatus = await getExnessStatus().catch(() => null);
    const envReady = exnessMissingVars().length === 0;

    const exness = {
      provider: "exness",
      label: "Exness Trading API",
      kind: "broker",
      configured: Boolean(row?.encryptedPayload) || envReady,
      source: row?.encryptedPayload ? "vault" : envReady ? "env" : null,
      enabled: row ? row.enabled : envReady,
      vaultAvailable: isVaultAvailable(),
      accountIdMasked: row?.accountId
        ? maskAccountId(row.accountId)
        : process.env.EXNESS_ACCOUNT_ID
          ? maskAccountId(process.env.EXNESS_ACCOUNT_ID.trim())
          : null,
      accountId: row?.accountId ?? null,
      discoveryBaseUrl: row?.discoveryBaseUrl ?? null,
      apiKeyIdMasked: row?.apiKeyIdMasked ?? null,
      autoSyncMinutes: row?.autoSyncMinutes ?? 15,
      lastTestAt: row?.lastTestAt?.toISOString() ?? null,
      lastTestStatus: row?.lastTestStatus ?? null,
      lastError: row?.lastError ?? null,
      lastSyncAt: (exnessStatus?.syncState as any)?.lastSyncAt ?? null,
      syncStatus: (exnessStatus?.syncState as any)?.status ?? null,
      counts: exnessStatus?.counts ?? null,
      managedVia: "API Connections page (encrypted vault) or Render env vars",
      envVars: ["EXNESS_API_KEY", "EXNESS_PRIVATE_KEY", "EXNESS_ACCOUNT_ID", "EXNESS_DISCOVERY_BASE_URL"],
    };

    const others = [
      {
        provider: "anthropic",
        label: "Anthropic Claude",
        kind: "ai",
        configured: envConfigured(["ANTHROPIC_API_KEY", "AI_INTEGRATIONS_ANTHROPIC_API_KEY"]),
        envVars: ["ANTHROPIC_API_KEY", "AI_INTEGRATIONS_ANTHROPIC_API_KEY"],
        managedVia: "Render env vars, or your own key in Settings → API & Keys (browser)",
      },
      {
        provider: "groq",
        label: "Groq",
        kind: "ai",
        configured: envConfigured(["GROQ_API_KEY"]),
        envVars: ["GROQ_API_KEY"],
        managedVia: "Render env vars, or your own key in Settings → API & Keys (browser)",
      },
      {
        provider: "grok",
        label: "Grok / xAI",
        kind: "ai",
        configured: envConfigured(["XAI_API_KEY", "GROK_API_KEY"]),
        envVars: ["XAI_API_KEY"],
        managedVia: "Your own key in Settings → API & Keys (browser, sent per-request)",
      },
      {
        provider: "openrouter",
        label: "OpenRouter",
        kind: "ai",
        configured: envConfigured(["OPENROUTER_API_KEY"]),
        envVars: ["OPENROUTER_API_KEY"],
        managedVia: "Your own key in Settings → API & Keys (browser, sent per-request)",
      },
      {
        provider: "github-models",
        label: "GitHub Models",
        kind: "ai",
        configured: envConfigured(["GITHUB_MODELS_TOKEN", "GITHUB_TOKEN"]),
        envVars: ["GITHUB_MODELS_TOKEN"],
        managedVia: "Your own token in Settings → API & Keys (browser, sent per-request)",
      },
      {
        provider: "alchemist-hf",
        label: "Alchemist AI (Hugging Face)",
        kind: "ai",
        configured: envConfigured(["ALCHEMIST_API_URL"]),
        envVars: ["ALCHEMIST_API_URL", "ALCHEMIST_API_KEY"],
        managedVia: "Render env vars",
      },
      {
        provider: "goldapi",
        label: "GoldAPI",
        kind: "data",
        configured: envConfigured(["GOLDAPI_KEY"]),
        envVars: ["GOLDAPI_KEY"],
        managedVia: "Your own key in Settings → API & Keys (browser)",
      },
      {
        provider: "telegram",
        label: "Telegram Bot",
        kind: "messaging",
        configured: envConfigured(["TELEGRAM_BOT_TOKEN"]),
        envVars: ["TELEGRAM_BOT_TOKEN"],
        managedVia: "Settings → API & Keys / Telegram page (browser token)",
      },
    ].map((p) => ({ ...p, source: p.configured ? "env" : null, enabled: p.configured }));

    res.json({ vaultAvailable: isVaultAvailable(), connections: [exness, ...others] });
  } catch (err: any) {
    console.error("[Connections] list error:", err);
    res.status(500).json({ error: String(err?.message || err), code: "INTERNAL" });
  }
});

/** Save/update Exness vault credentials. Blank secret = keep existing. */
router.put("/exness", async (req, res) => {
  try {
    const vaultKey = getVaultKey();
    if (!vaultKey) {
      res.status(503).json({
        error:
          "NEXUS_VAULT_KEY is not set (or not 32 bytes) on the server, so credentials cannot be saved from the UI. Set it on Render (openssl rand -hex 32), or keep using EXNESS_* env vars.",
        code: "VAULT_NOT_CONFIGURED",
      });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const accountId = String(body.accountId || "").trim();
    const discoveryBaseUrl = String(body.discoveryBaseUrl || "").trim().replace(/\/+$/, "");
    const apiKeyInput = String(body.apiKey || "").trim();
    const privateKeyInput = String(body.privateKey || "").trim().replace(/\\n/g, "\n");
    const enabled = body.enabled !== false;
    const autoSyncRaw = Number(body.autoSyncMinutes ?? 15);
    const autoSyncMinutes = Number.isFinite(autoSyncRaw)
      ? Math.min(Math.max(Math.floor(autoSyncRaw), 5), 1440)
      : 15;

    if (!accountId) {
      res.status(422).json({ error: "Account ID is required", code: "VALIDATION" });
      return;
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(discoveryBaseUrl);
    } catch {
      res.status(422).json({
        error: "Discovery URL must be a valid URL (the DNS Gateway host from Exness API Management)",
        code: "VALIDATION",
      });
      return;
    }
    if (parsedUrl.protocol !== "https:" && parsedUrl.hostname !== "localhost") {
      res.status(422).json({ error: "Discovery URL must use https", code: "VALIDATION" });
      return;
    }

    const [existing] = await db
      .select()
      .from(apiConnections)
      .where(eq(apiConnections.provider, "exness"))
      .limit(1);
    let existingSecrets: { apiKey?: string; privateKey?: string } = {};
    if (existing?.encryptedPayload) {
      try {
        existingSecrets = JSON.parse(decryptSecret(existing.encryptedPayload, vaultKey));
      } catch {
        existingSecrets = {};
      }
    }
    const apiKey = apiKeyInput || existingSecrets.apiKey || "";
    const privateKey = privateKeyInput || existingSecrets.privateKey || "";
    if (!apiKey || !privateKey) {
      res.status(422).json({
        error: "API key ID and private key are required for the first save",
        code: "VALIDATION",
      });
      return;
    }
    // Validate the private key actually loads as Ed25519 before saving.
    try {
      loadSigningKey(privateKey);
    } catch (err: any) {
      res.status(422).json({ error: String(err?.message || err), code: "BAD_PRIVATE_KEY" });
      return;
    }

    const now = new Date();
    const values = {
      provider: "exness",
      label: "Exness Trading API",
      accountId,
      discoveryBaseUrl,
      apiKeyIdMasked: maskApiKey(apiKey),
      encryptedPayload: encryptSecret(JSON.stringify({ apiKey, privateKey }), vaultKey),
      enabled,
      autoSyncMinutes,
      lastError: null,
      updatedAt: now,
    };
    await db
      .insert(apiConnections)
      .values(values)
      .onConflictDoUpdate({ target: apiConnections.provider, set: values });

    res.json({
      ok: true,
      provider: "exness",
      source: "vault",
      enabled,
      autoSyncMinutes,
      accountIdMasked: maskAccountId(accountId),
      apiKeyIdMasked: values.apiKeyIdMasked,
    });
  } catch (err: any) {
    console.error("[Connections] save error:", err);
    res.status(500).json({ error: String(err?.message || err), code: "INTERNAL" });
  }
});

/** Test the resolved Exness connection (discovery + account + snapshot). */
router.post("/exness/test", async (_req, res) => {
  const now = new Date();
  try {
    const resolved = await resolveExnessConfig({ ignoreEnabled: true });
    if (!resolved) {
      res.status(503).json({
        error: "No Exness credentials available (vault empty/disabled and env vars incomplete)",
        code: "NOT_CONFIGURED",
      });
      return;
    }
    const client = new ExnessClient(resolved.config);
    const accessPoint = await client.discoverAccessPoint(true);
    const [account, snapshot] = await Promise.all([
      client.getAccount().catch(() => null),
      client.getSnapshot(),
    ]);
    await db
      .update(apiConnections)
      .set({ lastTestAt: now, lastTestStatus: "ok", lastError: null, updatedAt: now })
      .where(eq(apiConnections.provider, "exness"))
      .catch(() => undefined);
    res.json({
      ok: true,
      source: resolved.source,
      accountIdMasked: maskAccountId(resolved.config.accountId),
      accessPointHost: (() => {
        try {
          return new URL(accessPoint).host;
        } catch {
          return "resolved";
        }
      })(),
      account,
      balance: snapshot.account_state.balance == null ? null : num(snapshot.account_state.balance),
      equity: snapshot.account_state.equity == null ? null : num(snapshot.account_state.equity),
      usedMargin:
        snapshot.account_state.used_margin == null ? null : num(snapshot.account_state.used_margin),
      openPositions: snapshot.positions.length,
      openOrders: snapshot.orders.length,
      testedAt: now.toISOString(),
    });
  } catch (err: any) {
    const message = String(err?.message || err);
    await db
      .update(apiConnections)
      .set({ lastTestAt: now, lastTestStatus: "error", lastError: message.slice(0, 500), updatedAt: now })
      .where(eq(apiConnections.provider, "exness"))
      .catch(() => undefined);
    if (err instanceof ExnessError) {
      res.status(err.status && err.status >= 400 ? err.status : 502).json({
        ok: false,
        error: message,
        code: err.code,
      });
      return;
    }
    res.status(500).json({ ok: false, error: message, code: "INTERNAL" });
  }
});

router.post("/exness/toggle", async (req, res) => {
  try {
    const enabled = (req.body as any)?.enabled === true;
    const updated = await db
      .update(apiConnections)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(apiConnections.provider, "exness"))
      .returning();
    if (updated.length === 0) {
      res.status(404).json({
        error: "No vault connection saved yet — env-var mode cannot be toggled from the UI",
        code: "NOT_FOUND",
      });
      return;
    }
    res.json({ ok: true, enabled });
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err), code: "INTERNAL" });
  }
});

router.delete("/exness", async (_req, res) => {
  try {
    const deleted = await db
      .delete(apiConnections)
      .where(eq(apiConnections.provider, "exness"))
      .returning();
    res.json({ ok: true, deleted: deleted.length > 0 });
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err), code: "INTERNAL" });
  }
});

export default router;
