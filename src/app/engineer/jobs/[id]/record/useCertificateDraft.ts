"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { CertificateDraftFields } from "@/lib/documents/certificate-draft-fields";
import { mergeFields } from "@/lib/documents/certificate-editor";

/**
 * The editor's connection to the server draft.
 *
 * Everything goes through the routes the generator sheet already uses
 * (`/api/engineer/jobs/<id>/certificate/{session,draft,signature,submission}`), so
 * the draft, its revision check, the signature rule and the submission are the
 * same ones — there is no second format and no second copy.
 *
 * **"Saved" means the server said so.** Typing marks the draft *unsaved*; a save
 * is attempted a moment after typing stops; the label becomes "Saved" only when
 * a request has returned 200 *and* nothing has been typed since it was sent.
 * Anything else is stated as what it is: unsaved, saving, failed (with the
 * reason and an automatic retry), or in conflict with a save from somewhere else.
 *
 * **Nothing is kept on the phone.** The draft lives in memory and on the server.
 * There is no local storage, no cache and no offline queue: if the connection
 * drops the screen says so and keeps trying while it stays open, and a warning
 * stops you closing it on unsaved work.
 */

export type SaveState = "loading" | "saved" | "unsaved" | "saving" | "failed" | "conflict" | "submitted";

export type Signature = { dataUrl: string; capturedAt: string; capturedAtRevision: number };
export type Signatures = Partial<Record<"issued" | "received", Signature>>;

type SessionPayload = {
  job: { id: string; reference: string; canSubmit: boolean };
  prefill: { fields: CertificateDraftFields; missing?: { id: string; label: string }[] };
  /** Empty once anything has been saved. */
  starter?: CertificateDraftFields;
  draft: { fields: CertificateDraftFields; revision: number; submittedAt: string | null; signatures: Signatures };
  returned: { reason: string; returnedAt: string } | null;
};

export type DraftModel = {
  phase: "loading" | "ready" | "error";
  loadError: string | null;
  reference: string;
  canSubmit: boolean;
  returned: { reason: string; returnedAt: string } | null;
  fields: CertificateDraftFields;
  revision: number;
  signatures: Signatures;
  save: SaveState;
  saveDetail: string | null;
  savedAt: Date | null;
  /** Signatures a save has just removed because what they attested to changed. */
  clearedNotice: string | null;
  submitted: boolean;
};

const AUTOSAVE_MS = 1500;
const RETRY_MS = 8000;

function base(jobId: string) {
  return `/api/engineer/jobs/${encodeURIComponent(jobId)}/certificate`;
}

export function useCertificateDraft(jobId: string) {
  const [model, setModel] = useState<DraftModel>({
    phase: "loading",
    loadError: null,
    reference: "",
    canSubmit: false,
    returned: null,
    fields: {},
    revision: 0,
    signatures: {},
    save: "loading",
    saveDetail: null,
    savedAt: null,
    clearedNotice: null,
    submitted: false,
  });

  // The latest values for the async functions, without re-creating them.
  const live = useRef({ fields: {} as CertificateDraftFields, revision: 0, version: 0, savedVersion: 0, submitted: false });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const later = useRef<(ms: number) => void>(() => {});

  const patch = useCallback((changes: Partial<DraftModel>) => setModel((current) => ({ ...current, ...changes })), []);

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const saveNow = useCallback(async (): Promise<boolean> => {
    clearTimer();
    if (inFlight.current) {
      const earlier = await inFlight.current;
      if (live.current.version === live.current.savedVersion) return earlier;
    }
    if (live.current.submitted) return false;
    if (live.current.version === live.current.savedVersion && live.current.revision > 0) {
      patch({ save: "saved" });
      return true;
    }

    const run = (async (): Promise<boolean> => {
      const sentVersion = live.current.version;
      const sentFields = live.current.fields;
      patch({ save: "saving", saveDetail: null });
      try {
        const response = await fetch(`${base(jobId)}/draft`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fields: sentFields, revision: live.current.revision }),
        });

        if (response.status === 409) {
          const body = (await response.json().catch(() => ({}))) as { submitted?: boolean };
          if (body.submitted) {
            live.current.submitted = true;
            patch({ save: "submitted", submitted: true, saveDetail: "This record was already sent to the office from another screen." });
          } else {
            patch({
              save: "conflict",
              saveDetail: "This record was saved from somewhere else since you opened it. Nothing you typed here has been saved.",
            });
          }
          return false;
        }
        if (response.status === 401) {
          patch({ save: "failed", saveDetail: "You have been signed out. Sign in again; this page keeps what you typed until you leave it." });
          return false;
        }
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: string };
          patch({ save: "failed", saveDetail: body.error || "The server did not accept that save." });
          return false;
        }

        const body = (await response.json()) as {
          revision: number;
          signatures: Signatures;
          clearedSignatures?: { role: string; label: string }[];
        };
        live.current.revision = body.revision;
        live.current.savedVersion = sentVersion;
        const cleared = body.clearedSignatures ?? [];
        const stillTyping = live.current.version !== sentVersion;
        setModel((current) => ({
          ...current,
          revision: body.revision,
          signatures: body.signatures ?? {},
          save: stillTyping ? "unsaved" : "saved",
          saveDetail: null,
          savedAt: stillTyping ? current.savedAt : new Date(),
          clearedNotice: cleared.length
            ? `The ${cleared.map((c) => c.label).join(" and ").toLowerCase()} signature was removed because what it covers changed. Sign again when the record is finished.`
            : current.clearedNotice,
        }));
        if (stillTyping) later.current(AUTOSAVE_MS);
        return !stillTyping;
      } catch {
        patch({
          save: "failed",
          saveDetail: "No connection. What you typed is still on this screen but is not saved. Keep this page open: it will keep trying.",
        });
        later.current(RETRY_MS);
        return false;
      }
    })();

    inFlight.current = run;
    try {
      return await run;
    } finally {
      inFlight.current = null;
    }
     
  }, [jobId, patch]);

  const schedule = useCallback(() => {
    clearTimer();
    timer.current = setTimeout(() => {
      void saveNow();
    }, AUTOSAVE_MS);
  }, [saveNow]);

  useEffect(() => {
    later.current = (ms: number) => {
      clearTimer();
      timer.current = setTimeout(() => {
        void saveNow();
      }, ms);
    };
     
  }, [saveNow]);

  // ---------------------------------------------------------------- load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`${base(jobId)}/session`, { headers: { Accept: "application/json" }, cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        const data = (await response.json()) as SessionPayload;
        if (cancelled) return;

        const fields = mergeFields({ ...data.starter, ...data.prefill.fields }, data.draft.fields);
        live.current = {
          fields,
          revision: data.draft.revision,
          version: 0,
          savedVersion: 0,
          submitted: Boolean(data.draft.submittedAt),
        };
        const fresh = data.draft.revision === 0;
        setModel({
          phase: "ready",
          loadError: null,
          reference: data.job.reference,
          canSubmit: data.job.canSubmit,
          returned: data.returned,
          fields,
          revision: data.draft.revision,
          signatures: data.draft.signatures ?? {},
          save: data.draft.submittedAt ? "submitted" : fresh ? "unsaved" : "saved",
          saveDetail: fresh ? "Not saved yet" : "Reopened",
          savedAt: null,
          clearedNotice: null,
          submitted: Boolean(data.draft.submittedAt),
        });
        if (fresh && data.job.canSubmit && !data.draft.submittedAt) {
          // The job's own details are worth having on the server at once, and a
          // signature needs a stored revision to attach to.
          live.current.version = 1;
          void saveNow();
        }
      } catch {
        if (!cancelled) {
          setModel((current) => ({
            ...current,
            phase: "error",
            loadError: "This job could not be opened. It may not be assigned to you, or the connection failed. Nothing has been changed.",
            save: "failed",
          }));
        }
      }
    })();
    return () => {
      cancelled = true;
      clearTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  // ---------------------------------------------------------------- edits
  const setField = useCallback(
    (id: string, value: string) => {
      if (live.current.submitted) return;
      live.current.fields = { ...live.current.fields, [id]: value };
      live.current.version += 1;
      setModel((current) => ({ ...current, fields: live.current.fields, save: "unsaved", saveDetail: null }));
      schedule();
    },
    [schedule],
  );

  /** Several fields at once (adding or removing an appliance, marking unflued). One save, not many. */
  const replaceFields = useCallback(
    (next: CertificateDraftFields) => {
      if (live.current.submitted) return;
      live.current.fields = next;
      live.current.version += 1;
      setModel((current) => ({ ...current, fields: next, save: "unsaved", saveDetail: null }));
      schedule();
    },
    [schedule],
  );

  // ----------------------------------------------------------- conflicts
  /** Discard what is on this screen and take the server's version. */
  const reloadFromServer = useCallback(async () => {
    patch({ save: "loading", saveDetail: null });
    const response = await fetch(`${base(jobId)}/session`, { headers: { Accept: "application/json" }, cache: "no-store" });
    if (!response.ok) {
      patch({ save: "failed", saveDetail: "The saved version could not be loaded." });
      return;
    }
    const data = (await response.json()) as SessionPayload;
    const fields = mergeFields({ ...data.starter, ...data.prefill.fields }, data.draft.fields);
    live.current = { fields, revision: data.draft.revision, version: 0, savedVersion: 0, submitted: Boolean(data.draft.submittedAt) };
    setModel((current) => ({
      ...current,
      fields,
      revision: data.draft.revision,
      signatures: data.draft.signatures ?? {},
      save: data.draft.submittedAt ? "submitted" : "saved",
      saveDetail: "Loaded the saved version",
      savedAt: new Date(),
      submitted: Boolean(data.draft.submittedAt),
    }));
  }, [jobId, patch]);

  /** Keep what is on this screen and overwrite the other save: only on the engineer's say-so. */
  const overwriteWithMine = useCallback(async () => {
    const response = await fetch(`${base(jobId)}/session`, { headers: { Accept: "application/json" }, cache: "no-store" });
    if (!response.ok) return false;
    const data = (await response.json()) as SessionPayload;
    if (data.draft.submittedAt) {
      live.current.submitted = true;
      patch({ save: "submitted", submitted: true });
      return false;
    }
    live.current.revision = data.draft.revision;
    live.current.version += 1;
    return saveNow();
  }, [jobId, patch, saveNow]);

  // ----------------------------------------------------------- signatures
  const sign = useCallback(
    async (role: "issued" | "received", image: string | null): Promise<{ ok: boolean; error?: string }> => {
      const saved = await saveNow();
      if (!saved) return { ok: false, error: "The record could not be saved first, so the signature was not added. Fix the connection and try again." };
      try {
        const response = await fetch(`${base(jobId)}/signature`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role, image, revision: live.current.revision }),
        });
        const body = (await response.json().catch(() => ({}))) as { error?: string; revision?: number; signatures?: Signatures };
        if (!response.ok) return { ok: false, error: body.error || "The signature was not accepted." };
        if (typeof body.revision === "number") live.current.revision = body.revision;
        setModel((current) => ({
          ...current,
          revision: body.revision ?? current.revision,
          signatures: body.signatures ?? current.signatures,
          clearedNotice: null,
        }));
        return { ok: true };
      } catch {
        return { ok: false, error: "No connection. The signature was not saved." };
      }
    },
    [jobId, saveNow],
  );

  // ----------------------------------------------------------- submission
  const markSubmitted = useCallback(() => {
    live.current.submitted = true;
    patch({ submitted: true, save: "submitted", saveDetail: null });
  }, [patch]);

  const currentRevision = useCallback(() => live.current.revision, []);
  const isClean = useCallback(() => live.current.version === live.current.savedVersion && live.current.revision > 0, []);

  // Come back online: try again at once.
  useEffect(() => {
    const online = () => {
      if (live.current.version !== live.current.savedVersion) void saveNow();
    };
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [saveNow]);

  // Warn before closing a screen with work that is not on the server.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (live.current.version !== live.current.savedVersion && !live.current.submitted) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  return { model, setField, replaceFields, saveNow, sign, reloadFromServer, overwriteWithMine, markSubmitted, currentRevision, isClean };
}
