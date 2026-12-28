import Link from "next/link";
import type { ReactNode } from "react";

/**
 * The staff building blocks. Styled by `src/app/admin/ops.css`, which only the
 * office's and the engineers' layouts load, so they are for those screens alone.
 */

export type Tone = "neutral" | "info" | "good" | "warn" | "bad";

/** A status in words with a coloured dot. The words are the status; the dot is a hint. */
export function Badge({ tone = "neutral", children, testId }: { tone?: Tone; children: ReactNode; testId?: string }) {
  return (
    <span className="ops-badge" data-tone={tone} data-testid={testId}>
      {children}
    </span>
  );
}

export function OpsHeader({ title, intro, actions }: { title: ReactNode; intro?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight text-balance sm:text-3xl">{title}</h1>
        {intro && <div className="ops-muted mt-1 max-w-3xl text-sm leading-relaxed">{intro}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function OpsPanel({
  title,
  id,
  note,
  action,
  children,
  className = "",
}: {
  title: string;
  /** Used to name the region, so it must be unique on the page. */
  id: string;
  note?: ReactNode;
  action?: { href: string; label: string };
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`ops-panel min-w-0 p-4 sm:p-5 ${className}`} aria-labelledby={id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="text-base font-extrabold">
          {title}
        </h2>
        {action && (
          <Link href={action.href} className="ops-link -my-2 inline-flex min-h-11 items-center text-sm">
            {action.label}
          </Link>
        )}
      </div>
      {note && <p className="ops-muted mt-1 text-xs leading-relaxed">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/**
 * One figure, what it counts, and the list behind it.
 *
 * `value` is null when the figure could not be read. That is shown as
 * "Unavailable", never as a zero: a zero says there is nothing to do.
 */
export function Metric({
  label,
  value,
  note,
  href,
  tone,
}: {
  label: string;
  value: ReactNode | null;
  note?: ReactNode;
  href?: string;
  /** Marks a figure that needs somebody. The caller decides when it applies. */
  tone?: Tone;
}) {
  const body = (
    <>
      <span className="ops-muted block text-sm font-semibold">{label}</span>
      {value === null ? (
        <span className="mt-2 block text-lg font-extrabold" data-unavailable="true">
          Unavailable
        </span>
      ) : (
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-3xl font-extrabold tracking-tight">{value}</span>
          {tone && <Badge tone={tone}>{tone === "bad" ? "Overdue" : "Needs you"}</Badge>}
        </span>
      )}
      <span className="ops-muted mt-1 block text-xs leading-relaxed">
        {value === null ? "This could not be read. It does not mean zero." : note}
      </span>
    </>
  );
  const box = "ops-panel block min-w-0 p-4";
  return href ? (
    <Link href={href} className={box}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="ops-inset ops-muted px-4 py-3 text-sm leading-relaxed">{children}</p>;
}

/** Something could not be read. Never worded as if there were nothing there. */
export function CouldNotRead({ what }: { what: string }) {
  return (
    <p role="status" className="ops-inset px-4 py-3 text-sm leading-relaxed">
      <Badge tone="warn">Unavailable</Badge>
      <span className="mt-2 block">
        {what} could not be read just now. This does not mean there is nothing there. Reload the page; if it persists, check the database.
      </span>
    </p>
  );
}
