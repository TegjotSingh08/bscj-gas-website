"use client";

import { signOut } from "next-auth/react";

export function SignOutButton() {
  return (
    <button
      type="button"
      onClick={() => void signOut({ callbackUrl: "/portal/login" })}
      className="inline-flex min-h-11 items-center rounded-xl border border-navy-300 px-4 text-sm font-bold text-navy-900 hover:border-navy-600 hover:bg-navy-50"
    >
      Sign out
    </button>
  );
}
