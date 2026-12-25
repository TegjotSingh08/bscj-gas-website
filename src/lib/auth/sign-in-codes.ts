/**
 * What a refused sign-in may say beyond "not recognised".
 *
 * Shared with the form, so no server import belongs here. Every one except
 * `too_many` is only ever sent after the password was right: until then the
 * answer is the same for every account, with a second step or without.
 */
export const SIGN_IN_CODES = {
  tooMany: "too_many",
  codeNeeded: "second_step_needed",
  codeWrong: "second_step_wrong",
  codeLimited: "second_step_limited",
  codeUnreadable: "second_step_unreadable",
} as const;

export type SignInCode = (typeof SIGN_IN_CODES)[keyof typeof SIGN_IN_CODES];
