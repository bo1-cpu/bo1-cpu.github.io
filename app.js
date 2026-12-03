// MPL Tasks — app logic
(function () {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const CACHE_KEY = 'mpl2_cache';
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const S = { user: null, data: null, mgr: false, tab: 'today', taskSeg: 'open', q: '', month: 'ALL', lbMonth: null, loading: false, syncedAt: 0, installEvt: null };

  // ------------------------------------------------------------ helpers
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ic = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
  const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const AV = ['#04588A', '#0E7490', '#5B4BB7', '#9A5B13', '#A23B72', '#1E7A4C', '#3F5B73', '#B4472E'];
  const avColor = (n) => { let h = 0; for (const c of String(n || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return AV[h % AV.length]; };
  const avatar = (n) => `<span class="av" style="background:${avColor(n)}">${esc(initials(n))}</span>`;
  const first = (n) => String(n || '').split(' ')[0];
  const signed = (n) => (n > 0 ? '+' : '') + n;
  const parse = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const short = (s) => { const d = parse(s); return d ? `${d.getDate()} ${MON[d.getMonth()]}` : '—'; };
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

  function toast(msg, kind, action) {
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.innerHTML = ic(kind === 'ok' ? 'check' : kind === 'bad' ? 'x' : 'bell') + `<span>${esc(msg)}</span>` + (action ? `<button>${esc(action.label)}</button>` : '');
    if (action) el.querySelector('button').onclick = () => { action.run(); el.remove(); };
    $('#toasts').appendChild(el);
    requestAnimationFrame(() => el.classList.add('on'));
    setTimeout(() => { el.classList.remove('on'); setTimeout(() => el.remove(), 250); }, action ? 8000 : 3500);
  }
  function busy(btn, on) {
    if (!btn) return;
    if (on) { btn.dataset.html = btn.innerHTML; btn.innerHTML = '<span class="spin"></span>'; btn.disabled = true; }
    else if (btn.dataset.html != null) { btn.innerHTML = btn.dataset.html; btn.disabled = false; }
  }

  // ------------------------------------------------------------ month labels
  // Google Sheets can turn "November 2026" into a date; show it as "November 2026" again.
  const FULL_MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function monthLabel(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s || /^[A-Za-z]+ \d{4}$/.test(s)) return s;
    const m = /^(?:[A-Za-z]{3},? )?([A-Za-z]{3})[a-z]* (\d{1,2}),? (\d{4})/.exec(s);           // "Sun Nov 01 2026 …"
    if (m) { const i = MON.findIndex(x => x.toLowerCase() === m[1].toLowerCase()); if (i >= 0) return FULL_MON[i] + ' ' + m[3]; }
    const iso = /^(\d{4})-(\d{2})/.exec(s);                                                        // "2026-11-01…"
    if (iso) return FULL_MON[+iso[2] - 1] + ' ' + iso[1];
    return s;
  }
  function cleanData(d) {
    d.tasks = (d.tasks || []).map(t => { t.month = monthLabel(t.month); return norm(t); });
    d.currentMonth = monthLabel(d.currentMonth);
    d.monthList = Array.from(new Set((d.monthList || []).map(monthLabel).filter(Boolean)));
    return d;
  }

  // ------------------------------------------------------------ task model
  function norm(t) {
    t.status = String(t.status || 'Pending').trim();
    t.remainingDays = Number(t.remainingDays) || 0;
    t.rewardPoints = Number(t.rewardPoints) || 0;
    t.repeatFrequency = String(t.repeatFrequency || 'One-Time').trim();
    return t;
  }
  const isDone = (t) => /^completed$/i.test(t.status);
  const isRepeat = (t) => /^(weekly|monthly)$/i.test(t.repeatFrequency);
  const daysLeft = (t) => { const d = parse(t.dueDate); return d ? Math.round((d - today0()) / 864e5) : t.remainingDays; };
  function bucket(t) {
    if (isDone(t)) return 'done';
    const d = daysLeft(t);
    return d < 0 ? 'late' : d === 0 ? 'today' : d <= 7 ? 'week' : 'later';
  }
  function when(t) {
    const b = bucket(t), d = daysLeft(t), due = parse(t.dueDate);
    if (b === 'done') return `<div class="when done">Done<small>${short(t.completedOn)}</small></div>`;
    if (b === 'late') return `<div class="when late">${-d}d<small>late</small></div>`;
    if (b === 'today') return `<div class="when soon">Today<small>due</small></div>`;
    if (d === 1) return `<div class="when soon">Tmrw<small>${short(t.dueDate)}</small></div>`;
    if (b === 'week') return `<div class="when later">${DOW[due.getDay()]}<small>${short(t.dueDate)}</small></div>`;
    return `<div class="when later">${short(t.dueDate)}<small>${d} days</small></div>`;
  }
  function dot(t) {
    if (isDone(t)) return 'done';
    if (bucket(t) === 'late') return 'late';
    return /in progress/i.test(t.status) ? 'progress' : '';
  }
  function row(t, withPerson) {
    const bits = [];
    if (withPerson) bits.push(`<span>${esc(t.empName)}</span>`);
    if (/in progress/i.test(t.status) && !isDone(t)) bits.push('<span>In progress</span>');
    if (isRepeat(t)) bits.push(`<span>${ic('repeat')}${esc(t.repeatFrequency)}</span>`);
    if (isDone(t) || bucket(t) === 'late') bits.push(`<span class="pts ${t.rewardPoints >= 0 ? 'plus' : 'minus'}">${signed(t.rewardPoints)} pts</span>`);
    if (t.remarks && !withPerson) bits.push(`<span>${ic('note')}${esc(t.remarks.length > 34 ? t.remarks.slice(0, 34) + '…' : t.remarks)}</span>`);
    return `<button class="row ${isDone(t) ? 'is-done' : ''}" data-task="${t.rowIndex}">
      <span class="status-dot ${dot(t)}"></span>
      <span class="row-main"><span class="row-title">${esc(t.assignedWork)}</span>${bits.length ? `<span class="row-meta">${bits.join('')}</span>` : ''}</span>
      ${when(t)}</button>`;
  }
  const GROUPS = { late: ['Overdue', 'late'], today: ['Due today', 'soon'], week: ['This week', ''], later: ['Later', ''], done: ['Completed', 'done'] };
  function groups(list, order, withPerson, limit) {
    return order.map(k => {
      const items = list.filter(t => bucket(t) === k);
      if (!items.length) return '';
      items.sort((a, b) => k === 'done' ? String(b.completedOn).localeCompare(String(a.completedOn)) : daysLeft(a) - daysLeft(b));
      const shown = limit ? items.slice(0, limit) : items;
      return `<section class="group"><h3 class="group-head ${GROUPS[k][1]}">${GROUPS[k][0]} <span class="n">${items.length}</span></h3>
        <div class="rows">${shown.map(t => row(t, withPerson)).join('')}</div>
        ${limit && items.length > limit ? `<button class="text-btn" style="margin:8px 4px" data-goto="tasks">See all ${items.length}</button>` : ''}</section>`;
    }).join('');
  }
  const empty = (title, text) => `<div class="empty"><img src="img/logo-mark.png" alt=""><h3>${esc(title)}</h3><p>${esc(text)}</p></div>`;

  // The pipe ring: outer pipe wall (track + progress), inner bore line — the three-circle MPL mark as a meter
  function ring(pct, size, big, small, cls) {
    const bigRing = size > 80;
    const r = bigRing ? size / 2 - 9 : size / 2 - 4, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct || 0));
    const w = bigRing ? 14 : 5;
    return `<svg class="ring ${cls || ''}" style="width:${size}px;height:${size}px" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${Math.round(p * 100)} percent">
      <circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${w}"/>
      <circle class="fill" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${w}" stroke-linecap="round"
        stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${size > 80 ? c.toFixed(1) : (c * (1 - p)).toFixed(1)}" data-to="${(c * (1 - p)).toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
      <circle class="bore" cx="${size / 2}" cy="${size / 2}" r="${r - w / 2 - (bigRing ? 7 : 2.5)}"/>
      ${size > 80 ? `<text class="big" x="50%" y="${size / 2 + size * 0.05}" style="font-size:${Math.round(size * 0.23)}px">${esc(big)}</text><text class="small" x="50%" y="${size / 2 + size * 0.19}" style="font-size:${Math.max(10, Math.round(size * 0.088))}px">${esc(small)}</text>`
                  : `<text x="50%" y="${size / 2 + 4}">${esc(big)}</text>`}
    </svg>`;
  }

  // ------------------------------------------------------------ cache & sync
  const saveCache = () => { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ user: S.user, data: S.data, at: S.syncedAt })); } catch (e) {} };
  const loadCache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { return null; } };

  async function sync(silent) {
    if (S.loading || !S.user) return;
    S.loading = true;
    try {
      const d = await Api.data(S.lbMonth);
      S.data = cleanData(d); S.syncedAt = Date.now();
      if (d.user) setUser({ ...S.user, ...d.user });
      saveCache(); offline(false); render();
    } catch (e) {
      if (e.code === 'AUTH') { toast(e.message, 'bad'); return signOut(true); }
      if (e.code === 'NETWORK') offline(true);
      if (!silent || !S.data) toast(e.message, 'bad');
      if (!S.data) render();
    } finally { S.loading = false; endPull(); }
  }
  function offline(on) {
    $('#offline').hidden = !on;
    if (on) $('#offline-time').textContent = S.syncedAt ? new Date(S.syncedAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'earlier';
  }

  // ------------------------------------------------------------ session
  function setUser(u) { S.user = u; S.mgr = /^(manager|admin)$/i.test(String(u.role || '').trim()); }

  async function onLogin(e) {
    e.preventDefault();
    const id = $('#login-id').value.trim(), pw = $('#login-pwd').value;
    if (!id || !pw) return toast('Enter your Employee ID or email and your password.', 'bad');
    const b = $('#login-btn'); busy(b, true);
    try {
      setUser(await Api.login(id, pw));
      $('#login-pwd').value = '';
      S.data = null; S.tab = 'today';
      showApp(); await sync();
    } catch (err) {
      toast(err.message, 'bad');
      if (err.code === 'SETUP' || err.code === 'SERVER') serverSheet(err.message);
    } finally { busy(b, false); }
  }
  async function signOut(quiet) {
    closeSheet();
    await Api.logout();
    try { localStorage.removeItem(CACHE_KEY); } catch (e) {}
    S.user = null; S.data = null;
    $('#app').hidden = true; $('#login').hidden = false;
    if (!quiet) toast('Signed out.');
  }

  // ------------------------------------------------------------ navigation
  const TABS = () => S.mgr
    ? [['today', 'Today', 'today'], ['tasks', 'Tasks', 'tasks'], ['team', 'Team', 'team'], ['board', 'Board', 'board']]
    : [['today', 'Today', 'today'], ['tasks', 'My tasks', 'tasks'], ['board', 'Board', 'board']];
  function showApp() {
    $('#login').hidden = true; $('#app').hidden = false;
    const me = $('#me-btn'); me.textContent = initials(S.user.name); me.style.background = avColor(S.user.name);
    $('#fab').hidden = !S.mgr;
    render();
  }
  function go(tab) { S.tab = tab; $('#scroll').scrollTop = 0; render(); }

  function render() {
    if (!S.user) return;
    const lateN = S.data ? (S.data.tasks || []).filter(t => bucket(t) === 'late').length : 0;
    $('#nav').innerHTML = TABS().map(([id, label, icon]) =>
      `<button class="${S.tab === id ? 'on' : ''}" data-tab="${id}" aria-current="${S.tab === id ? 'page' : 'false'}">${ic(icon)}<span>${label}</span>${id === 'tasks' && lateN ? `<span class="count">${lateN}</span>` : ''}</button>`).join('');
    const tab = TABS().find(x => x[0] === S.tab) || TABS()[0];
    S.tab = tab[0];
    $('#top-title').textContent = tab[0] === 'today' ? 'Today' : tab[1];
    $('#fab').hidden = !S.mgr || S.tab === 'board';
    const v = $('#view');
    if (!S.data) { v.innerHTML = '<div class="sk hero-sk"></div><div class="sk"></div><div class="sk"></div><div class="sk"></div>'; return; }
    ({ today: viewToday, tasks: viewTasks, team: viewTeam, board: viewBoard })[S.tab](v);
  }

  // ------------------------------------------------------------ Today
  function monthStats(tasks) {
    const m = S.data.currentMonth;
    const inMonth = tasks.filter(t => !m || t.month === m);
    const done = inMonth.filter(isDone);
    return { total: inMonth.length, done: done.length, onTime: done.filter(t => t.completedWithinTime === 'Yes').length };
  }
  // Ring size follows the screen: about a third of its width, between 96 and 140 px
  const heroSize = () => Math.round(Math.min(140, Math.max(96, (Math.min(window.innerWidth, 640) - 32) * 0.34)));
  function viewToday(v) {
    const d = S.data, tasks = d.tasks || [], open = tasks.filter(t => !isDone(t));
    const late = open.filter(t => bucket(t) === 'late').length;
    const week = open.filter(t => ['today', 'week'].includes(bucket(t))).length;
    const ms = monthStats(tasks);
    let html;
    if (S.mgr) {
      const top = d.winner;
      html = `<section class="hero">
        ${ring(ms.total ? ms.done / ms.total : 0, heroSize(), open.length, 'open tasks')}
        <div><div class="hello">${greet()},</div><h2 class="hero-name">${esc(first(S.user.name))}</h2>
        <div class="facts">
          <div><b>${ms.done}/${ms.total}</b>done this month</div>
          <div><b>${late}</b>overdue, <b>${week}</b>due this week</div>
          ${top ? `<div>Top: <b>${esc(first(top.name))}</b>${signed(top.totalPoints)} pts</div>` : ''}
        </div></div></section>`;
      html += groups(open, ['late', 'today', 'week'], true, 6) || empty('Nothing overdue or due this week', 'Your team is on track. Assign a task with the button below.');
    } else {
      const ps = d.personalStats || {};
      const doneN = (ps.completedOnTime || 0) + (ps.completedLate || 0);
      html = `<section class="hero">
        ${ring(ms.total ? ms.done / ms.total : 0, heroSize(), signed(ps.totalPoints || 0), 'points')}
        <div><div class="hello">${greet()},</div><h2 class="hero-name">${esc(first(S.user.name))}</h2>
        <div class="facts">
          <div>${ps.rank && ps.rank !== '-' ? `Rank <b>#${ps.rank}</b>of ${(d.leaderboard || []).length}` : 'Not ranked yet'}</div>
          <div><b>${ps.completedOnTime || 0}/${doneN}</b>finished on time</div>
          <div><b>${ms.done}/${ms.total}</b>done this month</div>
        </div></div></section>`;
      const g = groups(open, ['late', 'today', 'week'], false);
      const next = open.filter(t => bucket(t) === 'later').sort((a, b) => daysLeft(a) - daysLeft(b))[0];
      html += g || empty('Nothing due this week', next ? `Next: ${next.assignedWork}, due ${short(next.dueDate)}.` : 'No open tasks. Well done.');
    }
    v.innerHTML = html;
    // one orchestrated moment: the pipe ring fills when Today opens
    const f = v.querySelector('.hero .fill');
    if (f) requestAnimationFrame(() => requestAnimationFrame(() => f.setAttribute('stroke-dashoffset', f.dataset.to)));
  }

  // ------------------------------------------------------------ Tasks
  function viewTasks(v) {
    const tasks = S.data.tasks || [];
    const n = { open: tasks.filter(t => !isDone(t)).length, late: tasks.filter(t => bucket(t) === 'late').length, done: tasks.filter(isDone).length, repeat: tasks.filter(isRepeat).length };
    const months = S.data.monthList || [];
    v.innerHTML = `<div class="toolbar">
        <label class="search">${ic('search')}<input id="q" type="search" placeholder="${S.mgr ? 'Search tasks or people' : 'Search your tasks'}" value="${esc(S.q)}" aria-label="Search"></label>
        <div class="seg" role="tablist">${[['open', 'Open'], ['late', 'Late'], ['done', 'Done'], ['repeat', 'Repeat']].map(([k, l]) =>
          `<button role="tab" class="${S.taskSeg === k ? 'on' : ''}" data-seg="${k}">${l}<span class="n">${n[k]}</span></button>`).join('')}</div>
        ${months.length > 1 ? `<div style="margin-top:10px"><select class="select" id="month" aria-label="Month"><option value="ALL">All months</option>${months.map(m => `<option ${m === S.month ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>` : ''}
      </div><div id="task-list"></div>`;
    taskList();
  }
  function taskList() {
    const q = S.q.toLowerCase();
    let list = (S.data.tasks || []).filter(t =>
      (!q || [t.assignedWork, t.empName, t.department, t.remarks].some(x => String(x || '').toLowerCase().includes(q))) &&
      (S.month === 'ALL' || t.month === S.month));
    const box = $('#task-list');
    let html = '';
    if (S.taskSeg === 'open') html = groups(list.filter(t => !isDone(t)), ['late', 'today', 'week', 'later'], S.mgr);
    if (S.taskSeg === 'late') html = groups(list, ['late'], S.mgr);
    if (S.taskSeg === 'done') html = groups(list, ['done'], S.mgr);
    if (S.taskSeg === 'repeat') {
      list = list.filter(isRepeat);
      html = list.length ? `<section class="group"><div class="rows">${list.map(t => row(t, S.mgr)).join('')}</div></section>` : '';
    }
    box.innerHTML = html || empty(q ? 'No matching tasks' : 'Nothing here', q ? 'Try a different word.' : 'Tasks will show up here.');
  }

  // ------------------------------------------------------------ Team (managers)
  function teamData() {
    const d = S.data, tasks = d.tasks || [];
    const byId = {};
    (d.employees || []).forEach(e => { byId[e.empId] = { ...e, open: 0, late: 0, points: 0, rate: 0, rank: null }; });
    tasks.forEach(t => {
      const p = byId[t.empId] || (byId[t.empId] = { empId: t.empId, name: t.empName, department: t.department, designation: t.designation, email: t.email, mobileNo: t.mobileNo, open: 0, late: 0, points: 0, rate: 0, rank: null });
      if (!isDone(t)) { p.open++; if (bucket(t) === 'late') p.late++; }
    });
    (d.leaderboard || []).forEach(l => { const p = byId[l.empId]; if (p) Object.assign(p, { points: l.totalPoints, rate: l.onTimeRate, rank: l.rank }); });
    return Object.values(byId).sort((a, b) => b.late - a.late || b.open - a.open || String(a.name).localeCompare(b.name));
  }
  function viewTeam(v) {
    const team = teamData();
    v.innerHTML = `<p class="note">People with overdue work come first. The ring shows each person's on-time rate this month. Tap someone to see their tasks or assign one.</p>
      <section class="group"><div class="rows">${team.map(p => `<button class="person" data-person="${esc(p.empId)}">
        ${avatar(p.name)}
        <span class="person-main"><span class="person-name">${esc(p.name)}</span>
          <span class="person-meta">${esc(p.department || '')}${p.open ? `, ${p.open} open` : ''}</span>
          ${p.late ? `<span class="flag">${p.late} overdue</span>` : ''}</span>
        <span title="On-time rate, percent">${ring(p.rate / 100, 50, p.rate, '', 'mini-ring')}</span>
        <span class="person-pts">${signed(p.points)}<small>pts</small></span></button>`).join('')}</div></section>`;
  }

  // ------------------------------------------------------------ Board
  function viewBoard(v) {
    const d = S.data, lb = d.leaderboard || [];
    const months = d.monthList && d.monthList.length ? d.monthList : [d.currentMonth];
    const max = Math.max(1, ...lb.map(e => e.totalPoints));
    const me = lb.find(e => String(e.empId).toLowerCase() === String(S.user.empId || '').toLowerCase());
    v.innerHTML = `<div class="month-pick"><select class="select" id="lb-month" aria-label="Month">${months.map(m => `<option ${m === d.currentMonth ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
      ${!S.mgr ? `<p class="note">${me ? `You are <b>#${me.rank}</b> of ${lb.length} with <b>${signed(me.totalPoints)}</b> points. Finish tasks before the due date to earn up to 16 points each.` : 'Complete tasks on time to join the board.'}</p>` : `<p class="note">Points: +10 for on time, up to +6 extra for finishing early, minus points for each late day.</p>`}
      ${lb.length ? `<section class="group"><div class="rows">${lb.map(e => `<div class="board-row ${me && e.empId === me.empId ? 'me' : ''}">
        <span class="rank ${e.rank <= 3 ? 'r' + e.rank : ''}">${e.rank}</span>
        <span class="person-main"><span class="person-name">${esc(e.name)}</span>
          <span class="person-meta">${esc(e.department || '')}, ${e.completedOnTime}/${e.completedOnTime + e.completedLate} on time</span>
          <span class="bar"><i style="width:${Math.max(0, e.totalPoints) / max * 100}%"></i></span></span>
        <span class="person-pts" style="color:${e.totalPoints < 0 ? 'var(--late)' : 'inherit'}">${signed(e.totalPoints)}<small>pts</small></span></div>`).join('')}</div></section>`
        : empty('No rankings yet', 'Rankings appear once tasks are assigned this month.')}`;
  }

  // ------------------------------------------------------------ sheets
  let onClose = null;
  function openSheet(html, mount) {
    const body = $('#sheet-body');
    body.innerHTML = html; body.scrollTop = 0;
    $('#scrim').hidden = false;
    requestAnimationFrame(() => { $('#scrim').classList.add('on'); $('#sheet').classList.add('on'); });
    onClose = mount ? mount(body) : null;
    const f = body.querySelector('[autofocus]'); if (f) setTimeout(() => f.focus(), 300);
    history.pushState({ sheet: 1 }, '');
  }
  function closeSheet(fromPop) {
    if (!$('#sheet').classList.contains('on')) return;
    $('#sheet').classList.remove('on'); $('#scrim').classList.remove('on');
    setTimeout(() => { $('#scrim').hidden = true; }, 220);
    if (typeof onClose === 'function') onClose();
    onClose = null;
    if (!fromPop && history.state && history.state.sheet) history.back();
  }
  const head = (title) => `<div class="sheet-head"><h3 id="sheet-title">${title}</h3><button class="close" data-close aria-label="Close">${ic('x')}</button></div>`;
  const taskById = (id) => (S.data.tasks || []).find(t => Number(t.rowIndex) === Number(id));

  // Task details
  function taskSheet(id) {
    const t = taskById(id); if (!t) return;
    const steps = ['Pending', 'In Progress', 'Completed'];
    const idx = Math.max(0, steps.findIndex(s => s.toLowerCase() === t.status.toLowerCase()));
    const b = bucket(t);
    openSheet(head(esc(t.assignedWork)) + `
      <div class="kv">
        <div><small>Assigned to</small><b>${esc(t.empName)}</b></div>
        <div><small>Due</small><b style="color:${b === 'late' ? 'var(--late)' : 'inherit'}">${short(t.dueDate)}${b === 'late' ? `, ${-daysLeft(t)}d late` : b === 'today' ? ', today' : ''}</b></div>
        <div><small>Assigned on</small><b>${short(t.date)}</b></div>
        <div><small>Points</small><b>${isDone(t) || b === 'late' ? signed(t.rewardPoints) : '+10 if on time'}</b></div>
        ${isRepeat(t) ? `<div><small>Repeats</small><b>${esc(t.repeatFrequency)}</b></div><div><small>Next copy</small><b>${short(t.nextRepeatDate)}</b></div>` : ''}
      </div>
      <div class="stepper"><span class="fillbar" style="width:calc(${idx * 50}% - ${idx * 14}px)"></span>
        ${steps.map((s, i) => `<button class="step ${i <= idx ? 'on' : ''} ${i === 2 && idx === 2 ? 'final' : ''}" data-step="${s}" ${S.mgr ? '' : 'disabled'}><i>${i === 2 && idx === 2 ? ic('check') : ''}</i>${s === 'In Progress' ? 'In progress' : s}</button>`).join('')}
      </div>
      ${S.mgr ? `
        <label class="field"><span>Remarks</span><textarea id="rm" rows="2" placeholder="Progress, blockers or completion notes">${esc(t.remarks)}</textarea></label>
        <div class="field"><span>Repeat</span><div class="seg sm" id="rep">${['One-Time', 'Weekly', 'Monthly'].map(r => `<button data-rep="${r}" class="${(isRepeat(t) ? t.repeatFrequency : 'One-Time').toLowerCase() === r.toLowerCase() ? 'on' : ''}">${r === 'One-Time' ? 'Once' : r}</button>`).join('')}</div></div>
        <div class="actions">
          <button class="action" data-act="remind" ${isDone(t) ? 'disabled' : ''}>${ic('bell')}Send reminder</button>
          <button class="action" data-act="wa" ${t.waLink ? '' : 'disabled'}>${ic('wa')}WhatsApp</button>
        </div>`
      : `${t.remarks ? `<div class="remark">${esc(t.remarks)}</div>` : ''}<p class="note" style="margin:0">Your manager updates the status when the work is done. Finish before the due date to earn points.</p>`}`,
    (root) => {
      if (!S.mgr) return null;
      $$('[data-step]', root).forEach(btn => btn.onclick = () => setStatus(t, btn.dataset.step));
      $$('[data-rep]', root).forEach(btn => btn.onclick = async () => {
        $$('[data-rep]', root).forEach(x => x.classList.toggle('on', x === btn));
        try { const r = await Api.setRepeat(t.rowIndex, btn.dataset.rep); toast(r.message || 'Saved.', 'ok'); sync(true); }
        catch (e) { toast(e.message, 'bad'); }
      });
      $('[data-act="remind"]', root).onclick = async (e) => {
        const b2 = e.currentTarget; busy(b2, true);
        try { const r = await Api.remind(t.rowIndex); toast(r.message || 'Reminder sent.', 'ok'); } catch (err) { toast(err.message, 'bad'); }
        busy(b2, false);
      };
      $('[data-act="wa"]', root).onclick = () => window.open(t.waLink, '_blank', 'noopener');
      const rm = $('#rm', root), before = t.remarks;
      return () => { // save remarks when the sheet closes, only if changed
        const val = rm.value.trim();
        if (val === String(before || '').trim()) return;
        t.remarks = val; render();
        Api.setRemarks(t.rowIndex, val).then(() => toast('Remarks saved.', 'ok')).catch(e => { t.remarks = before; render(); toast(e.message, 'bad'); });
      };
    });
  }

  async function setStatus(t, status) {
    if (t.status.toLowerCase() === status.toLowerCase()) return;
    const prev = { status: t.status, completedOn: t.completedOn };
    t.status = status; t.completedOn = status === 'Completed' ? ymd(new Date()) : '';
    closeSheet(); render(); // show the change immediately
    toast(status === 'Completed' ? `Marked done for ${first(t.empName)}.` : `Marked ${status.toLowerCase()}.`, 'ok');
    try { await Api.setStatus(t.rowIndex, status); sync(true); }
    catch (e) { Object.assign(t, prev); render(); toast('Not saved: ' + e.message, 'bad'); }
  }

  // Assign a task
  function nextMonday() { const d = today0(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return d; }
  function assignSheet(presetId) {
    const emps = teamData().filter(p => (S.data.employees || []).some(e => e.empId === p.empId) || !S.data.employees || !S.data.employees.length);
    let chosen = emps.find(e => e.empId === presetId) || null;
    const plus = (n) => { const d = today0(); d.setDate(d.getDate() + n); return d; };
    const quick = [['Today', plus(0)], ['Tomorrow', plus(1)], ['In 3 days', plus(3)], ['Next Mon', nextMonday()], ['In 2 weeks', plus(14)]];
    openSheet(head('Assign a task') + `<form id="assign" novalidate>
      <div class="field"><span>Who</span><div id="who"></div></div>
      <label class="field"><span>What needs to be done</span><textarea id="work" rows="3" required placeholder="Describe the deliverable and the standard expected"></textarea></label>
      <div class="field"><span>Due date</span><div class="chips" id="dues">${quick.map(([l, d]) => `<button type="button" class="chip" data-due="${ymd(d)}">${l}</button>`).join('')}</div>
        <input type="date" id="due" min="${ymd(today0())}" style="margin-top:10px" aria-label="Pick a date"></div>
      <div class="field"><span>Repeat</span><div class="seg sm" id="arep">${['Once', 'Weekly', 'Monthly'].map((r, i) => `<button type="button" data-r="${i ? r : 'One-Time'}" class="${i ? '' : 'on'}">${r}</button>`).join('')}</div></div>
      <label class="field"><span>Note for the employee (optional)</span><input id="anote" placeholder="Priority, references, contacts"></label>
      <button class="btn primary block" type="submit">Assign and notify</button>
      <p class="note" style="margin:10px 0 0">They get the task by email and WhatsApp straight away.</p></form>`,
    (root) => {
      let rep = 'One-Time';
      function drawWho(q) {
        const box = $('#who', root);
        if (chosen) {
          box.innerHTML = `<div class="picked">${avatar(chosen.name)}<div><b>${esc(chosen.name)}</b><small>${esc(chosen.department || '')}${chosen.open ? `, ${chosen.open} open` : ''}${chosen.late ? `, ${chosen.late} overdue` : ''}</small></div><button type="button" class="text-btn" id="change">Change</button></div>`;
          $('#change', root).onclick = () => { chosen = null; drawWho(''); };
          return;
        }
        q = (q || '').toLowerCase();
        const list = emps.filter(e => !q || [e.name, e.department, e.empId].some(x => String(x || '').toLowerCase().includes(q)));
        box.innerHTML = `<label class="search">${ic('search')}<input id="who-q" type="search" placeholder="Search name or department" value="${esc(q)}" autocomplete="off"></label>
          <div class="picker">${list.map(e => `<button type="button" class="pick" data-emp="${esc(e.empId)}">${avatar(e.name)}<span><b>${esc(e.name)}</b><small>${esc(e.department || '')}${e.open ? `, ${e.open} open` : ''}</small></span></button>`).join('') || '<p class="note" style="margin:12px">No one matches.</p>'}</div>`;
        const qi = $('#who-q', root); qi.oninput = () => { const pos = qi.value; drawWho(pos); const n = $('#who-q', root); n.focus(); n.setSelectionRange(pos.length, pos.length); };
        $$('[data-emp]', root).forEach(b => b.onclick = () => { chosen = emps.find(e => e.empId === b.dataset.emp); drawWho(); $('#work', root).focus(); });
      }
      drawWho('');
      $$('[data-due]', root).forEach(b => b.onclick = () => { $('#due', root).value = b.dataset.due; $$('[data-due]', root).forEach(x => x.classList.toggle('on', x === b)); });
      $('#due', root).oninput = () => $$('[data-due]', root).forEach(x => x.classList.toggle('on', x.dataset.due === $('#due', root).value));
      $$('[data-r]', root).forEach(b => b.onclick = () => { rep = b.dataset.r; $$('[data-r]', root).forEach(x => x.classList.toggle('on', x === b)); });
      $('#assign', root).onsubmit = async (e) => {
        e.preventDefault();
        const work = $('#work', root).value.trim(), due = $('#due', root).value;
        if (!chosen) return toast('Choose who the task is for.', 'bad');
        if (!work) return toast('Describe the task.', 'bad');
        if (!due) return toast('Pick a due date.', 'bad');
        const btn = $('button[type=submit]', root); busy(btn, true);
        try {
          const r = await Api.assign({ empId: chosen.empId, empName: chosen.name, email: chosen.email, mobileNo: chosen.mobileNo, department: chosen.department, designation: chosen.designation,
            assignedWork: work, dueDate: due, repeatFrequency: rep, remarks: $('#anote', root).value.trim() });
          toast((r && r.message) || `Task assigned to ${first(chosen.name)}.`, 'ok'); closeSheet(); sync(true);
        } catch (err) { toast(err.message, 'bad'); busy(btn, false); }
      };
      return null;
    });
  }

  // Person (managers)
  function personSheet(empId) {
    const p = teamData().find(x => x.empId === empId); if (!p) return;
    const theirs = (S.data.tasks || []).filter(t => t.empId === empId);
    openSheet(head(esc(p.name)) + `
      <div class="kv">
        <div><small>Department</small><b>${esc(p.department || '—')}</b></div>
        <div><small>Rank this month</small><b>${p.rank ? '#' + p.rank : '—'}</b></div>
        <div><small>Points</small><b>${signed(p.points)}</b></div>
        <div><small>On time</small><b>${p.rate}%</b></div>
      </div>
      ${groups(theirs.filter(t => !isDone(t)), ['late', 'today', 'week', 'later'], false) || '<p class="note" style="margin:0 0 16px">No open tasks.</p>'}
      <button class="btn primary block" data-assign-to="${esc(p.empId)}">${ic('plus')}Assign a task to ${esc(first(p.name))}</button>`.replace(/class="group"/g, 'class="group" style="margin:0 0 16px"'));
  }

  // Profile
  function meSheet() {
    const u = S.user;
    openSheet(head('Your profile') + `
      <div class="me-head">${avatar(u.name)}<div><b>${esc(u.name)}</b><small>${esc([u.designation, u.department].filter(Boolean).join(', '))}</small></div></div>
      <div class="kv"><div><small>Employee ID</small><b>${esc(u.empId || '—')}</b></div><div><small>Role</small><b>${esc(u.role || 'Employee')}</b></div>
        <div style="grid-column:1/-1"><small>Email</small><b>${esc(u.email || '—')}</b></div></div>
      <div class="menu">
        ${S.installEvt ? `<button data-me="install">${ic('install')}<span>Install on this phone<small>Adds MPL Tasks to your home screen</small></span></button>` : ''}
        <button data-me="sync">${ic('refresh')}<span>Sync now<small>${S.syncedAt ? 'Last synced ' + new Date(S.syncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</small></span></button>
        <button data-me="pw">${ic('key')}<span>Change password<small>Signs you out on other devices</small></span></button>
        ${S.mgr || Api.isDemo ? `<button data-me="server">${ic('server')}<span>Server settings<small>${Api.isDemo ? 'Preview mode' : 'Connected'}</small></span></button>` : ''}
      </div>
      <div class="menu"><button class="red" data-me="out">${ic('logout')}<span>Sign out</span></button></div>
      <p class="note" style="text-align:center;margin:8px 0 0"><span class="tagline">${esc(CFG.TAGLINE || '')}</span></p>`,
    (root) => {
      $$('[data-me]', root).forEach(b => b.onclick = async () => {
        const a = b.dataset.me;
        if (a === 'sync') { closeSheet(); sync(); }
        if (a === 'pw') passwordSheet();
        if (a === 'server') serverSheet();
        if (a === 'out') signOut();
        if (a === 'install' && S.installEvt) { S.installEvt.prompt(); S.installEvt = null; closeSheet(); }
      });
      return null;
    });
  }

  function passwordSheet() {
    openSheet(head('Change password') + `<form id="pwf" novalidate>
      <label class="field"><span>Current password</span><input id="p1" type="password" autocomplete="current-password" autofocus></label>
      <label class="field"><span>New password</span><input id="p2" type="password" autocomplete="new-password" placeholder="At least 6 characters"></label>
      <label class="field"><span>Repeat new password</span><input id="p3" type="password" autocomplete="new-password"></label>
      <button class="btn primary block" type="submit">Change password</button></form>`, (root) => {
      $('#pwf', root).onsubmit = async (e) => {
        e.preventDefault();
        const a = $('#p1', root).value, b = $('#p2', root).value, c = $('#p3', root).value;
        if (!a || !b) return toast('Fill in both passwords.', 'bad');
        if (b.length < 6) return toast('The new password needs at least 6 characters.', 'bad');
        if (b !== c) return toast('The new passwords don\'t match.', 'bad');
        const btn = $('button[type=submit]', root); busy(btn, true);
        try { const r = await Api.changePassword(a, b); toast(r.message || 'Password changed.', 'ok'); closeSheet(); }
        catch (err) { toast(err.message, 'bad'); busy(btn, false); }
      };
      return null;
    });
  }

  function serverSheet(problem) {
    const cur = Api.serverUrl(), built = Api.builtIn();
    openSheet(head('Server settings') + `
      ${problem ? `<div class="msg bad">${esc(problem)}</div>` : ''}
      <p class="note" style="margin:0 0 14px">Paste the Apps Script web-app address that ends in <b>/exec</b> (Apps Script, Deploy, Manage deployments).</p>
      <form id="srv" novalidate>
        <label class="field"><span>Web-app address</span><textarea id="su" class="url" rows="3" placeholder="https://script.google.com/…/exec">${esc(cur)}</textarea></label>
        <div id="sres"></div>
        <div class="actions"><button type="button" class="btn quiet" id="stest">Test connection</button><button type="submit" class="btn primary">Save</button></div>
        ${built && cur !== built ? '<button type="button" class="btn quiet block" id="sreset" style="margin-top:8px">Use the address in config.js</button>' : ''}
        ${cur ? '' : '<p class="note" style="margin:12px 0 0">No address yet, so the app shows sample data.</p>'}
      </form>`, (root) => {
      const show = (ok, m) => { $('#sres', root).innerHTML = `<div class="msg ${ok ? 'ok' : 'bad'}">${esc(m)}</div>`; };
      async function test() {
        const u = $('#su', root).value.trim();
        if (!Api.isValidUrl(u)) { show(false, 'This is not a web-app address. It must start with https://script.google.com/ and end with /exec.'); return false; }
        const b = $('#stest', root); busy(b, true);
        try { const v = await Api.test(u); show(true, `Connected. Server version ${v}.`); return true; }
        catch (e) { show(false, e.message); return false; } finally { busy(b, false); }
      }
      $('#stest', root).onclick = test;
      const rs = $('#sreset', root); if (rs) rs.onclick = () => { Api.setServerUrl(''); toast('Using the address in config.js.', 'ok'); afterServerChange(); };
      $('#srv', root).onsubmit = async (e) => {
        e.preventDefault();
        if (!(await test())) return;
        const u = $('#su', root).value.trim();
        Api.setServerUrl(u === built ? '' : u); toast('Server saved. Sign in again.', 'ok'); afterServerChange();
      };
      return null;
    });
  }
  function afterServerChange() { closeSheet(); $('#demo-note').hidden = !Api.isDemo; if (S.user) signOut(true); }

  // ------------------------------------------------------------ pull to refresh
  function wirePull() {
    const sc = $('#scroll'), ptr = $('#ptr'); let y0 = null, dy = 0;
    sc.addEventListener('touchstart', e => { y0 = sc.scrollTop <= 0 ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
    sc.addEventListener('touchmove', e => { if (y0 == null) return; dy = Math.min(90, Math.max(0, (e.touches[0].clientY - y0) * .5)); ptr.style.transition = 'none'; ptr.style.height = dy + 'px'; }, { passive: true });
    sc.addEventListener('touchend', () => { ptr.style.transition = ''; if (dy > 60) { ptr.style.height = '46px'; ptr.classList.add('on'); sync(); } else ptr.style.height = '0'; y0 = null; });
  }
  function endPull() { const p = $('#ptr'); p.classList.remove('on'); p.style.height = '0'; }

  // ------------------------------------------------------------ wiring
  function wire() {
    $('#login-form').addEventListener('submit', onLogin);
    $('#login-server').onclick = () => serverSheet();
    $('#me-btn').onclick = meSheet;
    $('#fab').onclick = () => assignSheet();
    $('#scrim').onclick = () => closeSheet();
    document.addEventListener('click', e => {
      const t = e.target;
      const eye = t.closest('[data-eye]'); if (eye) { const i = document.getElementById(eye.dataset.eye); i.type = i.type === 'password' ? 'text' : 'password'; return; }
      const tab = t.closest('[data-tab]'); if (tab) return go(tab.dataset.tab);
      const goto = t.closest('[data-goto]'); if (goto) { S.taskSeg = 'open'; return go(goto.dataset.goto); }
      const task = t.closest('[data-task]'); if (task) { if ($('#sheet').classList.contains('on')) { closeSheet(); setTimeout(() => taskSheet(task.dataset.task), 260); } else taskSheet(task.dataset.task); return; }
      const person = t.closest('[data-person]'); if (person) return personSheet(person.dataset.person);
      const at = t.closest('[data-assign-to]'); if (at) { closeSheet(); setTimeout(() => assignSheet(at.dataset.assignTo), 260); return; }
      if (t.closest('[data-close]')) return closeSheet();
      const seg = t.closest('[data-seg]'); if (seg) { S.taskSeg = seg.dataset.seg; $$('[data-seg]').forEach(b => b.classList.toggle('on', b === seg)); return taskList(); }
    });
    document.addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value; taskList(); } });
    document.addEventListener('change', e => {
      if (e.target.id === 'month') { S.month = e.target.value; taskList(); }
      if (e.target.id === 'lb-month') { S.lbMonth = e.target.value; sync(); }
    });
    let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S.user && S.tab === 'today') render(); }, 200); });
    window.addEventListener('popstate', () => closeSheet(true)); // Android back button closes sheets
    window.addEventListener('online', () => { offline(false); sync(true); });
    window.addEventListener('offline', () => offline(true));
    document.addEventListener('visibilitychange', () => { if (!document.hidden && S.user && Date.now() - S.syncedAt > 60000) sync(true); });
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault(); S.installEvt = e;
      if (S.user && !sessionStorage.getItem('mpl2_install_asked')) {
        sessionStorage.setItem('mpl2_install_asked', '1');
        toast('Install MPL Tasks on this phone?', '', { label: 'Install', run: () => { e.prompt(); S.installEvt = null; } });
      }
    });
    wirePull();
  }

  function start() {
    wire();
    $('#demo-note').hidden = !Api.isDemo;
    const tabParam = new URLSearchParams(location.search).get('tab');
    const c = loadCache();
    if (Api.hasSession() && c && c.user) {
      setUser(c.user); S.syncedAt = c.at || 0;
      if (c.data) S.data = cleanData(c.data);
      if (tabParam) S.tab = tabParam;
      showApp(); sync(true);
    } else {
      $('#login').hidden = false;
    }
    $('#boot').classList.add('gone');
    setTimeout(() => $('#boot').remove(), 300);
    if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  document.addEventListener('DOMContentLoaded', start);
})();
