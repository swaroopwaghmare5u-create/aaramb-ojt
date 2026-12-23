/**
 * Aaramb OJT — In-App PDF Report Viewer & Native Print/Save Engine
 * Renders as a clean full-screen overlay inside the app (works identically on
 * Android APK via AarambNative PrintManager/MediaStore AND on Desktop/Mobile Web).
 */
import { getDriveThumbnailUrl, getDriveViewUrl, isDriveUrl } from "./config.js";

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cleanTimeDisplay(val) {
  const s = String(val ?? "").trim();
  if (!s) return "—";
  if (/^1899-|^1900-/.test(s)) return "Active";
  return s;
}

function formatHours(mins) {
  const h = Math.floor((mins || 0) / 60);
  const m = Math.round((mins || 0) % 60);
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

function todayLabel() {
  return new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function todayFileStamp() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function safeFileSlug(str) {
  return String(str || "report").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 48);
}

function parseProofItems(log) {
  if (Array.isArray(log?.proofs) && log.proofs.length) return log.proofs;
  const raw = String(log?.proofUrl ?? "").trim();
  if (!raw) return [];
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter(x => x && x.url);
    } catch {}
  }
  return [{ type: String(log?.proofType || "link").replace(/^shared_/, ""), url: raw, viewUrl: log?.proofViewUrl || raw, name: log?.proofName || "Work Proof" }];
}

function renderSingleProof(item) {
  const proofUrl = String(item.url ?? "");
  if (!proofUrl) return "";
  const isBase64Img = proofUrl.startsWith("data:image");
  const isDirectImg = /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(proofUrl);
  const drive = isDriveUrl(proofUrl);
  const imgSrc = isBase64Img
    ? proofUrl
    : drive
      ? getDriveThumbnailUrl(proofUrl, 1200)
      : (item.type === "image" || isDirectImg ? proofUrl : "");
  const viewHref = drive ? getDriveViewUrl(proofUrl) : (item.viewUrl || proofUrl);

  if (imgSrc && !proofUrl.startsWith("data:application/pdf")) {
    return `
      <div class="rpt-proof-box">
        <div class="rpt-proof-caption">
          <strong>Proof:</strong> ${esc(item.name || "Work Proof Image")}
          ${!isBase64Img ? ` · <a href="${esc(viewHref)}" target="_blank" rel="noopener">Open in Drive ↗</a>` : ""}
        </div>
        <img src="${esc(imgSrc)}" alt="${esc(item.name || "Work proof")}" onerror="this.style.display='none';this.nextElementSibling.style.display='block';" />
        <div class="rpt-proof-fallback" style="display:none;">
          Preview unavailable offline. <a href="${esc(viewHref)}" target="_blank" rel="noopener">Open proof link ↗</a>
        </div>
      </div>`;
  }

  return `
    <div class="rpt-proof-box">
      <div class="rpt-proof-caption">
        <strong>Proof Link:</strong>
        <a href="${esc(viewHref)}" target="_blank" rel="noopener">${esc(item.name || viewHref)} ↗</a>
      </div>
    </div>`;
}

function renderProofBlock(log) {
  const items = parseProofItems(log);
  if (!items.length) return `<div class="rpt-proof-empty">No proof file attached.</div>`;
  const sharedTag = String(log?.proofType || "").startsWith("shared_")
    ? `<div style="margin-top:7px;"><span class="rpt-badge indigo">Shared Group Proof</span></div>`
    : "";
  return sharedTag + items.map(renderSingleProof).join("");
}

function reviewBadge(status) {
  if (status === "Approved") return `<span class="rpt-badge green">Approved</span>`;
  if (status === "Needs Revision") return `<span class="rpt-badge red">Needs Revision</span>`;
  return `<span class="rpt-badge amber">Pending Review</span>`;
}

const STANDALONE_REPORT_CSS = `
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  body { margin: 0; padding: 16px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; background: #fff; font-size: 12px; line-height: 1.48; }
  .rpt-page { max-width: 800px; margin: 0 auto; background: #fff; }
  .rpt-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; border-bottom: 2px solid #111827; padding-bottom: 12px; margin-bottom: 16px; }
  .rpt-org { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #4f46e5; margin-bottom: 3px; }
  .rpt-page h1 { margin: 0; font-size: 20px; color: #09090d; }
  .rpt-sub { margin: 3px 0 0; font-size: 12px; color: #4b5563; }
  .rpt-meta { text-align: right; font-size: 10.5px; color: #4b5563; white-space: nowrap; }
  .rpt-kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 16px; }
  .rpt-kpi { border: 1px solid #e5e7eb; border-radius: 8px; padding: 9px 11px; background: #f9fafb; }
  .rpt-kpi .label { font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.05em; color: #6b7280; font-weight: 700; }
  .rpt-kpi .val { font-size: 17px; font-weight: 800; color: #111827; margin-top: 2px; }
  .rpt-page h2 { font-size: 12.5px; text-transform: uppercase; letter-spacing: 0.06em; color: #1f2937; border-bottom: 1px solid #e5e7eb; padding-bottom: 4px; margin: 18px 0 9px; }
  .rpt-info { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 14px; font-size: 11.5px; margin-bottom: 12px; }
  .rpt-page table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 10px; }
  .rpt-page th, .rpt-page td { border: 1px solid #e5e7eb; padding: 6px 7px; text-align: left; vertical-align: top; }
  .rpt-page th { background: #f3f4f6; font-size: 10px; text-transform: uppercase; color: #374151; }
  .rpt-badge { display: inline-block; padding: 1px 7px; border-radius: 99px; font-size: 9.5px; font-weight: 700; border: 1px solid #d1d5db; background: #f3f4f6; color: #374151; }
  .rpt-badge.green { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
  .rpt-badge.indigo { background: #eef2ff; color: #4338ca; border-color: #c7d2fe; }
  .rpt-badge.amber { background: #fffbeb; color: #b45309; border-color: #fde68a; }
  .rpt-badge.red { background: #fff1f2; color: #be123c; border-color: #fecdd3; }
  .rpt-entry { border: 1px solid #d1d5db; border-radius: 8px; padding: 11px 13px; margin-bottom: 10px; break-inside: avoid; }
  .rpt-entry-head { display: flex; justify-content: space-between; gap: 8px; border-bottom: 1px solid #f3f4f6; padding-bottom: 5px; margin-bottom: 7px; flex-wrap: wrap; }
  .rpt-two { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; margin-top: 7px; }
  .rpt-subbox { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 6px 8px; font-size: 11px; }
  .rpt-subbox .st { font-size: 9px; text-transform: uppercase; color: #6b7280; font-weight: 700; margin-bottom: 2px; }
  .rpt-proof-box { margin-top: 8px; border: 1px solid #e5e7eb; border-radius: 6px; padding: 7px; background: #f9fafb; break-inside: avoid; }
  .rpt-proof-caption { font-size: 10.5px; color: #374151; margin-bottom: 5px; }
  .rpt-proof-caption a { color: #4f46e5; text-decoration: none; font-weight: 600; }
  .rpt-proof-box img { display: block; max-width: 100%; max-height: 270px; object-fit: contain; border-radius: 4px; border: 1px solid #d1d5db; background: #fff; }
  .rpt-proof-empty { font-size: 10.5px; color: #9ca3af; margin-top: 6px; font-style: italic; }
  .rpt-proof-fallback { font-size: 10.5px; color: #4b5563; }
  .rpt-remark { margin-top: 6px; padding: 5px 8px; border-left: 3px solid #4f46e5; background: #eef2ff; font-size: 10.5px; border-radius: 4px; }
  .rpt-footer { margin-top: 22px; padding-top: 9px; border-top: 1px solid #e5e7eb; display: flex; justify-content: space-between; font-size: 10px; color: #6b7280; gap: 8px; flex-wrap: wrap; }
`;

function buildPageInner({ title, subtitle, cfg, bodyHtml }) {
  return `
    <div class="rpt-page">
      <div class="rpt-header">
        <div>
          <div class="rpt-org">${esc(cfg.orgName)} · ${esc(cfg.appName)}</div>
          <h1>${esc(title)}</h1>
          <p class="rpt-sub">${esc(subtitle)}</p>
        </div>
        <div class="rpt-meta">
          <div><strong>Generated:</strong> ${esc(todayLabel())}</div>
          <div><strong>Target:</strong> ${esc(cfg.targetHours)} OJT Hours</div>
        </div>
      </div>
      ${bodyHtml}
      <div class="rpt-footer">
        <span>${esc(cfg.orgName)} — Official OJT Record</span>
        <span>Verified via ${esc(cfg.appName)} · ${esc(todayLabel())}</span>
      </div>
    </div>`;
}

function buildStandaloneHtml(title, pageInner) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>${esc(title)}</title><style>${STANDALONE_REPORT_CSS}</style></head><body>${pageInner}</body></html>`;
}

export function closePdfOverlay() {
  const root = document.getElementById("pdf-overlay-root");
  if (root) {
    root.innerHTML = "";
    document.body.classList.remove("pdf-open");
  }
}

export function isPdfOverlayOpen() {
  const root = document.getElementById("pdf-overlay-root");
  return Boolean(root && root.firstElementChild);
}

function presentReport({ title, subtitle, filename, cfg, bodyHtml, toast }) {
  const root = document.getElementById("pdf-overlay-root");
  const pageInner = buildPageInner({ title, subtitle, cfg, bodyHtml });
  const standaloneHtml = buildStandaloneHtml(filename, pageInner);

  if (!root) {
    window.print();
    return;
  }

  document.body.classList.add("pdf-open");
  root.innerHTML = `
    <div class="pdf-overlay" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="pdf-toolbar">
        <button type="button" class="pdf-tb-btn" id="pdf-btn-close">← Close</button>
        <div class="pdf-tb-actions">
          <button type="button" class="pdf-tb-btn" id="pdf-btn-save">Save Copy</button>
          <button type="button" class="pdf-tb-btn primary" id="pdf-btn-print">PDF / Print</button>
        </div>
      </div>
      <div class="pdf-scroll">
        ${pageInner}
      </div>
    </div>
  `;

  root.querySelector("#pdf-btn-close").onclick = () => closePdfOverlay();

  root.querySelector("#pdf-btn-print").onclick = () => {
    if (window.AarambNative && typeof window.AarambNative.printReport === "function") {
      window.AarambNative.printReport(filename, standaloneHtml);
      toast?.("Opening PDF / Print dialog...", "info");
    } else {
      window.print();
    }
  };

  root.querySelector("#pdf-btn-save").onclick = () => {
    if (window.AarambNative && typeof window.AarambNative.saveHtmlReport === "function") {
      window.AarambNative.saveHtmlReport(filename + ".html", standaloneHtml);
      return;
    }
    const blob = new Blob([standaloneHtml], { type: "text/html;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${filename}.html`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast?.(`Saved ${filename}.html`, "success");
  };
}

export function openIndividualPdfReport({ student, cfg, groups, tasks, attendance, workLogs, feedbacks, toast }) {
  const totalMins = attendance
    .filter(a => a.status === "Completed")
    .reduce((sum, a) => sum + Number(a.durationMins || 0), 0);
  const pct = Math.min(100, Math.round((totalMins / (cfg.targetHours * 60)) * 100));
  const avgLearn = feedbacks.length
    ? (feedbacks.reduce((s, f) => s + Number(f.learningScore || 0), 0) / feedbacks.length).toFixed(1)
    : "—";
  const groupNames = groups.map(g => g.name).join(", ") || "Unassigned";
  const filename = `${safeFileSlug(student.name)}_OJT_Record_${todayFileStamp()}`;

  const bodyHtml = `
    <div class="rpt-kpis">
      <div class="rpt-kpi"><div class="label">Total Hours</div><div class="val">${formatHours(totalMins)}</div></div>
      <div class="rpt-kpi"><div class="label">Progress</div><div class="val">${pct}%</div></div>
      <div class="rpt-kpi"><div class="label">Work Proofs</div><div class="val">${workLogs.length}</div></div>
      <div class="rpt-kpi"><div class="label">Avg Score</div><div class="val">${avgLearn}/5</div></div>
    </div>

    <h2>Student Profile</h2>
    <div class="rpt-info">
      <div><strong>Full Name:</strong> ${esc(student.name)}</div>
      <div><strong>Stream:</strong> ${esc(student.stream || "—")}</div>
      <div><strong>College:</strong> ${esc(student.college || "—")}</div>
      <div><strong>Area:</strong> ${esc(student.area || "—")}</div>
      <div><strong>Email:</strong> ${esc(student.email || "—")}</div>
      <div><strong>Phone:</strong> ${esc(student.phone || "—")}</div>
      <div><strong>Group(s):</strong> ${esc(groupNames)}</div>
      <div><strong>Interest:</strong> ${esc(student.interest || "—")}</div>
    </div>

    <h2>Attendance Log (${attendance.length} session${attendance.length === 1 ? "" : "s"})</h2>
    ${attendance.length ? `
      <table>
        <thead><tr><th>Date</th><th>Check In</th><th>Check Out</th><th>Duration</th><th>Status</th></tr></thead>
        <tbody>
          ${attendance.map(a => `
            <tr>
              <td>${esc(a.date)}</td>
              <td>${esc(cleanTimeDisplay(a.checkIn))}</td>
              <td>${esc(cleanTimeDisplay(a.checkOut))}</td>
              <td>${a.durationMins ? formatHours(a.durationMins) : "—"}</td>
              <td><span class="rpt-badge ${a.status === "Completed" ? "green" : "amber"}">${esc(a.status)}</span></td>
            </tr>`).join("")}
        </tbody>
      </table>` : `<p style="color:#6b7280;">No attendance sessions recorded.</p>`}

    <h2>Daily Work Logs & Attached Proofs (${workLogs.length})</h2>
    ${workLogs.length ? workLogs.map((l, idx) => {
      const grp = groups.find(g => g.id === l.groupId);
      const tsk = tasks.find(t => t.id === l.taskId);
      return `
        <div class="rpt-entry">
          <div class="rpt-entry-head">
            <div><strong>#${workLogs.length - idx} · ${esc(l.date)}</strong> ${l.timestamp ? `(${esc(l.timestamp)})` : ""}</div>
            <div>
              ${grp ? `<span class="rpt-badge indigo">${esc(grp.name)}</span>` : ""}
              ${tsk ? `<span class="rpt-badge">${esc(tsk.title)}</span>` : ""}
              ${reviewBadge(l.reviewStatus)}
            </div>
          </div>
          <div><strong>Work Done:</strong> ${esc(l.workDone)}</div>
          <div class="rpt-two">
            <div class="rpt-subbox"><div class="st">What Was Learned</div>${esc(l.learned)}</div>
            <div class="rpt-subbox"><div class="st">Outcome / Result</div>${esc(l.outcome)}</div>
          </div>
          ${l.mentorRemark ? `<div class="rpt-remark"><strong>Mentor Remark:</strong> ${esc(l.mentorRemark)}</div>` : ""}
          ${renderProofBlock(l)}
        </div>`;
    }).join("") : `<p style="color:#6b7280;">No work logs submitted yet.</p>`}

    <h2>Daily Learning Reflections (${feedbacks.length})</h2>
    ${feedbacks.length ? `
      <table>
        <thead><tr><th>Date</th><th>Mood</th><th>Score</th><th>How Learned</th><th>Challenges & Resolution</th></tr></thead>
        <tbody>
          ${feedbacks.map(f => `
            <tr>
              <td>${esc(f.date)}</td>
              <td>${esc(f.mood)}</td>
              <td>${esc(f.learningScore)}/5</td>
              <td>${esc(f.howLearned)}</td>
              <td><strong>Challenge:</strong> ${esc(f.challenges || "None")}<br/><strong>Tackled:</strong> ${esc(f.howTackled || "—")} ${f.needsHelp ? `<span class="rpt-badge red">Needs Help</span>` : ""}</td>
            </tr>`).join("")}
        </tbody>
      </table>` : `<p style="color:#6b7280;">No feedback reflections submitted yet.</p>`}
  `;

  presentReport({
    title: `${student.name} — OJT Record`,
    subtitle: `${student.stream || "OJT Student"} · ${student.college || cfg.orgName}`,
    filename,
    cfg,
    bodyHtml,
    toast
  });
}

export function openGroupPdfReport({ group, cfg, members, tasks, attendance, workLogs, feedbacks, toast }) {
  const getStuName = id => members.find(m => m.id === id)?.name || id;
  const doneTasks = tasks.filter(t => t.status === "Completed").length;
  const totalMins = attendance
    .filter(a => a.status === "Completed")
    .reduce((sum, a) => sum + Number(a.durationMins || 0), 0);
  const filename = `${safeFileSlug(group.name)}_Group_OJT_Report_${todayFileStamp()}`;

  const bodyHtml = `
    <div class="rpt-kpis">
      <div class="rpt-kpi"><div class="label">Members</div><div class="val">${members.length}</div></div>
      <div class="rpt-kpi"><div class="label">Hours</div><div class="val">${formatHours(totalMins)}</div></div>
      <div class="rpt-kpi"><div class="label">Tasks Done</div><div class="val">${doneTasks}/${tasks.length}</div></div>
      <div class="rpt-kpi"><div class="label">Proofs</div><div class="val">${workLogs.length}</div></div>
    </div>

    <div class="rpt-info">
      <div><strong>Group Name:</strong> ${esc(group.name)}</div>
      <div><strong>Track:</strong> ${esc(group.track || "General OJT")}</div>
      <div style="grid-column:span 2;"><strong>Objective:</strong> ${esc(group.description || "—")}</div>
    </div>

    <h2>Group Members Summary (${members.length})</h2>
    ${members.length ? `
      <table>
        <thead><tr><th>Member</th><th>Stream / College</th><th>Contact</th><th>Sessions</th><th>Hours</th><th>Proofs</th></tr></thead>
        <tbody>
          ${members.map(m => {
            const mAtt = attendance.filter(a => a.studentId === m.id);
            const mMins = mAtt.filter(a => a.status === "Completed").reduce((s, a) => s + Number(a.durationMins || 0), 0);
            const mLogs = workLogs.filter(l => l.studentId === m.id);
            return `
              <tr>
                <td><strong>${esc(m.name)}</strong></td>
                <td>${esc(m.stream || "—")} · ${esc(m.college || "")}</td>
                <td>${esc(m.phone || m.email || "—")}</td>
                <td>${mAtt.length}</td>
                <td>${formatHours(mMins)}</td>
                <td>${mLogs.length}</td>
              </tr>`;
          }).join("")}
        </tbody>
      </table>` : `<p style="color:#6b7280;">No members assigned.</p>`}

    <h2>Assigned Tasks & Status (${tasks.length})</h2>
    ${tasks.length ? `
      <table>
        <thead><tr><th>Task</th><th>Priority</th><th>Due Date</th><th>Status</th></tr></thead>
        <tbody>
          ${tasks.map(t => `
            <tr>
              <td><strong>${esc(t.title)}</strong>${t.description ? `<div style="color:#4b5563; font-size:10px;">${esc(t.description)}</div>` : ""}</td>
              <td><span class="rpt-badge ${t.priority === "High" ? "red" : ""}">${esc(t.priority)}</span></td>
              <td>${esc(t.dueDate)}</td>
              <td><span class="rpt-badge ${t.status === "Completed" ? "green" : t.status === "In Progress" ? "amber" : ""}">${esc(t.status)}</span></td>
            </tr>`).join("")}
        </tbody>
      </table>` : `<p style="color:#6b7280;">No tasks assigned yet.</p>`}

    <h2>Complete Group Work Timeline & Proofs (${workLogs.length})</h2>
    ${workLogs.length ? workLogs.map((l, idx) => {
      const tsk = tasks.find(t => t.id === l.taskId);
      return `
        <div class="rpt-entry">
          <div class="rpt-entry-head">
            <div><strong>#${workLogs.length - idx} · ${esc(getStuName(l.studentId))}</strong> — ${esc(l.timestamp || l.date)}</div>
            <div>
              ${tsk ? `<span class="rpt-badge indigo">${esc(tsk.title)}</span>` : ""}
              ${reviewBadge(l.reviewStatus)}
            </div>
          </div>
          <div><strong>Work Done:</strong> ${esc(l.workDone)}</div>
          <div class="rpt-two">
            <div class="rpt-subbox"><div class="st">What Was Learned</div>${esc(l.learned)}</div>
            <div class="rpt-subbox"><div class="st">Outcome / Result</div>${esc(l.outcome)}</div>
          </div>
          ${l.mentorRemark ? `<div class="rpt-remark"><strong>Mentor Remark:</strong> ${esc(l.mentorRemark)}</div>` : ""}
          ${renderProofBlock(l)}
        </div>`;
    }).join("") : `<p style="color:#6b7280;">No work logs submitted yet.</p>`}

    <h2>Group Daily Feedback Reflections (${feedbacks.length})</h2>
    ${feedbacks.length ? `
      <table>
        <thead><tr><th>Date</th><th>Student</th><th>Mood</th><th>Score</th><th>Challenges & Resolution</th></tr></thead>
        <tbody>
          ${feedbacks.map(f => `
            <tr>
              <td>${esc(f.date)}</td>
              <td><strong>${esc(getStuName(f.studentId))}</strong></td>
              <td>${esc(f.mood)}</td>
              <td>${esc(f.learningScore)}/5</td>
              <td>${esc(f.challenges || "None")} ${f.howTackled ? `→ ${esc(f.howTackled)}` : ""} ${f.needsHelp ? `<span class="rpt-badge red">Needs Help</span>` : ""}</td>
            </tr>`).join("")}
        </tbody>
      </table>` : `<p style="color:#6b7280;">No feedback reflections submitted yet.</p>`}
  `;

  presentReport({
    title: `${group.name} — Group OJT Report`,
    subtitle: `Track: ${group.track || "General OJT"} · ${members.length} members · ${workLogs.length} proofs`,
    filename,
    cfg,
    bodyHtml,
    toast
  });
}
