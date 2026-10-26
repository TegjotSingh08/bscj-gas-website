import "server-only";

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Key-safe details, sealed before they are stored.
 *
 * The location, code and entry instructions of a key safe are the one thing in
 * the job record that opens a door. They are encrypted by the application
 * (AES-256-GCM) so a database export, a backup, a read replica or an
 * over-broad query never holds them in clear, and so they cannot drift into a
 * log, an email, an audit entry or a certificate by being an ordinary column.
 *
 * The key is derived (HKDF-SHA256) from `ACCESS_SECRET_KEY` when set, otherwise
 * from `AUTH_SECRET`, which every deployment already has. **Rotating that secret
 * makes stored key-safe details unreadable**; they would need entering again.
 * That is the honest failure: unreadable, not silently wrong.
 *
 * Nothing here is a general encryption service. It seals one small JSON shape
 * and refuses to run without a secret of reasonable length.
 */

export type KeySafeSecret = {
  location: string;
  code: string;
  instructions: string | null;
};

const VERSION = "v1";

function derivedKey(): Buffer | null {
  const base = process.env.ACCESS_SECRET_KEY || process.env.AUTH_SECRET;
  if (!base || base.length < 16) return null;
  return Buffer.from(hkdfSync("sha256", base, "bscj-job-access", "job-access-secret-v1", 32));
}

/** Whether key-safe details can be stored at all in this deployment. */
export function secretsAvailable(): boolean {
  return derivedKey() !== null;
}

/** `null` when no usable secret is configured: the caller must refuse, never store plain. */
export function sealSecret(value: KeySafeSecret): string | null {
  const key = derivedKey();
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), body.toString("base64url")].join(".");
}

/** `null` when it cannot be read (wrong secret, tampering, malformed): never a guess. */
export function openSecret(sealed: string | null | undefined): KeySafeSecret | null {
  if (!sealed) return null;
  const key = derivedKey();
  if (!key) return null;
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || !body) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const plain = Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(plain) as Partial<KeySafeSecret>;
    if (typeof parsed.location !== "string" || typeof parsed.code !== "string") return null;
    return {
      location: parsed.location,
      code: parsed.code,
      instructions: typeof parsed.instructions === "string" ? parsed.instructions : null,
    };
  } catch {
    return null;
  }
}
