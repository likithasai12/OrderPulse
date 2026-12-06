// Customer Order Tracking Page Logic
import {
  ORDER_NOT_FOUND_MESSAGE,
  validateOrderId,
  getProgressStagesState,
  formatDate,
  formatDateTimeParts,
  formatCurrency,
} from './constants.js';
import { getSupabaseClient } from './supabaseClient.js';
import {
  escapeHtml,
  renderStatusBadge,
  initResponsiveNavbar,
  showToast,
} from './ui.js';

initResponsiveNavbar();

const searchForm = document.getElementById('track-search-form');
const orderInput = document.getElementById('track-order-input');
const inputErrorEl = document.getElementById('track-input-error');
const emptyStateEl = document.getElementById('track-empty-state');
const loadingStateEl = document.getElementById('track-loading-state');
const errorStateEl = document.getElementById('track-error-state');
const errorTitleEl = document.getElementById('track-error-title');
const errorMessageEl = document.getElementById('track-error-message');
const resultsEl = document.getElementById('track-results');
const refreshBtn = document.getElementById('refresh-order-btn');

let activeOrderId = '';

function setViewState(view) {
  emptyStateEl.hidden = view !== 'empty';
  loadingStateEl.hidden = view !== 'loading';
  errorStateEl.hidden = view !== 'error';
  resultsEl.hidden = view !== 'results';
}

function clearInputError() {
  orderInput.classList.remove('is-invalid');
  inputErrorEl.hidden = true;
  inputErrorEl.textContent = '';
}

function showInputError(msg) {
  orderInput.classList.add('is-invalid');
  inputErrorEl.textContent = msg;
  inputErrorEl.hidden = false;
}

function renderStepper(currentStatus, history) {
  const stepperEl = document.getElementById('order-stepper');
  const cancelledBanner = document.getElementById('cancelled-banner');
  cancelledBanner.hidden = currentStatus !== 'Cancelled';

  const stages = getProgressStagesState(currentStatus, history);
  stepperEl.innerHTML = stages
    .map((stage, index) => {
      const stateClass =
        stage.state === 'completed'
          ? 'is-completed'
          : stage.state === 'current'
            ? 'is-current'
            : '';

      const circleContent =
        stage.state === 'completed' || (stage.state === 'current' && stage.name === 'Delivered')
          ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`
          : `<span>${index + 1}</span>`;

      return `
        <div class="stepper-node ${stateClass}" role="listitem" aria-current="${stage.state === 'current' ? 'step' : 'false'}">
          <div class="stepper-circle">${circleContent}</div>
          <span class="stepper-label">${escapeHtml(stage.name)}</span>
        </div>
      `;
    })
    .join('');
}

function renderProductThumb(imageUrl, productName) {
  const thumbEl = document.getElementById('res-product-thumb');
  const fallbackSvg = `
    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
      <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
      <line x1="12" y1="22.08" x2="12" y2="12"/>
    </svg>
  `;

  if (!imageUrl) {
    thumbEl.innerHTML = fallbackSvg;
    return;
  }

  const img = document.createElement('img');
  img.src = imageUrl;
  img.alt = productName || 'Ordered product';
  img.addEventListener('error', () => {
    thumbEl.innerHTML = fallbackSvg;
  });

  thumbEl.innerHTML = '';
  thumbEl.appendChild(img);
}

function renderHistoryTimeline(history = []) {
  const timelineEl = document.getElementById('res-history-timeline');
  if (!Array.isArray(history) || history.length === 0) {
    timelineEl.innerHTML = `
      <li class="timeline-item is-latest">
        <span class="timeline-dot" aria-hidden="true"></span>
        <div class="timeline-header">
          <span class="timeline-status">No status updates recorded yet</span>
        </div>
      </li>
    `;
    return;
  }

  // Sort chronological (oldest to newest) or newest-first; newest-first lets customers see latest immediately,
  // while chronological oldest->newest reads as a progression. Let's render chronological (earliest -> latest)
  // or newest-first? Section 5 says "Display a chronological timeline". Let's sort chronologically ascending
  // and highlight the final (latest) entry in teal!
  const sorted = [...history].sort(
    (a, b) => new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime()
  );

  timelineEl.innerHTML = sorted
    .map((entry, idx) => {
      const isLatest = idx === sorted.length - 1;
      const { date, time } = formatDateTimeParts(entry.updated_at);
      const timeLabel = time ? `${date} at ${time}` : date;
      const msgHtml = entry.message
        ? `<p class="timeline-message">${escapeHtml(entry.message)}</p>`
        : '';

      return `
        <li class="timeline-item ${isLatest ? 'is-latest' : ''}">
          <span class="timeline-dot" aria-hidden="true"></span>
          <div class="timeline-header">
            <span class="timeline-status">${escapeHtml(entry.status)}</span>
            <span class="timeline-datetime">${escapeHtml(timeLabel)}</span>
          </div>
          ${msgHtml}
        </li>
      `;
    })
    .join('');
}

function renderOrderResults(order, history) {
  document.getElementById('res-order-id').textContent = order.order_id;
  document.getElementById('res-status-badge').innerHTML = renderStatusBadge(order.current_status);
  document.getElementById('res-customer-name').textContent = order.customer_name || '—';
  document.getElementById('res-order-date').textContent = formatDate(order.order_date);
  document.getElementById('res-expected-delivery').textContent = order.expected_delivery_date
    ? formatDate(order.expected_delivery_date)
    : 'To be confirmed';
  document.getElementById('res-current-status-text').textContent = order.current_status;

  const updatedParts = formatDateTimeParts(order.updated_at);
  document.getElementById('res-last-updated').textContent = updatedParts.time
    ? `Updated ${updatedParts.date} at ${updatedParts.time}`
    : `Updated ${updatedParts.date}`;

  renderStepper(order.current_status, history);

  document.getElementById('res-product-name').textContent = order.product_name || '—';
  const qty = Number(order.quantity || 1);
  document.getElementById('res-quantity-sub').textContent = `Qty: ${qty}`;
  document.getElementById('res-quantity').textContent = String(qty);

  const formattedTotal = formatCurrency(order.total_amount);
  const totalRow = document.getElementById('res-total-row');
  if (formattedTotal) {
    totalRow.hidden = false;
    document.getElementById('res-total-amount').textContent = formattedTotal;
  } else {
    totalRow.hidden = true;
  }

  const shippingRow = document.getElementById('res-shipping-row');
  if (order.shipping_destination) {
    shippingRow.hidden = false;
    document.getElementById('res-shipping-dest').textContent = order.shipping_destination;
  } else {
    shippingRow.hidden = true;
  }

  renderProductThumb(order.product_image, order.product_name);
  renderHistoryTimeline(history);
  setViewState('results');
}

async function fetchAndDisplayOrder(rawOrderId, { isRefresh = false } = {}) {
  const validation = validateOrderId(rawOrderId);
  if (!validation.valid) {
    showInputError(validation.error);
    return;
  }

  clearInputError();
  activeOrderId = validation.normalized;
  orderInput.value = activeOrderId;

  // Keep URL query parameter synchronized for shareable/refreshable tracking links
  const url = new URL(window.location.href);
  url.searchParams.set('orderId', activeOrderId);
  window.history.replaceState({}, '', url.toString());

  if (!isRefresh) {
    setViewState('loading');
  } else {
    refreshBtn.disabled = true;
  }

  const { client, error: configError } = getSupabaseClient();
  if (configError) {
    errorTitleEl.textContent = 'Supabase Configuration Required';
    errorMessageEl.textContent = configError;
    setViewState('error');
    refreshBtn.disabled = false;
    return;
  }

  try {
    const { data, error } = await client.rpc('get_public_order_tracking', {
      p_order_id: activeOrderId,
    });

    if (error) {
      throw error;
    }

    if (!data || data.found !== true || !data.order) {
      errorTitleEl.textContent = 'Order Not Found';
      errorMessageEl.textContent = ORDER_NOT_FOUND_MESSAGE;
      setViewState('error');
      return;
    }

    renderOrderResults(data.order, data.history || []);
    if (isRefresh) {
      showToast('Order status refreshed.', 'success');
    }
  } catch (err) {
    console.error('Error tracking order:', err);
    errorTitleEl.textContent = 'Unable to Retrieve Order';
    errorMessageEl.textContent =
      'We encountered a temporary issue while checking this order. Please try again in a moment.';
    setViewState('error');
  } finally {
    refreshBtn.disabled = false;
  }
}

orderInput?.addEventListener('input', clearInputError);

searchForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  fetchAndDisplayOrder(orderInput.value);
});

refreshBtn?.addEventListener('click', () => {
  if (activeOrderId) {
    fetchAndDisplayOrder(activeOrderId, { isRefresh: true });
  }
});

// On page load / refresh: retrieve fresh data if orderId is in URL
const initialParams = new URLSearchParams(window.location.search);
const initialOrderId = initialParams.get('orderId');
if (initialOrderId && initialOrderId.trim()) {
  fetchAndDisplayOrder(initialOrderId);
} else {
  setViewState('empty');
}
