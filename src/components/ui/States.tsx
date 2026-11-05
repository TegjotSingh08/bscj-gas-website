import type { ReactNode } from "react";

/** Nothing here yet — said plainly, with the one thing worth doing next. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-navy-200 bg-navy-50 px-5 py-6 text-center">
      <p className="text-base font-extrabold text-navy-900">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-navy-700">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

/** Something could not be loaded. Not the same as empty, and never worded as if it were. */
export function Unavailable({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-xl border border-flame-500 bg-flame-400/10 px-4 py-3 text-sm font-semibold text-navy-900">
      {children}
    </p>
  );
}

/** A grey placeholder bar. Purely visual; the page announces loading once, not per bar. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-lg bg-navy-100 ${className}`} />;
}
