"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { recordAudit } from "@/lib/audit/record";
import { requireAdmin, requireCapability } from "@/lib/auth/session";
import { activateDraft, auditLines, createDraft, deleteDraft, londonToday, setCommitment, setLastDay, stopNow, updateDraft, type Outcome } from "@/lib/pricing/agreement-admin";
import { parseDraft, parseJobs, type DraftErrors } from "@/lib/pricing/agreement-model";

/**
 * An agency's agreed prices. Office only.
 *
 * Each action is a public endpoint, so each starts with the verified session.
 * The organisation and agreement ids come from the form and are only lookup
 * keys: every query matches both together, so one agency's agreement cannot be
 * changed through another's page.
 *
 * Every change is audited with its dates and prices, and never the agreement's
 * name or note, which are free text and could hold somebody's details.
 */
export type PricesState = { errors?: DraftErrors; error?: string; message?: string };

const field = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
};

function failure(result: Outcome): PricesState | null {
  if (result.status === "refused") return { error: result.message };
  if (result.status === "not_found") return { error: "That agreement was not found for this agency." };
  if (result.status === "unavailable") return { error: "That could not be saved. Nothing has changed. Please try again." };
  return null;
}

const refresh = (organisationId: string) => revalidatePath(`/admin/organisations/${organisationId}`, "layout");
const audit = (actorUserId: string, kind: string, subjectId: string, organisationId: string, detail: Record<string, unknown> = {}) =>
  recordAudit({ actorUserId, kind, subjectType: "pricing_agreement", subjectId, detail: { organisationId, ...detail } });

export async function saveDraftAction(_previous: PricesState, form: FormData): Promise<PricesState> {
  const session = await requireAdmin();
  requireCapability(session, "pricing:write");

  const organisationId = field(form, "organisationId");
  const agreementId = field(form, "agreementId");
  const version = field(form, "version");
  const parsed = parseDraft(form, londonToday());
  if (!parsed.ok) return { errors: parsed.errors, error: "Nothing has been saved. Check the fields marked below." };

  const draft = parsed.value;
  const result = version
    ? await updateDraft({ organisationId, agreementId, version, draft })
    : await createDraft({ organisationId, draftId: agreementId, draft, actorUserId: session.user.id });
  const failed = failure(result);
  if (failed) return failed;

  if (result.status === "done") {
    await audit(session.user.id, version ? "pricing.draft_changed" : "pricing.draft_created", agreementId, organisationId, {
      effectiveFrom: draft.effectiveFrom,
      effectiveTo: draft.effectiveTo,
      prices: auditLines(draft.lines),
    });
  }
  refresh(organisationId);
  redirect(`/admin/organisations/${organisationId}/prices/${agreementId}`);
}

export async function activateAction(_previous: PricesState, form: FormData): Promise<PricesState> {
  const session = await requireAdmin();
  requireCapability(session, "pricing:write");

  const organisationId = field(form, "organisationId");
  const agreementId = field(form, "agreementId");
  if (field(form, "checked") !== "yes") return { error: "Tick the box to say you have checked these prices." };

  const result = await activateDraft({ organisationId, agreementId, version: field(form, "version") });
  const failed = failure(result);
  if (failed) return failed;
  if (result.status === "done") await audit(session.user.id, "pricing.agreement_activated", agreementId, organisationId, result.detail);

  refresh(organisationId);
  return { message: result.status === "already" ? "Already active." : "These prices are now active." };
}

export async function deleteDraftAction(_previous: PricesState, form: FormData): Promise<PricesState> {
  const session = await requireAdmin();
  requireCapability(session, "pricing:write");

  const organisationId = field(form, "organisationId");
  const agreementId = field(form, "agreementId");
  const result = await deleteDraft({ organisationId, agreementId });
  const failed = failure(result);
  if (failed) return failed;
  await audit(session.user.id, "pricing.draft_deleted", agreementId, organisationId);

  refresh(organisationId);
  redirect(`/admin/organisations/${organisationId}/prices`);
}

export async function setLastDayAction(_previous: PricesState, form: FormData): Promise<PricesState> {
  const session = await requireAdmin();
  requireCapability(session, "pricing:write");

  const organisationId = field(form, "organisationId");
  const agreementId = field(form, "agreementId");
  const lastDay = field(form, "lastDay");
  const result = await setLastDay({ organisationId, agreementId, lastDay });
  const failed = failure(result);
  if (failed) return failed;
  if (result.status === "done") await audit(session.user.id, "pricing.agreement_last_day_set", agreementId, organisationId, { lastDay, ...result.detail });

  refresh(organisationId);
  return { message: "Last day saved. Jobs already booked keep their price." };
}

export async function stopNowAction(_previous: PricesState, form: FormData): Promise<PricesState> {
  const session = await requireAdmin();
  requireCapability(session, "pricing:write");

  const organisationId = field(form, "organisationId");
  const agreementId = field(form, "agreementId");
  if (field(form, "checked") !== "yes") return { error: "Tick the box to confirm." };

  const result = await stopNow({ organisationId, agreementId });
  const failed = failure(result);
  if (failed) return failed;
  if (result.status === "done") await audit(session.user.id, "pricing.agreement_stopped", agreementId, organisationId, result.detail);

  refresh(organisationId);
  return { message: "This agreement no longer applies to new jobs. Jobs already booked keep their price." };
}

export async function setCommitmentAction(_previous: PricesState, form: FormData): Promise<PricesState> {
  const session = await requireAdmin();
  requireCapability(session, "pricing:write");

  const organisationId = field(form, "organisationId");
  const month = field(form, "month");
  const jobs = parseJobs(field(form, "jobs"));
  if (jobs === null) return { errors: { jobs: "Enter a whole number of jobs. Use 0 if nothing is committed." } };

  const result = await setCommitment({ organisationId, month, jobs, actorUserId: session.user.id });
  if (result.status === "not_found") return { error: "That agency was not found." };
  const failed = failure(result);
  if (failed) return failed;
  if (result.status === "done") {
    await recordAudit({
      actorUserId: session.user.id,
      kind: "pricing.commitment_set",
      subjectType: "agent_organisation",
      subjectId: organisationId,
      detail: { month, jobs, ...result.detail },
    });
  }

  refresh(organisationId);
  return { message: "Commitment saved. It affects new jobs only." };
}
