"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { qrPath } from "@/lib/auth/qr";
import { startSecondStep, turnOffSecondStep, turnOnSecondStep } from "@/lib/auth/second-step";
import { requireAdmin } from "@/lib/auth/session";
import { groupKey } from "@/lib/auth/totp";

/**
 * Turning the second step on and off for the account that is signed in.
 *
 * The account is always the session's own. No form carries whose it is, so
 * changing somebody else's is not a request that can be made.
 */

export type StartState = {
  error?: string;
  /** Shown once, to the person setting it up, and held nowhere but their page. */
  started?: { key: string; uri: string; qr: { size: number; path: string } | null; setup: string };
};

export async function startSecondStepAction(_previous: StartState, form: FormData): Promise<StartState> {
  const session = await requireAdmin();
  const result = await startSecondStep({ session, password: form.get("password") });
  if (!result.ok) return { error: result.error };
  return { started: { key: groupKey(result.key), uri: result.uri, qr: qrPath(result.uri), setup: result.setup } };
}

export type ChangeState = { error?: string };

export async function turnOnSecondStepAction(_previous: ChangeState, form: FormData): Promise<ChangeState> {
  const session = await requireAdmin();
  const result = await turnOnSecondStep({ session, setup: form.get("setup"), code: form.get("code") });
  if (!result.ok) return { error: result.error };
  // This session has just ended with all the others.
  redirect("/admin/login?secondStep=on");
}

export async function turnOffSecondStepAction(_previous: ChangeState, form: FormData): Promise<ChangeState> {
  const session = await requireAdmin();
  const result = await turnOffSecondStep({ session, password: form.get("password"), code: form.get("code") });
  if (!result.ok) return { error: result.error };
  revalidatePath("/admin/security");
  return {};
}
