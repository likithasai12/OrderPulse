// Shared domain constants, validation, formatting, and state helpers for OrderPulse

export const ORDER_STATUSES = [
  'Order Placed',
  'Confirmed',
  'Processing',
  'Shipped',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
];

export const PROGRESS_STAGES = [
  'Order Placed',
  'Confirmed',
  'Processing',
  'Shipped',
  'Out for Delivery',
  'Delivered',
];

export const ORDER_NOT_FOUND_MESSAGE =
  "We couldn't find an order with this ID. Please check your Order ID and try again.";

/**
 * Normalize an Order ID input by trimming whitespace and uppercasing.
 */
export function normalizeOrderId(rawValue) {
  return String(rawValue ?? '').trim().toUpperCase();
}

/**
 * Validate an Order ID before querying Supabase.
 * Returns { valid: boolean, normalized: string, error?: string }.
 */
export function validateOrderId(rawValue) {
  const normalized = normalizeOrderId(rawValue);
  if (!normalized) {
    return {
      valid: false,
      normalized,
      error: 'Please enter your Order ID (for example, ORD-10295).',
    };
  }
  if (normalized.length < 3 || normalized.length > 36) {
    return {
      valid: false,
      normalized,
      error: 'Order ID must be between 3 and 36 characters.',
    };
  }
  if (!/^[A-Z0-9][A-Z0-9_-]*$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Order ID may only contain letters, numbers, hyphens, and underscores.',
    };
  }
  return { valid: true, normalized };
}

/**
 * Convert a status string to a CSS modifier slug.
 */
export function getStatusSlug(status) {
  return String(status || 'order-placed')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
}

/**
 * Determine stepper stage states for a given order status and status history.
 */
export function getProgressStagesState(currentStatus, history = []) {
  const isCancelled = currentStatus === 'Cancelled';
  const reachedSet = new Set(
    (Array.isArray(history) ? history : []).map((entry) => entry.status)
  );

  if (isCancelled) {
    return PROGRESS_STAGES.map((stage) => ({
      name: stage,
      state: reachedSet.has(stage) ? 'completed' : 'upcoming',
    }));
  }

  const currentIdx = PROGRESS_STAGES.indexOf(currentStatus);
  return PROGRESS_STAGES.map((stage, idx) => {
    if (currentIdx === -1) {
      return { name: stage, state: 'upcoming' };
    }
    if (idx < currentIdx) {
      return { name: stage, state: 'completed' };
    }
    if (idx === currentIdx) {
      return { name: stage, state: 'current' };
    }
    return { name: stage, state: 'upcoming' };
  });
}

/**
 * Format an ISO date or timestamp into a readable date (e.g., Dec 6, 2026).
 */
export function formatDate(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

/**
 * Split a timestamp into formatted date and time parts for history timelines.
 */
export function formatDateTimeParts(value) {
  if (!value) return { date: '—', time: '' };
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return { date: '—', time: '' };

  const date = new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parsed);

  const time = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed);

  return { date, time };
}

/**
 * Format numeric monetary totals cleanly.
 */
export function formatCurrency(amount) {
  if (amount === null || amount === undefined || amount === '') return null;
  const num = Number(amount);
  if (!Number.isFinite(num)) return null;
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
  }).format(num);
}

/**
 * Compute admin dashboard summary counts from orders list.
 */
export function computeDashboardStats(orders = []) {
  const stats = {
    total: orders.length,
    pending: 0,
    processing: 0,
    shipped: 0,
    delivered: 0,
    cancelled: 0,
  };

  for (const order of orders) {
    switch (order.current_status) {
      case 'Order Placed':
      case 'Confirmed':
        stats.pending += 1;
        break;
      case 'Processing':
        stats.processing += 1;
        break;
      case 'Shipped':
      case 'Out for Delivery':
        stats.shipped += 1;
        break;
      case 'Delivered':
        stats.delivered += 1;
        break;
      case 'Cancelled':
        stats.cancelled += 1;
        break;
      default:
        break;
    }
  }

  return stats;
}

/**
 * Filter orders by search query (Order ID or customer name) and status.
 */
export function filterOrders(orders = [], searchQuery = '', statusFilter = 'ALL') {
  const q = String(searchQuery || '').trim().toLowerCase();
  const status = String(statusFilter || 'ALL');

  return orders.filter((order) => {
    if (status !== 'ALL' && order.current_status !== status) {
      return false;
    }
    if (!q) return true;
    const orderIdMatch = String(order.order_id || '').toLowerCase().includes(q);
    const nameMatch = String(order.customer_name || '').toLowerCase().includes(q);
    return orderIdMatch || nameMatch;
  });
}

/**
 * Generate a client-side idempotency key for status update requests.
 */
export function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
