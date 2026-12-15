import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
import { pool, transaction } from "./db";
import { ApiError } from "./errors";
import { id } from "./validation";

const scrypt = promisify(scryptCallback);
export const accountFields =
  "id, full_name, email, role, is_active, created_at, updated_at";
export type Account = {
  id: string;
  full_name: string;
  email: string;
  role: "admin" | "reviewer";
  is_active: boolean;
  is_guest?: boolean;
  guest_revision?: string;
};
export function accountDto(row: Account) {
  if (row.is_guest) {
    return { id: row.id, full_name: row.full_name, email: "", role: "user", is_active: true, is_guest: true, guest_revision: row.guest_revision };
  }
  return { ...row, role: row.role === "reviewer" ? "user" : "admin" };
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt:${salt}:${key.toString("hex")}`;
}
export async function verifyPassword(password: string, hash: string) {
  const [scheme, salt, key] = hash.split(":");
  if (scheme !== "scrypt" || !salt || !/^[a-f0-9]{128}$/.test(key ?? ""))
    return false;
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  return timingSafeEqual(actual, Buffer.from(key, "hex"));
}
export function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
export function guestUserId() {
  return id.safeParse(process.env.GUEST_USER_ID?.trim()).data;
}

export async function loginGuest() {
  const userId = guestUserId();
  const unavailable = new ApiError(503, "GUEST_UNAVAILABLE", "Cửa hàng demo hiện chưa sẵn sàng. Vui lòng thử lại sau.");
  if (!userId) throw unavailable;

  // Hash the prefix together with the random bytes so the session scope is immutable.
  const token = `guest.${randomBytes(32).toString("hex")}`;
  return transaction(async (client) => {
    await client.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    const { rows } = await client.query<Account & { demo_ready: boolean }>(
      `SELECT u.id, u.full_name, u.role, u.is_active,
         (to_regclass('sellens_demo.guest_sessions') IS NOT NULL AND
          to_regprocedure('sellens_demo.open_shared_store(text)') IS NOT NULL) AS demo_ready
       FROM users u JOIN stores s ON s.owner_user_id=u.id
       WHERE u.id=$1 AND u.is_active AND u.role='reviewer' AND s.is_active
       FOR SHARE OF u, s`, [userId],
    );
    if (!rows[0]) throw unavailable;
    if (!rows[0].demo_ready) {
      console.error("Guest schema missing. Apply backend migrations through 011.");
      throw unavailable;
    }
    await client.query(`DELETE FROM sellens_sessions WHERE token_hash IN (
      SELECT s.token_hash FROM sellens_sessions s
      WHERE s.expires_at<=now() AND (
        EXISTS (SELECT 1 FROM sellens_demo.guest_sessions g WHERE g.session_hash=s.token_hash)
        OR EXISTS (SELECT 1 FROM sellens_demo.trials t WHERE t.session_hash=s.token_hash)
      ) ORDER BY s.expires_at LIMIT 10 FOR UPDATE OF s SKIP LOCKED
    )`);
    await client.query(
      "INSERT INTO sellens_sessions (token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '1 hour')",
      [tokenHash(token), userId],
    );
    const { rows: [trial] } = await client.query<{ id: string }>(
      "SELECT sellens_demo.open_shared_store($1)::text AS id", [tokenHash(token)],
    );
    return {
      access_token: token,
      token_type: "Bearer",
      expires_in: 3600,
      account: accountDto({ ...rows[0], id: trial.id, is_guest: true }),
    };
  });
}

export async function authenticate(
  request: Request,
  admin = false,
): Promise<Account> {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer ((?:guest\.)?[a-f0-9]{64})$/i)?.[1];
  if (!token)
    throw new ApiError(401, "UNAUTHENTICATED", "Authentication required");
  const guest = token.startsWith("guest.");
  const guestId = guest ? guestUserId() : undefined;
  if (guest && !guestId)
    throw new ApiError(401, "UNAUTHENTICATED", "Authentication required");
  const { rows } = await pool().query(
    `SELECT ${accountFields
      .split(", ")
      .map((f) => guest && f === "id" ? "t.id::text AS id, t.revision::text AS guest_revision" : `u.${f}`)
      .join(", ")}
    FROM sellens_sessions s JOIN users u ON u.id=s.user_id
    ${guest ? `JOIN sellens_demo.guest_sessions g ON g.session_hash=s.token_hash
      JOIN sellens_demo.trials t ON t.id=g.trial_id AND t.template_user_id=s.user_id` : ""}
    WHERE s.token_hash=$1 AND s.expires_at>now() AND u.is_active=true
    ${guest ? `AND u.id=$2 AND u.role='reviewer' AND EXISTS (
      SELECT 1 FROM stores WHERE owner_user_id=u.id AND is_active
    )` : ""}`,
    guest ? [tokenHash(token), guestId] : [tokenHash(token)],
  );
  if (!rows[0])
    throw new ApiError(401, "UNAUTHENTICATED", "Authentication required");
  if (admin && rows[0].role !== "admin")
    throw new ApiError(403, "FORBIDDEN", "Administrator access required");
  return guest ? { ...rows[0], is_guest: true } : rows[0];
}
export async function login(email: string, password: string) {
  // Database-backed attempts apply across processes; no credentials or emails in the key.
  const key = tokenHash(email);
  const attempt = await pool().query(
    `INSERT INTO sellens_login_limits (key, attempts, window_start)
    VALUES ($1,1,now()) ON CONFLICT (key) DO UPDATE SET
    attempts=CASE WHEN sellens_login_limits.window_start < now()-interval '15 minutes' THEN 1 ELSE sellens_login_limits.attempts+1 END,
    window_start=CASE WHEN sellens_login_limits.window_start < now()-interval '15 minutes' THEN now() ELSE sellens_login_limits.window_start END
    RETURNING attempts`,
    [key],
  );
  if (attempt.rows[0].attempts > 20)
    throw new ApiError(
      429,
      "RATE_LIMITED",
      "Too many login attempts; try again later",
    );
  const { rows } = await pool().query(
    "SELECT * FROM users WHERE lower(email)=$1",
    [email],
  );
  // A dummy derivation prevents the obvious unknown-account timing distinction.
  const valid = await verifyPassword(
    password,
    rows[0]?.password_hash ?? `scrypt:${"0".repeat(32)}:${"0".repeat(128)}`,
  );
  if (!valid || !rows[0])
    throw new ApiError(
      401,
      "INVALID_CREDENTIALS",
      "Email hoặc mật khẩu không đúng.",
    );
  if (!rows[0].is_active)
    throw new ApiError(
      403,
      "ACCOUNT_SUSPENDED",
      "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.",
    );
  return transaction(async (client) => {
    // Recheck after password derivation; suspension/password changes must not race login.
    const current = await client.query(
      "SELECT * FROM users WHERE id=$1 FOR SHARE",
      [rows[0].id],
    );
    if (current.rows[0] && !current.rows[0].is_active)
      throw new ApiError(
        403,
        "ACCOUNT_SUSPENDED",
        "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.",
      );
    if (
      !current.rows[0] ||
      current.rows[0].password_hash !== rows[0].password_hash
    )
      throw new ApiError(
        401,
        "INVALID_CREDENTIALS",
        "Invalid email or password",
      );
    const token = randomBytes(32).toString("hex");
    await client.query(
      "INSERT INTO sellens_sessions (token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '24 hours')",
      [tokenHash(token), rows[0].id],
    );
    const { password_hash: _hash, ...account } = current.rows[0];
    void _hash;
    return {
      access_token: token,
      token_type: "Bearer",
      expires_in: 86400,
      account: accountDto(account),
    };
  });
}
