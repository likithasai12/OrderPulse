// Admin Dashboard Logic: Protected route guard, KPI overview, search/filter table,
// order detail drawer, atomic status updates with duplicate-submission guard, and order creation.
import {
  ORDER_STATUSES,
  computeDashboardStats,
  filterOrders,
  formatDate,
  formatDateTimeParts,
  formatCurrency,
  validateOrderId,
  createIdempotencyKey,
} from './constants.js';
import { verifyAdminSession, signOutAdmin } from './adminAuth.js';
import {
  escapeHtml,
  renderStatusBadge,
  showToast,
  getAdminLoginUrl,
  getTrackingUrl,
} from './ui.js';

const authGuardEl = document.getElementById('admin-auth-guard');
const dashboardMainEl = document.getElementById('admin-dashboard-main');
const userPillEl = document.getElementById('admin-user-pill');
const avatarEl = document.getElementById('admin-avatar');
const adminNameEl = document.getElementById('admin-name-label');
const logoutBtn = document.getElementById('admin-logout-btn');

const searchInput = document.getElementById('orders-search-input');
const statusFilterEl = document.getElementById('orders-status-filter');
const refreshBtn = document.getElementById('dashboard-refresh-btn');
const countLabelEl = document.getElementById('orders-count-label');
const tableLoadingEl = document.getElementById('orders-table-loading');
const tableEmptyEl = document.getElementById('orders-table-empty');
const tableWrapperEl = document.getElementById('orders-table-wrapper');
const tableBodyEl = document.getElementById('orders-table-body');

// Drawer Elements
const drawerBackdrop = document.getElementById('order-drawer-backdrop');
const closeDrawerBtn = document.getElementById('close-drawer-btn');
const drawerTitleEl = document.getElementById('drawer-order-title');
const drawerDetailsEl = document.getElementById('drawer-order-details');
const drawerHistoryLoadingEl = document.getElementById('drawer-history-loading');
const drawerHistoryListEl = document.getElementById('drawer-history-list');
const drawerTrackLinkEl = document.getElementById('drawer-public-track-link');
const statusUpdateForm = document.getElementById('status-update-form');
const updateStatusSelect = document.getElementById('update-status-select');
const updateMessageInput = document.getElementById('update-status-message');
const saveStatusBtn = document.getElementById('save-status-btn');

// Create Order Modal Elements
const openCreateModalBtn = document.getElementById('open-create-order-btn');
const createBackdrop = document.getElementById('create-order-backdrop');
const closeCreateModalBtn = document.getElementById('close-create-order-btn');
const cancelCreateModalBtn = document.getElementById('cancel-create-order-btn');
const createOrderForm = document.getElementById('create-order-form');
const createOrderAlert = document.getElementById('create-order-alert');
const submitCreateOrderBtn = document.getElementById('submit-create-order-btn');

let supabaseClient = null;
let allOrders = [];
let activeOrder = null;
let isUpdatingStatus = false;
let currentSubmissionKey = createIdempotencyKey();

function renderStats(orders) {
  const stats = computeDashboardStats(orders);
  document.getElementById('stat-total').textContent = String(stats.total);
  document.getElementById('stat-pending').textContent = String(stats.pending);
  document.getElementById('stat-processing').textContent = String(stats.processing);
  document.getElementById('stat-shipped').textContent = String(stats.shipped);
  document.getElementById('stat-delivered').textContent = String(stats.delivered);
}

function renderOrdersTable() {
  const filtered = filterOrders(
    allOrders,
    searchInput.value,
    statusFilterEl.value
  );

  countLabelEl.textContent =
    filtered.length === 1 ? '1 order' : `${filtered.length} orders`;

  tableLoadingEl.hidden = true;

  if (filtered.length === 0) {
    tableWrapperEl.hidden = true;
    tableEmptyEl.hidden = false;
    tableBodyEl.innerHTML = '';
    return;
  }

  tableEmptyEl.hidden = true;
  tableWrapperEl.hidden = false;

  tableBodyEl.innerHTML = filtered
    .map((order) => {
      return `
        <tr>
          <td class="table-order-id">${escapeHtml(order.order_id)}</td>
          <td class="table-customer-name">${escapeHtml(order.customer_name)}</td>
          <td class="table-product-name" title="${escapeHtml(order.product_name)}">${escapeHtml(order.product_name)}</td>
          <td>${escapeHtml(formatDate(order.order_date))}</td>
          <td>${renderStatusBadge(order.current_status)}</td>
          <td style="text-align: right;">
            <button
              type="button"
              class="btn btn-soft btn-sm js-manage-order"
              data-order-uuid="${escapeHtml(order.id)}"
            >
              View / Update
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

async function fetchOrders({ showFeedback = false } = {}) {
  if (!supabaseClient) return;

  if (allOrders.length === 0) {
    tableLoadingEl.hidden = false;
    tableWrapperEl.hidden = true;
    tableEmptyEl.hidden = true;
  }

  try {
    const { data, error } = await supabaseClient
      .from('orders')
      .select('*')
      .order('order_date', { ascending: false });

    if (error) throw error;

    allOrders = data || [];
    renderStats(allOrders);
    renderOrdersTable();

    if (showFeedback) {
      showToast('Orders refreshed.', 'success');
    }
  } catch (err) {
    console.error('Failed to load orders:', err);
    tableLoadingEl.hidden = true;
    showToast('Failed to load orders from Supabase.', 'error');
  }
}

function renderDrawerOrderDetails(order) {
  const formattedTotal = formatCurrency(order.total_amount) || '—';
  const expectedDate = order.expected_delivery_date
    ? formatDate(order.expected_delivery_date)
    : 'Not specified';

  drawerTitleEl.textContent = order.order_id;
  drawerTrackLinkEl.href = getTrackingUrl(order.order_id);

  drawerDetailsEl.innerHTML = `
    <div class="drawer-info-item">
      <span class="drawer-info-label">Current Status</span>
      <span class="drawer-info-value">${renderStatusBadge(order.current_status)}</span>
    </div>
    <div class="drawer-info-item">
      <span class="drawer-info-label">Order Date</span>
      <span class="drawer-info-value">${escapeHtml(formatDate(order.order_date))}</span>
    </div>
    <div class="drawer-info-item">
      <span class="drawer-info-label">Customer Name</span>
      <span class="drawer-info-value">${escapeHtml(order.customer_name)}</span>
    </div>
    <div class="drawer-info-item">
      <span class="drawer-info-label">Customer Email</span>
      <span class="drawer-info-value">${escapeHtml(order.customer_email)}</span>
    </div>
    <div class="drawer-info-item drawer-info-item--full">
      <span class="drawer-info-label">Product</span>
      <span class="drawer-info-value">${escapeHtml(order.product_name)} (Qty: ${escapeHtml(String(order.quantity))})</span>
    </div>
    <div class="drawer-info-item">
      <span class="drawer-info-label">Total Amount</span>
      <span class="drawer-info-value">${escapeHtml(formattedTotal)}</span>
    </div>
    <div class="drawer-info-item">
      <span class="drawer-info-label">Expected Delivery</span>
      <span class="drawer-info-value">${escapeHtml(expectedDate)}</span>
    </div>
    <div class="drawer-info-item drawer-info-item--full">
      <span class="drawer-info-label">Shipping Address</span>
      <span class="drawer-info-value">${escapeHtml(order.shipping_address)}</span>
    </div>
  `;
}

function renderDrawerHistory(history) {
  if (!history || history.length === 0) {
    drawerHistoryListEl.innerHTML = `
      <li class="timeline-item is-latest">
        <span class="timeline-dot" aria-hidden="true"></span>
        <div class="timeline-header">
          <span class="timeline-status">No status history entries yet</span>
        </div>
      </li>
    `;
    return;
  }

  // Show newest first in admin drawer for immediate verification of recent updates
  const sorted = [...history].sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );

  drawerHistoryListEl.innerHTML = sorted
    .map((entry, idx) => {
      const { date, time } = formatDateTimeParts(entry.updated_at);
      const timestamp = time ? `${date} at ${time}` : date;
      const msgHtml = entry.message
        ? `<p class="timeline-message">${escapeHtml(entry.message)}</p>`
        : '';

      return `
        <li class="timeline-item ${idx === 0 ? 'is-latest' : ''}">
          <span class="timeline-dot" aria-hidden="true"></span>
          <div class="timeline-header">
            <span class="timeline-status">${escapeHtml(entry.status)}</span>
            <span class="timeline-datetime">${escapeHtml(timestamp)}</span>
          </div>
          ${msgHtml}
        </li>
      `;
    })
    .join('');
}

async function loadOrderHistory(orderUuid) {
  drawerHistoryLoadingEl.hidden = false;
  drawerHistoryListEl.innerHTML = '';

  try {
    const { data, error } = await supabaseClient
      .from('order_status_history')
      .select('id, status, message, updated_at, updated_by')
      .eq('order_id', orderUuid)
      .order('updated_at', { ascending: false });

    if (error) throw error;
    renderDrawerHistory(data || []);
  } catch (err) {
    console.error('Failed to load order history:', err);
    showToast('Could not load order status history.', 'error');
  } finally {
    drawerHistoryLoadingEl.hidden = true;
  }
}

function openOrderDrawer(orderUuid) {
  const order = allOrders.find((item) => item.id === orderUuid);
  if (!order) return;

  activeOrder = order;
  currentSubmissionKey = createIdempotencyKey();
  updateStatusSelect.value = order.current_status;
  updateMessageInput.value = '';

  renderDrawerOrderDetails(order);

  drawerBackdrop.hidden = false;
  requestAnimationFrame(() => {
    drawerBackdrop.classList.add('is-open');
  });

  loadOrderHistory(order.id);
}

function closeOrderDrawer() {
  drawerBackdrop.classList.remove('is-open');
  window.setTimeout(() => {
    drawerBackdrop.hidden = true;
    activeOrder = null;
  }, 220);
}

function openCreateModal() {
  createOrderAlert.hidden = true;
  createOrderForm.reset();
  document.getElementById('new-quantity').value = '1';
  document.getElementById('new-initial-message').value = 'Order placed and received by OrderPulse.';
  createBackdrop.hidden = false;
  requestAnimationFrame(() => {
    createBackdrop.classList.add('is-open');
  });
}

function closeCreateModal() {
  createBackdrop.classList.remove('is-open');
  window.setTimeout(() => {
    createBackdrop.hidden = true;
  }, 200);
}

// Event Listeners
searchInput?.addEventListener('input', renderOrdersTable);
statusFilterEl?.addEventListener('change', renderOrdersTable);
refreshBtn?.addEventListener('click', () => fetchOrders({ showFeedback: true }));
logoutBtn?.addEventListener('click', signOutAdmin);

tableBodyEl?.addEventListener('click', (event) => {
  const btn = event.target.closest('.js-manage-order');
  if (!btn) return;
  openOrderDrawer(btn.dataset.orderUuid);
});

closeDrawerBtn?.addEventListener('click', closeOrderDrawer);
drawerBackdrop?.addEventListener('click', (event) => {
  if (event.target === drawerBackdrop) closeOrderDrawer();
});

openCreateModalBtn?.addEventListener('click', openCreateModal);
closeCreateModalBtn?.addEventListener('click', closeCreateModal);
cancelCreateModalBtn?.addEventListener('click', closeCreateModal);
createBackdrop?.addEventListener('click', (event) => {
  if (event.target === createBackdrop) closeCreateModal();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!drawerBackdrop.hidden) closeOrderDrawer();
    if (!createBackdrop.hidden) closeCreateModal();
  }
});

// Regenerate idempotency key whenever admin edits status or message for a fresh submission
updateStatusSelect?.addEventListener('change', () => {
  currentSubmissionKey = createIdempotencyKey();
});
updateMessageInput?.addEventListener('input', () => {
  currentSubmissionKey = createIdempotencyKey();
});

statusUpdateForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!activeOrder || isUpdatingStatus) return;

  const newStatus = updateStatusSelect.value;
  const message = updateMessageInput.value.trim();

  if (!ORDER_STATUSES.includes(newStatus)) {
    showToast('Please select a valid order status.', 'error');
    return;
  }

  isUpdatingStatus = true;
  saveStatusBtn.disabled = true;
  saveStatusBtn.innerHTML = `<span class="spinner" aria-hidden="true"></span> Saving...`;

  try {
    const { data, error } = await supabaseClient.rpc('admin_update_order_status', {
      p_order_uuid: activeOrder.id,
      p_new_status: newStatus,
      p_message: message || null,
      p_idempotency_key: currentSubmissionKey,
    });

    if (error) throw error;

    if (data?.duplicate_prevented) {
      showToast(data.reason || 'Duplicate status update prevented.', 'info');
    } else {
      showToast(`Order ${activeOrder.order_id} updated to "${newStatus}".`, 'success');
      updateMessageInput.value = '';
    }

    if (data?.order) {
      activeOrder = data.order;
      renderDrawerOrderDetails(activeOrder);
    }

    currentSubmissionKey = createIdempotencyKey();
    await Promise.all([
      loadOrderHistory(activeOrder.id),
      fetchOrders(),
    ]);
  } catch (err) {
    console.error('Status update error:', err);
    showToast(err?.message || 'Failed to update order status.', 'error');
  } finally {
    isUpdatingStatus = false;
    saveStatusBtn.disabled = false;
    saveStatusBtn.textContent = 'Save Status Update';
  }
});

createOrderForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  createOrderAlert.hidden = true;

  const orderIdRaw = document.getElementById('new-order-id').value;
  const validation = validateOrderId(orderIdRaw);
  if (!validation.valid) {
    createOrderAlert.textContent = validation.error;
    createOrderAlert.hidden = false;
    return;
  }

  const customerName = document.getElementById('new-customer-name').value.trim();
  const customerEmail = document.getElementById('new-customer-email').value.trim();
  const productName = document.getElementById('new-product-name').value.trim();
  const quantity = Number(document.getElementById('new-quantity').value || 1);
  const totalRaw = document.getElementById('new-total-amount').value.trim();
  const totalAmount = totalRaw === '' ? null : Number(totalRaw);
  const expectedDelivery = document.getElementById('new-expected-delivery').value || null;
  const productImage = document.getElementById('new-product-image').value.trim() || null;
  const shippingAddress = document.getElementById('new-shipping-address').value.trim();
  const initialStatus = document.getElementById('new-order-status').value;
  const initialMessage = document.getElementById('new-initial-message').value.trim();

  if (!customerName || !customerEmail || !productName || !shippingAddress || quantity < 1) {
    createOrderAlert.textContent = 'Please complete all required fields with valid values.';
    createOrderAlert.hidden = false;
    return;
  }

  submitCreateOrderBtn.disabled = true;
  submitCreateOrderBtn.innerHTML = `<span class="spinner" aria-hidden="true"></span> Creating...`;

  try {
    const { error } = await supabaseClient.rpc('admin_create_order', {
      p_order_id: validation.normalized,
      p_customer_name: customerName,
      p_customer_email: customerEmail,
      p_product_name: productName,
      p_quantity: quantity,
      p_shipping_address: shippingAddress,
      p_total_amount: totalAmount,
      p_product_image: productImage,
      p_expected_delivery_date: expectedDelivery,
      p_initial_status: initialStatus,
      p_initial_message: initialMessage || null,
    });

    if (error) throw error;

    showToast(`Order ${validation.normalized} created.`, 'success');
    closeCreateModal();
    await fetchOrders();
  } catch (err) {
    console.error('Create order error:', err);
    createOrderAlert.textContent = err?.message || 'Unable to create order.';
    createOrderAlert.hidden = false;
  } finally {
    submitCreateOrderBtn.disabled = false;
    submitCreateOrderBtn.textContent = 'Create Order';
  }
});

// Bootstrap Protected Dashboard
async function initDashboard() {
  const sessionStatus = await verifyAdminSession();

  if (!sessionStatus.authenticated || !sessionStatus.isAdmin) {
    if (sessionStatus.authenticated && sessionStatus.client) {
      await sessionStatus.client.auth.signOut();
    }
    window.location.replace(getAdminLoginUrl());
    return;
  }

  supabaseClient = sessionStatus.client;

  const fullName = sessionStatus.profile?.full_name || sessionStatus.user?.email || 'Admin';
  adminNameEl.textContent = fullName;
  avatarEl.textContent = fullName.charAt(0).toUpperCase();
  userPillEl.hidden = false;

  authGuardEl.hidden = true;
  dashboardMainEl.hidden = false;

  supabaseClient.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      window.location.replace(getAdminLoginUrl());
    }
  });

  await fetchOrders();
}

initDashboard();
