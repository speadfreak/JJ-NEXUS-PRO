/**
 * Encrypted credential vault (AES-256-GCM).
 *
 * The vault key comes from NEXUS_VAULT_KEY (64 hex chars or base64 of
 * 32 bytes; generate with `openssl rand -hex 32`). Without it, saving
 * credentials from the UI is disabled and env-var mode remains.
 * Payload format: base64( iv[12] || authTag[16] || ciphertext ).
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export function getVaultKey(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const raw = env.NEXUS_VAULT_KEY?.trim();
  if (!raw) return null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  try {
    const decoded = Buffer.from(raw, "base64");
    if (decoded.length === 32) return decoded;
  } catch {
    /* fall through */
  }
  return null;
}

export function isVaultAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return getVaultKey(env) !== null;
}

export function encryptSecret(plaintext: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString("base64");
}

export function decryptSecret(payload: string, key: Buffer): string {
  const raw = Buffer.from(payload, "base64");
  if (raw.length < 12 + 16 + 1) throw new Error("Vault payload is corrupted");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

/** Mask an API key id for display: first 6 + last 4. */
export function maskApiKey(apiKey: string): string {
  if (!apiKey) return "";
  if (apiKey.length <= 12) return "••••••••";
  return `${apiKey.slice(0, 6)}••••${apiKey.slice(-4)}`;
}
