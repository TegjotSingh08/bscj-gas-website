import Link from "next/link";
import type { ReactNode } from "react";

/**
 * The one card the portal is built from: a quiet white surface with a hairline
 * border, an optional heading and an optional "see all" link. Pages compose
 * panels; they do not restyle them, so the portfolio, jobs and invoices screens
 * can adopt the same look by swapping their ad-hoc boxes for this.
 */
export function Panel({
  title,
  description,
  action,
  children,
  className = "",
  headingId,
}: {
  title?: string;
  description?: string;
  action?: { href: string; label: string };
  children: ReactNode;
  className?: string;
  headingId?: string;
}) {
  return (
    <section aria-labelledby={title ? headingId : undefined} className={`rounded-2xl border border-navy-200 bg-white shadow-[0_1px_2px_rgba(11,27,48,0.04)] ${className}`}>
      {(title || action) && (
        <header className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-6 sm:pt-6">
          <div className="min-w-0">
            {title && (
              <h2 id={headingId} className="text-base font-extrabold tracking-tight text-navy-900 sm:text-lg">
                {title}
              </h2>
            )}
            {description && <p className="mt-1 text-sm leading-relaxed text-navy-700">{description}</p>}
          </div>
          {action && (
            <Link href={action.href} className="shrink-0 rounded-lg px-1 py-2 text-sm font-bold text-navy-900 underline decoration-flame-500 decoration-2 underline-offset-4 hover:text-flame-700">
              {action.label}
            </Link>
          )}
        </header>
      )}
      <div className="px-5 pb-5 pt-4 sm:px-6 sm:pb-6">{children}</div>
    </section>
  );
}

/** A page's heading block: what this is, and one line on what it is for. */
export function PageHeader({ title, intro }: { title: string; intro?: string }) {
  return (
    <div>
      <h1 className="text-2xl font-extrabold tracking-tight text-navy-900 sm:text-3xl">{title}</h1>
      {intro && <p className="mt-2 max-w-2xl text-base leading-relaxed text-navy-700">{intro}</p>}
    </div>
  );
}

/** A single figure with its label. Numbers are tabular so a column of them lines up. */
export function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div>
      <dt className="text-sm font-semibold text-navy-700">{label}</dt>
      <dd className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-navy-900">{value}</dd>
      {hint && <p className="mt-0.5 text-xs text-navy-700">{hint}</p>}
    </div>
  );
}

/**
 * A figure that is also a way in: the count, and the page behind it. Used for the
 * at-a-glance row so the numbers a person reads are one tap from their detail.
 * `attention` is for a count that means something needs doing, and is never
 * applied to a zero.
 */
export function StatLink({
  href,
  label,
  value,
  attention = false,
}: {
  href: string;
  label: string;
  value: number;
  attention?: boolean;
}) {
  const flagged = attention && value > 0;
  return (
    <Link
      href={href}
      className={`block min-h-12 rounded-xl border px-4 py-3 transition-colors hover:border-navy-600 ${
        flagged ? "border-flame-500 bg-flame-400/10" : "border-navy-200 bg-white"
      }`}
    >
      <span className="block text-sm font-semibold text-navy-800">{label}</span>
      <span className="mt-0.5 block text-2xl font-extrabold tabular-nums tracking-tight text-navy-900">{value}</span>
    </Link>
  );
}
