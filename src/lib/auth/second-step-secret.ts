import "server-only";

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * The authenticator secret, sealed before it is stored.
 *
 * The same approach as the key-safe details (`lib/access/secret.ts`):
 * AES-256-GCM under a key derived with HKDF from `ACCESS_SECRET_KEY`, or
 * `AUTH_SECRET` when that is unset. Two things differ, on purpose:
 *
 * - **Its own salt and purpose**, so this key is not the key-safe key and
 *   neither kind of value can be opened as the other. The value kept in the
 *   database and the one held during set-up are separate purposes too.
 * - **The account's id is bound in** as associated data, so a sealed value
 *   copied from one row to another does not open.
 *
 * `lastStep` travels inside, so the record of which code was last used is as
 * tamper-proof as the secret and is replaced in the same write.
 *
 * Changing the server secret makes stored values unreadable. Sign-in then
 * refuses the account rather than skipping the second step.
 */

export type StoredSecret = { secret: Buffer; lastStep: number };
export type SetupSecret = { secret: Buffer; sessionVersion: number; expiresAt: number };

type Purpose = "stored" | "setup";
const VERSION = "v1";

function derivedKey(purpose: Purpose): Buffer | null {
  const base = process.env.ACCESS_SECRET_KEY || process.env.AUTH_SECRET;
  if (!base || base.length < 16) return null;
  return Buffer.from(hkdfSync("sha256", base, "bscj-account-second-step", `account-second-step-${purpose}-v1`, 32));
}

/** Whether a second step can be set up at all in this deployment. */
export function secondStepAvailable(): boolean {
  return derivedKey("stored") !== null;
}

function seal(purpose: Purpose, userId: string, value: object): string | null {
  const key = derivedKey(purpose);
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(userId, "utf8"));
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), body].map((part) => (typeof part === "string" ? part : part.toString("base64url"))).join(".");
}

function open(purpose: Purpose, userId: string, sealed: string): Record<string, unknown> | null {
  const key = derivedKey(purpose);
  if (!key) return null;
  const [version, iv, tag, body, extra] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || !body || extra !== undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"), { authTagLength: 16 });
    decipher.setAAD(Buffer.from(userId, "utf8"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const plain = Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
    const parsed: unknown = JSON.parse(plain);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function secretOf(value: Record<string, unknown>): Buffer | null {
  const secret = typeof value.secret === "string" ? Buffer.from(value.secret, "base64url") : null;
  return secret && secret.length >= 16 ? secret : null;
}

export function sealStored(userId: string, value: StoredSecret): string | null {
  return seal("stored", userId, { secret: value.secret.toString("base64url"), lastStep: value.lastStep });
}

/** `null` when it cannot be read. The caller must treat that as "refuse", never as "not set up". */
export function openStored(userId: string, sealed: string): StoredSecret | null {
  const value = open("stored", userId, sealed);
  const secret = value && secretOf(value);
  if (!value || !secret || !Number.isSafeInteger(value.lastStep)) return null;
  return { secret, lastStep: value.lastStep as number };
}

export function sealSetup(userId: string, value: SetupSecret): string | null {
  return seal("setup", userId, { secret: value.secret.toString("base64url"), sessionVersion: value.sessionVersion, expiresAt: value.expiresAt });
}

export function openSetup(userId: string, sealed: string): SetupSecret | null {
  const value = open("setup", userId, sealed);
  const secret = value && secretOf(value);
  if (!value || !secret || typeof value.sessionVersion !== "number" || typeof value.expiresAt !== "number") return null;
  return { secret, sessionVersion: value.sessionVersion, expiresAt: value.expiresAt };
}
