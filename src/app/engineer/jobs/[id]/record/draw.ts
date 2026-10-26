/**
 * Draws the certificate with the generator, in a same-origin frame.
 *
 * The phone editor edits the record; the *drawing* — the preview and the PDF —
 * is still done by the generator's own routine, so the document that is filed
 * is produced by exactly the code that has always produced it. The frame boots
 * from the server's saved draft (so what is drawn is what is saved), is
 * read-only, never saves, and is removed as soon as it has answered.
 */

export type DrawnCertificate = {
  blob: Blob;
  /** The very page image placed in the PDF, for a preview. */
  preview: string | null;
  /** The draft revision the drawing was made from. */
  revision: number;
  filename: string;
  signed: { issued: boolean; received: boolean };
};

type EmbedApi = {
  ready: Promise<{ ok: boolean; revision: number; submitted: boolean }>;
  renderPdf: () => Promise<DrawnCertificate>;
};

const TIMEOUT_MS = 30_000;

function within<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export async function drawCertificate(jobId: string): Promise<DrawnCertificate> {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.title = "Certificate drawing";
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:900px;height:1300px;border:0;";
  frame.src = `/engineer/certificate?job=${encodeURIComponent(jobId)}&embed=1`;
  document.body.appendChild(frame);

  try {
    await within(
      new Promise<void>((resolve) => frame.addEventListener("load", () => resolve(), { once: true })),
      TIMEOUT_MS,
      "The certificate drawing did not load.",
    );

    // The generator publishes its API once its script has run.
    const win = frame.contentWindow as (Window & { bscjEmbed?: EmbedApi | null }) | null;
    const started = Date.now();
    while (!win?.bscjEmbed && Date.now() - started < 10_000) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const api = win?.bscjEmbed;
    if (!api) throw new Error("The certificate drawing is not available.");

    const state = await within(api.ready, TIMEOUT_MS, "The certificate drawing did not finish loading.");
    if (!state.ok) throw new Error("The saved record could not be loaded to draw the certificate.");

    return await within(api.renderPdf(), TIMEOUT_MS, "Drawing the certificate took too long.");
  } finally {
    frame.remove();
  }
}
