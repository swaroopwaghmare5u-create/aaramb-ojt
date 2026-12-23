import { getConfig, saveConfig, isDriveUrl, getDriveThumbnailUrl, getDriveViewUrl, hasValidFormUrl } from "./config.js?v=8";
import { ICONS } from "./icons.js?v=8";
import { API, isLiveMode, resetLocalDemoDB, hashPassword, backendVersionInfo } from "./api.js?v=8";
import { openIndividualPdfReport, openGroupPdfReport } from "./pdfReport.js?v=8";

const SESSION_KEY = "ojt_session_v2";
const THEME_KEY = "ojt_theme_v1";

function getTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function applyTheme(theme) {
  const t = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", t);
  document.getElementById("meta-theme-color")?.setAttribute("content", t === "light" ? "#f5f6fa" : "#000000");
  try { window.AarambNative?.setTheme?.(t); } catch {}
  try { localStorage.setItem(THEME_KEY, t); } catch {}
}

function toggleTheme() {
  const next = getTheme() === "light" ? "dark" : "light";
  applyTheme(next);
  const btn = document.getElementById("btn-theme");
  if (btn) {
    btn.title = `Switch to ${next === "light" ? "Dark" : "Light"} Mode`;
    btn.innerHTML = next === "light" ? ICONS.moon : ICONS.sun;
  }
}

applyTheme(getTheme());

function loadSession() {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    if (raw && (raw.role === "admin" || (raw.role === "student" && raw.studentId))) return raw;
    return null;
  } catch {
    return null;
  }
}

function saveSession(session) {
  state.session = session;
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

const state = {
  db: { students: [], groups: [], tasks: [], attendance: [], workLogs: [], feedbacks: [], notices: [] },
  session: loadSession(), // null | { role: "admin" } | { role: "student", studentId }
  authTab: "student",     // "student" | "signup" | "admin"
  authActivateStudent: null, // when a Form-registered student sets password on first login
  studentTab: "tasks",    // "tasks" | "worklog" | "history"
  adminTab: "groups",     // "groups" | "students" | "proofs" | "feedback" | "notices" | "settings"
  activeGroupId: null,
  activeGroupTab: "tasks", // "tasks" | "timeline" | "members"
  studentSearch: "",
  studentStatusFilter: "all", // "all" | "active" | "completed" | "absent" | "unassigned"
  studentGroupFilter: "all",
  proofStatusFilter: "all",   // "all" | "Pending" | "Approved" | "Needs Revision"
  proofGroupFilter: "all",
  proofDateFilter: "",
  feedbackFilter: "all",      // "all" | "flagged"
  feedbackDateFilter: "",
  loading: false,
  pendingProof: null,
  prefillGroupId: "",
  prefillTaskId: "",
  driveStatus: null
};

let clockTimer = null;

/* ---------------- Utilities ---------------- */
function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function initials(name) {
  return (name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(w => w[0]?.toUpperCase() || "")
    .join("");
}

function todayStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function formatHours(mins) {
  const h = Math.floor((mins || 0) / 60);
  const m = Math.round((mins || 0) % 60);
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

function isOverdue(task) {
  return task && task.status !== "Completed" && task.dueDate && task.dueDate < todayStr();
}

function getStudentById(id) {
  return state.db.students.find(s => s.id === id) || null;
}

function getStudentGroups(studentId) {
  return state.db.groups.filter(g => (g.memberIds || []).includes(studentId));
}

function getStudentTotalMins(studentId) {
  return state.db.attendance
    .filter(a => a.studentId === studentId && a.status === "Completed")
    .reduce((sum, a) => sum + Number(a.durationMins || 0), 0);
}

function getTodayAttendance(studentId) {
  const today = todayStr();
  const active = state.db.attendance.find(a => a.studentId === studentId && a.date === today && a.status === "Active");
  if (active) return active;
  return state.db.attendance.find(a => a.studentId === studentId && a.date === today) || null;
}

function calcElapsedSince(hhmm) {
  if (!hhmm) return "00:00:00";
  const [h, m] = String(hhmm).split(":").map(Number);
  const start = new Date();
  start.setHours(h, m, 0, 0);
  let diffSec = Math.max(0, Math.floor((Date.now() - start.getTime()) / 1000));
  const hrs = String(Math.floor(diffSec / 3600)).padStart(2, "0");
  const mins = String(Math.floor((diffSec % 3600) / 60)).padStart(2, "0");
  const secs = String(diffSec % 60).padStart(2, "0");
  return `${hrs}:${mins}:${secs}`;
}

function toast(msg, type = "info") {
  const root = document.getElementById("toast-root");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<span>${esc(msg)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(8px)";
    el.style.transition = "all 200ms ease";
    setTimeout(() => el.remove(), 220);
  }, 3400);
}

function compressImageFile(file) {
  const { maxImageWidth, imageQuality } = getConfig();
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      const reader = new FileReader();
      reader.onload = () => resolve({ type: "file", dataUrl: reader.result, name: file.name });
      reader.onerror = () => reject(new Error("Could not read file."));
      reader.readAsDataURL(file);
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxImageWidth) {
        height = Math.round((height * maxImageWidth) / width);
        width = maxImageWidth;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/jpeg", imageQuality);
      resolve({ type: "image", dataUrl, name: file.name.replace(/\.[^.]+$/, ".jpg") });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Invalid image file."));
    };
    img.src = url;
  });
}

function downloadCSV(filename, rows) {
  if (!rows.length) {
    toast("No records to export yet.", "info");
    return;
  }
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(","),
    ...rows.map(r => headers.map(h => `"${String(r[h] ?? "").replace(/"/g, '""')}"`).join(","))
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
  toast(`Exported ${filename}`, "success");
}

function triggerIndividualPdf(studentId) {
  const student = getStudentById(studentId);
  if (!student) return;
  openIndividualPdfReport({
    student,
    cfg: getConfig(),
    groups: getStudentGroups(student.id),
    tasks: state.db.tasks,
    attendance: state.db.attendance.filter(a => a.studentId === student.id),
    workLogs: state.db.workLogs.filter(l => l.studentId === student.id),
    feedbacks: state.db.feedbacks.filter(f => f.studentId === student.id),
    toast
  });
}

function triggerGroupPdf(groupId) {
  const group = state.db.groups.find(g => g.id === groupId);
  if (!group) return;
  const memberSet = new Set(group.memberIds || []);
  const members = state.db.students.filter(s => memberSet.has(s.id));
  openGroupPdfReport({
    group,
    cfg: getConfig(),
    members,
    tasks: state.db.tasks.filter(t => t.groupId === group.id),
    attendance: state.db.attendance.filter(a => memberSet.has(a.studentId)),
    workLogs: state.db.workLogs.filter(l => l.groupId === group.id || memberSet.has(l.studentId)),
    feedbacks: state.db.feedbacks.filter(f => memberSet.has(f.studentId)),
    toast
  });
}

function notifyIfV1Fallback() {
  if (isLiveMode() && backendVersionInfo.v2Supported === false) {
    toast("Saved locally. Re-deploy updated backend/Code.gs to sync this action across devices.", "info");
  }
}

/* ---------------- Data Sync ---------------- */
async function syncData(silent = false) {
  try {
    state.loading = true;
    const db = await API.bootstrap();
    state.db = db;
    // Verify student session still exists
    if (state.session?.role === "student" && !db.students.some(s => s.id === state.session.studentId)) {
      saveSession(null);
    }
    state.loading = false;
    render();
    if (!silent) toast("Data refreshed", "success");
  } catch (err) {
    state.loading = false;
    toast(err.message || "Failed to sync data", "error");
    render();
  }
}

async function checkDriveStatus(showToast = false) {
  const res = await API.pingDrive();
  state.driveStatus = res;
  if (showToast) {
    toast(res.ok ? (res.legacyV1 ? res.message : "Google Drive & Sheets connected!") : (res.message || "Drive check failed"), res.ok ? "success" : "error");
  }
  render();
}

/* ---------------- Topbar ---------------- */
function renderTopbar() {
  const cfg = getConfig();
  const showForm = hasValidFormUrl(cfg.registrationFormUrl);
  const theme = getTheme();
  const el = document.getElementById("topbar");
  const curStudent = state.session?.role === "student" ? getStudentById(state.session.studentId) : null;

  el.innerHTML = `
    <div class="brand">
      <div class="brand-mark"><img src="./assets/logo.svg" alt="${esc(cfg.appName)} logo" /></div>
      <div class="brand-meta">
        <h1>${esc(cfg.appName)}</h1>
        <span>${esc(cfg.orgName)}</span>
      </div>
    </div>

    <div class="topbar-actions">
      ${showForm ? `
        <a class="dock-icon-btn topbar-form-btn" href="${esc(cfg.registrationFormUrl)}" target="_blank" rel="noopener" title="OJT Registration Form">
          ${ICONS.external} <span>OJT Form</span>
        </a>` : ""}
      <button class="dock-icon-btn" id="btn-theme" title="Switch to ${theme === "light" ? "Dark" : "Light"} Mode" aria-label="Toggle theme">
        ${theme === "light" ? ICONS.moon : ICONS.sun}
      </button>
      <button class="dock-icon-btn" id="btn-sync" title="Refresh data" aria-label="Refresh">
        ${ICONS.refresh}
      </button>
      ${state.session ? `
        <span class="badge topbar-role-pill ${state.session.role === "admin" ? "badge-accent" : "badge-emerald"}">
          ${state.session.role === "admin" ? ICONS.shield : ICONS.user}
          ${state.session.role === "admin" ? "Admin" : esc(curStudent?.name || "Student")}
        </span>
        <button class="dock-icon-btn" id="btn-signout" title="Sign Out" aria-label="Logout">
          ${ICONS.logout}
        </button>
      ` : ""}
    </div>
  `;

  el.querySelector("#btn-theme").onclick = toggleTheme;
  el.querySelector("#btn-sync").onclick = () => syncData(false);
  const outBtn = el.querySelector("#btn-signout");
  if (outBtn) {
    outBtn.onclick = () => {
      saveSession(null);
      state.authTab = "student";
      state.authActivateStudent = null;
      toast("Signed out", "info");
      render();
    };
  }
}

/* ---------------- Mobile Bottom Navigation ---------------- */
function renderBottomNav() {
  const nav = document.getElementById("bottom-nav");
  if (!nav) return;
  if (!state.session) {
    nav.innerHTML = "";
    nav.style.display = "none";
    document.body.classList.remove("has-bottom-nav");
    return;
  }

  nav.style.display = "";
  document.body.classList.add("has-bottom-nav");

  if (state.session.role === "student") {
    const items = [
      ["tasks", ICONS.clipboard, "Tasks"],
      ["worklog", ICONS.upload, "Work Log"],
      ["history", ICONS.clock, "History"]
    ];
    nav.innerHTML = items.map(([key, icon, label]) => `
      <button class="fdock-item ${state.studentTab === key ? "active" : ""}" data-bnav-s="${key}" title="${label}">
        <span class="fdock-icon">${icon}</span>
        <span class="fdock-label">${label}</span>
      </button>`).join("");
    nav.querySelectorAll("[data-bnav-s]").forEach(b => {
      b.onclick = () => { state.studentTab = b.dataset.bnavS; render(); window.scrollTo({ top: 0, behavior: "smooth" }); };
    });
    return;
  }

  const flaggedCount = state.db.feedbacks.filter(f => f.needsHelp).length;
  const pendingProofs = state.db.workLogs.filter(l => (l.reviewStatus || "Pending") === "Pending").length;
  const items = [
    ["groups", ICONS.layers, "Groups", 0],
    ["students", ICONS.users, "Students", 0],
    ["proofs", ICONS.checkCircle, "Proofs", pendingProofs],
    ["feedback", ICONS.message, "Feedback", flaggedCount],
    ["notices", ICONS.bell, "Notices", 0],
    ["settings", ICONS.settings, "Settings", 0]
  ];
  nav.innerHTML = items.map(([key, icon, label, badge]) => `
    <button class="fdock-item ${state.adminTab === key ? "active" : ""}" data-bnav-a="${key}" title="${label}">
      <span class="fdock-icon">${icon}${badge ? `<i class="fdock-dot">${badge > 9 ? "9+" : badge}</i>` : ""}</span>
      <span class="fdock-label">${label}</span>
    </button>`).join("");
  nav.querySelectorAll("[data-bnav-a]").forEach(b => {
    b.onclick = () => { state.adminTab = b.dataset.bnavA; render(); window.scrollTo({ top: 0, behavior: "smooth" }); };
  });
}

/* ---------------- Main Render Dispatcher ---------------- */
function render() {
  renderTopbar();
  renderBottomNav();
  const root = document.getElementById("app-root");
  if (!state.session) {
    renderAuthScreen(root);
  } else if (state.session.role === "student") {
    renderStudentPortal(root);
  } else {
    renderAdminPortal(root);
  }
  startLiveTicker();
}

function startLiveTicker() {
  if (clockTimer) clearInterval(clockTimer);
  clockTimer = setInterval(() => {
    const clockEl = document.getElementById("live-clock-display");
    if (clockEl) {
      clockEl.textContent = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
    }
    const timerEl = document.getElementById("active-session-timer");
    if (timerEl && timerEl.dataset.checkin) {
      timerEl.textContent = calcElapsedSince(timerEl.dataset.checkin);
    }
  }, 1000);
}

/* ==========================================================================
   LOGIN / CREATE ACCOUNT / ADMIN LOGIN SCREEN
   ========================================================================== */
function findStudentByIdentifier(identifier) {
  const clean = String(identifier ?? "").trim().toLowerCase();
  const digits = String(identifier ?? "").replace(/\D/g, "");
  return state.db.students.find(s =>
    (clean && s.email && String(s.email).trim().toLowerCase() === clean) ||
    (digits && digits.length >= 6 && s.phone && String(s.phone).replace(/\D/g, "") === digits) ||
    (clean && s.id && String(s.id).toLowerCase() === clean)
  ) || null;
}

function renderAuthScreen(root) {
  const cfg = getConfig();
  const live = isLiveMode();

  root.innerHTML = `
    <div class="auth-shell">
      <div class="auth-grid stagger-in">
        <div class="auth-hero">
          <div>
            <img src="./assets/logo.svg" alt="${esc(cfg.appName)} logo" class="auth-logo" />
            <span class="badge badge-accent" style="margin-bottom:12px;">
              ${ICONS.sparkles} Official OJT Portal
            </span>
            <h2 style="margin:0; font-size:28px; letter-spacing:-0.03em; line-height:1.15;">
              ${esc(cfg.appName)}
            </h2>
            <p style="margin:8px 0 0; color:var(--text-muted); font-size:14px;">
              ${esc(cfg.orgName)} — simple daily attendance, work proof uploads, group tasks, mentor feedback, and PDF progress reports.
            </p>

            <div class="auth-feature-list">
              <div class="auth-feature"><span>${ICONS.clock}</span> 1-Tap Check-In & Check-Out with ${cfg.targetHours}h progress</div>
              <div class="auth-feature"><span>${ICONS.image}</span> Quick photo & link proof uploads from your phone</div>
              <div class="auth-feature"><span>${ICONS.layers}</span> Group tasks, daily reflections & mentor remarks</div>
              <div class="auth-feature"><span>${ICONS.fileText}</span> Individual & Group PDF reports with proofs</div>
            </div>
          </div>

          <div class="auth-stats-bar">
            Registered students: <strong>${state.db.students.length}</strong> · Groups: <strong>${state.db.groups.length}</strong> · Proofs: <strong>${state.db.workLogs.length}</strong>
          </div>
        </div>

        <div class="auth-card">
          <div class="auth-tabs" role="tablist">
            <button class="auth-tab ${state.authTab === "student" ? "active" : ""}" data-auth-tab="student">Student</button>
            <button class="auth-tab ${state.authTab === "signup" ? "active" : ""}" data-auth-tab="signup">Sign Up</button>
            <button class="auth-tab ${state.authTab === "admin" ? "active" : ""}" data-auth-tab="admin">Admin</button>
          </div>
          <div id="auth-form-area"></div>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll("[data-auth-tab]").forEach(btn => {
    btn.onclick = () => {
      state.authTab = btn.dataset.authTab;
      state.authActivateStudent = null;
      render();
    };
  });

  const area = root.querySelector("#auth-form-area");

  if (state.authTab === "student") {
    if (state.authActivateStudent) {
      const stu = state.authActivateStudent;
      area.innerHTML = `
        <form id="activate-form" class="stack">
          <div>
            <h3 style="margin:0; font-size:18px;">Set Your Password</h3>
            <p style="margin:4px 0 0; font-size:13px; color:var(--text-muted);">
              Welcome, <strong>${esc(stu.name)}</strong>! Create a password for your OJT student account.
            </p>
          </div>
          <div class="field"><label>New Password *</label><input type="password" id="act-pass" required minlength="4" placeholder="At least 4 characters" autofocus /></div>
          <div class="field"><label>Confirm Password *</label><input type="password" id="act-pass2" required minlength="4" placeholder="Re-enter password" /></div>
          <button type="submit" class="btn btn-emerald btn-lg">${ICONS.checkCircle} Activate & Sign In</button>
          <button type="button" class="btn btn-ghost btn-sm" id="act-cancel">← Back to Login</button>
        </form>
      `;
      area.querySelector("#act-cancel").onclick = () => { state.authActivateStudent = null; render(); };
      area.querySelector("#activate-form").onsubmit = async e => {
        e.preventDefault();
        const p1 = area.querySelector("#act-pass").value;
        const p2 = area.querySelector("#act-pass2").value;
        if (p1 !== p2) return toast("Passwords do not match.", "error");
        try {
          state.db = await API.setStudentPassword(stu, p1);
          saveSession({ role: "student", studentId: stu.id });
          state.authActivateStudent = null;
          state.studentTab = "tasks";
          toast(`Welcome, ${stu.name}!`, "success");
          render();
        } catch (err) {
          toast(err.message, "error");
        }
      };
      return;
    }

    area.innerHTML = `
      <form id="student-login-form" class="stack">
        <div>
          <h3 style="margin:0; font-size:18px;">Student Sign In</h3>
          <p style="margin:4px 0 0; font-size:13px; color:var(--text-muted);">Use your registered Email, Phone number, or Student ID.</p>
        </div>
        <div class="field">
          <label>Email / Phone / Student ID *</label>
          <input type="text" id="sl-id" required placeholder="e.g. name@college.edu or 98XXXXXXXX" autofocus />
        </div>
        <div class="field">
          <label>Password</label>
          <input type="password" id="sl-pass" placeholder="Enter your password (blank if first time)" />
        </div>
        <button type="submit" class="btn btn-primary btn-lg">${ICONS.login} Sign In as Student</button>
        <div class="row-between" style="font-size:12.5px; color:var(--text-muted);">
          <span>New here? <button type="button" class="btn btn-ghost btn-sm" id="goto-signup" style="padding:2px 6px; color:var(--accent);">Create Account</button></span>
          ${hasValidFormUrl(cfg.registrationFormUrl) ? `<a href="${esc(cfg.registrationFormUrl)}" target="_blank" rel="noopener" style="color:var(--text-muted); text-decoration:none;">Registration Form ↗</a>` : ""}
        </div>
        ${!live && state.db.students.length ? `
          <div style="margin-top:4px; padding:10px 12px; border-radius:10px; background:#07070b; border:1px solid var(--border); font-size:11.5px; color:var(--text-dim);">
            Demo quick login: <code>aarav.patil@example.com</code> (no password set yet — click Sign In to set one).
          </div>` : ""}
      </form>
    `;

    area.querySelector("#goto-signup").onclick = () => { state.authTab = "signup"; render(); };
    area.querySelector("#student-login-form").onsubmit = async e => {
      e.preventDefault();
      const idVal = area.querySelector("#sl-id").value.trim();
      const passVal = area.querySelector("#sl-pass").value;
      const stu = findStudentByIdentifier(idVal);
      if (!stu) {
        toast("No matching student found. Try Create Account or ask Admin to sync Form responses.", "error");
        return;
      }
      if (!stu.passwordHash) {
        if (passVal && passVal.length >= 4) {
          state.db = await API.setStudentPassword(stu, passVal);
          saveSession({ role: "student", studentId: stu.id });
          toast(`Password set! Welcome, ${stu.name}.`, "success");
          render();
          return;
        }
        state.authActivateStudent = stu;
        render();
        return;
      }
      const computed = await hashPassword(passVal, stu.salt || "");
      if (computed !== stu.passwordHash) {
        toast("Incorrect password.", "error");
        return;
      }
      saveSession({ role: "student", studentId: stu.id });
      state.studentTab = "tasks";
      toast(`Welcome back, ${stu.name}!`, "success");
      render();
    };
  }

  if (state.authTab === "signup") {
    area.innerHTML = `
      <form id="signup-form" class="stack" style="gap:11px;">
        <div>
          <h3 style="margin:0; font-size:18px;">Create Student Account</h3>
          <p style="margin:4px 0 0; font-size:13px; color:var(--text-muted);">Saves your profile straight to the OJT Google Sheet.</p>
        </div>
        <div class="field"><label>Full Name *</label><input type="text" id="su-name" required placeholder="Your full name" autofocus /></div>
        <div class="grid-2">
          <div class="field"><label>Email *</label><input type="email" id="su-email" required placeholder="you@example.com" /></div>
          <div class="field"><label>Phone / WhatsApp *</label><input type="text" id="su-phone" required placeholder="10-digit number" /></div>
        </div>
        <div class="grid-2">
          <div class="field"><label>College / Institute</label><input type="text" id="su-college" placeholder="College name" /></div>
          <div class="field"><label>Stream / Course</label><input type="text" id="su-stream" placeholder="e.g. TYBCom / TYBA" /></div>
        </div>
        <div class="grid-2">
          <div class="field"><label>Area / Location</label><input type="text" id="su-area" placeholder="e.g. Kalyan / Vasind" /></div>
          <div class="field"><label>Work Interest</label><input type="text" id="su-interest" placeholder="e.g. IT / Outreach" /></div>
        </div>
        <div class="grid-2">
          <div class="field"><label>Create Password *</label><input type="password" id="su-pass" required minlength="4" placeholder="Min 4 chars" /></div>
          <div class="field"><label>Confirm Password *</label><input type="password" id="su-pass2" required minlength="4" placeholder="Repeat password" /></div>
        </div>
        <button type="submit" class="btn btn-emerald btn-lg" id="btn-signup">${ICONS.userPlus} Create Account & Enter</button>
      </form>
    `;

    area.querySelector("#signup-form").onsubmit = async e => {
      e.preventDefault();
      const btn = area.querySelector("#btn-signup");
      const email = area.querySelector("#su-email").value.trim();
      const phone = area.querySelector("#su-phone").value.trim();
      const p1 = area.querySelector("#su-pass").value;
      const p2 = area.querySelector("#su-pass2").value;
      if (p1 !== p2) return toast("Passwords do not match.", "error");
      if (findStudentByIdentifier(email) || findStudentByIdentifier(phone)) {
        return toast("An account with that email or phone already exists. Please sign in.", "error");
      }
      try {
        btn.disabled = true;
        btn.textContent = "Creating account...";
        const res = await API.addManualStudent({
          name: area.querySelector("#su-name").value.trim(),
          email,
          phone,
          college: area.querySelector("#su-college").value.trim(),
          stream: area.querySelector("#su-stream").value.trim(),
          area: area.querySelector("#su-area").value.trim(),
          interest: area.querySelector("#su-interest").value.trim(),
          password: p1
        });
        state.db = res.db;
        saveSession({ role: "student", studentId: res.createdStudent.id });
        state.studentTab = "tasks";
        toast(`Account created! Welcome, ${res.createdStudent.name}.`, "success");
        render();
      } catch (err) {
        toast(err.message, "error");
        btn.disabled = false;
        btn.innerHTML = `${ICONS.userPlus} Create Account & Enter`;
      }
    };
  }

  if (state.authTab === "admin") {
    area.innerHTML = `
      <form id="admin-login-form" class="stack">
        <div>
          <h3 style="margin:0; font-size:18px;">Admin Command Sign In</h3>
          <p style="margin:4px 0 0; font-size:13px; color:var(--text-muted);">Manage groups, tasks, proofs, announcements, PDF exports, and Google Drive settings.</p>
        </div>
        <div class="field">
          <label>Admin Password *</label>
          <input type="password" id="ad-pass" required placeholder="Enter admin password" autofocus />
        </div>
        <button type="submit" class="btn btn-primary btn-lg">${ICONS.shield} Sign In as Admin</button>
      </form>
    `;

    area.querySelector("#admin-login-form").onsubmit = e => {
      e.preventDefault();
      if (area.querySelector("#ad-pass").value.trim() === String(cfg.adminPin)) {
        saveSession({ role: "admin" });
        state.adminTab = "groups";
        toast("Admin Command Center unlocked", "success");
        render();
        checkDriveStatus(false);
      } else {
        toast("Incorrect admin password", "error");
      }
    };
  }
}

/* ==========================================================================
   STUDENT PORTAL
   ========================================================================== */
function renderStudentPortal(root) {
  const cfg = getConfig();
  const student = getStudentById(state.session?.studentId);
  if (!student) {
    saveSession(null);
    render();
    return;
  }

  const todayRec = getTodayAttendance(student.id);
  const isCheckedIn = todayRec && todayRec.status === "Active";
  const isDoneToday = todayRec && todayRec.status === "Completed";
  const totalMins = getStudentTotalMins(student.id);
  const targetMins = cfg.targetHours * 60;
  const pct = Math.min(100, Math.round((totalMins / targetMins) * 100));
  const myGroups = getStudentGroups(student.id);
  const myLogsToday = state.db.workLogs.filter(l => l.studentId === student.id && l.date === todayStr()).length;
  const notices = (state.db.notices || []).slice(0, 2);

  root.innerHTML = `
    ${notices.map(n => `
      <div class="notice-banner ${n.priority === "High" ? "high" : ""} stagger-in">
        <div style="color:${n.priority === "High" ? "var(--rose)" : "#a5b4fc"}; margin-top:2px;">${ICONS.bell}</div>
        <div style="flex:1;">
          <div class="row-between">
            <strong style="font-size:13.5px;">${esc(n.title)}</strong>
            <span style="font-size:11px; color:var(--text-dim);">${esc(n.createdAt)}</span>
          </div>
          ${n.body ? `<div style="font-size:12.5px; color:var(--text-muted); margin-top:2px;">${esc(n.body)}</div>` : ""}
        </div>
      </div>`).join("")}

    <!-- Profile Strip -->
    <div class="row-between" style="margin-bottom: 14px;">
      <div class="row">
        <div class="avatar" style="width:38px;height:38px;">${esc(initials(student.name))}</div>
        <div>
          <strong style="font-size:15px;">${esc(student.name)}</strong>
          <div style="font-size:12px; color:var(--text-muted);">${esc(student.stream || "OJT Student")} · ${esc(student.college || cfg.orgName)}</div>
        </div>
      </div>
      <div class="row">
        ${myGroups.length
          ? myGroups.map(g => `<span class="badge badge-accent">${ICONS.layers} ${esc(g.name)}</span>`).join("")
          : `<span class="badge badge-neutral">No Group Assigned Yet</span>`}
        <button class="btn btn-sm" id="btn-my-pdf">${ICONS.fileText} My PDF Report</button>
      </div>
    </div>

    <!-- Hero Attendance Check-In / Check-Out Card -->
    <section class="hero-card stagger-in">
      <div class="row-between" style="align-items: flex-start; gap: 18px;">
        <div style="flex: 1; min-width: 240px;">
          <div class="row" style="margin-bottom: 8px;">
            ${isCheckedIn
              ? `<span class="badge badge-emerald"><span class="pulse-dot"></span> Checked In at ${esc(todayRec.checkIn)}</span>`
              : isDoneToday
              ? `<span class="badge badge-accent">${ICONS.checkCircle} Day Completed (${esc(todayRec.checkIn)} – ${esc(todayRec.checkOut)})</span>`
              : `<span class="badge badge-neutral">${ICONS.clock} Not Checked In Today</span>`}
            <span class="badge badge-neutral">${esc(todayStr())}</span>
          </div>

          <div class="live-clock" id="live-clock-display">
            ${new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true })}
          </div>

          ${isCheckedIn
            ? `<div style="margin-top:6px; color:var(--emerald); font-weight:600; font-size:13.5px;">
                Active Session: <span id="active-session-timer" data-checkin="${esc(todayRec.checkIn)}">${calcElapsedSince(todayRec.checkIn)}</span>
               </div>`
            : `<div style="margin-top:6px; color:var(--text-muted); font-size:13px;">
                ${esc(student.email || student.phone || "OJT Member")} · ${esc(student.area || "Active")}
               </div>`}
        </div>

        <div class="row" style="gap: 10px;">
          ${!isCheckedIn
            ? `<button class="btn btn-emerald btn-lg" id="btn-checkin">${ICONS.login} Check In Now</button>`
            : `<button class="btn btn-rose btn-lg" id="btn-checkout">${ICONS.logout} Check Out & Feedback</button>`}
        </div>
      </div>

      <div style="margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--border);">
        <div class="row-between" style="margin-bottom: 7px; font-size: 12.5px;">
          <span style="color: var(--text-muted); font-weight: 600;">OJT Hours Completed (${cfg.targetHours}h Target)</span>
          <span><strong>${formatHours(totalMins)}</strong> / ${cfg.targetHours}h (${pct}%) · <strong>${myLogsToday}</strong> proof${myLogsToday === 1 ? "" : "s"} today</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${pct}%;"></div>
        </div>
      </div>
    </section>

    <nav class="tabs">
      <button class="tab-btn ${state.studentTab === "tasks" ? "active" : ""}" data-stab="tasks">
        ${ICONS.clipboard} My Group & Tasks
      </button>
      <button class="tab-btn ${state.studentTab === "worklog" ? "active" : ""}" data-stab="worklog">
        ${ICONS.upload} Log Daily Work & Proof
      </button>
      <button class="tab-btn ${state.studentTab === "history" ? "active" : ""}" data-stab="history">
        ${ICONS.clock} My Attendance & History
      </button>
    </nav>

    <div id="student-tab-content"></div>
  `;

  root.querySelector("#btn-my-pdf").onclick = () => triggerIndividualPdf(student.id);

  const btnIn = root.querySelector("#btn-checkin");
  if (btnIn) {
    btnIn.onclick = async () => {
      try {
        btnIn.disabled = true;
        state.db = await API.checkIn(student.id);
        toast(`Checked in at ${new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`, "success");
        render();
      } catch (err) {
        toast(err.message, "error");
        btnIn.disabled = false;
      }
    };
  }

  const btnOut = root.querySelector("#btn-checkout");
  if (btnOut) btnOut.onclick = () => openFeedbackCheckoutModal(student);

  root.querySelectorAll("[data-stab]").forEach(b => {
    b.onclick = () => { state.studentTab = b.dataset.stab; render(); };
  });

  const container = root.querySelector("#student-tab-content");
  if (state.studentTab === "tasks") renderStudentTasksTab(container, student, myGroups);
  if (state.studentTab === "worklog") renderStudentWorkLogTab(container, student, myGroups);
  if (state.studentTab === "history") renderStudentHistoryTab(container, student);
}

function renderStudentTasksTab(container, student, myGroups) {
  const groupIds = myGroups.map(g => g.id);
  const myTasks = state.db.tasks.filter(t => groupIds.includes(t.groupId));

  if (!myGroups.length) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>Not Assigned to a Group Yet</h3>
        <p>Your NGO Coordinator will add you to an OJT work group soon. Meanwhile, you can still log your individual daily work & proofs.</p>
        <button class="btn btn-primary" style="margin-top:10px;" id="go-log-work">${ICONS.upload} Log Individual Work</button>
      </div>`;
    container.querySelector("#go-log-work").onclick = () => { state.studentTab = "worklog"; render(); };
    return;
  }

  container.innerHTML = `
    <div class="stack">
      ${myGroups.map(grp => {
        const gTasks = myTasks.filter(t => t.groupId === grp.id);
        const members = (grp.memberIds || []).map(getStudentById).filter(Boolean);
        return `
          <div class="card stagger-in">
            <div class="row-between" style="margin-bottom: 12px;">
              <div>
                <div class="row">
                  <h3 style="margin:0; font-size:16px;">${esc(grp.name)}</h3>
                  <span class="badge badge-accent">${esc(grp.track)}</span>
                </div>
                <p style="margin:4px 0 0; color:var(--text-muted); font-size:13px;">${esc(grp.description)}</p>
              </div>
              <div class="row">
                <div class="avatar-stack">
                  ${members.map(m => `<div class="avatar" title="${esc(m.name)}">${esc(initials(m.name))}</div>`).join("")}
                </div>
                <span style="font-size:12px; color:var(--text-muted);">${members.length} members</span>
              </div>
            </div>

            <div class="stack" style="gap:10px;">
              ${gTasks.length ? gTasks.map(task => `
                <div class="log-card">
                  <div class="row-between">
                    <div>
                      <div class="row">
                        <strong>${esc(task.title)}</strong>
                        <span class="badge ${task.priority === "High" ? "badge-rose" : "badge-neutral"}">${esc(task.priority)}</span>
                        <span class="badge ${task.status === "Completed" ? "badge-emerald" : task.status === "In Progress" ? "badge-amber" : "badge-neutral"}">${esc(task.status)}</span>
                        ${isOverdue(task) ? `<span class="badge badge-rose">${ICONS.alertCircle} Overdue</span>` : ""}
                      </div>
                      <p style="margin:6px 0 0; color:var(--text-muted); font-size:13px;">${esc(task.description)}</p>
                      <div style="margin-top:6px; font-size:11.5px; color:var(--text-dim);">Due: ${esc(task.dueDate)}</div>
                    </div>
                    <div class="row">
                      <select class="task-status-select" data-task-id="${esc(task.id)}" style="width:auto; padding:6px 10px; font-size:12px;">
                        ${["Pending", "In Progress", "Completed"].map(st => `<option value="${st}" ${task.status === st ? "selected" : ""}>${st}</option>`).join("")}
                      </select>
                      <button class="btn btn-sm btn-primary btn-log-for-task" data-group-id="${esc(grp.id)}" data-task-id="${esc(task.id)}">
                        ${ICONS.upload} Submit Proof
                      </button>
                    </div>
                  </div>
                </div>`).join("") : `<div class="empty-state" style="padding:18px;">No tasks assigned to this group yet.</div>`}
            </div>
          </div>`;
      }).join("")}
    </div>
  `;

  container.querySelectorAll(".task-status-select").forEach(sel => {
    sel.onchange = async () => {
      try {
        state.db = await API.updateTaskStatus(sel.dataset.taskId, sel.value);
        toast(`Task marked as ${sel.value}`, "success");
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    };
  });

  container.querySelectorAll(".btn-log-for-task").forEach(btn => {
    btn.onclick = () => {
      state.prefillGroupId = btn.dataset.groupId;
      state.prefillTaskId = btn.dataset.taskId;
      state.studentTab = "worklog";
      render();
    };
  });
}

function renderStudentWorkLogTab(container, student, myGroups) {
  const groupIds = myGroups.map(g => g.id);
  const myTasks = state.db.tasks.filter(t => groupIds.includes(t.groupId));
  const myRecent = state.db.workLogs.filter(l => l.studentId === student.id).slice(0, 8);

  container.innerHTML = `
    <div class="grid-2" style="align-items: start;">
      <form class="card stack stagger-in" id="worklog-form">
        <div class="row-between">
          <h3 style="margin:0; font-size:16px;">Submit Daily Work & Proof</h3>
          <span class="badge badge-accent">${esc(todayStr())}</span>
        </div>

        <div class="grid-2">
          <div class="field">
            <label>Group (Optional)</label>
            <select id="wl-group">
              <option value="">Individual / General OJT</option>
              ${myGroups.map(g => `<option value="${esc(g.id)}" ${state.prefillGroupId === g.id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label>Related Assigned Task</label>
            <select id="wl-task">
              <option value="">General Daily Activity</option>
              ${myTasks.map(t => `<option value="${esc(t.id)}" ${state.prefillTaskId === t.id ? "selected" : ""}>${esc(t.title)}</option>`).join("")}
            </select>
          </div>
        </div>

        <div class="field">
          <label>1. What did you do today? *</label>
          <textarea id="wl-done" required placeholder="Describe the exact tasks completed today..."></textarea>
        </div>

        <div class="field">
          <label>2. What did you learn from this work? *</label>
          <textarea id="wl-learned" required placeholder="Key skills, tools, concepts, or practical insights learned..."></textarea>
        </div>

        <div class="field">
          <label>3. What was the measurable outcome / result? *</label>
          <textarea id="wl-outcome" required placeholder="e.g., Completed 15 student records, fixed 3 PCs, scheduled 10 calls..."></textarea>
        </div>

        <div class="field">
          <label>4. Proof of Work (Uploads directly to Google Drive <code>OJT_Work_Proofs</code>)</label>
          <div class="dropzone" id="proof-dropzone">
            <input type="file" id="wl-file" accept="image/*,.pdf" style="display:none;" />
            <div style="color:var(--text-muted); font-size:13px;">
              ${ICONS.image} <strong>Tap to upload photo/screenshot proof</strong> (auto-compressed & saved to Google Drive)
            </div>
            <div id="proof-preview-area"></div>
          </div>
          <input type="url" id="wl-url" placeholder="Or paste Google Drive / Sheet / Canva / GitHub link..." style="margin-top:6px;" />
        </div>

        <button type="submit" class="btn btn-primary btn-lg" id="btn-submit-work">
          ${ICONS.checkCircle} Save Daily Work & Proof
        </button>
      </form>

      <div class="card stack stagger-in">
        <div class="row-between">
          <h3 style="margin:0; font-size:16px;">My Recent Work Logs</h3>
          <span class="badge badge-neutral">${myRecent.length} shown</span>
        </div>
        ${myRecent.length
          ? `<div class="timeline">${myRecent.map(l => renderWorkLogCard(l, false)).join("")}</div>`
          : `<div class="empty-state">No work logs submitted yet. Log your first proof on the left!</div>`}
      </div>
    </div>
  `;

  state.prefillGroupId = "";
  state.prefillTaskId = "";
  state.pendingProof = null;

  const dropzone = container.querySelector("#proof-dropzone");
  const fileInput = container.querySelector("#wl-file");
  const previewArea = container.querySelector("#proof-preview-area");

  dropzone.onclick = e => { if (e.target.tagName !== "IMG") fileInput.click(); };
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file);
      state.pendingProof = compressed;
      previewArea.innerHTML = compressed.type === "image"
        ? `<img src="${compressed.dataUrl}" class="proof-thumb" alt="Proof preview" /><div style="font-size:11.5px; color:var(--emerald); margin-top:4px;">Ready: ${esc(compressed.name)}</div>`
        : `<div class="badge badge-emerald" style="margin-top:8px;">Attached: ${esc(compressed.name)}</div>`;
    } catch (err) {
      toast(err.message, "error");
    }
  };

  container.querySelector("#worklog-form").onsubmit = async e => {
    e.preventDefault();
    const btn = container.querySelector("#btn-submit-work");
    const urlVal = container.querySelector("#wl-url").value.trim();
    const payload = {
      studentId: student.id,
      groupId: container.querySelector("#wl-group").value,
      taskId: container.querySelector("#wl-task").value,
      workDone: container.querySelector("#wl-done").value.trim(),
      learned: container.querySelector("#wl-learned").value.trim(),
      outcome: container.querySelector("#wl-outcome").value.trim(),
      proofType: state.pendingProof ? state.pendingProof.type : urlVal ? "link" : "none",
      proofDataUrl: state.pendingProof ? state.pendingProof.dataUrl : "",
      proofUrl: urlVal,
      proofName: state.pendingProof ? state.pendingProof.name : urlVal ? "External Proof Link" : ""
    };

    try {
      btn.disabled = true;
      btn.textContent = "Uploading to Google Drive...";
      state.db = await API.submitWorkLog(payload);
      state.pendingProof = null;
      toast("Daily work & proof saved to Google Drive!", "success");
      render();
    } catch (err) {
      toast(err.message, "error");
      btn.disabled = false;
      btn.innerHTML = `${ICONS.checkCircle} Save Daily Work & Proof`;
    }
  };

  attachProofLightbox(container);
}

function renderStudentHistoryTab(container, student) {
  const att = state.db.attendance.filter(a => a.studentId === student.id);
  const fbs = state.db.feedbacks.filter(f => f.studentId === student.id);

  container.innerHTML = `
    <div class="grid-2" style="align-items:start;">
      <div class="card stack stagger-in">
        <div class="row-between">
          <h3 style="margin:0; font-size:16px;">Attendance Log</h3>
          <span class="badge badge-emerald">${att.length} sessions</span>
        </div>
        ${att.length ? `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>In</th><th>Out</th><th>Duration</th><th>Status</th></tr></thead>
              <tbody>
                ${att.map(a => `
                  <tr>
                    <td>${esc(a.date)}</td>
                    <td>${esc(a.checkIn)}</td>
                    <td>${esc(a.checkOut || "—")}</td>
                    <td>${a.durationMins ? formatHours(a.durationMins) : "—"}</td>
                    <td><span class="badge ${a.status === "Completed" ? "badge-emerald" : "badge-amber"}">${esc(a.status)}</span></td>
                  </tr>`).join("")}
              </tbody>
            </table>
          </div>` : `<div class="empty-state">No attendance records yet.</div>`}
      </div>

      <div class="card stack stagger-in">
        <div class="row-between">
          <h3 style="margin:0; font-size:16px;">My Daily Feedback Reflections</h3>
          <button class="btn btn-sm" id="btn-standalone-fb">${ICONS.message} Fill Feedback</button>
        </div>
        ${fbs.length
          ? `<div class="stack">${fbs.map(f => renderFeedbackCard(f, false)).join("")}</div>`
          : `<div class="empty-state">No daily reflections submitted yet. They appear automatically when you Check Out.</div>`}
      </div>
    </div>
  `;

  container.querySelector("#btn-standalone-fb").onclick = () => openFeedbackCheckoutModal(student, false);
}

/* ==========================================================================
   ADMIN COMMAND CENTER
   ========================================================================== */
function renderAdminPortal(root) {
  const today = todayStr();
  const activeNow = state.db.attendance.filter(a => a.date === today && a.status === "Active").length;
  const completedToday = state.db.attendance.filter(a => a.date === today && a.status === "Completed").length;
  const flaggedCount = state.db.feedbacks.filter(f => f.needsHelp).length;
  const pendingProofs = state.db.workLogs.filter(l => (l.reviewStatus || "Pending") === "Pending").length;
  const completedTasks = state.db.tasks.filter(t => t.status === "Completed").length;
  const overdueTasks = state.db.tasks.filter(isOverdue).length;

  root.innerHTML = `
    <section class="grid-4 stagger-in kpi-grid-minimal">
      <div class="kpi-card">
        <div class="kpi-label"><i class="kpi-dot dot-neutral"></i> Students</div>
        <div class="kpi-value">${state.db.students.length}</div>
        <div class="kpi-sub">${state.db.students.filter(s => getStudentGroups(s.id).length === 0).length} unassigned</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><i class="kpi-dot dot-emerald"></i> Present Today</div>
        <div class="kpi-value">${activeNow + completedToday}</div>
        <div class="kpi-sub">${activeNow} active · ${completedToday} done</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><i class="kpi-dot dot-accent"></i> Groups</div>
        <div class="kpi-value">${state.db.groups.length}</div>
        <div class="kpi-sub">${completedTasks}/${state.db.tasks.length} tasks${overdueTasks ? ` · <span style="color:var(--rose);">${overdueTasks} late</span>` : ""}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label"><i class="kpi-dot dot-amber"></i> Proofs</div>
        <div class="kpi-value">${state.db.workLogs.length}</div>
        <div class="kpi-sub">${pendingProofs} pending · ${flaggedCount} flag${flaggedCount === 1 ? "" : "s"}</div>
      </div>
    </section>

    <nav class="tabs admin-tabs">
      <button class="tab-btn ${state.adminTab === "groups" ? "active" : ""}" data-atab="groups">
        ${ICONS.layers} Groups
      </button>
      <button class="tab-btn ${state.adminTab === "students" ? "active" : ""}" data-atab="students">
        ${ICONS.users} Students
      </button>
      <button class="tab-btn ${state.adminTab === "proofs" ? "active" : ""}" data-atab="proofs">
        ${ICONS.checkCircle} Proofs ${pendingProofs ? `<span class="badge badge-amber" style="padding:1px 7px;">${pendingProofs}</span>` : ""}
      </button>
      <button class="tab-btn ${state.adminTab === "feedback" ? "active" : ""}" data-atab="feedback">
        ${ICONS.message} Feedback ${flaggedCount ? `<span class="badge badge-rose" style="padding:1px 7px;">${flaggedCount}</span>` : ""}
      </button>
      <button class="tab-btn ${state.adminTab === "notices" ? "active" : ""}" data-atab="notices">
        ${ICONS.bell} Notices
      </button>
      <button class="tab-btn ${state.adminTab === "settings" ? "active" : ""}" data-atab="settings">
        ${ICONS.settings} Settings
      </button>
    </nav>

    <div id="admin-tab-content"></div>
  `;

  root.querySelectorAll("[data-atab]").forEach(b => {
    b.onclick = () => { state.adminTab = b.dataset.atab; render(); };
  });

  const container = root.querySelector("#admin-tab-content");
  if (state.adminTab === "groups") renderAdminGroupsTab(container);
  if (state.adminTab === "students") renderAdminStudentsTab(container);
  if (state.adminTab === "proofs") renderAdminProofsTab(container);
  if (state.adminTab === "feedback") renderAdminFeedbackTab(container);
  if (state.adminTab === "notices") renderAdminNoticesTab(container);
  if (state.adminTab === "settings") renderAdminSettingsTab(container);
}

/* --- Admin Tab 1: Groups & Work Allocation --- */
function renderAdminGroupsTab(container) {
  container.innerHTML = `
    <div class="section-head">
      <div>
        <h2 class="section-title">Groups</h2>
        <p class="section-sub">Organize students, assign tasks & download PDF reports.</p>
      </div>
      <button class="btn btn-primary btn-pill" id="btn-new-group">${ICONS.plus} New Group</button>
    </div>

    ${state.db.groups.length ? `
      <div class="grid-2">
        ${state.db.groups.map(grp => {
          const members = (grp.memberIds || []).map(getStudentById).filter(Boolean);
          const tasks = state.db.tasks.filter(t => t.groupId === grp.id);
          const done = tasks.filter(t => t.status === "Completed").length;
          const overdue = tasks.filter(isOverdue).length;
          const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
          const logs = state.db.workLogs.filter(l => l.groupId === grp.id || (grp.memberIds || []).includes(l.studentId));
          return `
            <div class="card card-interactive stagger-in group-card" data-group-id="${esc(grp.id)}">
              <div class="row-between" style="margin-bottom:8px;">
                <div class="row">
                  <span class="badge badge-accent">${esc(grp.track)}</span>
                  ${overdue ? `<span class="badge badge-rose">${overdue} overdue</span>` : ""}
                </div>
                <span style="font-size:12px; color:var(--text-dim);">${logs.length} proof${logs.length === 1 ? "" : "s"}</span>
              </div>
              <h3 style="margin:0 0 6px; font-size:17px;">${esc(grp.name)}</h3>
              <p style="margin:0 0 14px; color:var(--text-muted); font-size:13px;">${esc(grp.description || "No description added.")}</p>

              <div class="row-between" style="font-size:12px; margin-bottom:6px;">
                <span style="color:var(--text-muted);">Task Completion</span>
                <strong>${done}/${tasks.length} (${pct}%)</strong>
              </div>
              <div class="progress-track" style="margin-bottom:14px;">
                <div class="progress-fill" style="width:${pct}%;"></div>
              </div>

              <div class="row-between">
                <div class="row">
                  <div class="avatar-stack">
                    ${members.slice(0, 5).map(m => `<div class="avatar" title="${esc(m.name)}">${esc(initials(m.name))}</div>`).join("")}
                  </div>
                  <span style="font-size:12px; color:var(--text-muted);">${members.length} member${members.length === 1 ? "" : "s"}</span>
                </div>
                <div class="row">
                  <button class="btn btn-sm btn-grp-pdf" data-group-id="${esc(grp.id)}" title="Download whole group PDF report with proofs">${ICONS.fileText} PDF</button>
                  <button class="btn btn-sm btn-quick-task" data-group-id="${esc(grp.id)}">${ICONS.plus} Work</button>
                  <span class="btn btn-sm btn-ghost">Inspect ${ICONS.arrowRight}</span>
                </div>
              </div>
            </div>`;
        }).join("")}
      </div>` : `
      <div class="empty-state modern-empty">
        <div class="empty-glyph">${ICONS.layers}</div>
        <h3>No groups yet</h3>
        <p>Create your first student group to assign work and track progress.</p>
      </div>`}
  `;

  container.querySelector("#btn-new-group").onclick = () => openCreateGroupModal();
  container.querySelectorAll(".btn-grp-pdf").forEach(btn => {
    btn.onclick = e => { e.stopPropagation(); triggerGroupPdf(btn.dataset.groupId); };
  });
  container.querySelectorAll(".btn-quick-task").forEach(btn => {
    btn.onclick = e => { e.stopPropagation(); openAssignTaskModal(btn.dataset.groupId); };
  });
  container.querySelectorAll(".group-card").forEach(card => {
    card.onclick = () => {
      state.activeGroupId = card.dataset.groupId;
      state.activeGroupTab = "tasks";
      openGroupInspectorModal();
    };
  });
}

/* --- Admin Tab 2: Students & Attendance + Leaderboard --- */
function renderAdminStudentsTab(container) {
  const cfg = getConfig();
  const q = state.studentSearch.toLowerCase();
  const filtered = state.db.students.filter(s => {
    const matchQ = `${s.name} ${s.college} ${s.stream} ${s.area} ${s.interest} ${s.email} ${s.phone}`.toLowerCase().includes(q);
    if (!matchQ) return false;
    const grps = getStudentGroups(s.id);
    if (state.studentGroupFilter !== "all" && !grps.some(g => g.id === state.studentGroupFilter)) return false;
    const tRec = getTodayAttendance(s.id);
    if (state.studentStatusFilter === "active") return tRec?.status === "Active";
    if (state.studentStatusFilter === "completed") return tRec?.status === "Completed";
    if (state.studentStatusFilter === "absent") return !tRec;
    if (state.studentStatusFilter === "unassigned") return grps.length === 0;
    return true;
  });

  const topLeaders = [...state.db.students]
    .map(s => ({ s, mins: getStudentTotalMins(s.id) }))
    .sort((a, b) => b.mins - a.mins)
    .slice(0, 3)
    .filter(x => x.mins > 0);

  container.innerHTML = `
    ${topLeaders.length ? `
      <div class="card stagger-in" style="margin-bottom:14px; padding:13px 16px;">
        <div class="row-between">
          <div class="row" style="gap:8px; color:var(--amber); font-weight:700; font-size:12.5px; text-transform:uppercase; letter-spacing:0.05em;">
            ${ICONS.award} Top OJT Hours
          </div>
          <div class="row">
            ${topLeaders.map((x, idx) => `<span class="badge ${idx === 0 ? "badge-emerald" : "badge-neutral"}">#${idx + 1} ${esc(x.s.name)} · ${formatHours(x.mins)}</span>`).join("")}
          </div>
        </div>
      </div>` : ""}

    <div class="row-between" style="margin-bottom: 12px;">
      <div class="row" style="flex:1; min-width:260px;">
        <input type="text" id="admin-stu-search" value="${esc(state.studentSearch)}" placeholder="Search name, college, email, phone..." style="max-width:260px;" />
        <select id="stu-status-filter" style="width:auto;">
          <option value="all" ${state.studentStatusFilter === "all" ? "selected" : ""}>All Status</option>
          <option value="active" ${state.studentStatusFilter === "active" ? "selected" : ""}>Active Today</option>
          <option value="completed" ${state.studentStatusFilter === "completed" ? "selected" : ""}>Completed Today</option>
          <option value="absent" ${state.studentStatusFilter === "absent" ? "selected" : ""}>Absent Today</option>
          <option value="unassigned" ${state.studentStatusFilter === "unassigned" ? "selected" : ""}>Unassigned</option>
        </select>
        <select id="stu-group-filter" style="width:auto;">
          <option value="all">All Groups</option>
          ${state.db.groups.map(g => `<option value="${esc(g.id)}" ${state.studentGroupFilter === g.id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}
        </select>
      </div>
      <div class="row">
        <button class="btn btn-sm" id="btn-export-students">${ICONS.download} Students CSV</button>
        <button class="btn btn-sm" id="btn-export-att">${ICONS.download} Attendance CSV</button>
        <button class="btn btn-sm" id="btn-export-logs">${ICONS.download} Proofs CSV</button>
        <button class="btn btn-sm btn-primary" id="btn-add-student">${ICONS.plus} Add Student</button>
      </div>
    </div>

    <div class="table-wrap stagger-in">
      <table>
        <thead>
          <tr>
            <th>Student</th>
            <th>Stream & Area</th>
            <th>Group(s)</th>
            <th>Today</th>
            <th>OJT Hours (${cfg.targetHours}h)</th>
            <th>Proofs</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.length ? filtered.map(s => {
            const grps = getStudentGroups(s.id);
            const tRec = getTodayAttendance(s.id);
            const mins = getStudentTotalMins(s.id);
            const pct = Math.min(100, Math.round((mins / (cfg.targetHours * 60)) * 100));
            const logCnt = state.db.workLogs.filter(l => l.studentId === s.id).length;
            return `
              <tr>
                <td data-label="Student">
                  <div class="row" style="flex-wrap:nowrap;">
                    <div class="avatar">${esc(initials(s.name))}</div>
                    <div>
                      <strong>${esc(s.name)}</strong>
                      <div style="font-size:11.5px; color:var(--text-dim);">${esc(s.phone || s.email || "")}</div>
                    </div>
                  </div>
                </td>
                <td data-label="Stream">
                  <div>${esc(s.stream || "—")}</div>
                  <div style="font-size:11.5px; color:var(--text-dim);">${esc(s.area || s.college || "")}</div>
                </td>
                <td data-label="Group">
                  ${grps.length ? grps.map(g => `<span class="badge badge-accent" style="margin:2px;">${esc(g.name)}</span>`).join("") : `<span style="color:var(--text-dim);">Unassigned</span>`}
                </td>
                <td data-label="Today">
                  ${tRec?.status === "Active"
                    ? `<span class="badge badge-emerald"><span class="pulse-dot"></span> In ${esc(tRec.checkIn)}</span>`
                    : tRec?.status === "Completed"
                    ? `<span class="badge badge-accent">Done (${formatHours(tRec.durationMins)})</span>`
                    : `<span class="badge badge-neutral">Absent</span>`}
                </td>
                <td data-label="Hours" style="min-width:125px;">
                  <div style="font-size:12px; margin-bottom:4px;"><strong>${formatHours(mins)}</strong> (${pct}%)</div>
                  <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
                </td>
                <td data-label="Proofs"><strong>${logCnt}</strong></td>
                <td class="td-actions">
                  <div class="row" style="flex-wrap:nowrap; gap:6px;">
                    <button class="btn btn-sm btn-stu-att" data-stu-id="${esc(s.id)}" title="Manual Attendance">${ICONS.calendar}</button>
                    <button class="btn btn-sm btn-stu-pdf" data-stu-id="${esc(s.id)}" title="Download PDF Report with Proofs">${ICONS.fileText}</button>
                    <button class="btn btn-sm btn-primary btn-inspect-student" data-stu-id="${esc(s.id)}">View</button>
                  </div>
                </td>
              </tr>`;
          }).join("") : `<tr><td colspan="7" style="text-align:center; padding:28px; color:var(--text-muted);">No students match the current filter.</td></tr>`}
        </tbody>
      </table>
    </div>
  `;

  container.querySelector("#admin-stu-search").oninput = e => {
    state.studentSearch = e.target.value;
    renderAdminStudentsTab(container);
    const inp = container.querySelector("#admin-stu-search");
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  };
  container.querySelector("#stu-status-filter").onchange = e => { state.studentStatusFilter = e.target.value; renderAdminStudentsTab(container); };
  container.querySelector("#stu-group-filter").onchange = e => { state.studentGroupFilter = e.target.value; renderAdminStudentsTab(container); };
  container.querySelector("#btn-add-student").onclick = () => openAddStudentModal();
  container.querySelectorAll(".btn-inspect-student").forEach(b => b.onclick = () => openStudentInspectorModal(b.dataset.stuId));
  container.querySelectorAll(".btn-stu-pdf").forEach(b => b.onclick = () => triggerIndividualPdf(b.dataset.stuId));
  container.querySelectorAll(".btn-stu-att").forEach(b => b.onclick = () => openManualAttendanceModal(b.dataset.stuId));

  container.querySelector("#btn-export-students").onclick = () => {
    downloadCSV(`OJT_Students_${todayStr()}.csv`, state.db.students.map(s => ({
      ID: s.id, Name: s.name, Email: s.email, Phone: s.phone, College: s.college,
      Stream: s.stream, Area: s.area, Interest: s.interest,
      Groups: getStudentGroups(s.id).map(g => g.name).join(" | "),
      TotalHours: formatHours(getStudentTotalMins(s.id))
    })));
  };
  container.querySelector("#btn-export-att").onclick = () => {
    downloadCSV(`OJT_Attendance_${todayStr()}.csv`, state.db.attendance.map(a => ({
      Date: a.date, Student: getStudentById(a.studentId)?.name || a.studentId,
      CheckIn: a.checkIn, CheckOut: a.checkOut, DurationMinutes: a.durationMins, Status: a.status
    })));
  };
  container.querySelector("#btn-export-logs").onclick = () => {
    downloadCSV(`OJT_WorkLogs_${todayStr()}.csv`, state.db.workLogs.map(l => ({
      Date: l.date, Student: getStudentById(l.studentId)?.name || l.studentId,
      Group: state.db.groups.find(g => g.id === l.groupId)?.name || "Individual",
      WorkDone: l.workDone, Learned: l.learned, Outcome: l.outcome,
      ReviewStatus: l.reviewStatus || "Pending", MentorRemark: l.mentorRemark || "",
      ProofLink: l.proofUrl && !l.proofUrl.startsWith("data:") ? l.proofUrl : (l.proofName || "")
    })));
  };
}

/* --- Admin Tab 3: Centralized Proof Review Hub --- */
function renderAdminProofsTab(container) {
  const list = state.db.workLogs.filter(l => {
    const status = l.reviewStatus || "Pending";
    if (state.proofStatusFilter !== "all" && status !== state.proofStatusFilter) return false;
    if (state.proofGroupFilter !== "all" && l.groupId !== state.proofGroupFilter) return false;
    if (state.proofDateFilter && l.date !== state.proofDateFilter) return false;
    return true;
  });

  container.innerHTML = `
    <div class="row-between" style="margin-bottom:14px;">
      <div class="row">
        ${["all", "Pending", "Approved", "Needs Revision"].map(st => `
          <button class="btn btn-sm ${state.proofStatusFilter === st ? "btn-primary" : ""}" data-pfilter="${st}">
            ${st === "all" ? `All (${state.db.workLogs.length})` : st}
          </button>`).join("")}
      </div>
      <div class="row">
        <select id="proof-group-filter" style="width:auto;">
          <option value="all">All Groups</option>
          ${state.db.groups.map(g => `<option value="${esc(g.id)}" ${state.proofGroupFilter === g.id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}
        </select>
        <input type="date" id="proof-date-filter" value="${esc(state.proofDateFilter)}" style="width:auto;" />
        ${state.proofDateFilter ? `<button class="btn btn-sm btn-ghost" id="proof-clear-date">Clear</button>` : ""}
      </div>
    </div>

    ${list.length
      ? `<div class="grid-2">${list.map(l => renderWorkLogCard(l, true)).join("")}</div>`
      : `<div class="empty-state">No work proofs match this filter.</div>`}
  `;

  container.querySelectorAll("[data-pfilter]").forEach(b => {
    b.onclick = () => { state.proofStatusFilter = b.dataset.pfilter; renderAdminProofsTab(container); };
  });
  container.querySelector("#proof-group-filter").onchange = e => { state.proofGroupFilter = e.target.value; renderAdminProofsTab(container); };
  container.querySelector("#proof-date-filter").onchange = e => { state.proofDateFilter = e.target.value; renderAdminProofsTab(container); };
  const clr = container.querySelector("#proof-clear-date");
  if (clr) clr.onclick = () => { state.proofDateFilter = ""; renderAdminProofsTab(container); };

  attachProofLightbox(container);
  attachReviewHandlers(container, () => render());
}

/* --- Admin Tab 4: Daily Feedback --- */
function renderAdminFeedbackTab(container) {
  const list = state.db.feedbacks.filter(f => {
    if (state.feedbackFilter === "flagged" && !f.needsHelp) return false;
    if (state.feedbackDateFilter && f.date !== state.feedbackDateFilter) return false;
    return true;
  });

  container.innerHTML = `
    <div class="row-between" style="margin-bottom:14px;">
      <div class="row">
        <button class="btn btn-sm ${state.feedbackFilter === "all" ? "btn-primary" : ""}" id="fb-all">All Reflections (${state.db.feedbacks.length})</button>
        <button class="btn btn-sm ${state.feedbackFilter === "flagged" ? "btn-rose" : ""}" id="fb-flagged">${ICONS.flag} Needs Mentor Help</button>
        <input type="date" id="fb-date-filter" value="${esc(state.feedbackDateFilter)}" style="width:auto;" />
      </div>
      <button class="btn btn-sm" id="btn-export-fb">${ICONS.download} Export Feedback CSV</button>
    </div>

    ${list.length
      ? `<div class="grid-2">${list.map(f => renderFeedbackCard(f, true)).join("")}</div>`
      : `<div class="empty-state">No feedback entries match this filter.</div>`}
  `;

  container.querySelector("#fb-all").onclick = () => { state.feedbackFilter = "all"; render(); };
  container.querySelector("#fb-flagged").onclick = () => { state.feedbackFilter = "flagged"; render(); };
  container.querySelector("#fb-date-filter").onchange = e => { state.feedbackDateFilter = e.target.value; renderAdminFeedbackTab(container); };
  container.querySelector("#btn-export-fb").onclick = () => {
    downloadCSV(`OJT_DailyFeedback_${todayStr()}.csv`, state.db.feedbacks.map(f => ({
      Date: f.date, Student: getStudentById(f.studentId)?.name || f.studentId,
      Mood: f.mood, LearningScore: f.learningScore, HowLearned: f.howLearned,
      Challenges: f.challenges, HowTackled: f.howTackled, NeedsHelp: f.needsHelp ? "YES" : "No"
    })));
  };
}

/* --- Admin Tab 5: Announcements / Daily Briefings --- */
function renderAdminNoticesTab(container) {
  const notices = state.db.notices || [];
  container.innerHTML = `
    <div class="grid-2" style="align-items:start;">
      <form class="card stack stagger-in" id="notice-form">
        <h3 style="margin:0; font-size:16px;">Post Announcement to All Students</h3>
        <div class="field"><label>Title *</label><input type="text" id="nt-title" required placeholder="e.g., Saturday Orientation at 10 AM" /></div>
        <div class="field"><label>Details</label><textarea id="nt-body" placeholder="Important instructions, venue, or reminder..."></textarea></div>
        <div class="field">
          <label>Priority</label>
          <select id="nt-prio">
            <option value="Normal">Normal Notice</option>
            <option value="High">High Priority Alert</option>
          </select>
        </div>
        <button type="submit" class="btn btn-primary">${ICONS.bell} Publish Announcement</button>
      </form>

      <div class="card stack stagger-in">
        <div class="row-between">
          <h3 style="margin:0; font-size:16px;">Published Notices (${notices.length})</h3>
        </div>
        ${notices.length ? notices.map(n => `
          <div class="log-card">
            <div class="row-between">
              <div class="row">
                <strong>${esc(n.title)}</strong>
                ${n.priority === "High" ? `<span class="badge badge-rose">High</span>` : `<span class="badge badge-neutral">Normal</span>`}
              </div>
              <button class="btn btn-sm btn-ghost btn-del-notice" data-nid="${esc(n.id)}" title="Delete">${ICONS.trash}</button>
            </div>
            ${n.body ? `<p style="margin:6px 0 0; font-size:13px; color:var(--text-muted);">${esc(n.body)}</p>` : ""}
            <div style="margin-top:6px; font-size:11px; color:var(--text-dim);">${esc(n.createdAt)} · ${esc(n.author || "Admin")}</div>
          </div>`).join("") : `<div class="empty-state">No announcements posted yet.</div>`}
      </div>
    </div>
  `;

  container.querySelector("#notice-form").onsubmit = async e => {
    e.preventDefault();
    try {
      state.db = await API.createNotice({
        title: container.querySelector("#nt-title").value.trim(),
        body: container.querySelector("#nt-body").value.trim(),
        priority: container.querySelector("#nt-prio").value,
        author: "Admin"
      });
      toast("Announcement published!", "success");
      notifyIfV1Fallback();
      render();
    } catch (err) {
      toast(err.message, "error");
    }
  };

  container.querySelectorAll(".btn-del-notice").forEach(b => {
    b.onclick = async () => {
      try {
        state.db = await API.deleteNotice(b.dataset.nid);
        toast("Announcement deleted", "info");
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    };
  });
}

/* --- Admin Tab 6: Google Drive Storage & Settings --- */
function renderAdminSettingsTab(container) {
  const cfg = getConfig();
  const ds = state.driveStatus;

  container.innerHTML = `
    <div class="drive-card stagger-in" style="margin-bottom:14px;">
      <div class="row-between">
        <div class="row" style="gap:12px;">
          <div style="color:var(--emerald);">${ICONS.hardDrive}</div>
          <div>
            <strong style="font-size:15px;">Google Drive Proof Storage (${esc(ds?.folderName || "OJT_Work_Proofs")})</strong>
            <div style="font-size:12.5px; color:var(--text-muted);">
              ${ds?.ok && !ds.legacyV1
                ? `Connected live to Google Drive & Sheet: <strong>${esc(ds.sheetName || "Database")}</strong>`
                : ds?.legacyV1
                ? `Connected to live Google Sheets & Drive (Code.gs v1). Re-deploy updated <code>backend/Code.gs</code> to unlock Drive links & full cross-device sync for Notices, Reviews, Edits & Passwords.`
                : isLiveMode()
                ? `Live Web App URL configured. Click "Test Drive Connection" to verify status.`
                : `Demo Mode active (local storage).`}
            </div>
          </div>
        </div>
        <div class="row">
          ${ds?.folderUrl ? `<a class="btn btn-sm" href="${esc(ds.folderUrl)}" target="_blank" rel="noopener">${ICONS.external} Open Drive Folder</a>` : ""}
          ${ds?.sheetUrl ? `<a class="btn btn-sm" href="${esc(ds.sheetUrl)}" target="_blank" rel="noopener">${ICONS.external} Open Google Sheet</a>` : ""}
          <button type="button" class="btn btn-sm btn-emerald" id="btn-test-drive">${ICONS.refresh} Test Drive Connection</button>
        </div>
      </div>
    </div>

    <div class="grid-2" style="align-items:start;">
      <form class="card stack stagger-in" id="settings-form">
        <h3 style="margin:0; font-size:16px;">Google Apps Script & App Settings</h3>

        <div class="field">
          <label>Google Apps Script Web App URL (Live Drive + Sheet Sync)</label>
          <input type="url" id="cfg-gas" value="${esc(cfg.gasWebAppUrl)}" placeholder="https://script.google.com/macros/s/.../exec" />
        </div>

        <div class="field">
          <label>OJT Registration Google Form URL</label>
          <input type="url" id="cfg-form" value="${esc(cfg.registrationFormUrl)}" placeholder="https://docs.google.com/forms/d/e/.../viewform" />
        </div>

        <div class="grid-2">
          <div class="field"><label>Programme Name</label><input type="text" id="cfg-appname" value="${esc(cfg.appName)}" /></div>
          <div class="field"><label>Organisation Name</label><input type="text" id="cfg-org" value="${esc(cfg.orgName)}" /></div>
        </div>

        <div class="grid-2">
          <div class="field"><label>OJT Target Hours</label><input type="number" id="cfg-hours" min="10" max="1000" value="${esc(cfg.targetHours)}" /></div>
          <div class="field"><label>Change Admin Password</label><input type="password" id="cfg-pin" value="" placeholder="Leave blank to keep current password" autocomplete="new-password" /></div>
        </div>

        <div class="row">
          <button type="submit" class="btn btn-primary">${ICONS.checkCircle} Save & Sync Now</button>
          <button type="button" class="btn" id="btn-reset-demo">Reset Local Demo Data</button>
        </div>
      </form>

      <div class="card stack stagger-in">
        <h3 style="margin:0; font-size:16px;">Upgrade Your Live Apps Script to v2 (1 Min)</h3>
        <p style="margin:0; font-size:13px; color:var(--text-muted);">
          Your current <code>/exec</code> URL is already live! To sync <strong>passwords across devices, Notices, Mentor Proof Reviews, Group/Task Edits &amp; Drive folder links</strong> straight to your Sheet:
        </p>
        <ol style="margin:0; padding-left:18px; color:var(--text-muted); font-size:13px; display:flex; flex-direction:column; gap:7px;">
          <li>Open your Apps Script project (<strong>Extensions → Apps Script</strong> in your Sheet).</li>
          <li>Replace all code with the updated <code>backend/Code.gs</code> file.</li>
          <li>Click <strong>Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy</strong>.</li>
          <li>Your exact same <code>/exec</code> URL stays active — no URL changes needed!</li>
        </ol>
      </div>
    </div>
  `;

  container.querySelector("#btn-test-drive").onclick = () => checkDriveStatus(true);
  container.querySelector("#settings-form").onsubmit = async e => {
    e.preventDefault();
    const newPin = container.querySelector("#cfg-pin").value.trim();
    const updates = {
      gasWebAppUrl: container.querySelector("#cfg-gas").value.trim(),
      registrationFormUrl: container.querySelector("#cfg-form").value.trim(),
      appName: container.querySelector("#cfg-appname").value.trim() || "Aaramb OJT",
      orgName: container.querySelector("#cfg-org").value.trim() || "NGO",
      targetHours: Number(container.querySelector("#cfg-hours").value) || 120
    };
    if (newPin) updates.adminPin = newPin;
    saveConfig(updates);
    toast("Settings saved! Syncing...", "success");
    await syncData(false);
    await checkDriveStatus(false);
  };
  container.querySelector("#btn-reset-demo").onclick = () => {
    state.db = resetLocalDemoDB();
    toast("Local demo workspace reset cleanly.", "info");
    render();
  };
}

/* ==========================================================================
   SHARED CARD RENDERERS
   ========================================================================== */
function renderWorkLogCard(log, allowReview = false) {
  const stu = getStudentById(log.studentId);
  const grp = state.db.groups.find(g => g.id === log.groupId);
  const task = state.db.tasks.find(t => t.id === log.taskId);
  const rev = log.reviewStatus || "Pending";
  const revBadge = rev === "Approved"
    ? `<span class="badge badge-emerald">${ICONS.check} Approved</span>`
    : rev === "Needs Revision"
      ? `<span class="badge badge-rose">Needs Revision</span>`
      : `<span class="badge badge-amber">Pending Review</span>`;

  let proofHtml = "";
  if (log.proofUrl) {
    const isBase64Img = log.proofUrl.startsWith("data:image");
    const drive = isDriveUrl(log.proofUrl);
    const viewHref = drive ? getDriveViewUrl(log.proofUrl) : log.proofUrl;
    const isDirectImg = isBase64Img || log.proofType === "image" || drive || /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(log.proofUrl);

    if (isDirectImg && !log.proofUrl.startsWith("data:application/pdf")) {
      const thumbSrc = drive ? getDriveThumbnailUrl(log.proofUrl, 1200) : log.proofUrl;
      proofHtml = `
        <img src="${esc(thumbSrc)}" class="proof-thumb proof-zoom" data-view-url="${esc(viewHref)}" alt="${esc(log.proofName || "Work proof")}" onerror="this.style.display='none';" />
        ${!isBase64Img ? `<a class="btn btn-sm" style="margin-top:7px;" href="${esc(viewHref)}" target="_blank" rel="noopener">${ICONS.external} Open in Google Drive: ${esc(log.proofName || "Proof")}</a>` : ""}
      `;
    } else {
      proofHtml = `<a class="btn btn-sm" style="margin-top:9px;" href="${esc(viewHref)}" target="_blank" rel="noopener">${ICONS.link} View Proof: ${esc(log.proofName || "Open Link")}</a>`;
    }
  }

  return `
    <article class="log-card">
      <div class="row-between">
        <div class="row">
          <div class="avatar" style="width:28px;height:28px;font-size:10.5px;">${esc(initials(stu?.name || "?"))}</div>
          <div>
            <strong style="font-size:13.5px;">${esc(stu?.name || "Student")}</strong>
            <div style="font-size:11.5px; color:var(--text-dim);">${esc(log.timestamp || log.date)}</div>
          </div>
        </div>
        <div class="row">
          ${grp ? `<span class="badge badge-accent">${esc(grp.name)}</span>` : ""}
          ${task ? `<span class="badge badge-neutral">${esc(task.title)}</span>` : ""}
          ${revBadge}
        </div>
      </div>

      <p style="margin:10px 0 0; font-size:13.5px;">${esc(log.workDone)}</p>

      <div class="log-section">
        <div class="mini-box"><div class="mini-title">What Was Learned</div><p>${esc(log.learned)}</p></div>
        <div class="mini-box"><div class="mini-title">Outcome / Result</div><p>${esc(log.outcome)}</p></div>
      </div>
      ${proofHtml}
      ${log.mentorRemark ? `<div class="mentor-remark"><strong>Mentor Remark:</strong> ${esc(log.mentorRemark)}</div>` : ""}
      ${allowReview ? `
        <div class="review-bar">
          <span style="font-size:11.5px; color:var(--text-dim);">Mentor Review</span>
          <div class="row" style="gap:6px;">
            <button type="button" class="btn btn-sm btn-emerald btn-rev-approve" data-lid="${esc(log.id)}">${ICONS.check} Approve</button>
            <button type="button" class="btn btn-sm btn-rose btn-rev-revise" data-lid="${esc(log.id)}">Needs Revision</button>
            <button type="button" class="btn btn-sm btn-rev-remark" data-lid="${esc(log.id)}">${ICONS.edit} Remark</button>
          </div>
        </div>` : ""}
    </article>
  `;
}

function attachReviewHandlers(scope, onDone) {
  scope.querySelectorAll(".btn-rev-approve").forEach(btn => {
    btn.onclick = async () => {
      const log = state.db.workLogs.find(l => l.id === btn.dataset.lid);
      state.db = await API.reviewWorkLog(btn.dataset.lid, "Approved", log?.mentorRemark || "Good work!");
      toast("Proof approved", "success");
      notifyIfV1Fallback();
      onDone();
    };
  });
  scope.querySelectorAll(".btn-rev-revise").forEach(btn => {
    btn.onclick = () => openRemarkModal(btn.dataset.lid, "Needs Revision", onDone);
  });
  scope.querySelectorAll(".btn-rev-remark").forEach(btn => {
    btn.onclick = () => {
      const log = state.db.workLogs.find(l => l.id === btn.dataset.lid);
      openRemarkModal(btn.dataset.lid, log?.reviewStatus || "Approved", onDone);
    };
  });
}

function renderFeedbackCard(fb, showStudent = false) {
  const stu = getStudentById(fb.studentId);
  const moodEmoji = { Energized: "⚡", Good: "😊", Okay: "🙂", Tired: "😴", Stuck: "🧩" }[fb.mood] || "✨";

  return `
    <article class="log-card">
      <div class="row-between">
        <div class="row">
          ${showStudent ? `<div class="avatar" style="width:28px;height:28px;font-size:10.5px;">${esc(initials(stu?.name || "?"))}</div><strong>${esc(stu?.name || "Student")}</strong>` : ""}
          <span class="badge badge-accent">${moodEmoji} ${esc(fb.mood)}</span>
          <span class="badge badge-neutral">Learning: ${esc(fb.learningScore)}/5</span>
          ${fb.needsHelp ? `<span class="badge badge-rose">${ICONS.flag} Needs Help</span>` : ""}
        </div>
        <span style="font-size:11.5px; color:var(--text-dim);">${esc(fb.date)}</span>
      </div>

      <div class="stack" style="gap:7px; margin-top:10px; font-size:13px;">
        <div><span style="color:var(--text-dim);">How learned:</span> ${esc(fb.howLearned)}</div>
        <div><span style="color:var(--text-dim);">Challenges:</span> ${esc(fb.challenges || "None reported")}</div>
        <div><span style="color:var(--text-dim);">How tackled:</span> ${esc(fb.howTackled || "—")}</div>
      </div>
    </article>
  `;
}

function attachProofLightbox(scope) {
  scope.querySelectorAll(".proof-zoom").forEach(img => {
    img.onclick = () => {
      const extUrl = img.dataset.viewUrl;
      openModal(`
        <div class="row-between" style="margin-bottom:10px;">
          <strong>Proof Preview</strong>
          <div class="row">
            ${extUrl && !extUrl.startsWith("data:") ? `<a class="btn btn-sm" href="${esc(extUrl)}" target="_blank" rel="noopener">${ICONS.external} Open in Drive</a>` : ""}
            <button class="btn btn-sm btn-ghost modal-close">${ICONS.x}</button>
          </div>
        </div>
        <img src="${esc(img.src)}" style="width:100%; border-radius:14px; max-height:76vh; object-fit:contain;" />
      `);
    };
  });
}

/* ==========================================================================
   MODALS & INSPECTORS
   ========================================================================== */
function openModal(innerHtml, isDrawer = false) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop" id="active-backdrop">
      <div class="${isDrawer ? "drawer-panel" : "modal-panel"}" role="dialog" aria-modal="true">
        ${innerHtml}
      </div>
    </div>
  `;
  const backdrop = root.querySelector("#active-backdrop");
  backdrop.onclick = e => { if (e.target === backdrop) closeModal(); };
  root.querySelectorAll(".modal-close").forEach(b => (b.onclick = closeModal));
  return root.querySelector(isDrawer ? ".drawer-panel" : ".modal-panel");
}

function closeModal() {
  document.getElementById("modal-root").innerHTML = "";
}

function openRemarkModal(logId, defaultStatus, onDone) {
  const log = state.db.workLogs.find(l => l.id === logId);
  const panel = openModal(`
    <div class="row-between" style="margin-bottom:12px;">
      <h3 style="margin:0;">Mentor Proof Review</h3>
      <button class="btn btn-sm btn-ghost modal-close">${ICONS.x}</button>
    </div>
    <form id="remark-form" class="stack">
      <div class="field">
        <label>Review Status</label>
        <select id="rm-status">
          ${["Approved", "Needs Revision", "Pending"].map(st => `<option value="${st}" ${st === defaultStatus ? "selected" : ""}>${st}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label>Mentor Remark / Feedback</label>
        <textarea id="rm-text" placeholder="Write clear appreciation or what needs to be fixed...">${esc(log?.mentorRemark || "")}</textarea>
      </div>
      <button type="submit" class="btn btn-primary">${ICONS.checkCircle} Save Review</button>
    </form>
  `);
  panel.querySelector("#remark-form").onsubmit = async e => {
    e.preventDefault();
    try {
      state.db = await API.reviewWorkLog(logId, panel.querySelector("#rm-status").value, panel.querySelector("#rm-text").value.trim());
      closeModal();
      toast("Mentor review saved", "success");
      notifyIfV1Fallback();
      if (onDone) onDone();
    } catch (err) {
      toast(err.message, "error");
    }
  };
}

function openManualAttendanceModal(studentId) {
  const stu = getStudentById(studentId);
  if (!stu) return;
  const panel = openModal(`
    <div class="row-between" style="margin-bottom:12px;">
      <div>
        <h3 style="margin:0;">Manual Attendance Entry</h3>
        <div style="font-size:12.5px; color:var(--text-muted);">${esc(stu.name)}</div>
      </div>
      <button class="btn btn-sm btn-ghost modal-close">${ICONS.x}</button>
    </div>
    <form id="manual-att-form" class="stack">
      <div class="field"><label>Date *</label><input type="date" id="ma-date" value="${todayStr()}" required /></div>
      <div class="grid-2">
        <div class="field"><label>Check In Time *</label><input type="text" id="ma-in" value="09:30" required placeholder="HH:MM (24h)" /></div>
        <div class="field"><label>Check Out Time (leave blank if Active)</label><input type="text" id="ma-out" value="13:30" placeholder="HH:MM (24h)" /></div>
      </div>
      <button type="submit" class="btn btn-emerald btn-lg">${ICONS.checkCircle} Save Attendance Session</button>
    </form>
  `);
  panel.querySelector("#manual-att-form").onsubmit = async e => {
    e.preventDefault();
    try {
      const checkOut = panel.querySelector("#ma-out").value.trim();
      state.db = await API.manualAttendance({
        studentId: stu.id,
        date: panel.querySelector("#ma-date").value,
        checkIn: panel.querySelector("#ma-in").value.trim(),
        checkOut,
        status: checkOut ? "Completed" : "Active"
      });
      closeModal();
      toast("Attendance session recorded!", "success");
      notifyIfV1Fallback();
      render();
    } catch (err) {
      toast(err.message, "error");
    }
  };
}

function openFeedbackCheckoutModal(student, performCheckout = true) {
  let selectedMood = "Good";
  let selectedScore = 4;

  const panel = openModal(`
    <div class="row-between" style="margin-bottom:10px;">
      <div>
        <h3 style="margin:0;">${performCheckout ? "Check Out & Daily Reflection" : "Daily Learning Feedback"}</h3>
        <div style="font-size:12.5px; color:var(--text-muted);">${esc(student.name)} · ${esc(todayStr())}</div>
      </div>
      <button class="btn btn-sm btn-ghost modal-close">${ICONS.x}</button>
    </div>

    <form id="fb-form" class="stack" style="margin-top:12px;">
      <div class="field">
        <label>How are you feeling after today's OJT work?</label>
        <div class="mood-grid">
          ${[["Energized", "⚡"], ["Good", "😊"], ["Okay", "🙂"], ["Tired", "😴"], ["Stuck", "🧩"]].map(([m, em]) => `
            <button type="button" class="mood-btn ${m === selectedMood ? "selected" : ""}" data-mood="${m}">
              <span class="emoji">${em}</span><span>${m}</span>
            </button>`).join("")}
        </div>
      </div>

      <div class="field">
        <label>Rate today's learning depth (1 to 5)</label>
        <div class="row">
          ${[1, 2, 3, 4, 5].map(n => `<button type="button" class="btn btn-sm score-btn ${n === selectedScore ? "btn-primary" : ""}" data-score="${n}">${n} ★</button>`).join("")}
        </div>
      </div>

      <div class="field"><label>How and what did you learn today? *</label><textarea id="fb-learned" required placeholder="What clicked for you today and how did you learn it?"></textarea></div>
      <div class="field"><label>What challenges did you face?</label><textarea id="fb-challenges" placeholder="Technical, communication, or workflow obstacles..."></textarea></div>
      <div class="field"><label>How did you tackle or solve them?</label><textarea id="fb-tackled" placeholder="Steps you tried, peer help, or workarounds..."></textarea></div>
      <label class="row" style="cursor:pointer; font-size:13px;">
        <input type="checkbox" id="fb-help" style="width:auto;" />
        <span>Flag for NGO Mentor / Coordinator guidance tomorrow</span>
      </label>

      <button type="submit" class="btn btn-emerald btn-lg" id="btn-save-fb">
        ${ICONS.checkCircle} ${performCheckout ? "Submit Feedback & Complete Check-Out" : "Save Daily Reflection"}
      </button>
    </form>
  `);

  panel.querySelectorAll(".mood-btn").forEach(b => {
    b.onclick = () => {
      selectedMood = b.dataset.mood;
      panel.querySelectorAll(".mood-btn").forEach(x => x.classList.toggle("selected", x === b));
    };
  });
  panel.querySelectorAll(".score-btn").forEach(b => {
    b.onclick = () => {
      selectedScore = Number(b.dataset.score);
      panel.querySelectorAll(".score-btn").forEach(x => x.classList.toggle("btn-primary", x === b));
    };
  });
  panel.querySelector("#fb-form").onsubmit = async e => {
    e.preventDefault();
    const btn = panel.querySelector("#btn-save-fb");
    try {
      btn.disabled = true;
      btn.textContent = "Submitting...";
      state.db = await API.checkOutWithFeedback({
        studentId: student.id, performCheckout, mood: selectedMood, learningScore: selectedScore,
        howLearned: panel.querySelector("#fb-learned").value.trim(),
        challenges: panel.querySelector("#fb-challenges").value.trim(),
        howTackled: panel.querySelector("#fb-tackled").value.trim(),
        needsHelp: panel.querySelector("#fb-help").checked
      });
      closeModal();
      toast(performCheckout ? "Checked out & daily feedback saved!" : "Daily feedback saved!", "success");
      render();
    } catch (err) {
      toast(err.message, "error");
      btn.disabled = false;
    }
  };
}

function openCreateGroupModal(editGroup = null) {
  const chosen = new Set(editGroup ? editGroup.memberIds : []);

  const panel = openModal(`
    <div class="row-between" style="margin-bottom:12px;">
      <h3 style="margin:0;">${editGroup ? `Edit Group: ${esc(editGroup.name)}` : "Create New OJT Group"}</h3>
      <button class="btn btn-sm btn-ghost modal-close">${ICONS.x}</button>
    </div>

    <form id="group-form" class="stack">
      <div class="grid-2">
        <div class="field"><label>Group Name *</label><input type="text" id="grp-name" required value="${esc(editGroup?.name || "")}" placeholder="e.g., Vasind Media & Design Squad" /></div>
        <div class="field"><label>Work Track / Focus</label><input type="text" id="grp-track" value="${esc(editGroup?.track || "")}" placeholder="e.g., IT Lab / Outreach / HR" /></div>
      </div>
      <div class="field"><label>Group Objective & Scope</label><textarea id="grp-desc" placeholder="What work is this group responsible for?">${esc(editGroup?.description || "")}</textarea></div>

      <div class="field">
        <label>Select Students for this Group (<span id="chosen-count">${chosen.size}</span> selected)</label>
        <input type="text" id="picker-search" placeholder="Filter students..." style="margin-bottom:6px;" />
        <div class="picker-list" id="picker-list"></div>
      </div>

      <button type="submit" class="btn btn-primary btn-lg">
        ${ICONS.checkCircle} ${editGroup ? "Save Group Changes" : "Create Group"}
      </button>
    </form>
  `);

  function renderPicker(filter = "") {
    const q = filter.toLowerCase();
    const listEl = panel.querySelector("#picker-list");
    const matches = state.db.students.filter(s => `${s.name} ${s.stream} ${s.area}`.toLowerCase().includes(q));
    listEl.innerHTML = matches.length ? matches.map(s => {
      const isSel = chosen.has(s.id);
      return `
        <div class="picker-item ${isSel ? "checked" : ""}" data-sid="${esc(s.id)}">
          <div class="row">
            <div class="avatar" style="width:28px;height:28px;font-size:10.5px;">${esc(initials(s.name))}</div>
            <div>
              <strong style="font-size:13px;">${esc(s.name)}</strong>
              <div style="font-size:11.5px; color:var(--text-dim);">${esc(s.stream || "")} · ${esc(s.area || "")}</div>
            </div>
          </div>
          <span class="badge ${isSel ? "badge-accent" : "badge-neutral"}">${isSel ? "Selected" : "Select"}</span>
        </div>`;
    }).join("") : `<div style="padding:12px; text-align:center; color:var(--text-dim); font-size:12.5px;">No students found yet.</div>`;

    listEl.querySelectorAll(".picker-item").forEach(item => {
      item.onclick = () => {
        const sid = item.dataset.sid;
        if (chosen.has(sid)) chosen.delete(sid); else chosen.add(sid);
        panel.querySelector("#chosen-count").textContent = chosen.size;
        renderPicker(panel.querySelector("#picker-search").value);
      };
    });
  }

  renderPicker();
  panel.querySelector("#picker-search").oninput = e => renderPicker(e.target.value);

  panel.querySelector("#group-form").onsubmit = async e => {
    e.preventDefault();
    const name = panel.querySelector("#grp-name").value.trim();
    const track = panel.querySelector("#grp-track").value.trim() || "General OJT";
    const description = panel.querySelector("#grp-desc").value.trim();
    const memberIds = Array.from(chosen);
    try {
      if (editGroup) {
        state.db = await API.updateGroupMembers(editGroup.id, memberIds);
        state.db = await API.updateGroup(editGroup.id, { name, track, description, memberIds });
        toast("Group updated!", "success");
        notifyIfV1Fallback();
        closeModal();
        render();
        openGroupInspectorModal();
      } else {
        state.db = await API.createGroup({ name, track, description, memberIds });
        toast("New student group created!", "success");
        closeModal();
        render();
      }
    } catch (err) {
      toast(err.message, "error");
    }
  };
}

function openAssignTaskModal(groupId, reopenInspector = false, editTask = null) {
  const grp = state.db.groups.find(g => g.id === groupId);
  if (!grp) return;

  const panel = openModal(`
    <div class="row-between" style="margin-bottom:12px;">
      <div>
        <h3 style="margin:0;">${editTask ? "Edit Group Task" : "Assign Work to Group"}</h3>
        <div style="font-size:12.5px; color:var(--text-muted);">${esc(grp.name)}</div>
      </div>
      <button class="btn btn-sm btn-ghost modal-close">${ICONS.x}</button>
    </div>

    <form id="task-form" class="stack">
      <div class="field"><label>Task Title *</label><input type="text" id="tsk-title" required value="${esc(editTask?.title || "")}" placeholder="e.g., Prepare 10-slide CSR Impact Presentation" /></div>
      <div class="field"><label>Work Instructions & Expected Deliverable</label><textarea id="tsk-desc" placeholder="Exact steps, proof expected, and quality checklist...">${esc(editTask?.description || "")}</textarea></div>
      <div class="grid-2">
        <div class="field">
          <label>Priority</label>
          <select id="tsk-prio">
            ${["High", "Normal", "Low"].map(p => `<option value="${p}" ${(editTask?.priority || "Normal") === p ? "selected" : ""}>${p}</option>`).join("")}
          </select>
        </div>
        <div class="field"><label>Target Due Date</label><input type="date" id="tsk-due" value="${esc(editTask?.dueDate || todayStr())}" /></div>
      </div>
      <button type="submit" class="btn btn-primary btn-lg">${ICONS.checkCircle} ${editTask ? "Save Task Changes" : "Assign Task to Group"}</button>
    </form>
  `);

  panel.querySelector("#task-form").onsubmit = async e => {
    e.preventDefault();
    const payload = {
      title: panel.querySelector("#tsk-title").value.trim(),
      description: panel.querySelector("#tsk-desc").value.trim(),
      priority: panel.querySelector("#tsk-prio").value,
      dueDate: panel.querySelector("#tsk-due").value
    };
    try {
      if (editTask) {
        state.db = await API.updateTask(editTask.id, payload);
        toast("Task updated!", "success");
        notifyIfV1Fallback();
      } else {
        state.db = await API.assignTask({ groupId: grp.id, ...payload });
        toast("Task assigned to group!", "success");
      }
      closeModal();
      render();
      if (reopenInspector) openGroupInspectorModal();
    } catch (err) {
      toast(err.message, "error");
    }
  };
}

function openGroupInspectorModal() {
  const grp = state.db.groups.find(g => g.id === state.activeGroupId);
  if (!grp) return;

  const members = (grp.memberIds || []).map(getStudentById).filter(Boolean);
  const tasks = state.db.tasks.filter(t => t.groupId === grp.id);
  const doneTasks = tasks.filter(t => t.status === "Completed").length;
  const pct = tasks.length ? Math.round((doneTasks / tasks.length) * 100) : 0;
  const groupLogs = state.db.workLogs.filter(l => l.groupId === grp.id || (grp.memberIds || []).includes(l.studentId));
  const totalGroupMins = members.reduce((s, m) => s + getStudentTotalMins(m.id), 0);

  const panel = openModal(`
    <div class="row-between" style="align-items:flex-start; margin-bottom:14px;">
      <div>
        <div class="row" style="margin-bottom:6px;">
          <span class="badge badge-accent">${esc(grp.track)}</span>
          <span class="badge badge-emerald">${doneTasks}/${tasks.length} Tasks (${pct}%)</span>
          <span class="badge badge-neutral">${formatHours(totalGroupMins)} combined</span>
        </div>
        <h2 style="margin:0; font-size:20px;">${esc(grp.name)}</h2>
        <p style="margin:4px 0 0; color:var(--text-muted); font-size:13px;">${esc(grp.description)}</p>
      </div>
      <div class="row">
        <button class="btn btn-sm btn-emerald" id="insp-pdf-group">${ICONS.fileText} Group PDF w/ Proofs</button>
        <button class="btn btn-sm" id="insp-edit-members">${ICONS.edit} Edit</button>
        <button class="btn btn-sm btn-primary" id="insp-add-task">${ICONS.plus} Assign Work</button>
        <button class="btn btn-sm btn-rose" id="insp-del-group" title="Delete Group">${ICONS.trash}</button>
        <button class="btn btn-sm btn-ghost modal-close">${ICONS.x}</button>
      </div>
    </div>

    <div class="tabs" style="margin:10px 0 14px;">
      <button class="tab-btn ${state.activeGroupTab === "tasks" ? "active" : ""}" data-gtab="tasks">${ICONS.clipboard} Assigned Work (${tasks.length})</button>
      <button class="tab-btn ${state.activeGroupTab === "timeline" ? "active" : ""}" data-gtab="timeline">${ICONS.sparkles} All Proofs (${groupLogs.length})</button>
      <button class="tab-btn ${state.activeGroupTab === "members" ? "active" : ""}" data-gtab="members">${ICONS.users} Members (${members.length})</button>
    </div>

    <div id="group-insp-body"></div>
  `, true);

  panel.querySelector("#insp-pdf-group").onclick = () => triggerGroupPdf(grp.id);
  panel.querySelector("#insp-edit-members").onclick = () => openCreateGroupModal(grp);
  panel.querySelector("#insp-add-task").onclick = () => openAssignTaskModal(grp.id, true);
  panel.querySelector("#insp-del-group").onclick = () => {
    const confirmPanel = openModal(`
      <h3 style="margin:0 0 8px;">Delete Group "${esc(grp.name)}"?</h3>
      <p style="margin:0 0 16px; color:var(--text-muted); font-size:13px;">Student work logs and attendance remain safe in Google Sheets.</p>
      <div class="row" style="justify-content:flex-end;">
        <button class="btn btn-sm" id="cancel-del-grp">Cancel</button>
        <button class="btn btn-sm btn-rose" id="confirm-del-grp">${ICONS.trash} Delete Group</button>
      </div>
    `);
    confirmPanel.querySelector("#cancel-del-grp").onclick = () => openGroupInspectorModal();
    confirmPanel.querySelector("#confirm-del-grp").onclick = async () => {
      state.db = await API.deleteGroup(grp.id);
      closeModal();
      toast("Group removed", "info");
      notifyIfV1Fallback();
      render();
    };
  };

  panel.querySelectorAll("[data-gtab]").forEach(b => {
    b.onclick = () => { state.activeGroupTab = b.dataset.gtab; openGroupInspectorModal(); };
  });

  const body = panel.querySelector("#group-insp-body");

  if (state.activeGroupTab === "tasks") {
    body.innerHTML = tasks.length ? `
      <div class="stack">
        ${tasks.map(t => `
          <div class="log-card">
            <div class="row-between">
              <div>
                <div class="row">
                  <strong>${esc(t.title)}</strong>
                  <span class="badge ${t.priority === "High" ? "badge-rose" : "badge-neutral"}">${esc(t.priority)}</span>
                  ${isOverdue(t) ? `<span class="badge badge-rose">Overdue</span>` : ""}
                </div>
                <p style="margin:6px 0 0; color:var(--text-muted); font-size:13px;">${esc(t.description)}</p>
                <div style="margin-top:6px; font-size:11.5px; color:var(--text-dim);">Assigned: ${esc(t.createdAt)} · Due: ${esc(t.dueDate)}</div>
              </div>
              <div class="row">
                <select class="insp-task-status" data-tid="${esc(t.id)}" style="width:auto; padding:6px 10px; font-size:12px;">
                  ${["Pending", "In Progress", "Completed"].map(st => `<option value="${st}" ${t.status === st ? "selected" : ""}>${st}</option>`).join("")}
                </select>
                <button class="btn btn-sm btn-edit-task" data-tid="${esc(t.id)}" title="Edit Task">${ICONS.edit}</button>
                <button class="btn btn-sm btn-ghost btn-del-task" data-tid="${esc(t.id)}" title="Delete Task">${ICONS.trash}</button>
              </div>
            </div>
          </div>`).join("")}
      </div>` : `<div class="empty-state">No work assigned yet. Click "+ Assign Work" above!</div>`;

    body.querySelectorAll(".insp-task-status").forEach(sel => {
      sel.onchange = async () => {
        state.db = await API.updateTaskStatus(sel.dataset.tid, sel.value);
        toast(`Updated status to ${sel.value}`, "success");
        render();
        openGroupInspectorModal();
      };
    });
    body.querySelectorAll(".btn-edit-task").forEach(b => {
      b.onclick = () => openAssignTaskModal(grp.id, true, tasks.find(t => t.id === b.dataset.tid));
    });
    body.querySelectorAll(".btn-del-task").forEach(b => {
      b.onclick = async () => {
        state.db = await API.deleteTask(b.dataset.tid);
        toast("Task deleted", "info");
        notifyIfV1Fallback();
        render();
        openGroupInspectorModal();
      };
    });
  }

  if (state.activeGroupTab === "timeline") {
    body.innerHTML = groupLogs.length
      ? `<div class="timeline">${groupLogs.map(l => renderWorkLogCard(l, true)).join("")}</div>`
      : `<div class="empty-state">No work logs submitted by this group yet.</div>`;
    attachProofLightbox(body);
    attachReviewHandlers(body, () => openGroupInspectorModal());
  }

  if (state.activeGroupTab === "members") {
    body.innerHTML = members.length ? `
      <div class="stack">
        ${members.map(m => {
          const mLogs = state.db.workLogs.filter(l => l.studentId === m.id);
          const mMins = getStudentTotalMins(m.id);
          const mAttCount = state.db.attendance.filter(a => a.studentId === m.id).length;
          return `
            <div class="log-card">
              <div class="row-between">
                <div class="row">
                  <div class="avatar">${esc(initials(m.name))}</div>
                  <div>
                    <strong>${esc(m.name)}</strong>
                    <div style="font-size:12px; color:var(--text-muted);">${esc(m.stream || "")} · ${esc(m.college || "")}</div>
                  </div>
                </div>
                <div class="row">
                  <span class="badge badge-emerald">${formatHours(mMins)}</span>
                  <span class="badge badge-neutral">${mAttCount} days</span>
                  <span class="badge badge-accent">${mLogs.length} proofs</span>
                  <button class="btn btn-sm btn-stu-pdf-insp" data-mid="${esc(m.id)}">${ICONS.fileText} PDF</button>
                  <button class="btn btn-sm btn-primary btn-member-drill" data-mid="${esc(m.id)}">View</button>
                </div>
              </div>
              ${mLogs[0] ? `<div style="margin-top:9px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.05); font-size:12.5px; color:var(--text-muted);">
                <strong>Latest (${esc(mLogs[0].date)}):</strong> ${esc(mLogs[0].workDone)}
              </div>` : ""}
            </div>`;
        }).join("")}
      </div>` : `<div class="empty-state">No members in this group yet. Click "Edit" above to add students.</div>`;

    body.querySelectorAll(".btn-stu-pdf-insp").forEach(b => b.onclick = () => triggerIndividualPdf(b.dataset.mid));
    body.querySelectorAll(".btn-member-drill").forEach(b => b.onclick = () => openStudentInspectorModal(b.dataset.mid, true));
  }
}

function openStudentInspectorModal(studentId, backToGroup = false) {
  const stu = getStudentById(studentId);
  if (!stu) return;

  const logs = state.db.workLogs.filter(l => l.studentId === stu.id);
  const att = state.db.attendance.filter(a => a.studentId === stu.id);
  const fbs = state.db.feedbacks.filter(f => f.studentId === stu.id);
  const mins = getStudentTotalMins(stu.id);

  const panel = openModal(`
    <div class="row-between" style="margin-bottom:14px;">
      <div class="row">
        <div class="avatar" style="width:40px;height:40px;font-size:14px;">${esc(initials(stu.name))}</div>
        <div>
          <h2 style="margin:0; font-size:19px;">${esc(stu.name)}</h2>
          <div style="font-size:12.5px; color:var(--text-muted);">${esc(stu.stream || "")} · ${esc(stu.college || "")} · ${esc(stu.phone || stu.email || "")}</div>
        </div>
      </div>
      <div class="row">
        <button class="btn btn-sm btn-emerald" id="btn-stu-pdf-dl">${ICONS.fileText} Download PDF w/ Proofs</button>
        <button class="btn btn-sm" id="btn-stu-edit">${ICONS.edit} Edit</button>
        <button class="btn btn-sm" id="btn-stu-att-add">${ICONS.calendar} Log Attendance</button>
        ${backToGroup ? `<button class="btn btn-sm" id="btn-back-group">← Group</button>` : ""}
        <button class="btn btn-sm btn-ghost modal-close">${ICONS.x}</button>
      </div>
    </div>

    <div class="grid-3" style="margin-bottom:16px;">
      <div class="kpi-card"><div class="kpi-label">Total OJT Hours</div><div class="kpi-value" style="font-size:20px; color:var(--emerald);">${formatHours(mins)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Work Proofs</div><div class="kpi-value" style="font-size:20px;">${logs.length}</div></div>
      <div class="kpi-card"><div class="kpi-label">Daily Feedbacks</div><div class="kpi-value" style="font-size:20px;">${fbs.length}</div></div>
    </div>

    <div class="stack">
      <h4 style="margin:4px 0 0; font-size:14px; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.05em;">Individual Work & Proofs (${logs.length})</h4>
      ${logs.length ? `<div class="timeline">${logs.map(l => renderWorkLogCard(l, true)).join("")}</div>` : `<div class="empty-state" style="padding:18px;">No work logs yet.</div>`}

      <h4 style="margin:8px 0 0; font-size:14px; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.05em;">Daily Feedback Reflections (${fbs.length})</h4>
      ${fbs.length ? `<div class="stack">${fbs.map(f => renderFeedbackCard(f, false)).join("")}</div>` : `<div class="empty-state" style="padding:18px;">No feedback reflections yet.</div>`}

      <h4 style="margin:8px 0 0; font-size:14px; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.05em;">Attendance Sessions (${att.length})</h4>
      ${att.length ? `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>In</th><th>Out</th><th>Duration</th><th>Status</th></tr></thead>
            <tbody>
              ${att.map(a => `<tr><td>${esc(a.date)}</td><td>${esc(a.checkIn)}</td><td>${esc(a.checkOut || "—")}</td><td>${a.durationMins ? formatHours(a.durationMins) : "—"}</td><td>${esc(a.status)}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>` : `<div class="empty-state" style="padding:18px;">No attendance recorded yet.</div>`}
    </div>
  `, true);

  panel.querySelector("#btn-stu-pdf-dl").onclick = () => triggerIndividualPdf(stu.id);
  panel.querySelector("#btn-stu-edit").onclick = () => openAddStudentModal(stu);
  panel.querySelector("#btn-stu-att-add").onclick = () => openManualAttendanceModal(stu.id);
  const backBtn = panel.querySelector("#btn-back-group");
  if (backBtn) backBtn.onclick = () => openGroupInspectorModal();
  attachProofLightbox(panel);
  attachReviewHandlers(panel, () => openStudentInspectorModal(stu.id, backToGroup));
}

function openAddStudentModal(editStudent = null) {
  const panel = openModal(`
    <div class="row-between" style="margin-bottom:12px;">
      <h3 style="margin:0;">${editStudent ? `Edit Student: ${esc(editStudent.name)}` : "Add OJT Student Manually"}</h3>
      <button class="btn btn-sm btn-ghost modal-close">${ICONS.x}</button>
    </div>
    <form id="add-stu-form" class="stack">
      <div class="field"><label>Full Name *</label><input type="text" id="ns-name" required value="${esc(editStudent?.name || "")}" /></div>
      <div class="grid-2">
        <div class="field"><label>Phone</label><input type="text" id="ns-phone" value="${esc(editStudent?.phone || "")}" /></div>
        <div class="field"><label>Email</label><input type="email" id="ns-email" value="${esc(editStudent?.email || "")}" /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>College</label><input type="text" id="ns-college" value="${esc(editStudent?.college || "")}" /></div>
        <div class="field"><label>Stream (e.g. TYBA)</label><input type="text" id="ns-stream" value="${esc(editStudent?.stream || "")}" /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>Current Area</label><input type="text" id="ns-area" value="${esc(editStudent?.area || "")}" /></div>
        <div class="field"><label>Work Interest</label><input type="text" id="ns-interest" value="${esc(editStudent?.interest || "")}" /></div>
      </div>
      <div class="field">
        <label>${editStudent ? "Reset Login Password (leave blank to keep current)" : "Initial Login Password (optional)"}</label>
        <input type="password" id="ns-pass" placeholder="Min 4 chars" />
      </div>
      <div class="row-between">
        <button type="submit" class="btn btn-primary btn-lg">${ICONS.checkCircle} ${editStudent ? "Save Changes" : "Add Student"}</button>
        ${editStudent ? `<button type="button" class="btn btn-sm btn-rose" id="btn-del-stu">${ICONS.trash} Remove</button>` : ""}
      </div>
    </form>
  `);

  const delBtn = panel.querySelector("#btn-del-stu");
  if (delBtn) {
    delBtn.onclick = async () => {
      state.db = await API.deleteStudent(editStudent.id);
      closeModal();
      toast("Student removed", "info");
      notifyIfV1Fallback();
      render();
    };
  }

  panel.querySelector("#add-stu-form").onsubmit = async e => {
    e.preventDefault();
    const fields = {
      name: panel.querySelector("#ns-name").value.trim(),
      phone: panel.querySelector("#ns-phone").value.trim(),
      email: panel.querySelector("#ns-email").value.trim(),
      college: panel.querySelector("#ns-college").value.trim(),
      stream: panel.querySelector("#ns-stream").value.trim(),
      area: panel.querySelector("#ns-area").value.trim(),
      interest: panel.querySelector("#ns-interest").value.trim()
    };
    const passVal = panel.querySelector("#ns-pass").value;
    try {
      if (editStudent) {
        state.db = await API.updateStudent(editStudent.id, fields);
        if (passVal && passVal.length >= 4) {
          state.db = await API.setStudentPassword({ ...editStudent, ...fields }, passVal);
        }
        toast("Student updated!", "success");
        notifyIfV1Fallback();
      } else {
        const res = await API.addManualStudent({ ...fields, password: passVal || "" });
        state.db = res.db;
        toast("Student added!", "success");
      }
      closeModal();
      render();
    } catch (err) {
      toast(err.message, "error");
    }
  };
}

/* ---------------- Boot ---------------- */
syncData(true);
