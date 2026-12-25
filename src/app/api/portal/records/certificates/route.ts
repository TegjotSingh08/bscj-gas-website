import { agencyCaller } from "@/lib/export/callers";
import { answer, certificatesDownload } from "@/lib/export/respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The signed-in agency's released certificates, as a ZIP. Only `from`, `to` and `landlord` are read, and the landlord must be theirs. */
export async function GET(request: Request): Promise<Response> {
  return answer(request, agencyCaller, (caller) => certificatesDownload(caller, new URL(request.url).searchParams));
}
