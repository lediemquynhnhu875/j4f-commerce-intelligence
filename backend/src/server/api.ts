import { randomUUID } from "node:crypto";
import { allowedOrigins } from "./config";
import { guestRequest, pool } from "./request-db";
import { ApiError, missing } from "./errors";
import {
  authenticate,
  accountDto,
  login,
  guestUserId,
  loginGuest,
  tokenHash,
  type Account,
} from "./auth";
import * as authFlows from "./auth-flows";
import {
  parse,
  body,
  pagination,
  id,
  nonempty,
  productSchema,
  categorySchema,
  accountSchema,
  loginSchema,
  registerRequestOtpSchema,
  otpVerifySchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  googleCallbackSchema,
  analysisSchema,
  actionSchema,
  actionCardFilters,
  actionPatchSchema,
  productFilterSchema,
  adminListSearch,
  storeListSort,
  accountListStatus,
  adminSummaryView,
  isoDate,
} from "./validation";
import * as stores from "./services/stores";
import * as workspace from "./services/workspace";
import { catalogPage, catalogQuerySchema } from "./services/catalog-page";
import * as catalog from "./services/catalog";
import * as analyses from "./services/analyses";
import * as actions from "./services/actions";
import { previewImport, commitImport } from "./services/imports";
import { runProductAnalysis } from "./services/live-analysis";
import { systemSummary } from "./services/admin-summary";
import { storeOverview } from "./services/overview";
import { ask, askSchema } from "./services/assistant";
import {
  adminNotifications as loadAdminNotifications,
  workspaceNotifications as loadWorkspaceNotifications,
} from "./services/notifications";

type Outcome = { body: unknown; status?: number };
type Context = {
  request: Request;
  url: URL;
  params: Record<string, string>;
  actor?: Account;
};
type Handler = (context: Context) => Promise<Outcome>;
type Route = { access: "public" | "user" | "admin"; handler: Handler };

function publicRoute(handler: Handler): Route {
  return { access: "public", handler };
}
function userRoute(handler: Handler): Route {
  return { access: "user", handler };
}
function adminRoute(handler: Handler): Route {
  return { access: "admin", handler };
}

// Read each endpoint as: HTTP method + URL -> access guard + named handler.
export const routes: Record<string, Route> = {
  "GET /api/v1/admin/summary": adminRoute(getSystemSummary),
  "GET /api/v1/admin/notifications": adminRoute(async () => ({
    body: { data: await loadAdminNotifications() },
  })),
  "POST /api/v1/products/import/preview": userRoute(async ({ request, actor }) => ({ body: { data: await previewImport((await body(request)).items, actor!) } })),
  "GET /api/v1/health": publicRoute(health),
  "GET /api/v1/ready": publicRoute(readiness),
  "POST /api/v1/auth/login": publicRoute(loginAccount),
  "POST /api/v1/auth/guest": publicRoute(async () => ({
    body: { data: await loginGuest() },
  })),
  "GET /api/v1/auth/providers": publicRoute(authProviders),
  "GET /api/v1/auth/google/url": publicRoute(googleAuthUrl),
  "POST /api/v1/auth/google/callback": publicRoute(googleAuthCallback),
  "GET /api/v1/auth/google/prefill": publicRoute(googleAuthPrefill),
  "POST /api/v1/auth/register/request-otp": publicRoute(registerRequestOtp),
  "POST /api/v1/auth/register/verify-otp": publicRoute(registerVerifyOtp),
  "POST /api/v1/auth/password/forgot": publicRoute(forgotPasswordOtp),
  "POST /api/v1/auth/password/verify-otp": publicRoute(forgotPasswordVerifyOtp),
  "POST /api/v1/auth/password/reset": publicRoute(resetPassword),
  "GET /api/v1/auth/me": userRoute(currentAccount),
  "GET /api/v1/auth/guest-revision": userRoute(async ({ actor }) => {
    if (!actor?.is_guest) throw new ApiError(403, "FORBIDDEN", "Guest access required");
    return { body: { data: { revision: actor.guest_revision } } };
  }),
  "POST /api/v1/auth/logout": userRoute(logoutAccount),

  "GET /api/v1/stores": userRoute(listStores),
  "GET /api/v1/stores/me": userRoute(myStore),
  "GET /api/v1/stores/me/summary": userRoute(legacyStoreOverview),
  "GET /api/v1/workspace/summary": userRoute(workspaceSummary),
  "GET /api/v1/workspace/overview": userRoute(async ({ actor }) => ({ body: { data: await storeOverview(actor!) } })),
  "POST /api/v1/workspace/assistant": userRoute(async ({ request, actor }) => ({
    body: { data: await ask(actor!, parse(askSchema, await body(request))) },
  })),
  "GET /api/v1/workspace/notifications": userRoute(async ({ actor }) => ({
    body: { data: await loadWorkspaceNotifications(actor!) },
  })),
  "GET /api/v1/analysis-workspace": userRoute(analysisWorkspace),
  "GET /api/v1/products": userRoute(listProducts),
  "GET /api/v1/products/:id/analyses/:analysisId": userRoute(productAnalysis),
  "POST /api/v1/products/import": userRoute(importProducts),
  "GET /api/v1/products/catalog": userRoute(pagedCatalog),
  "GET /api/v1/products/options": userRoute(productOptions),
  "GET /api/v1/products/:id": userRoute(getProduct),
  "POST /api/v1/products": userRoute(createProduct),
  "PATCH /api/v1/products/:id": userRoute(updateProduct),
  "DELETE /api/v1/products/:id": userRoute(deleteProduct),
  "GET /api/v1/products/:id/analyses": userRoute(listProductAnalyses),
  "POST /api/v1/products/:id/analyses": userRoute(analyzeProduct),

  "GET /api/v1/categories": userRoute(listCategories),
  "GET /api/v1/categories/:id": userRoute(getCategory),
  "POST /api/v1/categories": adminRoute(createCategory),
  "PATCH /api/v1/categories/:id": adminRoute(updateCategory),
  "DELETE /api/v1/categories/:id": adminRoute(deleteCategory),

  "GET /api/v1/analyses": userRoute(listAnalyses),
  "GET /api/v1/analyses/options": userRoute(analysisOptions),
  "GET /api/v1/analyses/workspace": userRoute(legacyAnalysisWorkspace),
  "GET /api/v1/analyses/:id": userRoute(getAnalysis),
  "POST /api/v1/analyses": adminRoute(createAnalysis),
  "GET /api/v1/analyses/:id/actions": userRoute(listAnalysisActions),
  "GET /api/v1/analysis-results": userRoute(listAnalyses),
  "GET /api/v1/analysis-results/:id": userRoute(getAnalysis),
  "POST /api/v1/analysis-results": adminRoute(createAnalysis),
  "GET /api/v1/analysis-results/:id/actions": userRoute(listAnalysisActions),

  "GET /api/v1/actions": userRoute(listActions),
  "GET /api/v1/actions/workspace": userRoute(workspaceActions),
  "GET /api/v1/actions/:id": userRoute(getAction),
  "POST /api/v1/actions": userRoute(createAction),
  "PATCH /api/v1/actions/:id": userRoute(updateAction),
  "GET /api/v1/actions/:id/history": userRoute(listActionHistory),

  "GET /api/v1/accounts": adminRoute(listAccounts),
  "GET /api/v1/accounts/:id": adminRoute(getAccount),
  "POST /api/v1/accounts": adminRoute(createAccount),
  "PATCH /api/v1/accounts/:id": adminRoute(updateAccount),
  "DELETE /api/v1/accounts/:id": adminRoute(suspendAccount),
  "GET /api/v1/admin/accounts": adminRoute(listAccounts),
  "GET /api/v1/admin/accounts/:id": adminRoute(getAccount),
  "POST /api/v1/admin/accounts": adminRoute(createAccount),
  "PATCH /api/v1/admin/accounts/:id": adminRoute(updateAccount),
  "DELETE /api/v1/admin/accounts/:id": adminRoute(suspendAccount),
};

// Endpoint handlers: HTTP input/output only; business logic remains in services.
async function legacyStoreOverview({actor}:Context):Promise<Outcome>{
 return {body:await workspace.workspaceRead(db=>workspace.readOverview(db,actor!))};
}
async function productOptions({actor,url}:Context):Promise<Outcome>{
 const query=parse(workspace.choiceQuery,Object.fromEntries(url.searchParams));
 return {body:await workspace.workspaceRead(db=>workspace.readChoices(db,actor!,query,"products"))};
}
async function analysisOptions({actor,url}:Context):Promise<Outcome>{
 const query=parse(workspace.choiceQuery,Object.fromEntries(url.searchParams));
 return {body:await workspace.workspaceRead(db=>workspace.readChoices(db,actor!,query,"analyses"))};
}
async function legacyAnalysisWorkspace({actor,url}:Context):Promise<Outcome>{
 const query=parse(workspace.detailQuery,Object.fromEntries(url.searchParams));
 return {body:await workspace.workspaceRead(db=>workspace.readDetail(db,actor!,query))};
}
async function workspaceActions({actor,url}:Context):Promise<Outcome>{
 const query=parse(workspace.workQuery,Object.fromEntries(url.searchParams));
 return {body:await workspace.workspaceRead(db=>workspace.readWorkPage(db,actor!,query))};
}
async function pagedCatalog({ url, actor }: Context): Promise<Outcome> {
  const query = parse(catalogQuerySchema, Object.fromEntries(url.searchParams));
  return { body: await catalogPage(actor!, query) };
}

async function getSystemSummary({ url }: Context): Promise<Outcome> {
  const view = parse(adminSummaryView, url.searchParams.get("view") ?? undefined);
  return { body: { data: await systemSummary(view) } };
}
async function listStores({actor,url}:Context):Promise<Outcome> {
  const {page,limit}=pagination(url);
  const search = actor!.role === "admin"
    ? parse(adminListSearch, url.searchParams.get("search") ?? "") : "";
  const sort = actor!.role === "admin"
    ? parse(storeListSort, url.searchParams.get("sort") ?? undefined) : undefined;
  return { body: await stores.listStores(actor!, page, limit, search, sort) };
}
async function myStore({actor}:Context):Promise<Outcome> {
  return {body:{data:await stores.ownStore(actor!)}};
}
async function health(): Promise<Outcome> {
  return { body: { status: "ok" } };
}
async function readiness(): Promise<Outcome> {
  try {
    await pool().query("SELECT 1");
    return { body: { status: "ready", database: "connected" } };
  } catch {
    throw new ApiError(503, "NOT_READY", "Database unavailable");
  }
}
async function loginAccount({ request }: Context): Promise<Outcome> {
  const input = parse(loginSchema, await body(request));
  return { body: { data: await login(input.email, input.password) } };
}
async function authProviders(): Promise<Outcome> {
  return { body: { data: { ...authFlows.getAuthProviders(), guest_enabled: Boolean(guestUserId()) } } };
}
async function googleAuthUrl({ url }: Context): Promise<Outcome> {
  const mode = url.searchParams.get("mode") === "register" ? "register" : "login";
  const redirectUri = url.searchParams.get("redirect_uri") ?? "";
  return { body: { data: authFlows.buildGoogleAuthUrl(mode, redirectUri) } };
}
async function googleAuthCallback({ request }: Context): Promise<Outcome> {
  const input = parse(googleCallbackSchema, await body(request));
  return {
    body: {
      data: await authFlows.completeGoogleCallback(
        input.code,
        input.state,
        input.redirect_uri,
      ),
    },
  };
}
async function googleAuthPrefill({ url }: Context): Promise<Outcome> {
  const token = url.searchParams.get("token") ?? "";
  if (!/^[a-f0-9]{64}$/i.test(token)) {
    throw new ApiError(422, "VALIDATION_ERROR", "Token đồng bộ Google không hợp lệ.");
  }
  return { body: { data: await authFlows.readGooglePrefill(token) } };
}
async function registerRequestOtp({ request }: Context): Promise<Outcome> {
  const input = parse(registerRequestOtpSchema, await body(request));
  return { body: { data: await authFlows.requestRegisterOtp(input) } };
}
async function registerVerifyOtp({ request }: Context): Promise<Outcome> {
  const input = parse(otpVerifySchema, await body(request));
  return { body: { data: await authFlows.verifyRegisterOtp(input) }, status: 201 };
}
async function forgotPasswordOtp({ request }: Context): Promise<Outcome> {
  const input = parse(forgotPasswordSchema, await body(request));
  return { body: { data: await authFlows.requestPasswordResetOtp(input.email) } };
}
async function forgotPasswordVerifyOtp({ request }: Context): Promise<Outcome> {
  const input = parse(otpVerifySchema, await body(request));
  return {
    body: {
      data: await authFlows.verifyPasswordResetOtp(input.email, input.otp),
    },
  };
}
async function resetPassword({ request }: Context): Promise<Outcome> {
  const input = parse(resetPasswordSchema, await body(request));
  return { body: { data: await authFlows.resetPasswordWithOtp(input) } };
}
async function currentAccount({ actor }: Context): Promise<Outcome> {
  return { body: { data: accountDto(actor!) } };
}
async function logoutAccount({ request }: Context): Promise<Outcome> {
  await pool().query("DELETE FROM sellens_sessions WHERE token_hash=$1", [
    tokenHash(request.headers.get("authorization")!.slice(7)),
  ]);
  return { body: { data: { logged_out: true } } };
}
async function listProducts({ url, actor }: Context): Promise<Outcome> {
  const { page, limit } = pagination(url);

  const rawParams = {
    search: url.searchParams.get("search") ?? undefined,
    view: url.searchParams.get("view") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
    sort: url.searchParams.get("sort") ?? undefined,
    concluded_only: url.searchParams.get("concluded_only") ?? undefined,
    archived: url.searchParams.get("archived") ?? undefined,
    category_id: url.searchParams.get("category_id") ?? undefined,
    min_price: url.searchParams.get("min_price") ?? undefined,
    max_price: url.searchParams.get("max_price") ?? undefined,
    min_sold: url.searchParams.get("min_sold") ?? undefined,
    min_rating: url.searchParams.get("min_rating") ?? undefined,
  };

  const filters = parse(productFilterSchema, rawParams);

  const baseFilters = {
    search: filters.search,
    categoryId: filters.category_id,
    minPrice: filters.min_price,
    maxPrice: filters.max_price,
    minSold: filters.min_sold,
    minRating: filters.min_rating,
    archivedOnly: filters.archived === "true",
  };
  if (filters.view === "catalog") {
    return { body: await catalog.listCatalog(page, limit, {
      ...baseFilters,
      status: filters.status,
      sort: filters.sort,
      concludedOnly: filters.concluded_only === "true",
    }, actor!) };
  }
  return { body: await catalog.listProducts(page, limit, baseFilters, actor!) };
}
async function workspaceSummary({ actor }: Context): Promise<Outcome> {
  return { body: { data: await stores.workspaceSummary(actor!) } };
}
async function analysisWorkspace({ url, actor }: Context): Promise<Outcome> {
  const from = parse(isoDate, url.searchParams.get("from"));
  const to = parse(isoDate, url.searchParams.get("to"));
  if (from > to) throw new ApiError(422, "VALIDATION_ERROR", "Invalid analysis date range");
  return { body: { data: await analyses.analysisWorkspace(
    actor!, optionalFilter(url, "product_id"), optionalFilter(url, "analysis_id"), from, to,
  ) } };
}
async function productAnalysis({ params, actor }: Context): Promise<Outcome> {
  return { body: { data: await analyses.productAnalysis(actor!, params.id, parse(id, params.analysisId)) } };
}
async function getProduct({ params }: Context): Promise<Outcome> {
  return { body: { data: await catalog.getRecord("products", params.id) } };
}
async function createProduct({ request, actor }: Context): Promise<Outcome> {
  return {
    body: {
      data: await catalog.createProduct(
        parse(productSchema, await body(request)),
        actor!,
      ),
    },
    status: 201,
  };
}

async function importProducts({ request, actor }: Context): Promise<Outcome> {
  const payload = await body(request);
  const items = Array.isArray(payload)
    ? payload
    : (payload as { items: unknown[] })?.items;
  return {
    body: {
      data: await commitImport(
        items as Array<Record<string, unknown>>,
        actor!,
      ),
    },
    status: 201,
  };
}

async function updateProduct({ request, params, actor }: Context): Promise<Outcome> {
  await stores.ownStore(actor!);
  const fields = parse(productSchema.partial(), await body(request));
  nonempty(fields);
  return {
    body: { data: await catalog.update(pool(), "products", params.id, fields) },
  };
}
async function deleteProduct({ params, actor }: Context): Promise<Outcome> {
  return { body: { data: await catalog.archiveProduct(actor!, params.id) } };
}
async function analyzeProduct({ request, params, actor }: Context): Promise<Outcome> {
  const key = request.headers.get("idempotency-key");
  if (!key || key.length > 200 || !/^[!-~]+$/.test(key))
    throw new ApiError(422, "ANALYSIS_KEY_REQUIRED", "Cần gửi mã yêu cầu phân tích hợp lệ.");
  // Dispatch already authenticated this bearer before checking store ownership.
  const token = request.headers.get("authorization")!.slice("Bearer ".length);
  const data = await runProductAnalysis(actor!, params.id, key, token);
  return { status: data.reused ? 200 : 201, body: { data } };
}

async function listProductAnalyses({ url, params, actor }: Context): Promise<Outcome> {
  await catalog.getRecord("products", params.id);
  const { page, limit } = pagination(url);
  return { body: await analyses.listAnalyses(page, limit, params.id, actor!) };
}
async function listCategories({ url, actor }: Context): Promise<Outcome> {
  const { page, limit } = pagination(url);
  return { body: await catalog.listStoreCategories(actor!, page, limit) };
}
async function getCategory({ params }: Context): Promise<Outcome> {
  return { body: { data: await catalog.getRecord("categories", params.id) } };
}
async function createCategory({ request }: Context): Promise<Outcome> {
  return {
    body: {
      data: await catalog.createCategory(
        parse(categorySchema, await body(request)),
      ),
    },
    status: 201,
  };
}
async function updateCategory({ request, params }: Context): Promise<Outcome> {
  const fields = parse(categorySchema.partial(), await body(request));
  nonempty(fields);
  return { body: { data: await catalog.patchCategory(params.id, fields) } };
}
async function deleteCategory({ params }: Context): Promise<Outcome> {
  return {
    body: { data: await catalog.deleteRecord("categories", params.id) },
  };
}
function optionalFilter(url: URL, field: string) {
  const value = url.searchParams.get(field) ?? undefined;
  return value ? parse(id, value) : undefined;
}
async function listAnalyses({ url, actor }: Context): Promise<Outcome> {
  const { page, limit } = pagination(url);
  if (url.searchParams.get("view") === "picker") {
    const { search } = parse(actionCardFilters, { search: url.searchParams.get("search") ?? undefined });
    return { body: await analyses.listAnalysisChoices(page, limit, search ?? "", actor!) };
  }
  return {
    body: await analyses.listAnalyses(
      page,
      limit,
      optionalFilter(url, "product_id"), actor!,
    ),
  };
}
async function getAnalysis({ params }: Context): Promise<Outcome> {
  return { body: { data: await analyses.getAnalysis(params.id) } };
}
async function createAnalysis({ request, actor }: Context): Promise<Outcome> {
  return {
    body: {
      data: await analyses.createAnalysis(
        parse(analysisSchema, await body(request)),
        actor!,
      ),
    },
    status: 201,
  };
}
async function listAnalysisActions({ url, params, actor }: Context): Promise<Outcome> {
  await analyses.getAnalysis(params.id);
  const { page, limit } = pagination(url);
  return { body: await actions.listActions(page, limit, params.id, actor!) };
}
async function listActions({ url, actor }: Context): Promise<Outcome> {
  const { page, limit } = pagination(url);
  if (url.searchParams.get("view") === "cards") {
    const filters = parse(actionCardFilters, {
      analysis_id: url.searchParams.get("analysis_id") ?? undefined,
      type: url.searchParams.get("type") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      search: url.searchParams.get("search") ?? undefined,
    });
    return { body: await actions.listActionCards(page, limit, filters, actor!) };
  }
  return {
    body: await actions.listActions(
      page,
      limit,
      optionalFilter(url, "analysis_id"), actor!,
    ),
  };
}
async function getAction({ params }: Context): Promise<Outcome> {
  return { body: { data: await actions.getAction(params.id) } };
}
async function createAction({ request, actor }: Context): Promise<Outcome> {
  return {
    body: {
      data: await actions.createAction(
        parse(actionSchema, await body(request)),
        actor!,
      ),
    },
    status: 201,
  };
}
async function updateAction({
  request,
  params,
  actor,
}: Context): Promise<Outcome> {
  return {
    body: {
      data: await actions.patchAction(
        params.id,
        parse(actionPatchSchema, await body(request)),
        actor!,
      ),
    },
  };
}
async function listActionHistory({ url, params }: Context): Promise<Outcome> {
  const { page, limit } = pagination(url);
  return { body: await actions.history(params.id, page, limit) };
}
async function listAccounts({ url }: Context): Promise<Outcome> {
  const { page, limit } = pagination(url);
  const search = parse(adminListSearch, url.searchParams.get("search") ?? "");
  const status = parse(accountListStatus, url.searchParams.get("status") ?? undefined);
  return { body: await catalog.listAccounts(page, limit, search, status ? status === "active" : null) };
}
async function getAccount({ params }: Context): Promise<Outcome> {
  return { body: { data: await catalog.getRecord("users", params.id) } };
}
async function createAccount({ request }: Context): Promise<Outcome> {
  return {
    body: {
      data: await catalog.createAccount(
        parse(accountSchema, await body(request)),
      ),
    },
    status: 201,
  };
}
async function updateAccount({ request, params }: Context): Promise<Outcome> {
  const fields = parse(accountSchema.partial(), await body(request));
  nonempty(fields);
  return { body: { data: await catalog.patchAccount(params.id, fields) } };
}
async function suspendAccount({ params }: Context): Promise<Outcome> {
  return {
    body: { data: await catalog.patchAccount(params.id, { is_active: false }) },
  };
}

function matchPath(
  pattern: string,
  path: string[],
): Record<string, string> | undefined {
  const segments = pattern.slice("/api/v1/".length).split("/");
  if (segments.length !== path.length) return undefined;
  const params: Record<string, string> = {};
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    if (segment.startsWith(":")) params[segment.slice(1)] = path[index];
    else if (segment !== path[index]) return undefined;
  }
  return params;
}
async function dispatch(request: Request, path: string[]): Promise<Outcome> {
  const matches = Object.entries(routes).flatMap(([endpoint, route]) => {
    const [method, pattern] = endpoint.split(" ");
    const params = matchPath(pattern, path);
    return params ? [{ method, route, params }] : [];
  });
  if (!matches.length) missing();
  const selected = matches.find((match) => match.method === request.method);
  const fallback = matches[0];
  // Unsupported mutations still enforce the same account/admin boundary before 405.
  const access =
    selected?.route.access ??
    (fallback.route.access === "public"
      ? "public"
      : [
            "products",
            "categories",
            "analyses",
            "analysis-results",
            "accounts",
            "admin",
          ].includes(path[0]) && request.method !== "GET"
        ? "admin"
        : fallback.route.access);
  const actor =
    access === "public"
      ? undefined
      : await authenticate(request, access === "admin");
  if (actor?.role === "admin" && ["products", "categories", "analyses", "analysis-results", "actions", "workspace", "analysis-workspace"].includes(path[0]))
    throw new ApiError(403, "STORE_DATA_PRIVATE", "Dữ liệu chi tiết thuộc quyền truy cập của chủ cửa hàng.");
  const run = async () => {
    const params = selected?.params ?? fallback.params;
    if (params.id) parse(id, params.id);
    if (actor && params.id) {
      const resource=path[0] === "analysis-results" ? "analyses" : path[0];
      if (["products","categories","analyses","actions"].includes(resource))
        await stores.assertRecord(actor,resource as "products"|"categories"|"analyses"|"actions",params.id);
    }
    if (!selected)
      throw new ApiError(
        405,
        "METHOD_NOT_ALLOWED",
        "Method not allowed for this resource",
      );
    return selected.route.handler({
      request,
      url: new URL(request.url),
      params,
      actor,
    });
  };
  if (actor?.is_guest && path[0] !== "auth")
    return guestRequest(actor.id, selected?.route.handler === analyzeProduct, run);
  return run();
}
export async function handle(request: Request, path: string[]) {
  const requestId = randomUUID();
  const origin = request.headers.get("origin");
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
    "X-Request-Id": requestId,
    Vary: "Origin",
    "X-Content-Type-Options": "nosniff",
  };
  try {
    if (origin) {
      if (!allowedOrigins().includes(origin))
        throw new ApiError(403, "ORIGIN_DENIED", "Origin is not allowed");
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Allow-Methods"] = "GET,POST,PATCH,DELETE,OPTIONS";
      headers["Access-Control-Allow-Headers"] = "Authorization,Content-Type,Idempotency-Key";
    }
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers });
    const result = await dispatch(request, path);
    return Response.json(result.body, {
      status: result.status ?? 200,
      headers,
    });
  } catch (error) {
    let safe: ApiError;
    const dbCode = (error as { code?: string })?.code;
    if (error instanceof ApiError) safe = error;
    else if (dbCode === "23505")
      safe = new ApiError(
        409,
        "CONFLICT",
        "A record with that unique value already exists",
      );
    else if (dbCode === "23503" || dbCode === "23001")
      safe = new ApiError(
        409,
        "RELATION_CONFLICT",
        "Related record is missing or still referenced",
      );
    else if (["23514", "22003", "22001", "22P02"].includes(dbCode ?? ""))
      safe = new ApiError(
        422,
        "VALIDATION_ERROR",
        "Input violates a data constraint",
      );
    else {
      console.error(`Request ${requestId} failed`);
      safe = new ApiError(500, "INTERNAL_ERROR", "Unable to complete request");
    }
    return Response.json(
      {
        error: {
          code: safe.code,
          message: safe.message,
          ...(safe.details ? { details: safe.details } : {}),
          request_id: requestId,
        },
      },
      { status: safe.status, headers },
    );
  }
}
