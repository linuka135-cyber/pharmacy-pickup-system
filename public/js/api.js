const API_BASE = '';

// --- Auth Storage Helpers ---
function saveAuthSession(token, user) {
  localStorage.setItem('pharmacy_token', token);
  localStorage.setItem('pharmacy_user', JSON.stringify(user));
}

function getAuthToken() {
  return localStorage.getItem('pharmacy_token');
}

function getCurrentUser() {
  const raw = localStorage.getItem('pharmacy_user');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function clearAuthSession() {
  localStorage.removeItem('pharmacy_token');
  localStorage.removeItem('pharmacy_user');
}

// --- Shared Fetch Wrapper ---
async function apiRequest(endpoint, options = {}) {
  const token = getAuthToken();
  const headers = {
    ...(options.headers || {})
  };

  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (response.status === 401) {
    const isAuthEndpoint = endpoint.startsWith('/api/auth/login') || endpoint.startsWith('/api/auth/register');
    if (!isAuthEndpoint) {
      clearAuthSession();
      window.location.href = '/index.html?expired=1';
      throw new Error('Session expired. Please log in again.');
    }
  }

  if (!response.ok) {
    const message = (data && (data.message || data.error)) || `Request failed (${response.status})`;
    throw new Error(message);
  }

  return data;
}

// --- Bootstrap 5 Alert Helper ---
function showAlert(message, type = 'success', containerId = 'alertContainer', autoHideMs = 4500) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const wrapper = document.createElement('div');
  wrapper.className = `alert alert-${type} alert-dismissible fade show`;
  wrapper.setAttribute('role', 'alert');
  wrapper.innerHTML = `
    <span>${escapeHtml(message)}</span>
    <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>
  `;

  container.innerHTML = '';
  container.appendChild(wrapper);

  if (autoHideMs > 0) {
    setTimeout(() => {
      wrapper.classList.remove('show');
      setTimeout(() => wrapper.remove(), 200);
    }, autoHideMs);
  }
}

// --- Shared UI Formatters ---
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPrice(amount) {
  const num = Number(amount);
  if (Number.isNaN(num)) return 'Rs. 0.00';
  return `Rs. ${num.toFixed(2)}`;
}

function getStockBadgeHtml(stockQuantity) {
  const qty = Number(stockQuantity);
  if (qty <= 0) {
    return '<span class="badge rounded-pill badge-out-of-stock">Out of Stock</span>';
  }
  if (qty <= 10) {
    return `<span class="badge rounded-pill badge-low-stock">Low Stock (${qty})</span>`;
  }
  return `<span class="badge rounded-pill badge-in-stock">In Stock (${qty})</span>`;
}

function getStatusBadgeHtml(status) {
  const map = {
    Pending: 'status-pending',
    Preparing: 'status-preparing',
    'Ready for Pickup': 'status-ready',
    Completed: 'status-completed',
    Cancelled: 'status-cancelled'
  };
  const cls = map[status] || 'bg-secondary text-white';
  return `<span class="badge rounded-pill ${cls}">${escapeHtml(status)}</span>`;
}