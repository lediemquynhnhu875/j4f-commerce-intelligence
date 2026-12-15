-- An isolated workspace per guest session. Nothing here creates a public
-- user/store or changes the append-only history of the template.
CREATE SCHEMA sellens_demo;
REVOKE ALL ON SCHEMA sellens_demo FROM PUBLIC;

CREATE TABLE sellens_demo.trials (
  id bigint GENERATED ALWAYS AS IDENTITY (START WITH 1000000000000) PRIMARY KEY,
  session_hash char(64) NOT NULL UNIQUE
    REFERENCES public.sellens_sessions(token_hash) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION sellens_demo.current_trial() RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('sellens.trial_id', true), '')::bigint
$$;

-- Never copy account credentials. Session and account checks still refer to
-- the original active account. The seller ID exposed to clients is per trial.
CREATE VIEW sellens_demo.users AS
  SELECT t.id, u.full_name, u.role, u.is_active, t.created_at
  FROM sellens_demo.trials t JOIN public.sellens_sessions s ON s.token_hash=t.session_hash
  JOIN public.users u ON u.id=s.user_id
  WHERE t.id=sellens_demo.current_trial();
CREATE VIEW sellens_demo.sellens_sessions AS
  SELECT t.id AS user_id, s.token_hash, s.expires_at
  FROM sellens_demo.trials t JOIN public.sellens_sessions s ON s.token_hash=t.session_hash
  WHERE t.id=sellens_demo.current_trial();

-- Preserve source IDs (including analysis links and frozen evidence). New
-- records use independent identity sequences. The session FK removes the
-- whole copy on logout or expiry cleanup. No per-login DDL is required.
DO $$
DECLARE
  rel text;
  pk text;
  cols text;
BEGIN
  FOREACH rel IN ARRAY ARRAY['stores','categories','products','analysis_runs',
    'product_analyses','improvement_actions','action_history','store_stats','store_current_analysis']
  LOOP
    pk := CASE rel WHEN 'store_stats' THEN 'store_id'
                   WHEN 'store_current_analysis' THEN 'product_id' ELSE 'id' END;
    EXECUTE format('CREATE TABLE sellens_demo.%I (
      LIKE public.%I INCLUDING DEFAULTS INCLUDING IDENTITY INCLUDING CONSTRAINTS,
      trial_id bigint NOT NULL DEFAULT sellens_demo.current_trial()
        REFERENCES sellens_demo.trials(id) ON DELETE CASCADE,
      PRIMARY KEY (trial_id, %I))', 'data_'||rel, rel, pk);
    IF pk='id' THEN
      EXECUTE format('ALTER TABLE sellens_demo.%I ALTER COLUMN id RESTART WITH 1000000000000', 'data_'||rel);
    END IF;
    SELECT string_agg(quote_ident(attname),', ' ORDER BY attnum) INTO cols
      FROM pg_attribute WHERE attrelid=('public.'||rel)::regclass AND attnum>0 AND NOT attisdropped;
    IF rel IN ('analysis_runs','categories') THEN cols:=cols||', trial_id'; END IF;
    EXECUTE format('CREATE VIEW sellens_demo.%I AS SELECT %s FROM sellens_demo.%I
      WHERE trial_id=sellens_demo.current_trial() WITH CASCADED CHECK OPTION',rel,cols,'data_'||rel);
  END LOOP;
END $$;
CREATE UNIQUE INDEX trial_run_key ON sellens_demo.data_analysis_runs(trial_id,run_key);
CREATE UNIQUE INDEX trial_category_code ON sellens_demo.data_categories(trial_id,code);
CREATE INDEX trial_analysis_product ON sellens_demo.data_product_analyses(trial_id,product_id,analyzed_at DESC,id DESC);
CREATE INDEX trial_work_analysis ON sellens_demo.data_improvement_actions(trial_id,analysis_id);
CREATE INDEX trial_work_history ON sellens_demo.data_action_history(trial_id,action_id);
CREATE UNIQUE INDEX trial_current_analysis ON sellens_demo.data_store_current_analysis(trial_id,analysis_id);
CREATE INDEX trial_products_category ON sellens_demo.data_products(trial_id,category_id);
ALTER TABLE sellens_demo.data_products ADD FOREIGN KEY (trial_id,category_id)
  REFERENCES sellens_demo.data_categories(trial_id,id);

-- The existing trigger functions use the transaction's search path. Their
-- unqualified reads and writes resolve exclusively to the trial views.
CREATE FUNCTION sellens_demo.sellens_change_counter(jsonb,text,integer)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT public.sellens_change_counter($1,$2,$3)
$$;
CREATE TRIGGER trial_products AFTER INSERT OR UPDATE OF category_id,archived_at
  ON sellens_demo.data_products FOR EACH ROW
  WHEN (current_setting('sellens.seeding',true) IS DISTINCT FROM 'on')
  EXECUTE FUNCTION public.sellens_track_product_stats();
CREATE TRIGGER trial_analyses AFTER INSERT ON sellens_demo.data_product_analyses FOR EACH ROW
  WHEN (current_setting('sellens.seeding',true) IS DISTINCT FROM 'on')
  EXECUTE FUNCTION public.sellens_track_analysis_stats();
CREATE TRIGGER trial_actions AFTER INSERT OR UPDATE OF status ON sellens_demo.data_improvement_actions
  FOR EACH ROW WHEN (current_setting('sellens.seeding',true) IS DISTINCT FROM 'on')
  EXECUTE FUNCTION public.sellens_track_action_stats();
CREATE TRIGGER trial_original BEFORE UPDATE ON sellens_demo.data_improvement_actions
  FOR EACH ROW EXECUTE FUNCTION public.sellens_keep_original_suggestion();

-- The caller supplies only a newly created session hash. Resolve its active
-- template through the session and copy a consistent snapshot in one transaction.
CREATE FUNCTION sellens_demo.start_trial(session_key text) RETURNS bigint
LANGUAGE plpgsql SET search_path = pg_catalog, sellens_demo AS $$
DECLARE
  trial bigint;
  source_store bigint;
  template_owner bigint;
BEGIN
  SELECT s.id,u.id INTO STRICT source_store,template_owner
  FROM public.sellens_sessions se JOIN public.users u ON u.id=se.user_id
  JOIN public.stores s ON s.owner_user_id=u.id
  WHERE se.token_hash=session_key AND se.expires_at>now()
    AND u.is_active AND u.role='reviewer' AND s.is_active;
  INSERT INTO trials(session_hash) VALUES(session_key) RETURNING id INTO trial;
  PERFORM set_config('sellens.seeding','on',true);
  INSERT INTO data_stores SELECT s.*,trial FROM public.stores s WHERE s.id=source_store;
  UPDATE data_stores SET owner_user_id=trial WHERE trial_id=trial;
  INSERT INTO data_categories SELECT c.*,trial FROM public.categories c
    WHERE EXISTS (SELECT 1 FROM public.products p WHERE p.store_id=source_store AND p.category_id=c.id);
  INSERT INTO data_products SELECT p.*,trial FROM public.products p WHERE p.store_id=source_store;
  INSERT INTO data_product_analyses SELECT a.*,trial FROM public.product_analyses a
    JOIN public.products p ON p.id=a.product_id WHERE p.store_id=source_store;
  INSERT INTO data_analysis_runs SELECT r.*,trial FROM public.analysis_runs r
    WHERE r.id IN (SELECT run_id FROM data_product_analyses WHERE trial_id=trial);
  INSERT INTO data_improvement_actions SELECT w.*,trial FROM public.improvement_actions w
    JOIN data_product_analyses a ON a.id=w.analysis_id WHERE a.trial_id=trial;
  UPDATE data_improvement_actions SET assigned_to=trial
    WHERE trial_id=trial AND assigned_to=template_owner;
  INSERT INTO data_action_history SELECT h.*,trial FROM public.action_history h
    JOIN data_improvement_actions w ON w.id=h.action_id WHERE w.trial_id=trial;
  INSERT INTO data_store_stats SELECT st.*,trial FROM public.store_stats st WHERE st.store_id=source_store;
  INSERT INTO data_store_current_analysis SELECT c.*,trial FROM public.store_current_analysis c WHERE c.store_id=source_store;
  PERFORM set_config('sellens.seeding','off',true);
  RETURN trial;
END $$;
REVOKE ALL ON FUNCTION sellens_demo.start_trial(text) FROM PUBLIC;
