"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { CertificateDraftFields } from "@/lib/documents/certificate-draft-fields";
import {
  APPLIANCE_CHOICES,
  EDITOR_STEPS,
  MAX_APPLIANCES,
  OUTCOME_CHOICES,
  OUTCOME_LABELS,
  applianceTitle,
  blockingIssues,
  inputModeFor,
  isoToUk,
  nextFreeRow,
  readingIssue,
  removeAppliance,
  reviewIssues,
  swappedReading,
  ukToIso,
  usedApplianceRows,
  type Issue,
  type StepId,
} from "@/lib/documents/certificate-editor";
import { applianceGaps, CERTIFICATE_OUTCOME_FIELDS, isBoilerType, isFlueless } from "@/lib/documents/certificate-draft-fields";
import { ALL_SATISFACTORY, addAppliance as withAppliance, allPassed, APPLIANCE_KINDS, chooseFlue, LOCATIONS, makesFor, nextInspectionFor, type ApplianceKind } from "@/lib/documents/certificate-starter";
import { summariseDraft } from "@/lib/documents/draft-summary";
import { drawCertificate } from "./draw";
import { SignaturePad } from "./SignaturePad";
import { useCertificateDraft, type SaveState } from "./useCertificateDraft";

/**
 * The certificate, entered on a phone.
 *
 * This edits the same server draft the A4 sheet does and files through the same
 * submission route; the A4 layout is the *output* (preview and PDF), drawn by the
 * generator. What the job knows, and how each kind of appliance usually is, is filled
 * in to begin with (`certificate-starter.ts`), so mostly make, model and readings are
 * typed. Whether anything passed is said by the engineer, in one tap when it all did,
 * and a signature is only ever drawn by the person signing.
 */

const input =
  "mt-1 block w-full rounded-xl border-2 border-navy-200 bg-white px-4 py-3 text-base text-navy-900 focus:border-flame-500 focus:outline-none";
const bigButton =
  "min-h-14 rounded-2xl px-5 py-3 text-base font-extrabold disabled:opacity-50";

const key = (row: number, column: string) => `app_${row}_${column}`;

// ---------------------------------------------------------------------------
// Small controls
// ---------------------------------------------------------------------------

function Text({
  id,
  label,
  value,
  onChange,
  hint,
  area,
  error,
  type,
  placeholder,
  choices,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  area?: boolean;
  error?: string | null;
  type?: string;
  /** An example. Never a value: it is gone as soon as anything is typed, and is not saved. */
  placeholder?: string;
  /** Offered while typing. Anything can still be typed. */
  choices?: readonly string[];
}) {
  const mode = inputModeFor(id);
  return (
    <div className="mt-4">
      <label htmlFor={id} className="block text-sm font-bold text-navy-900">
        {label}
      </label>
      {area ? (
        <textarea id={id} rows={3} value={value} onChange={(e) => onChange(e.target.value)} className={input} aria-invalid={Boolean(error)} />
      ) : (
        <input
          id={id}
          type={type ?? "text"}
          inputMode={mode}
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={input}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          placeholder={placeholder}
          list={choices?.length ? `${id}-choices` : undefined}
        />
      )}
      {choices && choices.length > 0 && <datalist id={`${id}-choices`}>{choices.map((choice) => <option key={choice} value={choice} />)}</datalist>}
      {hint && <p className="mt-1 text-xs text-navy-600">{hint}</p>}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs font-semibold text-flame-700">
          {error}
        </p>
      )}
    </div>
  );
}

function DateField({ id, label, value, onChange, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const iso = ukToIso(value);
  // A value that is not a real date is shown as typed, never silently changed.
  if (value.trim() !== "" && iso === "") {
    return <Text id={id} label={`${label} (dd/mm/yyyy)`} value={value} onChange={onChange} hint={hint ?? "This is not a valid date. Correct it, or clear it and use the date picker."} error="Not a valid date" />;
  }
  return (
    <div className="mt-4">
      <label htmlFor={id} className="block text-sm font-bold text-navy-900">
        {label}
      </label>
      <input id={id} type="date" value={iso} onChange={(e) => onChange(isoToUk(e.target.value))} className={input} />
      {hint && <p className="mt-1 text-xs text-navy-600">{hint}</p>}
    </div>
  );
}

function Segmented({
  id,
  label,
  options,
  value,
  onChange,
  hint,
  columns,
}: {
  id: string;
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  columns?: number;
}) {
  return (
    <div className="mt-4">
      <p id={`${id}-label`} className="text-sm font-bold text-navy-900">
        {label}
      </p>
      <div id={id} role="radiogroup" aria-labelledby={`${id}-label`} tabIndex={-1} className="mt-1 grid gap-2" style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(selected ? "" : option.value)}
              className={
                selected
                  ? "min-h-12 rounded-xl border-2 border-navy-900 bg-navy-900 px-2 text-sm font-extrabold text-white"
                  : "min-h-12 rounded-xl border-2 border-navy-300 bg-white px-2 text-sm font-bold text-navy-900"
              }
            >
              {option.label}
            </button>
          );
        })}
      </div>
      {value === "" && <p className="mt-1 text-xs text-navy-600">{hint ?? "Not answered yet."}</p>}
    </div>
  );
}

/** Something already filled in, shown as one line until it needs changing. */
function Fold({ title, summary, startOpen, children }: { title: string; summary: React.ReactNode; startOpen: boolean; children: React.ReactNode }) {
  // Decided once: a group must not fold itself up under somebody typing in it.
  const [open, setOpen] = useState(startOpen);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="mt-3 rounded-2xl border-2 border-navy-200 bg-white px-4 py-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <span className="block text-xs font-bold text-navy-600">{title}</span>
          <span className="block whitespace-pre-line text-sm font-semibold text-navy-900">{summary}</span>
        </span>
        <span className="shrink-0 text-sm font-bold text-flame-700 underline">{open ? "Close" : "Change"}</span>
      </summary>
      <div className="pb-2">{children}</div>
    </details>
  );
}

const yn = [{ value: "Yes", label: "Yes" }, { value: "No", label: "No" }];
const ynna = [{ value: "Yes", label: "Yes" }, { value: "No", label: "No" }, { value: "N/A", label: "N/A" }];

function savePill(state: SaveState, savedAt: Date | null): { text: string; tone: string } {
  switch (state) {
    case "loading":
      return { text: "Loading…", tone: "bg-navy-100 text-navy-800" };
    case "saved":
      return { text: savedAt ? `Saved ${savedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : "Saved", tone: "bg-trust-50 text-trust-600" };
    case "unsaved":
      return { text: "Not saved yet", tone: "bg-flame-400/20 text-navy-900" };
    case "saving":
      return { text: "Saving…", tone: "bg-navy-100 text-navy-800" };
    case "failed":
      return { text: "NOT saved", tone: "bg-flame-500 text-white" };
    case "conflict":
      return { text: "NOT saved — conflict", tone: "bg-flame-500 text-white" };
    case "submitted":
      return { text: "Sent to the office", tone: "bg-trust-50 text-trust-600" };
  }
}

// ---------------------------------------------------------------------------
// The editor
// ---------------------------------------------------------------------------

type Submit =
  | { phase: "idle" }
  | { phase: "working"; text: string }
  | { phase: "error"; message: string; missing: string[] }
  | { phase: "confirm_address" };

export function CertificateEditor({
  jobId,
  occupancy,
  includesService,
  office = null,
  canRelease = false,
  startAt = "details",
}: {
  jobId: string;
  /** What the agency declared for this property, when an access arrangement exists. */
  occupancy: "occupied" | "vacant" | "unconfirmed" | null;
  /** The booking includes a boiler service, so a boiler starts as serviced. */
  includesService: boolean;
  /** Set when the office is copying a paper certificate. `signer` is who did the inspection, or null when nobody is on the job. */
  office?: { signer: string | null } | null;
  /** A lead engineer checks the finished PDF and releases it themselves, on the job page. */
  canRelease?: boolean;
  /** Where the form opens: at the signature when that is all that is left. */
  startAt?: StepId;
}) {
  const router = useRouter();
  const home = office ? `/admin/jobs/${jobId}` : `/engineer/jobs/${jobId}`;
  const draft = useCertificateDraft(jobId);
  const { model, setField, replaceFields } = draft;
  const f = model.fields;
  const get = (id: string) => f[id] ?? "";

  const [step, setStep] = useState<StepId>(startAt);
  const [editing, setEditing] = useState<number | null>(null);
  const [signing, setSigning] = useState<"issued" | "received" | null>(null);
  const [signError, setSignError] = useState<string | null>(null);
  const [received, setReceived] = useState<"present" | "absent" | null>(null);
  const [submit, setSubmit] = useState<Submit>({ phase: "idle" });
  const [preview, setPreview] = useState<{ image: string | null; loading: boolean; error: string | null } | null>(null);
  const [zoom, setZoom] = useState(false);
  const submissionKey = useRef<string | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const topRef = useRef<HTMLDivElement | null>(null);

  const signed = useMemo(() => ({ issued: Boolean(model.signatures.issued), received: Boolean(model.signatures.received) }), [model.signatures]);
  const allIssues = useMemo(() => reviewIssues(f, signed), [f, signed]);
  const recorded = useMemo(() => summariseDraft(f).recorded, [f]);
  // Choosing "Nobody was present" answers the recipient note; it is not persisted
  // (no field carries it), so after a reload the note simply returns.
  const issues = useMemo(() => allIssues.filter((i) => !(i.id === "received" && received === "absent")), [allIssues, received]);
  const blocking = blockingIssues(issues);
  /** The office has done its part: only the engineer's own mark is missing. */
  const readyForEngineer = office?.signer != null && blocking.length > 0 && blocking.every((i) => i.id === "sig-issued");
  const listed = readyForEngineer ? issues.filter((i) => i.id !== "sig-issued") : issues;
  const locked = model.submitted || !model.canSubmit;

  // Whether anyone received the certificate: derived from data, set only by a choice.
  const receivedChoice = received ?? (get("receivedPrintName").trim() || signed.received ? "present" : null);

  // After a step or appliance change, move focus where the engineer was sent.
  useEffect(() => {
    if (!pendingFocus.current) return;
    const id = pendingFocus.current;
    const timer = setTimeout(() => {
      const el = document.getElementById(id);
      if (el) {
        const folded = el.closest("details");
        if (folded) folded.open = true;
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        el.focus({ preventScroll: true });
        pendingFocus.current = null;
      }
    }, 80);
    return () => clearTimeout(timer);
  });

  const goStep = useCallback((next: StepId) => {
    setStep(next);
    setEditing(null);
    topRef.current?.scrollIntoView({ block: "start" });
  }, []);

  const goToIssue = useCallback(
    (issue: Issue) => {
      pendingFocus.current = issue.target === "sig:issued" ? "sig-issued-button" : issue.target;
      setStep(issue.step);
      const match = /^app_(\d)_/.exec(issue.target);
      setEditing(match ? Number(match[1]) : null);
    },
    [],
  );

  // ------------------------------------------------------------ appliances
  const rows = usedApplianceRows(f);
  const addAppliance = (kind: ApplianceKind) => {
    const row = nextFreeRow(f);
    if (row === null) return;
    replaceFields(withAppliance(f, row, kind, includesService));
    setEditing(row);
    pendingFocus.current = key(row, kind === "other" ? "type" : "make");
  };

  const deleteAppliance = (row: number) => {
    replaceFields(removeAppliance(f, row));
    setEditing(null);
  };

  // --------------------------------------------------------------- details
  const sameAddress = get("landlordAddress") !== "" && get("landlordAddress") === get("jobAddress") && get("landlordPostcode") === get("jobPostcode");
  /** While the customer's address is the property's, correcting one corrects both. */
  const setProperty = (id: "jobAddress" | "jobPostcode", value: string) =>
    replaceFields({ ...f, [id]: value, ...(sameAddress ? { [id === "jobAddress" ? "landlordAddress" : "landlordPostcode"]: value } : {}) });
  /** The next inspection follows the inspection date until somebody types their own. */
  const setInspected = (value: string) => {
    const follows = get("nextInspection") === "" || get("nextInspection") === nextInspectionFor(get("sigDate"));
    replaceFields({ ...f, sigDate: value, ...(follows ? { nextInspection: nextInspectionFor(value) } : {}) });
  };
  const blank = (...ids: string[]) => ids.some((id) => get(id).trim() === "");
  const summary = (...ids: string[]) => ids.map(get).map((v) => v.trim()).filter(Boolean).join("\n") || "Nothing yet";

  // ------------------------------------------------------------ signatures
  const applySignature = async (role: "issued" | "received", dataUrl: string) => {
    setSignError(null);
    const result = await draft.sign(role, dataUrl);
    if (!result.ok) setSignError(result.error ?? "The signature was not added.");
    setSigning(null);
  };
  const clearSignature = async (role: "issued" | "received") => {
    setSignError(null);
    const result = await draft.sign(role, null);
    if (!result.ok) setSignError(result.error ?? "The signature was not cleared.");
  };

  const chooseReceived = async (choice: "present" | "absent") => {
    setReceived(choice);
    if (choice === "absent") {
      if (signed.received) await clearSignature("received");
      if (get("receivedPrintName")) setField("receivedPrintName", "");
    }
  };

  const leaveForSigning = async () => {
    if (submit.phase === "working") return;
    setSubmit({ phase: "working", text: "Saving…" });
    if (await draft.saveNow()) router.push(home);
    else setSubmit({ phase: "error", message: "The record could not be saved. Your work is still on this screen. Check the connection and try again.", missing: [] });
  };

  // ---------------------------------------------------------------- preview
  const openPreview = async () => {
    // The whole sheet is too small to read on a phone, so it opens close up there and scrolls.
    setZoom(window.innerWidth < 640);
    setPreview({ image: null, loading: true, error: null });
    const saved = await draft.saveNow();
    if (!saved) {
      setPreview({ image: null, loading: false, error: "Your changes could not be saved yet, so the preview would not match. Check the connection and try again." });
      return;
    }
    try {
      const revisionBefore = draft.currentRevision();
      const drawn = await drawCertificate(jobId);
      if (drawn.revision !== revisionBefore || !draft.isClean()) {
        setPreview({ image: null, loading: false, error: "The record changed while the preview was being drawn, so it may not match. Close this and open the preview again." });
        return;
      }
      setPreview({ image: drawn.preview, loading: false, error: drawn.preview ? null : "The preview could not be drawn." });
    } catch (error) {
      setPreview({ image: null, loading: false, error: error instanceof Error ? error.message : "The preview could not be drawn." });
    }
  };

  // ------------------------------------------------------------ submission
  const submitForReview = async (addressAcknowledged = false) => {
    if (submit.phase === "working") return;
    const first = blocking[0];
    if (first) {
      setSubmit({ phase: "idle" });
      goToIssue(first);
      return;
    }
    const blankLandlord = issues.find((i) => i.id === "landlord-address");
    if (blankLandlord && !addressAcknowledged) {
      setSubmit({ phase: "confirm_address" });
      return;
    }

    if (!submissionKey.current) submissionKey.current = crypto.randomUUID();
    setSubmit({ phase: "working", text: "Saving your record…" });
    try {
      const saved = await draft.saveNow();
      if (!saved || !draft.isClean()) {
        setSubmit({ phase: "error", message: "The record could not be saved, so nothing was sent. Your work is still on this screen. Check the connection and try again.", missing: [] });
        return;
      }
      const revisionBefore = draft.currentRevision();

      setSubmit({ phase: "working", text: "Drawing the certificate…" });
      const drawn = await drawCertificate(jobId);
      if (drawn.revision !== revisionBefore || !draft.isClean()) {
        setSubmit({ phase: "error", message: "The record changed while the certificate was being drawn, so nothing was sent. Press Submit again.", missing: [] });
        return;
      }
      if (!drawn.signed.issued) {
        setSubmit({ phase: "error", message: "The drawn certificate has no engineer signature. Sign it again and submit.", missing: [] });
        return;
      }

      setSubmit({ phase: "working", text: canRelease ? "Finishing the PDF…" : "Sending to the office…" });
      const form = new FormData();
      form.append("pdf", drawn.blob, drawn.filename);
      form.append("submissionKey", submissionKey.current);
      form.append("revision", String(drawn.revision));
      const response = await fetch(`/api/engineer/jobs/${encodeURIComponent(jobId)}/certificate/submission`, { method: "POST", body: form });
      const body = (await response.json().catch(() => ({}))) as { error?: string; missing?: string[] };
      if (!response.ok) {
        setSubmit({
          phase: "error",
          message: `${body.error || "The submission did not go through."} Your draft is saved, and sending again will not create a second record.`,
          missing: body.missing ?? [],
        });
        return;
      }
      submissionKey.current = null;
      draft.markSubmitted();
      setSubmit({ phase: "idle" });
    } catch (error) {
      setSubmit({
        phase: "error",
        message: `${error instanceof Error ? error.message : "Something went wrong."} Your draft is saved and nothing has been lost. Sending again will not create a second record.`,
        missing: [],
      });
    }
  };

  // ================================================================ render
  if (model.phase === "loading") {
    return <p role="status" className="mt-6 text-base font-bold text-navy-900">Loading this job…</p>;
  }
  if (model.phase === "error") {
    return (
      <div role="alert" className="mt-6 rounded-2xl border-2 border-flame-500 bg-flame-400/10 p-5 text-base text-navy-900">
        <p className="font-bold">{model.loadError}</p>
        <p className="mt-2"><Link href={office ? "/admin/jobs" : "/engineer"} className="font-bold underline">{office ? "Back to jobs" : "Back to today"}</Link></p>
      </div>
    );
  }

  const pill = savePill(model.save, model.savedAt);
  const stepIndex = EDITOR_STEPS.findIndex((s) => s.id === step);

  if (model.submitted) {
    return (
      <div ref={topRef} className="mt-6 rounded-2xl border-2 border-trust-600 bg-trust-50 p-6">
        <h1 className="text-xl font-extrabold text-navy-900">{office ? "Signed and sent" : canRelease ? "Signed. One more step" : "Sent to the office"}</h1>
        <p className="mt-2 text-base text-navy-800">
          {model.reference} is {office ? "ready for you to read and release on the job" : canRelease ? "ready for you to check and release" : "waiting for the office to review it"}. It has <strong>not</strong> been issued or released to the agency, and nobody has been emailed.
        </p>
        <Link href={canRelease && !office ? `${home}#release` : home} className={`${bigButton} mt-5 block bg-navy-900 text-center text-white`}>
          {canRelease && !office ? "Check it and release it" : "Back to the job"}
        </Link>
      </div>
    );
  }

  return (
    <div ref={topRef}>
      {/* Header: where you are, and whether it is saved */}
      <div className="sticky top-0 z-30 -mx-4 border-b-2 border-navy-200 bg-white px-4 py-2">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <Link href={home} className="-my-2 inline-flex min-h-11 items-center text-xs font-bold text-flame-700 underline">
              ← Job {model.reference}
            </Link>
            <h1 className="truncate text-lg font-extrabold text-navy-900">Gas safety record</h1>
          </div>
          <p role="status" aria-live="polite" className={`shrink-0 rounded-full px-3 py-1 text-sm font-extrabold ${pill.tone}`}>
            {pill.text}
          </p>
        </div>
        <nav aria-label="Steps" className="mt-1">
          <ol className="grid grid-cols-[1.05fr_1.4fr_1.05fr_0.8fr_1.05fr] gap-1 sm:gap-2">
            {EDITOR_STEPS.map((s) => {
              const stepIssues = blocking.filter((i) => i.step === s.id).length;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => goStep(s.id)}
                    aria-current={step === s.id ? "step" : undefined}
                    className={
                      step === s.id
                        ? "relative min-h-11 w-full whitespace-nowrap rounded-xl border-2 border-navy-900 bg-navy-900 text-xs font-extrabold text-white sm:text-sm"
                        : "relative min-h-11 w-full whitespace-nowrap rounded-xl border-2 border-navy-300 text-xs font-bold text-navy-900 sm:text-sm"
                    }
                  >
                    {s.label}
                    {stepIssues > 0 && step !== s.id && <span className="absolute right-1 top-0 text-[0.625rem] leading-4 text-flame-700" aria-label={`${stepIssues} to fix`}>●</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      </div>

      {/* Honest state banners */}
      {(model.save === "failed" || model.save === "conflict") && model.saveDetail && (
        <div role="alert" className="mt-4 rounded-2xl border-2 border-flame-500 bg-flame-400/10 p-4 text-sm font-semibold text-navy-900">
          <p>{model.saveDetail}</p>
          {model.save === "failed" && (
            <button type="button" onClick={() => void draft.saveNow()} className="mt-3 min-h-12 rounded-xl bg-navy-900 px-5 text-sm font-extrabold text-white">
              Try saving again
            </button>
          )}
          {model.save === "conflict" && (
            <div className="mt-3 grid gap-2">
              <button type="button" onClick={() => void draft.reloadFromServer()} className="min-h-12 rounded-xl bg-navy-900 px-5 text-sm font-extrabold text-white">
                Load the saved version (discard what is on this screen)
              </button>
              <button type="button" onClick={() => void draft.overwriteWithMine()} className="min-h-12 rounded-xl border-2 border-navy-900 px-5 text-sm font-extrabold text-navy-900">
                Keep mine and replace the other save
              </button>
            </div>
          )}
        </div>
      )}
      {model.clearedNotice && (
        <p role="status" className="mt-4 rounded-2xl border-2 border-flame-500 bg-flame-400/10 p-4 text-sm font-semibold text-navy-900">{model.clearedNotice}</p>
      )}
      {model.returned && (
        <div className="mt-4 rounded-2xl border-2 border-flame-500 bg-flame-400/10 p-4 text-sm text-navy-900">
          <p className="font-extrabold">The office sent this back for correction</p>
          <p className="mt-1 whitespace-pre-wrap">{model.returned.reason}</p>
          <p className="mt-2 text-xs">Your readings are still here. Correct what is wrong, <strong>sign again</strong> (the signatures were cleared) and submit. The original is kept and nothing has been issued.</p>
        </div>
      )}
      {!model.canSubmit && (
        <p role="alert" className="mt-4 rounded-2xl border-2 border-flame-500 bg-flame-400/10 p-4 text-sm font-semibold text-navy-900">
          {office ? "Record the visit as finished on the job first. Nothing can be saved here until then." : "Start the visit on the job screen first. Nothing can be saved or submitted until you have; anything typed here before then is lost if you leave."}
        </p>
      )}

      <fieldset disabled={locked} className="min-w-0 pb-28">
        {step === "details" && (
          <section aria-labelledby="s-details">
            <h2 id="s-details" className="mt-5 text-lg font-extrabold text-navy-900">Check the details</h2>
            <p className="text-sm text-navy-700">{office ? "Filled in from the job. Check it against the paper certificate, then go to the appliances." : "Filled in from the job. If it is all right, go to the appliances."}</p>

            <DateField id="sigDate" label="Inspection date" value={get("sigDate")} onChange={setInspected} hint={office ? "The day of the appointment. Change it if the paper says another day." : "The day of the appointment. Change it if you inspected on another day."} />
            <Fold title="Certificate number and next inspection" summary={[get("certNo") || "No number yet", get("nextInspection") && `Next due ${get("nextInspection")}`].filter(Boolean).join("\n")} startOpen={blank("certNo")}>
              <Text id="certNo" label="Certificate number" value={get("certNo")} onChange={(v) => setField("certNo", v)} hint="The job’s reference, as on past certificates." />
              <DateField id="nextInspection" label="Next inspection due" value={get("nextInspection")} onChange={(v) => setField("nextInspection", v)} hint="A year from the inspection, less a day. The office confirms it when it issues the record." />
            </Fold>
            <Fold title="Property inspected" summary={summary("jobName", "jobAddress", "jobPostcode")} startOpen={blank("jobAddress", "jobPostcode")}>
              <Text id="jobName" label="Name" value={get("jobName")} onChange={(v) => setField("jobName", v)} />
              <Text id="jobAddress" label="Address" area value={get("jobAddress")} onChange={(v) => setProperty("jobAddress", v)} />
              <Text id="jobPostcode" label="Postcode" value={get("jobPostcode")} onChange={(v) => setProperty("jobPostcode", v)} />
              <Text id="jobTel" label="Occupier's phone" value={get("jobTel")} onChange={(v) => setField("jobTel", v)} hint={occupancy === "vacant" ? "The agency declared this property vacant: leave blank unless you were given a number." : undefined} />
            </Fold>
            <Fold title="Issued to (customer or landlord)" summary={sameAddress ? `${summary("landlordName", "landlordCompany")}\nSame address as the property` : summary("landlordName", "landlordCompany", "landlordAddress", "landlordPostcode")} startOpen={blank("landlordName", "landlordAddress")}>
              <Text id="landlordName" label="Name" value={get("landlordName")} onChange={(v) => setField("landlordName", v)} />
              <Text id="landlordCompany" label="Company" value={get("landlordCompany")} onChange={(v) => setField("landlordCompany", v)} />
              <label className="mt-4 flex min-h-11 items-center gap-3 text-sm font-bold text-navy-900">
                <input
                  type="checkbox"
                  checked={sameAddress}
                  onChange={(e) => replaceFields({ ...f, landlordAddress: e.target.checked ? get("jobAddress") : "", landlordPostcode: e.target.checked ? get("jobPostcode") : "" })}
                />
                Same address as the property
              </label>
              {!sameAddress && (
                <>
                  <Text id="landlordAddress" label="Address" area value={get("landlordAddress")} onChange={(v) => setField("landlordAddress", v)} />
                  <Text id="landlordPostcode" label="Postcode" value={get("landlordPostcode")} onChange={(v) => setField("landlordPostcode", v)} />
                </>
              )}
              <Text id="landlordTel" label="Phone" value={get("landlordTel")} onChange={(v) => setField("landlordTel", v)} />
            </Fold>
            <Fold title={office ? "Engineer’s details" : "Your details"} summary={summary("instEngineer", "instCompany", "instGasSafeReg")} startOpen={blank("instEngineer")}>
              <Text id="instEngineer" label="Engineer" value={get("instEngineer")} onChange={(v) => setField("instEngineer", v)} />
              <Text id="instCompany" label="Company" value={get("instCompany")} onChange={(v) => setField("instCompany", v)} />
              <Text id="instAddress" label="Address" area value={get("instAddress")} onChange={(v) => setField("instAddress", v)} />
              <Text id="instPostcode" label="Postcode" value={get("instPostcode")} onChange={(v) => setField("instPostcode", v)} />
              <Text id="instTel" label="Phone" value={get("instTel")} onChange={(v) => setField("instTel", v)} />
              <Text id="instGasSafeReg" label="Gas Safe registration" value={get("instGasSafeReg")} onChange={(v) => setField("instGasSafeReg", v)} />
              <Text id="instIdCard" label="Gas Safe ID card number" value={get("instIdCard")} onChange={(v) => setField("instIdCard", v)} />
            </Fold>
          </section>
        )}

        {step === "appliances" && editing === null && (
          <section aria-labelledby="s-appl">
            <h2 id="s-appl" className="mt-5 text-lg font-extrabold text-navy-900">Appliances</h2>
            {rows.length > 0 && (
              <ul className="mt-3 grid gap-3">
                {rows.map((row) => {
                  const left = applianceGaps(f).filter((gap) => gap.row === row).length;
                  return (
                    <li key={row}>
                      <button
                        type="button"
                        onClick={() => setEditing(row)}
                        className="flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border-2 border-navy-300 bg-white px-4 py-3 text-left"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-base font-extrabold text-navy-900">{applianceTitle(f, row)}</span>
                          <span className={left === 0 ? "block text-sm font-bold text-trust-600" : "block text-sm text-navy-700"}>{left === 0 ? "Complete" : `${left} ${left === 1 ? "answer" : "answers"} still needed`}</span>
                        </span>
                        <span aria-hidden className="text-xl text-navy-600">›</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {nextFreeRow(f) === null ? (
              <p className="mt-4 text-sm text-navy-700">All {MAX_APPLIANCES} rows on the certificate are used.</p>
            ) : (
              <div id="add-appliance" tabIndex={-1} className="mt-5">
                <p className="text-sm font-bold text-navy-900">{rows.length === 0 ? "What did you inspect?" : "Add another"}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {APPLIANCE_KINDS.map(({ kind, label }) => (
                    <button key={kind} type="button" onClick={() => addAppliance(kind)} className="min-h-14 rounded-2xl border-2 border-navy-300 bg-white px-4 text-left text-base font-extrabold text-navy-900">
                      + {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {step === "appliances" && editing !== null && (
          <ApplianceEditor
            row={editing}
            fields={f}
            onField={setField}
            onReplace={replaceFields}
            onDelete={() => deleteAppliance(editing)}
          />
        )}

        {step === "checks" && (
          <section aria-labelledby="s-checks">
            <h2 id="s-checks" className="mt-5 text-lg font-extrabold text-navy-900">Safety checks</h2>
            <p className="text-sm text-navy-700">If you checked all six and they were fine, one tap answers them.</p>
            <AllGood
              done={CERTIFICATE_OUTCOME_FIELDS.every((id) => get(id) === "yes")}
              label="All six satisfactory"
              doneLabel="All six marked satisfactory"
              onClick={() => replaceFields({ ...f, ...ALL_SATISFACTORY })}
            />
            {CERTIFICATE_OUTCOME_FIELDS.map((id) => (
              <Segmented key={id} id={id} label={OUTCOME_LABELS[id]} options={OUTCOME_CHOICES} value={get(id)} onChange={(v) => setField(id, v)} />
            ))}

            <h2 className="mt-8 text-lg font-extrabold text-navy-900">Anything found</h2>
            <p className="text-sm text-navy-700">Leave these blank if there was nothing.</p>
            <Text id="defects" label="Defects identified" area value={get("defects")} onChange={(v) => setField("defects", v)} hint="Number them 1, 2, 3…" />
            <Text id="labelsIssued" label="Warning label or notice issued" area value={get("labelsIssued")} onChange={(v) => setField("labelsIssued", v)} />
            <Text id="comments" label="Comments" area value={get("comments")} onChange={(v) => setField("comments", v)} />
          </section>
        )}

        {step === "sign" && (
          <section aria-labelledby="s-sign">
            <h2 id="s-sign" className="mt-5 text-lg font-extrabold text-navy-900">Sign</h2>

            {office && (
              <div className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-4 text-sm leading-relaxed text-navy-900">
                <p className="font-extrabold">{office.signer ? `${office.signer} signs this, not you` : "The engineer who did the inspection signs this, not you"}</p>
                <p className="mt-1">
                  {office.signer
                    ? "Leave the signature empty and finish the rest. It then shows as ready to sign on their phone. If they are here with you, they can sign on this screen instead."
                    : "No engineer is on this job, so it cannot go to anybody’s phone. They need to sign on this screen."}
                </p>
              </div>
            )}
            <button type="button" onClick={() => void openPreview()} className="mt-4 min-h-12 w-full rounded-xl border-2 border-navy-300 px-4 text-sm font-bold text-navy-900">
              Read the certificate{office ? "" : " before you sign"}
            </button>

            <div className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-4">
              <h3 className="text-base font-extrabold text-navy-900">{office ? "Issued by the engineer" : "Issued by — you"}</h3>
              <Text id="issuedPrintName" label={office ? "Engineer’s printed name" : "Print your name"} value={get("issuedPrintName")} onChange={(v) => setField("issuedPrintName", v)} />
              {get("issuedPrintName") === "" && get("instEngineer") !== "" && (
                <button type="button" onClick={() => setField("issuedPrintName", get("instEngineer"))} className="mt-2 min-h-11 rounded-xl border-2 border-navy-300 px-4 text-sm font-bold text-navy-900">
                  Use “{get("instEngineer")}”
                </button>
              )}
              <SignatureBox
                buttonId="sig-issued-button"
                role="issued"
                signature={model.signatures.issued?.dataUrl ?? null}
                disabled={locked}
                prominent={!office}
                onSign={() => setSigning("issued")}
                onClear={() => void clearSignature("issued")}
              />
            </div>

            <div className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-4">
              <h3 className="text-base font-extrabold text-navy-900">Received by</h3>
              {occupancy === "vacant" && (
                <p className="mt-1 rounded-xl bg-navy-50 p-3 text-sm text-navy-800">The agency declared this property vacant. Unless someone was there to receive it, choose “Nobody was present”.</p>
              )}
              <div id="receivedChoice" role="radiogroup" aria-label="Who received the certificate" tabIndex={-1} className="mt-3 grid gap-2">
                <button type="button" role="radio" aria-checked={receivedChoice === "present"} onClick={() => void chooseReceived("present")} className={receivedChoice === "present" ? "min-h-12 rounded-xl border-2 border-navy-900 bg-navy-900 px-3 text-sm font-extrabold text-white" : "min-h-12 rounded-xl border-2 border-navy-300 px-3 text-sm font-bold text-navy-900"}>
                  Someone was present and received it
                </button>
                <button type="button" role="radio" aria-checked={receivedChoice === "absent"} onClick={() => void chooseReceived("absent")} className={receivedChoice === "absent" ? "min-h-12 rounded-xl border-2 border-navy-900 bg-navy-900 px-3 text-sm font-extrabold text-white" : "min-h-12 rounded-xl border-2 border-navy-300 px-3 text-sm font-bold text-navy-900"}>
                  Nobody was present to receive it
                </button>
              </div>
              {receivedChoice === "absent" && <p className="mt-2 text-sm text-navy-700">Recorded as absent: the “Received by” name and signature stay blank. Nothing is made up.</p>}
              {receivedChoice === "present" && (
                <>
                  <Text id="receivedPrintName" label="Their printed name" value={get("receivedPrintName")} onChange={(v) => setField("receivedPrintName", v)} />
                  <SignatureBox
                    buttonId="sig-received-button"
                    role="received"
                    signature={model.signatures.received?.dataUrl ?? null}
                    disabled={locked}
                    onSign={() => setSigning("received")}
                    onClear={() => void clearSignature("received")}
                  />
                </>
              )}
            </div>
            {signError && <p role="alert" className="mt-3 text-sm font-semibold text-flame-700">{signError}</p>}
            <p className="mt-3 text-xs text-navy-600">Changing a reading or detail after signing removes the signature, because it was put against what the record said before.</p>
          </section>
        )}

        {step === "review" && (
          <section aria-labelledby="s-review">
            <h2 id="s-review" className="mt-5 text-lg font-extrabold text-navy-900">Review and send</h2>
            <p className="text-sm text-navy-700">{office ? "Nothing is issued or sent to the customer from here. You release it on the job once it is signed." : canRelease ? "This finishes the PDF. You then check it and release it to the customer on the next screen." : "Sending files this to the office for review. It does not issue the certificate or send anything to the customer."}</p>

            {readyForEngineer && (
              <p className="mt-4 rounded-2xl bg-trust-50 p-4 text-base font-bold text-navy-900">Everything is filled in. Leave it for {office?.signer} to sign.</p>
            )}
            {listed.length === 0 ? !readyForEngineer && (
              <p className="mt-4 rounded-2xl bg-trust-50 p-4 text-base font-bold text-navy-900">Everything needed is in. You can preview and send it.</p>
            ) : (
              <ul className="mt-4 grid gap-2" aria-label="Things to check">
                {listed.map((issue) => (
                  <li key={issue.id}>
                    <button
                      type="button"
                      onClick={() => goToIssue(issue)}
                      className={
                        issue.blocking
                          ? "flex min-h-14 w-full items-start gap-3 rounded-2xl border-2 border-flame-500 bg-flame-400/10 p-3 text-left"
                          : "flex min-h-14 w-full items-start gap-3 rounded-2xl border-2 border-navy-200 bg-white p-3 text-left"
                      }
                    >
                      <span aria-hidden className={issue.blocking ? "text-flame-700" : "text-navy-500"}>{issue.blocking ? "●" : "○"}</span>
                      <span className="text-sm text-navy-900">
                        <strong>{issue.blocking ? "Must fix: " : "Check: "}</strong>
                        {issue.message}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {recorded.length > 0 && (
              <div className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-4 text-sm text-navy-900" aria-label="Explanations on this record">
                <p className="font-extrabold">Explanations on this record</p>
                {recorded.map((r) => (
                  <div key={r.row} className="mt-2 break-words">
                    <p className="font-bold">Appliance {r.row}: {r.title}</p>
                    {r.notInspected && <p>Not inspected: {r.notInspected}</p>}
                    {r.safeWithoutInspection && <p className="font-semibold">Recorded as safe to use without being inspected.</p>}
                    {r.unsafe && <p>Not safe to use: {r.unsafe}</p>}
                  </div>
                ))}
                <p className="mt-2 text-xs text-navy-700">These print under “Appliance notes” on the certificate and are shown to the office.</p>
              </div>
            )}

            <button type="button" onClick={() => void openPreview()} className={`${bigButton} mt-5 w-full border-2 border-navy-900 text-navy-900`}>
              Preview the certificate
            </button>

            {submit.phase === "confirm_address" && (
              <div role="alert" className="mt-4 rounded-2xl border-2 border-flame-500 bg-flame-400/10 p-4 text-sm text-navy-900">
                <p className="font-extrabold">The landlord&apos;s address or postcode is blank</p>
                <p className="mt-1">{get("landlordAddress") ? "If the postcode really is not known you can send the record as it stands; it will print blank, and the office is told." : "You can send the record as it stands, but the office cannot release the certificate without the landlord's address and will return it to you."}</p>
                <div className="mt-3 grid gap-2">
                  <button type="button" onClick={() => void submitForReview(true)} className="min-h-12 rounded-xl bg-navy-900 px-4 text-sm font-extrabold text-white">Send as it stands</button>
                  <button type="button" onClick={() => { setSubmit({ phase: "idle" }); goStep("details"); pendingFocus.current = get("landlordAddress") ? "landlordPostcode" : "landlordAddress"; }} className="min-h-12 rounded-xl border-2 border-navy-900 px-4 text-sm font-extrabold text-navy-900">Go and type them</button>
                </div>
              </div>
            )}
            {submit.phase === "error" && (
              <div role="alert" className="mt-4 rounded-2xl border-2 border-flame-500 bg-flame-400/10 p-4 text-sm text-navy-900">
                <p className="font-extrabold">Not sent</p>
                <p className="mt-1">{submit.message}</p>
                {submit.missing.length > 0 && <ul className="mt-2 list-disc pl-5">{submit.missing.map((m) => <li key={m}>{m}</li>)}</ul>}
              </div>
            )}
          </section>
        )}
      </fieldset>

      {/* Bottom bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-navy-200 bg-white px-4 py-3 lg:left-[15.5rem]">
        <div className="mx-auto flex max-w-2xl gap-3">
          <button type="button" onClick={() => (editing !== null ? setEditing(null) : goStep(EDITOR_STEPS[Math.max(0, stepIndex - 1)].id))} disabled={stepIndex === 0 && editing === null} className={`${bigButton} flex-1 border-2 border-navy-300 text-navy-900`}>
            Back
          </button>
          {editing !== null ? (
            <button type="button" onClick={() => setEditing(null)} className={`${bigButton} flex-[2] bg-flame-500 text-white`}>Appliance done</button>
          ) : step !== "review" ? (
            <button type="button" onClick={() => goStep(EDITOR_STEPS[Math.min(EDITOR_STEPS.length - 1, stepIndex + 1)].id)} className={`${bigButton} flex-[2] bg-flame-500 text-white`}>
              Next: {EDITOR_STEPS[Math.min(EDITOR_STEPS.length - 1, stepIndex + 1)].label}
            </button>
          ) : readyForEngineer ? (
            <button type="button" onClick={() => void leaveForSigning()} disabled={locked || submit.phase === "working"} className={`${bigButton} flex-[2] bg-flame-500 text-white`}>
              {submit.phase === "working" ? submit.text : "Save, ready to sign"}
            </button>
          ) : (
            <button type="button" onClick={() => void submitForReview(false)} disabled={locked || submit.phase === "working"} className={`${bigButton} flex-[2] bg-flame-500 text-white`}>
              {submit.phase === "working" ? submit.text : blocking.length > 0 ? `Fix ${blocking.length} thing${blocking.length === 1 ? "" : "s"} first` : canRelease ? "Finish and check" : "Submit for review"}
            </button>
          )}
        </div>
      </div>

      {signing && <SignaturePad title={signing === "issued" ? "Sign — issued by" : "Sign — received by"} onCancel={() => setSigning(null)} onUse={(url) => void applySignature(signing, url)} />}

      {preview && (
        <div role="dialog" aria-modal="true" aria-label="Certificate preview" className="fixed inset-0 z-50 flex flex-col bg-white">
          <div className="flex items-center justify-between gap-3 border-b-2 border-navy-200 px-4 py-3">
            <h2 className="text-base font-extrabold text-navy-900">Preview — exactly what will be filed</h2>
            <div className="flex gap-2">
              {preview.image && (
                <button type="button" onClick={() => setZoom((z) => !z)} className="min-h-11 rounded-xl border-2 border-navy-300 px-3 text-sm font-bold">{zoom ? "Fit" : "Zoom"}</button>
              )}
              <button type="button" onClick={() => setPreview(null)} className="min-h-11 rounded-xl bg-navy-900 px-4 text-sm font-extrabold text-white">Close</button>
            </div>
          </div>
          <div className="flex-1 overflow-auto bg-navy-50 p-2">
            {preview.loading && <p role="status" className="p-4 text-base font-bold text-navy-900">Drawing the certificate…</p>}
            {preview.error && <p role="alert" className="p-4 text-base font-bold text-flame-700">{preview.error}</p>}
            {preview.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview.image} alt="The certificate as it will be filed" className={zoom ? "max-w-none" : "w-full"} style={zoom ? { width: "max(250%, 60rem)" } : undefined} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** The one tap that says everything was checked and was fine. It says it only when it is pressed. */
function AllGood({ done, label, doneLabel, onClick }: { done: boolean; label: string; doneLabel: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={done}
      className={done ? `${bigButton} mt-4 w-full border-2 border-trust-600 bg-trust-50 text-navy-900` : `${bigButton} mt-4 w-full bg-flame-500 text-white`}
    >
      {done ? `✓ ${doneLabel}` : label}
    </button>
  );
}

function SignatureBox({
  buttonId,
  role,
  signature,
  disabled,
  prominent = false,
  onSign,
  onClear,
}: {
  /** The one thing left to do on this step. */
  prominent?: boolean;
  buttonId: string;
  role: "issued" | "received";
  signature: string | null;
  disabled: boolean;
  onSign: () => void;
  onClear: () => void;
}) {
  return (
    <div className="mt-4">
      <p className="text-sm font-bold text-navy-900">Signature</p>
      {signature ? (
        <div className="ops-sheet mt-1 rounded-xl border-2 p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={signature} alt={`Signature (${role})`} className="mx-auto max-h-24" />
        </div>
      ) : (
        <p className="mt-1 rounded-xl bg-navy-50 p-3 text-sm text-navy-700">Not signed.</p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button id={buttonId} type="button" onClick={onSign} disabled={disabled} className={`min-h-14 rounded-xl text-base font-extrabold text-white disabled:opacity-50 ${prominent && !signature ? "bg-flame-500" : "bg-navy-900"}`}>
          {signature ? "Sign again" : "Sign"}
        </button>
        <button type="button" onClick={onClear} disabled={disabled || !signature} className="min-h-14 rounded-xl border-2 border-navy-300 text-base font-bold text-navy-900 disabled:opacity-50">
          Clear
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// One appliance
// ---------------------------------------------------------------------------

function ApplianceEditor({
  row,
  fields,
  onField,
  onReplace,
  onDelete,
}: {
  row: number;
  fields: CertificateDraftFields;
  onField: (id: string, value: string) => void;
  onReplace: (next: CertificateDraftFields) => void;
  onDelete: () => void;
}) {
  const get = (column: string) => fields[key(row, column)] ?? "";
  const set = (column: string) => (value: string) => onField(key(row, column), value);
  const flueless = isFlueless(get("flueType"));
  // "Another flue type" chosen but not typed yet.
  const [otherFlue, setOtherFlue] = useState(false);
  const hasLow = ["lowRatio", "lowCO", "lowCO2"].some((c) => get(c).trim() !== "");
  const boiler = isBoilerType(get("type"));
  const notInspected = get("inspected") === "No";
  // A boiler that was inspected must also give heat input and the three high combustion readings.
  const boilerReadings = boiler && !notInspected;
  const answerHint = "An explicit answer is required. N/A is an answer; a blank is not.";
  // A draft carrying FL from before this rule is brought into line when the appliance is opened.
  const stale = flueless && get("visualFlue") !== "N/A";
  useEffect(() => {
    if (stale) onField(key(row, "visualFlue"), "N/A");
  }, [stale, row, onField]);
  const [showLow, setShowLow] = useState(hasLow);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [showCombustion, setShowCombustion] = useState(false);
  const combustion = !flueless || showCombustion || ["highRatio", "highCO", "highCO2"].some((c) => get(c).trim() !== "");
  const passed = fields === allPassed(fields, row) || Object.entries(allPassed(fields, row)).every(([id, value]) => (fields[id] ?? "") === value);

  const reading = (column: string, label: string, unit: string | undefined, example: string, required = false) => (
    <Text
      id={key(row, column)}
      label={`${unit ? `${label} (${unit})` : label}${required && boilerReadings ? "" : ", if taken"}`}
      value={get(column)}
      onChange={set(column)}
      placeholder={`e.g. ${example}`}
      error={readingIssue(get(column)) ?? swappedReading(column, get(column))}
    />
  );
  const chosen = [get("location"), get("type"), get("flueType") && `flue ${get("flueType")}`, get("landlordsAppliance") && `${get("landlordsAppliance")}’s appliance`].filter(Boolean).join(" · ");

  return (
    <section aria-labelledby="s-one">
      <h2 id="s-one" className="mt-5 text-lg font-extrabold text-navy-900">{get("type") || `Appliance ${row}`}</h2>

      <Fold title="Where it is and what kind" summary={chosen || "Not described yet"} startOpen={!get("type") || !get("flueType")}>
        <Text id={key(row, "type")} label="Appliance type" value={get("type")} onChange={set("type")} placeholder="e.g. Boiler, Gas Hob, Gas Fire" />
        <Text id={key(row, "location")} label="Location" value={get("location")} onChange={set("location")} choices={LOCATIONS} />
        <Segmented
          id={`flue-${row}`}
          label="Flue type"
          options={[{ value: "RS", label: "RS room sealed" }, { value: "OF", label: "OF open flue" }, { value: "FL", label: "FL flueless" }, { value: "other", label: "Other" }]}
          columns={2}
          value={otherFlue ? "other" : ["RS", "OF", "FL"].find((code) => code === get("flueType").trim().toUpperCase()) ?? (get("flueType").trim() ? "other" : "")}
          onChange={(v) => {
            setOtherFlue(v === "other");
            onReplace(chooseFlue(fields, row, v === "other" ? "" : v));
          }}
        />
        {(otherFlue || (get("flueType").trim() !== "" && !["RS", "OF", "FL"].includes(get("flueType").trim().toUpperCase()))) && (
          // Stays open while typing, so a word that passes through "Fl" does not take the box away.
          <Text
            id={key(row, "flueType")}
            label="Which flue type"
            value={get("flueType")}
            onChange={(v) => {
              setOtherFlue(true);
              onReplace(chooseFlue(fields, row, v));
            }}
          />
        )}
        <Segmented id={key(row, "landlordsAppliance")} label="Whose appliance is it?" options={APPLIANCE_CHOICES.landlordsAppliance.map((v) => ({ value: v, label: v }))} value={get("landlordsAppliance")} onChange={set("landlordsAppliance")} />
      </Fold>

      <Text id={key(row, "make")} label="Make" value={get("make")} onChange={set("make")} choices={makesFor(get("type"))} placeholder={boiler ? "e.g. Worcester Bosch" : undefined} />
      <Text id={key(row, "model")} label="Model" value={get("model")} onChange={set("model")} />

      <h3 className="mt-7 text-base font-extrabold text-navy-900">Readings</h3>
      {boiler ? (
        <>
          {reading("heatInput", "Heat input", "kW", "24", true)}
          {reading("highRatio", "Combustion ratio", undefined, "0.0008", true)}
          {reading("highCO", "CO", "ppm", "45", true)}
          {reading("highCO2", "CO₂", "%", "9.2", true)}
          {reading("operatingPressure", "Operating pressure", "mbar", "20")}
        </>
      ) : (
        <>
          {reading("operatingPressure", "Operating pressure", "mbar", "20")}
          {reading("heatInput", "Heat input", "kW", "10")}
          {combustion && (
            <>
              {reading("highRatio", "Combustion ratio", undefined, "0.0008")}
              {reading("highCO", "CO", "ppm", "45")}
              {reading("highCO2", "CO₂", "%", "9.2")}
            </>
          )}
        </>
      )}
      {(showLow || hasLow) && (
        <>
          <p className="mt-5 text-sm font-bold text-navy-900">Low combustion reading</p>
          {reading("lowRatio", "Ratio", undefined, "0.0008")}
          {reading("lowCO", "CO", "ppm", "45")}
          {reading("lowCO2", "CO₂", "%", "9.2")}
        </>
      )}
      {!combustion ? (
        <button type="button" onClick={() => setShowCombustion(true)} className="mt-4 min-h-12 rounded-xl border-2 border-navy-300 px-4 text-sm font-bold text-navy-900">Add a combustion reading</button>
      ) : (
        !(showLow || hasLow) && <button type="button" onClick={() => setShowLow(true)} className="mt-4 min-h-12 rounded-xl border-2 border-navy-300 px-4 text-sm font-bold text-navy-900">Add a low combustion reading</button>
      )}

      <h3 className="mt-7 text-base font-extrabold text-navy-900">Your checks</h3>
      <p className="text-sm text-navy-700">One tap if you inspected it and everything was fine. Otherwise answer each one.</p>
      <AllGood done={passed} label="Inspected, all passed, safe to use" doneLabel="Inspected, all passed, safe to use" onClick={() => onReplace(allPassed(fields, row))} />
      <Segmented id={key(row, "inspected")} label="Inspected?" options={yn} value={get("inspected")} onChange={set("inspected")} />
      {notInspected && (
        <>
          <Text
            id={key(row, "inspectedReason")}
            label="Why it was not inspected (required)"
            area
            value={get("inspectedReason")}
            onChange={set("inspectedReason")}
            hint="Specific to this appliance. The assessment is your judgement for this situation."
          />
          <p className="mt-3 rounded-xl border-2 border-flame-500 bg-flame-400/10 p-3 text-sm text-navy-900">
            Every check below still needs an answer you can stand behind. Do not guess and do not mark an unperformed check
            satisfactory. If you cannot determine a required answer, there is no agreed rule for that yet: keep this as a
            draft and speak to the office.
          </p>
        </>
      )}
      <Segmented id={key(row, "safetyDevice")} label="Safety device(s) correct operation" options={ynna} value={get("safetyDevice")} onChange={set("safetyDevice")} hint={answerHint} />
      <Segmented id={key(row, "ventilation")} label="Ventilation provision satisfactory" options={ynna} value={get("ventilation")} onChange={set("ventilation")} hint={answerHint} />
      {flueless ? (
        <p id={key(row, "visualFlue")} tabIndex={-1} className="mt-3 rounded-xl bg-navy-50 p-3 text-sm text-navy-800">
          <strong>Visual condition of flue and termination: N/A.</strong> It has no flue.
        </p>
      ) : (
        <Segmented id={key(row, "visualFlue")} label="Visual condition of flue and termination satisfactory" options={ynna} value={get("visualFlue")} onChange={set("visualFlue")} hint={answerHint} />
      )}
      <Segmented id={key(row, "fluePerformance")} label="Flue performance test" options={ynna} value={get("fluePerformance")} onChange={set("fluePerformance")} hint={answerHint} />
      <Segmented id={key(row, "safeToUse")} label="Appliance safe to use" options={yn} value={get("safeToUse")} onChange={set("safeToUse")} hint="Yes or No." />
      {notInspected && get("safeToUse") === "Yes" && (
        <p className="mt-3 rounded-xl bg-navy-50 p-3 text-sm text-navy-800">
          Recorded as safe to use without being inspected. Your reason above is printed on the record and shown to the office.
        </p>
      )}
      {get("safeToUse") === "No" && (
        <Text
          id={key(row, "unsafeReason")}
          label="Why it is not safe to use (required)"
          area
          value={get("unsafeReason")}
          onChange={set("unsafeReason")}
          hint="Specific to this appliance. Also complete the defects and warning notice boxes on the Checks step. This note does not replace your unsafe-situation procedure."
        />
      )}
      <Segmented id={key(row, "serviced")} label="Appliance serviced on this visit" options={ynna} value={get("serviced")} onChange={set("serviced")} hint={answerHint} />

      <div className="mt-8 grid gap-3">
        {confirmDelete ? (
          <div role="alert" className="rounded-2xl border-2 border-flame-500 bg-flame-400/10 p-4 text-sm text-navy-900">
            <p className="font-extrabold">Remove this appliance and everything entered for it?</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setConfirmDelete(false)} className="min-h-12 rounded-xl border-2 border-navy-300 font-bold">Keep it</button>
              <button type="button" onClick={onDelete} className="min-h-12 rounded-xl bg-flame-500 font-extrabold text-white">Remove</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} className="min-h-12 rounded-2xl border-2 border-navy-300 px-4 text-sm font-bold text-navy-900">Remove this appliance</button>
        )}
      </div>
    </section>
  );
}
