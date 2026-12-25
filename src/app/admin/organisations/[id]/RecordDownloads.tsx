/** The agency's own two downloads, for when it asks the office for them. Plain links: each answers with a file. */
export function RecordDownloads({ organisationId }: { organisationId: string }) {
  const base = `/api/admin/organisations/${organisationId}/records`;
  const button = "inline-flex min-h-11 items-center rounded-xl border border-edge px-5 text-sm font-bold text-navy-900 hover:border-navy-600 hover:bg-navy-50";
  const field = "mt-1 block min-h-11 w-full min-w-0 max-w-full rounded-xl border border-edge px-3 text-base text-navy-900";
  return (
    <section className="mt-4 rounded-2xl border-2 border-navy-200 bg-white p-5">
      <h2 className="text-sm font-extrabold text-navy-900">Download their records</h2>
      <p className="mt-1 text-sm text-navy-700">
        The same files this agency can download from its portal. The register has no tenant details in it. The certificates are released ones only, by
        inspection date; leave a date blank for no limit on that side.
      </p>
      <a href={`${base}/register`} className={`mt-3 ${button}`}>
        Property register (CSV)
      </a>
      <form method="get" action={`${base}/certificates`} className="mt-4 flex flex-wrap items-end gap-3">
        <label className="min-w-0 max-w-full text-sm font-bold text-navy-900">
          Inspected from
          <input type="date" name="from" className={field} />
        </label>
        <label className="min-w-0 max-w-full text-sm font-bold text-navy-900">
          to
          <input type="date" name="to" className={field} />
        </label>
        <button type="submit" className={button}>
          Certificates (ZIP)
        </button>
      </form>
    </section>
  );
}
