import "server-only";

import { sql } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import type { SendBudget, SendOutcome } from "./send-budget";

/**
 * The shared counter behind the send budget: one row in `business_setting`, so it needs no migration and survives
 * restarts, redeploys and any number of instances.
 *
 * The reservation is a **single conditional UPDATE**. Postgres locks the row and re-evaluates the condition for each
 * waiting writer, so two workers cannot both take the last place: there is no read-then-write gap.
 */
export const SEND_BUDGET_KEY = "email_send_budget";

export type SendCounters = { attempts: number; accepted: number; uncertain: number; pending: number };

export type Reservation = "granted" | "exhausted" | "unavailable";

function rowsOf(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  return ((result as { rows?: Record<string, unknown>[] })?.rows ?? []) as Record<string, unknown>[];
}

const field = (name: keyof SendCounters) => sql.raw(`(value->>'${name}')::int`);

/** Reserves one request. Anything that stops the counter being read or written refuses: the limit fails closed. */
export async function reserveSend(budget: SendBudget): Promise<Reservation> {
  const db = getDb();
  if (!db) return "unavailable";
  try {
    await db.execute(sql`
      insert into business_setting (key, value)
      values (${SEND_BUDGET_KEY}, '{"attempts":0,"accepted":0,"uncertain":0,"pending":0}'::jsonb)
      on conflict (key) do nothing`);
    const won = await db.execute(sql`
      update business_setting
         set value = value || jsonb_build_object('attempts', ${field("attempts")} + 1, 'pending', ${field("pending")} + 1),
             updated_at = now()
       where key = ${SEND_BUDGET_KEY}
         and (${budget.maxAttempts}::int is null or ${field("attempts")} < ${budget.maxAttempts}::int)
         and (${budget.maxAccepted}::int is null
              or ${field("accepted")} + ${field("uncertain")} + ${field("pending")} < ${budget.maxAccepted}::int)
      returning key`);
    return rowsOf(won).length > 0 ? "granted" : "exhausted";
  } catch {
    return "unavailable";
  }
}

/** Records what became of a reserved request. If this cannot be written the reservation stays pending, which holds capacity. */
export async function settleSend(outcome: SendOutcome): Promise<void> {
  const db = getDb();
  if (!db) return;
  const accepted = outcome === "accepted" ? 1 : 0;
  const uncertain = outcome === "uncertain" ? 1 : 0;
  try {
    await db.execute(sql`
      update business_setting
         set value = value || jsonb_build_object(
               'pending', greatest(${field("pending")} - 1, 0),
               'accepted', ${field("accepted")} + ${accepted}::int,
               'uncertain', ${field("uncertain")} + ${uncertain}::int),
             updated_at = now()
       where key = ${SEND_BUDGET_KEY}`);
  } catch {
    console.warn("[email-budget] an outcome could not be recorded; its capacity stays held");
  }
}

/** The counters as they stand, for checks and tests. Null when nothing has ever been reserved. */
export async function sendCounters(): Promise<SendCounters | null> {
  const db = getDb();
  if (!db) return null;
  const found = await db.execute(sql`select value from business_setting where key = ${SEND_BUDGET_KEY}`);
  return (rowsOf(found)[0]?.value as SendCounters | undefined) ?? null;
}
