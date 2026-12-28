"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/auth/session";
import { setEngineerAccess } from "@/lib/engineers/access";
import { setLeadEngineer } from "@/lib/engineers/lead";
import { saveEngineerProfile } from "@/lib/engineers/profile-store";

/**
 * Saving one engineer's certificate details.
 *
 * Every value is kept as **text**, exactly as typed. A telephone number, a
 * Gas Safe registration and an ID card number are identifiers written with
 * digits, and the one thing that must not happen to them is being read as
 * numbers — `07512851193` without its leading zero is a wrong number on a
 * legal document. Nothing here parses, pads or reformats.
 *
 * It writes no document and changes none. Certificates already drawn carry
 * these values rendered into a PDF; a draft an engineer is part-way through
 * keeps what they have typed. See `profile-store.ts`.
 */

export type ProfileState = {
  message?: string;
  error?: string;
  problems?: readonly string[];
};

function text(form: FormData, key: string): string | null {
  const value = String(form.get(key) ?? "").trim();
  return value === "" ? null : value;
}

function lines(form: FormData, key: string): string[] {
  return String(form.get(key) ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

export async function saveEngineerProfileAction(
  _previous: ProfileState,
  form: FormData,
): Promise<ProfileState> {
  const session = await requireAdmin();

  /*
    The engineer is named by the form because this screen is one engineer's.
    It is still only a lookup key: the store re-reads the account, refuses an
    id that is not an engineer's, and checks the capability and the scope on
    its own rather than trusting that this action ran first.
  */
  const userId = String(form.get("userId") ?? "");

  const result = await saveEngineerProfile({
    session,
    userId,
    profile: {
      printName: text(form, "printName"),
      companyName: text(form, "companyName"),
      addressLines: lines(form, "addressLines"),
      postcode: text(form, "postcode"),
      phone: text(form, "phone"),
      gasSafeNumber: text(form, "gasSafeNumber"),
      idCardNumber: text(form, "idCardNumber"),
    },
  });

  if (!result.ok) {
    return { error: result.error, problems: result.problems };
  }

  revalidatePath("/admin/staff");
  revalidatePath(`/admin/staff/${userId}`);

  return {
    message:
      "Saved. New certificates this engineer starts will use these details; records already in progress keep what has been typed on them.",
  };
}

export type EngineerAccessState = { message?: string; error?: string };

/** Stops or restores one engineer's sign-in. The store refuses any account that is not an engineer's. */
export async function setEngineerAccessAction(
  _previous: EngineerAccessState,
  form: FormData,
): Promise<EngineerAccessState> {
  const session = await requireAdmin();
  const userId = String(form.get("userId") ?? "");
  const wanted = form.get("isActive");
  if (wanted !== "true" && wanted !== "false") return { error: "Reload the page and try again." };
  if (wanted === "false" && form.get("sure") !== "on") return { error: "Tick the box to confirm. Nothing was changed." };

  const result = await setEngineerAccess({ session, userId, isActive: wanted === "true" });
  if (!result.ok) return { error: result.error };
  revalidatePath("/admin/staff");
  revalidatePath(`/admin/staff/${userId}`);
  return { message: result.message };
}

/** Lets one engineer see every visit, certificate and renewal, or takes that away. It never lets them do more. */
export async function setLeadEngineerAction(
  _previous: EngineerAccessState,
  form: FormData,
): Promise<EngineerAccessState> {
  const session = await requireAdmin();
  const userId = String(form.get("userId") ?? "");
  const wanted = form.get("lead");
  if (wanted !== "true" && wanted !== "false") return { error: "Reload the page and try again." };

  const result = await setLeadEngineer({ session, userId, lead: wanted === "true" });
  if (!result.ok) return { error: result.error };
  revalidatePath(`/admin/staff/${userId}`);
  return { message: result.message };
}
