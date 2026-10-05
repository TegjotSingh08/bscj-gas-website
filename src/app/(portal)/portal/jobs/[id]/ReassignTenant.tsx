"use client";

import { useActionState } from "react";

import {
  reassignJobTenantAction,
  type ActionState,
} from "../../portfolio/actions";
import { Notice, primaryClass } from "../../portfolio/form-parts";

/**
 * The one explicit step that gives a job to the property's current tenant.
 *
 * Shown only after the tenant was replaced. Nothing moves by itself: replacing
 * a tenant deliberately leaves booked work with the person it was booked for.
 */
export function ReassignTenant({
  jobId,
  currentTenantName,
}: {
  jobId: string;
  currentTenantName: string | null;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    reassignJobTenantAction,
    {},
  );

  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="jobId" value={jobId} />
      {state.message && (
        <Notice tone={state.message.startsWith("Done") ? "info" : "error"}>
          {state.message}
        </Notice>
      )}
      <button type="submit" disabled={pending} className={primaryClass}>
        {pending
          ? "Saving…"
          : currentTenantName
            ? `Use the current tenant (${currentTenantName}) for this job`
            : "Use the current tenant for this job"}
      </button>
    </form>
  );
}
