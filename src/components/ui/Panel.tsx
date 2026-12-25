import Link from "next/link";
import type { ReactNode } from "react";

import { Icon } from "./Icon";

/**
 * The portal's surface: a white card lifted by a soft shadow rather than boxed
 * in by a border, with an optional heading and "see all" link. Pages compose
 * panels; they do not restyle them. Use `Section` when grouping does not need a
 * surface at all — cards inside cards is what this system avoids.
 */
export function Panel({
  title,
  description,
  action,
  children,
  className = "",
  headingId,
  tone = "light",
}: {
  title?: string;
  description?: string;
  action?: { href: string; label: string };
  children: ReactNode;
  className?: string;
  headingId?: string;
  tone?: "light" | "navy";
}) {
  const navy = tone === "navy";
  return (
    <section
      aria-labelledby={title ? headingId : undefined}
      className={`rounded-3xl ${navy ? "bg-navy-900 text-white" : "bg-white shadow-card ring-1 ring-navy-900/5"} ${className}`}
    >
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-5 sm:px-7 sm:pt-6">
          <div className="min-w-0 flex-1 basis-40">
            {title && (
              <h2 id={headingId} className={`text-lg font-extrabold tracking-tight sm:text-xl ${navy ? "text-white" : "text-navy-900"}`}>
                {title}
              </h2>
            )}
            {description && <p className={`mt-1 text-sm leading-relaxed ${navy ? "text-navy-200" : "text-navy-700"}`}>{description}</p>}
          </div>
          {action && (
            <Link
              href={action.href}
              className="inline-flex max-w-full items-center gap-1 rounded-lg px-1 py-2 text-sm font-bold text-navy-900 hover:text-flame-700"
            >
              {action.label}
              <Icon name="arrow" className="h-4 w-4" />
            </Link>
          )}
        </header>
      )}
      <div className="px-5 pb-5 pt-4 sm:px-7 sm:pb-7">{children}</div>
    </section>
  );
}

/** A heading and content with no surface: for grouping inside a page or a panel. */
export function Section({ title, description, children, className = "" }: { title: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <h3 className="text-xs font-extrabold uppercase tracking-[0.12em] text-navy-700">{title}</h3>
      {description && <p className="mt-1 text-sm text-navy-700">{description}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** A page's heading block: an optional eyebrow, the title, one line of context, and its actions. */
export function PageHeader({
  title,
  intro,
  eyebrow,
  actions,
}: {
  title: string;
  intro?: string;
  eyebrow?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
      <div className="min-w-0 sm:flex-1 sm:basis-72">
        {eyebrow && <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-flame-700">{eyebrow}</p>}
        <h1 className="mt-1 text-3xl font-black tracking-tight text-navy-900 sm:text-4xl">{title}</h1>
        {intro && <p className="mt-2 max-w-2xl text-base leading-relaxed text-navy-700">{intro}</p>}
      </div>
      {actions && <div className="flex max-w-full shrink-0 flex-wrap gap-3">{actions}</div>}
    </div>
  );
}

/** A single figure with its label. Numbers are tabular so a column of them lines up. */
export function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div>
      <dt className="text-sm font-semibold text-navy-700">{label}</dt>
      <dd className="mt-1 text-3xl font-black tabular-nums tracking-tight text-navy-900">{value}</dd>
      {hint && <p className="mt-0.5 text-xs text-navy-700">{hint}</p>}
    </div>
  );
}

/**
 * A figure that is also a way in: the count, and the page behind it. Used in the
 * summary strip, where several sit on one shared surface and are divided by
 * hairlines rather than boxed separately. `attention` marks a count that means
 * something needs doing, and is never applied to a zero.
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
    <Link href={href} className="group block min-h-12 px-5 py-4 transition-colors hover:bg-navy-50 sm:px-6">
      <span className="flex items-center gap-2 text-sm font-semibold text-navy-700">
        {flagged && <span aria-hidden className="h-2 w-2 rounded-full bg-flame-500" />}
        {label}
      </span>
      <span className={`mt-1 block text-3xl font-black tabular-nums tracking-tight ${flagged ? "text-flame-700" : "text-navy-900"}`}>{value}</span>
    </Link>
  );
}

/** Several figures on one shared surface, divided by hairlines. */
export function StatStrip({ children, columns = 4 }: { children: ReactNode; columns?: 3 | 4 }) {
  return (
    <div
      className={`grid overflow-hidden rounded-3xl bg-white shadow-card ring-1 ring-navy-900/5 [&>*]:border-navy-100 ${
        columns === 3
          ? "grid-cols-3 [&>*+*]:border-l"
          : "grid-cols-2 max-lg:[&>*:nth-child(n+3)]:border-t max-lg:[&>*:nth-child(even)]:border-l lg:grid-cols-4 lg:[&>*+*]:border-l"
      }`}
    >
      {children}
    </div>
  );
}
