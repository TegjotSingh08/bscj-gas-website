"use client";

import { signOut } from "next-auth/react";

import { Icon } from "@/components/ui/Icon";

export function SignOutButton({ variant = "default" }: { variant?: "default" | "onDark" }) {
  return (
    <button
      type="button"
      onClick={() => void signOut({ callbackUrl: "/portal/login" })}
      className={
        variant === "onDark"
          ? "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/25 px-4 text-sm font-bold text-white transition-colors hover:bg-white/10 active:bg-white/15"
          : "inline-flex min-h-11 items-center gap-2 rounded-xl border border-edge px-4 text-sm font-bold text-navy-900 transition-colors hover:border-navy-600 hover:bg-navy-50 active:bg-navy-100"
      }
    >
      <Icon name="logout" className="h-4 w-4" />
      Sign out
    </button>
  );
}
