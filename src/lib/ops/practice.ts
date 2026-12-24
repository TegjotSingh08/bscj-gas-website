import "server-only";

import { isDisposableTarget } from "@/lib/db/disposable";

/**
 * Whether this process is the local practice copy, on the throwaway database.
 *
 * It decides one thing: whether the office shows the "practice copy" band. The
 * test is the disposable driver's own exact match on the connection, so a real
 * deployment cannot show the band and a practice copy cannot hide it. It never
 * supplies data: nothing in the application falls back to synthetic records.
 */
export function isPracticeCopy(): boolean {
  return process.env.NODE_ENV !== "production" && isDisposableTarget(process.env.DATABASE_URL ?? "");
}
