"use client";

import { ScrollCue } from "@/components/ui/ScrollCue";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { CertificateDraftFields } from "@/lib/documents/certificate-draft-fields";
import {
  APPLIANCE_CHOICES,
  APPLIANCE_CHECK_KEYS,
  EDITOR_STEPS,
  MAX_APPLIANCES,
  OUTCOME_CHOICES,
  OUTCOME_LABELS,
  applianceTitle,
  blockingIssues,
  inputModeFor,
  isoToUk,
  setFlueType,
  nextFreeRow,
  readingIssue,
  removeAppliance,
  reviewIssues,
  ukToIso,
  usedApplianceRows,
  type Issue,
  type StepId,
} from "@/lib/documents/certificate-editor";
import { CERTIFICATE_OUTCOME_FIELDS, isBoilerType, isFlueless } from "@/lib/documents/certificate-draft-fields";
import { summariseDraft } from "@/lib/documents/draft-summary";
import { drawCertificate } from "./draw";
import { SignaturePad } from "./SignaturePad";
import { useCertificateDraft, type SaveState } from "./useCertificateDraft";

/**
 * The certificate, entered on a phone.
 *
 * This edits the same server draft the A4 sheet does and files through the same
 * submission route; the A4 layout is the *output* (preview and PDF), drawn by the
 * generator. Nothing here assumes a result: appliance checks and the six outcomes
 * begin blank, the one automatic answer is the stated rule that a flueless (FL) appliance has N/A for visual flue
 * condition, and a signature is only ever drawn by the person signing.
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
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  area?: boolean;
  error?: string | null;
  type?: string;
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
        />
      )}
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
}: {
  id: string;
  label: string;
  options: readonly { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  hint?: string;
}) {
  return (
    <div className="mt-4">
      <p id={`${id}-label`} className="text-sm font-bold text-navy-900">
        {label}
      </p>
      <div id={id} role="radiogroup" aria-labelledby={`${id}-label`} tabIndex={-1} className="mt-1 grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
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
}: {
  jobId: string;
  /** What the agency declared for this property, when an access arrangement exists. */
  occupancy: "occupied" | "vacant" | "unconfirmed" | null;
}) {
  const draft = useCertificateDraft(jobId);
  const { model, setField, replaceFields } = draft;
  const f = model.fields;
  const get = (id: string) => f[id] ?? "";

  const [step, setStep] = useState<StepId>("details");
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
  const addAppliance = () => {
    const row = nextFreeRow(f);
    if (row === null) return;
    // A new row needs a first character to exist (a row with nothing is "free").
    // The location is the natural first answer; it starts as a single space-free
    // marker the engineer replaces, so nothing is assumed about the appliance.
    replaceFields({ ...f, [key(row, "location")]: "" });
    setEditing(row);
    pendingFocus.current = key(row, "location");
    setDraftRows((current) => new Set(current).add(row));
  };
  // Rows opened this session but not yet containing anything still show as cards.
  const [draftRows, setDraftRows] = useState<Set<number>>(new Set());
  const visibleRows = useMemo(
    () => [...new Set([...rows, ...draftRows])].filter((r) => r >= 1 && r <= MAX_APPLIANCES).sort((a, b) => a - b),
    [rows, draftRows],
  );

  const deleteAppliance = (row: number) => {
    replaceFields(removeAppliance(f, row));
    setDraftRows(new Set());
    setEditing(null);
  };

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

  // ---------------------------------------------------------------- preview
  const openPreview = async () => {
    setZoom(false);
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

      setSubmit({ phase: "working", text: "Sending to the office…" });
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
        <p className="mt-2"><Link href="/engineer" className="font-bold underline">Back to today</Link></p>
      </div>
    );
  }

  const pill = savePill(model.save, model.savedAt);
  const stepIndex = EDITOR_STEPS.findIndex((s) => s.id === step);

  if (model.submitted) {
    return (
      <div ref={topRef} className="mt-6 rounded-2xl border-2 border-trust-600 bg-trust-50 p-6">
        <h1 className="text-xl font-extrabold text-navy-900">Sent to the office</h1>
        <p className="mt-2 text-base text-navy-800">
          {model.reference} is waiting for the office to review it. It has <strong>not</strong> been issued or released to the agency, and nobody has been emailed.
        </p>
        <Link href={`/engineer/jobs/${jobId}`} className={`${bigButton} mt-5 block bg-navy-900 text-center text-white`}>
          Back to the job
        </Link>
      </div>
    );
  }

  return (
    <div ref={topRef}>
      {/* Header: where you are, and whether it is saved */}
      <div className="sticky top-0 z-30 -mx-4 border-b-2 border-navy-200 bg-white px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <Link href={`/engineer/jobs/${jobId}`} className="text-xs font-bold text-flame-700 underline">
              ← Job {model.reference}
            </Link>
            <h1 className="truncate text-lg font-extrabold text-navy-900">Gas safety record</h1>
          </div>
          <p role="status" aria-live="polite" className={`shrink-0 rounded-full px-3 py-1 text-sm font-extrabold ${pill.tone}`}>
            {pill.text}
          </p>
        </div>
        <nav aria-label="Steps" className="-mx-4 mt-2">
          <ScrollCue label="steps" currentKey={step}>
          <ol className="flex gap-2">
            {EDITOR_STEPS.map((s, index) => {
              const stepIssues = blocking.filter((i) => i.step === s.id).length;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => goStep(s.id)}
                    aria-current={step === s.id ? "step" : undefined}
                    className={
                      step === s.id
                        ? "min-h-11 whitespace-nowrap rounded-full bg-navy-900 px-4 text-sm font-extrabold text-white"
                        : "min-h-11 whitespace-nowrap rounded-full border-2 border-navy-300 px-4 text-sm font-bold text-navy-900"
                    }
                  >
                    {index + 1}. {s.label}
                    {stepIssues > 0 && step !== s.id && <span className="ml-1 text-flame-700" aria-label={`${stepIssues} to fix`}>●</span>}
                  </button>
                </li>
              );
            })}
          </ol>
          </ScrollCue>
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
          Start the visit on the job screen first. Nothing can be saved or submitted until you have; anything typed here before then is lost if you leave.
        </p>
      )}

      <fieldset disabled={locked} className="min-w-0 pb-28">
        {step === "details" && (
          <section aria-labelledby="s-details">
            <h2 id="s-details" className="mt-5 text-lg font-extrabold text-navy-900">Check the details</h2>
            <p className="text-sm text-navy-700">These came from the job. Correct anything that is wrong; what you type here is what is printed.</p>

            <h3 className="mt-5 text-sm font-extrabold uppercase tracking-wide text-navy-600">This certificate</h3>
            <Text id="certNo" label="Certificate number" value={get("certNo")} onChange={(v) => setField("certNo", v)} hint="Exactly as it should print. No numbering scheme is assumed." />
            <DateField id="sigDate" label="Inspection date" value={get("sigDate")} onChange={(v) => setField("sigDate", v)} hint="The day you carried out the inspection. Never filled in for you." />

            <h3 className="mt-7 text-sm font-extrabold uppercase tracking-wide text-navy-600">Property inspected</h3>
            <Text id="jobName" label="Property name" value={get("jobName")} onChange={(v) => setField("jobName", v)} />
            <Text id="jobAddress" label="Address" area value={get("jobAddress")} onChange={(v) => setField("jobAddress", v)} />
            <Text id="jobPostcode" label="Postcode" value={get("jobPostcode")} onChange={(v) => setField("jobPostcode", v)} />
            <Text id="jobTel" label="Occupier's phone" value={get("jobTel")} onChange={(v) => setField("jobTel", v)} hint={occupancy === "vacant" ? "The agency declared this property vacant: leave blank unless you were given a number." : undefined} />

            <h3 className="mt-7 text-sm font-extrabold uppercase tracking-wide text-navy-600">Issued to (customer / landlord)</h3>
            <Text id="landlordName" label="Name" value={get("landlordName")} onChange={(v) => setField("landlordName", v)} />
            <Text id="landlordCompany" label="Company" value={get("landlordCompany")} onChange={(v) => setField("landlordCompany", v)} />
            <Text id="landlordAddress" label="Address" area value={get("landlordAddress")} onChange={(v) => setField("landlordAddress", v)} hint="BSCJ does not hold this. Type it if you have it; it is not copied from the property." />
            <Text id="landlordPostcode" label="Postcode" value={get("landlordPostcode")} onChange={(v) => setField("landlordPostcode", v)} />
            <Text id="landlordTel" label="Phone" value={get("landlordTel")} onChange={(v) => setField("landlordTel", v)} />

            <h3 className="mt-7 text-sm font-extrabold uppercase tracking-wide text-navy-600">Your details</h3>
            <Text id="instEngineer" label="Engineer" value={get("instEngineer")} onChange={(v) => setField("instEngineer", v)} />
            <Text id="instCompany" label="Company" value={get("instCompany")} onChange={(v) => setField("instCompany", v)} />
            <Text id="instAddress" label="Address" area value={get("instAddress")} onChange={(v) => setField("instAddress", v)} />
            <Text id="instPostcode" label="Postcode" value={get("instPostcode")} onChange={(v) => setField("instPostcode", v)} />
            <Text id="instTel" label="Phone" value={get("instTel")} onChange={(v) => setField("instTel", v)} />
            <Text id="instGasSafeReg" label="Gas Safe registration" value={get("instGasSafeReg")} onChange={(v) => setField("instGasSafeReg", v)} />
            <Text id="instIdCard" label="Gas Safe ID card number" value={get("instIdCard")} onChange={(v) => setField("instIdCard", v)} />
          </section>
        )}

        {step === "appliances" && editing === null && (
          <section aria-labelledby="s-appl">
            <h2 id="s-appl" className="mt-5 text-lg font-extrabold text-navy-900">Appliances</h2>
            <p className="text-sm text-navy-700">One at a time, up to {MAX_APPLIANCES}. Tap one to enter or correct it.</p>
            <ul className="mt-4 grid gap-3">
              {visibleRows.map((row) => {
                const answered = APPLIANCE_CHECK_KEYS.filter((c) => get(key(row, c)).trim()).length;
                return (
                  <li key={row}>
                    <button
                      type="button"
                      onClick={() => setEditing(row)}
                      className="flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border-2 border-navy-300 bg-white px-4 py-3 text-left"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-base font-extrabold text-navy-900">{applianceTitle(f, row)}</span>
                        <span className="block text-xs text-navy-600">{answered} of {APPLIANCE_CHECK_KEYS.length} checks answered</span>
                      </span>
                      <span aria-hidden className="text-xl text-navy-600">›</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {visibleRows.length === 0 && <p className="mt-4 text-sm text-navy-700">No appliance yet. A record needs at least one.</p>}
            <button
              id="add-appliance"
              type="button"
              onClick={addAppliance}
              disabled={nextFreeRow(f) === null && draftRows.size === 0 ? true : visibleRows.length >= MAX_APPLIANCES}
              className={`${bigButton} mt-5 w-full bg-flame-500 text-white`}
            >
              {visibleRows.length >= MAX_APPLIANCES ? "All six rows are used" : "Add an appliance"}
            </button>
          </section>
        )}

        {step === "appliances" && editing !== null && (
          <ApplianceEditor
            row={editing}
            fields={f}
            onField={setField}
            onReplace={replaceFields}
            onDone={() => setEditing(null)}
            onDelete={() => deleteAppliance(editing)}
          />
        )}

        {step === "checks" && (
          <section aria-labelledby="s-checks">
            <h2 id="s-checks" className="mt-5 text-lg font-extrabold text-navy-900">Safety checks</h2>
            <p className="text-sm text-navy-700">All six need an answer. None is filled in for you.</p>
            {CERTIFICATE_OUTCOME_FIELDS.map((id) => (
              <Segmented key={id} id={id} label={OUTCOME_LABELS[id]} options={OUTCOME_CHOICES} value={get(id)} onChange={(v) => setField(id, v)} hint="Choose Satisfactory or Not satisfactory." />
            ))}
          </section>
        )}

        {step === "findings" && (
          <section aria-labelledby="s-findings">
            <h2 id="s-findings" className="mt-5 text-lg font-extrabold text-navy-900">Findings</h2>
            <Text id="defects" label="Defects identified" area value={get("defects")} onChange={(v) => setField("defects", v)} hint="Number them 1, 2, 3… Leave blank if there are none." />
            <Text id="labelsIssued" label="Warning label or notice issued" area value={get("labelsIssued")} onChange={(v) => setField("labelsIssued", v)} hint="Leave blank if none." />
            <DateField id="nextInspection" label="Next inspection due" value={get("nextInspection")} onChange={(v) => setField("nextInspection", v)} hint="Optional. The office confirms the renewal date when it releases the record." />
            <Text id="comments" label="Comments" area value={get("comments")} onChange={(v) => setField("comments", v)} />
          </section>
        )}

        {step === "sign" && (
          <section aria-labelledby="s-sign">
            <h2 id="s-sign" className="mt-5 text-lg font-extrabold text-navy-900">Sign</h2>

            <div className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-4">
              <h3 className="text-base font-extrabold text-navy-900">Issued by — you</h3>
              <Text id="issuedPrintName" label="Print your name" value={get("issuedPrintName")} onChange={(v) => setField("issuedPrintName", v)} />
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
            <p className="text-sm text-navy-700">Sending files this to the office for review. It does not issue the certificate or send anything to the agency.</p>

            {issues.length === 0 ? (
              <p className="mt-4 rounded-2xl bg-trust-50 p-4 text-base font-bold text-navy-900">Everything needed is in. You can preview and send it.</p>
            ) : (
              <ul className="mt-4 grid gap-2" aria-label="Things to check">
                {issues.map((issue) => (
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
                <p className="mt-1">BSCJ does not hold these. {get("landlordAddress") ? "If the postcode really is not known you can send the record as it stands; it will print blank, and the office is told." : "You can send the record as it stands, but the office cannot release the certificate without the landlord's address and will return it to you."}</p>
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
      <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-navy-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-2xl gap-3">
          <button type="button" onClick={() => (editing !== null ? setEditing(null) : goStep(EDITOR_STEPS[Math.max(0, stepIndex - 1)].id))} disabled={stepIndex === 0 && editing === null} className={`${bigButton} flex-1 border-2 border-navy-300 text-navy-900`}>
            {editing !== null ? "Appliances" : "Back"}
          </button>
          {step !== "review" ? (
            <button type="button" onClick={() => goStep(EDITOR_STEPS[Math.min(EDITOR_STEPS.length - 1, stepIndex + 1)].id)} className={`${bigButton} flex-[2] bg-navy-900 text-white`}>
              Next: {EDITOR_STEPS[Math.min(EDITOR_STEPS.length - 1, stepIndex + 1)].label}
            </button>
          ) : (
            <button type="button" onClick={() => void submitForReview(false)} disabled={locked || submit.phase === "working"} className={`${bigButton} flex-[2] bg-flame-500 text-white`}>
              {submit.phase === "working" ? submit.text : blocking.length > 0 ? `Fix ${blocking.length} thing${blocking.length === 1 ? "" : "s"} first` : "Submit for review"}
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
              <img src={preview.image} alt="The certificate as it will be filed" className={zoom ? "max-w-none" : "w-full"} style={zoom ? { width: "250%" } : undefined} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SignatureBox({
  buttonId,
  role,
  signature,
  disabled,
  onSign,
  onClear,
}: {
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
        <div className="mt-1 rounded-xl border-2 border-navy-200 bg-white p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={signature} alt={`Signature (${role})`} className="mx-auto max-h-24" />
        </div>
      ) : (
        <p className="mt-1 rounded-xl bg-navy-50 p-3 text-sm text-navy-700">Not signed.</p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button id={buttonId} type="button" onClick={onSign} disabled={disabled} className="min-h-14 rounded-xl bg-navy-900 text-base font-extrabold text-white disabled:opacity-50">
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
  onDone,
  onDelete,
}: {
  row: number;
  fields: CertificateDraftFields;
  onField: (id: string, value: string) => void;
  onReplace: (next: CertificateDraftFields) => void;
  onDone: () => void;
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

  const reading = (column: string, label: string, unit?: string, required = false) => (
    <Text
      id={key(row, column)}
      label={`${unit ? `${label} (${unit})` : label}${required && boilerReadings ? " — required" : ""}`}
      value={get(column)}
      onChange={set(column)}
      error={readingIssue(get(column))}
    />
  );

  return (
    <section aria-labelledby="s-one">
      <h2 id="s-one" className="mt-5 text-lg font-extrabold text-navy-900">Appliance {row}</h2>
      <p className="text-sm text-navy-700">{applianceTitle(fields, row)}</p>

      <h3 className="mt-5 text-sm font-extrabold uppercase tracking-wide text-navy-600">What it is</h3>
      <Text id={key(row, "location")} label="Location" value={get("location")} onChange={set("location")} hint="For example Kitchen." />
      <Text id={key(row, "type")} label="Appliance type" value={get("type")} onChange={set("type")} hint="For example Boiler, Hob, Fire." />
      <Text id={key(row, "make")} label="Make" value={get("make")} onChange={set("make")} />
      <Text id={key(row, "model")} label="Model" value={get("model")} onChange={set("model")} />
      <Segmented id={key(row, "landlordsAppliance")} label="Whose appliance is it?" options={APPLIANCE_CHOICES.landlordsAppliance.map((v) => ({ value: v, label: v }))} value={get("landlordsAppliance")} onChange={set("landlordsAppliance")} />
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

      <h3 className="mt-7 text-sm font-extrabold uppercase tracking-wide text-navy-600">Flue</h3>
      <Segmented
        id={`flue-${row}`}
        label="Flue type"
        options={[{ value: "FL", label: "FL (flueless)" }, { value: "other", label: "Another flue type" }]}
        value={flueless ? "FL" : get("flueType").trim() || otherFlue ? "other" : ""}
        onChange={(v) => {
          setOtherFlue(v === "other");
          if (v === "FL") onReplace(setFlueType(fields, row, "FL"));
          else if (flueless || v === "") onReplace(setFlueType(fields, row, ""));
        }}
      />
      {(otherFlue || (!flueless && get("flueType").trim() !== "")) && (
        // Stays open while typing, so a word that passes through "Fl" does not take the box away.
        <Text
          id={key(row, "flueType")}
          label="Which flue type"
          value={get("flueType")}
          onChange={(v) => {
            setOtherFlue(true);
            onReplace(setFlueType(fields, row, v));
          }}
        />
      )}
      {flueless ? (
        <p id={key(row, "visualFlue")} tabIndex={-1} className="mt-3 rounded-xl bg-navy-50 p-3 text-sm text-navy-800">
          <strong>Visual condition of flue and termination: N/A.</strong> Set automatically because the flue type is FL
          (flueless). Change the flue type to answer it yourself. The flue performance test is yours to answer below.
        </p>
      ) : (
        <Segmented id={key(row, "visualFlue")} label="Visual condition of flue and termination satisfactory" options={ynna} value={get("visualFlue")} onChange={set("visualFlue")} hint={answerHint} />
      )}
      <Segmented id={key(row, "fluePerformance")} label="Flue performance test" options={ynna} value={get("fluePerformance")} onChange={set("fluePerformance")} hint={answerHint} />

      <h3 className="mt-7 text-sm font-extrabold uppercase tracking-wide text-navy-600">Readings</h3>
      <p className="text-sm text-navy-700">Type what you measured. Nothing is filled in or judged.</p>
      {reading("operatingPressure", "Operating pressure", "mbar")}
      {reading("heatInput", "Heat input", "kW", true)}
      <p className="mt-5 text-sm font-bold text-navy-900">High combustion reading</p>
      {reading("highRatio", "Ratio", undefined, true)}
      {reading("highCO", "CO", "ppm", true)}
      {reading("highCO2", "CO₂", "%", true)}
      {showLow ? (
        <>
          <p className="mt-5 text-sm font-bold text-navy-900">Low combustion reading</p>
          {reading("lowRatio", "Ratio")}
          {reading("lowCO", "CO", "ppm")}
          {reading("lowCO2", "CO₂", "%")}
        </>
      ) : (
        <button type="button" onClick={() => setShowLow(true)} className="mt-4 min-h-12 rounded-xl border-2 border-navy-300 px-4 text-sm font-bold text-navy-900">
          Add a low combustion reading
        </button>
      )}

      <h3 className="mt-7 text-sm font-extrabold uppercase tracking-wide text-navy-600">Checks</h3>
      <Segmented id={key(row, "safetyDevice")} label="Safety device(s) correct operation" options={ynna} value={get("safetyDevice")} onChange={set("safetyDevice")} hint={answerHint} />
      <Segmented id={key(row, "ventilation")} label="Ventilation provision satisfactory" options={ynna} value={get("ventilation")} onChange={set("ventilation")} hint={answerHint} />
      <Segmented id={key(row, "serviced")} label="Appliance serviced" options={ynna} value={get("serviced")} onChange={set("serviced")} hint={answerHint} />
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
          hint="Specific to this appliance. Also complete the defects and warning notice fields on the Findings step. This note does not replace your unsafe-situation procedure."
        />
      )}

      <div className="mt-8 grid gap-3">
        <button type="button" onClick={onDone} className={`${bigButton} bg-navy-900 text-white`}>Done with this appliance</button>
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
