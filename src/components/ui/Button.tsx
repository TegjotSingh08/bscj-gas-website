import Link from "next/link";
import type { ReactNode } from "react";

const BASE =
  "inline-flex min-h-12 items-center justify-center rounded-xl px-5 py-3 text-center text-sm font-extrabold transition-colors focus-visible:outline-offset-2";

const VARIANTS = {
  /** The single most useful next step on a page. */
  primary: "bg-flame-500 text-navy-900 hover:bg-flame-400",
  secondary: "border border-navy-300 bg-white text-navy-900 hover:border-navy-600 hover:bg-navy-50",
  quiet: "text-navy-900 underline decoration-flame-500 decoration-2 underline-offset-4 hover:text-flame-700",
} as const;

export function LinkButton({
  href,
  variant = "secondary",
  children,
  className = "",
}: {
  href: string;
  variant?: keyof typeof VARIANTS;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link href={href} className={`${variant === "quiet" ? "min-h-11 inline-flex items-center text-sm font-bold" : BASE} ${VARIANTS[variant]} ${className}`}>
      {children}
    </Link>
  );
}
