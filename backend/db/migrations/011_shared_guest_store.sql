-- One durable demo per configured template. Legacy private copies keep
-- their session FK and expire normally. They never become the shared store.
ALTER TABLE sellens_demo.trials
  ALTER COLUMN session_hash DROP NOT NULL,
  ADD COLUMN template_user_id bigint UNIQUE REFERENCES public.users(id),
  ADD COLUMN revision bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT trial_ownership CHECK (num_nonnulls(session_hash,template_user_id)=1);

CREATE TABLE sellens_demo.guest_sessions (
  session_hash char(64) PRIMARY KEY REFERENCES public.sellens_sessions(token_hash) ON DELETE CASCADE,
  trial_id bigint NOT NULL REFERENCES sellens_demo.trials(id) ON DELETE CASCADE
);
CREATE INDEX guest_sessions_trial ON sellens_demo.guest_sessions(trial_id);

CREATE OR REPLACE VIEW sellens_demo.users AS
  SELECT t.id, u.full_name, u.role, u.is_active, t.created_at
  FROM sellens_demo.trials t JOIN public.users u ON u.id=t.template_user_id
  WHERE t.id=sellens_demo.current_trial();

CREATE OR REPLACE VIEW sellens_demo.sellens_sessions AS
  SELECT g.trial_id AS user_id, s.token_hash, s.expires_at
  FROM sellens_demo.guest_sessions g JOIN public.sellens_sessions s ON s.token_hash=g.session_hash
  WHERE g.trial_id=sellens_demo.current_trial();

CREATE FUNCTION sellens_demo.open_shared_store(session_key text) RETURNS bigint
LANGUAGE plpgsql SET search_path = pg_catalog, sellens_demo AS $$
DECLARE
  template_id bigint;
  demo_id bigint;
BEGIN
  SELECT s.user_id INTO STRICT template_id FROM public.sellens_sessions s
    WHERE s.token_hash=session_key AND s.expires_at>now();
  SELECT id INTO demo_id FROM trials WHERE template_user_id=template_id;
  IF demo_id IS NULL THEN
    -- Serialize first logins only. Under READ COMMITTED the second lookup
    -- sees the workspace committed by the first login while we waited.
    PERFORM pg_advisory_xact_lock(736551003);
    SELECT id INTO demo_id FROM trials WHERE template_user_id=template_id;
    IF demo_id IS NULL THEN
      -- Hold the store counters stable while copying the template.
      PERFORM 1 FROM public.store_stats st JOIN public.stores s ON s.id=st.store_id
        WHERE s.owner_user_id=template_id FOR SHARE OF st;
      demo_id := sellens_demo.start_trial(session_key);
      UPDATE trials SET session_hash=NULL, template_user_id=template_id WHERE id=demo_id;
    END IF;
  END IF;
  INSERT INTO guest_sessions(session_hash,trial_id) VALUES(session_key,demo_id);
  RETURN demo_id;
END $$;
REVOKE ALL ON FUNCTION sellens_demo.open_shared_store(text) FROM PUBLIC;

-- Visible to other browsers only after the seller transaction commits.
CREATE FUNCTION sellens_demo.bump_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('sellens.seeding',true) IS DISTINCT FROM 'on' THEN
    UPDATE sellens_demo.trials SET revision=revision+1 WHERE id=sellens_demo.current_trial();
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER demo_product_change AFTER INSERT OR UPDATE OR DELETE ON sellens_demo.data_products
  FOR EACH STATEMENT EXECUTE FUNCTION sellens_demo.bump_revision();
CREATE TRIGGER demo_analysis_change AFTER INSERT ON sellens_demo.data_product_analyses
  FOR EACH STATEMENT EXECUTE FUNCTION sellens_demo.bump_revision();
CREATE TRIGGER demo_action_change AFTER INSERT OR UPDATE OR DELETE ON sellens_demo.data_improvement_actions
  FOR EACH STATEMENT EXECUTE FUNCTION sellens_demo.bump_revision();
