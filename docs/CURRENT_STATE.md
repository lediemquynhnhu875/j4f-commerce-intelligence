# Project State and Handoff

Updated: 2026-12-15 (Asia/Saigon).

## Responsive UI/UX Fixes Across User, Admin, and Auth Views - 2026-12-15

Branch: `feature/frontend-product-layout`. Fixed mobile (`390px`, `427px`),
tablet (`768px`), and small-laptop (`1073px`) layout defects.

Changes:
- [frontend/src/app/globals.css](../frontend/src/app/globals.css):
  - Removed global `white-space: normal` on `.live-app-shell.user .button` that crushed
    action CTAs into tall multi-line blocks inside narrow table cells and banners;
    kept wrapping scoped to `.bulk-action-buttons`.
  - Added `flex-wrap: wrap` on `.action-banner`/`.opportunity-banner` with
    `white-space: nowrap; flex-shrink: 0` on banner buttons (full-width below `640px`).
  - Added `display: grid` and `min-width: 0` to `.kanban.kanban-three` and moved
    the single-column stack breakpoint to `@media (max-width: 1180px)` so Kanban
    columns stack cleanly without horizontal clipping on tablet or small laptop widths.
  - Restored `.notification-button` visibility on mobile (`<= 640px`) by truncating
    `.store-pill > span` cleanly instead of hiding the bell.
  - Added responsive stacked-card layouts at `<= 1120px` for `.overview-priority-card`
    and `<= 720px` for `.responsive-kv-card` tables, plus tighter mobile OTP box sizing.
  - Fixed mobile (`<= 640px`) `.catalog-filters .search-field` flex-basis height bug
    (was `flex: 1 1 16rem` inside a column container, inflating to 256px tall), arranged
    add/import buttons in a 2-column row, and prevented `<select>` intrinsic option width
    from clipping panel bounds.
- Added responsive table/card hooks and `data-label` attributes in
  [overview.tsx](../frontend/src/page/user/overview.tsx),
  [analysis.tsx](../frontend/src/page/user/analysis.tsx),
  [recent-analyses.tsx](../frontend/src/components/admin/recent-analyses.tsx),
  [stores.tsx](../frontend/src/page/admin/stores.tsx),
  [accounts.tsx](../frontend/src/page/admin/accounts.tsx), and
  [configuration.tsx](../frontend/src/page/admin/configuration.tsx).
- Added [responsive.spec.ts](../frontend/tests/release/responsive.spec.ts)
  covering mobile (`427x952`) and laptop (`1073x728`) layout invariants.

Verification (post-edit):
- `frontend`: `npm run lint`, `npx tsc --noEmit`, and `npm run build` pass.
- Multi-viewport Playwright audit (`427x952`, `390x844`, `768x1024`, `1073x728`,
  `1440x900` across `/login`, all 4 User pages, all 5 Admin pages, NotificationCenter,
  ChatWidget, and Add Account/Product modals): 50/50 viewport-route checks passed
  with 0 document/table overflow, 0 tall-input bugs, 0 clipped selects/panels,
  0 right-clipped Kanban columns, and 0 crushed buttons.
- `npx playwright test tests/release/responsive.spec.ts`: 1/1 passed.
- Note: full baseline `npm run test:e2e` run before edits showed 3 pre-existing branch
  failures unrelated to responsive CSS (`workflows.spec.ts:88` status option count,
  `workflows.spec.ts:450` strict mode 2 `.audit-details > summary`, `workspace.spec.ts:345`
  old overview catalog string).
- `backend`: `npm test` passed (41/41).

## F001 guest login recovery - 2026-12-15

- The configured Neon database had an active seller template but lacked
  migrations 010 and 011. The Windows checkout of 009 used CRLF and its
  exact LF representation matched the recorded SHA-256. The migration
  runner now checks both uniform Git line endings while rejecting content
  changes. No existing migration or stored checksum was edited.
- With the contributor's approval, ran backend npm run db:migrate against
  the configured Neon database. Both 010 and 011 applied. Guest login now
  reports GUEST_UNAVAILABLE with an operator log if demo objects are missing.
- Backend typecheck and all 42 tests passed. Temporary PGlite checks covered
  missing schema, migration 010 alone and the complete shared store flow.
  Two independent local Chromium contexts using the local Next apps and
  Neon signed in through the guest button and loaded overview (HTTP 200).
  Logging out one left the other active. After both signed out, read-only
  checks found one shared workspace and 541 copied products (531 visible,
  10 archived). The source count remained 541.
- No Git push or web deployment. Hosted frontend and backend still need
  verification after deployment. This supersedes earlier local-only notes.

## F001 shared seller demo - 2026-12-15

- [ADR 0018](decisions/0018-shared-guest-store.md) supersedes per-visitor
  copies. One persistent demo per configured template, individual one-hour
  sessions and a ten-second revision check on visible guest pages.
- Applied all migrations on temporary PGlite only. SQL and API regression
  checks covered shared reads, edits, imports, archive, saved analyses, actions,
  admin denial, template isolation, expiry, logout and returning visitors.
  Two independent Chromium contexts used the local backend and oof-p25
  model. The second saw the first guest's analysis without reloading and
  stayed signed in after the first signed out.
- Both production builds passed, as did backend typecheck and 41 tests,
  frontend targeted ESLint and test typecheck, and 20 Playwright tests
  across guest, navigation, overview images and analysis timeline. The
  guest dialog test preserved unsaved input and refreshed after closing.
- No hosted changes. Apply migrations through 011 before deploying backend
  and frontend. Set GUEST_USER_ID to a public-safe template. Verify first
  concurrent logins on hosted PostgreSQL and monitor demo storage growth.

## F001 isolated seller trials - 2026-12-15 (superseded by ADR 0018)

- Migration 010, auth, request-db and seller services now provision a separate
  one-hour copy per guest. The frontend exposes normal seller controls and
  explains the lifetime. See [ADR 0017](decisions/0017-isolated-guest-workspaces.md).
- Both production builds, backend typecheck and 41 tests, frontend targeted
  ESLint, test TypeScript and diff checks passed. All 19 Playwright cases in
  guest, navigation, overview-images and analysis-timeline passed on a separate
  local port. The mobile check now waits for the catalog's own loading region
  and passed three repeat runs. The entire release suite was not rerun.
- PGlite with migrations and synthetic data passed backend/tests/guest-workspaces.sql.
  Two guest sessions and the template verified separate edits, imports, archive,
  statistics, inference and action writes, denial of admin access, logout,
  expiry and cleanup. An additional Chromium run used the real local Next
  frontend, backend handler and FastAPI with the local oof-p25 bundle. A new
  backpack returned HTTP 201 and performing_well only in the guest trial.
- No live database changes, push or deployment. Before hosted acceptance, apply
  migration 010, deploy the backend with GUEST_USER_ID pointing to a small
  public-safe template and deploy the frontend. Measure real storage per trial
  and concurrent usage on Neon. Expired copies are collected on later guest logins.

## F005 demo overview thumbnails - 2026-12-15

- The designated demo store prioritizes photos for the eight-row review panel
  and can substitute rows for failed images. See [ADR 0016](decisions/0016-demo-overview-thumbnails.md).
- Backend typecheck and 41 tests, frontend build, targeted ESLint, test TypeScript
  and 10 Playwright cases (overview images, guest and navigation) passed.
- Isolated PGlite checked demo vs ordinary ranking, missing photos, counts and
  suggestions. With 383 open products, 60 warm queries per variant measured
  median 5.46 ms before and 6.47 ms after. These local estimates exclude network,
  image downloads and cold starts. Production timing and real image availability
  remain unverified. Deploy backend and frontend together.

## F001 shared workspace navigation - 2026-12-15

- The frontend role layout now owns Auth and LiveShell. Same-role links keep
  the header and sidebar mounted while workspace skeletons show pending data.
  The session hook rechecks on focus and clears state on logout or a denied
  session. The API client also signals protected 401s. Server-side permission
  checks, the cookie mechanism and the database are unchanged by this task.
- Frontend `npm.cmd run build`, ESLint on touched files and
  `tsc --noEmit -p tests/tsconfig.json` passed. `npm.cmd run test:e2e`
  passed 37/40 including all seven cases in `tests/release/navigation.spec.ts`.
  The same three earlier failures remain in workflows.spec.ts (option count,
  ambiguous audit selector) and workspace.spec.ts (old overview text).
- A local production build with the backend handler and synthetic PGlite
  records verified mobile guest login, one auth/me request across the four
  seller pages, and logout across two tabs. Playwright also verified one
  auth/me across all five admin pages and a new check after reload.
- No hosted changes or live Neon tests. Check the first load and subsequent
  page transitions on Vercel after deploying the frontend. Sleeping backend
  instances can still delay API responses.

## F001 original guest store access (superseded by ADR 0017) - 2026-12-15

- Backend auth and API, login page, cookie proxy, seller controls and
  [ADR 0015](decisions/0015-guest-store-access.md) add independent one-hour
  guest sessions. The backend restricts guests to store reads, assistant and logout.
- Local Next.js reads GUEST_USER_ID=2394. Enable only after confirming the
  store and its exports can be public. Deploy the backend with that setting
  and the frontend separately. No DB migration or production deploy was run.
- Backend TypeScript and 41 tests, frontend production build, targeted ESLint
  and diff checks passed. A temporary PGlite database with the migrations and
  synthetic users exercised two sessions, role and suspension checks, read-only
  enforcement, assistant, logout and password login. Chromium exercised the real
  cookie proxy against the local handler, including a mobile guest login.
- Playwright initially passed 29/33. The new guest test passed on rerun after
  modeling the anonymous session check after logout. Three other tests still
  expect older UI (eight status choices, one audit summary and old overview
  copy). Live Neon and hosted acceptance remain unverified.

## Revised Business Plan Exported to Competition Docs - 2026-12-14

Documentation only (no application source, database, or ML code modified).

Changes:
- Added standalone [Sellens_Business_Plan_Hoan_Chinh.docx](competition/Sellens_Business_Plan_Hoan_Chinh.docx)
  and updated [docs/competition/README.md](competition/README.md): 12-month SaaS
  business plan covering positioning, ICP, 3-tier pricing + audit setup, GTM/marketing
  playbook, onboarding/retention, 4-founder RACI/SOPs, risk matrix, and 3-scenario
  financial projections.

Verification:
- Validated OOXML ZIP integrity (`testzip() is None`), XML parsing (`529` paragraphs,
  `12` tables summing to `9866 dxa`), and `0` leftover raw Markdown tokens.

## Readable Suggestions and Store Assistant - 2026-12-11

Requested by Như after feedback that suggestions were too generic, Claude
Code-assisted, branch `feature/frontend-recommendations-chatbot` from `main` at
`da427fc`. Merged in PR #37 (`main` at `bce6d7b`), deployed by Huy and live on
the web since 2026-12-11. Touches Mai's backend and Huy's frontend areas.

Changes:
- Suggestions now show a plain headline, the reason with the product's own
  figures, concrete steps by product type, effort, a finish condition and a
  priority. Derived on read in `backend/src/server/services/guidance.ts`, so it
  covers stored analyses with no migration, bundle change or re-scoring.
- Products that sell at least as much as their peers are no longer told to
  review their price as a priority.
- "Hỏi Sellens" chat for store owners: `POST /workspace/assistant`
  (`services/assistant.ts`) and `frontend/src/components/chat-widget.tsx`.
  Rule-based; it refuses questions outside the store and the analysis.
- See the [data contract](rules/data-contracts.md#readable-suggestions-guidance).

Verification:
- `npm test` in `backend`: 40 pass, 17 of them new.
- Guidance generated for 6,000 stored suggestions read from Neon: no missing or
  malformed text.
- Local browser run on a seeded seller account: overview, suggestion and
  analysis pages and the chat, plus a 390 px viewport; no console errors.
- Playwright `tests/release`: 24 pass, 8 fail. The same 8 fail on `main` at
  `da427fc`.

- Chat colours changed after contributor feedback that the text was hard to
  read: user messages are dark text on light purple. Confirmed in the live CSS.
- Live site, seeded seller account: backend ready with the database connected;
  the assistant answered three store questions and refused an out-of-scope one,
  each in 0.6-1.5 s; all 19 suggestion cards show the new guidance; no console
  errors. An earlier live run stalled on its second question; a rerun with
  different waits did not, and the cause is unknown.

Not verified: connected Playwright suites; accepting or rejecting suggestions
and running a new analysis on the live site (both change real data); wording
with real sellers. The assistant matches keywords, so unusual phrasing may be
refused.

Next step: collect seller feedback on the wording. No environment variable,
migration or bundle change was needed.

## README Banner Colours Match the Web App - 2026-12-10

Requested by Như, Claude Code-assisted, branch
`feature/docs-readme-banner-colors` from `main` at `88b2f99`. Documentation only.

- `docs/assets/readme/banner.svg` now uses the web palette from
  `frontend/src/app/globals.css`:
  - light page background with pink and blue glows;
  - the logo gradient `#8bb9ed → #afc8f2 → #e9adce`;
  - the primary button gradient `#5367bd → #734eb1 → #a33f84`;
  - text `#2e234d` and `#604681`.

  Layout and wording are unchanged.
- The README header badges use the same colours.
- Verification: rendered the SVG in headless Chrome and checked the diff. Not
  checked on GitHub itself, or in its dark mode. Merged as PR #34; the raw
  files on `main` carry the new colours.

## Peer-P25 Low-sales Status Live on the Web - 2026-12-10

Same branch and owner as the ML part below. At Như's instruction, Claude Code
also did the database/backend part (Mai's area) and the frontend part (Huy's
area), so the rule can reach the web. Mai and Huy should review those files in
the PR.

Changes:
- `ml/config/pipeline.yml` sets `low_sales_rule: peer_p25`.
- `/v1/infer` `comparison` now includes `selling_peer_*`.
- New migration `backend/db/migrations/009_below_peer_sales_status.sql` admits
  `below_peer_sales` for `ml_v2`.
- Backend: `mlStatuses`, notification low-sales list and
  `prepare-ml-import.py` (status list, `selling_peer_*` in comparison).
- Frontend:
  - status label and colour;
  - a quick filter replaces "Phản hồi tốt nhưng bán thấp", which the new rule
    no longer emits;
  - a `peer_sales` evidence row in `analysis.tsx`;
  - the `peer_price_segment_mismatch` explanation in `insufficient-data.ts`.
- New served-path tests in `ml/tests/test_live_serving.py`.

Verification:
- `python3 -m unittest discover -s ml/tests`: 204 tests OK in a temporary venv
  with `requirements.txt` and `ml/requirements-serve.txt`, HTTP tests included.
- `npm test` in `backend`: 23 pass.
- `backend/tests/test_prepare_ml_import.py`: 6 OK.
- `tsc --noEmit` on backend and frontend: no source errors; only stale
  generated `.next/types` errors.

Neon migration (2026-12-10, with Như's approval):
- `009_below_peer_sales_status` is applied, and the constraint now admits
  `below_peer_sales`.
- `npm run migrate` refused to run, and its transaction rolled back. The
  checksums of applied `005_catalog_paging.sql` and `006_workspace_pages.sql`
  differ from the local files. Both were last changed in commit `30c2c47`
  (Mai) and applied on 2026-11-29.
- 009 was applied on its own, as the runner would apply it: advisory lock,
  SQL, then a `sellens_migrations` row with its checksum, in one transaction.
- The checksum drift is still open for Mai. Until it is reconciled,
  `npm run migrate` fails.

Deployment, all on 2026-12-10:
1. Migration 009 applied on Neon.
2. Code merged as PR #33 (`88b2f99`); Huy redeployed Vercel and Render.
3. Serving archive `sellens-ml-v3-oof-p25.zip` was built from
   `sellens-ml-v3-oof.zip` by appending `low_sales_rule: peer_p25` to its
   `pipeline.yml`; nothing else changed. Model `j4f-20261124T183412Z`.
   - SHA-256 `9333440605b103d52ba53572130c1415eb0b509bce034f4ce2804897771a8aac`.
   - It is kept outside Git in the contributor's local `ml/artifacts`.
   - Before release, it loaded locally under its pinned package versions.
     Scoring 3,000 corpus products flagged 33 (1.1%) as `below_peer_sales`,
     with no errors. Listing-change checks were bypassed in that harness only.
4. Như set the `ML_ASSET_*` variables on Render to this archive.

Live check:
- `/health/ready` reports `ready` with the same model version.
- Neon holds a web analysis saved at 2026-12-10 08:37 UTC with
  `pipeline_version` `rule-based-v3-peer-p25`.
- No live `below_peer_sales` analysis has been observed yet.

Peer similarity threshold aligned to 0.11 (2026-12-10):
- The v3 archive's `pipeline.yml` still had `minimum_mean_peer_similarity:
  0.10`, although the team raised it to 0.11 on 2026-11-18 (`56f036c`) and the
  repository config says 0.11. At 0.10, 83.5% of 250 reviewed peer pairs were
  relevant, below the 85% target; at 0.11, 85.6%. Both figures come from an
  earlier taxonomy's peers and were not re-measured on v3.
- New archive `sellens-ml-v3-oof-p25-s011.zip` (SHA-256
  `3b452c4155b41c139fa2d8515d4513cbefc81ccff53e6b369879e704f1822209`) differs
  from `sellens-ml-v3-oof-p25.zip` only in that line.
  - It loaded locally, and the same 3,000 corpus products were re-scored with
    no errors.
  - `insufficient_data` rose from 463 to 559 (+3.2 percentage points).
  - `below_peer_sales` stayed at 33.
- Như switched Render to it. Neon shows three web analyses from 10:23 UTC
  onwards with config hash `c96d6960...` (the 0.11 archive) and rule
  `rule-based-v3-peer-p25`.
- Previous archive for rollback: `sellens-ml-v3-oof-p25.zip`, SHA-256
  `9333440605b103d52ba53572130c1415eb0b509bce034f4ce2804897771a8aac`.

Rollback to before peer-P25: set `ML_ASSET_GITHUB_FILE=sellens-ml-v3-oof.zip` and
`ML_ASSET_SHA256=ebd7196fa651ea6ef005a61e743a2b22a1c0f707549531c58930d15de8f2e793`.

Not verified: Playwright suites; the new label and evidence row in the live UI.

Stored analyses keep their old status until a product is re-analysed or a new
import run (new run key) is made.

## Peer-P25 Low-sales Status, ML Part - 2026-12-10

Owner Như (ML), Claude Code-assisted, branch `feature/ml-low-sales-peer-p25`
from `main` at `12913a6`. Follows the 2026-12-05 mentor review. Scope
amendment to F003 status rules (related to F003/T013, whose criteria keep six
statuses). No task checkbox changed.

Added the `low_sales_rule: peer_p25` option. It is **disabled by default**
because it emits the new `below_peer_sales` status, which the database
constraint, backend and frontend do not accept yet. Under this rule, a product
that sold is flagged when it is below half of its selling peers' P25 and below
the median of all its peers, and the P25 and median are both at least 5. Its
price must be within 1/3-3x the peer median price; otherwise the status is
`insufficient_data` with reason `peer_price_segment_mismatch`. Reviews do not
split the status. Peer features gain `selling_peer_count` and
`selling_peer_sales_p25`. See
[decision 0014](decisions/0014-peer-p25-low-sales-status.md) and the
[contract](rules/data-contracts.md#peer-p25-low-sales-rule-decision-0014).

Evidence: three manual review rounds of 50 random flags each (one reviewer).
Precision was 40%, then 64%, then 64% (95% CI 50-76%) for the final rule on an
independent sample. Review files and guide are outside Git in
`data/processed/review_queues/`.

Verification: `python3 -m unittest discover -s ml/tests` ran 202 tests, OK; 2
HTTP serving tests skipped because `ml/requirements-serve.txt` is not
installed. Scoring the full 41,576-product snapshot with its own
`minimum_mean_peer_similarity` (0.10):
- The default rule reproduces every stored status and reason.
- `peer_p25` flags 441 products, the same set as the exploratory script,
  including all 50 round-3 products.
- 62 products get `peer_price_segment_mismatch`.

With the current `pipeline.yml` value (0.11), the rule flags 419 products.

Unverified or open:
- Live serving was not run.
- No bundle was rebuilt.
- A second reviewer has not labelled any round.

Next steps before enabling:
- Database migration and backend status lists (Mai).
- Labels, colour and copy for the status and the new reason (Huy).
- Rebuild the bundle with the rule on and re-import analyses (Như, Mai).

Local note: the requesting contributor's earlier uncommitted edits to this file
and `docs/README.md` are in `git stash` and will conflict here when popped.

## Sellens Logo Gradient - 2026-12-09

Restored the light blue-to-pink brand mark and dark diamond icon using the
requesting contributor's original screenshot as the color reference. The source
archive defined the mark as a solid fill. The logo now has its own gradient.

Production build passed. Chromium with isolated API fixtures verified the
sidebar logo, the four overview buttons, and the reload request at desktop
and mobile widths.

## Seller Overview Button Colors - 2026-12-09

F005 overview presentation update for the requesting contributor. Scoped a
brighter primary gradient to the next-step and catalog links and a lighter
violet treatment to the export and reload controls on the seller overview.
The shared header exposes its page slug for the scoped styles in
`frontend/src/app/globals.css`. The changes were prepared from a source archive.

Production build and targeted ESLint passed. Chromium with isolated API
fixtures verified the four button colors, hover behavior, reload request,
and scoped styling at desktop and mobile widths. The local store backend
was outside this check.

## Product Analysis Loading State - 2026-12-02

Fixed a seller UI flash when switching products. The analysis request uses
the requested product ID, and the UI retains a previous product only when
the lookup still identifies that product while date-range data reloads.
A delayed-response browser test checks that the old product and diagnosis
are absent while the next product is loading.

## Product Links Across the Seller Workspace - 2026-12-02

Requested by Nhung before push. Product names and thumbnails in the overview
review table and suggestion list/Kanban open product analysis. Product
notification titles open their existing analysis targets. The overview link
preserves the analysis ID of the reviewed row.

Production build and three focused Chromium checks passed, including direct
navigation from the overview table and suggestions.

## Back to Top and Readable Secondary Text - 2026-12-02

Requested by Nhung. The workspace shows a back-to-top control after scrolling.
The lower-right control is a compact arrow button with an accessible label.
It supports keyboard focus and respects reduced-motion preferences. Seller
secondary text uses a neutral slate gray, with a darker gray for evidence.

## Product Detail Navigation - 2026-12-02

Requested by Nhung. Product analysis has a direct return link to the product
catalog. Saved analysis points can now be navigated with previous and next
buttons in the active date range. The chart and evidence continue to follow
the selected point. Bundled with the pending sidebar review.

## Seller Sidebar Labels - 2026-12-02

Requested by Nhung. The seller sidebar uses a 272 px rail on desktop and
a viewport-bounded drawer on mobile. Navigation labels stay on one line
and the desktop content offset matches the rail width.

## Original Font Sizes - 2026-12-02

Requested by Nhung. Restored the original font sizes in the seller workspace
and login, with original catalog and analysis product title sizes applied
to the new layouts. Responsive layout and product and chart links remain
available for local review.

## Responsive Typography Review - 2026-12-02

Requested by Nhung using the UIT portal screenshots as a reference for
typography hierarchy and density. Seller UI now uses 15–17 px for metadata,
controls and reading text, 22 px for catalog names and section headings,
and fluid 28–36 px page headings. Catalog photos fit beside details on
tablet and desktop and stack on narrow screens. Sellens uses its own palette
and existing account and product workflows.

Verified with a clean production build and six Chromium release checks.
Catalog layout was checked at 320, 390, 768 and 1440 px. Deployment is pending
local review.

## Large-text Product UI Review - 2026-12-02

Requested by Nhung for local review. Seller content and chart labels are 32 px,
desktop catalog titles are 44 px, and catalog photos can reach 240 px. Narrow
layouts stack the image and product details. Both catalog entry links open
the selected product's existing analysis screen.

Production build and five focused Chromium checks passed, including a desktop
check of the title size, image link dimensions and both navigation targets.
Deployment is pending review.

## Product UI Review Follow-up - 2026-12-02

F002 and F005 presentation update requested by Nhung after local review.
Increased font sizes across the User workspace, linked catalog photos and
names to the existing product analysis page, and replaced native chart hover
text with a persistent selected-point summary. The chart point still selects
the matching saved evidence and works with keyboard activation.

Production build, TypeScript, targeted ESLint, and five focused Chromium
release tests passed. Local review is pending before deployment.

## F002 Catalog and F005 Product Summary Layout - 2026-12-02

Local UI review requested by Nhung on `feature/frontend-product-layout`,
based on `origin/main` at `0ef2a5b`. Frontend ownership stays with Huy.
The catalog displays a larger product image beside the product information,
with labeled price, sales, ratings, status, suggestions, and row actions.
The analysis summary uses the same visual hierarchy and stacks on narrow screens.
Historical results use their saved snapshot values.

- Files: product identity component, User Products and Analysis screens, and
  their scoped styles in `frontend/src/app/globals.css`.
- Verification: frontend production build, TypeScript and targeted ESLint passed.
  A Chromium fixture exercise checked the product layouts at 1440 px and 390 px,
  including navigation to analysis and fallback for a broken image. The release
  suite passed 29 of 31 cases. The two failures in Suggestions and User Overview
  reproduced on unmodified `0ef2a5b`.
- Pending: contributor review on local storefront data and approval before deployment.

## Team Role Swap (Như ↔ Nhung) and README Live App Link - 2026-12-02

Requested by user on `docs/repo-restructure` (uncommitted). Swapped Như and
Nhung across project ownership documents so Lê Diễm Quỳnh Như owns **Data
Science · ML** (`ml/`, `data/` with Mai, model integration with Mai) and Trần
Thị Hoàng Nhung owns **Product · QA · Demo** (`docs/`, product scope, QA, human
evaluation, reports, and demo), updated Nhung's full name in `README.md`, and
added the team's live Vercel web app link
(`https://j4f-commerce-intelligence.vercel.app/`) to the top of `README.md`.

- Files changed: `README.md`, `AGENTS.md`,
  `docs/decisions/0002-planning-scope-and-ownership.md`,
  `docs/rules/repository-structure.md`, `docs/CURRENT_STATE.md`.
- Note: Historical proposed task owners inside `docs/PROJECT_BACKLOG.md` and
  `specs/` were not rewritten.
- Verification: checked `git diff` across all modified files. Live Vercel URL
  reachability was not checked from the sandboxed terminal.

## Repository Root Cleanup and README Redesign - 2026-12-02

Claude-assisted, requested by Như (docs owner). Branch `docs/repo-restructure`,
cut from `docs/presentation-script`. Uncommitted: the contributor commits and
pushes. Moves use `git mv`, with file contents unchanged except link fixes.

- Root `README_*.md` → `docs/release-notes/` (kebab-case names); root
  `README_*.txt` patch instructions → `docs/release-notes/patches/`;
  `README_HUONG_DAN_SU_DUNG.md` → `docs/guides/huong-dan-su-dung.md`.
- Competition PDFs/DOCX/PPTX and the presentation script → `docs/competition/`
  (`AISC26_Mau_Thuyet_Minh_Du_An (1).docx` renamed `..._ban-2.docx`; it differs
  from the other copy). Root PNG diagrams → `docs/assets/diagrams/`.
- New `README.md` in Vietnamese with a banner (`docs/assets/readme/banner.svg`)
  in the web app's palette, shields.io badges, team, metrics, pipeline, six
  statuses, Mermaid architecture, tree, quick start and a document map.
- Links updated in `docs/README.md`, the user guide, and two verification
  notes; `docs/rules/repository-structure.md` records the new `docs/` folders.

Verification: every relative link in `README.md` resolves to an existing path;
the banner was rendered in headless Chrome. Not done: rendering on GitHub
(Mermaid, badges, `[!IMPORTANT]`) and owner review. Open: Nhung's full name is
missing from the README team table; `frontend/src.zip` and `backend/db.zip`
are committed archives left in place for their owners (Huy, Mai) to decide.

## Merge of main into feature/ml-taxonomy-and-intervals - 2026-12-02

Claude-assisted, requested by the branch contributor. Merged `origin/main`
(through PR #27) into the 13 unpushed ML commits on this branch. Conflicts:
`ml/src/models/reference.py` keeps the branch's public `prepare_features` and
the returned `lower_bound`, adopts main's `sample_weight` support, and aliases
`_prepare_features` for main's `ml/src/retrain/` and `ml/src/serving/inference.py`;
`docs/rules/repository-structure.md` and this file keep both sides' content.
Verification: `python -m unittest discover -s ml/tests -v` ran 191 tests, OK,
2 skipped (`test_live_serving` needs `ml/requirements-serve.txt`). Not run:
FastAPI HTTP serving, backend and frontend checks. Open item: the FastAPI app
does not yet use the frozen serving bundle from `ml/src/serving/scorer.py`.
Not pushed.

## OTP email delivery on Render Free

Added Gmail API and Brevo HTTPS delivery for registration and password reset
on `feat/google_auth`. Render Free blocks the default Gmail SMTP ports.
Gmail API uses dedicated sender OAuth credentials and refreshes access
automatically. When Gmail API credentials are omitted, the backend uses
configured Brevo credentials or SMTP. The existing `smtp_enabled` flag
covers any configured delivery path. Setup is in `backend/README.md`.

Backend production build, including TypeScript, and all 23 unit tests passed.
Tests covered Gmail token refresh, message encoding, rejected OAuth, and
Brevo success and rejection with mocked HTTPS. Live inbox delivery still
requires sender OAuth or Brevo credentials and a backend deploy.

## Database diagram through migrations 006 and 007

Updated `docs/architecture/sellens-current.dbml` and its schema reference for
product media fields and `products.archived_at`. The diagram identifies the
active-product counts and the retained analysis history. Validated the DBML
with the dbdiagram parser.

## Google OAuth, self-registration with 6-digit Email OTP, and password reset

Added owner self-registration, Google quick login / profile auto-fill, 6-digit
Email OTP activation, and Email OTP password recovery on `refactor` (keeping
the original left `.login-story` poster in `live-login.tsx`):

- Added additive migration `backend/db/migrations/008_auth_google_otp.sql`
  (`users.google_sub`, `users.email_verified_at`, `sellens_email_otps`, and
  `sellens_google_prefills`) and applied it cleanly via `npm run db:migrate`.
- Added `backend/src/server/mailer.ts` (`nodemailer` Gmail SMTP delivery reading
  `SMTP_USER`/`SEED_ADMIN_EMAIL` and `SMTP_PASS`/`PASSWWORD`) and
  `backend/src/server/auth-flows.ts` with public endpoints under
  `/api/v1/auth/*` (`providers`, `google/url`, `google/callback`,
  `google/prefill`, `register/request-otp`, `register/verify-otp`,
  `password/forgot`, `password/verify-otp`, `password/reset`). Unregistered
  Google accounts cannot sign in via quick login (`403 ACCOUNT_NOT_REGISTERED`);
  self-registration activates one `reviewer` user and auto-assigned `stores`
  row after validating the 6-digit OTP without auto-issuing a session cookie,
  redirecting back to `/login` so the user authenticates explicitly before
  entering the workspace; password reset also invalidates active sessions and
  requires logging in again.
- Isolated `NotificationCenter` session storage and memory maps per `account.id`
  (`sellens_analysis_runs_v2:<id>`, cleared on logout) so previous-account run
  alerts never leak across logins, and added a `"Bạn đã tạo tài khoản thành
  công!"` welcome notification via both post-OTP registration state and
  `workspaceNotifications` (`welcome` for newly created empty stores).
- Updated `frontend/src/components/live-login.tsx` (placing `Đăng nhập nhanh
  với Google` below the email/password form on Login and `Đăng ký nhanh với
  Google` at the top of Register for profile auto-fill),
  `frontend/src/components/auth/otp-input.tsx`,
  `frontend/src/app/api/auth/google/callback/route.ts`,
  `frontend/src/app/api/backend/[...path]/route.ts`, and
  `frontend/src/app/login/page.tsx`; updated `AGENTS.md`,
  `docs/rules/data-contracts.md`, and `backend/README.md`.

Verification: `npm run db:migrate` applied `008_auth_google_otp`; backend
`npm run typecheck` and all **21/21** unit tests passed (`tests/unit.test.ts`,
`ml-sample.test.ts`, `sample-cleanup.test.ts`, `import.test.ts`); frontend
`npm run lint`, `npx tsc --noEmit`, `npx tsc -p tests/tsconfig.json --noEmit`,
`npm run build`, and all **31/31** Playwright tests in `frontend/tests/release/`
passed on the production build with mocked API routes. Live Gmail SMTP email
delivery and real Google OAuth browser consent round-trip require `GOOGLE_CLIENT_ID`
and valid runtime secrets in `.env` and remain to be exercised manually by the owner.

## Notification Center, UI clarity, and User/Admin CRUD upgrades

Updated User and Admin interfaces, plain-language business UX, and real
notification feeds on `refactor` (preserving existing contributor changes and
the original Sellens palette):

- Simplified navigation labels (`Tổng quan`, `Sản phẩm của tôi`, `Phân tích nguyên nhân`,
  `Việc cần làm`), removed the sidebar `baseline` box and redundant breadcrumbs/hero
  padding in favor of compact headers (`.page-header-compact`), and increased body
  type readability in `frontend/src/app/globals.css`.
- Redesigned `user/overview.tsx` with a slim `.overview-subbar`, 3 business KPIs
  (`Sản phẩm cần chú ý ngay`, `Đề xuất chờ bạn duyệt`, `Sản phẩm đang bán tốt`),
  interactive status/category breakdown links, and a compact 4-column priority
  table with gradient `Xem cách cải thiện` links to `/user/analysis`.
- Simplified `user/product.tsx` with quick filter tabs (`role="tablist"`), contextual
  `.bulk-action-bar` (`Phân tích hàng loạt`, `Xem phân tích đã chọn`, `Bỏ chọn`)
  shown when rows are checked, and preserved `Xem`, `Sửa`, and `Xóa` per row.
- Added a horizontal visual benchmark track (`.benchmark-box`) inside the top
  diagnosis card on `user/analysis.tsx`, kept `AnalysisTimeline` (`Số lượng bán ra
theo thời gian`) directly followed by the 3-column `.root-cause-grid` (`Nguyên
nhân chính & Cách khắc phục`) above the evidence table (`Bằng chứng quan sát`),
  and tucked detailed peer context/JSON metadata inside `<details>`.
- Simplified `user/suggestion.tsx` by moving status counts onto compact filter
  tabs (`role="tablist"`) and defaulting to the 3-column active workflow Kanban
  board (`1. Chờ duyệt`, `2. Đang sửa tin đăng`, `3. Đã hoàn thành`), plus a
  collapsible footer section for rejected/cancelled items.
- Added backend endpoints `GET /api/v1/workspace/notifications` (owner-scoped
  declined-vs-previous analyses, updated/unanalyzed product reminders, and
  recent live runs) and `GET /api/v1/admin/notifications` (aggregate batches,
  suspended account count, and ML configuration readiness), documented in
  `docs/rules/data-contracts.md` and `backend/README.md`.
- Replaced the static notification modal with an anchored `NotificationCenter`
  dropdown lazy-loaded on open or workspace mutation, supporting read tracking,
  filter tabs, ordered single/batch analysis tracking with retry support, and
  Admin system alerts; removed the technical `CONNECTED` header badge.
- Added `ProductFormModal` (`Thêm sản phẩm` and per-row `Sửa`), sample CSV
  download in `ImportProducts`, quick status filter tabs + `Sửa / Đổi MK` modal in
  `admin/accounts.tsx`, status `Badge` in `admin/stores.tsx`, version highlights in
  `admin/configuration.tsx`, and removed the two `"—"` placeholder KPI cards from
  `admin/overview.tsx`.

Verification: backend `npm run typecheck` and all 18 unit tests passed; frontend
`npm run lint`, `npx tsc --noEmit`, `npx tsc -p tests/tsconfig.json --noEmit`,
`npm run build`, and all 30 Playwright tests in `frontend/tests/release/` passed
on the production build using isolated mocked API routes. Live Neon/Render
integration checks and `backend` `npm run build` (blocked earlier by Windows
sandbox junction permissions) remain unverified against production data.

## User & Admin buttons, modals, and popups audit

Audited and fixed interactive button and modal/popup behaviors across User and
Admin screens on `refactor` (preserving existing contributor changes):

- Fixed role-aware notification indicator and modal in `Header` / `LiveShell`:
  the bell dot now appears only when User has pending proposals (`suggestionCount > 0`),
  Admin opens a system-activity summary linking to `/admin/monitor` instead of
  `"0 đề xuất cần duyệt"`, and the secondary button uses `"Để sau"` to avoid
  duplicate `"Đóng"` accessible names.
- Guarded `Modal` against duplicate `showModal()` calls and accidental close on
  drag-out backdrop clicks; added explicit `type="button"` across non-submit
  buttons in shell, popup, import, catalog, analysis, suggestion, auth, and
  admin accounts views.
- Fixed stacked `<dialog>` popups and stale modal errors in `user/suggestion.tsx`
  and `admin/accounts.tsx`: form errors now render inline (`role="alert"`),
  closing clears error state, reject/create modals include `"Hủy"` buttons,
  whitespace-only titles/reasons/names are rejected, and `"Hủy công việc"`
  prompts `popup.confirm` before irreversible cancellation.
- Reset the file input value on selection in `ImportProducts` so re-selecting a
  repaired file with the same filename triggers preview, and added a
  confirmation prompt when `"Xem phân tích đã chọn"` is clicked with multiple
  products checked.

Verification: `frontend` ESLint, `npx tsc --noEmit`, `npx tsc -p tests/tsconfig.json --noEmit`,
`npm run build`, and all 27 Playwright tests in `frontend/tests/release/` passed
against the production build (using isolated mocked `/api/backend/**` routes).
Live connected tests against Neon/Render were not run in this session.

## Store-owner product archive

F002/T014 on `refactor` adds **Xóa** to the User catalog and an **Đã lưu trữ**
filter. Owner-scoped DELETE archives the product. Saved analyses and action
history remain readable. Current store counts and suggestions exclude archived
products. Reimporting an archived SKU creates a separate active product.

Migration 007 passed an isolated PostgreSQL-compatible upgrade and API check
covering owner/Admin access, repeated requests, historical results, counters
and reimport. The backend's 18 tests, type check and build passed. Frontend
lint, build and all five workflow tests in Edge passed. Apply migration 007
before deploying the new backend, then deploy the frontend. Production data
was not changed.

## Sellens ML deployment follow-up

The team's Model A bundle is live on Render and readiness returned
`j4f-20261011T181008Z`. The deployed backend connected to PostgreSQL, and a
store-side screenshot shows a saved insufficient-data result for an unsupported
household item with zero peers. Local checks on the same deployed bundle
returned 25 peers each for the demo suitcase and laptop backpack.

The local F004 follow-up extends inference to 90 seconds and the Vercel proxy
wait for analysis to 165 seconds to accommodate Render Free startup. The
backend reports upstream authentication and access errors separately and logs
status codes without request contents or credentials. Local checks validated
all five real model responses and simulated upstream 401, 403, 500 and timeout.
The backend's 18 tests, type check and production build passed. Frontend lint,
production build and a mocked proxy deadline check passed. The new timeout and
diagnostics still require a deployment and a cold-start retest.
Updated: 2026-11-26 (Asia/Saigon).

## Automated retraining, ML part (2026-11-26)

Branch `feature/ml-retrain-automation` (from `origin/main` bd6f446, uncommitted; the user commits and
pushes). Scope agreed with the user: ML job and workflow only; backend/DB (Mai) and frontend (Huy)
are not touched. Adds `ml/src/retrain/` (training set A', four gates, job runner, workflow template
`retrain.yml` for `sellens-ml-assets`), `ml/config/retrain.yml` (team thresholds: 100 observations from
2 stores, 0.01 ROC-AUC, 0.02 RMSLE, 5 pp), optional `sample_weight` in `train_reference_models`
(store rows weighted `min(1, C/n)`, C = 0.99 quantile of seller size = 138; metrics stay unweighted;
no weights = unchanged model), the observation export contract in `docs/rules/data-contracts.md`, and
[retrain automation](ml/retrain-automation.md). Verification: `python3 -m unittest discover -s ml/tests`
62 tests OK (2 FastAPI tests skipped locally). Local end-to-end job on the real corpus with the v3 bundle
as champion and 150 synthetic observations from 3 stores (scratchpad only, never released): status
`ready`, 41,626 rows, all gates passed, largest status shift 0.68 pp, packed ZIP loaded in
`ServingModel`; a run with no new observations returned `skipped`. Not verified: the workflow on GitHub,
Neon export, callback, Render switch. Re-scoring after a sales update (decided: option c): bundles carry
optional `oof_predictions.csv`; `/v1/infer` re-scores unchanged corpus products from it and returns 409
`CORPUS_LISTING_CHANGED` otherwise. 65 ML tests pass in a venv with FastAPI (HTTP tests included); 500 real
corpus products re-scored with ignored `ml/artifacts/sellens-ml-v3-oof.zip`: 496 match offline status.
Deploy the serving code before that bundle. Open: the backend must create `ml_training_observations`.

## Mai full-data integration merge (2026-11-25)

Scope: resolve `main` at 8256c0b with `mai/full-data-integration`, preserving
current frontend structure and live-model pilot while adding Mai's offline
ingestion/maintenance tools and protected compatibility reads. The merge remains
pending on the contributor's machine; no remote push or cloud mutation occurred.

- Keep `page/user/{overview,product,analysis,suggestion}.tsx`, shared Auth and
  WorkspaceLayout, saved projections and live inference. Retire the old
  LivePage/PagedCatalog/UserWorkspace composition instead of restoring removed UI.
- Keep additive `/products/catalog`, `/products/options`, `/analyses/options`,
  `/analyses/workspace`, `/actions/workspace` and `/stores/me/summary` for the
  existing ownership CLI suite. Main's workspace/catalog/card/model APIs remain
  active. Static compatibility names precede dynamic ID routes.
- Retain every supplied SQL migration byte-for-byte. The runner identifies
  versions by complete filename, not numeric prefix; both 005 and both 006
  entries are distinct. Never rename, renormalize or reset applied SQL.
- Keep full-source import, provisioning, transfer and enrichment scripts.
  Historical ownership transfer is completed per contributor logs; do not rerun
  that maintenance on the statistics schema without reviewing projection triggers.
- Contributor-reported Neon checks: 41,576 source products, 3,807 seller shops,
  no duplicate source products/mixed sellers, 125 older-source analyses retained.
  Three populated shops passed 410 HTTP reads/rejected-write probes with six
  ownership directions. These were not rerun against Neon for this merge.
  Media coverage is partial and URL-only.
- Frontend lockfile repaired missing optional emnapi package records; declared
  package versions remain unchanged.
- See [merge verification](verification/main-mai-merge.md). Pending: apply patch,
  local smoke checks, merge commit, normal push and deployment. Full image
  coverage, cloud verification and backup remain open.

## Taxonomy v3 head-noun rules

Local branch `feature/ml-taxonomy-v3` (not committed) adds `taxonomy_v3.yml`,
built by `ml/src/taxonomy/build_v3.py` from v2 plus `taxonomy_v3_changes.yml`.
New behaviour sits under the config `v3` key; the v2 config output is unchanged.
The locked holdout rose from 63.0% to **70.7%** (212/300) after freezing;
nothing was tuned after scoring (a stale-file rescore gave the same result). That is still below the 85% gate, so
`quality_acceptance=false`. The 742 existing development labels rose from
81.1% to 85.3%. A fresh 300-row development sample mirrors the holdout design
and was AI-labelled blind; v2 scores 63.0% on it. It lives in ignored
`data/local_reviews/taxonomy_round_4/` and needs human confirmation. Eleven
holdout errors predict v2-only labels absent from the v1 annotation schema.
Downstream peers, models, scores and the serving bundle still use v2.
On 2026-11-25 the contributor confirmed all 300 round-4 labels and agreed the conventions now in
`taxonomy_label_guide_v3.yml`: gender from title, then description, then seller category, never the
source file; unisex labels when they exist, otherwise "khác"; a dép with a heel strap is a sandal.
v3 also forces Python regex, because pandas 3 RE2 breaks `\bnữ\b` on category text. Development
accuracy is now 85.4% (742 human labels) and 89.0% (round 4). The 70.7% holdout figure predates these
changes. A blind v2-schema relabel workbook for the holdout is in ignored
`data/local_reviews/taxonomy_holdout_v2_relabel/`; score it with `ml.src.evaluation.holdout_relabel`.
The contributor relabelled it the same day: v2 scores 66.3%, v3 **74.3%** (223/300), so the 85% gate is
still unmet. A text-classifier hybrid gave no meaningful development gain (86.8% vs 86.5%) and was not adopted.
The gate is measured on a blind simple random sample of 300 (ignored
`data/local_reviews/taxonomy_random_300/`): v3 scores **86.0%** (258/300, Wilson 95% CI
81.6%-89.5%) versus v2 82.0%, so the 85% gate passes and `quality_acceptance=true` for taxonomy v3. An experimental downstream rerun on v3
(`ml.src.evaluation.rerun_taxonomy_v3`, ignored `data/processed/taxonomy_v3_run/`) gave Model A ROC-AUC
0.697 (v2 0.700) and RMSLE 1.330 (v2 1.361); 3,096 out-of-scope products are now insufficient_data. Against
the web scoring `scoring_mvp_v2` (same rule version), video suggestions moved from 3,857 to 3,747 (622 new,
732 dropped); an earlier 969 figure compared against an older rule version and was wrong. An 80-row review
sample is in ignored `data/local_reviews/video_recommendation_review/`.
Reviewed 80/80: new in v3 26 correct, 12 unsure, 2 wrong; dropped 23/25 correctly dropped; kept 14/15.
Both errors trace to taxonomy polluting peers (shoe wipes as sneakers; "hoa cài tóc" as brooch). Eight unsure
rows cite near-duplicate peer listings, a pre-existing peer issue. Proposed v3.1 fixes are in docs/ml/taxonomy-v3.md.
Deploy bundle (team chose v3, sklearn backend like production): ignored `ml/artifacts/sellens-ml-v3.zip`,
SHA-256 `1d5be95fdd6a5a42acc3b33ccab90706490b05742f361f6053b6c2566466b574`, model `j4f-20261124T183412Z`,
Python 3.13.13. Same-backend Model A: v2 0.7004/1.3614, v3 0.6954/1.3638 (ROC-AUC/RMSLE); the earlier LightGBM
run explained the RMSLE gain. `assets pack` now takes `--taxonomy` (default v2). Local unpack, readiness and
inference checks passed; 51 ML tests passed with serving dependencies. GitHub Release and Render update are pending. Web and serving still use v2. See
[taxonomy v3](ml/taxonomy-v3.md) and
[metrics](../ml/reports/metrics/taxonomy_v3.json). All 48 ML tests passed
(2 skipped); now 50 tests.

Web snapshot v3 (2026-11-25): ignored `data/processed/web_integration/products_full_v3.json`
(SHA-256 `f4a18668905cf09997913bc1e11d7cc1f1f83f04cbb2b9e6ae07f07aa98f3f1f`) was exported from
`taxonomy_v3_run_sklearn` with `ml/src/export/web.py` from unmerged branch `feature/ml-media-merge`, then
merged with the existing 100-sample media file (`verify_merge` passed). 41,576 products, 41,069 suggestions;
versus v2, 4,206 product types and 2,996 statuses differ (100-sample: 3 and 7). Details in
`verification_v3.json`. The original `products_full.json` is unchanged. The Neon catalog still holds v2
analyses: `import:ml-sample`/`import:ml-batch` use fixed v2 run keys and refuse existing products, so a v3
import needs a new run key (backend owner). Deploy the v3 bundle and the v3 import together.

## GitHub Release bundle for the ML pilot

The F004 deployment pilot on `refactor` now supports storing the verified model
archive as a Release asset in a dedicated private GitHub repository. The new
`fetch-github` command downloads the asset by tag/name and checks the pinned
SHA-256 before extraction. Use the updated [Render guide](ml/trien-khai-ml-render.md).
The local deployment archive `ml/artifacts/sellens-ml-v2.zip` is ready for the
private `v2` Release. It was packed with Python 3.13.13 and scikit-learn 1.9.1
(the version recorded in the model), with the other supplied versions kept.
SHA-256: `572c89b57561465a716c61232544042137b05989d6428f4aacfc418bcf3b4de8`.
The actual bundle passed checksum extraction and local FastAPI readiness and
inference checks. All 41 ML tests passed on Python 3.13.13. Dependency
resolution succeeded for x86-64 Linux.

The Python suite passed all 41 tests. New mocked checks cover asset selection,
checksum mismatch and keeping the credential off the HTTPS redirect. The
private GitHub asset was subsequently deployed on Render as noted above.

## Live Model A deployment pilot

The F004 pilot on `refactor` connects store-owned products to a separate CPU
FastAPI service. Import still updates the catalog. A User can then request an
analysis, which saves the input snapshot, output, and new recommendations in
one transaction. Migration 006 reconciles product media columns for fresh
databases. See the [Render guide](ml/trien-khai-ml-render.md) and
[ADR 0012](decisions/0012-live-model-a-pilot.md).

Verified locally with a synthetic trained bundle and isolated PostgreSQL
(PGlite). Edge uploaded a CSV through the real frontend proxy, triggered the
live FastAPI call and displayed saved evidence. Direct API tests covered import
media, owner isolation, idempotent replay, frozen snapshots after reimport,
recommendation audit entries, and service outage preserving history.
The backend build, type check and 18 unit tests passed. Frontend production
build, lint, test type check and 22 Edge tests passed. The Python suite ran
38 tests including model service scenarios. The team's model bundle and corpus
were unavailable in this checkout. Render, R2, Vercel and Neon production
verification remain pending. No existing cloud data was modified.

## Playwright TypeScript configuration

`frontend/tests/tsconfig.json` loads the existing Node.js type definitions for
Playwright test files. This fixes TS2591 on the import test's Buffer fixtures.
TypeScript checked all eight test files and the affected Edge import test passed.

## User and Admin screen structure

Workspace screens now live in `frontend/src/page/user` and `frontend/src/page/admin`.
The User product list and filters are in `page/user/product.tsx`.
The shared `page/auth.tsx` checks the session and role before a screen mounts.
`components/layout/workspace-layout.tsx` renders the common workspace frame.
The Next.js route maps the existing URLs to screens, including `/user/products`
and `/user/suggestions`.

Frontend lint, production build and all 21 Edge release tests passed. The new
auth test verifies that anonymous and wrong-role visits start no page data requests.

## Compact catalog filters

Catalog-only styles reduce button padding, remove label margins and cap
the desktop search field. Frontend lint and build passed. Edge on the
production build measured the desktop row at 36 px versus 66 px before.
The 390 px mobile layout had no horizontal overflow in the filter panel.

## Server-paginated suggestions

The User suggestions workspace on `improve_query` requests 20 enriched cards
per page with server-side filters and a stable updated-time and ID order.
List and Kanban share a page. The add-work picker reads paginated analysis
choices when opened. Full exports continue to load in response to the
explicit export action.

Frontend lint and both builds passed, with 20 Edge tests and 18 backend unit
tests. Read-only Neon checks verified a 113-action store, the order and 20-row
size of the first two pages, filtered totals, the lightweight picker, and
store isolation. Deployed navigation latency remains unmeasured.

## Current database reference

The [current database diagram and query walkthrough](architecture/sellens-database.md)
describes the configured Neon schema and the current checkout's read paths.
Verified all 16 live table names, the 10 diagram entities, the shown foreign
keys and the document's repository links. The [DBML source](architecture/sellens-current.dbml)
was generated from Neon schema metadata. Both the legacy and current DBML parsers verified
16 tables, 161 columns and 18 foreign keys. The DBML source records PostgreSQL
CHECK constraints and descending or partial indexes in comments for editor compatibility.
The multi-store proposal is historical.

## Current store statistics

F005 overview and F007 Admin ranking on `remove_demo`. See
[ADR 0011](decisions/0011-current-store-statistics.md). Migration 005 applied
to the configured Neon database through the repository migration runner.

- Backfill matched 3,808 stores, 41,578 products, 41,706 saved analyses and
  42,813 proposed actions. The latest-analysis pointers and current action
  counts matched live source rows. Rollback checks covered concurrent
  same-store inserts, catalog edits and deletion, category movement, older
  and newer analyses, and closing a suggestion.
- The User overview calls one owner-scoped API. It reads stored totals
  and receives up to eight priority items and four action previews. The Admin
  store endpoint uses the ordered counter index and the Admin overview sums
  the stored product and analysis counts.
- One Neon `EXPLAIN ANALYZE` run of the descending Admin first page used
  `store_stats_most_products` and reported 2.7 ms of PostgreSQL execution time.
  The previous measured aggregation plan took 34.7 ms. These are single-query
  samples. End-to-end production time under load remains unmeasured.
- Frontend lint and both builds passed. All 18 backend unit tests and 19
  Edge release tests passed. Application deployment is pending.

## Store ordering by product count

Admin can sort matching stores by most or fewest products. PostgreSQL sorts
before returning the requested 50-row page. Store ID breaks ties, and the
UI resets to page one when the order changes. Verified both directions,
search and pagination against 3,808 stores on Neon. Read-only SQL fixtures
covered zero counts. Frontend lint, build and all 18 Edge tests passed.
Backend typecheck and all 18 unit tests passed.

## Empty state for product analyses

Products with no saved analysis retain their product card and display one
empty-state message. Stored analyses outside a selected date range keep the
date controls available and hide the empty plot. The workspace API indicates
whether the selected product has any saved history with `has_analysis`.

Frontend lint and both builds passed. All 18 Edge release tests and 18 backend
unit tests passed. Read-only Neon checks covered a product without any analyses
and a product with a saved result both inside and outside the requested dates.

## Admin pagination and reporting requests

F007/T004, T007 and T009–T011 amendment on `remove_demo`. See
[ADR 0010](decisions/0010-admin-paginated-reads.md).

- Admin stores and accounts now load 50 rows per page. Store totals remain
  system-wide when the list is filtered. Overview, monitor and configuration
  query their own aggregate view. Export loads the complete data bundle on
  demand.
- Read-only Neon checks confirmed 3,808 stores and 41,578 allocated products,
  50 distinct rows on each of the first two pages, store search, account
  filters, and the original User store scope.
- Backend typecheck, build and all 18 unit tests passed. Frontend lint,
  build and all 16 Edge release tests passed. The browser tests verified
  one list request on initial navigation and one per page or filter change.
- Deployment and end-to-end Render/Vercel timing remain pending.

## Responsive sales timeline

The Analysis chart uses the measured plot width for its SVG coordinates. Axis
labels keep their proportions and fewer date labels appear in narrow layouts.
Frontend lint and build passed. All 14 Edge release tests passed, including the
chart resize check at 1760 px and 390 px.

## Store-scoped workspace queries — 2026-11-19

F005/T009–T011 and F002/T014 amendments on `remove_demo`, implemented in
the original repository at the contributor's request. See [ADR 0009](decisions/0009-store-scoped-workspace-queries.md).

- Analysis now reads one scoped product, the Vietnam date range projection,
  and latest in-range evidence with actions. Selecting an older point reads
  one product/analysis pair. The picker links to the paginated catalog.
- Catalog filters, sorts and paginates in PostgreSQL. Catalog and Analysis load
  a small store summary for the shared header. Full JSON exports load on demand.
- Backend typecheck, build and all 18 unit tests passed. Frontend lint, build
  and all 13 Edge release tests passed. The tests include a 40,000-product
  pagination fixture, one initial analysis data request and one older-detail
  request without repeating the timeline request.
- Read-only Neon checks verified six saved dates for SP-190606301, the newest
  result by timestamp, the older action links, catalog paging and status
  filtering, and denial of cross-store reads. For the sampled 56-product store
  the old analysis flow's core JSON exceeded 470 KB and the new analysis
  response plus header summary was approximately 8.4 KB before compression.
- Deploy backend and frontend together, with the new backend available first.
  Measure end-to-end latency on Render/Vercel and catalog server time on a large
  single-store dataset. The 40,000-product browser fixture tests request
  behavior. It supplies no production latency evidence.

## Saved analysis timeline — 2026-11-18

F005 Analysis-page amendment on `remove_demo`. The requesting contributor
clarified that the chart and evidence history represent saved ML analysis
results already imported, rather than edits to the catalog. The uncommitted
product-version implementation and unapplied migration 005 were removed.

- The sales chart is directly above Observed Evidence and uses
  `analyzed_at` and the frozen `input_snapshot_json.quantity_sold`.
  Selection updates the URL and uses the original analysis for evidence and
  actions. Axis labels explicitly identify quantity sold and time. The separate
  history selector table has been removed. Results missing sales use selectable
  diamond markers below the numeric scale.
- Existing API and database schema support the feature. Read-only Neon
  inspection found one result for the product in the supplied screenshot.
  Across stores, 41,451 analyzed products had one result and 125 had two.
- Frontend build and lint passed. Edge release tests use isolated HTTP
  fixtures. All 10 tests passed, including one-point rendering and switching the
  evidence from the newest result to the older result. After the chart-only
  selection change, the frontend build and all three timeline Edge tests
  passed. The timeline now defaults to the most recent June 1 through today
  in Vietnam, with date controls that filter chart and evidence together.
  Frontend build and all four targeted Edge tests passed. Deployment is pending.

## Import, account feedback and admin privacy — 2026-11-13

Requesting contributor, Codex-assisted, authorized amendments to connected
F002 import/catalog and F007 account/system administration on existing dirty
`first_demo`. Existing contributor changes retained. No pull/merge/stash performed.

- Added automatic CSV/JSON preview, Vietnamese/English field mapping, numeric and
  media normalization, ignored-column reporting and all-row validation. Commit
  derives ownership, serializes same-store imports, revalidates and creates or
  updates matching products atomically. Sparse updates retain omitted values.
- Replaced native confirmations and inline runtime error feedback with shared
  popup dialogs. Account state updates optimistically with independent pending
  IDs and rollback. Correct-password suspended login returns a dedicated 403.
- Admin now receives aggregate system/store activity and technical versions.
  Customer detail API routes reject Admin; the analysis-detail page is removed.
  Live job counts remain unavailable until model-serving job tracking exists.
- Catalog defaults to 20 rows with 10/20/50/100 controls and current ML statuses.
  Legacy states remain selectable when present in the actual store data.
- General user query optimization remains explicitly deferred. Name-derived
  identity warns about renames; input size remains 256 KiB/1,000 rows. Saved
  analyses retain the input snapshot from their original analysis time.
- Verification passed: both production builds (including TypeScript), frontend
  ESLint, all 18 backend tests and all eight Edge release/workflow tests. Browser
  workflow tests intercept HTTP with isolated fixtures; they verify optimistic
  pending state, reactivation without reload, popup login errors, page sizes and
  clearing invalid replacement-file previews.
- Actual local backend checks passed 27 requests against PostgreSQL using a
  temporary account/store/product, including media/numeric normalization, owner
  spoof filtering, repeated/sparse updates, all-row errors, atomic rollback,
  duplicate blocking, aggregate-only Admin access and suspension/reactivation.
  Temporary records were removed. Existing account state was compared unchanged.
- Updated `npm run test:http` for preview ownership filtering and Admin privacy;
  all 61 requests passed with real User1/User2/Admin logins, PostgreSQL counts,
  cross-store denials and temporary product CRUD. User1 retains 227 products,
  225 analyses and 255 actions; User2 remains empty. All three accounts are active.
- `git diff --check` passed. No schema migration was needed. Deployment remains
  pending; general query optimization and live ML jobs are deferred.

## Runtime mock cleanup — 2026-11-12

- Removed the backend API Explorer client with hardcoded admin credentials and
  quick login. The backend home page now renders the actual route registry and
  health/readiness links. Removed the Hello route and unused demo CSS.
- Removed the synthetic catalog generator and `db:seed` command. Removed the
  obsolete HTTP test runner tied to the retired ten-product seed. `test:http`
  now runs the current store-ownership checks using existing development accounts.
- Neon audit found 225 imported Tiki products plus two manual products without
  synthetic metadata, 225 ML analyses, 255 ML-rule actions and 264 history rows.
  Removed inactive integration-test account ID 4 and its empty store after checking
  all user foreign keys. Retained full-row fingerprints match before/after for
  business data and the remaining three accounts/two stores.
- Both production builds and typechecks passed. Frontend lint passed. All 15
  backend unit tests and four release-browser tests passed. Release tests use
  isolated HTTP fixtures confined to test execution.
- Actual local HTTP checks passed 55 requests, including all logins, PostgreSQL
  counts, store isolation and temporary product CRUD. Additional checks confirmed
  backend root 200 with no quick login/form, health 200, ready 200 with connected
  PostgreSQL, removed Hello route 404 and unauthenticated products 401.
- Actual Edge login through the frontend passed for User1 and User2. Overview,
  products, analysis, suggestions and the mobile menu passed with real backend
  responses. User1 has 227 products, User2 has zero.
- Credential scan checked 682 source/document/build files and found zero matches
  for the configured development passwords or the former hardcoded admin password.
  A literal password remains in prior Git history. Change that account password
  through account management and redeploy Render/Vercel to replace old bundles.
- No commit, push or deployment performed. See
  [cleanup scope and audit](../specs/mock-retirement.md). Earlier entries below
  record historical implementations and verification.

## Agreed Stack and MVP

| Component     | Target technology / responsibility                                              |
| ------------- | ------------------------------------------------------------------------------- |
| Frontend      | Next.js App Router, TypeScript and Tailwind in `frontend/`                      |
| Web backend   | Next.js / TypeScript in separate `backend/`; store-scoped PostgreSQL REST API   |
| Database      | PostgreSQL on Neon with one store per regular User and imported ML results      |
| Model service | Python/FastAPI reusing `ml/src/`; reconcile service location before integration |

Admin provisions email/password accounts. Each regular User owns one store.
User1 owns J4F store and the existing data, while User2 starts empty. Source
`seller_id` does not establish ownership. See
[the current store contract](../specs/store-ownership.md).
Analysis provides snapshot decision support without causal or future-sales guarantees.
The older [stack decision](decisions/0001-web-database-model-stack.md) placed
FastAPI in `backend/`; the existing separate Next.js backend has now been extended.
Python model serving remains pending; no ML/service code was moved or changed.

## Observed State

| Area | Current state and evidence |
| --- | --- |
| Spec Kit | Codex/Claude/Copilot integrations; constitution v1.0.0 and eight feature drafts |
| Backlog | 110 tasks: 3 checked, 107 unchecked; a mock does not complete real feature acceptance |
| Frontend | Connected User/Admin pages now follow preview presentation with API data; isolated fixtures under /preview/*; see latest scoped verification below |
| User UI | Overview, catalog, frozen evidence and work list/Kanban use live records and preview layouts; counts adapt to the catalog |
| Admin UI | Live overview, saved-result monitor and read-only configuration follow preview layouts; store empty state is honest; account/category/product management preserved |
| Authentication | Main login uses backend accounts and HttpOnly session proxy; isolated preview login still uses public mock roles |
| Backend/Neon | Real PostgreSQL REST API, scrypt/Bearer sessions, active/admin checks, pagination, immutable analyses and atomic action audit; see backend verification |
| Model serving | Experimental FastAPI inference in `ml/src/serving/app.py` (from main); `ml/src/serving/bundle.py`/`scorer.py` load a frozen model version and score one unseen product, verified against the batch pipeline on 150 snapshot products, but are not yet wired into the FastAPI app. PostgreSQL still contains imported snapshot results, and viewing saved results requires no model call |
| ML/data | Full pipeline run on the six-file snapshot (41,576 clean products) on 2026-11-19: taxonomy 87.9% on the 199-row reviewed sample, passing the 85% gate; Model A ROC-AUC 0.698; lower-bound coverage 0.901 against a 0.90 target. 162 ML tests pass. A serving bundle loads and scores one unseen product. Accuracy on products collected later is not established and cannot be, from one snapshot |
| Human review/release | No human acceptance, independent model review or production readiness claim |

Detailed frontend evidence: [UI verification](verification/sellens-ui-preview.md).
Historical planning evidence: [planning audit](verification/planning-audit.md).

## Active Tasks

Current request: Như, Claude Code-assisted, branch
`feature/frontend-recommendations-chatbot`. Scope: readable suggestions and a
store assistant. Status: merged (PR #37) and live on the web since 2026-12-11.

Previous ML request: Như, Claude Code-assisted, branch
`feature/ml-low-sales-peer-p25`. Scope: peer-P25 low-sales rule (decision
0014), enabled in config with database, backend and frontend support done on
the same branch at Như's instruction. Status: merged (PR #33) and live on the
web since 2026-12-10. Open: reconciling the migration checksum drift (Mai);
re-scoring stored analyses, if wanted, needs a new import run.

Previous suggestion-card request: requesting contributor, Codex-assisted,
continuing the connected F006/T011 presentation amendment on `first_demo`.
Scope: show the linked product thumbnail before its name in work cards, with
existing missing/broken-image fallback and responsive list/Kanban rendering.
Remote fetched; six local-only commits retained, no remote-only commits. Existing
uncommitted sidebar CSS and handoff changes preserved; no pull/merge/stash.

Previous sidebar correction: requesting contributor, Codex-assisted, continuing
the F001/T002 and connected F001/T014 shell presentation amendment on `first_demo`.
Scope: keep the role heading readable above the first navigation item in both
shared shells; verify desktop/mobile rendering. Started clean; remote fetch
succeeded, and the branch has six existing local commits with no remote-only
commits. Preserve those commits; no pull, merge, stash, commit or push. Original
feature acceptance remains unchanged.

Previous documentation request: requesting contributor, Codex-assisted, on
`first_demo`. Started with a clean tree; `git fetch origin` succeeded and local
HEAD matched `origin/first_demo` (0 ahead / 0 behind). Scope: one root-level
Vietnamese User/Admin manual describing current pages and controls, plus index
links and handoff. No feature task or ownership reassignment; existing feature
acceptance remains unchanged. See the latest handoff for verification evidence.

Frontend integration now explicitly authorized: requesting contributor,
Codex-assisted, continuing dirty `feature/backend-neon-mvp` without pull/stash.
Scope amendment for F001/T012–T015, F002/T014, F004/T012, F005/T007/T009,
F006/T011 and F007/T007/T009/T011; shared-catalog integration implemented and
verified, original store/model/human acceptance remains unchecked. See ADR 0005
for schema/UI conflicts and integration verification for executed evidence.

Current backend session: directly authorized shared-catalog amendment of
F001/T007–T011, F002/T006/T011/T013, F004/T004/T011 and F007/T004–T006/T008;
owner requesting contributor, Codex-assisted, branch `feature/backend-neon-mvp`.
Remote fetched; branch created from synchronized `origin/main` with clean tree.
Requested shared-catalog deliverable implemented and verified; original feature
acceptance checkboxes remain unchanged because store/UI/model/review criteria differ.
See [scope amendment](decisions/0004-shared-catalog-backend.md).
The supplied bare PostgreSQL URI was placed under DATABASE_URL unchanged;
corrected sample credentials live only in ignored `.env`.

Implementation was explicitly requested by the current contributor. The named
team ownership roster is unchanged; no other contributor's work was taken over.
The earlier frontend session retained its dirty `set_up` branch; the backend
session started clean, fetched remote refs and branched from `origin/main`.

| Feature / task ID                                                                              | Owner                                  | Branch                   | Status                                                              | Dependencies / notes                                                                                                                         |
| ---------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| F001 guest login recovery | Requesting contributor, Codex-assisted | feature/frontend-product-layout | Verified locally against Neon | Verify hosted web apps after deployment |
| F001 shared demo | Requesting contributor, Codex-assisted | feature/frontend-product-layout | Neon migrated and local login verified | Deploy both web apps for hosted acceptance |
| F001 guest seller workflows | Requesting contributor, Codex-assisted | feature/frontend-product-layout | Superseded by ADR 0018 | See F001 shared demo above |
| F005 demo overview thumbnails | Requesting contributor, Codex-assisted | feature/frontend-product-layout | Implemented and checked locally | Verify demo thumbnails after backend and frontend deploy |
| F001 shared workspace navigation | Requesting contributor, Codex-assisted | feature/frontend-product-layout | Implemented and checked locally | Verify navigation on the hosted frontend after deployment |
| F001 guest access amendment | Requesting contributor, Codex-assisted | feature/frontend-product-layout | Implemented and checked locally | Superseded by private seller trials in ADR 0017 |
| F002/T014 product archive amendment                                                            | Requesting contributor, Codex-assisted | refactor                 | Implemented and verified locally                                    | Apply migration 007 before backend deploy; deploy the catalog frontend                                                                       |
| F004/T003, T006–T012 deployment-testing amendment                                              | Requesting contributor, Codex-assisted | refactor                 | Pilot implemented and verified locally                              | Deploy with the team's trusted artifact and run acceptance on Render, Vercel and Neon                                                        |
| F005 overview and F007 Admin ranking statistics                                                | Requesting contributor, Codex-assisted | remove_demo              | Neon migration applied and application verified locally             | Deploy both applications and measure end-to-end latency                                                                                      |
| F007/T004, T007 and T009–T011 Admin page queries                                               | Requesting contributor, Codex-assisted | remove_demo              | Implemented and verified locally                                    | Deploy both applications and measure navigation latency                                                                                      |
| F005/T009–T011 and F002/T014 scoped query optimization                                         | Requesting contributor, Codex-assisted | remove_demo              | Implemented and locally verified                                    | Deploy both components and measure end-to-end latency on a larger store                                                                      |
| F006/T011 suggestion product thumbnails                                                        | Requesting contributor, Codex-assisted | first_demo               | Scoped presentation verified                                        | Linked product thumbnail and missing/broken-image fallback; desktop/mobile list/Kanban checks and lint passed; original acceptance unchanged |
| F001/T002; F001/T014 sidebar presentation correction                                           | Requesting contributor, Codex-assisted | first_demo               | Scoped correction verified                                          | Shared CSS heading dimensions fixed; 12 desktop/mobile layout checks and frontend lint passed; original acceptance unchanged                 |
| F001/T007; F002/T006; F007/T005 multi-store amendment                                          | Requesting contributor, Codex-assisted | feature/backend-neon-mvp | Schema proposal prepared; unapplied, acceptance unchecked           | One User owns many stores; explicit legacy assignment and future scoped API/UI required                                                      |
| F001/T012–T015; F002/T014; F004/T012; F005/T007/T009; F006/T011; F007/T007/T009/T011 amendment | Requesting contributor, Codex-assisted | feature/backend-neon-mvp | Connected shared-catalog UI verified; original acceptance unchecked | Later direct request authorizes integration; stores/ML jobs/config writes unsupported                                                        |
| F001/T007–T011; F002/T006/T011/T013; F004/T004/T011; F007/T004–T006/T008 amendment             | Requesting contributor, Codex-assisted | feature/backend-neon-mvp | Shared-catalog backend verified; original acceptance unchecked      | Supplied schema supersedes store plan for this backend; frontend/model integration excluded                                                  |
| F001/T001                                                                                      | Requesting contributor, Codex-assisted | set_up                   | Complete                                                            | Existing frontend setup verified locally; shared Node LTS baseline still needs review                                                        |
| F001/T002                                                                                      | Requesting contributor, Codex-assisted | set_up                   | Complete                                                            | Both synthetic role shells and responsive layout verified                                                                                    |
| F006/T001                                                                                      | Requesting contributor, Codex-assisted | set_up                   | Complete, mock only                                                 | Evidence-preserving accept/reject and required reason verified                                                                               |
| F001/T003–T004                                                                                 | Requesting contributor, Codex-assisted | set_up                   | Partial, unchecked                                                  | Navigation/login/pending/failure/logout/role-denial built; explicit expired/unassigned fixtures remain                                       |
| F002/T002; F005/T001–T002; F007/T001                                                           | Requesting contributor, Codex-assisted | set_up                   | Partial, unchecked                                                  | Visual implementation exists; loading/error states, wireframe artifacts and contract reviews remain                                          |

## Latest Handoff

### Serving Layer - A Frozen Model Version Can Score One Unseen Product - 2026-11-19

Owner: ML workstream, Claude-assisted. Branch `feature/ml-taxonomy-and-intervals`.
Not pushed. **No database write, by team decision.** 162 ML tests pass
(`python -m unittest discover -s ml/tests`, 44 of them new).

Scope, chosen by the requesting contributor: the ML side only. The FastAPI
service and the web button are not built; they belong to Mai and Huy per
`docs/rules/repository-structure.md`, and what remains for them is HTTP, not
modelling.

**What was missing.** `train` saved the fitted estimators and nothing else. A
loaded estimator cannot answer the product's question, because three of the four
things needed are properties of the corpus rather than of the product being
asked about: the calibrated conformal bound (so a reference figure can be
crossed), the per-product-type retrieval index (the comparison *is* the peer
group), and the taxonomy classifier (an unseen product has no product type, and
so no peer group). None of the three was persisted.

| Added | What it does |
| --- | --- |
| `ml/src/serving/bundle.py` | Freezes the four pieces under one `model_version`; save/load with a version check and a readable `serving_bundle.json` manifest |
| `ml/src/serving/scorer.py` | `ProductScorer.score(product)` -> status, reference interval, peer evidence, ranked recommendations. Derives `discount_rate`, `name_length` and `description_length` exactly as `ml/src/data/clean.py` does, so the model sees the scale it was trained on |
| `ml/src/cli.py` | `build-serving-bundle` and `score-product`; `run-all` now builds the bundle as its last step |
| `ml/src/models/reference.py` | The calibrated `MondrianLowerBound` now travels in the saved bundle |
| `ml/src/peers/build.py` | Peer index construction extracted into `fit_type_index` and `select_peers`, so serving retrieves peers through the pipeline's own code instead of a second implementation that could drift |

**Nothing is fitted at request time, by design.** Two identical requests must
give identical answers; and a later collection of this marketplace is the
surviving subset of the catalogue, not a refresh of it, so retraining stays a
reviewed decision. See `docs/decisions/0005-model-automation.md`.

**Verification on the real snapshot.** A full pipeline run on the six-file
snapshot (41,576 clean products), then `ml/experiments/serving/verify_serving.py`
over 150 randomly sampled products, `model_version j4f-20261118T184812Z`:

| Question | Result |
| --- | --- |
| Same retrieved peer group as the batch pipeline | 149 / 150 (99.3%) |
| Same status, given the pipeline's stored prediction | 150 / 150 |
| Same status reason | 150 / 150 |
| Identical recommendation list | 150 / 150 |
| Peer medians (price, sales, images, description length) | exact for every product |

Two inputs differ by construction and are reported rather than hidden: the
final estimators against the pipeline's out-of-fold figures (median gap 0.376
units, and the final models predict *higher* for only 43.3% of products, so this
is not a uniform optimism), and `baseline_sold_rate`, which the pipeline
computes leave-one-out because the product is a member of its own baseline group
while a served product is not (median 0.0038).

An end-to-end check on a product that is not in the snapshot at all: the
classifier resolved its type to `balo`, 25 real peers were retrieved at 0.206
mean similarity, status `performing_well` with interval [0.81, 18.54] against 3
observed sales, and three recommendations in evidence-tier order - the unmeasured
video lever first, the two unsupported levers last.

**Taxonomy accuracy, measured on this run.** The `peers` gate reads
`taxonomy_review_sample.csv`; against the human-reviewed copy in the AISC
checkout it is **87.9%**, which passes the 85% gate. Per source: 100% for
`name_priority_rule` (69 rows), 96.8% for `name_rule` (62 rows), **67.6%** for
`text_classifier` (68 rows) - the expected shape, since the classifier only
replaces labels where the rules were weakest. The stale 58% claim in
`ml/README.md` has been corrected.

One of the 200 reviewed rows (`32183606`) is marked incorrect with no corrected
label. It was **excluded**, not filled in: `AGENTS.md` §3 forbids this pipeline
completing human review labels. That row is open work for review.

**Two taxonomy artifacts are not the same thing, and earlier figures mixed
them.** `taxonomy_v2_run/clean_products.csv` in the AISC checkout and a run of
`ml/config/taxonomy.yml` in this repository produce different source mixes. The
external file has `name_gender_rule`, `name_context_rule` and `description_rule`
rows; a repo-config run has none of them, and reclassifies 20,452 products
(49.2%) rather than 5,472. The previously reported holdout figures were measured
on the external file and do not describe a repo-config run. The 87.9% above
does.

A measured claim that held: `build-serving-bundle` refits the taxonomy
classifier from `clean_products.csv` rather than loading a saved object, because
`apply` never rewrites the name-rule rows the classifier trains on. On the real
run the refit reproduced `prepare`'s fit exactly - 20,972 training rows and 54
labels in both - and a test asserts the equality.

Open items from this round:

| Item | Owner |
| --- | --- |
| FastAPI service importing `ml/src/serving/`, plus the data contract addition for its response fields | Mai |
| The web button that calls it | Huy |
| Review row `32183606` has no corrected label | Review (Như) |
| `taxonomy_holdout_file` is empty in the committed config; unset, holdout products train the classifier and the run report says so in words | Whoever runs the pipeline |
| Model binaries are gitignored and must be distributed outside Git | Team |
| Branch still unpushed | ML workstream |

### WS3/WS4 Round 2 - Everything Wired Into The Pipeline - 2026-11-18

Owner: ML workstream, Claude-assisted. Branch `feature/ml-taxonomy-and-intervals`.
Not pushed. **No database write, by team decision.** 118 ML tests pass.

Four team decisions were taken and implemented:

| Decision | Implemented as |
| --- | --- |
| Raise the peer threshold | `minimum_mean_peer_similarity` 0.10 -> **0.11**: 85.6% peer relevance, meeting the >=85% target, at a cost of 1,758 products losing their comparison group |
| Keep the image rule but downrank it | Recommendations now sort by **evidence tier** then gap. `add_product_images` and `improve_product_description` sit last and say in `validation_needed` that this snapshot shows no link to sales |
| Taxonomy by TF-IDF, no new dependency | `ml/src/taxonomy/classifier.py`, wired into `prepare` |
| Do not touch the database | Nothing was imported; re-scoring stays a later, reviewed step |

Also wired, having previously existed only as tested modules nothing called:

- **The Mondrian interval is now in training.** Measured on the production path
  over 41,575 products: lower-bound coverage **90.32%** overall and 90.57% on
  the evaluation half; mean absolute deviation across probability deciles
  **9.77 pp -> 1.45 pp**; usable lower bounds **15.1% -> 23.0%**; radius 0.548 to
  2.286 by stratum instead of 2.114 everywhere; 0 of 10 strata needed the
  fallback. Model A ROC-AUC unchanged at 0.7012, as expected.

**A correction to the previous entry.** The taxonomy gain reported as
50.3% -> 71.7% was measured against a stale baseline: the experiment read
`taxonomy_source` from a private predictions file holding an older run. Against
the current v2 rules the honest figure is **63.0% -> 69.0%**, because v2 had
already cut `source_fallback` from a third of the holdout to a ninth.
`source_fallback` itself still goes 3.0% -> 54.5%.

**New finding:** `name_gender_rule` is now the largest weak source - 79 holdout
rows at 57.0% - and is deliberately left untouched, because re-routing sources
by their accuracy on this same holdout is the tuning `AGENTS.md` §3 forbids.
For WS3.3's fresh holdout and a labelling guide.

**Model automation researched:** `docs/decisions/0005-model-automation.md`
(proposed). Conclusion: automate **checking, not scheduling**. Scheduled
retraining is worthless here (static snapshot) and retraining on each new
collection is harmful (37.3% of products are delisted and 0% of those ever sold,
so each collection is a different population). The value is a `check` command
with per-subgroup gates and a metric regression gate, because all four defects
found this week hid behind passing averages.

Next: push and open a PR. Open decisions unchanged - Như on the empty-status
presentation, Huy on the work-queue sort, Mai on CI and the input manifest,
the team on the `check` thresholds and a fresh single-point-in-time collection.

### WS3/WS4 - Interval Fix, Taxonomy Classifier and Ranked Recommendations - 2026-11-18

Owner: requesting contributor (ML workstreams), Claude-assisted.
Branch: `feature/ml-taxonomy-and-intervals`. Not pushed, not reviewed, not merged.
Full measurements: [WS3/WS4 findings](verification/ws3-ws4-findings.md).

Changed files:
- `ml/src/scoring/intervals.py` (new), `ml/tests/test_intervals.py` (new, 12 tests)
- `ml/src/scoring/whatif.py` (new), `ml/tests/test_whatif.py` (new, 19 tests)
- `ml/src/scoring/status.py` - `_recommendations` now ranks and carries numbers
- `ml/src/models/reference.py` - `prepare_features` made public; missing
  categorical column no longer raises instead of using its documented default
- `ml/tests/test_scoring.py` - six tests added, none altered
- `ml/experiments/ws3_ws4/` (new, 14 scripts + README)
- `docs/rules/data-contracts.md`, `docs/rules/repository-structure.md`

Results:
- **Reference interval.** The published run used one conformal radius for all
  41,575 products, which drove the lower bound to zero for 84.9% of them, so the
  system could not raise an underperformance flag for six products in seven. A
  one-sided Mondrian bound over predicted-probability deciles cuts mean absolute
  deviation from the 90% coverage target from 9.77 to 1.58 pp and raises usable
  lower bounds from 15.1% to 23.3%.
- **Two empty statuses are correct, not mis-tuned.** Spearman(review_count,
  quantity_sold) = 0.815 and only 6.41% of products have >=10 reviews, so "sold
  unusually little" and "has ten reviews" are near-exclusive by construction.
  Lowering the threshold yields 0/0/1/1/34 products. Recommendation: keep the
  thresholds, change the presentation. **Needs a product decision from Như; not
  implemented.**
- **Taxonomy.** Rule baseline is 50.3% on the 300-row holdout, with
  `source_fallback` (one third of it) essentially random at 2.0%. Keeping rules
  where strong and soft-voting a TF-IDF classifier with multilingual-e5
  embeddings where weak reaches 74.7%, `source_fallback` 66.0%. The >=80% target
  is met only behind a 0.60 confidence gate, which leaves 24.3% of products
  unresolved. **Not adopted:** needs the embedding dependencies declared and a
  deployment decision from Mai.
- **The description field cannot be repaired by refetching (2026-11-18).** The
  snapshot's `description` is a preview: all 41,603 raw values end in an
  ellipsis, 70.8% are pinned at the 196-203 character ceiling and 906 are the
  bare ellipsis. `ml/src/data/fetch_descriptions.py` refetches the real field
  and confirms it: on 150 random products the median goes from 194 to **926**
  characters, 100% longer. But only 62.7% can be recovered, and of the 37.3%
  delisted, **0% had any sales** against a 48.2% corpus base rate - Tiki delists
  products that do not sell. So "a refetched description exists" is nearly the
  same variable as "this product sold", and feeding the refetched length to
  Model A would leak the target. **This corrects the earlier entry that listed
  re-collection as the fix for the model feature.** Dropping the feature was
  measured rather than assumed and is also wrong: refitting Model A without it
  costs 0.023 ROC-AUC and 0.057 Spearman, so it stays as shipped, understood as
  a "has a real description" indicator rather than a length. The recommendation
  wording was fixed instead. A fresh single-point-in-time collection is the only
  real repair.
- **What-if scenarios, and two findings against our own rules.** The new module
  re-predicts the reference with actionable features changed, refusing
  non-actionable levers, flagging extrapolation and recomputing linked features.
  Run over the snapshot it shows that moving `image_count` to the peer median is
  a coin flip in the model (50.6% up, 45.5% down, median change +0.00) although
  that rule fires for 16,234 products, while lowering price to the peer median
  raises the reference for 92.0% of products. Separately, `description_length`
  is capped at 203 characters **in the raw source CSVs**, so the description
  rule and the model feature both rest on truncated text. **Both need a decision
  from Nhung and Mai**; nothing was disabled.
- **Recommendations are ranked and specific.** Measured over the 41,576-product
  snapshot by running the previous and current generators on identical input:
  distinct `action` strings 5 -> 11,091; the most-repeated string 16,234 -> 1,298
  products; 4,148 of 27,153 products get a different recommendation order. The
  object keys, rule set and recommendation count (39,362) are unchanged.

Verification:
- `python -m unittest discover -s ml/tests` - 73 tests, OK.
- `npx tsx --test backend/tests/ml-sample.test.ts` - 3 tests, pass.
- All 39,362 generated suggestions validated against the real
  `sourceProductSchema`: 0 rejected; longest `action` 174 of 255 characters. A
  canary confirmed the harness rejects an invalid rule and that the `.strict()`
  schema rejects an added key - which is why ranking is carried by array order
  rather than a new `priority` field.
- `ml/experiments/ws3_ws4/tax_baseline.py` re-run from its new path reproduces
  its documented per-source figures.

Unverified / not done:
- No model retrained, no database row written, no artifact overwritten. Adopting
  the interval fix or the classifier requires a pipeline re-score and re-import.
- The frontend work queue (`frontend/src/features/connected/actions.tsx:141`)
  sorts by `updated_at` then by id descending, so the new ranking is not visible
  there; the per-product analysis view does honour it. **For Huy to decide**, as
  a recency sort is defensible for a queue.
- Every taxonomy design choice was compared on the same 300-row holdout, so
  74.7% and 80.2% are optimistic. WS3.3's fresh holdout needs two people
  labelling 300 products.

Next: push the branch and open a PR; Mai to review the data-contract ordering
guarantee and the embedding dependency question; Nhung to decide on the
unsupported image recommendation and on `description_length`'s place in Model A;
Như to decide the empty-status presentation; Huy to decide the work-queue sort.
A fresh single-point-in-time collection is the only repair for the description
feature and is a team decision, not a task on this branch.

### One User / One Store Ownership - 2026-11-12

- User explicitly replaces multi-store proposal/shared catalog with one store per
  regular account. Applied additive migration 004; all 227 existing products now
  belong to user1's J4F store. User2 and the pre-existing inactive test User each
  have an empty store. No accounts, analyses or history were deleted.
- Store ID/owner uniqueness, auto-provision trigger and immutable store assignment
  preserve scope. Real before/after fingerprints confirm old domain data unchanged
  apart from products.store_id. Migration rerun confirmed already applied.
- Backend filters lists/counts/search and guards direct/nested IDs and actions;
  User imports derive owner store server-side. Admin product writes are denied.
  Frontend header and Admin store view use persisted stores. Existing UI cleanup
  and contributor's move from features/connected to page/connected were preserved.
- Both builds/typechecks, frontend lint, 15 unit tests, 55 real HTTP requests and
  actual user1/user2 browser checks passed. Temporary import record deleted; account
  auto-provision check rolled back; test sessions logged out. User2 ends empty.
  Screenshots/results: ignored tmp/store-browser and tmp/store-http-results.json.
- Existing deployed code has not been updated: backend redeploy is needed before
  online scoping applies, then frontend redeploy. No commit/push/deploy performed.
  See specs/store-ownership.md for contracts, migration 003 source discrepancy,
  verification details and remaining scope. No ML execution was added.

### Retired Demo and Admin Catalog Pages - 2026-11-06

- Direct user request: remove the demo workspace and Admin product/category
  pages; update Spec Kit for the current release. Removed preview routes,
  mock-only views/session/fixtures, login demo link and category editor.
- Shared production layout now requires real profile/navigation props; allowed
  routes and menus share frontend/src/lib/workspace-pages.ts. Admin catalog URLs
  are rejected, while User catalog, accounts and saved-result detail remain.
- specs/release-scope.md and specs/README.md identify active pages and remaining
  ownership/import/inference work. F001/F002/F007/F008 spec/plan/tasks carry the
  amendment; F007/T009 is retired with its ID retained, not marked complete.
- This is frontend cleanup only: database records and existing backend permissions
  are unchanged. User catalog writes/imports, tenant scoping and live inference
  are still pending. No commit, push or deployment requested.
- Validation: final production build, standalone TypeScript check and lint of
  changed files passed. Four release Playwright/Edge tests passed: 13 retired
  URLs return 404, login has no preview link, all User pages navigate and all
  remaining Admin pages/account dialog navigate with isolated API fixtures.
- Browser checks caught streaming not-found responses with HTTP 200; the narrow
  src/proxy.ts matcher now rejects retired URLs before rendering. Initial test
  selectors were adjusted for Next.js retained hidden pages. Generated stale
  .next/dev/types were cleared after removing routes; no source types disabled.
- Full npm run lint still fails on 13 pre-existing explicit-any errors in
  unchanged connected/catalog.tsx and lib/api-client.ts (confirmed against HEAD).
  Next.js 16.4.0 also emitted a security advisory and initially stopped the build;
  an unchanged retry passed. Dependency security upgrade remains separate work.
  Tests are not live database/authentication acceptance; no database writes.

### Proportional ML Batch and Product Images - 2026-10-19

- Direct user request: add 100-150 sample products with analyses to Neon at roughly
  the real status proportions so the demo is more representative. Continues the
  existing F002 import amendment; no new feature or task ID was invented and no
  acceptance checkbox was changed. Branch `feature/proportional-ml-batch` from `main`.
- Chose 125 because it lands the combined catalog closest to the corpus: every
  status ends within 0.16 percentage points. Catalog is now 225 products, 225
  analyses, 255 actions; `insufficient_data` fell from 25% to 12.44% against 12.33%
  in the corpus.
- Added `src/server/ml-batch.ts`, `scripts/import-ml-batch.ts` and
  `npm run import:ml-batch`, reusing the first import's mapping, categories and
  quality gates under a new run key. Selection excludes the first import by
  recomputing it from the snapshot, so it is a pure function of the source file;
  the apply reran as `already-imported` with zero inserts.
- Added `scripts/fetch-thumbnails.ts` and `npm run fetch:thumbnails`. 133 products
  lacked an image, 118 resolved and 15 returned HTTP 404 as delisted since 2023.
  Each stored URL was verified to serve; nulls are left for the placeholder tile.
  `has_video` and `number_of_images` were not touched.
- The import ran before its scripts were committed and the working copy was then
  deleted and recloned, so the scripts were rewritten and verified against the data
  they had already produced: the rewritten selection reproduces the exact
  `selection_sha256` stored on the `analysis_runs` row and `--apply` returns
  `already-imported`. No database row was rewritten during reconstruction.
- `ml-sample.spec.ts` asserted 20 products per category, an artifact of the first
  bounded import rather than a property of the feature, and it contradicted the live
  database once each group held 43 to 47 products. It now reads the category total
  and requires at least 20, the floor that import still guarantees; no other
  assertion was weakened.
- Checks passed: dry run, apply, idempotent rerun, thumbnail fetch and recheck,
  direct database totals, zero duplicate source IDs, zero products without an
  analysis, backend typecheck/unit tests/build, frontend typecheck/lint/build, and
  the browser specs. Overview reports 225 products with the new shares.
- Not done: the remaining 41,351 snapshot products were not imported and the
  storage cost of a full import on the current Neon plan is still open. No human
  acceptance or design review. `sellens.spec.ts` was not run because it mutates
  shared records; `preview-parity.spec.ts` still fails for an unrelated reason.
- See [verification](verification/proportional-ml-batch.md).

### Product Thumbnails on Suggestion Cards - 2026-10-19

- Direct user request: show an image before the product name on connected work
  cards for easier identification. Continuing the F006/T011 presentation amendment
  on `first_demo`, preserving the preceding uncommitted sidebar correction.
- `frontend/src/features/connected/actions.tsx` resolves each action's analysis
  and product by ID, and reuses `ProductIdentity` with `products.thumbnail_url`.
  Product name and analysis ID stay visible. Existing missing/broken-image
  placeholders are reused. Scoped CSS allows long names to wrap inside narrow
  list/Kanban cards. No new API fields, database changes or model behavior.
- `npm run lint` and `git diff --check` passed. Isolated Playwright/Edge checks
  passed at 1440px and 390px in both List and Kanban: valid image loads before
  the matching product name, absent and broken URLs show placeholders, analysis
  IDs remain correct and long names stay inside cards without page overflow.
  Product fixture order was reversed to verify association by ID; no page errors
  or write requests occurred. Desktop/mobile screenshots were inspected.
- Verification uses intercepted API fixtures, not real account/database tests.
  Temporary script and evidence live in ignored `tmp/suggestion-thumbnail-check.cjs`
  and `tmp/suggestion-thumbnail-check/`. Initial fixture/locator issues were fixed
  before the successful run. Existing dev server reused; no full production build,
  backend tests, commit or push. Original feature acceptance remains unchanged.

### Sidebar Role Heading Layout - 2026-10-19

- Direct user request: the User role heading wrapped vertically and overlapped
  the active overview item. Continuing F001/T002 and connected F001/T014 shell
  presentation work on the existing `first_demo` branch; no ownership takeover.
- In `frontend/src/app/globals.css`, changed the second `.nav-label` selector to
  `.nav-label .dot` and prevented that decorative item from shrinking. The 5px
  width/height/background now apply to the decoration instead of the heading.
  The shared correction covers live and preview User/Admin navigation.
- `npm run lint` and `git diff --check` passed. An isolated Playwright/Edge check
  reproduced five wrapped text lines and overlap with the original rule, then
  verified one-line headings, no first-link overlap, a transparent heading and
  a 5px decoration for all 12 combinations of live/preview, User/Admin and
  1440/1024/390px widths. Mobile open/close passed; representative desktop User
  and mobile Admin screenshots were visually inspected.
- Temporary verification script, measurements and screenshots are in ignored
  `tmp/sidebar-layout-check.cjs` and `tmp/sidebar-layout-check/`. API interception
  supplied isolated layout data; this was not a real authentication/database
  acceptance test. No credentials read or database changes performed.
- Reused the contributor's existing development server on `localhost:3000`;
  the attempted second dev instance exited without stopping it. The initial
  browser attempt using `127.0.0.1` was blocked by the existing dev origin policy;
  rerunning on permitted `localhost` passed. Production build/full backend tests
  were not rerun for this CSS-only change. No commit or push.

### Explained "Chưa đủ dữ liệu" Results - 2026-10-18

- Direct user request: `insufficient_data` products reached the interface with no
  reference, no gap and no suggestion, which read as a broken result. Presentation
  fix only; no model, scoring rule, schema, API field or stored analysis changed.
  No new feature or task ID was invented and no acceptance checkbox was changed.
- Owner: requesting contributor, Claude-assisted. Branched from clean `main` at
  `5381af3` as `feature/insufficient-data-explained`. No pull, stash, merge or push.
- Root cause was presentational: `status_reason` was declared in one type and
  rendered nowhere, and none of its six values had a Vietnamese label. The saved
  `comparison_json` and all nine `evidence_json.items` stay populated for these
  analyses and were already available.
- Added labels and explanations for all six reasons, each built from the stored
  numbers; an observable-gap summary that keeps the peer comparison usable; and a
  panel naming the one condition that would make the product analysable.
- Catalog now offers "Chỉ hiện sản phẩm đã phân tích được" and sinks undecided and
  unanalysed products to the end of the default order. Nothing is hidden or removed.
- Honesty constraints kept: no recommendation is generated for an undecided
  analysis, the unblocking panel states in the interface that it is not a sales
  recommendation, and the observable summary states that a difference does not
  prove a cause. Noise gaps below a relative and absolute floor are suppressed.
- Scale note: 5,128 of 41,576 snapshot products (12.3%) are undecided, but the
  demo catalog shows 25 of 100 because the imported sample was stratified at 25
  per status. The demo overstates the rate by roughly double.
- Checks passed: typecheck, lint, production build, a new browser test, and the
  existing `ml-sample` and `overview` browser regressions. Verified on real data
  that two different reasons render their own wording and numbers, that a
  concluded analysis renders none of the new blocks, that the filter takes the
  list from 100 to 75 with no undecided row left, and that walking all 25 pages
  puts the first undecided row at index 75.
- `preview-parity.spec.ts` fails on two tests; verified pre-existing by rerunning
  it on clean `main` with these changes stashed. `sellens.spec.ts` was not run
  because it mutates shared database records and does not cover this change.
- See [verification](verification/insufficient-data-explained.md).

### Root-Level Vietnamese User/Admin Manual - 2026-10-18

- Direct user request: write a detailed Vietnamese README for first-time users,
  split by User/Admin, placed at the repository root for easy discovery. This
  explicitly overrides the English documentation default for this manual only;
  repository rules and this handoff remain English.
- Added [the usage guide](../README_HUONG_DAN_SU_DUNG.md), with login/shared
  controls, all four User and seven Admin menu pages, saved evidence, account
  and catalog management, work transitions/history, exports, status meanings,
  practical walkthroughs and troubleshooting. Added root README and docs index
  links. Descriptions follow connected components, validators and current ADRs
  rather than treating preview-only functionality as implemented.
- Documented shared-catalog scope, unavailable stores/live inference, read-only
  configuration, immutable evidence, JSON export scope and the distinction
  between product counts, analysis history and work counts. No application,
  API, schema, database records, model behavior or feature checkboxes changed.
- Verification: `git diff --check` passed. A Node documentation check verified
  all 21 internal anchor links and four local file links, unique anchors, UTF-8
  text and balanced code fences. Page/control descriptions were compared with
  connected components and backend validators, including action transitions,
  pagination, JSON export scope and disabled controls. Runtime/browser checks
  were not run for this documentation-only change; no new runtime or feature
  acceptance claim is made. No commit or push requested.

### Remove Overview Source Switch - 2026-10-17

- Direct user request: remove the ML/all-product controls. Continuing F005
  presentation amendment on the same contributor/branch with dirty work retained.
- Overview now always includes the complete API catalog. Removed the source state,
  controls and stale sample-data caption; statistics still derive from API rows.
- Updated existing overview assertions and documentation. Frontend lint/build
  passed; two Chromium cases passed: actual API-derived totals/categories/evidence
  navigation and explicitly intercepted empty data. Desktop screenshot inspected.
- No backend/database/ML changes or sample cleanup execution in this session.
  Test login/logout used the second configured regular account via process-only
  aliases. Owned temporary servers stopped; original acceptance stays unchanged.

### Development Sample Cleanup Instructions - 2026-10-17

- User requests instructions, not execution, for deleting the ten original API
  sample products. Continuing the F002 shared-catalog maintenance amendment on
  the current contributor/branch; existing dirty frontend work preserved.
- Prepared a development-only CLI with read-only preview, target fingerprint,
  durable local backup and transactional cleanup. Keep real imported products,
  accounts/categories/runs and their evidence untouched. The apply step belongs
  to the user; do not execute it in this instruction session.
- Read-only inspection previously found 110 products, ten registered synthetic
  targets, three linked seed analyses, six work rows and 13 audit rows. Actual CLI
  preview confirmed those counts, 100 products remaining and unchanged accounts,
  categories and ML runs. No live deletion has been performed.
- Backend 15 tests, production build and final typecheck passed. Initial typecheck
  hit stale generated Next.js route types; the build regenerated them and the
  repeated typecheck passed. Seven cleanup guard tests cover fixture identity,
  real-data exclusions, registry/audit relations and preview fingerprint changes.
- Apply/rollback/backup paths are implemented but were not executed against live
  Neon, as the user requested instructions. No migration/data writes, commit or
  push. See [ADR 0008](decisions/0008-retire-development-catalog.md) and backend
  README for exact commands and seed-test implications.

### Evidence Review Action Column - 2026-10-17

- Direct request: restore the preview's review-action column in live evidence.
  Continuing F005 presentation amendment on the current contributor/branch;
  existing dirty work preserved, no remote integration or backend/ML changes.
- Link evidence metrics only to existing actions belonging to that exact saved
  analysis. Preserve differences and show an explicit absence when no matching
  action exists; do not rerun recommendation rules in the frontend.
- Added a fifth evidence column with colored links to the corresponding saved
  suggestion cards. Six imported action types map to their observed metrics;
  legacy image/video and exposure actions remain readable. No matching action
  shows "Chưa có đề xuất"; unknown metrics do not acquire inferred actions.
- Frontend lint/build passed. One-off Chromium verification passed the six action
  types, no-action rows, exact-analysis isolation, history without suggestions,
  anchor navigation, Admin rendering and mobile containment. Responses were
  explicitly intercepted; screenshot inspected. No new real-data acceptance
  claim or database writes. Owned temporary frontend stopped.
- Documentation updated; original feature acceptance remains unchecked.

### Product Codes Below Product Information - 2026-10-17

- Direct request: align the product identity text as name, information, then
  SP-prefixed product code. Continuing F002/F005 presentation amendments on the
  existing contributor/branch; existing dirty changes preserved.
- Prefer source_product_id, falling back to the application ID for records with
  no source identifier. Presentation only; API paths and stored IDs stay unchanged.
- ProductIdentity now renders the code within the text column below information,
  rather than as a separate table-cell line. User/Admin catalog, priority table,
  saved evidence and monitor use the same formatting. Catalog search recognizes
  the displayed code. Preview fixtures and originals are unchanged.
- Checks: frontend lint/build passed; existing preview catalog browser regression
  passed. One-off Chromium inspection verified alignment, source/fallback codes,
  no double prefix, code search, internal-ID navigation, connected page placement
  and 390px containment using explicit HTTP fixtures. Screenshot inspected.
- No backend/database/ML/environment mutation or commit/push. Real Neon suites
  were not rerun for this display-only change. Temporary frontend stopped;
  original acceptance remains unchecked.

### Distinct Live Status Colors - 2026-10-17

- Direct user request: one distinct color for every status. Same requesting
  contributor/branch, continuing F005/F006/F007 presentation amendments with
  existing dirty work preserved; no remote integration, database or ML changes.
- Added status-colors.ts and StatusBadge: 15 analysis codes, no-analysis and six
  work states have 22 unique colors. User/Admin badges, selected status filters,
  distribution bars/donut legends and work/Kanban use the same mappings, with
  readable tinted backgrounds. Exact identifiers and data flow are preserved.
- Verification: frontend lint/final build passed; two existing intercepted
  browser regressions passed. A one-off Chromium inspection checked all 16
  catalog states, User distribution/evidence, six work/Kanban states and all 15
  Admin monitor/donut states. Rendered colors were unique and chart/legend colors
  matched. Minimum computed badge contrast was 4.51:1; screenshots inspected.
- Checks used explicit HTTP fixtures, not new Neon writes or model execution.
  Real-data suites were not rerun for this presentation-only change. Temporary
  frontend stopped; concurrent contributor edits retained. Original feature
  acceptance remains unchanged. Details in the full UI verification report.

### Full Live UI Alignment with Preview - 2026-10-17

- User clarified the request covers all User/Admin UI and interactions, not only
  the overview screenshot. Existing dirty changes retained, same contributor and
  branch; F005/F006/F007 presentation amendments, no new acceptance claims.
- Reused preview Header/Sidebar/Navigation and product identity with live props.
  Catalog selection/sorting, frozen evidence, suggestion cards/Kanban, Admin
  overview/monitor/configuration and store empty state now follow preview layouts.
  Accounts/categories/catalog management retain existing API operations. All
  counts are dynamic; no preview fixture records feed the live data flow.
- Added bounded numbered catalog navigation, twelve-card suggestion lists and
  ten-row monitor pages; mobile checks cover all primary User/Admin pages.
- Store CRUD and configuration writes lack APIs: preserve their intended layouts
  with honest disabled/read-only states. Never copy fixture products, stores,
  synthetic thresholds, progress, job metrics or images into live data.
- Verification: final frontend lint/build passed; six connected presentation
  cases, three existing read-only login/authorization/outage journeys and six
  preview regressions passed. Two presentation cases explicitly intercept data;
  actual work writes were not rerun. Screenshots inspected and diff checked.
  User checks used the second configured account via process-only aliases.
- No backend/database/ML business data edits, environment edits, commits or
  pushes. Temporary test servers stopped. Concurrent formatting-only changes in
  use-live-session.ts were inspected and preserved. Full-corpus fetching,
  store/model APIs and human acceptance remain pending; see
  [full verification](verification/live-preview-ui-alignment.md).

### Live Dashboard Presentation - 2026-10-17

- Direct user request to make the live overview as readable as the existing mock.
  Owner: requesting contributor, Codex-assisted, feature/backend-neon-mvp; clean
  working tree at start. Continuing F005/T007 presentation amendment; no acceptance
  checkboxes changed. No backend/database/ML changes or Git commit/push requested.
- Added colored status bars, category donut/legend, all-catalog default with
  optional ML filter, and evidence-linked review/work sections using API records.
  All counts, percentages and category segments are dynamic; no 100-product limit
  or fixed data values are used in production presentation. Review counts derive
  from actual open suggestions on the latest saved analyses, not the blanket
  experimental needs_review flag. Each chart declares its current denominator.
- Extracted overview.tsx, retained catalog/analysis pages and updated the outdated
  shell notice. Shared donut now handles zero totals. Unknown/unanalyzed states
  remain distinct; technical quality acceptance is not inferred from the charts.
- Verification: final frontend lint/build passed; three connected Chromium cases
  (real ML regression, API-derived counts/source switching/evidence navigation,
  intercepted empty data) and six preview regressions passed. Desktop/mobile
  screenshots inspected; no page overflow at 390 px. First-account password was
  absent locally, so real browser checks used the configured second regular
  account through process-only aliases; no .env edits. Temporary test servers
  stopped after verification. No migrations, product mutations, commits or pushes.
- See [presentation verification](verification/live-dashboard-presentation.md).
  Original multi-store/model/human acceptance remains pending.

### Bounded ML Sample Import - 2026-10-16

- Direct user request: import 100 real source products in five product-type groups
  of 20, including their saved ML analyses and recommendations. Same contributor,
  Codex-assisted, dirty `feature/backend-neon-mvp`; existing frontend edits preserved.
- Continuing F002 import/catalog and F004/F005 saved-result integration amendments;
  no original store/human/model acceptance tasks are marked complete. Scope uses
  the existing shared catalog; multi-store proposals remain unapplied.
- Source `data/processed/products_full.json` validated against both result CSVs.
  Neon read-only inspection confirms migration 001/shared catalog, no stores/runs.
- Applied additive migration 002_ml_sample and imported 100 products/100 analyses/
  104 suggestions/104 initial history events. Five groups of 20: men's loafers,
  crossbody bags, backpacks, men's wallets and hats. Source IDs ordered within
  five-per-status strata; sample is not representative of corpus proportions.
- Repeat import returned zero inserted products. Database now has 110 products,
  103 analyses and one import run; old seed rows remain. Legacy statuses coexist
  with six versioned ML statuses; original suggestions and source inputs are frozen.
- Added sample importer, run provenance, status validation and visible experimental
  results/intervals/evidence in live pages. No brand/product URL imported; image URLs
  remain null. No Python code, trained artifacts or store assignment changed.
- Checks: backend typecheck/eight unit tests, backend/frontend production builds,
  frontend lint, 32 real HTTP checks including source-to-DB/API comparisons, one
  Chromium journey testing all five category filters and saved ML display passed.
  Sandbox junction/font and generated frontend cache build failures were resolved;
  successful final builds used the same project configuration.
- See [verification](verification/ml-sample-import.md) and [ADR 0007](decisions/0007-bounded-ml-sample-import.md).
  Detailed HTTP results are in ignored tmp/ml-sample-http.json. No commit/push.
  Multi-store isolation, full-corpus import/performance, live inference and human
  quality acceptance remain pending. Full legacy integration suites were not rerun.

### Legacy Login Path Correction - 2026-10-14

- Same contributor/branch and F001 login integration amendment. Screenshot showed
  the legacy preview login still validating mock credentials instead of Neon.
- `/preview` and `/preview/login` now show real API login, matching `/` and `/login`.
  Explicit mock entry moved to `/preview/demo-login`; mock shell links/tests updated.
- No credentials, database data/schema or store proposal changed. Frontend lint
  and production build passed. Real Admin browser regression passed: all four
  login entry points use real form, old /preview/login posts 200, Admin accounts
  read returns 200, logout returns to /login. All six preview browser regressions
  passed at the explicit demo-login path; diff whitespace checks passed.

### Multi-store Schema Proposal - 2026-10-14

- User now confirms one account owns multiple stores, with products per store;
  ML exports remain unused. This supersedes one-store and shared-catalog-only
  assumptions for future ownership work; ADR 0006 records the impact.
- Prepared Mermaid, complete revised DBML and staged PostgreSQL proposals under
  `docs/architecture/` and `backend/db/proposals/`. Owner: requesting contributor,
  Codex-assisted, same dirty branch; related F001/F002/F007 scope amendment, no new
  invented task IDs or acceptance checks. No pull/stash/commit/push.
- Added store owner/product relations, nullable legacy assignment then guarded
  NOT NULL finalization; preserve existing fields/history and applied migration 001.
- Verification: diagram/schema text, relative paths and diff only. SQL not applied
  or executed against PostgreSQL; no store data created/assigned. API/UI remain
  shared catalog until store CRUD/selection and nested ownership checks are built.

### Connected Frontend / Backend - 2026-10-14

- Real login, HTTP client/DTOs, server cookie proxy and connected workspaces with
  session/role/error/loading states. Preview stays under `/preview/*`; live errors
  do not fall back to mocks. No database credentials or browser Bearer-token storage.
- Catalog/overview/frozen analyses, work/transitions/history and Admin management
  use PostgreSQL-backed endpoints. Stores, ML/jobs and config writes lack APIs;
  unavailable/read-only states make that conflict explicit. ADR 0005 records scope.
- Frontend lint/typecheck/build and all six preview tests passed. Five live journeys
  passed across scoped runs: real auth/catalog, work/audit, Admin CRUD/suspension,
  simulated failure/retry and required-reason rejection. Internal-host origin check
  and session handling fixed; cached hidden-page test selectors corrected.
- Original seed counts/action states unchanged. Test work IDs 4/5 completed, ID 6
  rejected with history; test account ID 4 suspended. Disposable products removed.
  No migration, secret publication, commit or push. Temporary test processes stopped;
  existing port 3001 preserved. See [verification](verification/sellens-frontend-integration.md).
- Next: team review, stores/model/API decisions and human/deployment checks.
- Final documentation/security checks: 87 relative links resolved; whitespace diff
  check passed; no local database URL or sample passwords found in 51 changed/new files.

### Explicit Endpoint Table Refactor - 2026-10-14

- Same requesting contributor/branch and existing backend amendment; no new task
  or feature acceptance claim. Retained the dirty tree without pull/stash.
- Replaced resource/method dispatch branches in `backend/src/server/api.ts` with
  one explicit HTTP-method/full-path table and named handlers. Kept the Next.js
  catch-all, aliases, services, authentication, CORS and error envelopes.
- Frontend, migrations, seed definitions and database configuration unchanged.
- Verification: `npm run typecheck`, `npm test` (5 passing tests), production
  build and `npm run test:http` (62 passing requests against temporary port 3002)
  succeeded. PostgreSQL seed DTOs still matched direct queries; aliases, auth,
  nested IDs, 404/405 and CRUD passed. Temporary CRUD fixtures were removed.
- Saved [refactor evidence](verification/sellens-backend-refactor-http.json).
  Temporary server stopped after checks; port 3001 server was not interrupted.

### Shared-Catalog Neon Backend - 2026-10-14

- Extended existing Next.js backend; pooled parameterized SQL, strict validation,
  safe JSON errors, CORS, scrypt/Bearer authentication, admin management, CRUD,
  immutable saved analyses and transactional action/history services. Frontend unchanged.
- Read supplied DBML and recorded shared-catalog/role/status changes in ADR 0004,
  contracts and structure rules. Original Spec Kit IDs/checklists are unchanged.
- Neon inspection showed no existing tables. Applied additive checksummed migration;
  inserted 10 products, 3 analyses, 2 Users/database reviewers, 1 Admin, 3 categories,
  3 actions and 3 audit events. Reruns applied no changes and inserted no duplicates.
- Verification: backend typecheck, 4 unit tests, production build and 62 real HTTP
  checks passed; full product/analysis DTOs matched direct PostgreSQL queries.
  ID parsing and ON DELETE RESTRICT error handling defects were fixed and retested.
  Unused vulnerable lint scaffold dependencies removed; npm audit found zero issues.
- Documentation verification: 78 relative links resolved; diff whitespace checks
  passed and no local DATABASE_URL/sample-password values appeared in changed files.
- See [backend README](../backend/README.md) and [verification](verification/sellens-backend.md)
  for exact requests, sanitized examples, evidence and limitations. Secrets remain
  ignored; no commit/push performed. No frontend integration, inference, human
  acceptance or production-readiness claim. Mai/Huy/Nhung review remains the next step.

### Six Statuses and Rule-Based Actions - 2026-10-12

- Completed steps 6 and 7 against the existing taxonomy v2 snapshot. Rule version
  `rule-based-v2-good-peer-video`; Model A predictions from
  `j4f-20261011T181008Z` reused without retraining. This is a new scoring run,
  not a new taxonomy evaluation or model-training run; previous outputs intact.
- All 41,576 products scored: performing well 18,176; untapped potential 5,892;
  difficult to sell 12,380; insufficient data 5,128. Both feedback/low-sales
  statuses have zero qualifying products under the current reference intervals.
  All six branches are tested; thresholds were not changed to fill categories.
- 27,696 products received 42,652 evidence-backed actions, with stable `rule_id`,
  hypothesis and validation fields. Video suggestions require explicit video
  absence, at least five good-selling peers with known video presence and a
  video share >=40%. Good peers are positive sellers above the selected-peer
  75th percentile; unknown video values are excluded, not treated as absence.
- Scope guards suppress actions and clear primary references for 1,015
  out-of-scope products and 107 unresolved types. Missing/weak peer or model
  evidence is also guarded. Model B never drives the primary status.
- Ignored outputs: `data/processed/scoring_mvp_v2/product_scores.csv`, compact
  `product_statuses.csv`, flat `product_recommendations.csv` and local summary.
  Shared [aggregate report](../ml/reports/metrics/scoring_mvp_v2.json),
  [rule guide](ml/interpretation-guide.md) and updated data contract support handoff.
- Verification: 36 tests passed. Real-output checks passed for unique IDs,
  labels, strict recommendation JSON, scope guards, video evidence, action-table
  joins/counts and unchanged source hashes. No commit or push performed.
- Limitations: taxonomy frozen holdout remains **63%, below 85%**; new peer
  groups still need human validation. Statuses/actions are review hypotheses,
  not causal conclusions or sales forecasts; `quality_acceptance=false`.

### Taxonomy V2 and Full Requested Rerun - 2026-10-12

- Added 8 canonical unisex/unknown-gender labels (67 total), versioned rule config
  and guide. Specific title, gift suppression, description/context and shape/gender
  precedence are implemented in `ml/src/taxonomy/rules.py`; v1 remains available.
  Cross-component label changes are recorded in `docs/rules/data-contracts.md`.
- Full snapshot v2 rule coverage is 94.84%; fallback 2,144 / 5.16%. Frozen
  holdout 189/300 = **63%, below 85%**. Old development 200 is 81%, a regression
  from 94.5%; round-3 frozen labels 79.5%, or 83.5% using 18 explicitly identified
  AI schema-migration proposals. Holdout/original labels were not rewritten.
- The contributor explicitly requested model reruns despite previous failing
  gates. Dedicated `ml/src/evaluation/rerun_taxonomy_v2.py` executed all stages
  in a separate experiment with `quality_acceptance=false`; ordinary CLI gate
  behavior is unchanged. Recomputed peers; 41,575 rows trained, one excluded.
- Reference model version `j4f-20261011T181008Z`: baseline ROC-AUC 0.655 / RMSLE
  1.521; Model A 0.700 / 1.361; Model B 0.868 / 0.646. Model A remains primary.
  Scored all 41,576 products; 27,382 products received 40,331 recommendations.
- Retrained the taxonomy text experiment with 707 development examples / 60
  classes and grouped OOF accuracy 62.52%, macro F1 0.525. Margin >=0.8 reached
  93.68% accuracy on only 13.44% of rows; no global-quality or readiness claim.
  Eighteen added training labels are AI-proposed schema migrations, not new
  independent human annotations. Eight holdout-overlap annotation rows were excluded.
- Outputs: ignored `data/processed/taxonomy_v2_run/`, `ml/artifacts/taxonomy_v2_run/`
  and `data/local_reviews/taxonomy_round_3/text_model_v2/`. Shared reports:
  [full rerun](../ml/reports/metrics/taxonomy_v2_run.json),
  [reference models](../ml/reports/metrics/model_metrics_v2.json),
  [text v2](../ml/reports/metrics/taxonomy_text_experiment_v2.json).
  [V2 handoff](ml/taxonomy-v2-rerun.md) documents semantics and reproduction.
- Verification: 30 tests passed; real scoring IDs/strict JSON/null invariants
  and source/holdout checksums verified. New peer groups lack a new human audit.
  Previous outputs remain intact; no commit/push or readiness checklist completion.
- Next: review development regressions, add examples for sparse classes and
  evaluate an independently labelled fresh v2 holdout after freezing definitions.

### User Confirmation, Error Triage and Text Model - 2026-10-12

- The contributor explicitly confirmed individual review of all 400 round-3
  labels. Recorded `requesting_contributor` as the participant ID and AI-assisted
  confirmation provenance/hash; no real name, confidence or second-review values
  were invented. All supplied labels are unchanged; formal confidence/second-review
  metadata is still incomplete, but confirmed labels support development experiments.
- Added `ml/src/evaluation/taxonomy_errors.py` and local error/ambiguity analyses.
  Organized 143 errors into seven hypotheses: wording/semantic gaps 50, scope
  filter 26, taxonomy/information gaps 24, description evidence 17, rule priority
  14, category override 10, sparse title 2. All 24 ambiguous cases are analyzed;
  no AI analysis was written as independent human second review or new ground truth.
- Added `ml/src/taxonomy/text_classifier.py`: TF-IDF word/char + balanced LinearSVC,
  five-fold near-duplicate-grouped development evaluation. Combined 750 input
  annotations, excluded holdout overlaps/ambiguous labels, trained on 689 examples
  spanning 54 classes and 679 title groups. Eight holdout-overlap annotation rows
  were removed. Heldout label contents were never used for training or model selection.
- Development OOF accuracy 64.59%, macro F1 0.575; round-3 subset 61.97%.
  At margin >=0.8, 104 rows (15.09% coverage) reached 90.38% accuracy. This narrow
  selected result is not global accuracy or a readiness pass. Sparse class support
  and label boundaries remain limiting factors. No new holdout evaluation was run.
- Local OOF predictions/errors/confusion/model bundle live under ignored
  `data/local_reviews/taxonomy_round_3/text_model/`. Shared reports:
  [text metrics](../ml/reports/metrics/taxonomy_text_experiment.json) and
  [error analysis](../ml/reports/metrics/taxonomy_error_analysis.json).
  [Experiment guide](ml/taxonomy-text-experiment.md) documents sources, grouping,
  metrics, limitations and reproduction commands.
- Verification: 25 unittest tests passed, including text-only input and no
  identified duplicate-group leakage across folds. Confirmed-label checksum and
  saved classifier round-trip were verified. Production taxonomy/model/scoring
  outputs remain unchanged; the prior candidate holdout remains 59.67% and the
  original production holdout 58%, both below 85%.
- Next: agree on missing-label/scope definitions, target development rule/description
  errors and sparse-class examples, then independently evaluate a frozen final
  candidate. No feature acceptance, commit, push or independent review was claimed.

### Completed Labels and Full Candidate Evaluation - 2026-10-12

- Found the reviewed 254-row pending set saved under an unrelated filename.
  Renamed the unchanged workbook to local `taxonomy_pending_review_labelled.xlsx`,
  extracted explicit worksheet values to `taxonomy_pending_review_labelled.csv`
  and merged annotations into the frozen 400-row development queue. All 400
  primary labels are present and valid; reviewer/confidence remain blank and
  24 ambiguous cases still need second review. Validation remains incomplete.
- Created local `priority_additions_candidate.yml` and `candidate_taxonomy.yml`
  plus experimental evaluation scripts. Candidate name processing strips gift
  phrases and retains supported specific bag categories over generic bag names.
  Candidate rules were developed only from round-3 labels, which were AI-assisted.
  These prototype transforms depend on the original classified snapshot and
  are not a deployable serving taxonomy or a change to production rules.
- Round-3 development result: 32.25% frozen baseline versus 64.25% candidate;
  128 previously incorrect rows fixed, zero previously correct rows regressed
  on this 400-row set. This is a development score, not independent accuracy.
- Full candidate evaluation ran on 2026-10-12 at 00:20 (Asia/Saigon), reusing
  the source clean snapshot, not rerunning cleaning or training. Output:
  ignored `data/interim/taxonomy_round_3_candidate/clean_products_candidate.csv`.
  All 41,576 IDs are unique; 2,002 product types changed. Assignment coverage
  100%; rule coverage 92.26%; fallback 3,216 rows / 7.74% (previously 3,749 / 9.02%).
- A single aggregate check against the locked holdout after freezing this
  candidate found **179/300 correct (59.67%)**, versus 58% previously. The
  original 200-row development review fell from 94.5% to 91.5%. Holdout labels
  and original files were preserved; no row-level holdout errors were used to
  tune candidate rules. Do not tune the next candidate from this holdout result.
- [Candidate evaluation report](../ml/reports/metrics/taxonomy_round_3_candidate.json)
  records source/config/holdout hashes and limitations. The 85% holdout gate
  still fails; production taxonomy, peer/model outputs and scoring were not replaced
  or retrained. Earlier 58% metrics describe production, not this candidate.
- Verification: candidate evaluation completed; all development predictions
  matched the separate 400-row candidate run; holdout hash unchanged; ID uniqueness,
  complete holdout joins and explicit annotation label checks passed. No new
  source-code changes or additional model tests were required for this local experiment.
- Next: resolve reviewer/confidence and ambiguous cases; review the 143 remaining
  development mismatches and failures on prior development labels; improve
  development rules or evaluate a text classifier using development-only splits.
  Independent taxonomy acceptance and downstream rerun remain pending.

### Partial Human Annotation Merge - 2026-10-11

- The contributor supplied 146 `human_product_type` values in the priority
  subset `ai_proposals_needing_review.csv`, not in the main 400-row queue.
  All supplied labels are valid and match the AI proposals; this is AI-assisted
  development review, not a blind independent evaluation.
- Merged 146 supplied annotation cells into the main queue by product ID after
  validating frozen fields. Preserved all other annotations and product data;
  saved a timestamped pre-merge backup and `annotation_merge_summary.json`.
  Exported 254 unlabelled rows to ignored `taxonomy_pending_review.csv`.
- Added CLI `merge-taxonomy-development` and a regression test covering subset
  merge, idempotency, conflict rejection and absence of fabricated metadata.
- Validation: 146 labelled / 400 rows, zero invalid labels, zero accepted rows
  because confidence/reviewer fields are absent; 24 ambiguous rows need second
  review. `complete=false` and exit 2 are expected for this partial handoff.
- Next: complete the remaining labels, actual reviewer/confidence metadata and
  second-review cases; validate before rule refinement. No confidence, reviewer
  identity or missing human label was generated. Rules, model outputs and the
  58% holdout metric are unchanged. Local review CSVs remain outside Git.

### AI-Assisted Development Annotation - 2026-10-11

- The contributor explicitly requested AI detection/labels for the 400-row
  round-3 queue. Added local proposal columns `ai_product_type`, `ai_confidence`,
  `ai_review_note`, `ai_evidence`, source/timestamp and a human-review flag.
  Read all product names and consulted descriptions for uncertain cases.
- All 400 proposals use existing label IDs. Subjective confidence counts:
  254 high, 122 medium, 24 low. A local 146-row priority-review CSV contains
  medium/low cases. 271 proposals differ from frozen predictions; this is a
  disagreement count, not measured accuracy or confirmed prediction errors.
- Original product fields and human annotation columns remain unchanged; all
  human labels are still blank. Preserved a pre-AI backup and local proposal
  provenance/mapping. The whole review directory remains ignored by Git.
- Verification: checked queue identity, label membership, blank human fields
  against the backup and expected incomplete human validation. No holdout labels
  were read or modified; taxonomy rules and the reported 58% holdout are unchanged.
- Next: humans review AI suggestions and fill their own confirmed labels,
  confidence and reviewer identity. AI suggestions may assist development but
  do not satisfy the human review or independent evaluation gate.

### Taxonomy Development Queue - Round 3 - 2026-10-11

- Authorized follow-up scope: prepare new development annotations for taxonomy
  refinement; overlapping F003/T005-T007, with human annotation still pending.
  Existing branch and team ownership retained; no readiness gate is completed.
- Created ignored local `data/local_reviews/taxonomy_round_3/` with
  `taxonomy_development_round_3.csv` (400 rows),
  `taxonomy_label_set_round_3.csv` (59 labels), a provenance/sampling manifest
  and Vietnamese `HUONG_DAN.md`. Quotas: 200 source fallbacks, 150 category-rule
  rows and 50 candidate name/category disagreements. Every annotation is blank.
- Excluded 1,114 unique IDs from original development reviews, locked holdout,
  fallback review and peer-audit target/peer IDs. Verified zero ID overlap.
  Holdout files were read only for IDs; labels were not used for sampling or tuning.
- Added proposed annotation definitions/boundaries in
  `ml/config/taxonomy_label_guide.yml`; label IDs and prediction rules are unchanged.
  Reviewers should agree on these definitions, label the main product from name
  and relevant description, and avoid guessing gender/type from source filenames.
- Added `ml/src/evaluation/development.py`, CLI commands
  `create-taxonomy-development` and `validate-taxonomy-development`, six focused
  tests and [round-3 instructions](manual-review-round-3.md). Creation refuses
  to overwrite an existing queue. Validation checks frozen columns, allowed
  labels, confidence/reviewer and unresolved second-review cases.
- Verification: `.venv/bin/python -B -m unittest discover -s ml/tests -v`
  passed all 21 tests; `git check-ignore` confirms local review files are ignored.
  Initial validation reports 400 rows, zero labels/invalid labels and
  `complete=false` (exit 2, expected before human annotation).
- Next: humans fill `human_product_type`, `review_confidence` and `reviewer`;
  second-review low-confidence/ambiguous rows and resolve disagreements. Run
  `.venv/bin/python -B -m ml.src.cli validate-taxonomy-development` afterward.
  Use accepted development labels to improve rules; do not tune from holdout.
  Holdout accuracy remains 58%; queue creation does not improve that metric.
  Local CSVs remain outside Git; code/config/instructions are suitable for review.

### Status and Recommendation Implementation - 2026-10-11

- Authorized scope: MVP steps 6 and 7, overlapping F003/T013-T014; current
  branch `feature/data-pipeline-handoff` retained. This work does not complete
  saved-model inference, independent quality gates or human acceptance.
- Enhanced existing `ml/src/scoring/status.py`: six stable statuses, Vietnamese
  explanations, hypothesis/limitation fields and evidence-linked rule actions.
  CSV boolean parsing is explicit; missing Model A predictions no longer fall
  back to baseline. Invalid peer/model/observation basis clears reference fields;
  feedback-only insufficiency preserves a valid reference.
- Price, image, video, description and review rules now run for products with
  sufficient evidence, including performing/difficult-to-sell statuses. Unknown
  video presence is not treated as absence. Video evidence uses all selected
  peers, not a verified high-performing subset. Every action includes evidence,
  a hypothesis and a validation step; no LLM is used.
- CLI `score --output-file` supports separate output paths and writes an adjacent
  `.summary.json`. Updated `docs/rules/data-contracts.md`, `ml/README.md` and
  [interpretation guide](ml/interpretation-guide.md).
- Real-data scoring was executed on 2026-10-11 using existing AISC 2026 peer
  features and Model A out-of-fold predictions from `j4f-20261002T013425Z`.
  No full-data model retraining or saved-bundle serving was performed. Outputs
  are ignored local `data/processed/product_scores.csv` and
  `product_scores.summary.json`; original source-checkout scores were preserved.
- Results: 41,576 products; performing well 18,384; untapped potential 5,998;
  difficult to sell 12,761; insufficient data 4,433. Both feedback/low-sales
  statuses have zero rows under current interval/review thresholds. All six
  branches are exercised in controlled tests; thresholds were not changed to
  populate statuses. 27,544 products received 40,716 recommendations.
- Breakdown of insufficiency: 3,246 low-similarity groups, 982 small peer groups,
  one invalid product and 204 feedback-only cases.
- Verification: `.venv/bin/python -B -m unittest discover -s ml/tests -v`
  passed 15 tests (11 scoring tests plus four existing tests). Real-output checks
  cover unique IDs, all status explanations, strict JSON and reason-specific
  reference null/retention behavior. `git diff --check` passed.
- Shared result evidence: [scoring summary](../ml/reports/metrics/scoring_summary.json).
  Taxonomy holdout remains 58%, below 85%; outputs are exploratory and require
  human review. Next: review representative recommendations and improve taxonomy
  before real API/DB integration. No task checklist, commit or push was completed.

### Python Environment Verification - 2026-10-11

- The contributor's test command used system Python 3.9 and failed to import
  `scipy`. The project requires Python >=3.11.
- Created the ignored local `.venv` with Miniconda Python 3.13.13 and installed
  the project's declared dependencies using `.venv/bin/python -m pip install -e .`.
  No source-code or dependency-declaration changes were required.
- Verification: `.venv/bin/python -m unittest discover -s ml/tests -v` passed
  all four tests, including the end-to-end pipeline on 72 synthetic products.
  These temporary test results do not replace the copied full-snapshot reports
  or establish saved-model compatibility with the new environment.
- Use `.venv/bin/python` directly, or run `source .venv/bin/activate` before
  Python commands. The joblib physical-core detection warning did not fail tests.
- F003 remains incomplete: the independent taxonomy gate, full-data validation,
  artifact compatibility and serving checks still apply.

### Data and Model Handoff - 2026-10-11

- Scope: F003 evidence handoff on `feature/data-pipeline-handoff`; no feature
  acceptance or task completion is claimed by copying prior results.
- Provenance: reports were copied from the local
  `/Users/nhule/Desktop/COMPETITION/AISC 2026` checkout. The recorded model run
  was generated on **2026-10-02 at 08:34:25 (Asia/Saigon)**, version
  `j4f-20261002T013425Z`. The handoff date is 2026-10-11; these are historical
  pipeline results, not a new run. Other metric files have no embedded run date.
- Cleaning: six CSVs, 41,603 raw rows and 41,576 clean products; 22 exact
  duplicates removed and 27 duplicated raw product IDs audited/resolved.
  One invalid zero-price row is excluded from model training (41,575 rows).
  `favourite_count` is excluded; `date_created` remains unverified metadata.
- Taxonomy: 59 observed product types; assignment coverage 100%, rule coverage
  90.98%, source-file fallback 9.02% (3,749 products). The 200-row development
  review reached 94.5%; the independent 300-row holdout reached **58%, below
  the required 85%**. The development score does not establish independent
  readiness. Preserve holdout labels and use separate development data for tuning.
- Peer review: all 250 pairs across 50 targets were reviewed; raw relevance
  was 77.6%. At the configured mean-similarity threshold of 0.10, 200 pairs
  across 40 targets were retained with 83.5% relevance. This is a thresholded
  audit result, not the overall relevance score.
- Model evaluation: scikit-learn histogram gradient boosting, two-part
  classification/regression, five seller-grouped folds across 3,806 sellers.

  | Model         | ROC-AUC | PR-AUC | RMSLE |
  | ------------- | ------- | ------ | ----- |
  | Peer baseline | 0.656   | 0.624  | 1.525 |
  | Model A       | 0.698   | 0.686  | 1.366 |
  | Model B       | 0.869   | 0.900  | 0.646 |

- Model A remains the primary flagging model. Model B adds rating/review
  signals that accumulate after sales and is comparison-only. Outputs provide
  snapshot decision support, not causal explanations or future-sales forecasts.
- Updated files: `ml/config/pipeline.yml`, `ml/config/taxonomy.yml`,
  `ml/src/cli.py`, `ml/src/evaluation/review_queues.py`, and
  `docs/manual-review-round-2.md`. The evaluator joins current taxonomy
  predictions to locked holdout IDs and reports raw/thresholded peer relevance.
- Evidence: [data quality](../ml/reports/metrics/data_quality_report.json),
  [taxonomy summary](../ml/reports/metrics/taxonomy_summary.json),
  [development review](../ml/reports/metrics/taxonomy_review_metrics.json),
  [independent/peer review](../ml/reports/metrics/review_queue_metrics.json),
  and [model metrics](../ml/reports/metrics/model_metrics.json).
- Verification in this documentation update: inspected copied JSON reports
  and checked documentation links/diff. No pipeline rerun, retraining or test
  execution was performed. Raw/processed CSVs, human review originals and the
  model binary remain in the source checkout and are not supplied by these reports.
- Next: improve taxonomy using new development labels; retain independent
  evaluation; share versioned data/model snapshots outside Git; verify this
  checkout's dependencies, tests and artifact compatibility before serving.
  F003 readiness and backend/model integration remain incomplete.

### Previous Frontend Handoff

- Follow-up scope: the user requested separate header/sidebar components and
  exactly four User screen files in one folder. Extracted
  `frontend/src/components/layout/header.tsx` and `sidebar.tsx`;
  `app-shell.tsx` composes them and retains demo role, drawer and notification state.
- User screens now live in `frontend/src/features/user/`: `overview.tsx`,
  `product-list.tsx`, `evidence-panel.tsx` and `suggestions-view.tsx`.
  Preserved existing descriptive names. Shared donut/product presentation and
  suggestion cards moved to `components/`; Admin no longer imports User screens
  for shared helpers. Updated imports, source map, structure rules and task paths.
- Refactor verification: `npm run lint` and `npm run build` passed; existing
  six Chromium tests passed again for role navigation, workflows and mobile behavior.
  No additional task was checked off by this structural refactor.
- Scope: implement only `frontend/` UI from the user's Stitch project Sellens
  Decision Support Platform. Read eight actor screens and the separate palette
  screen. Follow its pink/fuchsia/purple/blue gradient and pale violet surfaces.
- Routes: `/preview/user/{overview,products,analysis,suggestions}` and
  `/preview/admin/{overview,stores,monitor,configuration}`. Login at `/`,
  `/preview` or `/preview/login`. Four menu pages per actor.
- Public fixtures: `admin@sellens.demo` and `user@sellens.demo`, both with
  `Sellens123!`. These are demo-only strings. No real account was provisioned.
- Implemented search/filter/pagination, selected-product analysis, missing
  reference presentation, suggestion accept/reject/progress/Kanban, store
  add/select/suspend, failed-job logs, local config versions, JSON exports,
  responsive sidebar, keyboard navigation and mock notifications.
- Reusable shell/UI components, `src/features/` views and
  `src/lib/preview-fixtures.ts` separate synthetic content from future APIs.
  Local product images come from the Stitch references. Docs are in English;
  interface labels follow the Vietnamese designs.
- Verification from `frontend/`: `npm run lint` passed; `npm run build`
  passed; `npm run test:e2e` passed **6 Chromium tests**. Development server
  `npm run dev -- --port 3100` returned HTTP 200 for `/preview/login`.
  Desktop screenshots and mobile 390 px layout inspected. Test servers stopped.
- Local Node 25.2.1/npm 11.6.2 were used; compatibility with the preferred shared
  Node LTS baseline was not tested. Playwright 1.64.0 is pinned in the lockfile.
- Removed only an obsolete generated Next type validator referencing the
  deleted health route. Pre-existing backend changes/deletions and ML are
  preserved. No commit, push or merge.
- Mock role selection persists in `sessionStorage`; component edits reset on
  reload. No database, durable audit, API, model inference or server permission
  is supplied by these previews. Configuration controls do not change ML.
- Next: review the eight screens with Huy/Như, finish remaining preview states,
  choose the shared Node baseline and reconcile backend/model-service placement.
  Real auth, tenant guards and Neon/model integration retain their existing
  requirements and unchecked tasks.

## Team Ownership

Như: product/QA/human evaluation/reports/demo; Nhung: data science/ML;
Mai: cleaning/data engineering/database/web backend/FastAPI integration;
Huy: frontend/UX. See [ownership decision](decisions/0002-planning-scope-and-ownership.md).
Use [PROJECT_BACKLOG.md](PROJECT_BACKLOG.md) for task dependencies. Confirm
concurrent assignments through the team's coordination channel or a PR.

## Session Update Template

```text
Date / owner / AI agent:
Feature / task ID / branch:
Results and changed files:
Verification: commands, results, unverified items:
Task status: in progress / blocked / complete:
Open issues or dependencies:
Next step / receiving owner:
```
