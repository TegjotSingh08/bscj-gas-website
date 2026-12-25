import Link from "next/link";

import { SignOutButton } from "../admin/SignOutButton";

/**
 * The header on every engineer screen.
 *
 * One link, back to the day. There is no navigation to build here: an
 * engineer has a day and the job in front of them, and a menu of anything
 * else on a phone screen in a doorway is a menu of wrong taps.
 *
 * `back` is the job screen's way home. On the day itself it is omitted, so
 * the title is not also a link to where you already are.
 */
export function EngineerHeader({
  userName,
  back,
}: {
  userName: string;
  back?: boolean;
}) {
  return (
    <header className="bg-navy-900 text-white">
      <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="text-[0.7rem] font-bold uppercase tracking-[0.14em] text-flame-400">BSCJ Gas &amp; Heating</p>
          {back ? (
            <Link href="/engineer" className="inline-flex min-h-11 items-center text-lg font-extrabold text-white underline decoration-flame-500 decoration-2 underline-offset-4">
              ← Today
            </Link>
          ) : (
            <p className="truncate text-lg font-extrabold text-white">{userName}</p>
          )}
        </div>
        <SignOutButton variant="onDark" />
      </div>
    </header>
  );
}
