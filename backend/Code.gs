/**
 * ============================================================================
 * Aaramb OJT Platform — Google Apps Script Backend v2 (Google Sheets + Drive)
 * ============================================================================
 * ATTACH THIS SCRIPT DIRECTLY TO THE GOOGLE SHEET LINKED TO YOUR OJT
 * REGISTRATION GOOGLE FORM (or deploy standalone — it auto-creates a Sheet).
 *
 * RE-DEPLOY NOTE: After updating Code.gs in Apps Script, click:
 *   Deploy -> Manage deployments -> Edit (pencil) -> Version: New version -> Deploy
 * (So your existing /exec URL stays the same!)
 *
 * Automatically manages:
 * 1. Form students from "Form Responses 1" (auto-maps flexible column headers)
 * 2. Database tabs:
 *    - Students_Manual, Student_Auth, Groups, Tasks, Attendance, Work_Logs,
 *      Daily_Feedback, Notices
 * 3. Google Drive proof folder ("OJT_Work_Proofs") — returns direct thumbnail
 *    URLs for inline preview & PDF reports + Drive viewer URLs.
 * 4. Actions: bootstrap, ping, checkIn, checkOutWithFeedback, manualAttendance,
 *    submitWorkLog, reviewWorkLog, createGroup, updateGroup, updateGroupMembers,
 *    deleteGroup, assignTask, updateTask, updateTaskStatus, deleteTask,
 *    addStudent, updateStudent, deleteStudent, setStudentPassword,
 *    createNotice, deleteNotice.
 */

const PROOF_FOLDER_NAME = "OJT_Work_Proofs";
const FALLBACK_SHEET_NAME = "Aaramb_OJT_Database";

const SHEETS = {
  STUDENTS_MANUAL: { name: "Students_Manual", headers: ["id", "name", "email", "phone", "college", "stream", "area", "interest", "registeredAt", "passwordHash", "salt"] },
  STUDENT_AUTH:    { name: "Student_Auth",    headers: ["studentId", "email", "phone", "passwordHash", "salt", "updatedAt"] },
  GROUPS:          { name: "Groups",          headers: ["id", "name", "track", "description", "memberIdsJson", "createdAt"] },
  TASKS:           { name: "Tasks",           headers: ["id", "groupId", "title", "description", "priority", "dueDate", "status", "createdAt"] },
  ATTENDANCE:      { name: "Attendance",      headers: ["id", "studentId", "date", "checkIn", "checkOut", "durationMins", "status"] },
  WORK_LOGS:       { name: "Work_Logs",       headers: ["id", "studentId", "groupId", "taskId", "date", "timestamp", "workDone", "learned", "outcome", "proofType", "proofUrl", "proofName", "proofViewUrl", "reviewStatus", "mentorRemark", "reviewedAt"] },
  FEEDBACK:        { name: "Daily_Feedback",  headers: ["id", "studentId", "date", "timestamp", "mood", "learningScore", "howLearned", "challenges", "howTackled", "needsHelp"] },
  NOTICES:         { name: "Notices",         headers: ["id", "title", "body", "priority", "author", "createdAt"] }
};

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || "bootstrap";
    if (action === "bootstrap") {
      return jsonOut({ ok: true, data: buildBootstrapPayload() });
    }
    if (action === "ping") {
      const ss = getSpreadsheet();
      const folder = getProofFolder();
      return jsonOut({
        ok: true,
        storage: "Google Drive + Sheets",
        folderName: folder.getName(),
        folderUrl: folder.getUrl(),
        sheetName: ss.getName(),
        sheetUrl: ss.getUrl(),
        version: "2.0"
      });
    }
    return jsonOut({ ok: false, error: "Unknown GET action: " + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const body = JSON.parse(e.postData.contents || "{}");
    const action = body.action;
    const p = body.payload || {};

    switch (action) {
      case "checkIn":
        handleCheckIn(p);
        break;
      case "checkOutWithFeedback":
        handleCheckOutWithFeedback(p);
        break;
      case "manualAttendance":
        handleManualAttendance(p);
        break;
      case "submitWorkLog":
        handleSubmitWorkLog(p);
        break;
      case "uploadProofOnly": {
        const saved = saveProofToDrive(p.dataUrl, p.name || ("proof_" + Date.now() + ".jpg"));
        return jsonOut({
          ok: true,
          file: {
            type: saved.isImage ? "image" : "link",
            url: saved.url,
            viewUrl: saved.viewUrl,
            name: p.name || "Proof"
          }
        });
      }
      case "reviewWorkLog":
        handleReviewWorkLog(p);
        break;
      case "createGroup":
        handleCreateGroup(p);
        break;
      case "updateGroup":
        handleUpdateGroup(p);
        break;
      case "updateGroupMembers":
        handleUpdateGroupMembers(p);
        break;
      case "deleteGroup":
        handleDeleteGroup(p);
        break;
      case "assignTask":
        handleAssignTask(p);
        break;
      case "updateTask":
        handleUpdateTask(p);
        break;
      case "updateTaskStatus":
        handleUpdateTaskStatus(p);
        break;
      case "deleteTask":
        handleDeleteTask(p);
        break;
      case "addStudent":
        handleAddStudent(p);
        break;
      case "updateStudent":
        handleUpdateStudent(p);
        break;
      case "deleteStudent":
        handleDeleteStudent(p);
        break;
      case "setStudentPassword":
        handleSetStudentPassword(p);
        break;
      case "createNotice":
        handleCreateNotice(p);
        break;
      case "deleteNotice":
        handleDeleteNotice(p);
        break;
      default:
        return jsonOut({ ok: false, error: "Unknown POST action: " + action });
    }

    return jsonOut({ ok: true, data: buildBootstrapPayload() });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/* ---------------- Spreadsheet & Drive Helpers ---------------- */
function getSpreadsheet() {
  let ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("OJT_SHEET_ID");
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (_) {}
  }
  ss = SpreadsheetApp.create(FALLBACK_SHEET_NAME);
  props.setProperty("OJT_SHEET_ID", ss.getId());
  return ss;
}

function getProofFolder() {
  const folders = DriveApp.getFoldersByName(PROOF_FOLDER_NAME);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(PROOF_FOLDER_NAME);
}

function getOrCreateSheet(def) {
  const ss = getSpreadsheet();
  let sh = ss.getSheetByName(def.name);
  if (!sh) {
    sh = ss.insertSheet(def.name);
    sh.getRange(1, 1, 1, def.headers.length).setValues([def.headers]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, def.headers.length).setFontWeight("bold");
  } else if (sh.getLastColumn() < def.headers.length) {
    // Non-destructively append any newly introduced columns
    const existingHeaders = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    def.headers.forEach(function (h) {
      if (existingHeaders.indexOf(h) === -1) {
        const nextCol = sh.getLastColumn() + 1;
        sh.getRange(1, nextCol).setValue(h).setFontWeight("bold");
      }
    });
  }
  return sh;
}

function readSheetObjects(def) {
  const sh = getOrCreateSheet(def);
  const values = sh.getDataRange().getValues();
  if (values.length <= 1) return [];
  const headers = values[0];
  const out = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (!row[0] && !row[1]) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const h = headers[c];
      const val = row[c];
      if (val instanceof Date) {
        if (h === "checkIn" || h === "checkOut" || val.getFullYear() < 1920) {
          obj[h] = Utilities.formatDate(val, "Asia/Kolkata", "HH:mm");
        } else if (h === "timestamp" || h === "reviewedAt") {
          obj[h] = Utilities.formatDate(val, "Asia/Kolkata", "yyyy-MM-dd HH:mm");
        } else {
          obj[h] = Utilities.formatDate(val, "Asia/Kolkata", "yyyy-MM-dd");
        }
      } else {
        obj[h] = val;
      }
    }
    out.push(obj);
  }
  return out;
}

function findRowIndex(sh, colIndexZeroBased, matchValue) {
  const rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][colIndexZeroBased]) === String(matchValue)) return i + 1; // 1-based sheet row
  }
  return -1;
}

function setCellByHeader(sh, rowNum, headerName, value) {
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const colIdx = headers.indexOf(headerName);
  if (colIdx > -1) {
    sh.getRange(rowNum, colIdx + 1).setValue(value);
  }
}

function readFormStudents() {
  const ss = getSpreadsheet();
  const sheets = ss.getSheets();
  const formSheet = sheets.find(s => /form responses/i.test(s.getName()));
  if (!formSheet) return [];

  const values = formSheet.getDataRange().getValues();
  if (values.length <= 1) return [];

  const headers = values[0].map(h => String(h || "").toLowerCase());
  const findCol = (patterns) => headers.findIndex(h => patterns.some(rx => rx.test(h)));

  const colTime     = findCol([/timestamp/]);
  const colName     = findCol([/full name/, /student name/, /^name/, /name/]);
  const colEmail    = findCol([/email/]);
  const colPhone    = findCol([/phone/, /mobile/, /whatsapp/, /contact/]);
  const colCollege  = findCol([/college/, /institute/]);
  const colStream   = findCol([/stream/, /course/, /class/, /branch/]);
  const colArea     = findCol([/area/, /location/, /address/, /city/, /commute/]);
  const colInterest = findCol([/interest/, /track/, /domain/, /preference/]);

  if (colName === -1) return [];

  const list = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    const name = String(r[colName] || "").trim();
    if (!name) continue;
    const ts = colTime > -1 && r[colTime] instanceof Date
      ? Utilities.formatDate(r[colTime], "Asia/Kolkata", "yyyy-MM-dd")
      : String(r[colTime] || "");

    list.push({
      id: "FORM_" + String(i).padStart(3, "0"),
      name: name,
      email: colEmail > -1 ? String(r[colEmail] || "").trim() : "",
      phone: colPhone > -1 ? String(r[colPhone] || "").trim() : "",
      college: colCollege > -1 ? String(r[colCollege] || "").trim() : "",
      stream: colStream > -1 ? String(r[colStream] || "").trim() : "",
      area: colArea > -1 ? String(r[colArea] || "").trim() : "",
      interest: colInterest > -1 ? String(r[colInterest] || "").trim() : "",
      registeredAt: ts,
      source: "form"
    });
  }
  return list;
}

function buildBootstrapPayload() {
  const authRows = readSheetObjects(SHEETS.STUDENT_AUTH);
  const authMap = {};
  authRows.forEach(a => { authMap[String(a.studentId)] = a; });

  const deletedFormIds = safeJsonParse(PropertiesService.getScriptProperties().getProperty("DELETED_FORM_IDS") || "[]", []);
  const formStudents = readFormStudents()
    .filter(s => deletedFormIds.indexOf(s.id) === -1)
    .map(s => {
      const a = authMap[s.id];
      return {
        ...s,
        passwordHash: a ? String(a.passwordHash || "") : "",
        salt: a ? String(a.salt || "") : ""
      };
    });
  const manualStudents = readSheetObjects(SHEETS.STUDENTS_MANUAL).map(s => {
    const a = authMap[s.id];
    return {
      ...s,
      passwordHash: String(s.passwordHash || (a && a.passwordHash) || ""),
      salt: String(s.salt || (a && a.salt) || ""),
      source: "manual"
    };
  });
  const students = formStudents.concat(manualStudents);

  const groups = readSheetObjects(SHEETS.GROUPS).map(g => ({
    id: g.id,
    name: g.name,
    track: g.track,
    description: g.description,
    memberIds: safeJsonParse(g.memberIdsJson, []),
    createdAt: g.createdAt
  })).reverse();

  const tasks = readSheetObjects(SHEETS.TASKS).reverse();
  const attendance = readSheetObjects(SHEETS.ATTENDANCE).map(a => ({
    ...a,
    durationMins: Number(a.durationMins || 0)
  })).reverse();
  const workLogs = readSheetObjects(SHEETS.WORK_LOGS).reverse();
  const feedbacks = readSheetObjects(SHEETS.FEEDBACK).map(f => ({
    ...f,
    learningScore: Number(f.learningScore || 4),
    needsHelp: String(f.needsHelp).toLowerCase() === "true" || f.needsHelp === true
  })).reverse();
  const notices = readSheetObjects(SHEETS.NOTICES).reverse();

  return { students, groups, tasks, attendance, workLogs, feedbacks, notices };
}

/* ---------------- Action Handlers ---------------- */
function handleCheckIn(p) {
  const sh = getOrCreateSheet(SHEETS.ATTENDANCE);
  const rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][1] === p.studentId && String(rows[i][2]) === String(p.date) && rows[i][6] === "Active") {
      throw new Error("Already checked in today.");
    }
  }
  sh.appendRow([makeId("ATT"), p.studentId, p.date, "'" + String(p.checkIn || ""), "", 0, "Active"]);
}

function handleCheckOutWithFeedback(p) {
  if (p.performCheckout !== false) {
    const attSh = getOrCreateSheet(SHEETS.ATTENDANCE);
    const rows = attSh.getDataRange().getValues();
    for (let i = rows.length - 1; i >= 1; i--) {
      if (rows[i][1] === p.studentId && String(rows[i][2]) === String(p.date) && rows[i][6] === "Active") {
        const startStr = rows[i][3] instanceof Date ? Utilities.formatDate(rows[i][3], "Asia/Kolkata", "HH:mm") : String(rows[i][3]);
        const mins = calcDiffMins(startStr, String(p.checkOut));
        attSh.getRange(i + 1, 5, 1, 3).setValues([["'" + String(p.checkOut || ""), mins, "Completed"]]);
        break;
      }
    }
  }

  const fbSh = getOrCreateSheet(SHEETS.FEEDBACK);
  fbSh.appendRow([
    makeId("FB"),
    p.studentId,
    p.date,
    p.date + " " + p.checkOut,
    p.mood || "Good",
    Number(p.learningScore || 4),
    p.howLearned || "",
    p.challenges || "",
    p.howTackled || "",
    Boolean(p.needsHelp)
  ]);
}

function handleManualAttendance(p) {
  const sh = getOrCreateSheet(SHEETS.ATTENDANCE);
  const status = p.status || (p.checkOut ? "Completed" : "Active");
  const mins = p.checkOut ? calcDiffMins(String(p.checkIn || "09:30"), String(p.checkOut)) : 0;
  if (p.id) {
    const rowNum = findRowIndex(sh, 0, p.id);
    if (rowNum > -1) {
      sh.getRange(rowNum, 4, 1, 4).setValues([[p.checkIn || "", p.checkOut || "", mins, status]]);
      return;
    }
  }
  sh.appendRow([makeId("ATT"), p.studentId, p.date, "'" + String(p.checkIn || "09:30"), p.checkOut ? ("'" + String(p.checkOut)) : "", mins, status]);
}

function handleSubmitWorkLog(p) {
  const uploaded = [];

  // Multi-proof array support (v3)
  if (Array.isArray(p.proofs) && p.proofs.length) {
    p.proofs.forEach(item => {
      if (item.dataUrl && item.dataUrl.indexOf("base64,") > -1) {
        const saved = saveProofToDrive(item.dataUrl, item.name || ("proof_" + Date.now() + ".jpg"));
        uploaded.push({
          type: saved.isImage ? "image" : "link",
          url: saved.url,
          viewUrl: saved.viewUrl,
          name: item.name || "Proof"
        });
      } else if (item.url) {
        uploaded.push({
          type: item.type || "link",
          url: item.url,
          viewUrl: item.viewUrl || item.url,
          name: item.name || "External Proof Link"
        });
      }
    });
  } else if (p.proofDataUrl && p.proofDataUrl.indexOf("base64,") > -1) {
    const saved = saveProofToDrive(p.proofDataUrl, p.proofName || ("proof_" + Date.now() + ".jpg"));
    uploaded.push({
      type: saved.isImage ? "image" : "link",
      url: saved.url,
      viewUrl: saved.viewUrl,
      name: p.proofName || "Proof"
    });
  } else if (p.proofUrl) {
    uploaded.push({
      type: p.proofType || "link",
      url: p.proofUrl,
      viewUrl: p.proofUrl,
      name: p.proofName || "External Proof Link"
    });
  }

  const isShared = Boolean(p.sharedWithGroup && p.groupId);
  let finalProofType = "none";
  let finalProofUrl = "";
  let finalProofViewUrl = "";
  let finalProofName = p.proofName || "";

  if (uploaded.length === 1) {
    finalProofType = (isShared ? "shared_" : "") + uploaded[0].type;
    finalProofUrl = uploaded[0].url;
    finalProofViewUrl = uploaded[0].viewUrl;
    finalProofName = uploaded[0].name;
  } else if (uploaded.length > 1) {
    finalProofType = (isShared ? "shared_" : "") + "multi";
    finalProofUrl = JSON.stringify(uploaded);
    finalProofViewUrl = uploaded[0].viewUrl;
    finalProofName = uploaded.length + " files attached";
  } else if (isShared) {
    finalProofType = "shared_none";
  }

  const sh = getOrCreateSheet(SHEETS.WORK_LOGS);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const record = {
    id: makeId("LOG"),
    studentId: p.studentId,
    groupId: p.groupId || "",
    taskId: p.taskId || "",
    date: p.date,
    timestamp: p.timestamp,
    workDone: p.workDone,
    learned: p.learned,
    outcome: p.outcome,
    proofType: finalProofType,
    proofUrl: finalProofUrl,
    proofName: finalProofName,
    proofViewUrl: finalProofViewUrl,
    reviewStatus: "Pending",
    mentorRemark: "",
    reviewedAt: ""
  };
  sh.appendRow(headers.map(h => record[h] !== undefined ? record[h] : ""));
}

function handleReviewWorkLog(p) {
  const sh = getOrCreateSheet(SHEETS.WORK_LOGS);
  const rowNum = findRowIndex(sh, 0, p.logId);
  if (rowNum === -1) throw new Error("Work log not found");
  setCellByHeader(sh, rowNum, "reviewStatus", p.reviewStatus || "Approved");
  setCellByHeader(sh, rowNum, "mentorRemark", p.mentorRemark || "");
  setCellByHeader(sh, rowNum, "reviewedAt", p.reviewedAt || "");
}

function handleCreateGroup(p) {
  const sh = getOrCreateSheet(SHEETS.GROUPS);
  sh.appendRow([
    makeId("GRP"),
    p.name,
    p.track || "General OJT",
    p.description || "",
    JSON.stringify(p.memberIds || []),
    p.createdAt
  ]);
}

function handleUpdateGroup(p) {
  const sh = getOrCreateSheet(SHEETS.GROUPS);
  const rowNum = findRowIndex(sh, 0, p.groupId);
  if (rowNum === -1) throw new Error("Group not found");
  if (p.name !== undefined) sh.getRange(rowNum, 2).setValue(p.name);
  if (p.track !== undefined) sh.getRange(rowNum, 3).setValue(p.track);
  if (p.description !== undefined) sh.getRange(rowNum, 4).setValue(p.description);
  if (p.memberIds !== undefined) sh.getRange(rowNum, 5).setValue(JSON.stringify(p.memberIds || []));
}

function handleUpdateGroupMembers(p) {
  const sh = getOrCreateSheet(SHEETS.GROUPS);
  const rowNum = findRowIndex(sh, 0, p.groupId);
  if (rowNum === -1) throw new Error("Group not found");
  sh.getRange(rowNum, 5).setValue(JSON.stringify(p.memberIds || []));
}

function handleDeleteGroup(p) {
  const sh = getOrCreateSheet(SHEETS.GROUPS);
  const rowNum = findRowIndex(sh, 0, p.groupId);
  if (rowNum > -1) sh.deleteRow(rowNum);
}

function handleAssignTask(p) {
  const sh = getOrCreateSheet(SHEETS.TASKS);
  sh.appendRow([
    makeId("TSK"),
    p.groupId,
    p.title,
    p.description || "",
    p.priority || "Normal",
    p.dueDate || p.createdAt,
    "Pending",
    p.createdAt
  ]);
}

function handleUpdateTask(p) {
  const sh = getOrCreateSheet(SHEETS.TASKS);
  const rowNum = findRowIndex(sh, 0, p.taskId);
  if (rowNum === -1) throw new Error("Task not found");
  if (p.title !== undefined) sh.getRange(rowNum, 3).setValue(p.title);
  if (p.description !== undefined) sh.getRange(rowNum, 4).setValue(p.description);
  if (p.priority !== undefined) sh.getRange(rowNum, 5).setValue(p.priority);
  if (p.dueDate !== undefined) sh.getRange(rowNum, 6).setValue(p.dueDate);
  if (p.status !== undefined) sh.getRange(rowNum, 7).setValue(p.status);
}

function handleUpdateTaskStatus(p) {
  const sh = getOrCreateSheet(SHEETS.TASKS);
  const rowNum = findRowIndex(sh, 0, p.taskId);
  if (rowNum === -1) throw new Error("Task not found");
  sh.getRange(rowNum, 7).setValue(p.status);
}

function handleDeleteTask(p) {
  const sh = getOrCreateSheet(SHEETS.TASKS);
  const rowNum = findRowIndex(sh, 0, p.taskId);
  if (rowNum > -1) sh.deleteRow(rowNum);
}

function handleAddStudent(p) {
  const sh = getOrCreateSheet(SHEETS.STUDENTS_MANUAL);
  const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const record = {
    id: p.id || makeId("STU"),
    name: p.name,
    email: p.email || "",
    phone: p.phone || "",
    college: p.college || "",
    stream: p.stream || "",
    area: p.area || "",
    interest: p.interest || "",
    registeredAt: p.registeredAt,
    passwordHash: p.passwordHash || "",
    salt: p.salt || ""
  };
  sh.appendRow(headers.map(h => record[h] !== undefined ? record[h] : ""));
}

function handleUpdateStudent(p) {
  const sh = getOrCreateSheet(SHEETS.STUDENTS_MANUAL);
  const rowNum = findRowIndex(sh, 0, p.studentId);
  if (rowNum === -1) throw new Error("Only manually added students can be edited directly here.");
  ["name", "email", "phone", "college", "stream", "area", "interest"].forEach(k => {
    if (p[k] !== undefined) setCellByHeader(sh, rowNum, k, p[k]);
  });
}

function deleteRowsByCol(def, colIdxZeroBased, matchVal) {
  const sh = getOrCreateSheet(def);
  const rows = sh.getDataRange().getValues();
  for (let i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][colIdxZeroBased]) === String(matchVal)) {
      sh.deleteRow(i + 1);
    }
  }
}

function handleDeleteStudent(p) {
  const sid = String(p.studentId || "");
  if (!sid) throw new Error("Missing studentId");

  // 1. Delete from Students_Manual
  deleteRowsByCol(SHEETS.STUDENTS_MANUAL, 0, sid);
  // 2. Delete login credentials from Student_Auth
  deleteRowsByCol(SHEETS.STUDENT_AUTH, 0, sid);

  // 3. If it was a Google Form student, remember it so it stays hidden
  if (sid.indexOf("FORM_") === 0) {
    const props = PropertiesService.getScriptProperties();
    const list = safeJsonParse(props.getProperty("DELETED_FORM_IDS") || "[]", []);
    if (list.indexOf(sid) === -1) {
      list.push(sid);
      props.setProperty("DELETED_FORM_IDS", JSON.stringify(list));
    }
  }

  // 4. Remove student from all Groups
  const grpSh = getOrCreateSheet(SHEETS.GROUPS);
  const gRows = grpSh.getDataRange().getValues();
  for (let i = 1; i < gRows.length; i++) {
    const members = safeJsonParse(gRows[i][4], []);
    const filtered = members.filter(id => String(id) !== sid);
    if (filtered.length !== members.length) {
      grpSh.getRange(i + 1, 5).setValue(JSON.stringify(filtered));
    }
  }

  // 5. Wipe their attendance, work logs, and feedback (default: true)
  if (p.wipeData !== false) {
    deleteRowsByCol(SHEETS.ATTENDANCE, 1, sid);
    deleteRowsByCol(SHEETS.WORK_LOGS, 1, sid);
    deleteRowsByCol(SHEETS.FEEDBACK, 1, sid);
  }
}

function handleSetStudentPassword(p) {
  const sh = getOrCreateSheet(SHEETS.STUDENT_AUTH);
  const rowNum = findRowIndex(sh, 0, p.studentId);
  const now = Utilities.formatDate(new Date(), "Asia/Kolkata", "yyyy-MM-dd HH:mm");
  if (rowNum > -1) {
    sh.getRange(rowNum, 2, 1, 5).setValues([[p.email || "", p.phone || "", p.passwordHash || "", p.salt || "", now]]);
  } else {
    sh.appendRow([p.studentId, p.email || "", p.phone || "", p.passwordHash || "", p.salt || "", now]);
  }
  const manualSh = getOrCreateSheet(SHEETS.STUDENTS_MANUAL);
  const mRow = findRowIndex(manualSh, 0, p.studentId);
  if (mRow > -1) {
    setCellByHeader(manualSh, mRow, "passwordHash", p.passwordHash || "");
    setCellByHeader(manualSh, mRow, "salt", p.salt || "");
  }
}

function handleCreateNotice(p) {
  const sh = getOrCreateSheet(SHEETS.NOTICES);
  sh.appendRow([makeId("NTC"), p.title, p.body || "", p.priority || "Normal", p.author || "Admin", p.createdAt]);
}

function handleDeleteNotice(p) {
  const sh = getOrCreateSheet(SHEETS.NOTICES);
  const rowNum = findRowIndex(sh, 0, p.noticeId);
  if (rowNum > -1) sh.deleteRow(rowNum);
}

/* ---------------- Drive Upload & Utilities ---------------- */
function saveProofToDrive(dataUrl, fileName) {
  const parts = dataUrl.split("base64,");
  const mimeMatch = parts[0].match(/data:(.*?);/);
  const mimeType = mimeMatch ? mimeMatch[1] : "image/jpeg";
  const bytes = Utilities.base64Decode(parts[1]);
  const blob = Utilities.newBlob(bytes, mimeType, fileName);

  const folder = getProofFolder();
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const fileId = file.getId();
  const isImage = mimeType.indexOf("image/") === 0;
  return {
    fileId: fileId,
    isImage: isImage,
    url: isImage ? ("https://drive.google.com/thumbnail?id=" + fileId + "&sz=w1200") : file.getUrl(),
    viewUrl: file.getUrl()
  };
}

function calcDiffMins(startHHMM, endHHMM) {
  const s = startHHMM.split(":").map(Number);
  const e = endHHMM.split(":").map(Number);
  if (s.length < 2 || e.length < 2) return 0;
  let diff = (e[0] * 60 + e[1]) - (s[0] * 60 + s[1]);
  if (diff < 0) diff += 1440;
  return Math.max(1, diff);
}

function makeId(prefix) {
  return prefix + "_" + Utilities.getUuid().slice(0, 8);
}

function safeJsonParse(str, fallback) {
  try { return JSON.parse(str); } catch (_) { return fallback; }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
