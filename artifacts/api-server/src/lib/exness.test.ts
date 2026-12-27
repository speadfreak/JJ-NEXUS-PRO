import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, verify } from "node:crypto";
import {
  buildSignedHeaders,
  loadSigningKey,
  maskAccountId,
  parseHistoryLimits,
  reconstructTrades,
  type ExnessDealItem,
  type ExnessSnapshot,
} from "./exness";
import { getPipSize } from "../routes/journal/pipCalculation";
import { decryptSecret, encryptSecret, getVaultKey, maskApiKey } from "./vault";

function testKeypair() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const pkcs8 = privateKey.export({ format: "der", type: "pkcs8" });
  const seed = pkcs8.subarray(pkcs8.length - 32);
  const spki = publicKey.export({ format: "der", type: "spki" });
  const rawPublic = spki.subarray(spki.length - 32);
  const hex128 = Buffer.concat([seed, rawPublic]).toString("hex");
  const pem = privateKey.export({ format: "pem", type: "pkcs8" }) as string;
  return { privateKey, publicKey, hex128, pem };
}

test("loadSigningKey accepts 128-hex and PEM, rejects garbage", () => {
  const { hex128, pem } = testKeypair();
  assert.equal(loadSigningKey(hex128).asymmetricKeyType, "ed25519");
  assert.equal(loadSigningKey(pem).asymmetricKeyType, "ed25519");
  assert.throws(() => loadSigningKey("not-a-key"));
  // Corrupted public half must be rejected.
  const bad = hex128.slice(0, 64) + "00".repeat(32);
  assert.throws(() => loadSigningKey(bad));
});

test("buildSignedHeaders produces a verifiable EXN signature", () => {
  const { privateKey, publicKey } = testKeypair();
  const path = "/v1/trading/access-point?account_id=123456";
  const headers = buildSignedHeaders({
    apiKey: "test-key",
    privateKey,
    method: "GET",
    path,
    timestamp: 1773656070123,
  });
  assert.equal(headers["EXN-API-KEY"], "test-key");
  assert.equal(headers["EXN-IDEMPOTENCY-KEY"], "");
  assert.equal(headers["EXN-TIMESTAMP"], "1773656070123");
  assert.equal(headers["EXN-SIGN-VERSION"], "1");
  assert.ok(!headers["EXN-DATA"].includes("="), "EXN-DATA must be unpadded base64url");
  assert.ok(!headers["EXN-SIGN"].includes("="), "EXN-SIGN must be unpadded base64url");

  const payloadBytes = Buffer.from(headers["EXN-DATA"], "base64url");
  const payload = JSON.parse(payloadBytes.toString("utf8"));
  assert.deepEqual(payload, {
    api_key: "test-key",
    idempotency_key: "",
    timestamp: 1773656070123,
    sign_version: 1,
    method: "GET",
    path,
    body_hash: "47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU",
  });
  const signature = Buffer.from(headers["EXN-SIGN"], "base64url");
  assert.ok(verify(null, payloadBytes, publicKey, signature));
});

test("body_hash covers the exact body bytes", () => {
  const { privateKey } = testKeypair();
  const body = JSON.stringify({ hello: "world" });
  const headers = buildSignedHeaders({
    apiKey: "k",
    privateKey,
    method: "POST",
    path: "/v1/example",
    body,
    idempotencyKey: "idem-1",
  });
  const payload = JSON.parse(Buffer.from(headers["EXN-DATA"], "base64url").toString("utf8"));
  assert.equal(payload.body_hash, createHash("sha256").update(body).digest("base64url"));
  assert.equal(payload.idempotency_key, "idem-1");
});

test("maskAccountId and parseHistoryLimits", () => {
  assert.equal(maskAccountId("123456789"), "••••6789");
  assert.equal(maskAccountId("12"), "••••");
  assert.deepEqual(parseHistoryLimits({}), { ageDays: 365, rangeDays: 31 });
  assert.deepEqual(
    parseHistoryLimits({ rest: { history_age_days: 180, history_range_days: 7 } }),
    { ageDays: 180, rangeDays: 7 },
  );
  // Per-operation limits: deals operation wins over other operations.
  assert.deepEqual(
    parseHistoryLimits({ limits: { rest: { endpoints: [
      { path: "/v1/history/accounts/{account_id}/deals", limits: { history_age_days: 90, history_range_days: 7 } },
      { path: "/v1/market/candles", limits: { history_age_days: 365, history_range_days: 31 } },
    ] } } }),
    { ageDays: 90, rangeDays: 7 },
  );
});

test("pip convention: XAU 0.10, FX 0.0001, JPY 0.01", () => {
  assert.equal(getPipSize("XAUUSD"), 0.1);
  assert.equal(getPipSize("EURUSD"), 0.0001);
  assert.equal(getPipSize("USDJPY"), 0.01);
  assert.equal(getPipSize("XAGUSD"), 0.01);
  assert.equal(getPipSize("NAS100"), 1);
});

function item(eventTime: string, deal: Record<string, unknown>): ExnessDealItem {
  return { event_time: eventTime, deal: deal as ExnessDealItem["deal"] };
}

test("reconstruction: full close with commission and swap", () => {
  const trades = reconstructTrades([
    item("2026-12-20T08:00:00Z", {
      deal_id: "d1", position_id: "p1", type: "open", direction: "buy",
      instrument: "XAUUSD", volume: "0.10", price: "4700.00", commission: "-1.00",
    }),
    item("2026-12-20T09:30:00Z", {
      deal_id: "d2", position_id: "p1", type: "close", direction: "sell",
      instrument: "XAUUSD", volume: "0.10", price: "4710.00",
      profit: { amount: "100.00", currency: "USD" }, commission: "-1.00",
    }),
    item("2026-12-21T00:00:00Z", {
      deal_id: "d3", position_id: "p1", type: "swap_fee",
      profit: { amount: "-2.50", currency: "USD" },
    }),
    // Balance deal must never become a journal trade.
    item("2026-12-20T07:00:00Z", {
      deal_id: "d0", type: "balance", profit: { amount: "500", currency: "USD" },
    }),
  ]);
  assert.equal(trades.length, 1);
  const t = trades[0];
  assert.equal(t.status, "closed");
  assert.equal(t.result, "win");
  assert.equal(t.entryPrice, 4700);
  assert.equal(t.exitPrice, 4710);
  assert.equal(t.pips, 100); // $10 move / 0.10 pip size
  assert.equal(t.profit, 95.5); // 100 - 1 - 1 - 2.5
  assert.equal(t.commission, -2);
  assert.equal(t.swap, -2.5);
  assert.equal(t.currency, "USD");
  assert.equal(t.session, "London Session");
  assert.equal(t.durationMinutes, 90);
});

test("reconstruction: partial closes VWAP and still-open remainder", () => {
  const snapshot: ExnessSnapshot = {
    orders: [],
    positions: [
      {
        position_id: "p2", direction: "sell", instrument: "EURUSD",
        initial_volume: "0.30", volume: "0.10", open_price: "1.10000",
        create_time: "2026-12-20T14:00:00Z", commission: "0", swap: "0",
      },
    ],
    account_state: { balance: "1000", equity: "1010", used_margin: "50" },
  };
  const trades = reconstructTrades(
    [
      item("2026-12-20T14:00:00Z", {
        deal_id: "d1", position_id: "p2", type: "open", direction: "sell",
        instrument: "EURUSD", volume: "0.30", price: "1.10000",
      }),
      item("2026-12-20T15:00:00Z", {
        deal_id: "d2", position_id: "p2", type: "close", direction: "buy",
        instrument: "EURUSD", volume: "0.10", price: "1.09800",
        profit: { amount: "20", currency: "USD" },
      }),
      item("2026-12-20T16:00:00Z", {
        deal_id: "d3", position_id: "p2", type: "close", direction: "buy",
        instrument: "EURUSD", volume: "0.10", price: "1.09900",
        profit: { amount: "10", currency: "USD" },
      }),
    ],
    snapshot,
  );
  assert.equal(trades.length, 1);
  const t = trades[0];
  assert.equal(t.status, "open");
  assert.equal(t.closedVolume, 0.2);
  assert.equal(t.exitPrice, 1.0985); // VWAP of the two partial closes
  assert.equal(t.pips, 15); // sell: (1.10000-1.09850)/0.0001
  assert.equal(t.profit, 30);
  assert.equal(t.session, "NY Session");
});

test("reconstruction: open position from snapshot only, JPY pips", () => {
  const snapshot: ExnessSnapshot = {
    orders: [],
    positions: [
      {
        position_id: "p3", direction: "buy", instrument: "USDJPY",
        initial_volume: "0.05", volume: "0.05", open_price: "155.250",
        create_time: "2026-12-20T02:00:00Z",
      },
    ],
    account_state: {},
  };
  const trades = reconstructTrades([], snapshot);
  assert.equal(trades.length, 1);
  assert.equal(trades[0].status, "open");
  assert.equal(trades[0].result, null);
  assert.equal(trades[0].pips, null);
  assert.equal(trades[0].session, "Asian Session");
});

test("vault encrypt/decrypt roundtrip and key parsing", () => {
  const hexKey = "ab".repeat(32);
  const key = getVaultKey({ NEXUS_VAULT_KEY: hexKey } as NodeJS.ProcessEnv);
  assert.ok(key && key.length === 32);
  const payload = encryptSecret(JSON.stringify({ apiKey: "k", privateKey: "p" }), key);
  assert.ok(!payload.includes("privateKey"), "ciphertext must not leak plaintext");
  assert.deepEqual(JSON.parse(decryptSecret(payload, key)), { apiKey: "k", privateKey: "p" });
  // Wrong key must fail authentication, not return garbage.
  const wrong = getVaultKey({ NEXUS_VAULT_KEY: "cd".repeat(32) } as NodeJS.ProcessEnv)!;
  assert.throws(() => decryptSecret(payload, wrong));
  // Base64 32-byte form also accepted; garbage/unset rejected.
  const b64 = Buffer.alloc(32, 7).toString("base64");
  assert.equal(getVaultKey({ NEXUS_VAULT_KEY: b64 } as NodeJS.ProcessEnv)?.length, 32);
  assert.equal(getVaultKey({} as NodeJS.ProcessEnv), null);
  assert.equal(getVaultKey({ NEXUS_VAULT_KEY: "short" } as NodeJS.ProcessEnv), null);
});

test("maskApiKey shows only first 6 and last 4", () => {
  assert.equal(maskApiKey("exnsk-live-1234567890abcd"), "exnsk-••••abcd");
  assert.equal(maskApiKey("short"), "••••••••");
  assert.equal(maskApiKey(""), "");
});
