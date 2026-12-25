import { agencyCaller } from "@/lib/export/callers";
import { answer, registerDownload } from "@/lib/export/respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The signed-in agency's property register, as a CSV. The agency is the session's; the address is not read at all. */
export async function GET(request: Request): Promise<Response> {
  return answer(request, agencyCaller, registerDownload);
}
