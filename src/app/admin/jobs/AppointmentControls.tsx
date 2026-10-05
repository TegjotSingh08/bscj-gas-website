"use client";

import { useActionState, useState } from "react";

import { TenantScheduler } from "@/app/(schedule)/schedule/appointment/TenantScheduler";
import type { DayAvailability } from "@/components/booking/BookingFlow";
import type { Product } from "@/lib/booking/products";
import type { DeadlineNotice } from "@/lib/scheduling/deadline";
import type { OfficeAction, OfficeOption } from "@/lib/scheduling/office-effects";

import {
  cancelAppointmentAction,
  cancelJobAction,
  type CancelState,
} from "./appointment-actions";

/**
 * What BSCJ can do to a job's appointment, said before it is done.
 *
 * Every choice lists its effects first, from the same pure rules the server
 * enforces, so the page cannot promise something the service would refuse. A
 * choice the rules refuse is shown as a sentence, not a disabled button with
 * no explanation. Cancelling the whole job is kept apart and needs a typed
 * word, because it cannot be undone.
 */

type Panel = "schedule" | "cancel_appointment" | "cancel_job" | null;

function Effects({ option }: { option: OfficeOption }) {
  if (!option.allowed) {
    return <p className="mt-2 text-sm text-navy-700">{option.reason}</p>;
  }
  return (
    <ul className="mt-2 grid list-disc gap-1 pl-5 text-sm text-navy-800">
      {option.effects.map((effect) => (
        <li key={effect}>{effect}</li>
      ))}
    </ul>
  );
}

function Result({ state }: { state: CancelState }) {
  return (
    <>
      {state.message && (
        <p role="status" className="mt-3 text-sm font-semibold text-navy-900">
          {state.message}
        </p>
      )}
      {state.error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-flame-600">
          {state.error}
        </p>
      )}
    </>
  );
}

export function AppointmentControls({
  jobId,
  product,
  options,
  existingStart,
  initialDays,
  deadline,
  deadlineOverdue,
  reinvite,
}: {
  jobId: string;
  product: Product;
  options: Record<OfficeAction, OfficeOption>;
  existingStart: string | null;
  initialDays: DayAvailability[] | null;
  deadline: DeadlineNotice | null;
  deadlineOverdue: boolean;
  reinvite: { ok: boolean; reason?: string };
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [cancelAppt, cancelApptAction, cancelApptPending] = useActionState<CancelState, FormData>(
    cancelAppointmentAction,
    {},
  );
  const [cancelWhole, cancelWholeAction, cancelWholePending] = useActionState<CancelState, FormData>(
    cancelJobAction,
    {},
  );

  const scheduleAction: OfficeAction = existingStart ? "move" : "book";
  const scheduleOption = options[scheduleAction];
  const toggle = (next: Panel) => setPanel((current) => (current === next ? null : next));

  const button =
    "rounded-xl border-2 border-navy-300 bg-white px-4 py-2 text-sm font-bold text-navy-900 hover:border-flame-500";

  return (
    <section
      aria-labelledby="appointment-controls"
      className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5"
    >
      <h2 id="appointment-controls" className="text-sm font-extrabold text-navy-900">
        Arrange or change the appointment
      </h2>
      <p className="mt-1 text-sm text-navy-700">
        For a tenant who cannot or will not book themselves. The same available
        times, 30-minute hold and daily limit apply as for a tenant.
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={button}
          aria-expanded={panel === "schedule"}
          onClick={() => toggle("schedule")}
        >
          {existingStart ? "Move the appointment" : "Book an appointment"}
        </button>
        {existingStart && (
          <button
            type="button"
            className={button}
            aria-expanded={panel === "cancel_appointment"}
            onClick={() => toggle("cancel_appointment")}
          >
            Cancel the appointment
          </button>
        )}
      </div>

      {panel === "schedule" && (
        <div className="mt-4 rounded-xl border-2 border-navy-100 p-4">
          <h3 className="text-sm font-extrabold text-navy-900">
            {existingStart ? "Move the appointment" : "Book an appointment"}
          </h3>
          <Effects option={scheduleOption} />
          {scheduleOption.allowed && (
            <TenantScheduler
              product={product}
              existingStart={existingStart}
              initialDays={initialDays}
              deadline={deadline}
              deadlineOverdue={deadlineOverdue}
              confirmUrl={`/api/admin/jobs/${jobId}/appointment`}
              doneHref={`/admin/jobs/${jobId}?scheduled=1`}
              office
            />
          )}
        </div>
      )}

      {panel === "cancel_appointment" && (
        <form action={cancelApptAction} className="mt-4 rounded-xl border-2 border-navy-100 p-4">
          <h3 className="text-sm font-extrabold text-navy-900">Cancel the appointment</h3>
          <Effects option={options.cancel_appointment} />
          {options.cancel_appointment.allowed && (
            <>
              <input type="hidden" name="jobId" value={jobId} />
              <label className="mt-3 block text-sm font-bold text-navy-900">
                Why
                <textarea
                  name="reason"
                  required
                  minLength={3}
                  maxLength={500}
                  rows={2}
                  className="mt-1 block w-full rounded-lg border-2 border-navy-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="mt-3 flex items-start gap-2 text-sm text-navy-900">
                <input
                  type="checkbox"
                  name="sendFreshLink"
                  disabled={!reinvite.ok}
                  className="mt-0.5 h-5 w-5 flex-none"
                />
                <span>
                  Send the tenant a fresh booking link
                  {!reinvite.ok && reinvite.reason ? ` (unavailable: ${reinvite.reason})` : ""}
                </span>
              </label>
              <button
                type="submit"
                disabled={cancelApptPending}
                className="mt-3 rounded-xl bg-flame-500 px-4 py-2 text-sm font-bold text-white hover:bg-flame-600 disabled:opacity-60"
              >
                {cancelApptPending ? "Cancelling…" : "Cancel this appointment"}
              </button>
              <Result state={cancelAppt} />
            </>
          )}
        </form>
      )}

      <div className="mt-5 border-t-2 border-navy-100 pt-4">
        <button
          type="button"
          className="text-sm font-bold text-flame-600 underline"
          aria-expanded={panel === "cancel_job"}
          onClick={() => toggle("cancel_job")}
        >
          Cancel the whole job…
        </button>
        {panel === "cancel_job" && (
          <form action={cancelWholeAction} className="mt-3 rounded-xl border-2 border-flame-500 p-4">
            <h3 className="text-sm font-extrabold text-navy-900">Cancel the whole job</h3>
            <Effects option={options.cancel_job} />
            {options.cancel_job.allowed && (
              <>
                <input type="hidden" name="jobId" value={jobId} />
                <label className="mt-3 block text-sm font-bold text-navy-900">
                  Why
                  <textarea
                    name="reason"
                    required
                    minLength={3}
                    maxLength={500}
                    rows={2}
                    className="mt-1 block w-full rounded-lg border-2 border-navy-300 px-3 py-2 text-sm font-normal"
                  />
                </label>
                <label className="mt-3 block text-sm font-bold text-navy-900">
                  Type CANCEL to confirm
                  <input
                    name="confirm"
                    autoComplete="off"
                    className="mt-1 block w-full rounded-lg border-2 border-navy-300 px-3 py-2 text-sm font-normal"
                  />
                </label>
                <button
                  type="submit"
                  disabled={cancelWholePending}
                  className="mt-3 rounded-xl bg-flame-500 px-4 py-2 text-sm font-bold text-white hover:bg-flame-600 disabled:opacity-60"
                >
                  {cancelWholePending ? "Cancelling…" : "Cancel this job"}
                </button>
                <Result state={cancelWhole} />
              </>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
