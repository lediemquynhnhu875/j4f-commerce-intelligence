-- Run against a disposable database with the migrations applied.
-- Roll back all fixture rows. PostgreSQL sequences still advance.
BEGIN;
DO $$
DECLARE
  owner_id bigint;
  shop bigint;
  sku bigint;
  guest_a bigint;
  guest_b bigint;
  key_a text := repeat(md5(random()::text),2);
  key_b text := repeat(md5(random()::text),2);
BEGIN
  INSERT INTO public.users(full_name,email,password_hash)
  VALUES ('Trial test',key_a||'@example.invalid','disabled') RETURNING id INTO owner_id;
  SELECT id INTO STRICT shop FROM public.stores WHERE owner_user_id=owner_id;
  INSERT INTO public.products(store_id,name) VALUES(shop,'Original') RETURNING id INTO sku;
  INSERT INTO public.sellens_sessions(token_hash,user_id,expires_at)
  VALUES(key_a,owner_id,now()+interval '1 hour'),(key_b,owner_id,now()+interval '1 hour');
  guest_a := sellens_demo.open_shared_store(key_a);
  guest_b := sellens_demo.open_shared_store(key_b);
  IF guest_a<>guest_b THEN RAISE EXCEPTION 'Guests must share a store'; END IF;
  SET LOCAL search_path TO pg_catalog, sellens_demo;
  PERFORM set_config('sellens.trial_id',guest_a::text,true);
  UPDATE products SET name='Guest A' WHERE id=sku;
  IF NOT FOUND THEN RAISE EXCEPTION 'Missing copy'; END IF;
  INSERT INTO products(store_id,name) VALUES(shop,'New item');
  INSERT INTO product_analyses(product_id,pipeline_version,input_snapshot_json,config_json)
    VALUES(sku,'test','{}','{}');
  INSERT INTO improvement_actions(analysis_id,type,title,original_suggestion_json)
    SELECT id,'review_price','Shared task','{}' FROM product_analyses WHERE product_id=sku;
  IF NOT EXISTS (SELECT 1 FROM store_stats WHERE product_count=2 AND open_suggestion_count=1)
    THEN RAISE EXCEPTION 'Guest statistics mismatch'; END IF;

  PERFORM set_config('sellens.trial_id',guest_b::text,true);
  IF NOT EXISTS (SELECT 1 FROM products WHERE id=sku AND name='Guest A')
    OR NOT EXISTS (SELECT 1 FROM improvement_actions WHERE title='Shared task')
    OR NOT EXISTS (SELECT 1 FROM store_stats WHERE product_count=2 AND open_suggestion_count=1)
    OR NOT EXISTS (SELECT 1 FROM trials WHERE id=guest_b AND revision>0)
    THEN RAISE EXCEPTION 'Guest B cannot see changes'; END IF;
  UPDATE products SET archived_at=now() WHERE id=sku;
  IF NOT EXISTS (SELECT 1 FROM public.products WHERE id=sku AND archived_at IS NULL AND name='Original')
    OR NOT EXISTS (SELECT 1 FROM public.store_stats WHERE store_id=shop AND product_count=1 AND open_suggestion_count=0)
    THEN RAISE EXCEPTION 'Template changed'; END IF;

  DELETE FROM public.sellens_sessions WHERE token_hash=key_a;
  IF EXISTS (SELECT 1 FROM sellens_sessions WHERE token_hash=key_a)
    OR NOT EXISTS (SELECT 1 FROM sellens_sessions WHERE token_hash=key_b)
    OR NOT EXISTS (SELECT 1 FROM product_analyses WHERE product_id=sku)
    OR NOT EXISTS (SELECT 1 FROM products WHERE id=sku AND archived_at IS NOT NULL)
    THEN RAISE EXCEPTION 'Guest cleanup mismatch'; END IF;
  DELETE FROM public.sellens_sessions WHERE token_hash=key_b;
  IF NOT EXISTS (SELECT 1 FROM products WHERE id=sku AND archived_at IS NOT NULL)
    THEN RAISE EXCEPTION 'Demo lost when last guest left'; END IF;
END $$;
ROLLBACK;
