# Shared brief (read first)

BSCJ is a small UK gas-safety business. This repo (Next.js 16.3, TypeScript, Tailwind 4, Drizzle/Postgres) is its
website plus "V2": an office (`/admin`), an agency portal (`/portal`), an engineer area (`/engineer`) and tenant
scheduling (`/schedule`). You own ONE feature, in YOUR OWN git worktree. Other agents are building other features
in sibling worktrees at the same time.

Read `CLAUDE.md` in the worktree, then the code nearest your feature. Follow the patterns there: server code guards
(`requireAdmin` / `requireAgent` / `requireEngineer`, and the `...OrThrow` forms in actions), capabilities in
`src/lib/auth/roles.ts`, `organisationCondition` scoping, `recordAudit`, `activity` rows, pure logic apart from
queries, comments that say why. This Next.js version differs from older ones: check `node_modules/next/dist/docs` if unsure.

## Hard rules
- Work ONLY inside your worktree. `cd` to it in every command. Never touch any other folder, branch or worktree.
- NEVER push, deploy, open a PR, or contact any real service. Never read `.env*` files outside the worktree (there are none in it).
  Never run `npm run db:migrate`, `admin:create`, or anything with `BSCJ_PILOT`.
- NO database migration and no edit to `drizzle/` or `schema.ts` (the lead owns them).
- Never trust a price, status, organisation or ownership from the browser. Derive it on the server, scoped to the session.
- Do not invent business facts: no prices, tiers, policies, legal or gas-safety claims. They are typed in by the owner.
- Nothing may be sent automatically that is not already. Never put a key-safe code or location in a list, log, email,
  activity or audit entry. No customer details in logs.
- Do not change: prices, booking hours, the public booking flow, certificate rules, invoice numbering, existing PDFs.
- No new dependencies. Do not redesign existing screens. Office pages use the components in `src/components/ops/ui.tsx` and
  the `ops-*` classes (see `src/app/admin/arrange/page.tsx`); portal and engineer pages keep their own existing look.
- Plain, short UK English on screen. No em dashes in new interface text. Mobile first, 44px targets, labelled fields, errors in text.
- "Unavailable" is never shown as zero or none.
- Do not start subagents. Do not start a dev server or browser: the lead does browser checks after joining the work.

## Tests
- Pure logic: `src/**/*.test.ts` beside it. Database behaviour and role boundaries: ONE new file in `test/integration/`
  (copy the setup of `test/integration/owner-dashboard.test.ts`). Test behaviour, including another agency, the wrong role,
  a double submission and a stale page. No snapshot tests.
- Unit: `node --conditions=react-server --experimental-test-module-mocks --import ./scripts/test-resolver.mjs --test <files>`
- Integration: `/private/tmp/claude-501/s/934154921450/scratchpad/build/it.sh test/integration/<yours>.test.ts`. The port is shared,
  so ALWAYS use that script, run only your own file (plus at most two closely related ones at the end), and expect to queue.
- Before finishing: `npx tsc --noEmit`, `npx eslint <your files>`, `npm test` (whole unit suite; some tests read source text and guard wording).
  If an existing test fails, work out whether it is right: change your code first, and a test only when the rule it states has truly changed.

## Finish
Keep edits to shared files (nav, job page, schema-adjacent modules, roles) small and local, because branches are merged together.
Commit on your branch, in one or two commits, message ending exactly with:
Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
You have about 40 minutes. A smaller complete feature beats a larger unfinished one.
Report in under 250 words: what works, what you deliberately left out, any owner decision needed, test counts, the commit,
and anything you are unsure about. State failures plainly.
