-- ============================================================================
-- OrderPulse – Complete Supabase PostgreSQL Schema, RLS Policies & Secure RPCs
-- Run this script in a dedicated, isolated Supabase project created ONLY for OrderPulse.
-- ============================================================================

-- Enable pgcrypto for gen_random_uuid() if not already enabled
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. TABLES
-- ----------------------------------------------------------------------------

-- Table 1: orders
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  product_name TEXT NOT NULL,
  product_image TEXT,
  quantity INTEGER NOT NULL DEFAULT 1,
  total_amount NUMERIC(12, 2),
  shipping_address TEXT NOT NULL,
  order_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  expected_delivery_date DATE,
  current_status TEXT NOT NULL DEFAULT 'Order Placed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT orders_order_id_format_chk CHECK (
    order_id = upper(btrim(order_id))
    AND char_length(order_id) BETWEEN 3 AND 36
    AND order_id ~ '^[A-Z0-9][A-Z0-9_-]*$'
  ),
  CONSTRAINT orders_customer_name_chk CHECK (char_length(btrim(customer_name)) > 0),
  CONSTRAINT orders_customer_email_chk CHECK (customer_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT orders_product_name_chk CHECK (char_length(btrim(product_name)) > 0),
  CONSTRAINT orders_quantity_chk CHECK (quantity > 0),
  CONSTRAINT orders_total_amount_chk CHECK (total_amount IS NULL OR total_amount >= 0),
  CONSTRAINT orders_shipping_address_chk CHECK (char_length(btrim(shipping_address)) > 0),
  CONSTRAINT orders_current_status_chk CHECK (
    current_status IN (
      'Order Placed',
      'Confirmed',
      'Processing',
      'Shipped',
      'Out for Delivery',
      'Delivered',
      'Cancelled'
    )
  )
);

-- Table 2: order_status_history
CREATE TABLE IF NOT EXISTS public.order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  message TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  idempotency_key TEXT,

  CONSTRAINT order_status_history_status_chk CHECK (
    status IN (
      'Order Placed',
      'Confirmed',
      'Processing',
      'Shipped',
      'Out for Delivery',
      'Delivered',
      'Cancelled'
    )
  )
);

-- Table 3: admin_profiles
CREATE TABLE IF NOT EXISTS public.admin_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT admin_profiles_full_name_chk CHECK (char_length(btrim(full_name)) > 0),
  CONSTRAINT admin_profiles_role_chk CHECK (role IN ('admin', 'super_admin'))
);

-- ----------------------------------------------------------------------------
-- 2. INDEXES
-- ----------------------------------------------------------------------------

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
-- 3. TRIGGERS & HELPER FUNCTIONS
-- ----------------------------------------------------------------------------

-- Automatically keep orders.updated_at in sync on every row modification
CREATE OR REPLACE FUNCTION public.set_orders_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_orders_updated_at();

-- Verify whether the current authenticated Supabase user is an authorized admin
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

-- Derive a non-sensitive city/region destination from a full shipping address
-- Never returns the street line or full postal details.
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
    -- Single-segment address may contain street details; hide for privacy
    RETURN NULL;
  END IF;

  IF v_count = 2 THEN
    v_city := btrim(v_parts[2]);
    RETURN NULLIF(v_city, '');
  END IF;

  -- For 3+ comma-separated segments (e.g. "742 Evergreen Terrace, Austin, TX 78701")
  -- drop the first segment (street) and strip trailing numeric postal codes.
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
-- 4. ROW LEVEL SECURITY (RLS) & TABLE PRIVILEGES
-- ----------------------------------------------------------------------------

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_profiles ENABLE ROW LEVEL SECURITY;

-- Enforce strict zero-access for anonymous users directly against tables
REVOKE ALL ON public.orders FROM anon;
REVOKE ALL ON public.order_status_history FROM anon;
REVOKE ALL ON public.admin_profiles FROM anon;

-- Grant authenticated users table permissions (further gated by RLS policies below)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orders TO authenticated;
GRANT SELECT, INSERT ON public.order_status_history TO authenticated;
GRANT SELECT ON public.admin_profiles TO authenticated;

-- Policies for public.orders (Admins only)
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

-- Policies for public.order_status_history (Admins only)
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

-- Policies for public.admin_profiles (Admins can read own profile / admin roster)
DROP POLICY IF EXISTS "Admins can read own profile" ON public.admin_profiles;
CREATE POLICY "Admins can read own profile"
  ON public.admin_profiles
  FOR SELECT
  TO authenticated
  USING (id = auth.uid() AND public.is_admin());

-- ----------------------------------------------------------------------------
-- 5. SECURE RPC FUNCTIONS
-- ----------------------------------------------------------------------------

-- Public RPC for customer order tracking.
-- Returns ONLY non-sensitive order tracking fields and history timestamps.
-- Never exposes customer_email, full shipping_address, internal UUIDs, or updated_by.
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

-- Admin RPC for atomic order status update + history insertion + duplicate prevention.
-- Preserves any existing AFTER UPDATE status history trigger without creating duplicates.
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

  -- Lock the target order row to serialize concurrent updates
  SELECT *
  INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_uuid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.'
      USING ERRCODE = 'P0002';
  END IF;

  -- Guard 1: Prevent duplicate writes from identical idempotency keys (retries/double-clicks)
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

  -- Guard 2: Prevent duplicate consecutive history entry with identical status and message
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

  -- Update order current status and updated_at timestamp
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

-- Admin RPC to create a new order together with its initial status history entry.
-- Preserves any existing AFTER INSERT status history trigger without creating duplicates.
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
