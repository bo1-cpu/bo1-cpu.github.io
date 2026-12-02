/**
 * Api.gs
 * JSON API for the MPL Task mobile app (Android APK).
 *
 * Add this file to your existing Apps Script project. It does NOT change
 * Code.gs / Rewards.gs / Notifications.gs — it wraps their functions.
 *
 * Security model:
 *  - The app logs in with Employee ID/Email + password (authenticateUser).
 *  - The server issues a random session token (stored in Script Properties).
 *  - Every other call must send that token. The user's email is taken from
 *    the token on the server, never trusted from the app.
 *
 * Deploy: Deploy > New deployment > Web app
 *         Execute as: Me   |   Who has access: Anyone
 *         Copy the /exec URL into the GitHub variable APPS_SCRIPT_URL.
 */

const API_VERSION = '1.1.0';
const SESSION_PREFIX = 'MPLAPP_SESS_';
const SESSION_DAYS = 30;

// ============================================================
// ENTRY POINTS
//  - POST  (body = JSON)              -> doPost
//  - GET   ?api=<url-encoded JSON>    -> doGet in Code.gs forwards here
//    (the GET path is a fallback the app uses if POST is blocked)
// ============================================================

function doPost(e) {
  return handleApiRequest_((e && e.postData && e.postData.contents) || '{}');
}

/** Called by doGet() in Code.gs when the URL has ?api=... */
function handleApiGet_(e) {
  return handleApiRequest_(String((e && e.parameter && e.parameter.api) || '{}'));
}

function handleApiRequest_(rawJson) {
  let req = {};
  try {
    req = JSON.parse(rawJson || '{}');
  } catch (err) {
    return jsonOut_({ ok: false, error: 'Invalid request body.' });
  }

  const action = String(req.action || '').trim();
  const p = req.payload || {};

  try {
    // ---------- Public actions ----------
    if (action === 'ping') {
      return jsonOut_({ ok: true, data: { version: API_VERSION, time: new Date().toISOString() } });
    }

    if (action === 'login') {
      const res = authenticateUser(p.identifier, p.password);
      if (!res || !res.success) {
        return jsonOut_({ ok: false, error: (res && res.message) || 'Login failed.' });
      }
      const token = createSession_(res.user);
      return jsonOut_({ ok: true, data: { token: token, user: res.user } });
    }

    // ---------- Authenticated actions ----------
    const session = getSession_(req.token);
    if (!session) {
      return jsonOut_({ ok: false, error: 'Session expired. Please sign in again.', code: 'AUTH' });
    }
    const email = session.email;

    switch (action) {
      case 'logout':
        destroySession_(req.token);
        return jsonOut_({ ok: true, data: true });

      case 'getPortalData': {
        const data = getPortalData(email, p.month || null, session.empId);
        if (data && data.error) return jsonOut_({ ok: false, error: data.error });
        delete data.rewardAmount; // prize money is decided by management, never shown in the app
        return jsonOut_({ ok: true, data: data });
      }

      case 'delegateTask':
        return wrap_(delegateTask(p.task || {}, email));

      case 'updateTaskStatus':
        return wrap_(updateTaskStatus(p.rowIndex, p.status, email));

      case 'updateTaskRemarks':
        return wrap_(updateTaskRemarks(p.rowIndex, p.remarks, email));

      case 'updateTaskRepeat':
        return wrap_(updateTaskRepeat(p.rowIndex, p.repeatFrequency, email));

      case 'sendReminder':
        return wrap_(sendSingleReminder(p.rowIndex, email));

      case 'changePassword': {
        const r = changeUserPassword(email, p.currentPassword, p.newPassword);
        if (r && r.success) destroyAllSessionsFor_(email, req.token); // sign out other devices
        return wrap_(r);
      }

      default:
        return jsonOut_({ ok: false, error: 'Unknown action: ' + action });
    }
  } catch (err) {
    console.error('API ' + action + ':', err);
    return jsonOut_({ ok: false, error: 'Server error. Please try again.' });
  }
}

// ============================================================
// HELPERS
// ============================================================

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/** Converts the existing { success, message, ... } shape to { ok, data, error }. */
function wrap_(res) {
  if (res && res.success === false) {
    return jsonOut_({ ok: false, error: res.message || 'Request failed.' });
  }
  return jsonOut_({ ok: true, data: res || {} });
}

// ============================================================
// SESSIONS (Script Properties)
// ============================================================

function createSession_(user) {
  const props = PropertiesService.getScriptProperties();
  pruneSessions_(props);

  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const session = {
    email: String(user.email || '').trim().toLowerCase(),
    empId: String(user.empId || '').trim(),
    exp: Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000
  };
  props.setProperty(SESSION_PREFIX + token, JSON.stringify(session));
  return token;
}

function getSession_(token) {
  if (!token || !/^[a-f0-9]{64}$/i.test(String(token))) return null;
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty(SESSION_PREFIX + token);
  if (!raw) return null;

  try {
    const s = JSON.parse(raw);
    if (!s.exp || s.exp < Date.now()) {
      props.deleteProperty(SESSION_PREFIX + token);
      return null;
    }
    // Make sure the user is still active (also blocks deactivated staff instantly)
    const auth = getAuthorizedUser(s.email);
    if (!auth.success) {
      props.deleteProperty(SESSION_PREFIX + token);
      return null;
    }
    return s;
  } catch (e) {
    props.deleteProperty(SESSION_PREFIX + token);
    return null;
  }
}

function destroySession_(token) {
  if (!token) return;
  PropertiesService.getScriptProperties().deleteProperty(SESSION_PREFIX + token);
}

function destroyAllSessionsFor_(email, keepToken) {
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(SESSION_PREFIX) !== 0) return;
    if (keepToken && k === SESSION_PREFIX + keepToken) return;
    try {
      if (JSON.parse(all[k]).email === String(email).toLowerCase()) props.deleteProperty(k);
    } catch (e) {
      props.deleteProperty(k);
    }
  });
}

function pruneSessions_(props) {
  const all = props.getProperties();
  const now = Date.now();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(SESSION_PREFIX) !== 0) return;
    try {
      if (JSON.parse(all[k]).exp < now) props.deleteProperty(k);
    } catch (e) {
      props.deleteProperty(k);
    }
  });
}

/** Run manually from the editor to sign everyone out of the mobile app. */
function signOutAllMobileSessions() {
  const props = PropertiesService.getScriptProperties();
  Object.keys(props.getProperties()).forEach(function (k) {
    if (k.indexOf(SESSION_PREFIX) === 0) props.deleteProperty(k);
  });
}


// ============================================================
// ONE-CLICK SETUP CHECK
// Select "checkMobileApiSetup" in the toolbar and click Run.
// Read the result in the Execution log.
// ============================================================

/**
 * Optional: paste your /exec URL here. If left empty, the script uses
 * the URL of its own latest web-app deployment.
 */
const MOBILE_API_URL_OVERRIDE = '';

function checkMobileApiSetup() {
  const lines = [];
  const say = function (t) { lines.push(t); };

  // 1. Sheets
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ['Emp_Rewards', 'Users', 'Settings'].forEach(function (n) {
    say((ss.getSheetByName(n) ? '✅' : '❌') + ' Sheet tab "' + n + '"' + (ss.getSheetByName(n) ? ' found' : ' MISSING — run menu 🎯 MPL Task Portal → Verify / Initialize Sheet Headers'));
  });

  // 2. Daily trigger
  const hasTrigger = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'sendDailyRemindersAndRecalculate';
  });
  say(hasTrigger ? '✅ Daily 8 AM trigger installed' : '⚠️ Daily trigger NOT installed — run menu 🎯 MPL Task Portal → Install Daily 8:00 AM Trigger');

  // 3. Web app URL
  let url = String(MOBILE_API_URL_OVERRIDE || '').trim();
  if (!url) {
    try { url = ScriptApp.getService().getUrl() || ''; } catch (e) { url = ''; }
  }
  if (!url) {
    say('❌ No web-app deployment found — Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone)');
    Logger.log('\n' + lines.join('\n'));
    return;
  }
  if (/\/dev(\?|$)/.test(url)) {
    say('⚠️ This is a /dev test URL. Use the /exec URL from Deploy → Manage deployments.');
  }
  say('ℹ️ Web app URL: ' + url);

  // 4. Call the API exactly like a phone would (no Google login)
  try {
    const resp = UrlFetchApp.fetch(
      url + (url.indexOf('?') >= 0 ? '&' : '?') + 'api=' + encodeURIComponent(JSON.stringify({ action: 'ping' })),
      { muteHttpExceptions: true, followRedirects: true }
    );
    const code = resp.getResponseCode();
    const body = resp.getContentText();
    let json = null;
    try { json = JSON.parse(body); } catch (e) {}

    if (json && json.ok) {
      say('✅ API answered: version ' + json.data.version + ' — the mobile app can connect. Copy the URL above into GitHub variable APPS_SCRIPT_URL.');
    } else if (/accounts\.google\.com|ServiceLogin|Sign in/i.test(body) || code === 401 || code === 403) {
      say('❌ The API needs a Google login, so phones cannot reach it.');
      say('   Fix: Deploy → Manage deployments → ✏️ → "Who has access" = Anyone → Deploy.');
      say('   If "Anyone" is not in the list, your Workspace admin must allow it (Admin console → Apps → Google Workspace → Drive and Docs → Sharing settings → allow users to publish/share outside the organisation).');
    } else if (/<html/i.test(body)) {
      say('❌ The URL returned a web page, not the API. Most likely the deployment is an OLD version without Api.gs.');
      say('   Fix: Deploy → Manage deployments → ✏️ → Version: New version → Deploy.');
    } else {
      say('❌ Unexpected answer (HTTP ' + code + '): ' + body.slice(0, 200));
    }
  } catch (err) {
    say('❌ Could not call the URL: ' + err);
  }

  Logger.log('\n' + lines.join('\n'));
}
