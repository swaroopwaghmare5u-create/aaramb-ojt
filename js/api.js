import { getConfig } from "./config.js";

const DB_KEY = "ojt_platform_local_db_v1";
const EXTRAS_KEY = "ojt_admin_extras_v1";
const CACHE_KEY = "ojt_live_cache_v1";

export function normalizeTimeStr(val) {
  const s = String(val ?? "").trim();
  if (!s) return "";
  // Google Sheets converts HH:mm to epoch Date 1899-12-30
  if (/^1899-|^1900-/.test(s)) return "";
  const m = s.match(/(\d{1,2}):(\d{2})/);
  if (m) return `${String(Number(m[1])).padStart(2, "0")}:${m[2]}`;
  return s;
}

export function readCachedDB() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveCachedDB(db) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(db)); } catch {}
}

function todayStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function yesterdayStr() {
  const now = new Date(Date.now() - 86400000);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/* ---------------- Password Hashing (Web Crypto SHA-256 + fallback) ---------------- */
export function makeSalt() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export async function hashPassword(password, salt) {
  const input = `${salt}:${String(password || "")}`;
  try {
    if (window.crypto && window.crypto.subtle) {
      const buf = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
    }
  } catch {
    // Fallback below for restricted contexts
  }
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

/* ---------------- Local Overlay (keeps v2 features working before Code.gs redeploy) ---------------- */
function readExtras() {
  try {
    const raw = JSON.parse(localStorage.getItem(EXTRAS_KEY) || "{}");
    return {
      authByKey: raw.authByKey || {},       // email/phone/id -> { studentId, passwordHash, salt }
      logReviews: raw.logReviews || {},     // logId -> { reviewStatus, mentorRemark, reviewedAt }
      notices: Array.isArray(raw.notices) ? raw.notices : [],
      manualAttendance: Array.isArray(raw.manualAttendance) ? raw.manualAttendance : [],
      attendanceOverrides: raw.attendanceOverrides || {},
      groupEdits: raw.groupEdits || {},
      deletedGroupIds: Array.isArray(raw.deletedGroupIds) ? raw.deletedGroupIds : [],
      taskEdits: raw.taskEdits || {},
      deletedTaskIds: Array.isArray(raw.deletedTaskIds) ? raw.deletedTaskIds : [],
      studentEdits: raw.studentEdits || {},
      deletedStudentIds: Array.isArray(raw.deletedStudentIds) ? raw.deletedStudentIds : []
    };
  } catch {
    return {
      authByKey: {}, logReviews: {}, notices: [], manualAttendance: [],
      attendanceOverrides: {}, groupEdits: {}, deletedGroupIds: [],
      taskEdits: {}, deletedTaskIds: [], studentEdits: {}, deletedStudentIds: []
    };
  }
}

function writeExtras(ex) {
  try { localStorage.setItem(EXTRAS_KEY, JSON.stringify(ex)); } catch {}
}

export function saveLocalAuthRecord({ studentId, email, phone, passwordHash, salt }) {
  const ex = readExtras();
  const rec = { studentId: String(studentId ?? ""), passwordHash, salt };
  const em = String(email ?? "").trim().toLowerCase();
  const ph = String(phone ?? "").replace(/\D/g, "");
  if (rec.studentId) ex.authByKey[`id:${rec.studentId}`] = rec;
  if (em) ex.authByKey[`em:${em}`] = rec;
  if (ph) ex.authByKey[`ph:${ph}`] = rec;
  writeExtras(ex);
}

export function getLocalAuthRecord(student) {
  const ex = readExtras();
  const sid = String(student?.id ?? "");
  const em = String(student?.email ?? "").trim().toLowerCase();
  const ph = String(student?.phone ?? "").replace(/\D/g, "");
  if (sid && ex.authByKey[`id:${sid}`]) return ex.authByKey[`id:${sid}`];
  if (em && ex.authByKey[`em:${em}`]) return ex.authByKey[`em:${em}`];
  if (ph && ex.authByKey[`ph:${ph}`]) return ex.authByKey[`ph:${ph}`];
  return null;
}

function applyOverlays(db) {
  const ex = readExtras();
  const students = (db.students || [])
    .map(s => ({
      ...s,
      id: String(s.id ?? ""),
      name: String(s.name ?? ""),
      email: String(s.email ?? ""),
      phone: String(s.phone ?? ""),
      college: String(s.college ?? ""),
      stream: String(s.stream ?? ""),
      area: String(s.area ?? ""),
      interest: String(s.interest ?? ""),
      registeredAt: String(s.registeredAt ?? "")
    }))
    .filter(s => !ex.deletedStudentIds.includes(s.id))
    .map(s => {
      const edit = ex.studentEdits[s.id] || {};
      const localAuth = getLocalAuthRecord(s);
      return {
        ...s,
        ...edit,
        passwordHash: String(s.passwordHash || localAuth?.passwordHash || ""),
        salt: String(s.salt || localAuth?.salt || "")
      };
    });

  const groups = (db.groups || [])
    .filter(g => !ex.deletedGroupIds.includes(g.id))
    .map(g => ({ ...g, ...(ex.groupEdits[g.id] || {}) }));

  const tasks = (db.tasks || [])
    .filter(t => !ex.deletedTaskIds.includes(t.id))
    .map(t => ({ ...t, ...(ex.taskEdits[t.id] || {}) }));

  const baseAtt = (db.attendance || []).map(a => ({
    ...a,
    id: String(a.id ?? ""),
    studentId: String(a.studentId ?? ""),
    date: String(a.date ?? ""),
    checkIn: normalizeTimeStr(a.checkIn),
    checkOut: normalizeTimeStr(a.checkOut),
    status: String(a.status ?? ""),
    ...(ex.attendanceOverrides[a.id] || {})
  }));
  const baseAttIds = new Set(baseAtt.map(a => a.id));
  const attendance = [...ex.manualAttendance.filter(a => !baseAttIds.has(a.id)), ...baseAtt];

  const workLogs = (db.workLogs || []).map(l => ({
    reviewStatus: l.reviewStatus || "Pending",
    mentorRemark: l.mentorRemark || "",
    reviewedAt: l.reviewedAt || "",
    ...l,
    id: String(l.id ?? ""),
    studentId: String(l.studentId ?? ""),
    proofUrl: String(l.proofUrl ?? ""),
    proofName: String(l.proofName ?? ""),
    ...(ex.logReviews[l.id] || {})
  }));

  const remoteNotices = Array.isArray(db.notices) ? db.notices : [];
  const remoteNoticeIds = new Set(remoteNotices.map(n => n.id));
  const notices = [...ex.notices.filter(n => !remoteNoticeIds.has(n.id)), ...remoteNotices];

  return {
    students,
    groups,
    tasks,
    attendance,
    workLogs,
    feedbacks: db.feedbacks || [],
    notices
  };
}

/* ---------------- Seed Data (Local Demo Mode only) ---------------- */
export function createSeedData() {
  const yest = yesterdayStr();
  const today = todayStr();

  return {
    students: [
      { id: "STU_01", name: "Aarav Patil", email: "aarav.patil@example.com", phone: "9820112233", college: "CHM College, Ulhasnagar", stream: "TYBA Political Science", area: "Kalyan West", interest: "IT & Automation", registeredAt: "2026-12-10", source: "demo" },
      { id: "STU_02", name: "Sneha Deshmukh", email: "sneha.d@example.com", phone: "9820445566", college: "Birla College, Kalyan", stream: "TYBCom", area: "Dombivli East", interest: "Community Outreach", registeredAt: "2026-12-10", source: "demo" },
      { id: "STU_03", name: "Rohan Jadhav", email: "rohan.j@example.com", phone: "9819778899", college: "CHM College, Ulhasnagar", stream: "TYBSc IT", area: "Ambivli", interest: "IT Lab Support", registeredAt: "2026-12-11", source: "demo" },
      { id: "STU_04", name: "Priya Kulkarni", email: "priya.k@example.com", phone: "9833221144", college: "Model College, Dombivli", stream: "TYBMS", area: "Thane", interest: "Placement Coordination", registeredAt: "2026-12-11", source: "demo" }
    ],
    groups: [
      {
        id: "GRP_01",
        name: "IT Lab & Digital Systems",
        track: "Tech & Automation",
        description: "Manage computer lab batches, MS-CIT practice modules, and student attendance digitization.",
        memberIds: ["STU_01", "STU_03"],
        createdAt: yest
      },
      {
        id: "GRP_02",
        name: "Aaramb Outreach & Placement",
        track: "Mobilisation & HR",
        description: "Coordinate college outreach across Kalyan-Thane & Kalyan-Kasara belts and track employer follow-ups.",
        memberIds: ["STU_02", "STU_04"],
        createdAt: yest
      }
    ],
    tasks: [
      { id: "TSK_01", groupId: "GRP_01", title: "Audit 15 Lab PCs & Configure Shared Drive", description: "Verify Google Drive sync, label PC-01 to PC-15.", priority: "High", dueDate: today, status: "In Progress", createdAt: yest },
      { id: "TSK_02", groupId: "GRP_01", title: "Create Student Typing Benchmark Sheet", description: "Build attendance + WPM tracking sheet.", priority: "Normal", dueDate: today, status: "Completed", createdAt: yest },
      { id: "TSK_03", groupId: "GRP_02", title: "Call 25 Registered TY Students for Orientation", description: "Confirm attendance and log commute preferences.", priority: "High", dueDate: today, status: "In Progress", createdAt: yest }
    ],
    attendance: [
      { id: "ATT_01", studentId: "STU_01", date: yest, checkIn: "09:32", checkOut: "13:15", durationMins: 223, status: "Completed" },
      { id: "ATT_02", studentId: "STU_02", date: yest, checkIn: "09:40", checkOut: "13:10", durationMins: 210, status: "Completed" },
      { id: "ATT_03", studentId: "STU_01", date: today, checkIn: "09:30", checkOut: "", durationMins: 0, status: "Active" }
    ],
    workLogs: [
      {
        id: "LOG_01", studentId: "STU_01", groupId: "GRP_01", taskId: "TSK_02",
        date: yest, timestamp: `${yest} 12:40`,
        workDone: "Designed the Batch-1 typing speed & attendance tracker with automated totals.",
        learned: "Learned ARRAYFORMULA and data validation dropdowns.",
        outcome: "Reduced daily attendance entry time to under 3 minutes.",
        proofType: "link", proofUrl: "https://sheets.google.com/", proofName: "Batch1_Typing_Tracker_Sheet",
        reviewStatus: "Approved", mentorRemark: "Clean layout, great automation!", reviewedAt: yest
      }
    ],
    feedbacks: [
      {
        id: "FB_01", studentId: "STU_01", date: yest, timestamp: `${yest} 13:15`,
        mood: "Energized", learningScore: 5,
        howLearned: "Hands-on troubleshooting directly in the lab.",
        challenges: "Two PCs were slow because of background updates.",
        howTackled: "Paused Windows updates during lab hours.",
        needsHelp: false
      }
    ],
    notices: [
      {
        id: "NTC_01",
        title: "Daily Work Proof Submission Reminder",
        body: "Please attach a clear photo, screenshot, or Google Drive link with every daily work log before checking out.",
        priority: "High",
        author: "Coordinator",
        createdAt: today
      }
    ]
  };
}

function readLocalDB() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) {
      const seed = createSeedData();
      localStorage.setItem(DB_KEY, JSON.stringify(seed));
      return applyOverlays(seed);
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.notices)) parsed.notices = [];
    return applyOverlays(parsed);
  } catch {
    const seed = createSeedData();
    localStorage.setItem(DB_KEY, JSON.stringify(seed));
    return applyOverlays(seed);
  }
}

function writeLocalDB(db) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    throw new Error("Local storage is nearly full. Use live Google Drive sync for unlimited proof storage.");
  }
}

export function resetLocalDemoDB() {
  const seed = createSeedData();
  localStorage.setItem(DB_KEY, JSON.stringify(seed));
  localStorage.removeItem(EXTRAS_KEY);
  return seed;
}

export function isLiveMode() {
  const { gasWebAppUrl } = getConfig();
  return Boolean(gasWebAppUrl && gasWebAppUrl.trim().startsWith("https://script.google.com/"));
}

/* Tracks whether the deployed Apps Script supports v2 actions yet */
export let backendVersionInfo = { v2Supported: null, folderUrl: "", sheetUrl: "", sheetName: "", folderName: "" };

/**
 * CORS-safe request wrapper for Google Apps Script Web Apps.
 * Uses text/plain Content-Type to prevent preflight OPTIONS failures.
 */
async function callGAS(action, payload = {}) {
  const { gasWebAppUrl } = getConfig();
  if (!gasWebAppUrl) throw new Error("Google Apps Script URL not configured.");

  if (action === "bootstrap" || action === "ping") {
    const url = `${gasWebAppUrl}${gasWebAppUrl.includes("?") ? "&" : "?"}action=${encodeURIComponent(action)}&_t=${Date.now()}`;
    const res = await fetch(url, { method: "GET", redirect: "follow" });
    if (!res.ok) throw new Error(`Server error (${res.status})`);
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Sync failed");
    return action === "ping" ? data : data.data;
  }

  const res = await fetch(gasWebAppUrl, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, payload })
  });
  if (!res.ok) throw new Error(`Server error (${res.status})`);
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || "Action failed");
  return data.data;
}

function isUnknownActionError(err) {
  return Boolean(err && /unknown (post|get) action/i.test(String(err.message || "")));
}

export function parseProofs(log) {
  if (Array.isArray(log?.proofs) && log.proofs.length) return log.proofs;
  const raw = String(log?.proofUrl ?? "").trim();
  if (!raw) return [];
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter(x => x && x.url);
    } catch {}
  }
  return [{
    type: String(log?.proofType || "link").replace(/^shared_/, ""),
    url: raw,
    viewUrl: String(log?.proofViewUrl || raw),
    name: String(log?.proofName || "Work Proof")
  }];
}

export function isSharedGroupLog(log) {
  const pt = String(log?.proofType || "");
  return Boolean(log?.sharedWithGroup || pt.startsWith("shared_"));
}

export function nowTimeHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function calcDiffMinutes(hhmmStart, hhmmEnd) {
  if (!hhmmStart || !hhmmEnd) return 0;
  const [sh, sm] = String(hhmmStart).split(":").map(Number);
  const [eh, em] = String(hhmmEnd).split(":").map(Number);
  let diff = (eh * 60 + em) - (sh * 60 + sm);
  if (diff < 0) diff += 1440;
  return Math.max(1, diff);
}

/* Helper to try a v2 live action, falling back gracefully to local overlay if older Code.gs is deployed */
async function callV2WithFallback(action, payload, localApplyFn) {
  if (isLiveMode()) {
    try {
      const db = await callGAS(action, payload);
      backendVersionInfo.v2Supported = true;
      return applyOverlays(db);
    } catch (err) {
      if (!isUnknownActionError(err)) throw err;
      backendVersionInfo.v2Supported = false;
      localApplyFn();
      const fresh = await callGAS("bootstrap");
      return applyOverlays(fresh);
    }
  }
  localApplyFn();
  return readLocalDB();
}

/**
 * Unified API methods — automatically route to Live Google Apps Script OR Local Demo DB.
 */
export const API = {
  async pingDrive() {
    if (!isLiveMode()) return { ok: false, offline: true, message: "Running in Demo Mode (local storage)." };
    try {
      const info = await callGAS("ping");
      backendVersionInfo = {
        v2Supported: true,
        folderUrl: info.folderUrl || "",
        sheetUrl: info.sheetUrl || "",
        sheetName: info.sheetName || "",
        folderName: info.folderName || "OJT_Work_Proofs"
      };
      return { ok: true, ...backendVersionInfo };
    } catch (err) {
      if (isUnknownActionError(err)) {
        backendVersionInfo.v2Supported = false;
        return {
          ok: true,
          legacyV1: true,
          folderName: "OJT_Work_Proofs",
          message: "Connected to live Google Sheets & Drive (Code.gs v1). Re-deploy updated backend/Code.gs to unlock Drive folder link & full cross-device sync for v2 features."
        };
      }
      return { ok: false, message: err.message || "Could not reach Apps Script URL." };
    }
  },

  async bootstrap() {
    if (isLiveMode()) {
      const db = applyOverlays(await callGAS("bootstrap"));
      saveCachedDB(db);
      return db;
    }
    return readLocalDB();
  },

  async checkIn(studentId) {
    const date = todayStr();
    const time = nowTimeHHMM();
    if (isLiveMode()) {
      return applyOverlays(await callGAS("checkIn", { studentId, date, checkIn: time }));
    }
    const db = readLocalDB();
    const existing = db.attendance.find(a => a.studentId === studentId && a.date === date && a.status === "Active");
    if (existing) throw new Error("Already checked in for today.");
    db.attendance.unshift({ id: uid("ATT"), studentId, date, checkIn: time, checkOut: "", durationMins: 0, status: "Active" });
    writeLocalDB(db);
    return applyOverlays(db);
  },

  async checkOutWithFeedback(payload) {
    const date = todayStr();
    const time = nowTimeHHMM();
    if (isLiveMode()) {
      return applyOverlays(await callGAS("checkOutWithFeedback", { ...payload, date, checkOut: time }));
    }
    const db = readLocalDB();
    if (payload.performCheckout !== false) {
      const active = db.attendance.find(a => a.studentId === payload.studentId && a.date === date && a.status === "Active");
      if (active) {
        active.checkOut = time;
        active.durationMins = calcDiffMinutes(active.checkIn, time);
        active.status = "Completed";
      }
    }
    db.feedbacks.unshift({
      id: uid("FB"),
      studentId: payload.studentId,
      date,
      timestamp: `${date} ${time}`,
      mood: payload.mood,
      learningScore: Number(payload.learningScore || 5),
      howLearned: payload.howLearned,
      challenges: payload.challenges,
      howTackled: payload.howTackled,
      needsHelp: Boolean(payload.needsHelp)
    });
    writeLocalDB(db);
    return applyOverlays(db);
  },

  async manualAttendance(payload) {
    const mins = payload.checkOut ? calcDiffMinutes(payload.checkIn || "09:30", payload.checkOut) : 0;
    const status = payload.status || (payload.checkOut ? "Completed" : "Active");
    const rec = {
      id: payload.id || uid("ATT"),
      studentId: payload.studentId,
      date: payload.date || todayStr(),
      checkIn: payload.checkIn || "09:30",
      checkOut: payload.checkOut || "",
      durationMins: mins,
      status
    };
    return callV2WithFallback("manualAttendance", rec, () => {
      const ex = readExtras();
      if (payload.id) {
        ex.attendanceOverrides[payload.id] = { checkIn: rec.checkIn, checkOut: rec.checkOut, durationMins: mins, status };
      } else {
        ex.manualAttendance.unshift(rec);
      }
      writeExtras(ex);
    });
  },

  async uploadFileToDrive(fileObj) {
    if (isLiveMode()) {
      const res = await fetch(getConfig().gasWebAppUrl, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "uploadProofOnly", payload: fileObj })
      });
      if (!res.ok) throw new Error(`Upload failed (${res.status})`);
      const data = await res.json();
      if (data.ok && data.file) return data.file;
      if (isUnknownActionError(new Error(data.error || ""))) {
        return { type: fileObj.type || "image", url: fileObj.dataUrl, viewUrl: fileObj.dataUrl, name: fileObj.name || "Proof", needsV3: true };
      }
      throw new Error(data.error || "Upload failed");
    }
    return { type: fileObj.type || "image", url: fileObj.dataUrl, viewUrl: fileObj.dataUrl, name: fileObj.name || "Proof" };
  },

  async submitWorkLog(payload) {
    const date = todayStr();
    const time = nowTimeHHMM();
    const rawProofs = Array.isArray(payload.proofs) ? payload.proofs : [];
    const isShared = Boolean(payload.sharedWithGroup && payload.groupId);

    if (isLiveMode()) {
      // Single file / link fast path (100% compatible with both v2 & v3 Code.gs)
      if (rawProofs.length <= 1) {
        const one = rawProofs[0];
        const send = {
          ...payload,
          date,
          timestamp: `${date} ${time}`,
          proofType: one ? `${isShared ? "shared_" : ""}${one.type || "link"}` : (isShared ? "shared_none" : (payload.proofType || "none")),
          proofDataUrl: one?.dataUrl || payload.proofDataUrl || "",
          proofUrl: one?.url || payload.proofUrl || "",
          proofName: one?.name || payload.proofName || "",
          sharedWithGroup: isShared
        };
        return applyOverlays(await callGAS("submitWorkLog", send));
      }

      // Multi-file path: try v3 uploadProofOnly per file in parallel, then store 1 clean Work_Logs row
      const uploaded = [];
      let v3Ok = true;
      for (const item of rawProofs) {
        if (item.url && !item.dataUrl) {
          uploaded.push({ type: item.type || "link", url: item.url, viewUrl: item.viewUrl || item.url, name: item.name || "External Link" });
          continue;
        }
        try {
          const saved = await this.uploadFileToDrive(item);
          if (saved.needsV3) { v3Ok = false; break; }
          uploaded.push(saved);
        } catch {
          v3Ok = false;
          break;
        }
      }

      if (v3Ok) {
        return applyOverlays(await callGAS("submitWorkLog", {
          ...payload,
          date,
          timestamp: `${date} ${time}`,
          proofType: `${isShared ? "shared_" : ""}multi`,
          proofUrl: JSON.stringify(uploaded),
          proofName: `${uploaded.length} files attached`,
          proofs: uploaded,
          sharedWithGroup: isShared
        }));
      }

      // Fallback for deployed v2 Code.gs: upload all files via submitWorkLog so zero files are ever lost!
      let lastDb = null;
      for (let i = 0; i < rawProofs.length; i++) {
        const item = rawProofs[i];
        lastDb = await callGAS("submitWorkLog", {
          ...payload,
          workDone: i === 0 ? payload.workDone : `${payload.workDone} (Attachment ${i + 1}/${rawProofs.length})`,
          date,
          timestamp: `${date} ${time}`,
          proofType: `${isShared ? "shared_" : ""}${item.type || "link"}`,
          proofDataUrl: item.dataUrl || "",
          proofUrl: item.url || "",
          proofName: item.name || `Attachment ${i + 1}`,
          sharedWithGroup: isShared
        });
      }
      return applyOverlays(lastDb);
    }

    const db = readLocalDB();
    const proofs = rawProofs.map(x => ({
      type: x.type || "image",
      url: x.dataUrl || x.url || "",
      viewUrl: x.viewUrl || x.url || "",
      name: x.name || "Attachment"
    }));
    const legacySingle = proofs.length === 1 ? proofs[0] : null;
    db.workLogs.unshift({
      id: uid("LOG"),
      studentId: payload.studentId,
      groupId: payload.groupId || "",
      taskId: payload.taskId || "",
      date,
      timestamp: `${date} ${time}`,
      workDone: payload.workDone,
      learned: payload.learned,
      outcome: payload.outcome,
      sharedWithGroup: isShared,
      proofType: proofs.length > 1
        ? `${isShared ? "shared_" : ""}multi`
        : legacySingle
          ? `${isShared ? "shared_" : ""}${legacySingle.type}`
          : (isShared ? "shared_none" : (payload.proofType || "none")),
      proofUrl: proofs.length > 1 ? JSON.stringify(proofs) : (legacySingle?.url || payload.proofDataUrl || payload.proofUrl || ""),
      proofName: proofs.length > 1 ? `${proofs.length} files attached` : (legacySingle?.name || payload.proofName || ""),
      proofs,
      reviewStatus: "Pending",
      mentorRemark: "",
      reviewedAt: ""
    });
    writeLocalDB(db);
    return applyOverlays(db);
  },

  async reviewWorkLog(logId, reviewStatus, mentorRemark) {
    const reviewedAt = todayStr();
    return callV2WithFallback(
      "reviewWorkLog",
      { logId, reviewStatus, mentorRemark, reviewedAt },
      () => {
        const ex = readExtras();
        ex.logReviews[logId] = { reviewStatus, mentorRemark, reviewedAt };
        writeExtras(ex);
      }
    );
  },

  async createGroup(payload) {
    const date = todayStr();
    if (isLiveMode()) {
      return applyOverlays(await callGAS("createGroup", { ...payload, createdAt: date }));
    }
    const db = readLocalDB();
    db.groups.unshift({
      id: uid("GRP"),
      name: payload.name,
      track: payload.track || "General OJT",
      description: payload.description || "",
      memberIds: payload.memberIds || [],
      createdAt: date
    });
    writeLocalDB(db);
    return applyOverlays(db);
  },

  async updateGroup(groupId, payload) {
    return callV2WithFallback("updateGroup", { groupId, ...payload }, () => {
      const ex = readExtras();
      ex.groupEdits[groupId] = { ...(ex.groupEdits[groupId] || {}), ...payload };
      writeExtras(ex);
    });
  },

  async updateGroupMembers(groupId, memberIds) {
    if (isLiveMode()) {
      return applyOverlays(await callGAS("updateGroupMembers", { groupId, memberIds }));
    }
    const db = readLocalDB();
    const grp = db.groups.find(g => g.id === groupId);
    if (!grp) throw new Error("Group not found");
    grp.memberIds = memberIds;
    writeLocalDB(db);
    return applyOverlays(db);
  },

  async deleteGroup(groupId) {
    return callV2WithFallback("deleteGroup", { groupId }, () => {
      const ex = readExtras();
      if (!ex.deletedGroupIds.includes(groupId)) ex.deletedGroupIds.push(groupId);
      writeExtras(ex);
    });
  },

  async assignTask(payload) {
    const date = todayStr();
    if (isLiveMode()) {
      return applyOverlays(await callGAS("assignTask", { ...payload, createdAt: date }));
    }
    const db = readLocalDB();
    db.tasks.unshift({
      id: uid("TSK"),
      groupId: payload.groupId,
      title: payload.title,
      description: payload.description || "",
      priority: payload.priority || "Normal",
      dueDate: payload.dueDate || date,
      status: "Pending",
      createdAt: date
    });
    writeLocalDB(db);
    return applyOverlays(db);
  },

  async updateTask(taskId, payload) {
    return callV2WithFallback("updateTask", { taskId, ...payload }, () => {
      const ex = readExtras();
      ex.taskEdits[taskId] = { ...(ex.taskEdits[taskId] || {}), ...payload };
      writeExtras(ex);
    });
  },

  async updateTaskStatus(taskId, status) {
    if (isLiveMode()) {
      return applyOverlays(await callGAS("updateTaskStatus", { taskId, status }));
    }
    const db = readLocalDB();
    const t = db.tasks.find(x => x.id === taskId);
    if (!t) throw new Error("Task not found");
    t.status = status;
    writeLocalDB(db);
    return applyOverlays(db);
  },

  async deleteTask(taskId) {
    return callV2WithFallback("deleteTask", { taskId }, () => {
      const ex = readExtras();
      if (!ex.deletedTaskIds.includes(taskId)) ex.deletedTaskIds.push(taskId);
      writeExtras(ex);
    });
  },

  async addManualStudent(payload) {
    const date = todayStr();
    const salt = payload.salt || (payload.password ? makeSalt() : "");
    const passwordHash = payload.passwordHash || (payload.password ? await hashPassword(payload.password, salt) : "");
    const studentId = payload.id || uid("STU");
    const clean = {
      id: studentId,
      name: payload.name,
      email: payload.email || "",
      phone: payload.phone || "",
      college: payload.college || "",
      stream: payload.stream || "",
      area: payload.area || "",
      interest: payload.interest || "",
      registeredAt: date,
      passwordHash,
      salt
    };

    if (passwordHash) {
      saveLocalAuthRecord({ studentId, email: clean.email, phone: clean.phone, passwordHash, salt });
    }

    if (isLiveMode()) {
      const db = await callGAS("addStudent", clean);
      // Also attach credentials keyed by email/phone in case deployed v1 Code.gs generated a different ID
      const merged = applyOverlays(db);
      const created = merged.students.find(
        s =>
          (clean.email && String(s.email ?? "").trim().toLowerCase() === clean.email.trim().toLowerCase()) ||
          (clean.phone && String(s.phone ?? "").replace(/\D/g, "") === clean.phone.replace(/\D/g, "")) ||
          String(s.name ?? "").trim().toLowerCase() === clean.name.trim().toLowerCase()
      );
      if (created && passwordHash) {
        saveLocalAuthRecord({ studentId: created.id, email: created.email, phone: created.phone, passwordHash, salt });
      }
      return { db: applyOverlays(db), createdStudent: created || clean };
    }

    const db = readLocalDB();
    db.students.push({ ...clean, source: "manual" });
    writeLocalDB(db);
    return { db: applyOverlays(db), createdStudent: clean };
  },

  async updateStudent(studentId, payload) {
    return callV2WithFallback("updateStudent", { studentId, ...payload }, () => {
      const ex = readExtras();
      ex.studentEdits[studentId] = { ...(ex.studentEdits[studentId] || {}), ...payload };
      writeExtras(ex);
    });
  },

  async deleteStudent(studentId, wipeData = true, studentObj = null) {
    const clearLocal = () => {
      const ex = readExtras();
      const sid = String(studentId);
      if (!ex.deletedStudentIds.includes(sid)) ex.deletedStudentIds.push(sid);
      delete ex.authByKey[`id:${sid}`];
      if (studentObj?.email) delete ex.authByKey[`em:${String(studentObj.email).trim().toLowerCase()}`];
      if (studentObj?.phone) delete ex.authByKey[`ph:${String(studentObj.phone).replace(/\D/g, "")}`];
      writeExtras(ex);
      // Also scrub local cache so refresh is instant & clean
      const c = readCachedDB();
      if (c) {
        c.students = (c.students || []).filter(s => s.id !== sid);
        c.groups = (c.groups || []).map(g => ({ ...g, memberIds: (g.memberIds || []).filter(id => id !== sid) }));
        if (wipeData) {
          c.attendance = (c.attendance || []).filter(a => a.studentId !== sid);
          c.workLogs = (c.workLogs || []).filter(l => l.studentId !== sid);
          c.feedbacks = (c.feedbacks || []).filter(f => f.studentId !== sid);
        }
        saveCachedDB(c);
      }
    };
    clearLocal();
    if (isLiveMode()) {
      try {
        const db = applyOverlays(await callGAS("deleteStudent", { studentId, wipeData }));
        saveCachedDB(db);
        return db;
      } catch (err) {
        if (!isUnknownActionError(err)) throw err;
        backendVersionInfo.v2Supported = false;
        return applyOverlays(await callGAS("bootstrap"));
      }
    }
    const db = readLocalDB();
    db.students = db.students.filter(s => s.id !== studentId);
    db.groups = db.groups.map(g => ({ ...g, memberIds: (g.memberIds || []).filter(id => id !== studentId) }));
    if (wipeData) {
      db.attendance = db.attendance.filter(a => a.studentId !== studentId);
      db.workLogs = db.workLogs.filter(l => l.studentId !== studentId);
      db.feedbacks = db.feedbacks.filter(f => f.studentId !== studentId);
    }
    writeLocalDB(db);
    return applyOverlays(db);
  },

  async setStudentPassword(student, newPassword) {
    const salt = makeSalt();
    const passwordHash = await hashPassword(newPassword, salt);
    saveLocalAuthRecord({ studentId: student.id, email: student.email, phone: student.phone, passwordHash, salt });
    return callV2WithFallback(
      "setStudentPassword",
      { studentId: student.id, email: student.email || "", phone: student.phone || "", passwordHash, salt },
      () => {}
    );
  },

  async createNotice(payload) {
    const rec = {
      id: uid("NTC"),
      title: payload.title,
      body: payload.body || "",
      priority: payload.priority || "Normal",
      author: payload.author || "Admin",
      createdAt: todayStr()
    };
    return callV2WithFallback("createNotice", rec, () => {
      const ex = readExtras();
      ex.notices.unshift(rec);
      writeExtras(ex);
    });
  },

  async deleteNotice(noticeId) {
    return callV2WithFallback("deleteNotice", { noticeId }, () => {
      const ex = readExtras();
      ex.notices = ex.notices.filter(n => n.id !== noticeId);
      writeExtras(ex);
    });
  }
};
