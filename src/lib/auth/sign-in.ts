import "server-only";

import { createHash } from "node:crypto";

import { rateLimit, rateLimits } from "@/lib/booking/rate-limit";
import { authenticateUser, normaliseEmail, recordLogin, type UserIdentity } from "./app-user";
import { checkSecondStep } from "./second-step";
import { SIGN_IN_CODES, type SignInCode } from "./sign-in-codes";

/**
 * One sign-in attempt, start to finish.
 *
 * Kept out of the Auth.js wiring so the order can be read and tested: limits,
 * then the password, then the second step, and only then an identity. Auth.js
 * makes a session from an identity and from nothing else, so there is no
 * half-signed-in state to protect.
 */

export type SignInResult =
  | { ok: true; identity: UserIdentity }
  /** `code` is absent for a wrong password, an unknown address and a suspended account alike. */
  | { ok: false; code?: SignInCode };

/** A rate-limit key ends up in a store somebody may one day read, so never the address itself. */
const keyFor = (email: string) => createHash("sha256").update(normaliseEmail(email)).digest("hex").slice(0, 32);

export async function attemptSignIn(input: {
  email: string;
  password: string;
  code?: unknown;
  /** The forwarded address. */
  caller: string;
  now?: Date;
}): Promise<SignInResult> {
  /*
    Counted before any work, and the same whether or not the address exists.
    Keyed on the caller, and on the caller with the address. Never on the
    address alone: that would let anybody lock the office out by typing its
    address wrongly from anywhere.
  */
  const { signInCaller, signInAccount } = rateLimits;
  const caller = await rateLimit(`sign-in:${input.caller}`, signInCaller.limit, signInCaller.windowSeconds);
  if (!caller.ok) return { ok: false, code: SIGN_IN_CODES.tooMany };
  const account = await rateLimit(`sign-in:${input.caller}:${keyFor(input.email)}`, signInAccount.limit, signInAccount.windowSeconds);
  if (!account.ok) return { ok: false, code: SIGN_IN_CODES.tooMany };

  const identity = await authenticateUser(input.email, input.password);
  if (!identity) return { ok: false };

  switch (await checkSecondStep(identity.id, input.code, input.now)) {
    case "not_needed":
    case "ok":
      await recordLogin(identity.id);
      return { ok: true, identity };
    case "code_needed":
      return { ok: false, code: SIGN_IN_CODES.codeNeeded };
    case "limited":
      return { ok: false, code: SIGN_IN_CODES.codeLimited };
    case "unreadable":
      return { ok: false, code: SIGN_IN_CODES.codeUnreadable };
    default:
      return { ok: false, code: SIGN_IN_CODES.codeWrong };
  }
}
