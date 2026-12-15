import { test } from "node:test";
import { matchesMigration, migrationChecksum } from "../scripts/lib/migration-checksum";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword } from "../src/server/auth";
import {
  buildGoogleAuthUrl,
  completeGoogleCallback,
  getAuthProviders,
  setAuthFetchForTests,
  setGoogleUserLookupForTests,
} from "../src/server/auth-flows";
import {
  productSchema,
  registerRequestOtpSchema,
  otpVerifySchema,
  resetPasswordSchema,
  id,
  parse,
  pagination,
} from "../src/server/validation";
import { handle } from "../src/server/api";
import { ApiError } from "../src/server/errors";
import { sendOtpEmail } from "../src/server/mailer";

test("scrypt salts passwords and rejects incorrect credentials", async()=>{
 const first=await hashPassword("Test-password-42"),second=await hashPassword("Test-password-42");
 assert.notEqual(first,second);assert.equal(await verifyPassword("Test-password-42",first),true);
 assert.equal(await verifyPassword("different",first),false);assert.equal(await verifyPassword("test","not-a-hash"),false);
});
test("catalog validation rejects unknown fields, negative prices and invalid ratings",()=>{
 assert.throws(()=>parse(productSchema,{name:"Test",price:-1}));
 assert.throws(()=>parse(productSchema,{name:"Test",rating_average:5.1}));
 assert.throws(()=>parse(productSchema,{name:"Test",imported_by:"1"}));
 assert.throws(()=>parse(productSchema,{name:"Test",thumbnail_url:"javascript:alert(1)"}));
 assert.equal(parse(productSchema,{name:"Test",quantity_sold:null}).quantity_sold,null);
});
test("IDs and pagination are bounded",()=>{
 assert.throws(()=>parse(id,"9223372036854775808"),ApiError);assert.throws(()=>parse(id,"1 OR 1=1"),ApiError);
 assert.throws(()=>pagination(new URL("http://localhost/?limit=101")));
 assert.deepEqual(pagination(new URL("http://localhost/?page=2&limit=5")),{page:2,limit:5});
});
test("health, origin rejection and authentication responses require no mock database",async()=>{
 const health=await handle(new Request("http://localhost/api/v1/health"),["health"]);assert.equal(health.status,200);
 const denied=await handle(new Request("http://localhost/api/v1/products"),["products"]);assert.equal(denied.status,401);
 const cors=await handle(new Request("http://localhost/api/v1/health",{headers:{Origin:"https://forbidden.invalid"}}),["health"]);assert.equal(cors.status,403);
 assert.equal(JSON.stringify(await denied.json()).includes("password_hash"),false);
});

test("route matching preserves aliases, nested guards, 404 and 405 responses",async()=>{
 for(const path of ["products/1/analyses","analyses/1/actions","analysis-results/1/actions","actions/1/history","admin/accounts/1","accounts/1","workspace/notifications","admin/notifications"]){
   const response=await handle(new Request(`http://localhost/api/v1/${path}`),path.split("/"));
   assert.equal(response.status,401,`${path} must match a protected route`);
 }
 const mutation=await handle(new Request("http://localhost/api/v1/products",{method:"POST"}),["products"]);
 assert.equal(mutation.status,401);
 const wrongMethod=await handle(new Request("http://localhost/api/v1/health",{method:"POST"}),["health"]);
 assert.equal(wrongMethod.status,405);
 const extraPath=await handle(new Request("http://localhost/api/v1/health/extra"),["health","extra"]);
 assert.equal(extraPath.status,404);
 const unknown=await handle(new Request("http://localhost/api/v1/sql",{method:"POST"}),["sql"]);
 assert.equal(unknown.status,404);
});

test("self-registration, OTP and password reset schemas enforce input rules", () => {
  assert.throws(
    () =>
      parse(registerRequestOtpSchema, {
        full_name: "Shop A",
        store_name: "Cửa hàng A",
        email: "shop@example.com",
        password: "Password123",
        confirm_password: "Different123",
        confirm_info: true,
      }),
    ApiError,
  );
  assert.throws(
    () =>
      parse(otpVerifySchema, {
        email: "shop@example.com",
        otp: "12ab56",
      }),
    ApiError,
  );
  const validReset = parse(resetPasswordSchema, {
    email: "Shop@Example.com",
    otp: "042918",
    password: "NewPassword123",
    confirm_password: "NewPassword123",
  });
  assert.equal(validReset.email, "shop@example.com");
});

test("OTP refreshes Gmail authorization and sends an encoded email over HTTPS", async (t) => {
  const env = {
    GMAIL_API_CLIENT_ID: "test-client-id",
    GMAIL_API_CLIENT_SECRET: "test-client-secret",
    GMAIL_API_REFRESH_TOKEN: "test-refresh-token",
    GMAIL_API_FROM_EMAIL: "sender@example.com",
  };
  for (const [name, value] of Object.entries(env)) {
    const original = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (original === undefined) delete process.env[name];
      else process.env[name] = original;
    });
  }
  const responses = [
    Response.json({ access_token: "test-access-token" }),
    Response.json({ id: "test-message-id" }),
    new Response(null, { status: 400 }),
  ];
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    const response = responses.shift();
    assert.ok(response);
    return response;
  });

  assert.equal(getAuthProviders().smtp_enabled, true);
  const message = { to: "recipient@example.com", otp: "001234", purpose: "register" as const };
  await sendOtpEmail(message);

  const [[tokenUrl, tokenRequest], [sendUrl, sendRequest]] = fetchMock.mock.calls.map(call => call.arguments);
  assert.equal(tokenUrl, "https://oauth2.googleapis.com/token");
  assert.equal(tokenRequest?.method, "POST");
  assert.equal(String(tokenRequest?.body), "client_id=test-client-id&client_secret=test-client-secret&refresh_token=test-refresh-token&grant_type=refresh_token");
  assert.equal(sendUrl, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
  assert.equal(new Headers(sendRequest?.headers).get("authorization"), "Bearer test-access-token");
  const { raw } = JSON.parse(String(sendRequest?.body));
  const email = Buffer.from(raw, "base64url").toString("utf8");
  assert.ok(email.includes("From: Sellens DSS <sender@example.com>"));
  assert.ok(email.includes("To: recipient@example.com"));
  assert.match(email, /001234/);

  await assert.rejects(sendOtpEmail({ ...message, purpose: "reset_password" }), {
    code: "EMAIL_DELIVERY_FAILED",
  });
  assert.equal(fetchMock.mock.callCount(), 3);
});

test("OTP calls the configured Brevo HTTPS transport and reports delivery rejection", async (t) => {
  const originalKey = process.env.BREVO_API_KEY;
  const originalSender = process.env.BREVO_FROM_EMAIL;
  process.env.BREVO_API_KEY = "test-api-key";
  process.env.BREVO_FROM_EMAIL = "sender@example.com";
  t.after(() => {
    if (originalKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = originalKey;
    if (originalSender === undefined) delete process.env.BREVO_FROM_EMAIL;
    else process.env.BREVO_FROM_EMAIL = originalSender;
  });

  const statusCodes = [201, 429];
  const fetchMock = t.mock.method(globalThis, "fetch", async () =>
    new Response(null, { status: statusCodes.shift() }),
  );
  assert.equal(getAuthProviders().smtp_enabled, true);

  const message = {
    to: "recipient@example.com",
    otp: "001234",
    purpose: "reset_password" as const,
  };
  await sendOtpEmail(message);
  const [url, request] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, "https://api.brevo.com/v3/smtp/email");
  assert.equal(request?.method, "POST");
  assert.equal(new Headers(request?.headers).get("api-key"), "test-api-key");
  const body = JSON.parse(String(request?.body));
  assert.deepEqual(body.sender, { name: "Sellens DSS", email: "sender@example.com" });
  assert.deepEqual(body.to, [{ email: message.to }]);
  assert.match(body.textContent, /001234/);
  assert.match(body.htmlContent, /001234/);
  await assert.rejects(sendOtpEmail(message), { code: "EMAIL_DELIVERY_FAILED" });
});

test("auth providers and Google OAuth URL reject untrusted redirect origins without exposing secrets", async () => {
  const providersRes = await handle(
    new Request("http://localhost/api/v1/auth/providers"),
    ["auth", "providers"],
  );
  assert.equal(providersRes.status, 200);
  const body = (await providersRes.json()) as {
    data: { google_enabled: boolean; smtp_enabled: boolean };
  };
  assert.equal(typeof body.data.google_enabled, "boolean");
  assert.equal(typeof body.data.smtp_enabled, "boolean");

  const prevId = process.env.GOOGLE_CLIENT_ID;
  const prevSecret = process.env.CLIENT_SECRET;
  process.env.GOOGLE_CLIENT_ID = "unit-test-client-id";
  process.env.CLIENT_SECRET = "unit-test-client-secret";
  try {
    assert.equal(getAuthProviders().google_enabled, true);
    const { url } = buildGoogleAuthUrl(
      "register",
      "http://localhost:3000/api/auth/google/callback",
    );
    assert.equal(url.startsWith("https://accounts.google.com/o/oauth2/v2/auth?"), true);
    assert.equal(url.includes("unit-test-client-secret"), false);
    assert.throws(
      () =>
        buildGoogleAuthUrl(
          "login",
          "https://evil.example.com/api/auth/google/callback",
        ),
      ApiError,
    );
  } finally {
    if (prevId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = prevId;
    if (prevSecret === undefined) delete process.env.CLIENT_SECRET;
    else process.env.CLIENT_SECRET = prevSecret;
  }
});

test("Google quick login rejects unregistered Google accounts with 403 ACCOUNT_NOT_REGISTERED", async () => {
  const prevId = process.env.GOOGLE_CLIENT_ID;
  const prevSecret = process.env.CLIENT_SECRET;
  process.env.GOOGLE_CLIENT_ID = "unit-test-client-id";
  process.env.CLIENT_SECRET = "unit-test-client-secret";
  setAuthFetchForTests(async (input) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "google-at" }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        sub: "google-sub-unregistered",
        email: "newuser@gmail.com",
        email_verified: true,
        name: "New User",
      }),
      { status: 200 },
    );
  });
  setGoogleUserLookupForTests(async () => null);
  try {
    const { url } = buildGoogleAuthUrl(
      "login",
      "http://localhost:3000/api/auth/google/callback",
    );
    const state = new URL(url).searchParams.get("state")!;
    await assert.rejects(
      () =>
        completeGoogleCallback(
          "auth-code",
          state,
          "http://localhost:3000/api/auth/google/callback",
        ),
      (err: unknown) =>
        err instanceof ApiError &&
        err.status === 403 &&
        err.code === "ACCOUNT_NOT_REGISTERED",
    );

    setAuthFetchForTests(async () =>
      new Response(JSON.stringify({ error: "invalid_client" }), { status: 401 }),
    );
    await assert.rejects(
      () =>
        completeGoogleCallback(
          "auth-code",
          state,
          "http://localhost:3000/api/auth/google/callback",
        ),
      (err: unknown) =>
        err instanceof ApiError &&
        err.status === 401 &&
        err.code === "GOOGLE_AUTH_FAILED" &&
        err.message.includes("invalid_client") === false &&
        err.message.includes("GOOGLE_CLIENT_ID"),
    );
  } finally {
    setAuthFetchForTests(null);
    setGoogleUserLookupForTests(null);
    if (prevId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = prevId;
    if (prevSecret === undefined) delete process.env.CLIENT_SECRET;
    else process.env.CLIENT_SECRET = prevSecret;
  }
});

test("guest sign-in is opt-in and does not accept a browser-selected account", async () => {
  const previous = process.env.GUEST_USER_ID;
  try {
    for (const setting of ["", "invalid", "0", "9223372036854775808"]) {
      process.env.GUEST_USER_ID = setting;
      const providers = await handle(new Request("http://localhost/api/v1/auth/providers"), ["auth", "providers"]);
      assert.equal((await providers.json()).data.guest_enabled, false);
      const response = await handle(new Request("http://localhost/api/v1/auth/guest", {
        method: "POST", body: JSON.stringify({ user_id: "1" }),
      }), ["auth", "guest"]);
      assert.equal(response.status, 503);
      assert.equal((await response.json()).error.code, "GUEST_UNAVAILABLE");
    }
    process.env.GUEST_USER_ID = "42";
    const providers = await handle(new Request("http://localhost/api/v1/auth/providers"), ["auth", "providers"]);
    assert.equal((await providers.json()).data.guest_enabled, true);
  } finally {
    if (previous === undefined) delete process.env.GUEST_USER_ID;
    else process.env.GUEST_USER_ID = previous;
  }
});

test("migration checks allow uniform Git line endings and reject SQL edits", () => {
  const lf = "SELECT 1;\nSELECT 2;\n";
  const crlf = lf.replace(/\n/g, "\r\n");
  for (const stored of [lf, crlf]) {
    const checksum = migrationChecksum(stored);
    assert.ok(matchesMigration(lf, checksum));
    assert.ok(matchesMigration(crlf, checksum));
    assert.equal(matchesMigration(lf.replace("2", "3"), checksum), false);
    assert.equal(matchesMigration(lf.trimEnd(), checksum), false);
    assert.equal(matchesMigration(lf.replace("\n", "\r\n"), checksum), false);
  }
});
