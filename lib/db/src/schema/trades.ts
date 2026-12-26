import { pgTable, serial, text, timestamp, numeric, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const trades = pgTable(
  "trades",
  {
    id: serial("id").primaryKey(),
    pair: text("pair").notNull(),
    direction: text("direction").notNull(),
    entryPrice: numeric("entry_price", { precision: 18, scale: 8 }).notNull(),
    stopLoss: numeric("stop_loss", { precision: 18, scale: 8 }).notNull(),
    takeProfit: numeric("take_profit", { precision: 18, scale: 8 }).notNull(),
    actualExit: numeric("actual_exit", { precision: 18, scale: 8 }),
    lotSize: numeric("lot_size", { precision: 18, scale: 8 }),
    result: text("result"),
    pips: numeric("pips", { precision: 14, scale: 2 }),
    riskReward: text("risk_reward"),
    strategy: text("strategy"),
    notes: text("notes"),
    status: text("status").notNull().default("open"),
    session: text("session"),
    grade: text("grade"),
    timeframe: text("timeframe"),
    // Broker import (Exness): source is 'manual' or 'exness'.
    // (source, external_account_id, external_id) unique so re-syncs upsert.
    // Manual rows have NULL external ids (distinct in Postgres).
    source: text("source").notNull().default("manual"),
    externalId: text("external_id"),
    externalAccountId: text("external_account_id"),
    profit: numeric("profit", { precision: 14, scale: 2 }),
    commission: numeric("commission", { precision: 14, scale: 2 }),
    swap: numeric("swap", { precision: 14, scale: 2 }),
    currency: text("currency"),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("trades_source_external_uq").on(t.source, t.externalAccountId, t.externalId),
  ],
);

export const insertTradeSchema = createInsertSchema(trades).omit({
  id: true,
  createdAt: true,
});

export type Trade = typeof trades.$inferSelect;
export type InsertTrade = z.infer<typeof insertTradeSchema>;
