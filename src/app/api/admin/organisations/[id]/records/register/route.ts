import { officeCaller } from "@/lib/export/callers";
import { answer, registerDownload } from "@/lib/export/respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** One agency's property register, for the office: the same file the agency can download. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return answer(request, async () => officeCaller((await params).id), registerDownload);
}
