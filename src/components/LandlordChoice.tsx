import { tenantRequestHref } from "@/lib/config/publication";

/**
 * The two ways a landlord can book. Shows nothing at all unless this build knows
 * where requests go, so ordinary booking is unchanged and nothing is advertised early.
 */
export function LandlordChoice({ chooseHref, idPrefix }: { chooseHref: string; idPrefix: string }) {
  const requestHref = tenantRequestHref();
  if (!requestHref) return null;
  const card = "flex flex-col rounded-2xl border-2 bg-white p-5 hover:border-flame-600";
  return (
    <section aria-labelledby={`${idPrefix}-landlord-choice`} className="mb-8">
      <h2 id={`${idPrefix}-landlord-choice`} className="text-xl font-extrabold text-navy-900">Is there a tenant living there?</h2>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <a href={chooseHref} data-analytics-id={`${idPrefix}-landlord-chooses`} className={`${card} border-flame-500`}>
          <span className="text-base font-bold text-navy-900">I&rsquo;ll choose a time and arrange access</span>
          <span className="mt-1 text-sm leading-relaxed text-navy-700">Pick a time now. It is confirmed straight away, and you let your tenant know.</span>
        </a>
        <a href={requestHref} data-analytics-id={`${idPrefix}-tenant-chooses`} className={`${card} border-navy-200`}>
          <span className="text-base font-bold text-navy-900">Ask BSCJ to arrange a time with my tenant</span>
          <span className="mt-1 text-sm leading-relaxed text-navy-700">Send us their details and we contact them. It is not a confirmed appointment until they choose a time.</span>
        </a>
      </div>
    </section>
  );
}
