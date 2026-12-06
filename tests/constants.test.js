import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ORDER_STATUSES,
  PROGRESS_STAGES,
  normalizeOrderId,
  validateOrderId,
  getStatusSlug,
  getProgressStagesState,
  computeDashboardStats,
  filterOrders,
  formatCurrency,
} from '../js/constants.js';

test('normalizeOrderId trims and uppercases order IDs', () => {
  assert.equal(normalizeOrderId('  ord-10295  '), 'ORD-10295');
  assert.equal(normalizeOrderId(null), '');
});

test('validateOrderId accepts valid IDs and rejects empty or invalid characters', () => {
  const ok = validateOrderId('ord-10295');
  assert.equal(ok.valid, true);
  assert.equal(ok.normalized, 'ORD-10295');

  const empty = validateOrderId('   ');
  assert.equal(empty.valid, false);
  assert.match(empty.error, /enter your Order ID/i);

  const short = validateOrderId('AB');
  assert.equal(short.valid, false);

  const badChars = validateOrderId('ORD 10295!');
  assert.equal(badChars.valid, false);
});

test('getStatusSlug converts display statuses to CSS modifier slugs', () => {
  assert.equal(getStatusSlug('Order Placed'), 'order-placed');
  assert.equal(getStatusSlug('Out for Delivery'), 'out-for-delivery');
  assert.equal(getStatusSlug('Delivered'), 'delivered');
});

test('getProgressStagesState marks completed, current, and upcoming stages accurately', () => {
  const shipped = getProgressStagesState('Shipped');
  assert.equal(shipped.length, PROGRESS_STAGES.length);
  assert.deepEqual(
    shipped.map((s) => s.state),
    ['completed', 'completed', 'completed', 'current', 'upcoming', 'upcoming']
  );

  const cancelled = getProgressStagesState('Cancelled', [
    { status: 'Order Placed' },
    { status: 'Confirmed' },
    { status: 'Cancelled' },
  ]);
  assert.deepEqual(
    cancelled.map((s) => s.state),
    ['completed', 'completed', 'upcoming', 'upcoming', 'upcoming', 'upcoming']
  );
});

test('computeDashboardStats counts orders across all summary categories', () => {
  const sample = [
    { current_status: 'Order Placed' },
    { current_status: 'Confirmed' },
    { current_status: 'Processing' },
    { current_status: 'Shipped' },
    { current_status: 'Out for Delivery' },
    { current_status: 'Delivered' },
    { current_status: 'Cancelled' },
  ];

  assert.deepEqual(computeDashboardStats(sample), {
    total: 7,
    pending: 2,
    processing: 1,
    shipped: 2,
    delivered: 1,
    cancelled: 1,
  });
});

test('filterOrders filters by Order ID, customer name, and status', () => {
  const orders = [
    { order_id: 'ORD-10295', customer_name: 'Maya Lin', current_status: 'Shipped' },
    { order_id: 'ORD-10296', customer_name: 'Daniel Carter', current_status: 'Delivered' },
    { order_id: 'ORD-10297', customer_name: 'Maya Patel', current_status: 'Processing' },
  ];

  assert.equal(filterOrders(orders, '10295', 'ALL').length, 1);
  assert.equal(filterOrders(orders, 'maya', 'ALL').length, 2);
  assert.equal(filterOrders(orders, 'maya', 'Processing').length, 1);
  assert.equal(filterOrders(orders, '', 'Delivered')[0].order_id, 'ORD-10296');
});

test('ORDER_STATUSES includes all 6 progress stages plus Cancelled', () => {
  assert.equal(ORDER_STATUSES.length, 7);
  assert.ok(ORDER_STATUSES.includes('Cancelled'));
});

test('formatCurrency handles numbers and empty values cleanly', () => {
  assert.equal(formatCurrency(null), null);
  assert.equal(formatCurrency(''), null);
  assert.match(formatCurrency(249), /249\.00/);
});
