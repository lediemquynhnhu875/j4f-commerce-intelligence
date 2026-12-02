import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { allowedOrigins } from "./config";
import { pool, transaction } from "./db";
import { ApiError } from "./errors";
import { accountDto, hashPassword, tokenHash } from "./auth";
import { isOtpEmailConfigured, sendOtpEmail, type OtpEmailPurpose } from "./mailer";

type FetchLike = typeof fetch;
type GoogleUserRow = {
  id: string;
  full_name: string;
  email: string;
  role: "admin" | "reviewer";
  is_active: boolean;
  google_sub: string | null;
  email_verified_at: string | null;
};
let fetchImpl: FetchLike = fetch;
let userLookupImpl:
  | ((googleSub: string, email: string) => Promise<GoogleUserRow | null>)
  | null = null;

export function setAuthFetchForTests(customFetch: FetchLike | null) {
  fetchImpl = customFetch ?? fetch;
}

export function setGoogleUserLookupForTests(
  lookup: ((googleSub: string, email: string) => Promise<GoogleUserRow | null>) | null,
) {
  userLookupImpl = lookup;
}

function cleanEnvValue(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function resolveGoogleConfig() {
  const clientId =
    cleanEnvValue(process.env.GOOGLE_CLIENT_ID) ||
    cleanEnvValue(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) ||
    cleanEnvValue(process.env.CLIENT_ID);
  const clientSecret =
    cleanEnvValue(process.env.GOOGLE_CLIENT_SECRET) ||
    cleanEnvValue(process.env.CLIENT_SECRET);
  return { clientId, clientSecret };
}

export function getAuthProviders() {
  const { clientId, clientSecret } = resolveGoogleConfig();
  return {
    google_enabled: Boolean(clientId && clientSecret),
    smtp_enabled: isOtpEmailConfigured(),
  };
}

function hmacSecret(): string {
  const { clientSecret } = resolveGoogleConfig();
  return (
    process.env.AUTH_OTP_SECRET?.trim() ||
    clientSecret ||
    process.env.DATABASE_URL?.trim() ||
    "sellens-local-auth-secret"
  );
}

function signValue(payload: string): string {
  return createHmac("sha256", hmacSecret()).update(payload).digest("base64url");
}

function hashOtp(purpose: OtpEmailPurpose, email: string, otp: string): string {
  return createHmac("sha256", hmacSecret())
    .update(`${purpose}:${email.toLowerCase()}:${otp}`)
    .digest("hex");
}

function constantTimeEqualsHex(a: string, b: string): boolean {
  if (a.length !== b.length || !/^[a-f0-9]+$/i.test(a) || !/^[a-f0-9]+$/i.test(b)) {
    return false;
  }
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

function assertAllowedRedirectUri(redirectUri: string) {
  let parsed: URL;
  try {
    parsed = new URL(redirectUri);
  } catch {
    throw new ApiError(422, "VALIDATION_ERROR", "Redirect URI không hợp lệ.");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new ApiError(422, "VALIDATION_ERROR", "Redirect URI không hợp lệ.");
  }
  const hostOk = ["localhost", "127.0.0.1"].includes(parsed.hostname);
  const originAllowed = allowedOrigins().includes(parsed.origin);
  const explicitOrigin = process.env.FRONTEND_ORIGIN?.trim();
  const matchesFrontendOrigin = explicitOrigin
    ? (() => {
        try {
          return new URL(explicitOrigin).origin === parsed.origin;
        } catch {
          return false;
        }
      })()
    : false;
  if (!hostOk && !originAllowed && !matchesFrontendOrigin) {
    throw new ApiError(
      403,
      "ORIGIN_DENIED",
      "Redirect URI không nằm trong danh sách tên miền cho phép.",
    );
  }
  return parsed.toString();
}

export function buildGoogleAuthUrl(
  mode: "login" | "register",
  redirectUri: string,
) {
  const { clientId, clientSecret } = resolveGoogleConfig();
  if (!clientId || !clientSecret) {
    throw new ApiError(
      503,
      "GOOGLE_NOT_CONFIGURED",
      "Chưa cấu hình GOOGLE_CLIENT_ID hoặc CLIENT_SECRET trong .env.",
    );
  }
  const safeRedirect = assertAllowedRedirectUri(redirectUri);
  const encoded = Buffer.from(
    JSON.stringify({
      mode,
      redirectUri: safeRedirect,
      nonce: randomBytes(16).toString("hex"),
      iat: Date.now(),
    }),
    "utf8",
  ).toString("base64url");
  const state = `${encoded}.${signValue(encoded)}`;

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: safeRedirect,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
    access_type: "online",
  });
  return {
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  };
}

function verifyGoogleState(state: string): {
  mode: "login" | "register";
  redirectUri?: string;
} {
  const parts = state.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new ApiError(400, "INVALID_OAUTH_STATE", "Phiên xác thực Google không hợp lệ.");
  }
  const expected = signValue(parts[0]);
  const actualBuf = Buffer.from(parts[1]);
  const expectedBuf = Buffer.from(expected);
  if (
    actualBuf.length !== expectedBuf.length ||
    !timingSafeEqual(actualBuf, expectedBuf)
  ) {
    throw new ApiError(400, "INVALID_OAUTH_STATE", "Chữ ký xác thực Google không hợp lệ.");
  }
  let parsed: { mode?: string; redirectUri?: string; iat?: number };
  try {
    parsed = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  } catch {
    throw new ApiError(400, "INVALID_OAUTH_STATE", "Trạng thái xác thực Google không hợp lệ.");
  }
  if (
    !parsed.iat ||
    Date.now() - parsed.iat > 15 * 60_000 ||
    (parsed.mode !== "login" && parsed.mode !== "register")
  ) {
    throw new ApiError(
      400,
      "EXPIRED_OAUTH_STATE",
      "Phiên kết nối Google đã hết hạn. Vui lòng bấm lại nút Google.",
    );
  }
  return {
    mode: parsed.mode,
    redirectUri:
      typeof parsed.redirectUri === "string" ? parsed.redirectUri : undefined,
  };
}

export type GoogleCallbackOutcome =
  | {
      outcome: "logged_in";
      access_token: string;
      token_type: "Bearer";
      expires_in: number;
      account: ReturnType<typeof accountDto>;
    }
  | {
      outcome: "prefill";
      prefill_token: string;
      hint?: string;
    };

export async function completeGoogleCallback(
  code: string,
  state: string,
  redirectUri: string,
): Promise<GoogleCallbackOutcome> {
  const verifiedState = verifyGoogleState(state);
  const { mode } = verifiedState;
  const { clientId, clientSecret } = resolveGoogleConfig();
  if (!clientId || !clientSecret) {
    throw new ApiError(
      503,
      "GOOGLE_NOT_CONFIGURED",
      "Chưa cấu hình GOOGLE_CLIENT_ID hoặc CLIENT_SECRET trong .env.",
    );
  }
  const safeRedirect = assertAllowedRedirectUri(
    verifiedState.redirectUri ?? redirectUri,
  );

  const tokenRes = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: safeRedirect,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) {
    let googleErr = "";
    try {
      const errBody = (await tokenRes.json()) as { error?: string };
      googleErr = typeof errBody?.error === "string" ? errBody.error : "";
    } catch {
      googleErr = "";
    }
    const hintMessage =
      googleErr === "invalid_client"
        ? "GOOGLE_CLIENT_ID hoặc CLIENT_SECRET trong .env chưa khớp cặp với Google Cloud (kiểm tra đúng cặp trên Sellens Web và khởi động lại backend)."
        : googleErr === "redirect_uri_mismatch"
          ? `Địa chỉ callback (${safeRedirect}) chưa khớp Authorized redirect URIs trên Google Cloud Console.`
          : googleErr === "invalid_grant"
            ? "Mã xác thực Google đã hết hạn hoặc đã được sử dụng (không bấm F5 lại trang callback). Vui lòng bấm lại nút Google."
            : "Không thể xác thực mã ủy quyền với Google. Vui lòng thử lại.";
    throw new ApiError(401, "GOOGLE_AUTH_FAILED", hintMessage);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new ApiError(
      401,
      "GOOGLE_AUTH_FAILED",
      "Google không trả về token truy cập hợp lệ.",
    );
  }

  const profileRes = await fetchImpl(
    "https://openidconnect.googleapis.com/v1/userinfo",
    {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    },
  );
  if (!profileRes.ok) {
    throw new ApiError(
      401,
      "GOOGLE_PROFILE_FAILED",
      "Không lấy được thông tin hồ sơ từ Google.",
    );
  }
  const profile = (await profileRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  const email = profile.email?.trim().toLowerCase();
  const googleSub = profile.sub?.trim();
  if (!email || !googleSub || profile.email_verified !== true) {
    throw new ApiError(
      403,
      "GOOGLE_EMAIL_UNVERIFIED",
      "Tài khoản Google cần có địa chỉ email đã được xác minh.",
    );
  }
  const fullName = profile.name?.trim() || email.split("@")[0];

  const user = userLookupImpl
    ? await userLookupImpl(googleSub, email)
    : (
        await pool().query(
          "SELECT id, full_name, email, role, is_active, google_sub, email_verified_at FROM users WHERE google_sub=$1 OR lower(email)=$2 LIMIT 1",
          [googleSub, email],
        )
      ).rows[0] ?? null;

  if (mode === "login") {
    if (!user) {
      throw new ApiError(
        403,
        "ACCOUNT_NOT_REGISTERED",
        "Tài khoản Google này chưa đăng ký trên Sellens. Vui lòng chuyển sang tab Đăng ký và xác thực OTP để kích hoạt tài khoản.",
      );
    }
    if (!user.is_active) {
      throw new ApiError(
        403,
        "ACCOUNT_SUSPENDED",
        "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.",
      );
    }
    return transaction(async (client) => {
      if (!user.google_sub || !user.email_verified_at) {
        await client.query(
          "UPDATE users SET google_sub=coalesce(google_sub,$2), email_verified_at=coalesce(email_verified_at,now()), updated_at=now() WHERE id=$1",
          [user.id, googleSub],
        );
      }
      const token = randomBytes(32).toString("hex");
      await client.query(
        "INSERT INTO sellens_sessions (token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '24 hours')",
        [tokenHash(token), user.id],
      );
      return {
        outcome: "logged_in",
        access_token: token,
        token_type: "Bearer",
        expires_in: 86400,
        account: accountDto(user),
      };
    });
  } else if (user) {
    throw new ApiError(
      409,
      user.is_active ? "EMAIL_EXISTS" : "ACCOUNT_SUSPENDED",
      user.is_active
        ? "Email Google này đã có tài khoản trên Sellens. Vui lòng chọn Đăng nhập nhanh với Google."
        : "Tài khoản gắn với email này đang bị khóa. Vui lòng liên hệ quản trị viên.",
    );
  }

  const prefillToken = randomBytes(32).toString("hex");
  await pool().query(
    `INSERT INTO sellens_google_prefills (token_hash, google_sub, email, full_name, expires_at)
     VALUES ($1, $2, $3, $4, now() + interval '15 minutes')`,
    [tokenHash(prefillToken), googleSub, email, fullName],
  );
  return {
    outcome: "prefill",
    prefill_token: prefillToken,
  };
}

export async function readGooglePrefill(prefillToken: string) {
  const { rows } = await pool().query(
    "SELECT email, full_name FROM sellens_google_prefills WHERE token_hash=$1 AND expires_at > now()",
    [tokenHash(prefillToken)],
  );
  if (!rows[0]) {
    throw new ApiError(
      404,
      "PREFILL_EXPIRED",
      "Thông tin Google đã hết hạn. Vui lòng bấm lại nút Đăng ký với Google.",
    );
  }
  return {
    email: rows[0].email as string,
    full_name: rows[0].full_name as string,
    prefill_token: prefillToken,
  };
}

async function enforceOtpSendRateLimit(purpose: OtpEmailPurpose, email: string) {
  const rateKey = tokenHash(`otp_send:${purpose}:${email.toLowerCase()}`);
  const attempt = await pool().query(
    `INSERT INTO sellens_login_limits (key, attempts, window_start)
     VALUES ($1, 1, now()) ON CONFLICT (key) DO UPDATE SET
     attempts = CASE WHEN sellens_login_limits.window_start < now() - interval '15 minutes' THEN 1 ELSE sellens_login_limits.attempts + 1 END,
     window_start = CASE WHEN sellens_login_limits.window_start < now() - interval '15 minutes' THEN now() ELSE sellens_login_limits.window_start END
     RETURNING attempts`,
    [rateKey],
  );
  if (attempt.rows[0].attempts > 8) {
    throw new ApiError(
      429,
      "RATE_LIMITED",
      "Bạn đã gửi yêu cầu OTP quá nhiều lần. Vui lòng thử lại sau 15 phút.",
    );
  }
  const recent = await pool().query(
    `SELECT EXTRACT(EPOCH FROM (created_at + interval '45 seconds' - now()))::int AS wait_seconds
     FROM sellens_email_otps
     WHERE purpose=$1 AND lower(email)=lower($2) AND consumed_at IS NULL
       AND created_at > now() - interval '45 seconds'
     ORDER BY created_at DESC LIMIT 1`,
    [purpose, email],
  );
  const wait = recent.rows[0]?.wait_seconds ?? 0;
  if (wait > 0) {
    throw new ApiError(
      429,
      "OTP_COOLDOWN",
      `Vui lòng chờ ${wait} giây trước khi gửi lại mã OTP mới.`,
    );
  }
}

export async function requestRegisterOtp(input: {
  full_name: string;
  store_name: string;
  email: string;
  password: string;
  google_prefill_token?: string;
}) {
  const email = input.email.trim().toLowerCase();
  const existing = await pool().query(
    "SELECT id, is_active FROM users WHERE lower(email)=$1 LIMIT 1",
    [email],
  );
  if (existing.rows[0]) {
    throw new ApiError(
      409,
      "EMAIL_EXISTS",
      "Email này đã được đăng ký. Vui lòng đăng nhập hoặc dùng Quên mật khẩu.",
    );
  }

  let googleSub: string | null = null;
  if (input.google_prefill_token) {
    const prefill = await pool().query(
      "SELECT google_sub, email FROM sellens_google_prefills WHERE token_hash=$1 AND expires_at > now()",
      [tokenHash(input.google_prefill_token)],
    );
    if (!prefill.rows[0]) {
      throw new ApiError(
        422,
        "PREFILL_EXPIRED",
        "Phiên đồng bộ Google đã hết hạn. Vui lòng nhấn lại nút Đăng ký với Google.",
      );
    }
    if (String(prefill.rows[0].email).toLowerCase() !== email) {
      throw new ApiError(
        422,
        "GOOGLE_EMAIL_MISMATCH",
        "Email đăng ký phải khớp với email Google đã xác thực.",
      );
    }
    googleSub = prefill.rows[0].google_sub as string;
  }

  await enforceOtpSendRateLimit("register", email);

  const otp = randomInt(0, 1_000_000).toString().padStart(6, "0");
  const otpHashValue = hashOtp("register", email, otp);
  const passwordHash = await hashPassword(input.password);
  const payload = {
    full_name: input.full_name.trim(),
    store_name: input.store_name.trim(),
    password_hash: passwordHash,
    google_sub: googleSub,
    prefill_hash: input.google_prefill_token
      ? tokenHash(input.google_prefill_token)
      : null,
  };

  const inserted = await pool().query(
    `INSERT INTO sellens_email_otps (purpose, email, otp_hash, payload_json, expires_at)
     VALUES ('register', $1, $2, $3::jsonb, now() + interval '10 minutes')
     RETURNING id`,
    [email, otpHashValue, JSON.stringify(payload)],
  );
  const otpId = inserted.rows[0].id as string;

  try {
    await sendOtpEmail({
      to: email,
      otp,
      purpose: "register",
      fullName: payload.full_name,
    });
  } catch (err) {
    await pool().query("DELETE FROM sellens_email_otps WHERE id=$1", [otpId]);
    throw err;
  }

  await pool().query(
    "UPDATE sellens_email_otps SET consumed_at=now() WHERE purpose='register' AND lower(email)=$1 AND id<>$2 AND consumed_at IS NULL",
    [email, otpId],
  );

  return {
    sent: true,
    email,
    cooldown_seconds: 45,
    expires_in_seconds: 600,
  };
}

export async function verifyRegisterOtp(input: { email: string; otp: string }) {
  const email = input.email.trim().toLowerCase();
  const otp = input.otp.trim();

  const { rows } = await pool().query(
    `SELECT * FROM sellens_email_otps
     WHERE purpose='register' AND lower(email)=$1 AND consumed_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [email],
  );
  const record = rows[0];
  if (!record || new Date(record.expires_at).getTime() <= Date.now()) {
    throw new ApiError(
      422,
      "OTP_EXPIRED",
      "Mã OTP không tồn tại hoặc đã hết hạn. Vui lòng gửi lại mã mới.",
    );
  }
  if (record.attempts >= 5) {
    throw new ApiError(
      429,
      "OTP_LOCKED",
      "Bạn đã nhập sai OTP quá 5 lần. Vui lòng yêu cầu gửi lại mã mới.",
    );
  }
  const actualHash = hashOtp("register", email, otp);
  if (!constantTimeEqualsHex(actualHash, record.otp_hash)) {
    await pool().query(
      "UPDATE sellens_email_otps SET attempts=attempts+1 WHERE id=$1",
      [record.id],
    );
    throw new ApiError(422, "INVALID_OTP", "Mã OTP không đúng. Vui lòng kiểm tra lại.");
  }

  return transaction(async (client) => {
    const locked = await client.query(
      "SELECT * FROM sellens_email_otps WHERE id=$1 FOR UPDATE",
      [record.id],
    );
    if (!locked.rows[0] || locked.rows[0].consumed_at) {
      throw new ApiError(422, "OTP_EXPIRED", "Mã OTP đã được sử dụng.");
    }
    const payload = locked.rows[0].payload_json as {
      full_name: string;
      store_name: string;
      password_hash: string;
      google_sub: string | null;
      prefill_hash: string | null;
    };
    const existing = await client.query(
      "SELECT id FROM users WHERE lower(email)=$1",
      [email],
    );
    if (existing.rows[0]) {
      throw new ApiError(
        409,
        "EMAIL_EXISTS",
        "Email này đã được đăng ký trước đó. Vui lòng đăng nhập.",
      );
    }

    await client.query(
      "UPDATE sellens_email_otps SET consumed_at=now() WHERE id=$1",
      [record.id],
    );

    const createdUser = await client.query(
      `INSERT INTO users (full_name, email, password_hash, role, is_active, google_sub, email_verified_at)
       VALUES ($1, $2, $3, 'reviewer', true, $4, now())
       RETURNING id, full_name, email, role, is_active, created_at, updated_at`,
      [payload.full_name, email, payload.password_hash, payload.google_sub],
    );
    const user = createdUser.rows[0];
    if (payload.store_name?.trim()) {
      await client.query(
        "UPDATE stores SET name=$2, updated_at=now() WHERE owner_user_id=$1",
        [user.id, payload.store_name.trim()],
      );
    }
    if (payload.prefill_hash) {
      await client.query(
        "DELETE FROM sellens_google_prefills WHERE token_hash=$1",
        [payload.prefill_hash],
      );
    }

    return {
      activated: true,
      account: accountDto(user),
    };
  });
}

export async function requestPasswordResetOtp(emailRaw: string) {
  const email = emailRaw.trim().toLowerCase();
  await enforceOtpSendRateLimit("reset_password", email);

  const { rows } = await pool().query(
    "SELECT id, full_name, is_active FROM users WHERE lower(email)=$1 LIMIT 1",
    [email],
  );
  const user = rows[0];
  if (!user) {
    // Avoid disclosing unregistered accounts while allowing cooldown UX.
    return { sent: true, cooldown_seconds: 45, expires_in_seconds: 600 };
  }
  if (!user.is_active) {
    throw new ApiError(
      403,
      "ACCOUNT_SUSPENDED",
      "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.",
    );
  }

  const otp = randomInt(0, 1_000_000).toString().padStart(6, "0");
  const otpHashValue = hashOtp("reset_password", email, otp);

  const inserted = await pool().query(
    `INSERT INTO sellens_email_otps (purpose, email, otp_hash, payload_json, expires_at)
     VALUES ('reset_password', $1, $2, $3::jsonb, now() + interval '10 minutes')
     RETURNING id`,
    [email, otpHashValue, JSON.stringify({ user_id: user.id })],
  );
  const otpId = inserted.rows[0].id as string;

  try {
    await sendOtpEmail({
      to: email,
      otp,
      purpose: "reset_password",
      fullName: user.full_name as string,
    });
  } catch (err) {
    await pool().query("DELETE FROM sellens_email_otps WHERE id=$1", [otpId]);
    throw err;
  }

  await pool().query(
    "UPDATE sellens_email_otps SET consumed_at=now() WHERE purpose='reset_password' AND lower(email)=$1 AND id<>$2 AND consumed_at IS NULL",
    [email, otpId],
  );

  return {
    sent: true,
    cooldown_seconds: 45,
    expires_in_seconds: 600,
  };
}

export async function verifyPasswordResetOtp(emailRaw: string, otpRaw: string) {
  const email = emailRaw.trim().toLowerCase();
  const otp = otpRaw.trim();
  const { rows } = await pool().query(
    `SELECT * FROM sellens_email_otps
     WHERE purpose='reset_password' AND lower(email)=$1 AND consumed_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [email],
  );
  const record = rows[0];
  if (!record || new Date(record.expires_at).getTime() <= Date.now()) {
    throw new ApiError(
      422,
      "OTP_EXPIRED",
      "Mã OTP không tồn tại hoặc đã hết hạn. Vui lòng gửi lại mã mới.",
    );
  }
  if (record.attempts >= 5) {
    throw new ApiError(
      429,
      "OTP_LOCKED",
      "Bạn đã nhập sai OTP quá 5 lần. Vui lòng yêu cầu gửi lại mã mới.",
    );
  }
  const actualHash = hashOtp("reset_password", email, otp);
  if (!constantTimeEqualsHex(actualHash, record.otp_hash)) {
    await pool().query(
      "UPDATE sellens_email_otps SET attempts=attempts+1 WHERE id=$1",
      [record.id],
    );
    throw new ApiError(422, "INVALID_OTP", "Mã OTP không đúng. Vui lòng kiểm tra lại.");
  }
  return { valid: true };
}

export async function resetPasswordWithOtp(input: {
  email: string;
  otp: string;
  password: string;
}) {
  const email = input.email.trim().toLowerCase();
  const otp = input.otp.trim();

  const { rows } = await pool().query(
    `SELECT * FROM sellens_email_otps
     WHERE purpose='reset_password' AND lower(email)=$1 AND consumed_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [email],
  );
  const record = rows[0];
  if (!record || new Date(record.expires_at).getTime() <= Date.now()) {
    throw new ApiError(
      422,
      "OTP_EXPIRED",
      "Mã OTP không tồn tại hoặc đã hết hạn. Vui lòng gửi lại mã mới.",
    );
  }
  if (record.attempts >= 5) {
    throw new ApiError(
      429,
      "OTP_LOCKED",
      "Bạn đã nhập sai OTP quá 5 lần. Vui lòng yêu cầu gửi lại mã mới.",
    );
  }
  const actualHash = hashOtp("reset_password", email, otp);
  if (!constantTimeEqualsHex(actualHash, record.otp_hash)) {
    await pool().query(
      "UPDATE sellens_email_otps SET attempts=attempts+1 WHERE id=$1",
      [record.id],
    );
    throw new ApiError(422, "INVALID_OTP", "Mã OTP không đúng. Vui lòng kiểm tra lại.");
  }

  const nextPasswordHash = await hashPassword(input.password);

  return transaction(async (client) => {
    const locked = await client.query(
      "SELECT * FROM sellens_email_otps WHERE id=$1 FOR UPDATE",
      [record.id],
    );
    if (!locked.rows[0] || locked.rows[0].consumed_at) {
      throw new ApiError(422, "OTP_EXPIRED", "Mã OTP đã được sử dụng.");
    }
    const payload = locked.rows[0].payload_json as { user_id?: string };
    await client.query(
      "UPDATE sellens_email_otps SET consumed_at=now() WHERE id=$1",
      [record.id],
    );
    const updated = await client.query(
      `UPDATE users SET password_hash=$2, email_verified_at=coalesce(email_verified_at,now()), updated_at=now()
       WHERE id=$1 AND is_active=true RETURNING id`,
      [payload.user_id, nextPasswordHash],
    );
    if (!updated.rows[0]) {
      throw new ApiError(
        403,
        "ACCOUNT_SUSPENDED",
        "Tài khoản không hoạt động hoặc đã bị khóa.",
      );
    }
    await client.query("DELETE FROM sellens_sessions WHERE user_id=$1", [
      payload.user_id,
    ]);
    await client.query("DELETE FROM sellens_login_limits WHERE key=$1", [
      tokenHash(email),
    ]);
    return { reset: true };
  });
}
