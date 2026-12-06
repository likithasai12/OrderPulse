-- ============================================================================
-- OrderPulse – Demo Seed Data (FOR TESTING ONLY)
-- Clearly identified demo records stored in Supabase PostgreSQL.
-- Run this AFTER supabase/schema.sql in your OrderPulse Supabase SQL Editor.
-- ============================================================================

DO $$
DECLARE
  v_ord_10295 UUID;
  v_ord_10296 UUID;
  v_ord_10297 UUID;
  v_ord_10298 UUID;
  v_ord_10299 UUID;
  v_ord_10300 UUID;
  v_ord_10301 UUID;
BEGIN
  -- Demo Record 1: ORD-10295 (Shipped — matches homepage placeholder)
  INSERT INTO public.orders (
    order_id, customer_name, customer_email, product_name, product_image,
    quantity, total_amount, shipping_address, order_date, expected_delivery_date, current_status
  )
  VALUES (
    'ORD-10295',
    'Maya Lin (Demo)',
    'maya.lin.demo@example.com',
    'AeroSound Wireless Noise-Canceling Headphones',
    'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=400&q=80',
    1,
    249.00,
    '742 Evergreen Terrace, Austin, TX 78701',
    now() - INTERVAL '3 days',
    (current_date + INTERVAL '2 days')::date,
    'Shipped'
  )
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_ord_10295;

  IF v_ord_10295 IS NOT NULL THEN
    INSERT INTO public.order_status_history (order_id, status, message, updated_at) VALUES
      (v_ord_10295, 'Order Placed', 'Demo order received and payment authorized.', now() - INTERVAL '3 days'),
      (v_ord_10295, 'Confirmed', 'Order confirmed by fulfillment warehouse.', now() - INTERVAL '2 days 18 hours'),
      (v_ord_10295, 'Processing', 'Package picked, inspected, and labeled for dispatch.', now() - INTERVAL '2 days 4 hours'),
      (v_ord_10295, 'Shipped', 'Handed over to regional express carrier. In transit to Austin hub.', now() - INTERVAL '1 day 6 hours');
  END IF;

  -- Demo Record 2: ORD-10296 (Out for Delivery)
  INSERT INTO public.orders (
    order_id, customer_name, customer_email, product_name, product_image,
    quantity, total_amount, shipping_address, order_date, expected_delivery_date, current_status
  )
  VALUES (
    'ORD-10296',
    'Daniel Carter (Demo)',
    'daniel.carter.demo@example.com',
    'Nordic Minimalist Desk Lamp',
    'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=400&q=80',
    2,
    158.50,
    '210 Pine Street, Seattle, WA 98101',
    now() - INTERVAL '4 days',
    current_date,
    'Out for Delivery'
  )
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_ord_10296;

  IF v_ord_10296 IS NOT NULL THEN
    INSERT INTO public.order_status_history (order_id, status, message, updated_at) VALUES
      (v_ord_10296, 'Order Placed', 'Demo order placed online.', now() - INTERVAL '4 days'),
      (v_ord_10296, 'Confirmed', 'Inventory reserved.', now() - INTERVAL '3 days 16 hours'),
      (v_ord_10296, 'Processing', 'Packed in protective cushioning.', now() - INTERVAL '3 days 2 hours'),
      (v_ord_10296, 'Shipped', 'Departed Seattle distribution center.', now() - INTERVAL '1 day 12 hours'),
      (v_ord_10296, 'Out for Delivery', 'With local courier for delivery today.', now() - INTERVAL '3 hours');
  END IF;

  -- Demo Record 3: ORD-10297 (Delivered)
  INSERT INTO public.orders (
    order_id, customer_name, customer_email, product_name, product_image,
    quantity, total_amount, shipping_address, order_date, expected_delivery_date, current_status
  )
  VALUES (
    'ORD-10297',
    'Sophia Patel (Demo)',
    'sophia.patel.demo@example.com',
    'Ceramic Pour-Over Coffee Set',
    'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=400&q=80',
    1,
    84.00,
    '88 Market Street, San Francisco, CA 94105',
    now() - INTERVAL '7 days',
    (current_date - INTERVAL '1 day')::date,
    'Delivered'
  )
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_ord_10297;

  IF v_ord_10297 IS NOT NULL THEN
    INSERT INTO public.order_status_history (order_id, status, message, updated_at) VALUES
      (v_ord_10297, 'Order Placed', 'Demo order received.', now() - INTERVAL '7 days'),
      (v_ord_10297, 'Confirmed', 'Payment verified.', now() - INTERVAL '6 days 18 hours'),
      (v_ord_10297, 'Processing', 'Gift wrap and fragile-item packaging completed.', now() - INTERVAL '5 days 20 hours'),
      (v_ord_10297, 'Shipped', 'Dispatched via priority ground.', now() - INTERVAL '4 days 10 hours'),
      (v_ord_10297, 'Out for Delivery', 'Courier en route to destination.', now() - INTERVAL '1 day 18 hours'),
      (v_ord_10297, 'Delivered', 'Delivered to front reception desk.', now() - INTERVAL '1 day 12 hours');
  END IF;

  -- Demo Record 4: ORD-10298 (Processing)
  INSERT INTO public.orders (
    order_id, customer_name, customer_email, product_name, product_image,
    quantity, total_amount, shipping_address, order_date, expected_delivery_date, current_status
  )
  VALUES (
    'ORD-10298',
    'Liam Brooks (Demo)',
    'liam.brooks.demo@example.com',
    'Keychron Mechanical Tactile Keyboard',
    NULL,
    1,
    139.99,
    '450 Peachtree Road, Atlanta, GA 30308',
    now() - INTERVAL '1 day 8 hours',
    (current_date + INTERVAL '4 days')::date,
    'Processing'
  )
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_ord_10298;

  IF v_ord_10298 IS NOT NULL THEN
    INSERT INTO public.order_status_history (order_id, status, message, updated_at) VALUES
      (v_ord_10298, 'Order Placed', 'Demo order placed.', now() - INTERVAL '1 day 8 hours'),
      (v_ord_10298, 'Confirmed', 'Order confirmed.', now() - INTERVAL '1 day 2 hours'),
      (v_ord_10298, 'Processing', 'Currently being prepared at warehouse.', now() - INTERVAL '8 hours');
  END IF;

  -- Demo Record 5: ORD-10299 (Confirmed)
  INSERT INTO public.orders (
    order_id, customer_name, customer_email, product_name, product_image,
    quantity, total_amount, shipping_address, order_date, expected_delivery_date, current_status
  )
  VALUES (
    'ORD-10299',
    'Elena Gomez (Demo)',
    'elena.gomez.demo@example.com',
    'Insulated Stainless Travel Tumbler (Set of 2)',
    NULL,
    2,
    64.00,
    '19 Newbury Street, Boston, MA 02116',
    now() - INTERVAL '12 hours',
    (current_date + INTERVAL '5 days')::date,
    'Confirmed'
  )
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_ord_10299;

  IF v_ord_10299 IS NOT NULL THEN
    INSERT INTO public.order_status_history (order_id, status, message, updated_at) VALUES
      (v_ord_10299, 'Order Placed', 'Demo order placed.', now() - INTERVAL '12 hours'),
      (v_ord_10299, 'Confirmed', 'Order confirmed and queued for fulfillment.', now() - INTERVAL '6 hours');
  END IF;

  -- Demo Record 6: ORD-10300 (Order Placed)
  INSERT INTO public.orders (
    order_id, customer_name, customer_email, product_name, product_image,
    quantity, total_amount, shipping_address, order_date, expected_delivery_date, current_status
  )
  VALUES (
    'ORD-10300',
    'Noah Kim (Demo)',
    'noah.kim.demo@example.com',
    'Canvas Commuter Backpack',
    NULL,
    1,
    115.00,
    '301 Congress Ave, Austin, TX 78701',
    now() - INTERVAL '2 hours',
    (current_date + INTERVAL '6 days')::date,
    'Order Placed'
  )
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_ord_10300;

  IF v_ord_10300 IS NOT NULL THEN
    INSERT INTO public.order_status_history (order_id, status, message, updated_at) VALUES
      (v_ord_10300, 'Order Placed', 'Demo order submitted and awaiting confirmation.', now() - INTERVAL '2 hours');
  END IF;

  -- Demo Record 7: ORD-10301 (Cancelled)
  INSERT INTO public.orders (
    order_id, customer_name, customer_email, product_name, product_image,
    quantity, total_amount, shipping_address, order_date, expected_delivery_date, current_status
  )
  VALUES (
    'ORD-10301',
    'Olivia Reed (Demo)',
    'olivia.reed.demo@example.com',
    'Smart LED Desk Strip Kit',
    NULL,
    1,
    49.95,
    '520 Michigan Ave, Chicago, IL 60611',
    now() - INTERVAL '2 days',
    NULL,
    'Cancelled'
  )
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_ord_10301;

  IF v_ord_10301 IS NOT NULL THEN
    INSERT INTO public.order_status_history (order_id, status, message, updated_at) VALUES
      (v_ord_10301, 'Order Placed', 'Demo order placed.', now() - INTERVAL '2 days'),
      (v_ord_10301, 'Confirmed', 'Order confirmed.', now() - INTERVAL '1 day 20 hours'),
      (v_ord_10301, 'Cancelled', 'Cancelled per customer request prior to shipment.', now() - INTERVAL '1 day 14 hours');
  END IF;
END $$;
