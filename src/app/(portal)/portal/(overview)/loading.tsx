import { Skeleton } from "@/components/ui/States";
import { PageHeader } from "@/components/ui/Panel";

/** The dashboard's shape while its data loads: same panels, same places, nothing invented. */
export default function Loading() {
  return (
    <main id="portal-main" tabIndex={-1} className="focus:outline-none mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10" aria-busy="true">
      <p role="status" className="sr-only">
        Loading your dashboard
      </p>
      <PageHeader title="Dashboard" />
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[4.5rem] rounded-xl" />
        ))}
      </div>
      <div className="mt-3 flex gap-3">
        <Skeleton className="h-12 w-40 rounded-xl" />
        <Skeleton className="h-12 w-44 rounded-xl" />
      </div>
      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <div className="rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 p-6 lg:col-span-2">
          <Skeleton className="h-5 w-56" />
          <div className="mt-6 space-y-5">
            {[0, 1, 2].map((i) => (
              <div key={i}>
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="mt-2 h-3 w-1/2" />
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 p-6">
          <Skeleton className="h-5 w-40" />
          <div className="mt-6 space-y-5">
            {[0, 1, 2].map((i) => (
              <div key={i}>
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="mt-2 h-3 w-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
