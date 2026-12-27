import type { JobAccessView } from "@/lib/access/service";
import { collectionWording, describeMethod, OCCUPANCY_LABELS } from "@/lib/access/model";

/**
 * One job's access arrangement, for whoever may see it.
 *
 * The *service* decides what a viewer may receive (the key-safe details arrive
 * only for the office and the currently assigned engineer on an open job); this
 * only renders what it was given and says plainly when something is withheld.
 */

const TZ = "Europe/London";
const when = (d: Date | null) =>
  d
    ? new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(d)
    : null;

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="grid grid-cols-1 gap-0.5 py-1.5 text-sm sm:grid-cols-[9rem_1fr] sm:gap-2">
      <dt className="text-xs font-bold uppercase tracking-wide text-navy-600">{label}</dt>
      <dd className="text-navy-900 [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

export function AccessCard({
  access,
  viewer,
}: {
  access: JobAccessView;
  viewer: "agency" | "office" | "engineer";
}) {
  const window =
    access.collectionWindowStart && access.collectionWindowEnd
      ? `${when(access.collectionWindowStart)} – ${when(access.collectionWindowEnd)}`
      : null;
  const state = collectionWording(access.collectionState);

  return (
    <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5" aria-labelledby="access-card-title">
      <h2 id="access-card-title" className="text-sm font-extrabold text-navy-900">
        Access
      </h2>
      <p className="mt-1 text-sm font-bold text-navy-800">{describeMethod(access.method, access.occupancy)}</p>

      <dl className="mt-2">
        {access.method === "arrange_with_person" && (
          <>
            <Row label="Arrange with" value={access.contactName} />
            <Row label="Phone" value={access.contactPhone} />
          </>
        )}
        {access.method === "collect_keys" && (
          <>
            <Row label="Collect from" value={access.collectionAddress} />
            <Row label="Key holder" value={access.contactName} />
            <Row label="Phone" value={access.contactPhone} />
            <Row label="Key reference" value={access.keyReference} />
            <Row label="Opening hours" value={access.collectionHours} />
            <Row label="Collection" value={window ? `${window} — ${state ?? ""}` : state} />
            <Row label="BSCJ note" value={access.collectionNote} />
            <Row label="Return to" value={access.returnInstructions} />
            <Row label="Keys" value={access.keysReturnedAt ? `Returned ${when(access.keysReturnedAt)}` : access.keysCollectedAt ? `Collected ${when(access.keysCollectedAt)} — not yet returned` : "Not yet collected"} />
          </>
        )}
        {access.method === "keys_held_by_bscj" && <Row label="Keys" value={access.keyReference ?? "Held by BSCJ"} />}
        <Row label="When we can attend" value={access.accessHours} />
        <Row label="Notes" value={access.notes} />
        {access.method !== "arrange_with_person" && access.occupancy !== "vacant" && (
          <Row
            label="Occupier"
            value={access.occupierEntryConfirmed ? "The agency confirmed the occupier has agreed to, or been given notice of, entry." : "Entry permission not confirmed."}
          />
        )}
      </dl>

      {access.method === "key_safe" && (
        <div className="mt-3 rounded-xl border-2 border-flame-500 bg-flame-400/10 p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-navy-800">Key safe — confidential</p>
          {access.secret ? (
            <dl className="mt-1">
              <Row label="Where" value={access.secret.location} />
              <Row label="Code" value={<span className="font-mono text-base font-extrabold tracking-widest">{access.secret.code}</span>} />
              <Row label="Entry" value={access.secret.instructions} />
            </dl>
          ) : access.secretUnreadable ? (
            <p className="mt-1 text-sm text-navy-900">The stored details cannot be read. Ask the agency to enter them again.</p>
          ) : viewer === "agency" ? (
            <p className="mt-1 text-sm text-navy-900">
              Saved. For security they are not shown again; only BSCJ&apos;s office and the assigned engineer can see them.
            </p>
          ) : (
            <p className="mt-1 text-sm text-navy-900">
              {viewer === "engineer" ? "The key safe details are not shown once the job is closed." : "No key safe details are stored."}
            </p>
          )}
        </div>
      )}
      {access.detailsClosed && access.method !== "key_safe" && (
        <p className="mt-1 text-sm text-navy-900">Contact and access details are not shown once the job is closed.</p>
      )}
      <p className="mt-3 text-xs text-navy-600">
        {OCCUPANCY_LABELS[access.occupancy]} property.
      </p>
    </section>
  );
}
