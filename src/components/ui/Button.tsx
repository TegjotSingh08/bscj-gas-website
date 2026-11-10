import Link from "next/link";
import type { ReactNode } from "react";

const BASE =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 py-3 text-center text-sm font-extrabold transition-[background-color,border-color,box-shadow,transform] duration-150 focus-visible:outline-offset-2";

const VARIANTS = {
  /** The single most useful next step on a page. */
  primary: "bg-flame-500 text-navy-900 shadow-[0_1px_0_rgba(11,27,48,0.12),0_6px_14px_-6px_rgba(247,141,9,0.7)] hover:bg-flame-400 active:bg-flame-600",
  secondary: "border border-edge bg-white text-navy-900 hover:border-navy-600 hover:bg-navy-50 active:bg-navy-100",
  /** Strong but not the main action. */
  dark: "bg-navy-900 text-white hover:bg-navy-700 active:bg-navy-800",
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
