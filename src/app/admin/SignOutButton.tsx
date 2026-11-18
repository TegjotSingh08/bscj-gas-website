"use client";

import { signOut } from "next-auth/react";

export function SignOutButton({ variant = "default" }: { variant?: "default" | "onDark" }) {
  return (
    <button
      type="button"
      onClick={() => void signOut({ callbackUrl: "/admin/login" })}
      className={
        variant === "onDark"
          ? "inline-flex min-h-11 items-center rounded-xl border border-white/30 px-4 text-sm font-bold text-white transition-colors hover:bg-white/10"
          : "inline-flex min-h-11 items-center rounded-xl border border-edge px-4 text-sm font-bold text-navy-900 transition-colors hover:border-navy-600 hover:bg-navy-50"
      }
    >
      Sign out
    </button>
  );
}
