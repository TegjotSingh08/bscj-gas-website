"use client";

import { business } from "@/lib/business";
import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";

import { TenantScheduler } from "@/app/(schedule)/schedule/appointment/TenantScheduler";
import type { DayAvailability } from "@/components/booking/BookingFlow";
import type { Product } from "@/lib/booking/products";
import type { DeadlineNotice } from "@/lib/scheduling/deadline";
import type { NoticeDecision } from "@/lib/scheduling/cancellation-notice";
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

const NOTICE_UNKNOWN =
  "We could not check who was told about this appointment, so no cancellation email is offered. Tell them yourself.";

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

/**
 * Telling the person who is expecting the visit.
 *
 * Unticked until somebody ticks it, and it says what happens either way,
 * because the cost of getting this wrong is a person waiting in all morning.
 * Where no email can go it says why and gives the number instead.
 */
function TellThem({
  notice,
  when,
  checked,
  onChange,
  linkOnly = false,
}: {
  notice: NoticeDecision;
  when: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  /** A fresh booking link is being sent and this is not. */
  linkOnly?: boolean;
}) {
  const number = notice.phone ? (
    <a href={`tel:${notice.phone.replace(/\s/g, "")}`} className="inline-flex min-h-11 items-center font-bold underline">
      {notice.phone}
    </a>
  ) : null;

  if (!notice.offer) {
    return (
      <div className="mt-3 rounded-lg bg-navy-50 px-3 py-2 text-sm text-navy-900">
        <p>
          <strong>No cancellation email can be sent.</strong> {notice.reason}
        </p>
        {notice.audience && (number ? <p>Ring them: {number}</p> : <p>There is no phone number to give you here.</p>)}
      </div>
    );
  }

  return (
    <div className="mt-3 text-sm text-navy-900">
      <label className="flex min-h-11 items-center gap-2 font-bold">
        <input
          type="checkbox"
          name="tellThem"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="h-5 w-5 flex-none"
        />
        <span>
          {notice.audience === "tenant"
            ? "Email the tenant that this appointment is cancelled"
            : "Email the customer who booked that this appointment is cancelled"}
        </span>
      </label>
      <p className="text-navy-700">
        If you tick this, one email is queued saying the visit on {when} is cancelled and how to contact us. It gives no
        reason. It can take about 15 minutes to go, so ring as well if the visit is soon. If you leave this unticked,
        ring them: nothing tells them the visit is off.
        {linkOnly ? " The booking link does not say so either." : ""}
      </p>
      <p>{number ? <>Phone: {number}</> : "There is no phone number on file for them."}</p>
    </div>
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
        <p role="alert" className="mt-3 text-sm font-semibold text-flame-700">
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
  notice,
  existingLabel,
}: {
  jobId: string;
  product: Product;
  options: Record<OfficeAction, OfficeOption>;
  existingStart: string | null;
  initialDays: DayAvailability[] | null;
  deadline: DeadlineNotice | null;
  deadlineOverdue: boolean;
  reinvite: { ok: boolean; reason?: string };
  /** Null when it could not be worked out; then nothing is offered and the page says so. */
  notice: NoticeDecision | null;
  /** The current appointment in words, for the cancellation choice. */
  existingLabel: string | null;
}) {
  const router = useRouter();
  const [panel, setPanel] = useState<Panel>(null);
  const [booked, setBooked] = useState(false);
  /*
    Controlled, because React resets an uncontrolled form after its action
    runs — including when the action *refused*, which would throw away the
    reason somebody had just typed. These survive a refusal.
  */
  const [apptReason, setApptReason] = useState("");
  const [freshLink, setFreshLink] = useState(false);
  const [tellAppt, setTellAppt] = useState(false);
  const [tellJob, setTellJob] = useState(false);
  const [jobReason, setJobReason] = useState("");
  const [jobConfirm, setJobConfirm] = useState("");
  const [cancelAppt, cancelApptAction, cancelApptPending] = useActionState<CancelState, FormData>(
    cancelAppointmentAction,
    {},
  );
  const [cancelWhole, cancelWholeAction, cancelWholePending] = useActionState<CancelState, FormData>(
    cancelJobAction,
    {},
  );

  /*
    Nothing to offer and nothing to report: no section at all. A finished or
    cancelled job has every act refused, so the section is only there for the
    moment after something was done — the outcome has to survive the page
    re-rendering around it, and this component is what outlives the render.
  */
  const anythingAllowed = Object.values(options).some((option) => option.allowed);
  if (!anythingAllowed && !booked && !cancelAppt.message && !cancelWhole.message) {
    return null;
  }

  const scheduleAction: OfficeAction = existingStart ? "move" : "book";
  const scheduleOption = options[scheduleAction];
  const toggle = (next: Panel) => {
    setBooked(false);
    setPanel((current) => (current === next ? null : next));
  };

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
        For a tenant who cannot or will not book themselves, or a job whose access
        was arranged without a tenant. The same available times, 30-minute hold
        and daily limit apply as for a tenant.
      </p>

      {booked && (
        <p
          role="status"
          className="mt-3 rounded-xl border-2 border-trust-500 bg-trust-50 px-4 py-3 text-sm font-semibold text-navy-900"
        >
          Appointment confirmed and written to the calendar. Where there is no
          tenant, or the tenant has no email address, nothing is sent: tell
          whoever needs to know the time yourself. No engineer is allocated yet.
        </p>
      )}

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
              phone={business.phoneDisplay}
              existingStart={existingStart}
              initialDays={initialDays}
              deadline={deadline}
              deadlineOverdue={deadlineOverdue}
              confirmUrl={`/api/admin/jobs/${jobId}/appointment`}
              office
              onConfirmed={() => {
                setPanel(null);
                setBooked(true);
                router.refresh();
              }}
            />
          )}
        </div>
      )}

      {panel === "cancel_appointment" && (
        <form action={cancelApptAction} className="mt-4 rounded-xl border-2 border-navy-100 p-4">
          <h3 className="text-sm font-extrabold text-navy-900">Cancel the appointment</h3>
          {/*
            Once it has worked the job no longer has an appointment, so the
            rules (rightly) refuse a second cancel. The outcome has to stay on
            screen rather than being replaced by that refusal.
          */}
          {cancelAppt.message ? (
            <Result state={cancelAppt} />
          ) : (
            <Effects option={options.cancel_appointment} />
          )}
          {!cancelAppt.message && options.cancel_appointment.allowed && (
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
                  value={apptReason}
                  onChange={(event) => setApptReason(event.target.value)}
                  className="mt-1 block w-full rounded-lg border-2 border-navy-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="mt-3 flex items-start gap-2 text-sm text-navy-900">
                <input
                  type="checkbox"
                  name="sendFreshLink"
                  checked={freshLink && reinvite.ok}
                  onChange={(event) => setFreshLink(event.target.checked)}
                  disabled={!reinvite.ok}
                  className="mt-0.5 h-5 w-5 flex-none"
                />
                <span>
                  Send the tenant a fresh booking link
                  {!reinvite.ok && reinvite.reason ? ` (unavailable: ${reinvite.reason})` : ""}
                </span>
              </label>
              <input type="hidden" name="expectedStart" value={existingStart ?? ""} />
              {existingStart &&
                (notice ? (
                  <TellThem
                    notice={notice}
                    when={existingLabel ?? "that day"}
                    checked={tellAppt}
                    onChange={setTellAppt}
                    linkOnly={freshLink && reinvite.ok && !tellAppt}
                  />
                ) : (
                  <p className="mt-3 text-sm text-navy-900">{NOTICE_UNKNOWN}</p>
                ))}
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
          className="text-sm font-bold text-flame-700 underline"
          aria-expanded={panel === "cancel_job"}
          onClick={() => toggle("cancel_job")}
        >
          Cancel the whole job…
        </button>
        {panel === "cancel_job" && (
          <form action={cancelWholeAction} className="mt-3 rounded-xl border-2 border-flame-500 p-4">
            <h3 className="text-sm font-extrabold text-navy-900">Cancel the whole job</h3>
            {cancelWhole.message ? (
              <Result state={cancelWhole} />
            ) : (
              <Effects option={options.cancel_job} />
            )}
            {!cancelWhole.message && options.cancel_job.allowed && (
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
                    value={jobReason}
                    onChange={(event) => setJobReason(event.target.value)}
                    className="mt-1 block w-full rounded-lg border-2 border-navy-300 px-3 py-2 text-sm font-normal"
                  />
                </label>
                <input type="hidden" name="expectedStart" value={existingStart ?? ""} />
                {existingStart &&
                  (notice ? (
                    <TellThem
                      notice={notice}
                      when={existingLabel ?? "that day"}
                      checked={tellJob}
                      onChange={setTellJob}
                    />
                  ) : (
                    <p className="mt-3 text-sm text-navy-900">{NOTICE_UNKNOWN}</p>
                  ))}
                <label className="mt-3 block text-sm font-bold text-navy-900">
                  Type CANCEL to confirm
                  <input
                    name="confirm"
                    autoComplete="off"
                    value={jobConfirm}
                    onChange={(event) => setJobConfirm(event.target.value)}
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
