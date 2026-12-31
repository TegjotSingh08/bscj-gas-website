/** One optional address for a copy. Inside whichever form sends the email. */
export function CopyTo({ id, label = "Also send a copy to (optional)" }: { id: string; label?: string }) {
  return (
    <label htmlFor={id} className="mt-2 block text-sm font-bold text-navy-900">
      {label}
      <input id={id} name="copyTo" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={254} placeholder="name@example.com" className="mt-1 block min-h-11 w-full rounded-xl border-2 border-navy-200 bg-white px-3 text-base font-normal text-navy-900" />
      <span className="mt-1 block text-xs font-normal text-navy-700">The same BSCJ email and PDF. The address is used once and is not saved to the customer.</span>
    </label>
  );
}

/** Copies already sent, with what happened to each. */
export function CopiesSent({ copies }: { copies: readonly { id: string; address: string | null; state: string; at: Date | null }[] }) {
  if (copies.length === 0) return null;
  return (
    <ul className="mt-2 grid gap-1 text-xs text-navy-700">
      {copies.map((copy) => (
        <li key={copy.id} className="[overflow-wrap:anywhere]">
          Copy to <strong>{copy.address}</strong>:{" "}
          {copy.state === "sent" ? `sent${copy.at ? ` ${copy.at.toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" })}` : ""}` : copy.state === "pending" ? "waiting, tried again on its own" : "not sent"}
        </li>
      ))}
    </ul>
  );
}
