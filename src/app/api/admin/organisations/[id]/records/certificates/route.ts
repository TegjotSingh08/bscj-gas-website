import { officeCaller } from "@/lib/export/callers";
import { answer, certificatesDownload } from "@/lib/export/respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** One agency's released certificates, for the office: the same ZIP the agency can download. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return answer(
    request,
    async () => officeCaller((await params).id),
    (caller) => certificatesDownload(caller, new URL(request.url).searchParams),
  );
}
