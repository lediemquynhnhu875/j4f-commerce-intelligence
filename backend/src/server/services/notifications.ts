import type { Account } from "../auth";
import { pool } from "../request-db";

const LOW_SALES_STATUSES = [
  "positive_feedback_low_sales",
  "low_rating_low_sales",
  "below_peer_sales",
  "untapped_potential",
  "difficult_to_sell",
  "positive_feedback_below_reference",
  "low_rating_below_reference",
];

function isMlConfigured() {
  const url = process.env.ML_SERVICE_URL?.trim();
  const token = process.env.ML_SERVICE_TOKEN?.trim();
  return Boolean(url && token && token.length >= 32);
}

/**
 * Returns owner-scoped business notifications derived from saved store records:
 * 1) Products whose latest analysis declined compared to their previous saved analysis.
 * 2) Active products modified or imported without a subsequent saved analysis.
 * 3) Recent live-run analyses in execution order.
 */
export async function workspaceNotifications(actor: Account) {
  const {
    rows: [payload],
  } = await pool().query(
    `WITH scope AS MATERIALIZED (
      SELECT s.id AS store_id
      FROM stores s
      WHERE s.owner_user_id = $1 AND s.is_active
    ), ranked_analyses AS (
      SELECT
        a.id,
        a.product_id,
        a.status,
        a.analyzed_at,
        a.run_id,
        p.name AS product_name,
        CASE
          WHEN (a.input_snapshot_json->>'quantity_sold') ~ '^-?[0-9]+(\\.[0-9]+)?$'
          THEN (a.input_snapshot_json->>'quantity_sold')::numeric
          ELSE NULL
        END AS sold,
        row_number() OVER (
          PARTITION BY a.product_id
          ORDER BY a.analyzed_at DESC, a.id DESC
        ) AS rn
      FROM scope s
      JOIN products p ON p.store_id = s.store_id AND p.archived_at IS NULL
      JOIN product_analyses a ON a.product_id = p.id
    ), declined AS (
      SELECT
        cur.product_id::text AS product_id,
        cur.product_name,
        cur.id::text AS analysis_id,
        cur.analyzed_at,
        prev.sold::text AS prev_sold,
        cur.sold::text AS latest_sold,
        prev.status AS prev_status,
        cur.status AS latest_status
      FROM ranked_analyses cur
      JOIN ranked_analyses prev
        ON prev.product_id = cur.product_id AND prev.rn = 2
      WHERE cur.rn = 1
        AND (
          (cur.sold IS NOT NULL AND prev.sold IS NOT NULL AND cur.sold < prev.sold)
          OR (prev.status = 'performing_well' AND cur.status = ANY($2::text[]))
        )
      ORDER BY cur.analyzed_at DESC, cur.id DESC
      LIMIT 10
    ), pending_reanalysis AS (
      SELECT
        p.id::text AS product_id,
        p.name AS product_name,
        p.updated_at,
        (latest.id IS NOT NULL) AS has_analysis
      FROM scope s
      JOIN products p ON p.store_id = s.store_id AND p.archived_at IS NULL
      LEFT JOIN ranked_analyses latest
        ON latest.product_id = p.id AND latest.rn = 1
      WHERE latest.id IS NULL
         OR p.updated_at > latest.analyzed_at + interval '2 seconds'
      ORDER BY p.updated_at DESC, p.id DESC
      LIMIT 15
    ), completed AS (
      SELECT
        a.id::text AS analysis_id,
        a.product_id::text AS product_id,
        a.product_name,
        a.status,
        a.analyzed_at,
        (
          SELECT count(*)::int
          FROM improvement_actions w
          WHERE w.analysis_id = a.id
        ) AS action_count
      FROM ranked_analyses a
      JOIN analysis_runs r ON r.id = a.run_id
      WHERE r.run_key LIKE 'live:%'
      ORDER BY a.analyzed_at DESC, a.id DESC
      LIMIT 15
    )
    SELECT
      coalesce((SELECT jsonb_agg(row_to_json(d)) FROM declined d), '[]'::jsonb) AS declined,
      coalesce((SELECT jsonb_agg(row_to_json(pr)) FROM pending_reanalysis pr), '[]'::jsonb) AS pending_reanalysis,
      coalesce((SELECT jsonb_agg(row_to_json(c)) FROM completed c), '[]'::jsonb) AS completed,
      (
        SELECT jsonb_build_object(
          'store_name', s.name,
          'created_at', u.created_at
        )
        FROM scope sc
        JOIN stores s ON s.id = sc.store_id
        JOIN users u ON u.id = s.owner_user_id
        WHERE u.created_at > now() - interval '7 days'
          AND NOT EXISTS (
            SELECT 1 FROM products p
            WHERE p.store_id = s.id AND p.archived_at IS NULL
          )
        LIMIT 1
      ) AS welcome`,
    [actor.id, LOW_SALES_STATUSES],
  );

  return {
    declined: payload?.declined ?? [],
    pending_reanalysis: payload?.pending_reanalysis ?? [],
    completed: payload?.completed ?? [],
    welcome: payload?.welcome ?? null,
    ml_configured: isMlConfigured(),
  };
}

/**
 * Returns aggregate system notifications for administrators without exposing private store products.
 */
export async function adminNotifications() {
  const {
    rows: [counts],
  } = await pool().query<{ suspended_accounts: number }>(
    `SELECT count(*)::int AS suspended_accounts
     FROM users
     WHERE is_active = false`,
  );
  const { rows: recentBatches } = await pool().query(
    `SELECT
       s.id::text AS store_id,
       s.name AS store_name,
       count(*)::int AS product_count,
       max(a.analyzed_at) AS completed_at
     FROM product_analyses a
     JOIN products p ON p.id = a.product_id
     JOIN stores s ON s.id = p.store_id
     GROUP BY s.id, s.name, COALESCE(a.run_id::text, 'record:' || a.id::text)
     ORDER BY max(a.analyzed_at) DESC
     LIMIT 8`,
  );

  return {
    ml_configured: isMlConfigured(),
    suspended_accounts: counts?.suspended_accounts ?? 0,
    recent_batches: recentBatches,
  };
}
