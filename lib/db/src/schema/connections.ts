import {
  pgTable,
  text,
  timestamp,
  integer,
  boolean,
} from "drizzle-orm/pg-core";

/**
 * Encrypted API credential vault. One row per provider (e.g. 'exness').
 * Secrets live only inside encrypted_payload (AES-256-GCM, key from
 * NEXUS_VAULT_KEY env) — plaintext keys are never stored or returned.
 */
export const apiConnections = pgTable("api_connections", {
  provider: text("provider").primaryKey(),
  label: text("label"),
  accountId: text("account_id"),
  discoveryBaseUrl: text("discovery_base_url"),
  apiKeyIdMasked: text("api_key_id_masked"),
  encryptedPayload: text("encrypted_payload"),
  enabled: boolean("enabled").notNull().default(true),
  autoSyncMinutes: integer("auto_sync_minutes").notNull().default(15),
  lastTestAt: timestamp("last_test_at", { withTimezone: true }),
  lastTestStatus: text("last_test_status"),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type ApiConnection = typeof apiConnections.$inferSelect;
