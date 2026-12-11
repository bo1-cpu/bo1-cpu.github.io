// Demo backend — used only while config.js has no APPS_SCRIPT_URL.
// Sign in as MGR001 (manager) or EMP001 (employee) with any password.
(function () {
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const day = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
  const MONTH = MONTHS[new Date().getMonth()] + ' ' + new Date().getFullYear();

  const people = [
    ['MGR001', 'Rajesh Kumar', 'Management', 'GM Operations', 'Manager'],
    ['EMP001', 'Priya Sharma', 'Accounts', 'Senior Accountant'],
    ['EMP002', 'Arjun Reddy', 'Production', 'Shift Engineer'],
    ['EMP003', 'Sneha Patel', 'Quality', 'QC Inspector'],
    ['EMP004', 'Vikram Singh', 'Dispatch', 'Logistics Lead'],
    ['EMP005', 'Anita Das', 'HR', 'HR Executive'],
    ['EMP006', 'Mohammed Irfan', 'Purchase', 'Purchase Officer'],
    ['EMP007', 'Kavya Nair', 'Sales', 'Sales Coordinator']
  ].map(([empId, name, department, designation, role], i) => ({
    empId, name, department, designation, role: role || 'Employee', status: 'Active',
    email: name.split(' ')[0].toLowerCase() + '@mplgroup.in', mobileNo: '98765000' + String(i + 10)
  }));

  let row = 2;
  function metrics(t) {
    const today = day(0).getTime(), D = 86400000, due = new Date(t.dueDate + 'T00:00:00').getTime();
    if (t.status === 'Completed') {
      const diff = Math.round((new Date(t.completedOn + 'T00:00:00').getTime() - due) / D);
      if (diff <= 0) Object.assign(t, { rewardPoints: 10 + Math.min(-diff * 2, 6), remainingDays: -diff, delayByDays: 0, completedWithinTime: 'Yes' });
      else Object.assign(t, { rewardPoints: -5 - 2 * diff, remainingDays: 0, delayByDays: diff, completedWithinTime: 'No' });
    } else {
      const diff = Math.round((due - today) / D);
      if (diff >= 0) Object.assign(t, { remainingDays: diff, delayByDays: 0, rewardPoints: 0, completedWithinTime: 'In Progress' });
      else Object.assign(t, { remainingDays: diff, delayByDays: -diff, rewardPoints: -5 + 2 * diff, completedWithinTime: 'Overdue' });
    }
    t.waLink = 'https://wa.me/91' + t.mobileNo + '?text=' + encodeURIComponent('Reminder: ' + t.assignedWork);
    return t;
  }
  function T(empId, work, dueIn, status, doneIn, remarks, repeat) {
    const p = people.find(x => x.empId === empId);
    return metrics({
      rowIndex: row++, month: MONTH, date: ymd(day(dueIn - 7)), empId, empName: p.name, email: p.email, mobileNo: p.mobileNo,
      department: p.department, designation: p.designation, assignedWork: work, dueDate: ymd(day(dueIn)),
      completedOn: status === 'Completed' ? ymd(day(doneIn)) : '', status, remarks: remarks || '',
      repeatFrequency: repeat || 'One-Time', nextRepeatDate: repeat ? ymd(day(dueIn + (repeat === 'Weekly' ? 4 : 24))) : ''
    });
  }
  const tasks = [
    T('EMP001', 'Prepare GST reconciliation for November', 2, 'In Progress', 0, 'Waiting on two vendor invoices'),
    T('EMP001', 'Submit monthly MIS report to management', -1, 'Completed', -3, '', 'Monthly'),
    T('EMP001', 'Verify TDS challans for Q3', -3, 'Pending', 0, 'Escalated by CFO'),
    T('EMP001', 'Bank reconciliation — HDFC current account', 0, 'Pending'),
    T('EMP001', 'Close vendor ledger queries', 9, 'Pending'),
    T('EMP002', 'Calibrate hydro-test machine, Line 2', 1, 'Pending'),
    T('EMP002', 'Weekly production downtime analysis', -2, 'Completed', -2, '', 'Weekly'),
    T('EMP002', 'Update SOP for ERW mill start-up', -1, 'Completed', -4),
    T('EMP002', 'Roll change plan for 6-inch pipe run', 5, 'In Progress'),
    T('EMP003', 'Third-party inspection for API 5L order', 0, 'In Progress', 0, 'Inspector arriving 11 AM'),
    T('EMP003', 'NCR closure report — batch 4471', -2, 'Completed', -2),
    T('EMP003', 'Ultrasonic test audit of weld seams', -1, 'Completed', -1),
    T('EMP003', 'Hydro-test records for December lots', 6, 'Pending', 0, '', 'Weekly'),
    T('EMP004', 'Dispatch plan for Hyderabad project', 3, 'Pending'),
    T('EMP004', 'Transporter rate negotiation', -1, 'Completed', 1),
    T('EMP004', 'E-way bills for pending loads', -2, 'Pending', 0, 'Two trucks waiting at gate'),
    T('EMP005', 'Onboarding documents for 4 trainees', 6, 'Pending', 0, '', 'Monthly'),
    T('EMP005', 'Attendance regularisation for November', -1, 'Completed', -1),
    T('EMP006', 'Compare HR coil quotations', 1, 'In Progress'),
    T('EMP006', 'Raise PO for zinc ingots', -2, 'Completed', -3),
    T('EMP007', 'Follow up overdue customer payments', 4, 'Pending'),
    T('EMP007', 'Update price list for galvanised pipes', -1, 'Completed', -2)
  ];

  function leaderboard() {
    const map = {};
    tasks.forEach(t => {
      const m = map[t.empId] || (map[t.empId] = { empId: t.empId, name: t.empName, email: t.email, department: t.department, designation: t.designation, totalTasks: 0, completedOnTime: 0, completedLate: 0, overdue: 0, pending: 0, totalPoints: 0 });
      m.totalTasks++; m.totalPoints += t.rewardPoints;
      if (t.status === 'Completed') t.completedWithinTime === 'Yes' ? m.completedOnTime++ : m.completedLate++;
      else t.completedWithinTime === 'Overdue' ? m.overdue++ : m.pending++;
    });
    const list = Object.values(map).map(e => ({ ...e, onTimeRate: (e.completedOnTime + e.completedLate) ? Math.round(e.completedOnTime / (e.completedOnTime + e.completedLate) * 100) : 0 }))
      .sort((a, b) => b.totalPoints - a.totalPoints || b.onTimeRate - a.onTimeRate);
    list.forEach((e, i) => { e.rank = i + 1; });
    return { leaderboard: list, winner: list[0] && list[0].totalPoints > 0 ? list[0] : null, monthList: [MONTH], currentMonth: MONTH };
  }

  // Completion requests (demo). One is pre-filled so managers see the pop-up.
  const requests = [];
  let rq = 1;
  function addReq(t, completedOn, note) {
    const r = { id: 'CR-DEMO-' + (rq++), rowIndex: t.rowIndex, empId: t.empId, status: 'Pending', completedOn, note: note || '', requestedAt: new Date().toISOString(), reviewNote: '', finalDate: '' };
    requests.push(r); return r;
  }
  addReq(tasks.find(t => t.assignedWork.startsWith('Third-party inspection')), ymd(day(0)), 'Inspector signed off at 3 PM, report attached in mail');
  addReq(tasks.find(t => t.assignedWork.startsWith('Dispatch plan')), ymd(day(-1)), '');
  function attachReqs(list) {
    return list.map(t => {
      const r = requests.filter(x => x.rowIndex === t.rowIndex).slice(-1)[0];
      return r ? { ...t, request: { id: r.id, status: r.status, completedOn: r.completedOn, note: r.note, requestedAt: r.requestedAt, reviewNote: r.reviewNote, finalDate: r.finalDate } } : t;
    });
  }

  let me = null;
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const isMgr = () => me && /manager|admin/i.test(me.role);

  async function handle(action, p, token) {
    await wait(300);
    if (action === 'ping') return { version: 'demo' };
    if (action === 'login') {
      const id = String(p.identifier || '').trim().toLowerCase();
      const u = people.find(e => e.empId.toLowerCase() === id || e.email === id);
      if (!u || !p.password) { const e = new Error('Employee ID/email or password is incorrect.'); e.code = 'API'; throw e; }
      me = u; return { token: 'demo-' + u.empId, user: u };
    }
    if (!me && token && token.indexOf('demo-') === 0) me = people.find(e => 'demo-' + e.empId === token);
    if (!me) { const e = new Error('Your session has ended. Sign in again.'); e.code = 'AUTH'; throw e; }
    const find = (r) => tasks.find(t => t.rowIndex === Number(r));
    switch (action) {
      case 'logout': me = null; return true;
      case 'getPortalData': {
        const lb = leaderboard(); const mine = lb.leaderboard.find(e => e.empId === me.empId);
        const vis = attachReqs(isMgr() ? tasks.slice() : tasks.filter(t => t.empId === me.empId));
        return { user: me, tasks: vis, employees: isMgr() ? people.filter(e => e.role === 'Employee') : [], ...lb,
          pendingRequests: isMgr() ? vis.filter(t => t.request && t.request.status === 'Pending').map(t => ({ id: t.request.id, rowIndex: t.rowIndex })) : undefined,
          pointsRules: { onTime: 10, earlyPerDay: 2, maxEarly: 6, lateFlat: -5, latePerDay: -2 },
          personalStats: mine ? { rank: mine.rank, totalPoints: mine.totalPoints, onTimeRate: mine.onTimeRate, completedOnTime: mine.completedOnTime, completedLate: mine.completedLate, pending: mine.pending, overdue: mine.overdue } : { rank: '-', totalPoints: 0, onTimeRate: 0, completedOnTime: 0, completedLate: 0, pending: 0, overdue: 0 } };
      }
      case 'delegateTask': {
        const t = p.task, e = people.find(x => x.empId === t.empId);
        tasks.unshift(metrics({ rowIndex: row++, month: MONTH, date: ymd(day(0)), empId: e.empId, empName: e.name, email: e.email, mobileNo: e.mobileNo, department: e.department, designation: e.designation, assignedWork: t.assignedWork, dueDate: t.dueDate, completedOn: '', status: 'Pending', remarks: t.remarks || '', repeatFrequency: t.repeatFrequency || 'One-Time', nextRepeatDate: '' }));
        return { success: true, message: 'Task assigned to ' + e.name + '.' };
      }
      case 'updateTaskStatus': { if (p.status === 'Completed') requests.filter(r => r.rowIndex === Number(p.rowIndex) && r.status === 'Pending').forEach(r => { r.status = 'Approved'; r.finalDate = ymd(day(0)); });
        const t = find(p.rowIndex); t.status = p.status; t.completedOn = p.status === 'Completed' ? ymd(day(0)) : ''; metrics(t); return { success: true }; }
      case 'updateTaskRemarks': find(p.rowIndex).remarks = p.remarks; return { success: true, message: 'Remarks saved.' };
      case 'updateTaskRepeat': { const t = find(p.rowIndex); t.repeatFrequency = p.repeatFrequency; t.nextRepeatDate = p.repeatFrequency === 'One-Time' ? '' : ymd(day(5)); return { success: true, message: p.repeatFrequency === 'One-Time' ? 'Repeat turned off.' : 'Repeats ' + p.repeatFrequency.toLowerCase() + '.' }; }
      case 'sendReminder': return { success: true, message: 'Reminder sent by email and WhatsApp.' };
      case 'changePassword': return { success: true, message: 'Password changed (demo — nothing saved).' };
      case 'requestCompletion': {
        const t = find(p.rowIndex);
        if (!t || t.empId !== me.empId) { const e = new Error('You can only request completion of your own tasks.'); e.code = 'API'; throw e; }
        if (p.completedOn > ymd(day(0))) { const e = new Error('The completion date cannot be in the future.'); e.code = 'API'; throw e; }
        if (requests.some(r => r.rowIndex === t.rowIndex && r.status === 'Pending')) { const e = new Error('A request for this task is already waiting for approval.'); e.code = 'API'; throw e; }
        addReq(t, p.completedOn, p.note); return { success: true, message: 'Request sent. Your manager will review it.' };
      }
      case 'cancelCompletionRequest': { const r = requests.find(x => x.id === p.requestId); r.status = 'Withdrawn'; return { success: true, message: 'Request withdrawn.' }; }
      case 'reviewCompletion': {
        if (!isMgr()) { const e = new Error('Only Manager/Admin users can review requests.'); e.code = 'API'; throw e; }
        const r = requests.find(x => x.id === p.requestId);
        if (!r || r.status !== 'Pending') { const e = new Error('This request was already reviewed.'); e.code = 'API'; throw e; }
        const t = find(r.rowIndex);
        if (p.decision === 'reject') {
          if (!p.note) { const e = new Error('Add a reason so the employee knows what to fix.'); e.code = 'API'; throw e; }
          r.status = 'Rejected'; r.reviewNote = p.note; return { success: true, message: 'Request rejected. ' + t.empName + ' has been told why.' };
        }
        r.status = 'Approved'; r.finalDate = p.completedOn || r.completedOn;
        t.status = 'Completed'; t.completedOn = r.finalDate; metrics(t);
        return { success: true, message: 'Approved. ' + t.empName.split(' ')[0] + ' gets ' + (t.rewardPoints >= 0 ? '+' : '') + t.rewardPoints + ' points.' };
      }
    }
    throw new Error('Unknown action');
  }
  window.DemoBackend = { handle };
})();
