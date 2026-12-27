/**
 * The public website's own booking code, running as its own program.
 *
 * Started by `test/integration/two-sites.test.ts` with the website's folder as its
 * working directory, so every file here is the website's and not this office's. Its
 * calls to Google, the shared store and the postcode service go back to the test,
 * which stands in for all three. It has no way to reach the real ones.
 */
import path from "node:path";
import { pathToFileURL } from "node:url";

const home = process.env.TWO_SITES_WORLD;
const realFetch = globalThis.fetch;
globalThis.fetch = (url, init = {}) =>
  realFetch(home, { method: "POST", body: JSON.stringify({ url: String(url), method: init.method ?? "GET", body: init.body ? String(init.body) : null }) });

const route = (name) => import(pathToFileURL(path.resolve(`src/app/api/${name}/route.ts`)).href);
const [book, hold, availability] = await Promise.all([route("book"), route("hold"), route("availability")]);

process.on("message", async ({ id, name, body, from }) => {
  const headers = { "Content-Type": "application/json", "x-forwarded-for": from };
  const url = `http://website.example.invalid/api/${name}`;
  const response = name === "availability"
    ? await availability.GET(new Request(url, { headers }))
    : await (name === "book" ? book : hold).POST(new Request(url, { method: "POST", headers, body: JSON.stringify(body) }));
  process.send({ id, status: response.status, body: await response.json() });
});
// Its own terms, which may be a different version from this office's.
const { TERMS_VERSION } = await import(pathToFileURL(path.resolve("src/lib/booking/terms.ts")).href);
process.send({ ready: true, terms: TERMS_VERSION });
