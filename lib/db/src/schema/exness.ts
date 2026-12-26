import {
  pgTable,
  serial,
  text,
  timestamp,
  numeric,
  integer,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/**
 * Raw Exness deals, stored exactly as the Trading API returns them.
 * One row per deal; (account_id, deal_id) is the natural key so re-syncs
 * upsert instead of duplicating. Journal trades are reconstructed from
 * these rows (see artifacts/api-server/src/lib/exness.ts).
 */
export const exnessDeals = pgTable(
  "exness_deals",
  {
    id: serial("id").primaryKey(),
    accountId: text("account_id").notNull(),
    dealId: text("deal_id").notNull(),
    positionId: text("position_id"),
    orderId: text("order_id"),
    type: text("type").notNull(),
    direction: text("direction"),
    instrument: text("instrument"),
    volume: numeric("volume", { precision: 18, scale: 8 }),
    price: numeric("price", { precision: 18, scale: 8 }),
    profit: numeric("profit", { precision: 14, scale: 2 }),
    currency: text("currency"),
    commission: numeric("commission", { precision: 14, scale: 2 }),
    eventTime: timestamp("event_time", { withTimezone: true }),
    raw: jsonb("raw").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("exness_deals_account_deal_uq").on(t.accountId, t.dealId)],
);

/** One row per Exness account: cached access point + last sync outcome. */
export const exnessSyncState = pgTable("exness_sync_state", {
  accountId: text("account_id").primaryKey(),
  accessPoint: text("access_point"),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastDealTime: timestamp("last_deal_time", { withTimezone: true }),
  status: text("status").notNull().default("never"),
  lastError: text("last_error"),
  dealsImported: integer("deals_imported").notNull().default(0),
  tradesImported: integer("trades_imported").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const insertExnessDealSchema = createInsertSchema(exnessDeals).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type ExnessDeal = typeof exnessDeals.$inferSelect;
export type InsertExnessDeal = z.infer<typeof insertExnessDealSchema>;

export type ExnessSyncState = typeof exnessSyncState.$inferSelect;
