# Sellens frontend

Current ownership: each User has one store. The header uses `/stores` data;
User1 sees J4F store's catalog, User2 sees empty catalog/analyses/suggestions.
Admin store view shows persisted owners and product counts. See the
[store contract](../specs/store-ownership.md).


Next.js / React / TypeScript connected to the separate PostgreSQL-backed API.
All demo/preview pages and mock authentication have been removed. See
[current Spec Kit scope](../specs/release-scope.md).

## Run

```powershell
npm ci
npm run dev -- --port 3000
```

Set server-only BACKEND_API_URL to the backend URL including /api/v1 (default:
http://127.0.0.1:3001/api/v1). For deployment, set FRONTEND_ORIGIN to the exact
public HTTPS origin. Never expose DATABASE_URL or tokens to browser environment
variables. Sessions use the existing HttpOnly cookie proxy at /api/backend/*.

## Pages

- Login at / and /login uses real backend accounts. When the backend advertises
  guest_enabled, the guest button opens one shared shop via the HttpOnly
  cookie proxy. Each visitor gets a one-hour session with seller tools including
  live analysis. Changes remain visible after logout. Visible guest pages check
  for updates every ten seconds outside editing. Apply backend migrations
  through 011 and configure GUEST_USER_ID only on the backend.
- User: /user/overview, /user/products, /user/analysis, /user/suggestions.
- Admin: /admin/overview, /admin/stores, /admin/accounts, /admin/monitor,
  and /admin/configuration.
- /preview/*, /admin/products and /admin/categories return 404.
- Store ownership is enforced by the API. System configuration is read-only.
  Product imports use the signed-in User's store. The Analysis screen can request
  a new saved result through the backend when FastAPI is configured.

The Next.js route `src/app/[role]/[page]/page.tsx` maps public URLs to screens:

- `src/page/user/` contains `overview.tsx`, `product.tsx`, `analysis.tsx`
  and `suggestion.tsx`. The product and suggestion files map to the existing
  plural URLs `/user/products` and `/user/suggestions`.
- `src/page/admin/` contains `overview.tsx`, `stores.tsx`, `accounts.tsx`,
  `monitor.tsx` and `configuration.tsx`.
- `src/app/[role]/layout.tsx` keeps the session check, header and sidebar
  mounted across pages of the same role. `src/page/auth.tsx` verifies the
  active account and role before showing the workspace on initial entry.
  The backend authorizes every protected request independently.
- `src/lib/use-live-session.ts` rechecks the session in the background on
  focus or tab visibility. A protected 401 or a logout clears the workspace.
  Login and logout send change signals across tabs without sharing tokens.
  Account, role and guest-mode changes reset workspace state, including chat.
- `src/components/layout/workspace-layout.tsx` renders the page heading and
  actions. Pages load their own data and use `workspace-skeleton.tsx` for
  pending content. `src/lib/workspace-pages.ts` holds labels and route slugs.

## Checks

```powershell
npm run lint
npx tsc --noEmit
npm run build
npm run test:e2e
```

Release smoke tests use isolated API fixtures without credentials or database
writes. Existing connected integration checks use playwright.connected.config.ts
and require their documented backend/environment configuration. Historical
verification reports describe prior UI versions, including removed previews.
