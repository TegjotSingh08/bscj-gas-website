import type { EngineerSight } from "@/lib/jobs/engineer-visibility";

/**
 * After the visit: what the engineer's login can still read, and what would close it.
 *
 * Says "still open" when it is, however long ago the visit was. It never promises a
 * date, because nothing closes by itself with time.
 */
export function EngineerSightNote({ sight, assigned }: { sight: EngineerSight | null; assigned: boolean }) {
  const open = sight !== null && (sight.contacts === "record_unreleased" || sight.correctionOpen || sight.keysOut);
  return (
    <section
      aria-labelledby="engineer-sight"
      className={`mt-4 rounded-2xl border-2 bg-white p-5 ${open || sight === null ? "border-flame-500" : "border-navy-200"}`}
    >
      <h2 id="engineer-sight" className="text-sm font-extrabold text-navy-900">What the engineer can still see</h2>
      <div className="mt-1 grid gap-1 text-sm text-navy-800">
        {sight === null ? (
          <p>This could not be checked just now. Do not take it as closed.</p>
        ) : (
          <>
            {!assigned ? (
              <p>
                Nobody is assigned, so no engineer can open this job.
                {sight.contacts === "record_unreleased" && " Its gas safety record has not been released."}
              </p>
            ) : sight.contacts === "record_unreleased" ? (
              <p>
                <strong>Names and phone numbers are still open.</strong> The visit is finished but its gas safety record has not
                been released, and they stay open until it is. The access details closed with the visit.
              </p>
            ) : sight.correctionOpen ? (
              <p>
                <strong>A correction is with the engineer.</strong> They have the names the record prints. Phone numbers and
                access details have not been opened again.
              </p>
            ) : (
              <p>Names, phone numbers and access details are closed. The job, its address and their own records stay.</p>
            )}
            {sight.keysOut && (
              <p>
                <strong>The keys have not been returned.</strong> Whoever collected them can see where they go back until they are
                marked returned.
              </p>
            )}
          </>
        )}
        <p className="ops-muted">A lead engineer sees names and phone numbers on every job, open or closed. Access details still close with the visit.</p>
      </div>
    </section>
  );
}
