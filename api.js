// MPL Tasks — connection to the Google Apps Script backend (Api.gs)
// • Server URL: in-app "Server settings" override, else config.js
// • Two ways to connect: POST first, then GET ?api= as an automatic fallback
// • Plain-English errors
(function () {
  const cfg = window.APP_CONFIG || {};
  const TOKEN_KEY = 'mpl2_token';
  const URL_KEY = 'mpl2_server';
  const VALID = /^https:\/\/script\.google(usercontent)?\.com\/.+\/exec$/;

  const store = {
    get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
    set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} }
  };
  const builtIn = () => { const u = String(cfg.APPS_SCRIPT_URL || '').trim(); return VALID.test(u) ? u : ''; };
  const serverUrl = () => store.get(URL_KEY) || builtIn();

  function fail(msg, code) { const e = new Error(msg); e.code = code; return e; }

  function interpret(text, status) {
    let json = null;
    try { json = JSON.parse(text); } catch (e) {}
    if (json && typeof json.ok === 'boolean') {
      if (!json.ok) throw fail(json.error || 'Request failed.', json.code || 'API');
      return json.data;
    }
    if (/accounts\.google\.com|ServiceLogin|Sign in - Google/i.test(text) || status === 401 || status === 403) {
      throw fail('The server asks for a Google login. In Apps Script, set the deployment\'s "Who has access" to Anyone.', 'SETUP');
    }
    if (/<html/i.test(text)) {
      throw fail('The server sent a web page instead of data. In Apps Script, deploy a new version that includes Api.gs.', 'SETUP');
    }
    throw fail('The server sent an unexpected answer (HTTP ' + (status || '?') + ').', 'SERVER');
  }

  async function send(url, body, timeout, method) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = method === 'GET'
        ? await fetch(url + (url.includes('?') ? '&' : '?') + 'api=' + encodeURIComponent(JSON.stringify(body)), { signal: ctl.signal, redirect: 'follow' })
        : await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: ctl.signal, redirect: 'follow' });
      return interpret(await res.text(), res.status);
    } catch (e) {
      if (e.code) throw e;
      throw fail(e.name === 'AbortError' ? 'TIMEOUT' : 'BLOCKED', 'TRANSPORT');
    } finally { clearTimeout(timer); }
  }

  async function call(action, payload, opts) {
    opts = opts || {};
    const url = opts.url || serverUrl();
    if (!url) return window.DemoBackend.handle(action, payload || {}, store.get(TOKEN_KEY));
    if (navigator.onLine === false) throw fail('You are offline. Showing the last saved data.', 'NETWORK');
    const body = { action, payload: payload || {}, token: store.get(TOKEN_KEY) };
    const timeout = opts.timeout || 30000;
    try {
      return await send(url, body, timeout, 'POST');
    } catch (e) {
      if (e.code !== 'TRANSPORT') throw e;
      try { return await send(url, body, timeout, 'GET'); }
      catch (e2) {
        if (e2.code !== 'TRANSPORT') throw e2;
        throw fail(e2.message === 'TIMEOUT' ? 'The server took too long to answer. Try again.' : 'Cannot reach the server. Check your internet connection.', 'NETWORK');
      }
    }
  }

  window.Api = {
    get isDemo() { return !serverUrl(); },
    serverUrl, builtIn,
    isValidUrl: (u) => VALID.test(String(u || '').trim()),
    setServerUrl(u) { store.set(URL_KEY, String(u || '').trim()); },
    hasSession: () => !!store.get(TOKEN_KEY),
    async test(u) { const d = await call('ping', {}, { url: String(u || '').trim(), timeout: 20000 }); return d && d.version; },
    async login(identifier, password) { const d = await call('login', { identifier, password }); store.set(TOKEN_KEY, d.token); return d.user; },
    async logout() { try { await call('logout', {}, { timeout: 8000 }); } catch (e) {} store.set(TOKEN_KEY, ''); },
    data: (month) => call('getPortalData', { month: month || null }),
    assign: (task) => call('delegateTask', { task }),
    setStatus: (rowIndex, status) => call('updateTaskStatus', { rowIndex, status }),
    setRemarks: (rowIndex, remarks) => call('updateTaskRemarks', { rowIndex, remarks }),
    setRepeat: (rowIndex, repeatFrequency) => call('updateTaskRepeat', { rowIndex, repeatFrequency }),
    remind: (rowIndex) => call('sendReminder', { rowIndex }),
    changePassword: (currentPassword, newPassword) => call('changePassword', { currentPassword, newPassword }),
    // Completion requests
    requestCompletion: (rowIndex, completedOn, note) => call('requestCompletion', { rowIndex, completedOn, note }),
    cancelRequest: (requestId) => call('cancelCompletionRequest', { requestId }),
    review: (requestId, decision, completedOn, note) => call('reviewCompletion', { requestId, decision, completedOn, note })
  };
})();
