BEGIN;
SET LOCAL lock_timeout = '4s';

-- Preserve the original product_id for basket fingerprints, callbacks and audit.
-- Existing inserts and all active lifecycle transitions derive a live FK automatically.
ALTER TABLE public.checkout_items
  ADD COLUMN catalog_detached boolean NOT NULL DEFAULT false,
  ADD COLUMN catalog_product_id uuid GENERATED ALWAYS AS
    (CASE WHEN NOT catalog_detached THEN product_id END) STORED,
  ADD CONSTRAINT checkout_detached_only_released CHECK
    (NOT catalog_detached OR reservation_status = 'released'),
  ADD CONSTRAINT checkout_items_catalog_product_fkey FOREIGN KEY (catalog_product_id)
    REFERENCES public.products(id),
  DROP CONSTRAINT checkout_items_product_id_fkey;
CREATE INDEX checkout_items_catalog_product_idx ON public.checkout_items(catalog_product_id);

CREATE TABLE public.product_deletions (
  request_id uuid PRIMARY KEY,
  product_ids uuid[] NOT NULL
);
CREATE TABLE public.product_cleanup_files (
  name text PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES public.product_deletions,
  done boolean NOT NULL DEFAULT false,
  lease_id uuid,
  available_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX product_cleanup_request_idx ON public.product_cleanup_files(request_id);
CREATE INDEX product_cleanup_ready_idx ON public.product_cleanup_files(available_at) WHERE NOT done;

-- A variant upload can already be between its ownership check and Storage write.
CREATE TABLE public.product_image_writers (
  token uuid PRIMARY KEY,
  product_id uuid REFERENCES public.products(id) ON DELETE CASCADE,
  -- The main upload on create precedes insertion of the new product.
  creating_product_id uuid,
  master_names text[] NOT NULL DEFAULT '{}',
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  CHECK (num_nonnulls(product_id, creating_product_id) = 1)
);
CREATE INDEX product_image_writers_product_idx ON public.product_image_writers(product_id);
CREATE UNIQUE INDEX product_image_writers_creating_idx ON public.product_image_writers(creating_product_id)
  WHERE creating_product_id IS NOT NULL;
CREATE INDEX product_image_writers_expiry_idx ON public.product_image_writers(expires_at)
  WHERE creating_product_id IS NOT NULL;
ALTER TABLE public.product_deletions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_cleanup_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_image_writers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_deletions, public.product_cleanup_files, public.product_image_writers
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.product_deletions TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.product_cleanup_files TO service_role;
GRANT SELECT, INSERT, DELETE ON public.product_image_writers TO service_role;
GRANT UPDATE(expires_at) ON public.product_image_writers TO service_role;

-- Accept only the application's flat UUID namespace. For ownership, recognize
-- alternate hosts and variant URLs too. Never generate a deletion from those aliases.
CREATE FUNCTION public.product_image_master_key(url text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = '' AS $$
DECLARE
  path text := split_part(split_part(url,'?',1),'#',1);
  escape text;
  octet integer;
BEGIN
  FOR escape IN SELECT DISTINCT m[1] FROM regexp_matches(path,'(%[0-9a-fA-F]{2})','g') m LOOP
    octet := get_byte(decode(substr(escape,2),'hex'),0);
    IF octet BETWEEN 32 AND 126 THEN path := replace(path,escape,chr(octet)); END IF;
  END LOOP;
  RETURN (regexp_match(path,
    '/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}-product-image)(?:-w(?:128|384|768|1280))?\.webp$'))[1] || '.webp';
END
$$;
CREATE INDEX product_images_cleanup_master_idx
  ON public.product_images (public.product_image_master_key(image_url));

CREATE FUNCTION public.protect_retired_product_image() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.product_cleanup_files
             WHERE name = public.product_image_master_key(NEW.image_url)) THEN
    RAISE EXCEPTION 'catalog:image_retired';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER product_image_retired_guard BEFORE INSERT OR UPDATE OF image_url
  ON public.product_images FOR EACH ROW EXECUTE FUNCTION public.protect_retired_product_image();

-- A create and its reaper serialize on the same writer. An empty product_ids
-- array marks a recovered create; keep it after cleanup for arbitrarily late INSERTs.
CREATE FUNCTION public.guard_recovered_product_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- A winning INSERT gets a full lease for the subsequent image attachments.
  -- Its row lock and lease extension also roll back if the INSERT fails.
  UPDATE public.product_image_writers
    SET expires_at=greatest(expires_at,clock_timestamp()+interval '15 minutes')
    WHERE creating_product_id=NEW.id;
  IF EXISTS (SELECT FROM public.product_deletions
             WHERE request_id=NEW.id AND product_ids='{}'::uuid[]) THEN
    RAISE EXCEPTION 'catalog:create_expired';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_recovered_product_insert() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER product_recovered_create_guard BEFORE INSERT ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.guard_recovered_product_insert();

-- Both callers hold the product_images write lock until their transaction commits.
CREATE FUNCTION public.enqueue_product_cleanup(p_request uuid, p_masters text[], p_removing uuid[])
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  INSERT INTO public.product_cleanup_files(name,request_id)
  SELECT left(master,-5) || suffix, p_request FROM unnest(p_masters) AS keys(master)
    CROSS JOIN unnest(ARRAY['.webp','-w128.webp','-w384.webp','-w768.webp','-w1280.webp']) suffix
  WHERE master = public.product_image_master_key('/product-images/' || master)
    AND NOT EXISTS (SELECT FROM public.product_images i
      WHERE (i.product_id=ANY(p_removing)) IS NOT TRUE
        AND public.product_image_master_key(i.image_url)=master)
  ON CONFLICT (name) DO NOTHING
$$;
REVOKE ALL ON FUNCTION public.enqueue_product_cleanup(uuid,text[],uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_product_cleanup(uuid,text[],uuid[]) TO service_role;

CREATE FUNCTION public.delete_catalog_products(p_request uuid, p_ids uuid[], p_image_base text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  ids uuid[];
  saved uuid[];
  removed uuid[];
  masters text[];
BEGIN
  SELECT array_agg(DISTINCT id ORDER BY id) INTO ids FROM unnest(p_ids) id;
  IF p_request IS NULL OR ids IS NULL OR array_position(ids,NULL) IS NOT NULL
     OR p_image_base IS NULL OR p_image_base !~ '^https?://[^/]+/storage/v1/object/public/product-images/$' THEN
    RAISE EXCEPTION 'catalog:invalid';
  END IF;
  INSERT INTO public.product_deletions VALUES (p_request,ids) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    SELECT product_ids INTO saved FROM public.product_deletions WHERE request_id=p_request;
    IF saved IS DISTINCT FROM ids OR EXISTS (SELECT FROM public.products WHERE id=ANY(ids)) THEN
      RAISE EXCEPTION 'catalog:invalid';
    END IF;
    RETURN p_request;
  END IF;

  -- Parent row locks exclude new order/checkout FK references and upload leases.
  -- NOWAIT on lifecycle locks gives priority to an in-flight callback or reservation.
  PERFORM id FROM public.products WHERE id=ANY(ids) ORDER BY id FOR UPDATE NOWAIT;
  IF (SELECT count(*) FROM public.products WHERE id=ANY(ids)) <> cardinality(ids) THEN
    RAISE EXCEPTION 'catalog:missing';
  END IF;
  IF EXISTS (SELECT FROM public.order_items WHERE product_id=ANY(ids)) THEN
    RAISE EXCEPTION 'catalog:order';
  END IF;
  PERFORM c.id FROM public.checkouts c WHERE c.id IN
    (SELECT checkout_id FROM public.checkout_items WHERE catalog_product_id=ANY(ids))
    ORDER BY c.id FOR UPDATE NOWAIT;
  PERFORM a.id FROM public.payment_attempts a WHERE a.id IN
    (SELECT payment_attempt_id FROM public.checkout_items WHERE catalog_product_id=ANY(ids))
    ORDER BY a.id FOR UPDATE NOWAIT;
  PERFORM id FROM public.checkout_items WHERE catalog_product_id=ANY(ids) ORDER BY id FOR UPDATE NOWAIT;
  IF EXISTS (SELECT FROM public.products WHERE id=ANY(ids) AND reserved_quantity IS DISTINCT FROM 0)
    OR EXISTS (
      SELECT FROM public.checkout_items i
      LEFT JOIN public.payment_attempts a ON a.id=i.payment_attempt_id AND a.checkout_id=i.checkout_id
      WHERE i.catalog_product_id=ANY(ids) AND (
        i.reservation_status IS DISTINCT FROM 'released' OR a.status IS DISTINCT FROM 'rejected'
        OR a.dispatch_state IS DISTINCT FROM 'unsent' OR a.review_required IS DISTINCT FROM false
        OR a.bog_order_id IS NOT NULL OR a.redirect_url IS NOT NULL
        OR EXISTS (SELECT FROM public.payment_events e WHERE e.payment_attempt_id=a.id)
        OR EXISTS (SELECT FROM public.payment_attempt_actions h WHERE h.payment_attempt_id=a.id)
      )
    ) THEN RAISE EXCEPTION 'catalog:payment'; END IF;

  IF EXISTS (SELECT FROM public.product_image_writers
             WHERE (product_id=ANY(ids) OR creating_product_id=ANY(ids))
               AND expires_at>clock_timestamp()) THEN
    RAISE EXCEPTION 'catalog:busy';
  END IF;
  -- A short catalog-only lock covers even a concurrent insertion of a previously
  -- absent shared URL. No Storage/network calls run inside this transaction.
  LOCK TABLE public.product_images IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  WITH candidates AS (
    SELECT DISTINCT public.product_image_master_key(image_url) AS master
    FROM public.product_images WHERE product_id=ANY(ids)
      AND image_url = p_image_base || public.product_image_master_key(image_url)
    UNION
    -- A timed-out upload might have reached Storage before inserting its image row.
    SELECT key FROM public.product_image_writers writer, unnest(writer.master_names) key
    WHERE (writer.product_id=ANY(ids) OR writer.creating_product_id=ANY(ids))
  )
  SELECT array_agg(master) INTO masters FROM candidates;
  PERFORM public.enqueue_product_cleanup(p_request, masters, ids);

  UPDATE public.checkout_items SET catalog_detached=true WHERE catalog_product_id=ANY(ids);
  DELETE FROM public.product_image_writers WHERE creating_product_id=ANY(ids);
  WITH deleted AS (DELETE FROM public.products WHERE id=ANY(ids) RETURNING id)
    SELECT array_agg(id ORDER BY id) INTO removed FROM deleted;
  IF removed IS DISTINCT FROM ids THEN RAISE EXCEPTION 'catalog:missing'; END IF;
  RETURN p_request;
END $$;

CREATE FUNCTION public.claim_product_cleanup(p_lease uuid, p_request uuid DEFAULT NULL)
RETURNS TABLE(name text) LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  writer public.product_image_writers%ROWTYPE;
BEGIN
  IF p_request IS NULL THEN
    FOR writer IN
      SELECT w.* FROM public.product_image_writers w
      WHERE w.creating_product_id IS NOT NULL AND w.expires_at<=now()
        AND NOT EXISTS (SELECT FROM public.product_image_writers live
          WHERE live.expires_at>now() AND live.master_names && w.master_names)
      ORDER BY w.expires_at, w.token LIMIT 25 FOR UPDATE SKIP LOCKED
    LOOP
      -- With no excluded owners, even a partially created parent's committed
      -- images are protected. A later attachment of a retired key fails closed.
      LOCK TABLE public.product_images IN SHARE ROW EXCLUSIVE MODE NOWAIT;
      INSERT INTO public.product_deletions(request_id,product_ids)
        VALUES (writer.creating_product_id,'{}');
      PERFORM public.enqueue_product_cleanup(writer.creating_product_id, writer.master_names, '{}');
      DELETE FROM public.product_image_writers WHERE token=writer.token;
    END LOOP;
  END IF;
  RETURN QUERY
  WITH candidates AS (
    SELECT f.name FROM public.product_cleanup_files f
    WHERE (p_request IS NULL OR f.request_id=p_request) AND f.available_at<=now()
      AND (NOT f.done OR EXISTS (SELECT FROM storage.objects o
           WHERE o.bucket_id='product-images' AND o.name=f.name))
      AND NOT EXISTS (SELECT FROM public.product_images i
        WHERE public.product_image_master_key(i.image_url) =
              public.product_image_master_key('/product-images/' || f.name))
    ORDER BY f.available_at, f.name LIMIT 100 FOR UPDATE OF f SKIP LOCKED
  )
  UPDATE public.product_cleanup_files f SET lease_id=p_lease, done=false,
    available_at=now()+interval '5 minutes', attempts=attempts+1
    FROM candidates c WHERE c.name=f.name RETURNING f.name;
END
$$;
CREATE FUNCTION public.finish_product_cleanup(p_lease uuid)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = public, pg_temp AS $$
  UPDATE public.product_cleanup_files f
  SET done=NOT EXISTS (SELECT 1 FROM storage.objects o
                       WHERE o.bucket_id='product-images' AND o.name=f.name),
      lease_id=NULL, available_at=now()+interval '5 minutes'
  WHERE lease_id=p_lease
$$;
REVOKE ALL ON FUNCTION public.finish_product_cleanup(uuid), public.delete_catalog_products(uuid,uuid[],text),
  public.claim_product_cleanup(uuid,uuid),public.protect_retired_product_image() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_product_cleanup(uuid), public.delete_catalog_products(uuid,uuid[],text),
  public.claim_product_cleanup(uuid,uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
