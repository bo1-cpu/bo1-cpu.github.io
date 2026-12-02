/**
 * Rewards.gs
 * Logic for calculating task reward points, penalties and the monthly leaderboard.
 *
 * v2 (Dec 2026):
 *  - getSystemConfig() is now the ONLY definition in the project (the duplicate in Code.gs was removed).
 *  - It uses the cached Settings (getCachedSystemConfig in Code.gs) instead of re-reading the sheet
 *    for every task row, so recalculation and reminders run much faster.
 */

// Default Configuration (Can be overridden by the 'Settings' sheet)
const DEFAULT_CONFIG = {
  POINTS_ON_TIME: 10,
  POINTS_EARLY_BONUS_PER_DAY: 2,
  MAX_EARLY_BONUS: 6,
  PENALTY_OVERDUE_FLAT: -5,
  PENALTY_PER_DELAY_DAY: -2,
  MONTHLY_REWARD_AMOUNT: "",   // Kept for management only — never shown to employees
  COMPANY_NAME: "MPL Employee Task Management System",
  PORTAL_URL: ""
};

/**
 * Load system configuration from 'Settings' sheet (cached) with fallback to defaults.
 */
function getSystemConfig() {
  const config = Object.assign({}, DEFAULT_CONFIG);
  let sheetConfig = {};

  try {
    sheetConfig = (typeof getCachedSystemConfig === 'function')
      ? (getCachedSystemConfig() || {})
      : readSettingsSheetDirect_();
  } catch (e) {
    sheetConfig = readSettingsSheetDirect_();
  }

  Object.keys(sheetConfig).forEach(function (key) {
    const val = sheetConfig[key];
    if (val === undefined || val === null || val === '') return;
    if (typeof DEFAULT_CONFIG[key] === 'number') {
      const num = Number(val);
      if (!isNaN(num)) config[key] = num;
    } else {
      config[key] = String(val);
    }
  });

  return config;
}

/** Fallback reader used only if the cache helper is unavailable. */
function readSettingsSheetDirect_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Settings');
  const out = {};
  if (!sheet) return out;
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    const key = data[i][0] ? String(data[i][0]).trim() : '';
    if (key) out[key] = data[i][1];
  }
  return out;
}

/**
 * Normalizes a date string or Date object to midnight (00:00:00) for accurate day difference calculations.
 */
function normalizeDate(d) {
  if (!d) return null;
  let dateObj;
  if (d instanceof Date) {
    dateObj = new Date(d);
  } else {
    dateObj = new Date(d);
    // Handle DD/MM/YYYY or DD-MM-YYYY formats if standard parsing is NaN
    if (isNaN(dateObj.getTime()) && typeof d === 'string') {
      const parts = d.split(/[-/]/);
      if (parts.length === 3) {
        // Assume DD/MM/YYYY
        dateObj = new Date(parts[2], parts[1] - 1, parts[0]);
      }
    }
  }
  if (isNaN(dateObj.getTime())) return null;
  dateObj.setHours(0, 0, 0, 0);
  return dateObj;
}

/**
 * Format a Date object to YYYY-MM-DD
 */
function formatDateToYMD(date) {
  if (!date || !(date instanceof Date) || isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Calculates reward points, delay days, remaining days, and completion flag.
 *
 * @param {string|Date} dueDateRaw
 * @param {string|Date} completedOnRaw
 * @param {string} status 'Pending' | 'In Progress' | 'Completed' | 'Overdue'
 * @returns {object} { points, delayByDays, remainingDays, completedWithinTime }
 */
function computeTaskMetrics(dueDateRaw, completedOnRaw, status) {
  const config = getSystemConfig();
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const dueDate = normalizeDate(dueDateRaw);
  const completedDate = normalizeDate(completedOnRaw);

  let delayByDays = 0;
  let remainingDays = 0;
  let completedWithinTime = "In Progress";
  let points = 0;

  if (!dueDate) {
    return {
      points: 0,
      delayByDays: 0,
      remainingDays: 0,
      completedWithinTime: status === 'Completed' ? 'Yes' : 'In Progress'
    };
  }

  const oneDayMs = 1000 * 60 * 60 * 24;

  if (status && status.toLowerCase() === 'completed') {
    const finishDate = completedDate || today;
    const diffMs = finishDate.getTime() - dueDate.getTime();
    const diffDays = Math.round(diffMs / oneDayMs);

    if (diffDays <= 0) {
      // Completed on time or early!
      const daysEarly = Math.abs(diffDays);
      const earlyBonus = Math.min(daysEarly * config.POINTS_EARLY_BONUS_PER_DAY, config.MAX_EARLY_BONUS);
      points = config.POINTS_ON_TIME + earlyBonus;
      delayByDays = 0;
      remainingDays = daysEarly;
      completedWithinTime = "Yes";
    } else {
      // Completed late!
      delayByDays = diffDays;
      remainingDays = 0;
      points = config.PENALTY_OVERDUE_FLAT + (delayByDays * config.PENALTY_PER_DELAY_DAY);
      completedWithinTime = "No";
    }
  } else {
    // Task is Pending, In Progress, or Overdue
    const diffMs = dueDate.getTime() - today.getTime();
    const diffDays = Math.round(diffMs / oneDayMs);

    if (diffDays >= 0) {
      // Still within deadline
      remainingDays = diffDays;
      delayByDays = 0;
      completedWithinTime = "In Progress";
      points = 0; // Not finalized until completed
    } else {
      // Overdue & Not completed!
      delayByDays = Math.abs(diffDays);
      remainingDays = diffDays; // negative number indicates overdue days
      completedWithinTime = "Overdue";
      // Negative points accumulate while task is overdue
      points = config.PENALTY_OVERDUE_FLAT + (delayByDays * config.PENALTY_PER_DELAY_DAY);
    }
  }

  return {
    points: points,
    delayByDays: delayByDays,
    remainingDays: remainingDays,
    completedWithinTime: completedWithinTime
  };
}

/**
 * Aggregates monthly leaderboard data for employees.
 *
 * @param {string} filterMonth Optional month string (e.g. 'September 2026')
 * @returns {object} { leaderboard: Array, winner: Object, monthList: Array, currentMonth: string, rewardAmount: string }
 */
function getMonthlyLeaderboard(filterMonth) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Emp_Rewards');
  const config = getSystemConfig();

  if (!sheet) {
    return { leaderboard: [], winner: null, monthList: [], rewardAmount: config.MONTHLY_REWARD_AMOUNT };
  }

  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) {
    return { leaderboard: [], winner: null, monthList: [], rewardAmount: config.MONTHLY_REWARD_AMOUNT };
  }

  // Column indexes in Emp_Rewards:
  // 0: Month, 1: Date, 2: Employee_ID, 3: Employee_Name, 4: Email, 5: Mobile_No,
  // 6: Department, 7: Designation, 8: Assigned_work, 9: Due_Date, 10: Completed_on,
  // 11: Delay_by_Days, 12: Status, 13: Remaining_Days, 14: Completed_Within_Time, 15: Reward_Points
  const COL_MONTH = 0;
  const COL_EMP_ID = 2;
  const COL_EMP_NAME = 3;
  const COL_EMAIL = 4;
  const COL_DEPT = 6;
  const COL_DESIGNATION = 7;
  const COL_STATUS = 12;
  const COL_ON_TIME = 14;
  const COL_POINTS = 15;

  const monthSet = new Set();
  const empMap = {};

  // Auto-detect current month if not provided
  const now = new Date();
  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const currentMonthName = `${monthNames[now.getMonth()]} ${now.getFullYear()}`;

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const rowMonth = String(row[COL_MONTH] || '').trim();
    if (rowMonth) monthSet.add(rowMonth);

    // Apply month filter if requested
    if (filterMonth && filterMonth !== 'ALL' && rowMonth.toLowerCase() !== String(filterMonth).toLowerCase()) {
      continue;
    }

    const empId = String(row[COL_EMP_ID] || '').trim();
    if (!empId) continue;

    if (!empMap[empId]) {
      empMap[empId] = {
        empId: empId,
        name: row[COL_EMP_NAME] || 'Unknown',
        email: row[COL_EMAIL] || '',
        department: row[COL_DEPT] || '',
        designation: row[COL_DESIGNATION] || '',
        totalTasks: 0,
        completedOnTime: 0,
        completedLate: 0,
        overdue: 0,
        pending: 0,
        totalPoints: 0
      };
    }

    const item = empMap[empId];
    item.totalTasks++;

    const status = String(row[COL_STATUS] || '').trim();
    const onTime = String(row[COL_ON_TIME] || '').trim();
    const points = Number(row[COL_POINTS]) || 0;

    item.totalPoints += points;

    if (status.toLowerCase() === 'completed') {
      if (onTime.toLowerCase() === 'yes') {
        item.completedOnTime++;
      } else {
        item.completedLate++;
      }
    } else {
      if (onTime.toLowerCase() === 'overdue' || status.toLowerCase() === 'overdue') {
        item.overdue++;
      } else {
        item.pending++;
      }
    }
  }

  // Convert to array and calculate efficiency rates
  const list = Object.values(empMap).map(e => {
    const completedTotal = e.completedOnTime + e.completedLate;
    const onTimeRate = completedTotal > 0 ? Math.round((e.completedOnTime / completedTotal) * 100) : 0;
    return Object.assign({}, e, { onTimeRate: onTimeRate });
  });

  // Sort by Total Points descending, then onTimeRate descending
  list.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) {
      return b.totalPoints - a.totalPoints;
    }
    return b.onTimeRate - a.onTimeRate;
  });

  // Assign ranks
  list.forEach((e, idx) => {
    e.rank = idx + 1;
  });

  const winner = list.length > 0 && list[0].totalPoints > 0 ? list[0] : null;

  return {
    leaderboard: list,
    winner: winner,
    monthList: Array.from(monthSet),
    currentMonth: filterMonth || currentMonthName,
    rewardAmount: config.MONTHLY_REWARD_AMOUNT
  };
}
