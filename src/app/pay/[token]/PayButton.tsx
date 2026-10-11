"use client";

import { useActionState } from "react";

import { startPaymentAction, type PayState } from "./actions";

export function PayButton({ token, label }: { token: string; label: string }) {
  const [state, action, pending] = useActionState<PayState, FormData>(startPaymentAction, {});
  return (
    <form action={action} className="mt-5">
      <input type="hidden" name="token" value={token} />
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-xl bg-flame-500 px-6 py-4 text-base font-extrabold text-navy-900 hover:bg-flame-400 disabled:opacity-60"
      >
        {pending ? "Taking you to the payment page…" : label}
      </button>
      {state.error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-flame-600">
          {state.error}
        </p>
      )}
    </form>
  );
}
