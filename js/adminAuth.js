// Admin Authentication Module (Login + Reusable Session/Profile Guard)
import { getSupabaseClient } from './supabaseClient.js';
import { getAdminDashboardUrl, getAdminLoginUrl } from './ui.js';

/**
 * Verify that the current authenticated Supabase session belongs to an authorized admin
 * present in public.admin_profiles.
 */
export async function verifyAdminSession() {
  const { client, error: configError } = getSupabaseClient();
  if (configError) {
    return { authenticated: false, isAdmin: false, error: configError, client: null };
  }

  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError || !sessionData?.session?.user) {
    return { authenticated: false, isAdmin: false, error: null, client };
  }

  const user = sessionData.session.user;
  const { data: profile, error: profileError } = await client
    .from('admin_profiles')
    .select('id, full_name, role, created_at')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return {
      authenticated: true,
      isAdmin: false,
      user,
      profile: null,
      error: 'Your account does not have OrderPulse administrator privileges.',
      client,
    };
  }

  return {
    authenticated: true,
    isAdmin: true,
    user,
    profile,
    error: null,
    client,
  };
}

export async function signOutAdmin() {
  const { client } = getSupabaseClient();
  if (client) {
    await client.auth.signOut();
  }
  window.location.href = getAdminLoginUrl();
}

// Initialize Login Page behavior only when running on admin/login.html
const loginForm = document.getElementById('admin-login-form');
if (loginForm) {
  const emailInput = document.getElementById('admin-email');
  const passwordInput = document.getElementById('admin-password');
  const togglePwdBtn = document.getElementById('toggle-password-btn');
  const eyeOpen = document.getElementById('eye-icon-open');
  const eyeClosed = document.getElementById('eye-icon-closed');
  const emailErrEl = document.getElementById('email-error');
  const passwordErrEl = document.getElementById('password-error');
  const alertEl = document.getElementById('login-alert');
  const submitBtn = document.getElementById('login-submit-btn');
  const submitLabel = document.getElementById('login-btn-label');

  function showAlert(msg) {
    alertEl.textContent = msg;
    alertEl.hidden = false;
  }

  function clearErrors() {
    alertEl.hidden = true;
    alertEl.textContent = '';
    emailErrEl.hidden = true;
    passwordErrEl.hidden = true;
    emailInput.classList.remove('is-invalid');
    passwordInput.classList.remove('is-invalid');
  }

  function setLoading(isLoading) {
    submitBtn.disabled = isLoading;
    if (isLoading) {
      submitLabel.innerHTML = `<span class="spinner" aria-hidden="true"></span> Signing in...`;
    } else {
      submitLabel.textContent = 'Sign In to Dashboard';
    }
  }

  togglePwdBtn?.addEventListener('click', () => {
    const isPassword = passwordInput.type === 'password';
    passwordInput.type = isPassword ? 'text' : 'password';
    togglePwdBtn.setAttribute('aria-pressed', String(isPassword));
    togglePwdBtn.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
    eyeOpen.hidden = isPassword;
    eyeClosed.hidden = !isPassword;
  });

  emailInput?.addEventListener('input', clearErrors);
  passwordInput?.addEventListener('input', clearErrors);

  // Redirect if already authenticated as an admin
  verifyAdminSession().then((status) => {
    if (status.error && !status.client) {
      showAlert(status.error);
      return;
    }
    if (status.authenticated && status.isAdmin) {
      window.location.replace(getAdminDashboardUrl());
    }
  });

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearErrors();

    const email = emailInput.value.trim();
    const password = passwordInput.value;
    let hasError = false;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      emailInput.classList.add('is-invalid');
      emailErrEl.textContent = 'Please enter a valid administrator email address.';
      emailErrEl.hidden = false;
      hasError = true;
    }

    if (!password) {
      passwordInput.classList.add('is-invalid');
      passwordErrEl.textContent = 'Please enter your password.';
      passwordErrEl.hidden = false;
      hasError = true;
    }

    if (hasError) return;

    const { client, error: configError } = getSupabaseClient();
    if (configError) {
      showAlert(configError);
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await client.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        showAlert(error.message || 'Invalid email or password.');
        return;
      }

      if (!data?.user) {
        showAlert('Authentication failed. Please try again.');
        return;
      }

      // Confirm user exists in admin_profiles (database-enforced authorization)
      const { data: profile, error: profileError } = await client
        .from('admin_profiles')
        .select('id, role')
        .eq('id', data.user.id)
        .maybeSingle();

      if (profileError || !profile) {
        await client.auth.signOut();
        showAlert('Access denied. Your account does not have administrator privileges.');
        return;
      }

      window.location.href = getAdminDashboardUrl();
    } catch (err) {
      console.error('Admin sign-in error:', err);
      showAlert('Unable to connect to authentication service. Please try again.');
    } finally {
      setLoading(false);
    }
  });
}
