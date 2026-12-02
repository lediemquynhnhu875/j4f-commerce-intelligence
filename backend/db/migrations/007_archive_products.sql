-- Archived products retain immutable analyses and work history.
ALTER TABLE products ADD COLUMN archived_at timestamptz;

CREATE OR REPLACE FUNCTION sellens_track_product_stats() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  scope_id bigint;
  old_category text;
  new_category text;
  product_delta integer;
  analysis_delta integer := 0;
  proposed_delta integer := 0;
  projection store_current_analysis%ROWTYPE;
BEGIN
  IF TG_OP<>'INSERT' THEN
    scope_id := OLD.store_id;
    IF OLD.archived_at IS NULL THEN old_category := coalesce(OLD.category_id::text,'none'); END IF;
  END IF;
  IF TG_OP<>'DELETE' THEN
    scope_id := NEW.store_id;
    IF NEW.archived_at IS NULL THEN new_category := coalesce(NEW.category_id::text,'none'); END IF;
  END IF;
  IF old_category IS NOT DISTINCT FROM new_category THEN RETURN NULL; END IF;
  product_delta := (new_category IS NOT NULL)::int-(old_category IS NOT NULL)::int;

  IF TG_OP='UPDATE' AND product_delta<>0 THEN
    -- The store lock matches the order used by analysis and action writes.
    PERFORM 1 FROM store_stats WHERE store_id=scope_id FOR NO KEY UPDATE;
    IF product_delta=-1 THEN
      DELETE FROM store_current_analysis WHERE product_id=NEW.id RETURNING * INTO projection;
    ELSE
      INSERT INTO store_current_analysis (
        product_id,store_id,analysis_id,analyzed_at,status,is_ml,has_reference,priority_score,
        open_count,in_progress_count,proposed_count
      )
      SELECT latest.product_id,scope_id,latest.id,latest.analyzed_at,latest.status,
        latest.status_schema_version='ml_v2',latest.reference_sold IS NOT NULL,latest.priority_score,
        work.open_count,work.in_progress_count,work.proposed_count
      FROM (
        SELECT * FROM product_analyses WHERE product_id=NEW.id
        ORDER BY analyzed_at DESC,id DESC LIMIT 1
      ) latest CROSS JOIN LATERAL (
        SELECT count(*)::int AS open_count,
          count(*) FILTER (WHERE status='in_progress')::int AS in_progress_count,
          count(*) FILTER (WHERE status='proposed')::int AS proposed_count
        FROM improvement_actions WHERE analysis_id=latest.id AND status IN ('proposed','accepted','in_progress')
      ) work
      RETURNING * INTO projection;
    END IF;
    IF projection.analysis_id IS NOT NULL THEN analysis_delta := product_delta; END IF;
    SELECT product_delta * count(*)::int INTO proposed_delta
    FROM improvement_actions w JOIN product_analyses a ON a.id=w.analysis_id
    WHERE a.product_id=NEW.id AND w.status='proposed';
  END IF;

  UPDATE store_stats SET
    product_count=product_count+product_delta,
    category_counts=sellens_change_counter(sellens_change_counter(category_counts,old_category,-1),new_category,1),
    analyzed_product_count=analyzed_product_count+analysis_delta,
    reference_product_count=reference_product_count+coalesce(projection.has_reference::int,0)*analysis_delta,
    review_product_count=review_product_count+coalesce((projection.open_count>0)::int,0)*analysis_delta,
    ml_product_count=ml_product_count+coalesce(projection.is_ml::int,0)*analysis_delta,
    open_suggestion_count=open_suggestion_count+coalesce(projection.open_count,0)*analysis_delta,
    in_progress_count=store_stats.in_progress_count+coalesce(projection.in_progress_count,0)*analysis_delta,
    pending_review_count=pending_review_count+coalesce(projection.proposed_count,0)*analysis_delta,
    proposed_count=proposed_count+proposed_delta,
    status_counts=sellens_change_counter(status_counts,projection.status,analysis_delta),
    updated_at=clock_timestamp()
  WHERE store_id=scope_id;
  RETURN NULL;
END $$;

DROP TRIGGER track_product_stats ON products;
CREATE TRIGGER track_product_stats AFTER INSERT OR UPDATE OF category_id,archived_at OR DELETE ON products
FOR EACH ROW EXECUTE FUNCTION sellens_track_product_stats();

CREATE OR REPLACE FUNCTION sellens_track_analysis_stats() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source_row product_analyses%ROWTYPE;
  latest_row product_analyses%ROWTYPE;
  before_stats store_current_analysis%ROWTYPE;
  after_stats store_current_analysis%ROWTYPE;
  scope_id bigint;
  count_change integer;
  legacy_key text;
  product_archived boolean;
BEGIN
  IF TG_OP='INSERT' THEN
    source_row := NEW;
    count_change := 1;
  ELSE
    source_row := OLD;
    count_change := -1;
  END IF;
  SELECT store_id, archived_at IS NOT NULL INTO STRICT scope_id, product_archived
    FROM products WHERE id=source_row.product_id;
  -- Serialize the projection and its counters for writes in this store.
  PERFORM 1 FROM store_stats WHERE store_id=scope_id FOR NO KEY UPDATE;
  SELECT * INTO before_stats FROM store_current_analysis WHERE product_id=source_row.product_id;
  IF source_row.status_schema_version='legacy_v1' THEN legacy_key := source_row.status; END IF;
  IF product_archived THEN
    UPDATE store_stats SET saved_analysis_count=saved_analysis_count+count_change,
      legacy_status_counts=sellens_change_counter(legacy_status_counts,legacy_key,count_change),
      updated_at=clock_timestamp()
    WHERE store_id=scope_id;
    RETURN NULL;
  END IF;

  IF (TG_OP='INSERT' AND before_stats.analysis_id IS NOT NULL AND
    (source_row.analyzed_at, source_row.id) < (before_stats.analyzed_at, before_stats.analysis_id))
    OR (TG_OP='DELETE' AND before_stats.analysis_id IS DISTINCT FROM source_row.id) THEN
    UPDATE store_stats SET saved_analysis_count=saved_analysis_count+count_change,
      legacy_status_counts=sellens_change_counter(legacy_status_counts,legacy_key,count_change),
      updated_at=clock_timestamp()
    WHERE store_id=scope_id;
    RETURN NULL;
  END IF;

  IF TG_OP='INSERT' THEN
    latest_row := source_row;
  ELSE
    SELECT * INTO latest_row FROM product_analyses
    WHERE product_id=source_row.product_id ORDER BY analyzed_at DESC,id DESC LIMIT 1;
  END IF;
  DELETE FROM store_current_analysis WHERE product_id=source_row.product_id;
  IF latest_row.id IS NOT NULL THEN
    INSERT INTO store_current_analysis
    SELECT latest_row.product_id,scope_id,latest_row.id,latest_row.analyzed_at,latest_row.status,
      latest_row.status_schema_version='ml_v2',latest_row.reference_sold IS NOT NULL,latest_row.priority_score,
      count(*)::int, count(*) FILTER (WHERE status='in_progress')::int,
      count(*) FILTER (WHERE status='proposed')::int
    FROM improvement_actions
    WHERE analysis_id=latest_row.id AND status IN ('proposed','accepted','in_progress')
    RETURNING * INTO after_stats;
  END IF;

  UPDATE store_stats SET
    saved_analysis_count=saved_analysis_count+count_change,
    analyzed_product_count=analyzed_product_count+(after_stats.analysis_id IS NOT NULL)::int-(before_stats.analysis_id IS NOT NULL)::int,
    reference_product_count=reference_product_count+coalesce(after_stats.has_reference::int,0)-coalesce(before_stats.has_reference::int,0),
    review_product_count=review_product_count+coalesce((after_stats.open_count>0)::int,0)-coalesce((before_stats.open_count>0)::int,0),
    ml_product_count=ml_product_count+coalesce(after_stats.is_ml::int,0)-coalesce(before_stats.is_ml::int,0),
    open_suggestion_count=open_suggestion_count+coalesce(after_stats.open_count,0)-coalesce(before_stats.open_count,0),
    in_progress_count=store_stats.in_progress_count+coalesce(after_stats.in_progress_count,0)-coalesce(before_stats.in_progress_count,0),
    pending_review_count=pending_review_count+coalesce(after_stats.proposed_count,0)-coalesce(before_stats.proposed_count,0),
    status_counts=sellens_change_counter(sellens_change_counter(status_counts,before_stats.status,-1),after_stats.status,1),
    legacy_status_counts=sellens_change_counter(legacy_status_counts,legacy_key,count_change),
    updated_at=clock_timestamp()
  WHERE store_id=scope_id;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION sellens_track_action_stats() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  scope_id bigint;
  product_archived boolean;
  saved_id bigint;
  old_status text;
  new_status text;
  proposed_delta integer;
  progress_delta integer;
  open_delta integer;
  next_open integer;
  review_delta integer := 0;
BEGIN
  IF TG_OP<>'INSERT' THEN old_status := OLD.status; saved_id := OLD.analysis_id; END IF;
  IF TG_OP<>'DELETE' THEN new_status := NEW.status; saved_id := NEW.analysis_id; END IF;
  proposed_delta := coalesce((new_status='proposed')::int,0)-coalesce((old_status='proposed')::int,0);
  progress_delta := coalesce((new_status='in_progress')::int,0)-coalesce((old_status='in_progress')::int,0);
  open_delta := coalesce((new_status IN ('proposed','accepted','in_progress'))::int,0)
    -coalesce((old_status IN ('proposed','accepted','in_progress'))::int,0);
  IF proposed_delta=0 AND progress_delta=0 AND open_delta=0 THEN RETURN NULL; END IF;

  SELECT p.store_id, p.archived_at IS NOT NULL INTO STRICT scope_id, product_archived
  FROM products p JOIN product_analyses a ON a.product_id=p.id WHERE a.id=saved_id;
  IF product_archived THEN RETURN NULL; END IF;
  PERFORM 1 FROM store_stats WHERE store_id=scope_id FOR NO KEY UPDATE;
  UPDATE store_current_analysis SET open_count=open_count+open_delta,
    in_progress_count=in_progress_count+progress_delta, proposed_count=proposed_count+proposed_delta
  WHERE analysis_id=saved_id RETURNING open_count INTO next_open;
  IF FOUND THEN
    review_delta := (next_open>0)::int-(next_open-open_delta>0)::int;
  ELSE
    progress_delta := 0;
    open_delta := 0;
  END IF;
  UPDATE store_stats SET
    proposed_count=proposed_count+proposed_delta,
    open_suggestion_count=open_suggestion_count+open_delta,
    in_progress_count=in_progress_count+progress_delta,
    pending_review_count=pending_review_count+CASE WHEN next_open IS NULL THEN 0 ELSE proposed_delta END,
    review_product_count=review_product_count+review_delta,
    updated_at=clock_timestamp()
  WHERE store_id=scope_id;
  RETURN NULL;
END $$;
