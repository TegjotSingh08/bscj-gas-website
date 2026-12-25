/** Eight hours: a working day, then sign in again. */
export const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

/**
 * Whether a token has outlived the sign-in it came from.
 *
 * Auth.js re-signs a token with a fresh expiry each time its session endpoint
 * is asked, so on its own the eight hours slide: a copied cookie could be kept
 * alive for ever by asking once a day. The moment of sign-in is therefore
 * stamped once and carried unchanged.
 *
 * A token from before the stamp existed falls back to when it was issued, so
 * deploying this signs nobody out early.
 */
export function signedInAt(token: { signedInAt?: unknown; iat?: unknown }, nowSeconds: number): number {
  if (typeof token.signedInAt === "number") return token.signedInAt;
  return typeof token.iat === "number" ? token.iat : nowSeconds;
}

export function outlived(signedInAtSeconds: number, nowSeconds: number): boolean {
  return nowSeconds - signedInAtSeconds >= SESSION_MAX_AGE_SECONDS;
}
