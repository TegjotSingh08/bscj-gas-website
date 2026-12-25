import "server-only";

import { createHash } from "node:crypto";

/**
 * The id a repeat of this question has.
 *
 * Worked out from the item it repeats rather than made up, so the primary key
 * itself allows one repeat of each answered item, however many tabs are open.
 */
export function askedAgainId(remedialId: string): string {
  const hex = createHash("sha256").update(`remedial-asked-again:${remedialId}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
