import { pool, transaction } from "../request-db";
import { type Account } from "../auth";
import { ApiError, missing } from "../errors";
import { insert } from "./catalog";

import { guidanceContextSql, withGuidance } from "./guidance";
import { productScope, assertRecord, assertAssignee } from "./stores";

const transitions: Record<string, string[]> = {
  proposed: ["accepted", "rejected", "cancelled"],
  accepted: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  rejected: [],
  cancelled: [],
};
export async function listActions(page:number,limit:number,analysisId:string|undefined,actor:Account) {
  const filter=`$1::bigint IS NOT NULL AND ${productScope(actor,"p")}`+(analysisId?" AND a.analysis_id=$2":" AND p.archived_at IS NULL");
  const args:unknown[]=[actor.id,...(analysisId?[analysisId]:[])];
  const from="FROM improvement_actions a JOIN product_analyses pa ON pa.id=a.analysis_id JOIN products p ON p.id=pa.product_id";
  const result=await pool().query(`SELECT a.* ${from} WHERE ${filter} ORDER BY a.id LIMIT $${args.length+1} OFFSET $${args.length+2}`,[...args,limit,(page-1)*limit]);
  const count=await pool().query(`SELECT count(*)::int AS total ${from} WHERE ${filter}`,args);
  return {data:result.rows,pagination:{page,limit,total:count.rows[0].total}};
}
type CardFilters = { analysis_id?: string; type?: string; status?: string; search?: string };

export async function listActionCards(
  page: number,
  limit: number,
  filters: CardFilters,
  actor: Account,
) {
  const { rows: [result] } = await pool().query(
    `WITH scope AS MATERIALIZED (
      SELECT s.id, stats.saved_analysis_count
      FROM stores s JOIN store_stats stats ON stats.store_id=s.id
      WHERE s.owner_user_id=$1 AND s.is_active
    ), work AS MATERIALIZED (
      SELECT w.id,w.type,w.status,w.title,w.updated_at,w.analysis_id
      FROM scope s JOIN products p ON p.store_id=s.id AND p.archived_at IS NULL
      JOIN product_analyses a ON a.product_id=p.id
      JOIN improvement_actions w ON w.analysis_id=a.id
    ), matched AS MATERIALIZED (
      SELECT id,updated_at,status FROM work
      WHERE ($2::bigint IS NULL OR analysis_id=$2) AND ($3::text IS NULL OR type=$3)
        AND ($4::text IS NULL OR status=$4)
        AND ($5::text IS NULL OR strpos(lower(title || ' ' || id::text), lower($5))>0)
    ), current_page AS (
      SELECT id,updated_at FROM matched ORDER BY updated_at DESC,id DESC LIMIT $6 OFFSET $7
    )
    SELECT coalesce((
      SELECT jsonb_agg(to_jsonb(w) || jsonb_build_object(
        'id',w.id::text,'analysis_id',w.analysis_id::text,
        'assigned_to',w.assigned_to::text,'created_by',w.created_by::text,
        'product',jsonb_build_object('id',p.id::text,'name',p.name,'thumbnail_url',p.thumbnail_url),
        'guidance_context',${guidanceContextSql}
      ) ORDER BY selected.updated_at DESC,selected.id DESC)
      FROM current_page selected JOIN improvement_actions w ON w.id=selected.id
      JOIN product_analyses a ON a.id=w.analysis_id JOIN products p ON p.id=a.product_id
    ),'[]') AS data,
    (SELECT count(*)::int FROM matched) AS total,
    (SELECT coalesce(jsonb_object_agg(status,n),'{}')
      FROM (SELECT status,count(*)::int AS n FROM work GROUP BY status) counts) AS status_counts,
    (SELECT coalesce(jsonb_object_agg(status,n),'{}')
      FROM (SELECT status,count(*)::int AS n FROM matched GROUP BY status) counts) AS matched_status_counts,
    ARRAY(SELECT DISTINCT type FROM work ORDER BY type) AS types,
    EXISTS(SELECT 1 FROM scope WHERE saved_analysis_count>0) AS has_analyses`,
    [actor.id, filters.analysis_id ?? null, filters.type ?? null, filters.status ?? null,
      filters.search || null, limit, (page - 1) * limit],
  );
  const { total, data, ...payload } = result;
  return { ...payload, data: data.map(withGuidance), pagination: { page, limit, total } };
}

export async function getAction(recordId: string) {
  const result = await pool().query(
    "SELECT * FROM improvement_actions WHERE id=$1",
    [recordId],
  );
  if (!result.rows[0]) missing();
  return result.rows[0];
}
export async function history(recordId: string, page: number, limit: number) {
  await getAction(recordId);
  const result = await pool().query(
    "SELECT * FROM action_history WHERE action_id=$1 ORDER BY id LIMIT $2 OFFSET $3",
    [recordId, limit, (page - 1) * limit],
  );
  const count = await pool().query(
    "SELECT count(*)::int AS total FROM action_history WHERE action_id=$1",
    [recordId],
  );
  return {
    data: result.rows,
    pagination: { page, limit, total: count.rows[0].total },
  };
}
export async function createAction(
  data: Record<string, unknown>,
  actor: Account,
) {
  return transaction(async (client) => {
    await assertRecord(actor,"analyses",String(data.analysis_id),client);
    const { rows: [product] } = await client.query(
      `SELECT p.id FROM product_analyses a JOIN products p ON p.id=a.product_id
       WHERE a.id=$1 AND p.archived_at IS NULL FOR SHARE OF p`,
      [data.analysis_id],
    );
    if (!product) missing();
    await assertAssignee(actor,String(data.analysis_id),data.assigned_to,client);
    const row = await insert(client, "improvement_actions", {
      ...data,
      created_by: actor.id,
    });
    await insert(client, "action_history", {
      action_id: row.id,
      changed_by: actor.id,
      event_type: "created",
      after_json: row,
    });
    return row;
  });
}
export async function patchAction(
  recordId: string,
  data: Record<string, unknown>,
  actor: Account,
) {
  return transaction(async (client) => {
    await assertRecord(actor,"actions",recordId,client);
    const found = await client.query(
      `SELECT w.* FROM improvement_actions w JOIN product_analyses a ON a.id=w.analysis_id
       JOIN products p ON p.id=a.product_id
       WHERE w.id=$1 AND p.archived_at IS NULL FOR UPDATE OF w FOR SHARE OF p`,
      [recordId],
    );
    if (!found.rows[0]) missing();
    const old = found.rows[0];
    if (
      old.updated_at.toISOString() !==
      new Date(data.expected_updated_at as string).toISOString()
    )
      throw new ApiError(
        409,
        "STALE_VERSION",
        "Action changed; reload and retry with the current updated_at",
      );
    const { expected_updated_at: _expected, ...fields } = data;
    void _expected;
    if (!Object.keys(fields).length)
      throw new ApiError(
        422,
        "VALIDATION_ERROR",
        "Provide at least one editable field",
      );
    await assertAssignee(actor,String(old.analysis_id),fields.assigned_to,client);
    const next = fields.status as string | undefined;
    if (next && next !== old.status && !transitions[old.status].includes(next))
      throw new ApiError(
        409,
        "INVALID_TRANSITION",
        "Action status transition is not permitted",
      );
    if (
      (next ?? old.status) === "rejected" &&
      !String(fields.decision_reason ?? old.decision_reason ?? "").trim()
    )
      throw new ApiError(
        422,
        "VALIDATION_ERROR",
        "decision_reason is required when rejecting an action",
      );
    if (next === "completed" && old.status !== "completed")
      fields.completed_at = new Date().toISOString();
    const keys = Object.keys(fields);
    const result = await client.query(
      `UPDATE improvement_actions SET ${keys.map((f, i) => `${f}=$${i + 2}`).join(",")},
      updated_at=GREATEST(date_trunc('milliseconds',clock_timestamp()),updated_at+interval '1 millisecond') WHERE id=$1 RETURNING *`,
      [recordId, ...Object.values(fields)],
    );
    const row = result.rows[0];
    const event =
      next && next !== old.status
        ? next === "in_progress"
          ? "edited"
          : next
        : fields.assigned_to !== undefined
          ? "assigned"
          : "edited";
    await insert(client, "action_history", {
      action_id: recordId,
      changed_by: actor.id,
      event_type: event,
      before_json: old,
      after_json: row,
      comment: fields.decision_reason ?? null,
    });
    return row;
  });
}
