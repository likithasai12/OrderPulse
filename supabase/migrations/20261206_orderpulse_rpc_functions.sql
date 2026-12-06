-- ============================================================================
-- OrderPulse Complete Non-Destructive RPC & Security Migration
-- Implements:
--   1. public.get_public_order_tracking
--   2. public.admin_update_order_status
--   3. public.admin_create_order
-- Plus supporting helpers (is_admin, mask_shipping_destination), non-destructive
-- idempotency column/index, RLS policies, strict permissions, and schema reload.
--
-- Safe for existing databases:
--   - Does NOT drop tables, drop existing triggers, or delete/truncate data.
-- Execute in Supabase Dashboard -> SQL Editor for your OrderPulse project.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. NON-DESTRUCTIVE SCHEMA SUPPORT FOR IDEMPOTENCY & INDEXES
-- ----------------------------------------------------------------------------

ALTER TABLE public.order_status_history
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE INDEX IF NOT EXISTS idx_orders_order_id_upper
  ON public.orders (upper(order_id));

CREATE INDEX IF NOT EXISTS idx_orders_current_status
  ON public.orders (current_status);

CREATE INDEX IF NOT EXISTS idx_orders_order_date_desc
  ON public.orders (order_date DESC);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order_updated
  ON public.order_status_history (order_id, updated_at ASC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_order_status_history_idempotency
  ON public.order_status_history (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. HELPER FUNCTIONS
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_profiles ap
    WHERE ap.id = auth.uid()
      AND ap.role IN ('admin', 'super_admin')
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.mask_shipping_destination(p_address TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_parts TEXT[];
  v_count INTEGER;
  v_city TEXT;
  v_region TEXT;
BEGIN
  IF p_address IS NULL OR btrim(p_address) = '' THEN
    RETURN NULL;
  END IF;

  v_parts := regexp_split_to_array(btrim(p_address), '\s*,\s*');
  v_count := array_length(v_parts, 1);

  IF v_count IS NULL OR v_count < 2 THEN
    RETURN NULL;
  END IF;

  IF v_count = 2 THEN
    v_city := btrim(v_parts[2]);
    RETURN NULLIF(v_city, '');
  END IF;

  v_city := btrim(v_parts[2]);
  v_region := btrim(regexp_replace(v_parts[3], '\s+\d{4,10}(?:-\d{4})?$', ''));

  IF v_city <> '' AND v_region <> '' THEN
    RETURN v_city || ', ' || v_region;
  ELSIF v_city <> '' THEN
    RETURN v_city;
  END IF;

  RETURN NULL;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (RLS) & TABLE PERMISSIONS
-- ----------------------------------------------------------------------------

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_profiles ENABLE ROW LEVEL SECURITY;

-- Protect sensitive customer & admin tables from direct anonymous access
REVOKE ALL ON public.orders FROM anon;
REVOKE ALL ON public.order_status_history FROM anon;
REVOKE ALL ON public.admin_profiles FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.orders TO authenticated;
GRANT SELECT, INSERT ON public.order_status_history TO authenticated;
GRANT SELECT ON public.admin_profiles TO authenticated;

DROP POLICY IF EXISTS "Admins can view all orders" ON public.orders;
CREATE POLICY "Admins can view all orders"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can insert orders" ON public.orders;
CREATE POLICY "Admins can insert orders"
  ON public.orders
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update orders" ON public.orders;
CREATE POLICY "Admins can update orders"
  ON public.orders
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete orders" ON public.orders;
CREATE POLICY "Admins can delete orders"
  ON public.orders
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can view order status history" ON public.order_status_history;
CREATE POLICY "Admins can view order status history"
  ON public.order_status_history
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can insert order status history" ON public.order_status_history;
CREATE POLICY "Admins can insert order status history"
  ON public.order_status_history
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can read own profile" ON public.admin_profiles;
CREATE POLICY "Admins can read own profile"
  ON public.admin_profiles
  FOR SELECT
  TO authenticated
  USING (id = auth.uid() AND public.is_admin());

-- ----------------------------------------------------------------------------
-- 4. RPC 1: public.get_public_order_tracking(p_order_id TEXT)
--    Called by js/track.js
--    Returns ONLY non-sensitive tracking data and status history.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_public_order_tracking(p_order_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_normalized_id TEXT;
  v_order public.orders%ROWTYPE;
  v_history JSONB;
BEGIN
  v_normalized_id := upper(btrim(coalesce(p_order_id, '')));
  IF v_normalized_id = '' THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE upper(o.order_id) = v_normalized_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', h.id,
        'status', h.status,
        'message', h.message,
        'updated_at', h.updated_at
      )
      ORDER BY h.updated_at ASC, h.id ASC
    ),
    '[]'::jsonb
  )
  INTO v_history
  FROM public.order_status_history h
  WHERE h.order_id = v_order.id;

  RETURN jsonb_build_object(
    'found', true,
    'order', jsonb_build_object(
      'order_id', v_order.order_id,
      'customer_name', v_order.customer_name,
      'product_name', v_order.product_name,
      'product_image', v_order.product_image,
      'quantity', v_order.quantity,
      'total_amount', v_order.total_amount,
      'shipping_destination', public.mask_shipping_destination(v_order.shipping_address),
      'order_date', v_order.order_date,
      'expected_delivery_date', v_order.expected_delivery_date,
      'current_status', v_order.current_status,
      'updated_at', v_order.updated_at
    ),
    'history', v_history
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_order_tracking(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_order_tracking(TEXT) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. RPC 2: public.admin_update_order_status(...)
--    Called by js/adminDashboard.js
--    Preserves any existing AFTER UPDATE status history trigger without duplicates.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_update_order_status(
  p_order_uuid UUID,
  p_new_status TEXT,
  p_message TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID;
  v_order public.orders%ROWTYPE;
  v_clean_msg TEXT;
  v_clean_key TEXT;
  v_existing_history public.order_status_history%ROWTYPE;
  v_latest_history public.order_status_history%ROWTYPE;
  v_prev_history_id UUID;
  v_trigger_history public.order_status_history%ROWTYPE;
  v_inserted_history public.order_status_history%ROWTYPE;
BEGIN
  v_admin_id := auth.uid();
  IF v_admin_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Administrator privileges required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_order_uuid IS NULL THEN
    RAISE EXCEPTION 'Order UUID is required.'
      USING ERRCODE = '22023';
  END IF;

  IF p_new_status NOT IN (
    'Order Placed',
    'Confirmed',
    'Processing',
    'Shipped',
    'Out for Delivery',
    'Delivered',
    'Cancelled'
  ) THEN
    RAISE EXCEPTION 'Invalid order status: %', p_new_status
      USING ERRCODE = '22023';
  END IF;

  v_clean_msg := NULLIF(btrim(coalesce(p_message, '')), '');
  v_clean_key := NULLIF(btrim(coalesce(p_idempotency_key, '')), '');

  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_uuid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.'
      USING ERRCODE = 'P0002';
  END IF;

  -- Guard 1: Idempotent replay prevention
  IF v_clean_key IS NOT NULL THEN
    SELECT *
    INTO v_existing_history
    FROM public.order_status_history h
    WHERE h.idempotency_key = v_clean_key
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'updated', false,
        'duplicate_prevented', true,
        'reason', 'Idempotent replay ignored.',
        'order', to_jsonb(v_order),
        'history_entry', to_jsonb(v_existing_history)
      );
    END IF;
  END IF;

  -- Guard 2: Consecutive identical status + message prevention
  SELECT *
  INTO v_latest_history
  FROM public.order_status_history h
  WHERE h.order_id = v_order.id
  ORDER BY h.updated_at DESC, h.id DESC
  LIMIT 1;

  v_prev_history_id := v_latest_history.id;

  IF v_order.current_status = p_new_status
     AND FOUND
     AND v_latest_history.status = p_new_status
     AND coalesce(btrim(v_latest_history.message), '') = coalesce(v_clean_msg, '') THEN
    RETURN jsonb_build_object(
      'updated', false,
      'duplicate_prevented', true,
      'reason', 'Order already has this status and update message.',
      'order', to_jsonb(v_order),
      'history_entry', to_jsonb(v_latest_history)
    );
  END IF;

  UPDATE public.orders
  SET
    current_status = p_new_status,
    updated_at = now()
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  -- Preserve any existing automatic AFTER UPDATE status history trigger without creating duplicates
  SELECT *
  INTO v_trigger_history
  FROM public.order_status_history h
  WHERE h.order_id = v_order.id
    AND h.status = p_new_status
    AND (v_prev_history_id IS NULL OR h.id <> v_prev_history_id)
  ORDER BY h.updated_at DESC, h.id DESC
  LIMIT 1;

  IF FOUND THEN
    UPDATE public.order_status_history
    SET
      message = coalesce(v_clean_msg, message),
      updated_by = coalesce(updated_by, v_admin_id),
      idempotency_key = coalesce(idempotency_key, v_clean_key)
    WHERE id = v_trigger_history.id
    RETURNING * INTO v_inserted_history;
  ELSE
    INSERT INTO public.order_status_history (
      order_id,
      status,
      message,
      updated_at,
      updated_by,
      idempotency_key
    )
    VALUES (
      v_order.id,
      p_new_status,
      v_clean_msg,
      now(),
      v_admin_id,
      v_clean_key
    )
    RETURNING * INTO v_inserted_history;
  END IF;

  RETURN jsonb_build_object(
    'updated', true,
    'duplicate_prevented', false,
    'order', to_jsonb(v_order),
    'history_entry', to_jsonb(v_inserted_history)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_order_status(UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_update_order_status(UUID, TEXT, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_update_order_status(UUID, TEXT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. RPC 3: public.admin_create_order(...)
--    Called by js/adminDashboard.js
--    Preserves any existing AFTER INSERT status history trigger without duplicates.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_create_order(
  p_order_id TEXT,
  p_customer_name TEXT,
  p_customer_email TEXT,
  p_product_name TEXT,
  p_quantity INTEGER,
  p_shipping_address TEXT,
  p_total_amount NUMERIC DEFAULT NULL,
  p_product_image TEXT DEFAULT NULL,
  p_expected_delivery_date DATE DEFAULT NULL,
  p_initial_status TEXT DEFAULT 'Order Placed',
  p_initial_message TEXT DEFAULT 'Order placed and received by OrderPulse.'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID;
  v_clean_order_id TEXT;
  v_clean_customer_name TEXT;
  v_clean_customer_email TEXT;
  v_clean_product_name TEXT;
  v_clean_shipping_address TEXT;
  v_clean_product_image TEXT;
  v_clean_status TEXT;
  v_clean_message TEXT;
  v_order public.orders%ROWTYPE;
  v_history public.order_status_history%ROWTYPE;
BEGIN
  v_admin_id := auth.uid();
  IF v_admin_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Administrator privileges required.'
      USING ERRCODE = '42501';
  END IF;

  v_clean_order_id := upper(btrim(coalesce(p_order_id, '')));
  IF v_clean_order_id = ''
     OR char_length(v_clean_order_id) NOT BETWEEN 3 AND 36
     OR v_clean_order_id !~ '^[A-Z0-9][A-Z0-9_-]*$' THEN
    RAISE EXCEPTION 'Invalid Order ID. Use 3-36 alphanumeric characters, hyphens, or underscores.'
      USING ERRCODE = '22023';
  END IF;

  v_clean_customer_name := btrim(coalesce(p_customer_name, ''));
  IF v_clean_customer_name = '' THEN
    RAISE EXCEPTION 'Customer name is required.'
      USING ERRCODE = '22023';
  END IF;

  v_clean_customer_email := btrim(coalesce(p_customer_email, ''));
  IF v_clean_customer_email = ''
     OR v_clean_customer_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'A valid customer email address is required.'
      USING ERRCODE = '22023';
  END IF;

  v_clean_product_name := btrim(coalesce(p_product_name, ''));
  IF v_clean_product_name = '' THEN
    RAISE EXCEPTION 'Product name is required.'
      USING ERRCODE = '22023';
  END IF;

  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Quantity must be at least 1.'
      USING ERRCODE = '22023';
  END IF;

  IF p_total_amount IS NOT NULL AND p_total_amount < 0 THEN
    RAISE EXCEPTION 'Total amount cannot be negative.'
      USING ERRCODE = '22023';
  END IF;

  v_clean_shipping_address := btrim(coalesce(p_shipping_address, ''));
  IF v_clean_shipping_address = '' THEN
    RAISE EXCEPTION 'Shipping address is required.'
      USING ERRCODE = '22023';
  END IF;

  v_clean_status := coalesce(NULLIF(btrim(coalesce(p_initial_status, '')), ''), 'Order Placed');
  IF v_clean_status NOT IN (
    'Order Placed',
    'Confirmed',
    'Processing',
    'Shipped',
    'Out for Delivery',
    'Delivered',
    'Cancelled'
  ) THEN
    RAISE EXCEPTION 'Unsupported initial order status: %', v_clean_status
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.orders o
    WHERE upper(o.order_id) = v_clean_order_id
  ) THEN
    RAISE EXCEPTION 'Order ID % already exists.', v_clean_order_id
      USING ERRCODE = '23505';
  END IF;

  v_clean_product_image := NULLIF(btrim(coalesce(p_product_image, '')), '');
  v_clean_message := NULLIF(btrim(coalesce(p_initial_message, '')), '');

  INSERT INTO public.orders (
    order_id,
    customer_name,
    customer_email,
    product_name,
    product_image,
    quantity,
    total_amount,
    shipping_address,
    order_date,
    expected_delivery_date,
    current_status
  )
  VALUES (
    v_clean_order_id,
    v_clean_customer_name,
    v_clean_customer_email,
    v_clean_product_name,
    v_clean_product_image,
    p_quantity,
    p_total_amount,
    v_clean_shipping_address,
    now(),
    p_expected_delivery_date,
    v_clean_status
  )
  RETURNING * INTO v_order;

  -- Preserve any existing automatic AFTER INSERT status history trigger without creating duplicates
  SELECT *
  INTO v_history
  FROM public.order_status_history h
  WHERE h.order_id = v_order.id
  ORDER BY h.updated_at DESC, h.id DESC
  LIMIT 1;

  IF FOUND THEN
    IF (v_clean_message IS NOT NULL AND coalesce(btrim(v_history.message), '') IS DISTINCT FROM v_clean_message)
       OR (v_history.updated_by IS NULL AND v_admin_id IS NOT NULL) THEN
      UPDATE public.order_status_history
      SET
        message = coalesce(v_clean_message, message),
        updated_by = coalesce(updated_by, v_admin_id)
      WHERE id = v_history.id
      RETURNING * INTO v_history;
    END IF;
  ELSE
    INSERT INTO public.order_status_history (
      order_id,
      status,
      message,
      updated_at,
      updated_by
    )
    VALUES (
      v_order.id,
      v_order.current_status,
      v_clean_message,
      v_order.order_date,
      v_admin_id
    )
    RETURNING * INTO v_history;
  END IF;

  RETURN jsonb_build_object(
    'order', to_jsonb(v_order),
    'history_entry', to_jsonb(v_history)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_create_order(TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, TEXT, DATE, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_create_order(TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, TEXT, DATE, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_create_order(TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, NUMERIC, TEXT, DATE, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. REFRESH POSTGREST SCHEMA CACHE
-- ----------------------------------------------------------------------------

NOTIFY pgrst, 'reload schema';
