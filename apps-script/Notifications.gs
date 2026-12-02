/**
 * Notifications.gs
 * Automated email alerts, WhatsApp integration
 * (Meta Cloud / Twilio / UltraMsg / Direct_Web)
 * and scheduled daily reminder trigger runner (starts 3 days before due date).
 *
 * v2 (Dec 2026):
 *  - Daily trigger now creates due repeat cycles first (processRecurringTasks).
 *  - Prize-money lines removed from all messages (points & leaderboard only).
 *  - Daily recalculation writes all rows in ONE batch (much faster, avoids timeouts).
 */


/* ============================================================
   1. EMAIL NOTIFICATION
   ============================================================ */

/**
 * Sends a rich HTML email with company branding.
 */
function sendEmailNotification(toEmail, subject, htmlBody) {

  if (!toEmail || !String(toEmail).includes('@')) {
    Logger.log('Invalid email address: ' + toEmail);
    return false;
  }

  const config = (typeof getSystemConfig === 'function' ? getSystemConfig() : {}) || {};
  const companyName = config.COMPANY_NAME || 'MPL Employee Task Management System';

  const wrappedHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body {
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
          background-color: #f1f5f9;
          margin: 0;
          padding: 20px;
          color: #1e293b;
        }
        .card {
          background-color: #ffffff;
          max-width: 600px;
          margin: 0 auto;
          border-radius: 12px;
          overflow: hidden;
          box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1);
          border: 1px solid #e2e8f0;
        }
        .header {
          background: linear-gradient(135deg, #0569A3, #0684C6);
          padding: 24px;
          color: #ffffff;
          text-align: center;
        }
        .header h1 {
          margin: 0;
          font-size: 22px;
          font-weight: 700;
        }
        .content {
          padding: 28px;
          line-height: 1.6;
        }
        .task-box {
          background-color: #f8fafc;
          border-left: 4px solid #0684C6;
          border-radius: 6px;
          padding: 16px;
          margin: 20px 0;
        }
        .task-title {
          font-size: 16px;
          font-weight: 700;
          color: #0f172a;
          margin-bottom: 8px;
        }
        .task-meta {
          font-size: 14px;
          color: #64748b;
          margin: 4px 0;
        }
        .points-badge {
          display: inline-block;
          padding: 6px 14px;
          border-radius: 9999px;
          font-weight: 700;
          font-size: 13px;
          margin: 10px 0;
        }
        .badge-positive {
          background-color: #dcfce7;
          color: #15803d;
        }
        .badge-warning {
          background-color: #fef3c7;
          color: #b45309;
        }
        .badge-negative {
          background-color: #fee2e2;
          color: #b91c1c;
        }
        .btn-portal {
          display: inline-block;
          background-color: #0684C6;
          color: #ffffff !important;
          text-decoration: none;
          padding: 12px 28px;
          border-radius: 8px;
          font-weight: 600;
          margin-top: 15px;
        }
        .footer {
          background-color: #f8fafc;
          padding: 16px;
          text-align: center;
          font-size: 12px;
          color: #94a3b8;
          border-top: 1px solid #e2e8f0;
        }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="header">
          <h1>${companyName}</h1>
        </div>
        <div class="content">
          ${htmlBody}
        </div>
        <div class="footer">
          Automated message sent by ${companyName}.
          Please do not reply directly to this email.
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    MailApp.sendEmail({
      to: toEmail,
      subject: subject,
      htmlBody: wrappedHtml
    });
    Logger.log('Email sent successfully to: ' + toEmail);
    return true;
  } catch (err) {
    Logger.log('Error sending email to ' + toEmail + ': ' + err.toString());
    return false;
  }
}


/* ============================================================
   2. HELPER FUNCTIONS (DATE & URL)
   ============================================================ */

function formatDisplayDate(val) {
  if (!val) return 'Not specified';
  if (val instanceof Date && !isNaN(val)) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(val).trim();
}

function getSafePortalUrl(config) {
  if (config && config.PORTAL_URL) return config.PORTAL_URL;
  try {
    return ScriptApp.getService().getUrl() || '#';
  } catch (e) {
    return '#';
  }
}


/* ============================================================
   3. PHONE / WHATSAPP HELPERS
   ============================================================ */

function cleanPhoneNumber(phone) {
  if (!phone) return '';
  let cleaned = String(phone).replace(/[^0-9]/g, '');
  if (cleaned.length === 10 && /^[6-9]/.test(cleaned)) {
    cleaned = '91' + cleaned;
  }
  return cleaned;
}

function generateWhatsAppLink(mobileNo, messageText) {
  const cleaned = cleanPhoneNumber(mobileNo);
  if (!cleaned) return '';
  return 'https://wa.me/' + cleaned + '?text=' + encodeURIComponent(messageText);
}

function sendWhatsAppMessage(mobileNo, messageText) {
  const config = (typeof getSystemConfig === 'function' ? getSystemConfig() : {}) || {};
  const cleaned = cleanPhoneNumber(mobileNo);

  if (!cleaned) {
    Logger.log('Invalid or missing phone number: ' + mobileNo);
    return { success: false, message: 'Invalid phone number' };
  }

  const provider = String(config.WHATSAPP_PROVIDER || 'Direct_Web').trim();

  /* META WHATSAPP CLOUD API */
  if (provider === 'Meta_Cloud' && config.WHATSAPP_API_KEY && config.WHATSAPP_PHONE_NUMBER_ID) {
    try {
      const url = 'https://graph.facebook.com/v18.0/' + config.WHATSAPP_PHONE_NUMBER_ID + '/messages';
      const payload = {
        messaging_product: 'whatsapp',
        to: cleaned,
        type: 'text',
        text: { preview_url: true, body: messageText }
      };
      const options = {
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer ' + config.WHATSAPP_API_KEY },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      };
      const resp = UrlFetchApp.fetch(url, options);
      const code = resp.getResponseCode();
      return { success: code >= 200 && code < 300, response: resp.getContentText() };
    } catch (err) {
      Logger.log('Meta WhatsApp API error: ' + err.toString());
      return { success: false, error: err.toString() };
    }
  }

  /* TWILIO */
  if (provider === 'Twilio' && config.TWILIO_ACCOUNT_SID && config.TWILIO_AUTH_TOKEN && config.TWILIO_WHATSAPP_NUMBER) {
    try {
      const url = 'https://api.twilio.com/2010-04-01/Accounts/' + config.TWILIO_ACCOUNT_SID + '/Messages.json';
      const payload = {
        From: 'whatsapp:' + config.TWILIO_WHATSAPP_NUMBER,
        To: 'whatsapp:+' + cleaned,
        Body: messageText
      };
      const options = {
        method: 'post',
        headers: {
          Authorization: 'Basic ' + Utilities.base64Encode(config.TWILIO_ACCOUNT_SID + ':' + config.TWILIO_AUTH_TOKEN)
        },
        payload: payload,
        muteHttpExceptions: true
      };
      const resp = UrlFetchApp.fetch(url, options);
      const code = resp.getResponseCode();
      return { success: code >= 200 && code < 300, response: resp.getContentText() };
    } catch (err) {
      Logger.log('Twilio WhatsApp error: ' + err.toString());
      return { success: false, error: err.toString() };
    }
  }

  /* ULTRAMSG */
  if (provider === 'UltraMsg' && config.ULTRAMSG_INSTANCE_ID && config.ULTRAMSG_TOKEN) {
    try {
      const url = 'https://api.ultramsg.com/' + config.ULTRAMSG_INSTANCE_ID + '/messages/chat';
      const payload = {
        token: config.ULTRAMSG_TOKEN,
        to: cleaned,
        body: messageText
      };
      const options = {
        method: 'post',
        payload: payload,
        muteHttpExceptions: true
      };
      const resp = UrlFetchApp.fetch(url, options);
      return { success: resp.getResponseCode() === 200, response: resp.getContentText() };
    } catch (err) {
      Logger.log('UltraMsg WhatsApp error: ' + err.toString());
      return { success: false, error: err.toString() };
    }
  }

  /* DIRECT WEB FALLBACK */
  return {
    success: true,
    provider: 'Direct_Web',
    waLink: generateWhatsAppLink(cleaned, messageText),
    message: 'Generated 1-click WhatsApp link'
  };
}


/* ============================================================
   4. NEW TASK ASSIGNMENT NOTIFICATION
   ============================================================ */

function sendTaskAssignmentNotification(task) {
  if (!task) {
    Logger.log('sendTaskAssignmentNotification: Missing task object.');
    return;
  }

  const config = (typeof getSystemConfig === 'function' ? getSystemConfig() : {}) || {};
  const rewardPts = config.POINTS_ON_TIME || 10;
  const portalUrl = getSafePortalUrl(config);

  const empName = task.empName || 'Employee';
  const work = task.assignedWork || 'Assigned Task';
  const dueDate = formatDisplayDate(task.dueDate);
  const department = task.department || 'Not specified';
  const assignedDate = formatDisplayDate(task.date);
  const month = task.month || '';
  const mobileNo = task.mobileNo || '';
  const email = task.email || '';

  const emailSubject = `🎯 New Task Assigned: ${work}`;
  const emailBody = `
    <p>Hello <strong>${empName}</strong>,</p>
    <p>🎯 A new responsibility has been assigned to you. Please review the task details and complete the work on or before the due date.</p>
    <div class="task-box">
      <div class="task-title">${work}</div>
      <div class="task-meta">📅 <strong>Due Date:</strong> ${dueDate}</div>
      <div class="task-meta">🏢 <strong>Department:</strong> ${department}</div>
      <div class="task-meta">👤 <strong>Assigned On:</strong> ${assignedDate} ${month}</div>
      <span class="points-badge badge-positive">+${rewardPts} Points for On-Time Completion</span>
    </div>
    <p>🏆 Completing responsibilities on time helps improve your monthly performance and leaderboard position.</p>
    <p>Please open the portal to view your assigned task.</p>
    <p style="text-align:center;">
      <a href="${portalUrl}" class="btn-portal" target="_blank">Open Task Portal</a>
    </p>
  `;

  if (email) {
    sendEmailNotification(email, emailSubject, emailBody);
  }

  const waMessage =
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🚀 *NEW TASK ASSIGNED* 🚀\n` +
    `━━━━━━━━━━━━━━━━━━━━\n\n` +
    `👋 Hello *${empName}*,\n\n` +
    `🎯 *A NEW RESPONSIBILITY HAS BEEN ASSIGNED TO YOU!*\n` +
    `This is your opportunity to make an impact, earn recognition and improve your monthly performance. 💪🔥\n\n` +
    `📌 *TASK DETAILS*\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🔹 *Task:*\n${work}\n\n` +
    `📅 *Due Date:* *${dueDate}*\n` +
    `🏢 *Department:* ${department}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n\n` +
    `🏆 *REWARD POINTS*\n` +
    `🎁 Complete on time → *+${rewardPts} Points* ⭐\n\n` +
    `🔥 *MAKE IT COUNT!*\n` +
    `Stay focused, complete the responsibility on time and keep moving higher on the monthly leaderboard. 📈🏆\n\n` +
    `💡 *FOCUS • PERFORM • COMPLETE • EARN POINTS* 💯\n\n` +
    `🔗 *OPEN YOUR TASK PORTAL:*\n${portalUrl}\n\n` +
    `🌟 *You've got this! Finish strong!* 💪🚀\n` +
    `━━━━━━━━━━━━━━━━━━━━`;

  if (mobileNo) {
    sendWhatsAppMessage(mobileNo, waMessage);
  }
}


/* ============================================================
   5. TASK COMPLETION NOTIFICATION
   ============================================================ */

function sendTaskCompletionNotification(task, points, isOnTime) {
  if (!task) return;

  const config = (typeof getSystemConfig === 'function' ? getSystemConfig() : {}) || {};
  const portalUrl = getSafePortalUrl(config);
  const dueDate = formatDisplayDate(task.dueDate);
  const completedOn = formatDisplayDate(task.completedOn);

  const statusBadgeClass = isOnTime ? 'badge-positive' : 'badge-negative';
  const pointSign = points >= 0 ? `+${points}` : `${points}`;
  const subject = isOnTime
    ? `🎉 Task Completed On Time! (${pointSign} Points Earned)`
    : `⚠️ Task Completed with Delay (${pointSign} Points)`;

  const emailBody = `
    <p>Hello <strong>${task.empName}</strong>,</p>
    <p>Your task has been recorded as <strong>Completed</strong>.</p>
    <div class="task-box">
      <div class="task-title">${task.assignedWork}</div>
      <div class="task-meta">📅 <strong>Due Date:</strong> ${dueDate}</div>
      <div class="task-meta">✅ <strong>Completed On:</strong> ${completedOn}</div>
      <div class="task-meta">⏱️ <strong>Delay:</strong> ${task.delayByDays || 0} day(s)</div>
      <span class="points-badge ${statusBadgeClass}">${pointSign} Reward Points</span>
    </div>
    <p>
      ${isOnTime
        ? '🌟 Excellent work! Completing on time has earned you reward points and strengthened your monthly performance.'
        : '⚠️ This task was completed after the due date. Focus on timely completion of upcoming responsibilities to maximize your reward points.'}
    </p>
    <p style="text-align:center;">
      <a href="${portalUrl}" class="btn-portal" target="_blank">View Leaderboard</a>
    </p>
  `;

  if (task.email) {
    sendEmailNotification(task.email, subject, emailBody);
  }

  const waMessage =
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🎉 *TASK COMPLETED!* 🎉\n` +
    `━━━━━━━━━━━━━━━━━━━━\n\n` +
    `👋 Hello *${task.empName}*,\n\n` +
    `📌 *TASK*\n➡️ ${task.assignedWork}\n\n` +
    `📊 *COMPLETION STATUS*\n` +
    `✅ ${isOnTime ? '*COMPLETED ON TIME* 🎯' : '*COMPLETED LATE* ⚠️'}\n\n` +
    `🏆 *REWARD POINTS*\n⭐ *${pointSign} Points*\n\n` +
    `${isOnTime
      ? '🔥 *Excellent performance!* Keep completing tasks on time and continue climbing the leaderboard. 📈🏆'
      : '💡 *Keep pushing!* Focus on your next responsibilities and aim for on-time completion to maximize your points.'}\n\n` +
    `🔗 *VIEW YOUR LEADERBOARD:*\n${portalUrl}\n\n` +
    `━━━━━━━━━━━━━━━━━━━━`;

  if (task.mobileNo) {
    sendWhatsAppMessage(task.mobileNo, waMessage);
  }
}


/* ============================================================
   6. DAILY AUTOMATION: REPEATS + RECALCULATION + REMINDERS
   (REMINDERS START 3 DAYS BEFORE DUE DATE)
   Runs every morning via installDailyTrigger() in Code.gs
   ============================================================ */

function sendDailyRemindersAndRecalculate() {
  // 1) Create any repeat-cycle tasks that are due today (Weekly / Monthly)
  if (typeof processRecurringTasks === 'function') {
    processRecurringTasks();
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Emp_Rewards') || ss.getSheetByName('H.O_Emp_Task_Management');

  if (!sheet) {
    Logger.log('ERROR: Could not find task sheet tab ("Emp_Rewards" or "H.O_Emp_Task_Management").');
    return;
  }

  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) {
    Logger.log('No employee task records found.');
    return;
  }

  const config = (typeof getSystemConfig === 'function' ? getSystemConfig() : {}) || {};
  const portalUrl = getSafePortalUrl(config);
  const onTimePts = config.POINTS_ON_TIME || 10;

  /* COLUMN INDEXES (0-based) */
  const COL_EMP_ID = 2;
  const COL_EMP_NAME = 3;
  const COL_EMAIL = 4;
  const COL_MOBILE = 5;
  const COL_WORK = 8;
  const COL_DUE_DATE = 9;
  const COL_COMPLETED_ON = 10;
  const COL_DELAY = 11;       // L
  const COL_STATUS = 12;      // M
  const COL_REMAINING = 13;   // N
  const COL_ON_TIME = 14;     // O
  const COL_POINTS = 15;      // P

  let reminderCount = 0;
  let updatedCount = 0;

  // Columns L..P (Delay, Status, Remaining, On-time, Points) written in ONE batch at the end
  const batch = [];

  for (let i = 1; i < data.length; i++) {
    const row = data[i];

    // Default: keep existing values unchanged
    batch.push([row[COL_DELAY], row[COL_STATUS], row[COL_REMAINING], row[COL_ON_TIME], row[COL_POINTS]]);

    const empId = String(row[COL_EMP_ID] || '').trim();
    const work = String(row[COL_WORK] || '').trim();

    if (!empId && !work) {
      continue;
    }

    const status = String(row[COL_STATUS] || 'Pending').trim();
    const dueDateRaw = row[COL_DUE_DATE];
    const dueDateFormatted = formatDisplayDate(dueDateRaw);
    const completedOnRaw = row[COL_COMPLETED_ON];

    const empName = String(row[COL_EMP_NAME] || 'Employee').trim();
    const email = String(row[COL_EMAIL] || '').trim();
    const mobileNo = String(row[COL_MOBILE] || '').trim();

    /* CALCULATE METRICS */
    let metrics;
    try {
      metrics = computeTaskMetrics(dueDateRaw, completedOnRaw, status);
    } catch (err) {
      Logger.log('Metric calculation failed for row ' + (i + 1) + ': ' + err.toString());
      continue;
    }

    batch[batch.length - 1] = [
      metrics.delayByDays,
      row[COL_STATUS],
      metrics.remainingDays,
      metrics.completedWithinTime,
      metrics.points
    ];
    updatedCount++;

    /* SKIP COMPLETED TASKS */
    if (status.toLowerCase() === 'completed') {
      continue;
    }

    const remainingDays = Number(metrics.remainingDays);

    /* UPCOMING REMINDERS: 3 DAYS, 2 DAYS, 1 DAY BEFORE DUE DATE, OR DUE TODAY */
    if (remainingDays <= 3 && remainingDays >= 0) {
      reminderCount++;
      const isDueToday = remainingDays === 0;
      const isDueTomorrow = remainingDays === 1;

      const urgencyText = isDueToday
        ? 'DUE TODAY'
        : isDueTomorrow
          ? 'DUE TOMORROW'
          : `DUE IN ${remainingDays} DAYS`;

      const timeLeftLabel = isDueToday
        ? 'DUE TODAY'
        : isDueTomorrow
          ? '1 DAY REMAINING'
          : `${remainingDays} DAYS REMAINING`;

      const urgencyHeader = isDueToday
        ? '🚨 *TASK DUE TODAY!* 🚨'
        : isDueTomorrow
          ? '⏰ *TASK DUE TOMORROW!* ⏰'
          : `⏳ *TASK DUE IN ${remainingDays} DAYS!* ⏳`;

      const urgencyAction = isDueToday
        ? '🔥 *ACT NOW — YOUR DEADLINE IS TODAY!*'
        : isDueTomorrow
          ? '🎯 *1 DAY LEFT — PLAN & COMPLETE IT!*'
          : `📌 *${remainingDays} DAYS LEFT — STAY ON TRACK!*`;

      const emailSubject = isDueToday
        ? `🚨 Action Required: "${work}" is Due Today`
        : isDueTomorrow
          ? `⏰ Reminder: "${work}" is Due Tomorrow`
          : `⏳ Upcoming Reminder: "${work}" is Due in ${remainingDays} Days`;

      const introLine = isDueToday
        ? '🚨 Your task is due <strong>today</strong>. Please make it a priority.'
        : isDueTomorrow
          ? '⏰ Your task is due <strong>tomorrow</strong>. Please plan accordingly and complete it on time.'
          : `⏳ Your task is due in <strong>${remainingDays} days</strong>. Please plan ahead to ensure on-time completion.`;

      const htmlBody = `
        <p>Hello <strong>${empName}</strong>,</p>
        <p>${introLine}</p>
        <div class="task-box">
          <div class="task-title">${work}</div>
          <div class="task-meta">📅 <strong>Due Date:</strong> ${dueDateFormatted}</div>
          <div class="task-meta">⏳ <strong>Time Left:</strong> ${timeLeftLabel}</div>
          <span class="points-badge badge-warning">+${onTimePts} Points for On-Time Completion</span>
        </div>
        <p>🏆 Completing this responsibility on time protects your reward points and supports your monthly performance ranking.</p>
        <p style="text-align:center;">
          <a href="${portalUrl}" class="btn-portal" target="_blank">Open Task Portal</a>
        </p>
      `;

      if (email) {
        sendEmailNotification(email, emailSubject, htmlBody);
      }

      const waMsg =
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `${urgencyHeader}\n` +
        `━━━━━━━━━━━━━━━━━━━━\n\n` +
        `👋 Hello *${empName}*,\n\n` +
        `${urgencyAction}\n` +
        `Your task needs your attention. A focused effort can protect your points and improve your monthly performance. 💪🔥\n\n` +
        `📌 *YOUR TASK*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `➡️ *${work}*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n\n` +
        `📅 *DEADLINE*\n` +
        `➡️ *${dueDateFormatted}*\n` +
        `⏳ *${urgencyText}*\n\n` +
        `🏆 *POINTS AT STAKE*\n` +
        `🎁 On-time completion → *+${onTimePts} POINTS* ⭐\n\n` +
        `🔥 *MAKE TODAY COUNT!*\n` +
        `Complete your responsibility on time, protect your points and keep climbing the monthly leaderboard. 📈🏆\n\n` +
        `💡 *FOCUS • COMPLETE • ACHIEVE • EARN POINTS* 💯\n\n` +
        `🔗 *OPEN TASK PORTAL:*\n${portalUrl}\n\n` +
        `🌟 *You've got this! Finish strong!* 💪🚀\n` +
        `━━━━━━━━━━━━━━━━━━━━`;

      if (mobileNo) {
        sendWhatsAppMessage(mobileNo, waMsg);
      }
    }

    /* OVERDUE TASK */
    else if (remainingDays < 0) {
      reminderCount++;
      const daysOverdue = Math.abs(remainingDays);
      const subject = `🚨 OVERDUE ALERT: "${work}" is ${daysOverdue} day(s) late!`;

      const htmlBody = `
        <p>Hello <strong>${empName}</strong>,</p>
        <p><strong style="color:#b91c1c;">🚨 Your task is overdue.</strong></p>
        <div class="task-box" style="border-left-color:#ef4444;">
          <div class="task-title">${work}</div>
          <div class="task-meta">📅 <strong>Original Due Date:</strong> ${dueDateFormatted}</div>
          <div class="task-meta">⚠️ <strong>Days Overdue:</strong> ${daysOverdue} day(s)</div>
          <span class="points-badge badge-negative">Current Points: ${metrics.points}</span>
        </div>
        <p>⚠️ Further delay reduces your reward points and monthly ranking according to the task points policy.</p>
        <p style="text-align:center;">
          <a href="${portalUrl}" class="btn-portal" style="background-color:#ef4444;" target="_blank">Open Task Portal Now</a>
        </p>
      `;

      if (email) {
        sendEmailNotification(email, subject, htmlBody);
      }

      const waMsg =
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `🚨 *TASK NEEDS YOUR ATTENTION* 🚨\n` +
        `━━━━━━━━━━━━━━━━━━━━\n\n` +
        `👋 Hello *${empName}*,\n\n` +
        `⚠️ *YOUR TASK IS OVERDUE*\n` +
        `Don't let one delayed responsibility affect your monthly performance. You can still take action *RIGHT NOW!* 💪🔥\n\n` +
        `📌 *OVERDUE TASK*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n` +
        `➡️ *${work}*\n` +
        `━━━━━━━━━━━━━━━━━━━━\n\n` +
        `📅 *ORIGINAL DEADLINE*\n` +
        `➡️ *${dueDateFormatted}*\n\n` +
        `⏰ *DELAY*\n` +
        `➡️ *${daysOverdue} day(s) overdue* ⚠️\n\n` +
        `📊 *CURRENT POINT IMPACT*\n` +
        `⚠️ *${metrics.points} Points*\n\n` +
        `🚀 *YOUR COMEBACK STARTS NOW!*\n` +
        `Every day matters. Complete the responsibility as soon as possible and get yourself back on track. 🎯🔥\n\n` +
        `🏆 *KEEP YOUR MONTHLY PERFORMANCE STRONG!*\n` +
        `Your next completed task can help you recover momentum and climb the leaderboard. 📈🏆\n\n` +
        `🔥 *TAKE ACTION • COMPLETE • RECOVER • CLIMB* 🔥\n\n` +
        `🔗 *OPEN TASK PORTAL NOW:*\n${portalUrl}\n\n` +
        `💪 *Don't wait for tomorrow. Take action today!* 🚀\n` +
        `━━━━━━━━━━━━━━━━━━━━`;

      if (mobileNo) {
        sendWhatsAppMessage(mobileNo, waMsg);
      }
    }
  }

  /* WRITE ALL RECALCULATED VALUES (L..P) IN ONE CALL */
  if (batch.length) {
    sheet.getRange(2, COL_DELAY + 1, batch.length, 5).setValues(batch);
  }

  if (typeof clearLeaderboardCache === 'function') {
    clearLeaderboardCache();
  }

  Logger.log(
    'Daily check complete. Updated ' + updatedCount + ' task(s). Sent ' + reminderCount + ' reminder(s).'
  );
}
