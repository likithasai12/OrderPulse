// Home Page Logic: Navigation toggle & Order ID validation + redirect
import { validateOrderId } from './constants.js';
import { initResponsiveNavbar, getTrackingUrl } from './ui.js';

initResponsiveNavbar();

const form = document.getElementById('home-track-form');
const input = document.getElementById('home-order-id');
const errorEl = document.getElementById('home-track-error');

function clearValidationError() {
  input.classList.remove('is-invalid');
  errorEl.hidden = true;
  errorEl.textContent = '';
}

input?.addEventListener('input', clearValidationError);

form?.addEventListener('submit', (event) => {
  event.preventDefault();
  const result = validateOrderId(input.value);

  if (!result.valid) {
    input.classList.add('is-invalid');
    errorEl.textContent = result.error;
    errorEl.hidden = false;
    input.focus();
    return;
  }

  clearValidationError();
  window.location.href = getTrackingUrl(result.normalized);
});
