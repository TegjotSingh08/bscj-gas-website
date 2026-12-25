import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Six-digit codes from an authenticator app (RFC 6238, on RFC 4226).
 *
 * SHA-1, six digits and 30 seconds, because those are the only settings every
 * authenticator app honours; several silently ignore anything else in the link
 * and then show codes that never match.
 *
 * Pure: the clock is always a parameter, and nothing here reads or stores
 * anything. Which steps have been used is the caller's to remember.
 */

export const STEP_SECONDS = 30;
export const DIGITS = 6;
/** One step either side, for a phone whose clock is a little out. */
const DRIFT_STEPS = 1;

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 without padding, which is what authenticator apps expect. */
export function base32(bytes: Uint8Array): string {
  let bits = 0;
  let held = 0;
  let out = "";
  for (const byte of bytes) {
    held = (held << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32[(held >>> bits) & 31];
      held &= (1 << bits) - 1;
    }
  }
  return bits > 0 ? out + BASE32[(held << (5 - bits)) & 31] : out;
}

export function stepAt(now: Date): number {
  return Math.floor(now.getTime() / 1000 / STEP_SECONDS);
}

export function codeForStep(secret: Uint8Array, step: number, digits = DIGITS): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", secret).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const value = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 10 ** digits).padStart(digits, "0");
}

/** People type "123 456" because that is how the app shows it. Null when it is not a code. */
export function normaliseCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 20) return null;
  const digits = value.replace(/[\s-]/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}

/**
 * The step a code belongs to, or null.
 *
 * Every candidate is worked out and compared in constant time whatever the
 * others said, so the time taken says nothing about which one was close. A
 * step at or before `lastStep` never matches: that is what makes each code
 * work once.
 */
export function matchingStep(secret: Uint8Array, code: string, now: Date, lastStep: number): number | null {
  const given = Buffer.from(code.padEnd(DIGITS).slice(0, DIGITS));
  const current = stepAt(now);
  let found: number | null = null;
  for (let step = current - DRIFT_STEPS; step <= current + DRIFT_STEPS; step += 1) {
    const same = timingSafeEqual(given, Buffer.from(codeForStep(secret, step)));
    if (same && step > lastStep) found = step;
  }
  return found;
}

/** The key in fours, which is how it is read off one screen and typed into another. */
export function groupKey(key: string): string {
  return key.match(/.{1,4}/g)?.join(" ") ?? "";
}

/** The link a QR code carries. Holds the secret, so it is never logged, stored or put in an address bar. */
export function otpauthUri(input: { key: string; account: string; issuer: string }): string {
  const label = `${encodeURIComponent(input.issuer)}:${encodeURIComponent(input.account)}`;
  return `otpauth://totp/${label}?secret=${input.key}&issuer=${encodeURIComponent(input.issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}
