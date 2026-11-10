/**
 * The BSCJ mark for the portal: the flame from the site's own icon (`app/icon.svg`)
 * beside the business name as it is already written everywhere else. No new
 * logo, accreditation or claim — just the existing identity, set with care.
 */
export function Flame({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={className}>
      <rect width="64" height="64" rx="14" fill="#f78d09" />
      <path d="M32 10c2 8-5 11-5 18a5 5 0 0 0 10 0c0-2-.6-3.6-1.2-5 5 3.4 8.2 8.2 8.2 13.6C44 45.5 38.6 51 32 51s-12-5.5-12-14.4C20 26 26.4 17.6 32 10z" fill="#0b1b30" />
    </svg>
  );
}

export function Wordmark({ tone = "light" }: { tone?: "light" | "dark" }) {
  const main = tone === "light" ? "text-white" : "text-navy-900";
  const sub = tone === "light" ? "text-navy-200" : "text-navy-700";
  return (
    <span className="flex items-center gap-3">
      <Flame />
      <span className="leading-none">
        <span className={`block text-xl font-black tracking-tight ${main}`}>BSCJ</span>
        <span className={`mt-1 block text-[0.7rem] font-semibold uppercase tracking-[0.14em] ${sub}`}>Gas &amp; Heating</span>
      </span>
    </span>
  );
}
