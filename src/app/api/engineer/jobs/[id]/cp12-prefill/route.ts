import { NextResponse } from "next/server";

/**
 * Retired 27 December 2026.
 *
 * This used to hand the engineer a file of a job's names, address and phone
 * numbers for the certificate form. The connected form replaced it and no screen
 * linked here any more, but the address still answered. It now answers everybody
 * alike and reads nothing. Downloads made before stay in the audit record.
 */
export function GET() {
  return NextResponse.json(
    { error: "gone", message: "This download has been removed. Open the gas safety record from the job instead." },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
