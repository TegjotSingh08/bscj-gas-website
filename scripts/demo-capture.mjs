/**
 * Walks the B2B demonstration in a real (headless) Chrome against the running
 * `npm run demo` session and writes screenshots plus a single offline PDF.
 *
 *     npm run demo            (terminal 1; leave it running)
 *     npm run demo:capture    (terminal 2)
 *
 * Output: docs/demo/fallback/  — PNGs per step, and BSCJ-demo-walkthrough.pdf
 * (no network needed to open it; every page is an image of the fictional demo).
 *
 * It signs in through the ordinary login forms with the fictional demo
 * accounts, drives only the demonstration server on 127.0.0.1, and restores the
 * fixtures at the end (`SIGUSR2` to the demo process) because the vacant-access
 * request it submits creates a job. Nothing else is contacted.
 */

import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const BASE = process.env.DEMO_BASE_URL ?? "http://127.0.0.1:3210";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(BASE)) {
  throw new Error("The capture only drives a local demonstration server.");
}
const PASSWORD = "demo-password-not-a-secret";
const OUT = path.resolve("docs/demo/fallback");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(OUT, { recursive: true });
const profile = mkdtempSync(path.join(tmpdir(), "bscj-demo-chrome-"));
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--hide-scrollbars",
    "about:blank",
  ],
  { stdio: "ignore" },
);

async function connect() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  throw new Error("Chrome did not start.");
}

const ws = new WebSocket(await connect());
await new Promise((r) => (ws.onopen = r));
let nextId = 0;
const pending = new Map();
ws.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  }
};
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? "evaluate failed");
  return result.result.value;
};

await send("Page.enable");

const DESKTOP = { width: 1280, height: 800, mobile: false, scale: 1 };
const PHONE = { width: 390, height: 844, mobile: true, scale: 2 };
async function viewport(v, height = v.height) {
  await send("Emulation.setDeviceMetricsOverride", {
    width: v.width,
    height,
    deviceScaleFactor: v.scale,
    mobile: v.mobile,
  });
}

async function go(url) {
  await send("Page.navigate", { url: url.startsWith("http") ? url : BASE + url });
  for (let i = 0; i < 240; i += 1) {
    await sleep(250);
    if ((await evaluate("document.readyState")) === "complete") break;
  }
  await sleep(700);
}

async function type(selector, text) {
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
  await send("Input.insertText", { text });
}

async function signIn(loginPath, email) {
  await send("Network.enable");
  await send("Network.clearBrowserCookies");
  await go(loginPath);
  await type('input[type="email"]', email);
  await type('input[type="password"]', PASSWORD);
  await evaluate(`document.querySelector('form button[type="submit"], form button').click()`);
  for (let i = 0; i < 60; i += 1) {
    await sleep(250);
    if (!(await evaluate("location.pathname")).endsWith("/login")) break;
  }
  await sleep(1500);
}

/** Click the first element (a, button, label) whose text contains `text`. */
const clickText = (text, selector = "a, button, label") =>
  evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.trim().includes(${JSON.stringify(text)}));
    if (!el) return false;
    el.scrollIntoView({ block: "center" });
    el.click();
    return true;
  })()`);

const hrefFor = (text) =>
  evaluate(`(() => {
    const el = [...document.querySelectorAll("a")].find((e) => e.textContent.trim().includes(${JSON.stringify(text)}));
    return el ? el.getAttribute("href") : null;
  })()`);

/** The job link whose own row (not a whole list) mentions `address`. */
const jobLinkFor = (address) =>
  evaluate(`(() => {
    for (const a of document.querySelectorAll('a[href^="/portal/jobs/"]')) {
      let el = a;
      while (el.parentElement && el.parentElement.querySelectorAll('a[href^="/portal/jobs/"]').length === 1) el = el.parentElement;
      if (el.textContent.includes(${JSON.stringify(address)})) return a.getAttribute("href");
    }
    return null;
  })()`);

const manifest = [];
async function shot(name, title, caption, v = DESKTOP, { scrollText, full = false } = {}) {
  await viewport(v);
  if (scrollText) {
    await evaluate(`(() => {
      const el = [...document.querySelectorAll("h1,h2,h3,legend,p,dt,div,span")].find((e) => e.children.length < 3 && e.textContent.trim().startsWith(${JSON.stringify(scrollText)}));
      if (el) { el.scrollIntoView({ block: "start" }); window.scrollBy(0, -24); }
    })()`);
    await sleep(300);
  } else {
    await evaluate("window.scrollTo(0, 0)");
  }
  if (full) {
    const height = Math.min(await evaluate("document.documentElement.scrollHeight"), 2600);
    await viewport(v, height);
    await sleep(300);
  }
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  const file = `${name}.png`;
  writeFileSync(path.join(OUT, file), Buffer.from(data, "base64"));
  manifest.push({ file, title, caption, phone: v.mobile });
  console.log("captured", file);
}

/** Download a document through the signed-in session and render page 1 to PNG. */
async function documentImage(name, href, title, caption) {
  const base64 = await evaluate(`(async () => {
    const r = await fetch(${JSON.stringify(href)}, { credentials: "include" });
    if (!r.ok) return "ERR " + r.status;
    const b = new Uint8Array(await r.arrayBuffer());
    let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s);
  })()`);
  if (base64.startsWith("ERR")) throw new Error(`${name}: ${base64}`);
  const pdf = path.join(OUT, `${name}.pdf`);
  writeFileSync(pdf, Buffer.from(base64, "base64"));
  const png = path.join(OUT, `${name}.png`);
  execFileSync("sips", ["-s", "format", "png", "--resampleHeight", "1700", pdf, "--out", png], { stdio: "ignore" });
  manifest.push({ file: `${name}.png`, title, caption, portrait: true });
  console.log("rendered", name);
}

if (process.env.DEMO_SHOTS) {
  // Design review: DEMO_SHOTS="/portal,/portal/portfolio/{property.orchard}" DEMO_WIDTHS="1280,430,375" DEMO_OUT=/tmp/x
  // Takes full-page shots as the agency; {job.x} / {property.x} come from the running demo's ids.
  const ids = JSON.parse(readFileSync(path.join(process.env.TMPDIR ?? tmpdir(), "bscj-demo-ids.json"), "utf8"));
  const out = path.resolve(process.env.DEMO_OUT ?? "docs/demo/design");
  mkdirSync(out, { recursive: true });
  try {
    await signIn("/portal/login", "agent@demo.example.invalid");
    for (const width of (process.env.DEMO_WIDTHS ?? "1280").split(",").map(Number)) {
      const v = width >= 768 ? { width, height: 800, mobile: false, scale: 1 } : { width, height: 844, mobile: true, scale: 2 };
      for (const spec of process.env.DEMO_SHOTS.split(",")) {
        const url = spec.replace(/\{(\w+)\.(\w+)\}/g, (_, kind, key) => (kind === "job" ? ids.jobs : ids.properties)[key]);
        await viewport(v);
        await go(url);
        const height = Math.min(await evaluate("document.documentElement.scrollHeight"), Number(process.env.DEMO_MAXH ?? 2600));
        await viewport(v, Math.max(v.height, height));
        await sleep(400);
        const { data } = await send("Page.captureScreenshot", { format: "png" });
        const name = `${spec.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "root"}-${width}.png`;
        writeFileSync(path.join(out, name), Buffer.from(data, "base64"));
        const overflow = await evaluate("document.documentElement.scrollWidth - window.innerWidth");
        console.log("shot", name, overflow > 0 ? `HORIZONTAL OVERFLOW ${overflow}px` : "no overflow");
      }
    }
  } finally {
    ws.close();
    chrome.kill("SIGTERM");
    await sleep(800);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  process.exit(0);
}

if (process.env.DEMO_MAKE_CERT === "1") {
  // One-off: draw the sample certificate with the generator itself (the code that draws every real one),
  // from the prepared, signed, fictional record on the completed demo job. Output: docs/demo/.
  try {
    await viewport(DESKTOP);
    await signIn("/admin/login", "engineer@demo.example.invalid");
    const jobId = JSON.parse(readFileSync(path.join(process.env.TMPDIR ?? tmpdir(), "bscj-demo-ids.json"), "utf8")).jobs.linden;
    if (!jobId) throw new Error("The completed demo job was not found on the engineer's list.");
    await go(`/engineer/certificate?job=${jobId}&embed=1`);
    const base64 = await evaluate(`(async () => {
      for (let i = 0; i < 100 && !window.bscjEmbed; i++) await new Promise((r) => setTimeout(r, 100));
      const state = await window.bscjEmbed.ready;
      if (!state.ok) return "ERR not ok";
      const out = await window.bscjEmbed.renderPdf();
      const b = new Uint8Array(await out.blob.arrayBuffer());
      let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
      return btoa(s);
    })()`);
    if (base64.startsWith("ERR")) throw new Error(base64);
    const target = path.resolve("docs/demo/DEMO-NOT-VALID-certificate.pdf");
    writeFileSync(target, Buffer.from(base64, "base64"));
    console.log("wrote", target);
  } finally {
    ws.close();
    chrome.kill("SIGTERM");
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  process.exit(0);
}

try {
  // ---- Agency, desktop --------------------------------------------------
  await viewport(DESKTOP);
  await signIn("/portal/login", "agent@demo.example.invalid");
  await go("/portal");
  await shot("01-dashboard", "1. Dashboard — what needs attention", "Overdue and upcoming certificate renewals, and work in progress, for the whole portfolio on one screen.");

  const orchard = await hrefFor("14 Orchard Close");
  await go(orchard);
  await shot("02-property", "2. Property — tenant, access and certificate", "Landlord, tenant, occupancy, the certificate date and the work already requested for this property.", DESKTOP, { full: true });

  await go("/portal/portfolio");
  await shot("03-portfolio", "Portfolio — every property and its renewal state", "Occupied and vacant properties, with certificate dates overdue, upcoming and missing.");

  const mason = await hrefFor("18 Mason Way");
  await go(`${mason}/book`);
  await clickText("Collect keys", "label");
  await sleep(400);
  await evaluate(`(() => {
    const set = (id, value) => { const el = document.getElementById(id); const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
    set("collectionAddress", "Westfield Lettings office, 2 Demonstration Street, Wolverhampton");
    set("contactName", "Demo Agent"); set("contactPhone", "07700 900301");
    set("keyReference", "Key tag DEMO-18"); set("collectionHours", "Weekdays 9:00 to 17:00");
    set("returnInstructions", "Return to the office reception.");
  })()`);
  await sleep(300);
  await shot("04-request-keys", "3. Request work at a vacant property", "Keys are collected from the agency. No tenant is invited and no tenant has to pick a time.", DESKTOP, { scrollText: "How will we get in" });
  await clickText("Book this work", "button");
  for (let i = 0; i < 40; i += 1) {
    await sleep(300);
    if (/\/portal\/jobs\//.test(await evaluate("location.pathname"))) break;
  }
  await sleep(800);
  await shot("05-request-result", "Request received", "The new request is recorded straight away. Access is arranged and BSCJ fixes the appointment.", DESKTOP, { full: true });

  await go("/portal/jobs");
  const foundry = await jobLinkFor("22 Foundry Lane");
  const canal = await jobLinkFor("5 Canal Street");
  await shot("06-jobs", "4. Jobs — progress at a glance", "Every request with a clear status: received, access arranged, appointment scheduled, completed.");
  await go(foundry);
  await shot("07-job-access", "Existing job — progress and access", "A vacant property with keys to collect. The status says what happens next.", DESKTOP, { full: true });

  await go(canal);
  await shot("08-job-scheduled", "Existing job — appointment agreed", "An occupied property where the tenant agreed a time.", DESKTOP, { full: true });

  // ---- Completed example: certificate and invoice ---------------------------
  await go("/portal/portfolio");
  const linden = await hrefFor("16 Linden Grove");
  await go(linden);
  await shot("09-completed-property", "5. Completed example — the property record", "The released sample certificate sets the next renewal date.", DESKTOP, { full: true });
  const jobHref = await evaluate(`(() => { const a = [...document.querySelectorAll("a")].find((e) => /^\\/portal\\/jobs\\//.test(e.getAttribute("href") || "")); return a ? a.getAttribute("href") : null; })()`);
  await go(jobHref);
  await shot("10-completed-job", "Completed job and sample certificate", "Certificate and job details together.", DESKTOP, { full: true });
  const certHref = await evaluate(`(() => { const a = [...document.querySelectorAll("a")].find((e) => (e.getAttribute("href") || "").startsWith("/api/documents/")); return a ? a.getAttribute("href") : null; })()`);
  if (certHref) await documentImage("11-sample-certificate", certHref, "Sample certificate — DEMO, NOT VALID", "A fictional demonstration certificate. It certifies nothing.");

  await go("/portal/invoices");
  await shot("12-invoices", "Invoices", "Issued invoices for this agency only. Payment is not connected: the invoice states how it would be paid.");
  const invoice = await hrefFor("BSCJ-");
  await go(invoice);
  await shot("13-invoice", "Sample invoice", "Issued invoices cannot be edited. The service address is frozen when it is issued.", DESKTOP, { full: true });
  const invoicePdf = await evaluate(`(() => { const a = [...document.querySelectorAll("a")].find((e) => (e.getAttribute("href") || "").startsWith("/api/documents/")); return a ? a.getAttribute("href") : null; })()`);
  if (invoicePdf) await documentImage("14-sample-invoice-pdf", invoicePdf, "Sample invoice PDF — DEMONSTRATION", "A fictional invoice. Nothing is payable.");

  // ---- Agency, phone ------------------------------------------------------
  await go("/portal");
  await shot("p1-dashboard", "On a phone — dashboard", "", PHONE, { full: true });
  await go(orchard);
  await shot("p2-property", "On a phone — property", "", PHONE, { full: true });
  await go(`${mason}/book`);
  await shot("p3-book", "On a phone — request work", "", PHONE, { full: true });
  await go(foundry);
  await shot("p4-job", "On a phone — job", "", PHONE, { full: true });

  await go("/portal");
  await clickText("More", "button");
  await sleep(500);
  await shot("p5-menu", "On a phone — More menu", "", PHONE);

  // ---- Optional engineer segment (separate sign-in, phone width) ----------------
  const pear = JSON.parse(readFileSync(path.join(process.env.TMPDIR ?? tmpdir(), "bscj-demo-ids.json"), "utf8")).jobs.pear;
  await viewport(PHONE);
  await signIn("/admin/login", "engineer@demo.example.invalid");
  await go(`/engineer/jobs/${pear}`);
  await shot("e1-engineer-job", "Engineer — today's job", "", PHONE, { full: true });
  await go(`/engineer/jobs/${pear}/record`);
  await shot("e2-engineer-record", "Engineer — certificate form", "", PHONE);
  await clickText("Next", "button");
  await sleep(600);
  await shot("e3-engineer-record-next", "Engineer — next step", "", PHONE);
  manifest.forEach((m) => { if (m.phone) m.group = m.file.startsWith("e") ? "engineer" : m.file.startsWith("p5") ? "extra" : "agency"; });

  writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));
} finally {
  ws.close();
  chrome.kill("SIGTERM");
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
}

// ---- Build the single offline PDF from the images -----------------------------
if (process.env.DEMO_SKIP_PDF !== "1") {
  const items = JSON.parse(readFileSync(path.join(OUT, "manifest.json"), "utf8"));
  const img = (file) => `data:image/png;base64,${readFileSync(path.join(OUT, file)).toString("base64")}`;
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  const phones = items.filter((i) => i.phone && i.group === "agency");
  const engineerPhones = items.filter((i) => i.phone && i.group === "engineer");
  const pages = items
    .filter((i) => !i.phone)
    .map((i) => `<section class="page"><header><h1>${esc(i.title)}</h1><p>${esc(i.caption)}</p></header>
      <div class="shot ${i.portrait ? "portrait" : ""}"><img src="${img(i.file)}"></div><footer>DEMONSTRATION — fictional data, not live</footer></section>`);
  const cover = `<section class="page cover"><div><p class="eyebrow">BSCJ GAS &amp; HEATING</p><h1>Agency portal walkthrough</h1>
    <p>A short, offline copy of the demonstration. Every name, address, certificate and invoice is fictional.</p>
    <p class="note">Sample documents are marked DEMO. Nothing was sent, scheduled with a calendar or paid.</p></div></section>`;
  const phonePage = `<section class="page"><header><h1>On a phone</h1><p>The same portal at 390 px wide: dashboard, property, request work and job.</p></header>
    <div class="phones">${phones.map((p) => `<img src="${img(p.file)}">`).join("")}</div><footer>DEMONSTRATION — fictional data, not live</footer></section>
    <section class="page"><header><h1>Optional: the engineer's phone form</h1><p>Separate sign-in. The engineer fills the certificate on a phone; the PDF is drawn from the saved record (sample on the earlier page).</p></header>
    <div class="phones">${engineerPhones.map((p) => `<img src="${img(p.file)}">`).join("")}</div><footer>DEMONSTRATION — fictional data, not live</footer></section>`;
  const html = `<!doctype html><meta charset="utf-8"><style>
    @page { size: 1123px 794px; margin: 0 }
    * { box-sizing: border-box } body { margin: 0; font-family: -apple-system, Helvetica, Arial, sans-serif; color: #10213a }
    .page { width: 1123px; height: 794px; padding: 28px 40px; page-break-after: always; display: flex; flex-direction: column; overflow: hidden }
    header h1 { margin: 0 0 4px; font-size: 24px } header p { margin: 0 0 12px; font-size: 15px; color: #3b4a63 }
    .shot { flex: 1; min-height: 0; display: flex; justify-content: center } .shot img { max-width: 100%; max-height: 100%; border: 1px solid #c9d2e0; border-radius: 6px; object-fit: contain; object-position: top }
    .phones { flex: 1; min-height: 0; display: flex; gap: 14px; justify-content: center } .phones img { height: 100%; width: auto; border: 1px solid #c9d2e0; border-radius: 10px }
    footer { margin-top: 8px; font-size: 11px; color: #6a7891; text-align: right }
    .cover { justify-content: center; background: #10213a; color: #fff } .cover h1 { font-size: 42px; margin: 8px 0 18px } .cover p { font-size: 18px; max-width: 760px; line-height: 1.5 }
    .eyebrow { color: #f28c28; letter-spacing: .12em; font-weight: 700; font-size: 14px !important } .note { color: #f6c79b }
  </style>${cover}${pages.join("")}${phonePage}`;
  const htmlPath = path.join(OUT, "walkthrough.html");
  writeFileSync(htmlPath, html);
  const pdfPath = path.join(OUT, "BSCJ-demo-walkthrough.pdf");
  execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--print-to-pdf=${pdfPath}`, `file://${htmlPath}`], { stdio: "ignore", timeout: 120000 });
  rmSync(htmlPath, { force: true });
  console.log("wrote", pdfPath, existsSync(pdfPath));
}

// ---- Restore the fixtures (the capture submitted a request) -----------------
try {
  const pid = Number(readFileSync(path.join(process.env.TMPDIR ?? tmpdir(), "bscj-demo.pid"), "utf8"));
  process.kill(pid, "SIGUSR2");
  console.log("Asked the demo to restore its fixtures.");
} catch {
  console.log("Run `npm run demo:reset` to restore the fixtures.");
}
