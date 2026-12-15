import { createHash } from "node:crypto";

export function migrationChecksum(sql: string) {
  return createHash("sha256").update(sql).digest("hex");
}

// Git can check out a whole file as LF or CRLF. Accept only an exact
// SHA-256 match for one of those representations. Never rewrite history.
export function matchesMigration(sql: string, recorded: string) {
  if (migrationChecksum(sql) === recorded) return true;
  const lf = sql.replace(/\r\n/g, "\n");
  if (lf.includes("\r")) return false;
  const crlf = lf.replace(/\n/g, "\r\n");
  if (sql !== lf && sql !== crlf) return false;
  return migrationChecksum(sql === lf ? crlf : lf) === recorded;
}
