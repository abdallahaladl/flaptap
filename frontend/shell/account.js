/* ==========================================================================
   ACCOUNT
   The drawer for signing in, creating an account, and the learner's own
   profile and security. The shell decides when it is needed.
   ========================================================================== */
(function (global) {
  'use strict';

  const Shell = global.FlaptapShell;
  const { t, apiFetch, showToast, withButtonLoading, icon } = Shell;
  const { escapeHtml, formatShortDate, parseUserAgent } = global.FlaptapUtils;
  const { choose } = global.FlaptapWidgets;
  const Prefs = global.FlaptapTranslationPrefs;
  const byId = (id) => document.getElementById(id);

  let openedBy = null;

  /* ---------- Opening and closing ----------------------------------------- */

  function showAuthTab(name) {
    choose(document.querySelectorAll('[data-auth-tab]'), (tab) => tab.dataset.authTab === name, 'aria-selected');
    byId('login-form').hidden = name !== 'login';
    byId('register-form').hidden = name !== 'register';
    byId('auth-error-box').hidden = true;
  }

  function showProfileTab(name) {
    choose(document.querySelectorAll('[data-drawer-tab]'), (tab) => tab.dataset.drawerTab === name, 'aria-selected');
    document.querySelectorAll('[data-drawer-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.drawerPanel !== name;
    });
    if (name === 'security') void showSessions();
  }

  function open({ tab = 'login', message = '' } = {}) {
    const { user } = Shell.state;
    const backdrop = byId('account-drawer-backdrop');
    if (backdrop.hidden) openedBy = document.activeElement;
    byId('drawer-guest-view').hidden = Boolean(user);
    byId('drawer-profile-view').hidden = !user;
    if (user) {
      byId('profile-name').textContent = user.name;
      byId('profile-email').textContent = user.email;
      byId('profile-avatar-fallback').textContent = initialOf(user);
      byId('pref-name').value = user.name;
      byId('current-password-group').hidden = user.hasPassword === false;
      byId('current-password-input').required = user.hasPassword !== false;
      byId('password-change-form').reset();
      showProfileTab('profile');
    } else {
      byId('auth-gate-banner').hidden = !message;
      byId('auth-gate-desc').textContent = message;
      showAuthTab(tab);
      fillLanguages();
    }
    backdrop.hidden = false;
    (user ? byId('close-account-btn') : byId(tab === 'register' ? 'reg-name' : 'login-email')).focus();
  }

  function close() {
    const backdrop = byId('account-drawer-backdrop');
    if (backdrop.hidden) return;
    backdrop.hidden = true;
    openedBy?.focus?.();
    openedBy = null;
  }

  function keepFocusInside(event) {
    const stops = [...byId('account-drawer-backdrop').querySelectorAll('a[href], button, input, select')].filter(
      (el) => !el.disabled && el.offsetParent,
    );
    const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
    if (document.activeElement !== edge) return;
    event.preventDefault();
    (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
  }

  const fillLanguages = () =>
    Prefs.bindDualSelects({ langSelect: byId('reg-native-lang'), dialectSelect: byId('reg-native-dialect'), isGlobal: true });

  /* ---------- Header button ----------------------------------------------- */

  const initialOf = (user) => (user.name || user.email || '?').trim().charAt(0).toUpperCase();

  function showWho() {
    const { user } = Shell.state;
    byId('account-guest-icon').hidden = Boolean(user);
    byId('account-avatar').hidden = !user;
    byId('account-avatar').textContent = user ? initialOf(user) : '';
    byId('account-btn-label').textContent = user ? user.name.split(/\s+/)[0] : t('signIn');
  }

  /* ---------- Signing in and out ------------------------------------------ */

  async function signIn(form, address, body, greeting) {
    const errorBox = byId('auth-error-box');
    errorBox.hidden = true;
    await withButtonLoading(form.querySelector('[type="submit"]'), '...', async () => {
      try {
        const { user, stats } = await apiFetch(address, {
          method: 'POST',
          body: JSON.stringify({ ...body, guestToken: Shell.state.guestToken }),
        });
        form.reset();
        close();
        Shell.setUser(user, stats);
        showToast(`${greeting}, ${user.name}`);
        await Shell.resumePending();
      } catch (error) {
        errorBox.textContent = error.message;
        errorBox.hidden = false;
      }
    });
  }

  function signedOut(message, options) {
    Shell.forgetPending();
    Shell.setUser(null, null);
    Shell.purgeClientData({ resetAll: true, includeAuth: true, ...options });
    close();
    showToast(message);
  }

  async function showSessions() {
    const list = byId('active-sessions-list');
    try {
      const { sessions = [] } = await apiFetch('/api/auth/sessions', { method: 'GET' });
      byId('revoke-other-sessions-btn').hidden = !sessions.some((session) => !session.isCurrent);
      list.innerHTML = sessions
        .map(
          (session) => `
          <div class="session-item">
            <div class="session-item-meta">
              <span class="session-item-title">${escapeHtml(parseUserAgent(session.userAgent))}</span>
              <span class="session-item-sub">${session.isCurrent ? 'This device' : escapeHtml(formatShortDate(session.lastActiveAt))}</span>
            </div>
            ${
              session.isCurrent
                ? ''
                : `<button type="button" class="icon-action icon-action--sm is-danger" data-revoke-session="${escapeHtml(session.sessionId)}" aria-label="${escapeHtml(t('signOut'))}" title="${escapeHtml(t('signOut'))}">${icon('log-out')}</button>`
            }
          </div>`,
        )
        .join('');
    } catch {
      list.innerHTML = '';
    }
  }

  /** Runs a request from the drawer and says how it went. */
  async function attempt(run, message) {
    try {
      const result = await run();
      if (message) showToast(message);
      return result;
    } catch (error) {
      showToast(error.message);
      return null;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const backdrop = byId('account-drawer-backdrop');
    byId('open-account-btn').addEventListener('click', () => open());
    byId('close-account-btn').addEventListener('click', close);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop || event.target.closest('[data-route-section]')) close();
    });
    document.addEventListener('keydown', (event) => {
      if (backdrop.hidden) return;
      if (event.key === 'Escape') close();
      if (event.key === 'Tab') keepFocusInside(event);
    });
    document.addEventListener('click', (event) => {
      const trigger = event.target.closest('[data-open-auth]');
      if (trigger) open({ tab: trigger.dataset.openAuth });
    });
    document.querySelectorAll('[data-auth-tab]').forEach((tab) => {
      tab.addEventListener('click', () => showAuthTab(tab.dataset.authTab));
    });
    document.querySelectorAll('[data-drawer-tab]').forEach((tab) => {
      tab.addEventListener('click', () => showProfileTab(tab.dataset.drawerTab));
    });

    byId('login-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const body = { email: byId('login-email').value, password: byId('login-password').value };
      void signIn(event.target, '/api/auth/login', body, 'Welcome back');
    });
    byId('register-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const body = {
        name: byId('reg-name').value,
        email: byId('reg-email').value,
        password: byId('reg-password').value,
        nativeLanguage: Prefs.composeTag(byId('reg-native-lang').value || 'ar', byId('reg-native-dialect').value || ''),
        uiLanguage: global.FlaptapI18n.language(),
      };
      void signIn(event.target, '/api/auth/register', body, 'Welcome');
    });
    byId('profile-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const saved = await attempt(
        () => apiFetch('/api/auth/preferences', { method: 'PATCH', body: JSON.stringify({ name: byId('pref-name').value }) }),
        'Saved',
      );
      if (!saved) return;
      Shell.setUser(saved.user, saved.stats);
      byId('profile-name').textContent = saved.user.name;
    });
    byId('password-change-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const saved = await attempt(
        () =>
          apiFetch('/api/auth/password', {
            method: 'POST',
            body: JSON.stringify({
              currentPassword: byId('current-password-input').value,
              newPassword: byId('new-password-input').value,
            }),
          }),
        'Password updated',
      );
      if (!saved) return;
      event.target.reset();
      if (saved.user) Shell.setUser(saved.user, Shell.state.stats);
      void showSessions();
    });
    byId('active-sessions-list').addEventListener('click', async (event) => {
      const button = event.target.closest('[data-revoke-session]');
      if (!button) return;
      await attempt(
        () => apiFetch(`/api/auth/sessions/${encodeURIComponent(button.dataset.revokeSession)}`, { method: 'DELETE' }),
        'Device signed out',
      );
      void showSessions();
    });
    byId('revoke-other-sessions-btn').addEventListener('click', async () => {
      await attempt(() => apiFetch('/api/auth/sessions/others', { method: 'DELETE' }), 'Other devices signed out');
      void showSessions();
    });
    byId('logout-btn').addEventListener('click', async () => {
      if (await attempt(() => apiFetch('/api/auth/logout', { method: 'POST' }))) signedOut('Signed out');
    });
    byId('delete-account-btn').addEventListener('click', async () => {
      const isSure = await global.FlaptapConfirm.ask({
        title: t('deleteAccountHeading'),
        message: t('confirmDeleteAccount'),
        detail: Shell.state.user?.email || '',
        confirmLabel: t('delete'),
        requirePhrase: 'DELETE',
      });
      if (!isSure) return;
      const done = await attempt(() => apiFetch('/api/auth/account', { method: 'DELETE' }));
      if (done) signedOut('Your account and its data are deleted', { resetPreferences: true });
    });
  });

  global.addEventListener('flaptap:sign-in-needed', ({ detail }) => open({ message: detail.message }));
  global.addEventListener('flaptap:account-open', () => open());
  global.addEventListener('flaptap:user-changed', showWho);
  global.addEventListener('flaptap:ui-lang-changed', showWho);
  global.addEventListener('flaptap:languages-loaded', () => {
    if (!byId('account-drawer-backdrop')?.hidden) fillLanguages();
  });
})(window);
