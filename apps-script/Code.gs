/**
 * Code.gs
 * Main entry point for MPL Employee Task Management System Web App.
 *
 * PRODUCTION VERSION (Self-service password + Task Remarks + Fixed-Date Recurring Tasks)
 * v2 (Dec 2026): removed duplicate getSystemConfig() — the single definition now lives in Rewards.gs.
 */

// ============================================================
// CONSTANTS
// ============================================================

const SHEET_TASKS = 'Emp_Rewards';
const SHEET_USERS = 'Users';
const SHEET_SETTINGS = 'Settings';

const TASK_COLUMN_COUNT = 19; // Columns A to S (Q=Remarks, R=Repeat_Frequency, S=Next_Repeat_Date)
const USER_COLUMN_COUNT = 9;
const SETTINGS_COLUMN_COUNT = 3;

const CACHE_SECONDS_USERS = 300;       // 5 minutes
const CACHE_SECONDS_SETTINGS = 600;    // 10 minutes
const CACHE_SECONDS_LEADERBOARD = 300; // 5 minutes

const CACHE_KEY_USERS = 'TASK_PORTAL_USERS_V2';
const CACHE_KEY_SETTINGS = 'TASK_PORTAL_SETTINGS_V2';


// ============================================================
// WEB APP ENTRY
// ============================================================

function doGet(e) {
  // Mobile app API (GET fallback) — see Api.gs
  if (e && e.parameter && e.parameter.api) {
    return handleApiGet_(e);
  }

  return HtmlService
    .createTemplateFromFile('Index')
    .evaluate()
    .setTitle('MPL Employee Task Management System')
    .addMetaTag(
      'viewport',
      'width=device-width, initial-scale=1.0'
    )
    .setXFrameOptionsMode(
      HtmlService.XFrameOptionsMode.ALLOWALL
    );
}


// ============================================================
// GOOGLE SHEET MENU
// ============================================================

function onOpen() {
  SpreadsheetApp
    .getUi()
    .createMenu('🎯 MPL Task Portal')
    .addItem(
      '🚀 Verify / Initialize Sheet Headers',
      'initSpreadsheet'
    )
    .addItem(
      '🔄 Recalculate All Reward Points Now',
      'recalculateAllSheetMetrics'
    )
    .addItem(
      '⏰ Run Daily Reminders & Repeats Now',
      'sendDailyRemindersAndRecalculate'
    )
    .addItem(
      '⚙️ Install Daily 8:00 AM Trigger',
      'installDailyTrigger'
    )
    .addToUi();
}


// ============================================================
// CACHE MANAGEMENT
// ============================================================

function clearTaskPortalCaches() {
  const cache = CacheService.getScriptCache();
  cache.removeAll([
    CACHE_KEY_USERS,
    CACHE_KEY_SETTINGS,
    'TASK_PORTAL_LEADERBOARD_CURRENT',
    'TASK_PORTAL_LEADERBOARD_ALL'
  ]);
}

function clearLeaderboardCache() {
  const cache = CacheService.getScriptCache();
  cache.remove('TASK_PORTAL_LEADERBOARD_CURRENT');
  cache.remove('TASK_PORTAL_LEADERBOARD_ALL');
}


// ============================================================
// USERS CACHE
// ============================================================

function getCachedUsers() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(CACHE_KEY_USERS);

  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (error) {
      cache.remove(CACHE_KEY_USERS);
    }
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_USERS);
  if (!sheet) return [];

  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  const data = sheet
    .getRange(2, 1, lastRow - 1, USER_COLUMN_COUNT)
    .getValues();

  const users = [];

  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    users.push({
      empId: String(row[0] || '').trim(),
      name: String(row[1] || '').trim(),
      email: String(row[2] || '').trim(),
      mobileNo: String(row[3] || '').trim(),
      department: String(row[4] || '').trim(),
      designation: String(row[5] || '').trim(),
      role: String(row[7] || 'Employee').trim(),
      status: String(row[8] || 'Active').trim()
    });
  }

  cache.put(
    CACHE_KEY_USERS,
    JSON.stringify(users),
    CACHE_SECONDS_USERS
  );

  return users;
}

function getActiveEmployeesCached() {
  const users = getCachedUsers();
  return users.filter(
    user => String(user.status || '').trim().toLowerCase() === 'active'
  );
}


// ============================================================
// SETTINGS CACHE
// (getSystemConfig() lives in Rewards.gs and builds on this cache)
// ============================================================

function getCachedSystemConfig() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(CACHE_KEY_SETTINGS);

  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (error) {
      cache.remove(CACHE_KEY_SETTINGS);
    }
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_SETTINGS);
  if (!sheet) return {};

  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return {};

  const data = sheet
    .getRange(2, 1, lastRow - 1, SETTINGS_COLUMN_COUNT)
    .getValues();

  const config = {};

  for (let i = 0; i < data.length; i++) {
    const key = String(data[i][0] || '').trim();
    if (!key) continue;
    config[key] = data[i][1];
  }

  cache.put(
    CACHE_KEY_SETTINGS,
    JSON.stringify(config),
    CACHE_SECONDS_SETTINGS
  );

  return config;
}

function getPortalUrl() {
  const config = getCachedSystemConfig();
  if (config.PORTAL_URL) {
    return String(config.PORTAL_URL).trim();
  }
  try {
    return String(ScriptApp.getService().getUrl() || '#');
  } catch (e) {
    return '#';
  }
}


// ============================================================
// LEADERBOARD CACHE
// ============================================================

function getMonthlyLeaderboardCached(filterMonth) {
  const cache = CacheService.getScriptCache();

  const cacheKey = filterMonth
    ? 'TASK_PORTAL_LEADERBOARD_' + Utilities.base64EncodeWebSafe(String(filterMonth))
    : 'TASK_PORTAL_LEADERBOARD_CURRENT';

  const cached = cache.get(cacheKey);

  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (error) {
      cache.remove(cacheKey);
    }
  }

  const result = getMonthlyLeaderboard(filterMonth);

  cache.put(
    cacheKey,
    JSON.stringify(result),
    CACHE_SECONDS_LEADERBOARD
  );

  return result;
}


// ============================================================
// REPEAT DATE CALCULATION HELPERS (FIXED CYCLE DUE DATE)
// ============================================================

function parseTaskDateSafe(val) {
  if (!val) return null;
  if (val instanceof Date && !isNaN(val)) {
    return new Date(val.getFullYear(), val.getMonth(), val.getDate());
  }
  const str = String(val).trim();
  const parts = str.split('-');
  if (parts.length === 3 && parts[0].length === 4) {
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }
  const parsed = new Date(str);
  if (!isNaN(parsed)) {
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }
  return null;
}

/**
 * Computes the next cycle's exact Due Date:
 * - Weekly: exact same weekday (+7 days)
 * - Monthly: exact same day-of-month (e.g., 10th -> next month's 10th)
 */
function calculateNextCycleDueDate(currentDueDateInput, frequency) {
  const freq = String(frequency || '').trim().toLowerCase();
  if (freq !== 'weekly' && freq !== 'monthly') return '';

  const baseDue = parseTaskDateSafe(currentDueDateInput) || new Date();
  const nextDue = new Date(baseDue.getFullYear(), baseDue.getMonth(), baseDue.getDate());

  if (freq === 'weekly') {
    nextDue.setDate(nextDue.getDate() + 7);
  } else if (freq === 'monthly') {
    const targetDay = baseDue.getDate(); // Locks onto the exact day (e.g., 10th)
    nextDue.setDate(1);
    nextDue.setMonth(nextDue.getMonth() + 1);
    const maxDaysInMonth = new Date(nextDue.getFullYear(), nextDue.getMonth() + 1, 0).getDate();
    nextDue.setDate(Math.min(targetDay, maxDaysInMonth));
  }

  return formatDateToYMD(nextDue);
}

/**
 * Computes when the system should auto-create the next task
 * so the employee receives the same preparation lead time before the fixed Due Date.
 */
function calculateNextCycleDate(dueDateInput, frequency, assignDateInput) {
  const nextDueStr = calculateNextCycleDueDate(dueDateInput, frequency);
  if (!nextDueStr) return '';

  const nextDueObj = parseTaskDateSafe(nextDueStr);
  const origAssign = parseTaskDateSafe(assignDateInput);
  const origDue = parseTaskDateSafe(dueDateInput);

  let leadDays = 0;
  if (origAssign && origDue) {
    const diff = Math.round((origDue.getTime() - origAssign.getTime()) / (1000 * 60 * 60 * 24));
    leadDays = diff > 0 ? diff : 0;
  }

  const triggerObj = new Date(
    nextDueObj.getFullYear(),
    nextDueObj.getMonth(),
    nextDueObj.getDate() - leadDays
  );

  return formatDateToYMD(triggerObj);
}

function getMonthYearLabel(dateObj) {
  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  return `${monthNames[dateObj.getMonth()]} ${dateObj.getFullYear()}`;
}


// ============================================================
// ON EDIT
// ============================================================

function onEdit(e) {
  if (!e || !e.range) return;

  const range = e.range;
  const sheet = range.getSheet();

  if (sheet.getName() !== SHEET_TASKS) {
    return;
  }

  const row = range.getRow();
  const col = range.getColumn();

  if (row <= 1) return;

  // J = 10 Due_Date, K = 11 Completed_on, M = 13 Status
  const relevantColumns = [10, 11, 13];
  if (relevantColumns.indexOf(col) === -1) {
    return;
  }

  const rowData = sheet
    .getRange(row, 1, 1, TASK_COLUMN_COUNT)
    .getValues()[0];

  const empId = String(rowData[2] || '').trim();
  const assignedWork = String(rowData[8] || '').trim();

  if (!empId && !assignedWork) {
    return;
  }

  const dueDate = rowData[9];
  let completedOn = rowData[10];
  const status = String(rowData[12] || 'Pending').trim();
  const normalizedStatus = status.toLowerCase();

  if (normalizedStatus === 'completed') {
    if (!completedOn) {
      completedOn = formatDateToYMD(new Date());
    }
  } else {
    completedOn = '';
  }

  const metrics = computeTaskMetrics(dueDate, completedOn, status);

  sheet
    .getRange(row, 11, 1, 6)
    .setValues([[
      completedOn,
      metrics.delayByDays,
      status,
      metrics.remainingDays,
      metrics.completedWithinTime,
      metrics.points
    ]]);

  clearLeaderboardCache();
}


// ============================================================
// RECALCULATE ALL METRICS
// ============================================================

function recalculateAllSheetMetrics() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_TASKS);

  if (!sheet) {
    SpreadsheetApp.getUi().alert("Error: '" + SHEET_TASKS + "' sheet not found.");
    return;
  }

  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    SpreadsheetApp.getUi().alert("No task rows found to recalculate.");
    return;
  }

  const data = sheet
    .getRange(2, 1, lastRow - 1, TASK_COLUMN_COUNT)
    .getValues();

  const output = [];
  let updatedCount = 0;

  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    const empId = String(row[2] || '').trim();
    const work = String(row[8] || '').trim();

    if (!empId && !work) {
      output.push([
        row[10],
        row[11],
        row[12],
        row[13],
        row[14],
        row[15]
      ]);
      continue;
    }

    const dueDate = row[9];
    let completedOn = row[10];
    const status = String(row[12] || 'Pending').trim();

    if (status.toLowerCase() === 'completed') {
      if (!completedOn) {
        completedOn = formatDateToYMD(new Date());
      }
    } else {
      completedOn = '';
    }

    const metrics = computeTaskMetrics(dueDate, completedOn, status);

    output.push([
      completedOn,
      metrics.delayByDays,
      status,
      metrics.remainingDays,
      metrics.completedWithinTime,
      metrics.points
    ]);

    updatedCount++;
  }

  sheet
    .getRange(2, 11, output.length, 6)
    .setValues(output);

  clearLeaderboardCache();

  SpreadsheetApp
    .getUi()
    .alert(`✅ Successfully recalculated metrics for ${updatedCount} task(s)!`);
}


// ============================================================
// AUTHENTICATION & SELF-SERVICE PASSWORD UPDATE
// ============================================================

function authenticateUser(identifier, password) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_USERS);

  if (!sheet) {
    return {
      success: false,
      message: "System error: 'Users' sheet not found."
    };
  }

  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    return {
      success: false,
      message: "No users configured in system."
    };
  }

  const cleanIdent = String(identifier || '').trim().toLowerCase();
  const cleanPass = String(password || '').trim();

  if (!cleanIdent || !cleanPass) {
    return {
      success: false,
      message: "Employee ID/Email and Password are required."
    };
  }

  const data = sheet
    .getRange(2, 1, lastRow - 1, USER_COLUMN_COUNT)
    .getValues();

  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    const empId = String(row[0] || '').trim();
    const name = String(row[1] || '').trim();
    const email = String(row[2] || '').trim();
    const mobileNo = String(row[3] || '').trim();
    const dept = String(row[4] || '').trim();
    const designation = String(row[5] || '').trim();
    const pwd = String(row[6] || '').trim();
    const role = String(row[7] || 'Employee').trim();
    const status = String(row[8] || 'Active').trim();

    if (status.toLowerCase() === 'inactive') {
      continue;
    }

    const matchEmail = email.toLowerCase() === cleanIdent;
    const matchId = empId.toLowerCase() === cleanIdent;

    if ((matchEmail || matchId) && pwd === cleanPass) {
      return {
        success: true,
        user: {
          empId: empId,
          name: name,
          email: email,
          mobileNo: mobileNo,
          department: dept,
          designation: designation,
          role: role
        }
      };
    }
  }

  return {
    success: false,
    message: "Invalid Employee ID/Email or Password."
  };
}

function changeUserPassword(userEmail, currentPassword, newPassword) {
  const cleanEmail = String(userEmail || '').trim().toLowerCase();
  const cleanCurrent = String(currentPassword || '').trim();
  const cleanNew = String(newPassword || '').trim();

  if (!cleanEmail || !cleanCurrent || !cleanNew) {
    return {
      success: false,
      message: "All password fields are required."
    };
  }

  if (cleanNew.length < 6) {
    return {
      success: false,
      message: "New password must be at least 6 characters long."
    };
  }

  if (cleanCurrent === cleanNew) {
    return {
      success: false,
      message: "New password must be different from your current password."
    };
  }

  const lock = LockService.getDocumentLock();

  try {
    lock.waitLock(5000);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_USERS);

    if (!sheet) {
      return {
        success: false,
        message: "System error: 'Users' sheet not found."
      };
    }

    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      return {
        success: false,
        message: "No users configured in system."
      };
    }

    const data = sheet
      .getRange(2, 1, lastRow - 1, USER_COLUMN_COUNT)
      .getValues();

    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      const email = String(row[2] || '').trim().toLowerCase();
      const pwd = String(row[6] || '').trim();
      const status = String(row[8] || 'Active').trim().toLowerCase();

      if (email === cleanEmail) {
        if (status === 'inactive') {
          return {
            success: false,
            message: "Your account is inactive."
          };
        }

        if (pwd !== cleanCurrent) {
          return {
            success: false,
            message: "Current password is incorrect."
          };
        }

        sheet.getRange(i + 2, 7).setValue(cleanNew);

        return {
          success: true,
          message: "Password updated and saved successfully!"
        };
      }
    }

    return {
      success: false,
      message: "User account not found."
    };

  } catch (error) {
    console.error('changeUserPassword:', error);
    return {
      success: false,
      message: "Unable to update password right now. Please try again."
    };
  } finally {
    if (lock && lock.hasLock()) {
      lock.releaseLock();
    }
  }
}


// ============================================================
// AUTHORIZED USER & ROLE CHECK
// ============================================================

function getAuthorizedUser(userEmail) {
  const cleanEmail = String(userEmail || '').trim().toLowerCase();

  if (!cleanEmail) {
    return {
      success: false,
      message: "User email is required."
    };
  }

  const users = getCachedUsers();
  if (!users.length) {
    return {
      success: false,
      message: "'Users' sheet not found or empty."
    };
  }

  for (let i = 0; i < users.length; i++) {
    const user = users[i];
    if (user.email.toLowerCase() !== cleanEmail) {
      continue;
    }

    if (user.status.toLowerCase() !== 'active') {
      return {
        success: false,
        message: "User account is inactive."
      };
    }

    return {
      success: true,
      user: user
    };
  }

  return {
    success: false,
    message: "Authorized user not found."
  };
}

function isManagerOrAdmin(user) {
  if (!user) return false;
  const role = String(user.role || '').trim().toLowerCase();
  return role === 'manager' || role === 'admin';
}


// ============================================================
// WHATSAPP MESSAGE BUILDER
// ============================================================

function buildTaskWhatsAppMessage(task, portalUrl) {
  const status = String(task.status || 'Pending').trim().toLowerCase();
  const empName = String(task.empName || '');
  const assignedWork = String(task.assignedWork || '');
  const dueDate = String(task.dueDate || '');
  const remainingDays = Number(task.remainingDays) || 0;
  const rewardPoints = Number(task.rewardPoints) || 0;

  if (status === 'completed') {
    return (
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `✅ *TASK COMPLETED*\n` +
      `━━━━━━━━━━━━━━━━━━━━\n\n` +
      `Hello *${empName}*,\n\n` +
      `🏆 *Well Done!*\n` +
      `Your assigned task has been successfully marked as *COMPLETED*. 👏\n\n` +
      `📌 *Task:* ${assignedWork}\n` +
      `📅 *Due Date:* ${dueDate}\n` +
      `✅ *Status:* COMPLETED\n\n` +
      `🌟 Thank you for your commitment and timely action.\n\n` +
      `🔗 *MPL Task Portal:*\n${portalUrl}\n\n` +
      `💪 *Keep up the good work!*\n` +
      `━━━━━━━━━━━━━━━━━━━━`
    );
  }

  const rewardLine = rewardPoints > 0
    ? `🏆 *On-time completion: +${rewardPoints} Points*\n`
    : '';

  return (
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🔔 *TASK REMINDER*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n\n` +
    `Hello *${empName}*,\n\n` +
    `📌 *Task:* ${assignedWork}\n` +
    `📅 *Due:* ${dueDate}\n` +
    `⏳ *Remaining:* ${remainingDays} Day(s)\n\n` +
    `${rewardLine}` +
    `⚡ *Please complete the task within the timeline.*\n\n` +
    `🔗 *MPL Task Portal:*\n${portalUrl}\n\n` +
    `🎯 *FOCUS • PERFORM • COMPLETE*\n` +
    `━━━━━━━━━━━━━━━━━━━━`
  );
}


// ============================================================
// PORTAL DATA
// ============================================================

function getPortalData(userEmail, filterMonth, userEmpId) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const taskSheet = ss.getSheetByName(SHEET_TASKS);
  const userSheet = ss.getSheetByName(SHEET_USERS);

  if (!taskSheet || !userSheet) {
    return {
      error: "Required sheets missing."
    };
  }

  const auth = getAuthorizedUser(userEmail);
  if (!auth.success) {
    return {
      error: auth.message
    };
  }

  const currentUser = auth.user;
  const isManager = isManagerOrAdmin(currentUser);
  const activeEmployees = isManager ? getActiveEmployeesCached() : [];
  const portalUrl = getPortalUrl();

  const lastTaskRow = taskSheet.getLastRow();
  const allTasks = [];
  const userTasks = [];

  if (lastTaskRow > 1) {
    const taskRows = taskSheet
      .getRange(2, 1, lastTaskRow - 1, TASK_COLUMN_COUNT)
      .getValues();

    const currentUserEmail = currentUser.email.toLowerCase();
    const currentUserEmpId = String(currentUser.empId || userEmpId || '').trim().toLowerCase();

    for (let i = 0; i < taskRows.length; i++) {
      const row = taskRows[i];
      const empId = String(row[2] || '').trim();
      const assignedWork = String(row[8] || '').trim();

      if (!empId && !assignedWork) {
        continue;
      }

      const taskEmail = String(row[4] || '').trim().toLowerCase();

      const rawDueDate = row[9];
      const formattedDueDate = rawDueDate instanceof Date
        ? formatDateToYMD(rawDueDate)
        : String(row[9] || '');

      const rawCompleted = row[10];
      const formattedCompleted = rawCompleted instanceof Date
        ? formatDateToYMD(rawCompleted)
        : String(rawCompleted || '');

      const rawNextRepeat = row[18];
      const formattedNextRepeat = rawNextRepeat instanceof Date
        ? formatDateToYMD(rawNextRepeat)
        : String(rawNextRepeat || '');

      const taskStatus = String(row[12] || 'Pending').trim();
      const rewardPoints = Number(row[15]) || 0;
      const remarks = String(row[16] || '').trim();
      const repeatFrequency = String(row[17] || 'One-Time').trim() || 'One-Time';

      const waMessage = buildTaskWhatsAppMessage(
        {
          empName: String(row[3] || ''),
          assignedWork: assignedWork,
          dueDate: formattedDueDate,
          remainingDays: Number(row[13]) || 0,
          status: taskStatus,
          rewardPoints: rewardPoints
        },
        portalUrl
      );

      const taskObj = {
        rowIndex: i + 2,
        month: String(row[0] || ''),
        date: row[1] instanceof Date ? formatDateToYMD(row[1]) : String(row[1] || ''),
        empId: empId,
        empName: String(row[3] || ''),
        email: String(row[4] || ''),
        mobileNo: String(row[5] || ''),
        department: String(row[6] || ''),
        designation: String(row[7] || ''),
        assignedWork: assignedWork,
        dueDate: formattedDueDate,
        completedOn: formattedCompleted,
        delayByDays: Number(row[11]) || 0,
        status: taskStatus,
        remainingDays: Number(row[13]) || 0,
        completedWithinTime: String(row[14] || 'In Progress'),
        rewardPoints: rewardPoints,
        remarks: remarks,
        repeatFrequency: repeatFrequency,
        nextRepeatDate: formattedNextRepeat,
        waLink: generateWhatsAppLink(String(row[5] || ''), waMessage)
      };

      allTasks.push(taskObj);

      if (
        (currentUserEmpId && empId.toLowerCase() === currentUserEmpId) ||
        (currentUserEmail && taskEmail === currentUserEmail)
      ) {
        userTasks.push(taskObj);
      }
    }
  }

  const leaderboardData = getMonthlyLeaderboardCached(filterMonth);

  let personalStats = {
    rank: '-',
    totalPoints: 0,
    onTimeRate: 0,
    completedOnTime: 0,
    completedLate: 0,
    pending: 0,
    overdue: 0
  };

  const leaderboard = leaderboardData && Array.isArray(leaderboardData.leaderboard)
    ? leaderboardData.leaderboard
    : [];

  const currentEmail = currentUser.email.toLowerCase();
  const currentEmpId = String(currentUser.empId || '');

  for (let i = 0; i < leaderboard.length; i++) {
    const entry = leaderboard[i];
    const entryEmail = String(entry.email || '').toLowerCase();
    const entryEmpId = String(entry.empId || '');

    if (
      entryEmail === currentEmail ||
      (currentEmpId && entryEmpId === currentEmpId)
    ) {
      personalStats = {
        rank: entry.rank,
        totalPoints: entry.totalPoints,
        onTimeRate: entry.onTimeRate,
        completedOnTime: entry.completedOnTime,
        completedLate: entry.completedLate,
        pending: entry.pending,
        overdue: entry.overdue
      };
      break;
    }
  }

  return {
    user: currentUser,
    tasks: isManager ? allTasks : userTasks,
    employees: activeEmployees,
    leaderboard: leaderboard,
    winner: leaderboardData.winner,
    monthList: leaderboardData.monthList,
    currentMonth: leaderboardData.currentMonth,
    personalStats: personalStats
  };
}


// ============================================================
// DELEGATE TASK (WITH OPTIONAL RECURRING SCHEDULE)
// ============================================================

function delegateTask(payload, managerEmail) {
  const auth = getAuthorizedUser(managerEmail);
  if (!auth.success) {
    return { success: false, message: auth.message };
  }

  if (!isManagerOrAdmin(auth.user)) {
    return {
      success: false,
      message: "⛔ Access denied. Only Manager/Admin users can assign tasks."
    };
  }

  if (!payload || !payload.empId || !payload.email || !payload.assignedWork || !payload.dueDate) {
    return {
      success: false,
      message: "All required task fields must be filled."
    };
  }

  const lock = LockService.getDocumentLock();

  try {
    lock.waitLock(5000);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_TASKS);

    if (!sheet) {
      return {
        success: false,
        message: "'" + SHEET_TASKS + "' sheet not found."
      };
    }

    ensureTaskExtraHeaders(sheet);

    const now = new Date();
    const assignDate = payload.date || formatDateToYMD(now);
    const dueObj = parseTaskDateSafe(payload.dueDate) || now;
    const currentMonth = payload.month || getMonthYearLabel(dueObj);
    const initialRemarks = String(payload.remarks || '').trim();

    const rawFreq = String(payload.repeatFrequency || 'One-Time').trim().toLowerCase();
    const repeatFrequency = rawFreq === 'weekly'
      ? 'Weekly'
      : rawFreq === 'monthly'
        ? 'Monthly'
        : 'One-Time';

    const nextRepeatDate = calculateNextCycleDate(payload.dueDate, repeatFrequency, assignDate);

    const metrics = computeTaskMetrics(payload.dueDate, '', 'Pending');

    const newRow = [
      currentMonth,
      assignDate,
      payload.empId,
      payload.empName,
      payload.email,
      payload.mobileNo,
      payload.department,
      payload.designation,
      payload.assignedWork,
      payload.dueDate,
      '',
      metrics.delayByDays,
      'Pending',
      metrics.remainingDays,
      metrics.completedWithinTime,
      metrics.points,
      initialRemarks,   // Column Q (17)
      repeatFrequency,  // Column R (18)
      nextRepeatDate    // Column S (19)
    ];

    sheet.appendRow(newRow);
    clearLeaderboardCache();

    sendTaskAssignmentNotification({
      assignedWork: payload.assignedWork,
      empName: payload.empName,
      email: payload.email,
      mobileNo: payload.mobileNo,
      dueDate: payload.dueDate,
      department: payload.department,
      month: currentMonth,
      date: assignDate
    });

    return {
      success: true,
      message: repeatFrequency === 'One-Time'
        ? "Task delegated successfully!"
        : `Recurring (${repeatFrequency}) task delegated! Next auto-assign: ${nextRepeatDate}.`
    };

  } catch (error) {
    console.error('delegateTask:', error);
    return {
      success: false,
      message: "Unable to delegate task. Please try again."
    };
  } finally {
    if (lock && lock.hasLock()) {
      lock.releaseLock();
    }
  }
}


// ============================================================
// UPDATE TASK STATUS
// ============================================================

function updateTaskStatus(rowIndex, newStatus, userEmail) {
  rowIndex = Number(rowIndex);
  if (!rowIndex || rowIndex < 2) {
    return { success: false, message: "Invalid task row." };
  }

  const cleanStatus = String(newStatus || '').trim();
  const normalizedStatus = cleanStatus.toLowerCase();
  const allowedStatuses = ['pending', 'in progress', 'completed'];

  if (allowedStatuses.indexOf(normalizedStatus) === -1) {
    return { success: false, message: "Invalid task status." };
  }

  const auth = getAuthorizedUser(userEmail);
  if (!auth.success) {
    return { success: false, message: auth.message };
  }

  const currentUser = auth.user;
  const manager = isManagerOrAdmin(currentUser);
  const lock = LockService.getDocumentLock();

  try {
    lock.waitLock(5000);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_TASKS);

    if (!sheet) {
      return { success: false, message: "'" + SHEET_TASKS + "' sheet not found." };
    }

    const rowData = sheet
      .getRange(rowIndex, 1, 1, TASK_COLUMN_COUNT)
      .getValues()[0];

    const taskEmployeeId = String(rowData[2] || '').trim();
    const taskEmployeeEmail = String(rowData[4] || '').trim().toLowerCase();

    if (!taskEmployeeId && !taskEmployeeEmail) {
      return { success: false, message: "Task owner could not be identified." };
    }

    const currentUserEmail = currentUser.email.toLowerCase();
    const isTaskOwner =
      taskEmployeeEmail === currentUserEmail ||
      (taskEmployeeId && taskEmployeeId === currentUser.empId);

    if (!manager && !isTaskOwner) {
      return {
        success: false,
        message: "⛔ Access denied. You can only update your own tasks."
      };
    }

    const dueDate = rowData[9];
    let completedOn = '';

    if (normalizedStatus === 'completed') {
      completedOn = formatDateToYMD(new Date());
    }

    const metrics = computeTaskMetrics(dueDate, completedOn, cleanStatus);

    sheet
      .getRange(rowIndex, 11, 1, 6)
      .setValues([[
        completedOn,
        metrics.delayByDays,
        cleanStatus,
        metrics.remainingDays,
        metrics.completedWithinTime,
        metrics.points
      ]]);

    clearLeaderboardCache();

    if (normalizedStatus === 'completed') {
      sendTaskCompletionNotification(
        {
          empName: rowData[3],
          email: rowData[4],
          mobileNo: rowData[5],
          assignedWork: rowData[8],
          dueDate: rowData[9],
          completedOn: completedOn,
          delayByDays: metrics.delayByDays
        },
        metrics.points,
        metrics.completedWithinTime === 'Yes'
      );
    }

    return {
      success: true,
      metrics: metrics
    };

  } catch (error) {
    console.error('updateTaskStatus:', error);
    return {
      success: false,
      message: "Unable to update task. Please try again."
    };
  } finally {
    if (lock && lock.hasLock()) {
      lock.releaseLock();
    }
  }
}


// ============================================================
// UPDATE TASK REMARKS (COLUMN Q / 17)
// ============================================================

function updateTaskRemarks(rowIndex, newRemarks, userEmail) {
  rowIndex = Number(rowIndex);
  if (!rowIndex || rowIndex < 2) {
    return { success: false, message: "Invalid task row." };
  }

  const auth = getAuthorizedUser(userEmail);
  if (!auth.success) {
    return { success: false, message: auth.message };
  }

  if (!isManagerOrAdmin(auth.user)) {
    return {
      success: false,
      message: "⛔ Access denied. Only Manager/Admin users can edit task remarks."
    };
  }

  const lock = LockService.getDocumentLock();

  try {
    lock.waitLock(5000);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_TASKS);

    if (!sheet) {
      return { success: false, message: "'" + SHEET_TASKS + "' sheet not found." };
    }

    ensureTaskExtraHeaders(sheet);

    const cleanRemarks = String(newRemarks || '').trim();
    sheet.getRange(rowIndex, 17).setValue(cleanRemarks);

    return {
      success: true,
      remarks: cleanRemarks,
      message: "Task remarks saved successfully!"
    };

  } catch (error) {
    console.error('updateTaskRemarks:', error);
    return {
      success: false,
      message: "Unable to save remarks. Please try again."
    };
  } finally {
    if (lock && lock.hasLock()) {
      lock.releaseLock();
    }
  }
}


// ============================================================
// UPDATE TASK REPEAT SCHEDULE (COLUMNS R & S / 18 & 19)
// ============================================================

function updateTaskRepeat(rowIndex, repeatFrequency, userEmail) {
  rowIndex = Number(rowIndex);
  if (!rowIndex || rowIndex < 2) {
    return { success: false, message: "Invalid task row." };
  }

  const auth = getAuthorizedUser(userEmail);
  if (!auth.success) {
    return { success: false, message: auth.message };
  }

  if (!isManagerOrAdmin(auth.user)) {
    return {
      success: false,
      message: "⛔ Access denied. Only Manager/Admin users can configure repeated tasks."
    };
  }

  const rawFreq = String(repeatFrequency || 'One-Time').trim().toLowerCase();
  const cleanFreq = rawFreq === 'weekly'
    ? 'Weekly'
    : rawFreq === 'monthly'
      ? 'Monthly'
      : 'One-Time';

  const lock = LockService.getDocumentLock();

  try {
    lock.waitLock(5000);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_TASKS);

    if (!sheet) {
      return { success: false, message: "'" + SHEET_TASKS + "' sheet not found." };
    }

    ensureTaskExtraHeaders(sheet);

    const assignDateVal = sheet.getRange(rowIndex, 2).getValue();
    const dueDateVal = sheet.getRange(rowIndex, 10).getValue();
    const nextRepeatDate = calculateNextCycleDate(dueDateVal, cleanFreq, assignDateVal);

    sheet.getRange(rowIndex, 18, 1, 2).setValues([[cleanFreq, nextRepeatDate]]);

    return {
      success: true,
      repeatFrequency: cleanFreq,
      nextRepeatDate: nextRepeatDate,
      message: cleanFreq === 'One-Time'
        ? "Task repeat disabled (set to One-Time)."
        : `Task set to repeat ${cleanFreq}! Next auto-assign: ${nextRepeatDate}.`
    };

  } catch (error) {
    console.error('updateTaskRepeat:', error);
    return {
      success: false,
      message: "Unable to update repeat schedule. Please try again."
    };
  } finally {
    if (lock && lock.hasLock()) {
      lock.releaseLock();
    }
  }
}


// ============================================================
// PROCESS RECURRING TASKS (FIXED DUE DATE EVERY CYCLE)
// Called every morning by sendDailyRemindersAndRecalculate() in Notifications.gs
// ============================================================

function processRecurringTasks() {
  const lock = LockService.getDocumentLock();

  try {
    lock.waitLock(5000);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_TASKS);
    if (!sheet) return 0;

    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) return 0;

    ensureTaskExtraHeaders(sheet);

    const today = new Date();
    const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const todayStr = formatDateToYMD(todayMidnight);

    const data = sheet
      .getRange(2, 1, lastRow - 1, TASK_COLUMN_COUNT)
      .getValues();

    let createdCount = 0;

    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      const rowNumber = i + 2;

      const empId = String(row[2] || '').trim();
      const assignedWork = String(row[8] || '').trim();
      if (!empId && !assignedWork) continue;

      const repeatFreq = String(row[17] || 'One-Time').trim();
      const normFreq = repeatFreq.toLowerCase();
      if (normFreq !== 'weekly' && normFreq !== 'monthly') continue;

      let nextTriggerObj = parseTaskDateSafe(row[18]);
      if (!nextTriggerObj) {
        const fallbackStr = calculateNextCycleDate(row[9], repeatFreq, row[1]);
        if (fallbackStr) {
          sheet.getRange(rowNumber, 19).setValue(fallbackStr);
          nextTriggerObj = parseTaskDateSafe(fallbackStr);
        }
      }

      if (!nextTriggerObj) continue;

      // Trigger when Next_Repeat_Date arrives
      if (nextTriggerObj.getTime() <= todayMidnight.getTime()) {
        // Compute the new cycle's exact Due Date (e.g., always the 10th of the month)
        let newDueStr = calculateNextCycleDueDate(row[9], repeatFreq);
        let newDueObj = parseTaskDateSafe(newDueStr);

        // If missed by multiple cycles, advance until Due Date is in the current/upcoming cycle
        while (newDueObj && newDueObj.getTime() < todayMidnight.getTime()) {
          newDueStr = calculateNextCycleDueDate(newDueObj, repeatFreq);
          newDueObj = parseTaskDateSafe(newDueStr);
        }

        // Compute the following cycle's trigger date
        const followingTriggerStr = calculateNextCycleDate(newDueStr, repeatFreq, todayStr);
        const cycleMonthLabel = getMonthYearLabel(newDueObj || todayMidnight);
        const metrics = computeTaskMetrics(newDueStr, '', 'Pending');

        const newRow = [
          cycleMonthLabel,
          todayStr,
          empId,
          String(row[3] || '').trim(),
          String(row[4] || '').trim(),
          String(row[5] || '').trim(),
          String(row[6] || '').trim(),
          String(row[7] || '').trim(),
          assignedWork,
          newDueStr,
          '',
          metrics.delayByDays,
          'Pending',
          metrics.remainingDays,
          metrics.completedWithinTime,
          metrics.points,
          String(row[16] || '').trim(),
          repeatFreq,
          followingTriggerStr
        ];

        sheet.appendRow(newRow);

        // Archive previous row so only the newest active row spawns future cycles
        sheet.getRange(rowNumber, 18, 1, 2).setValues([[`${repeatFreq} (Previous)`, '']]);

        createdCount++;

        sendTaskAssignmentNotification({
          assignedWork: `${assignedWork} (${repeatFreq} Repeat)`,
          empName: String(row[3] || '').trim(),
          email: String(row[4] || '').trim(),
          mobileNo: String(row[5] || '').trim(),
          dueDate: newDueStr,
          department: String(row[6] || '').trim(),
          month: cycleMonthLabel,
          date: todayStr
        });
      }
    }

    if (createdCount > 0) {
      clearLeaderboardCache();
    }

    Logger.log('processRecurringTasks: Auto-assigned ' + createdCount + ' recurring task(s).');
    return createdCount;

  } catch (error) {
    console.error('processRecurringTasks:', error);
    return 0;
  } finally {
    if (lock && lock.hasLock()) {
      lock.releaseLock();
    }
  }
}


// ============================================================
// MANUAL REMINDER
// ============================================================

function sendSingleReminder(rowIndex, managerEmail) {
  if (managerEmail) {
    const auth = getAuthorizedUser(managerEmail);
    if (!auth.success || !isManagerOrAdmin(auth.user)) {
      return {
        success: false,
        message: "⛔ Access denied. Only Manager/Admin users can send manual reminders."
      };
    }
  }

  rowIndex = Number(rowIndex);
  if (!rowIndex || rowIndex < 2) {
    return { success: false, message: "Invalid task row." };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_TASKS);

  if (!sheet) {
    return { success: false, message: "Sheet not found." };
  }

  let row;
  try {
    row = sheet
      .getRange(rowIndex, 1, 1, TASK_COLUMN_COUNT)
      .getValues()[0];
  } catch (error) {
    return { success: false, message: "Unable to read task." };
  }

  const taskStatus = String(row[12] || 'Pending').trim();
  if (taskStatus.toLowerCase() === 'completed') {
    return {
      success: false,
      message: "✅ This task is already completed. No reminder is required."
    };
  }

  const portalUrl = getPortalUrl();
  const dueDateStr = row[9] instanceof Date ? formatDateToYMD(row[9]) : String(row[9] || '');

  const task = {
    empName: row[3],
    email: row[4],
    mobileNo: row[5],
    assignedWork: row[8],
    dueDate: dueDateStr,
    remainingDays: Number(row[13]) || 0,
    status: taskStatus,
    rewardPoints: Number(row[15]) || 0
  };

  const subject = `🔔 Reminder from Management: "${task.assignedWork}"`;
  const body = `
    <p>Hello <strong>${task.empName}</strong>,</p>
    <p>This is a quick reminder regarding your assigned task.</p>
    <div class="task-box">
      <div class="task-title">${task.assignedWork}</div>
      <div class="task-meta">📅 <strong>Due Date:</strong> ${task.dueDate}</div>
      <div class="task-meta">⏳ <strong>Remaining Days:</strong> ${task.remainingDays}</div>
    </div>
    <p>Please complete the task within the required timeline.</p>
    <p style="text-align: center;">
      <a href="${portalUrl}" class="btn-portal">Go to MPL Task Portal</a>
    </p>
  `;

  sendEmailNotification(task.email, subject, body);

  const waMsg = buildTaskWhatsAppMessage(task, portalUrl);
  const waResult = sendWhatsAppMessage(task.mobileNo, waMsg);

  return {
    success: true,
    message: "Reminder email and WhatsApp notification dispatched!",
    waLink: generateWhatsAppLink(task.mobileNo, waMsg),
    waResult: waResult
  };
}


// ============================================================
// HEADER HELPER & INITIALIZE SHEET STRUCTURE (NO TEST DATA)
// ============================================================

function ensureTaskExtraHeaders(sheet) {
  const extraHeaders = [
    { col: 17, label: "Remarks" },
    { col: 18, label: "Repeat_Frequency" },
    { col: 19, label: "Next_Repeat_Date" }
  ];

  for (let i = 0; i < extraHeaders.length; i++) {
    const item = extraHeaders[i];
    const currentVal = String(sheet.getRange(1, item.col).getValue() || '').trim();
    if (!currentVal) {
      sheet.getRange(1, item.col)
        .setValue(item.label)
        .setBackground("#4f46e5")
        .setFontColor("#ffffff")
        .setFontWeight("bold");
    }
  }
}

function initSpreadsheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. Emp_Rewards
  let taskSheet = ss.getSheetByName(SHEET_TASKS);
  if (!taskSheet) {
    taskSheet = ss.insertSheet(SHEET_TASKS);
  }

  const taskHeaders = [
    "Month", "Date", "Employee_ID", "Employee_Name", "Email", "Mobile_No",
    "Department", "Designation", "Assigned_work", "Due_Date", "Completed_on",
    "Delay_by_Days", "Status", "Remaining_Days", "Completed_Within_Time",
    "Reward_Points", "Remarks", "Repeat_Frequency", "Next_Repeat_Date"
  ];

  if (taskSheet.getLastRow() === 0) {
    taskSheet.getRange(1, 1, 1, taskHeaders.length).setValues([taskHeaders]);
    taskSheet.getRange(1, 1, 1, taskHeaders.length)
      .setBackground("#4f46e5")
      .setFontColor("#ffffff")
      .setFontWeight("bold");
    taskSheet.setFrozenRows(1);
  } else {
    ensureTaskExtraHeaders(taskSheet);
  }

  // 2. Users
  let userSheet = ss.getSheetByName(SHEET_USERS);
  if (!userSheet) {
    userSheet = ss.insertSheet(SHEET_USERS);
  }

  const userHeaders = [
    "Employee_ID", "Name", "Email", "Mobile_No", "Department",
    "Designation", "Password", "Role", "Status"
  ];

  if (userSheet.getLastRow() === 0) {
    userSheet.getRange(1, 1, 1, userHeaders.length).setValues([userHeaders]);
    userSheet.getRange(1, 1, 1, userHeaders.length)
      .setBackground("#1e293b")
      .setFontColor("#ffffff")
      .setFontWeight("bold");
    userSheet.setFrozenRows(1);
  }

  // 3. Settings
  let settingsSheet = ss.getSheetByName(SHEET_SETTINGS);
  if (!settingsSheet) {
    settingsSheet = ss.insertSheet(SHEET_SETTINGS);
  }

  const settingsHeaders = ["Setting_Key", "Setting_Value", "Description"];

  if (settingsSheet.getLastRow() === 0) {
    settingsSheet.getRange(1, 1, 1, settingsHeaders.length).setValues([settingsHeaders]);
    settingsSheet.getRange(1, 1, 1, settingsHeaders.length)
      .setBackground("#334155")
      .setFontColor("#ffffff")
      .setFontWeight("bold");
    settingsSheet.setFrozenRows(1);
  }

  clearTaskPortalCaches();

  SpreadsheetApp
    .getUi()
    .alert("✅ Sheet headers verified (including Remarks & Repeat columns)! Existing data was preserved.");
}


// ============================================================
// DAILY TRIGGER
// ============================================================

function installDailyTrigger() {
  const triggers = ScriptApp.getProjectTriggers();

  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'sendDailyRemindersAndRecalculate') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }

  ScriptApp
    .newTrigger('sendDailyRemindersAndRecalculate')
    .timeBased()
    .everyDays(1)
    .atHour(8)
    .create();

  SpreadsheetApp
    .getUi()
    .alert("⏰ Daily automation trigger installed! It will process recurring tasks and send reminders every morning between 8:00 AM - 9:00 AM.");
}
