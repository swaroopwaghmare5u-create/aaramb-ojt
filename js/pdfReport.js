/**
 * Aaramb OJT — Print-Ready PDF Report Generator (Individual & Whole Group)
 * Uses native browser Save-as-PDF engine so Google Drive proof images, base64
 * screenshots, clickable Drive links, tables, and multi-page breaks render
 * with 100% sharpness and zero CORS canvas failures.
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
      <div class="proof-box">
        <div class="proof-caption">
          <strong>Proof:</strong> ${esc(item.name || "Work Proof Image")}
          ${!isBase64Img ? ` · <a href="${esc(viewHref)}" target="_blank" rel="noopener">Open in Drive ↗</a>` : ""}
        </div>
        <img src="${esc(imgSrc)}" alt="${esc(item.name || "Work proof")}" onerror="this.style.display='none';this.nextElementSibling.style.display='block';" />
        <div class="proof-fallback" style="display:none;">
          Preview unavailable offline. <a href="${esc(viewHref)}" target="_blank" rel="noopener">Open proof link ↗</a>
        </div>
      </div>`;
  }

  return `
    <div class="proof-box">
      <div class="proof-caption">
        <strong>Proof Link:</strong>
        <a href="${esc(viewHref)}" target="_blank" rel="noopener">${esc(item.name || viewHref)} ↗</a>
      </div>
    </div>`;
}

function renderProofBlock(log) {
  const items = parseProofItems(log);
  if (!items.length) return `<div class="proof-empty">No proof file attached.</div>`;
  const sharedTag = String(log?.proofType || "").startsWith("shared_")
    ? `<div style="margin-top:7px;"><span class="badge indigo">Shared Group Proof</span></div>`
    : "";
  return sharedTag + items.map(renderSingleProof).join("");
}

function buildReportDocument({ title, subtitle, filename, cfg, bodyHtml }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(filename)}</title>
  <style>
    @page { size: A4; margin: 14mm 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #111827;
      background: #f3f4f6;
      font-size: 12px;
      line-height: 1.48;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 20;
      background: #09090d;
      color: #f5f5f7;
      padding: 12px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      box-shadow: 0 2px 14px rgba(0,0,0,0.25);
    }
    .toolbar-actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .tb-btn {
      border: 1px solid rgba(255,255,255,0.2);
      background: #181822;
      color: #fff;
      font: inherit;
      font-size: 12.5px;
      font-weight: 600;
      padding: 8px 14px;
      border-radius: 8px;
      cursor: pointer;
    }
    .tb-btn.primary { background: #4f46e5; border-color: #4f46e5; }
    .page {
      max-width: 820px;
      margin: 20px auto 40px;
      background: #ffffff;
      padding: 28px 32px;
      border-radius: 10px;
      box-shadow: 0 8px 30px rgba(0,0,0,0.08);
    }
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      border-bottom: 2px solid #111827;
      padding-bottom: 14px;
      margin-bottom: 18px;
    }
    .org-tag {
      display: inline-block;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #4f46e5;
      margin-bottom: 4px;
    }
    h1 { margin: 0; font-size: 21px; letter-spacing: -0.02em; color: #09090d; }
    .subtitle { margin: 3px 0 0; font-size: 12.5px; color: #4b5563; }
    .meta-right { text-align: right; font-size: 11px; color: #4b5563; white-space: nowrap; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin-bottom: 18px;
    }
    .kpi {
      border: 1px solid #e5e7eb;
      border-radius: 8px;
      padding: 10px 12px;
      background: #f9fafb;
    }
    .kpi .label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #6b7280; font-weight: 700; }
    .kpi .val { font-size: 18px; font-weight: 800; color: #111827; margin-top: 2px; }
    h2 {
      font-size: 13.5px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #1f2937;
      border-bottom: 1px solid #e5e7eb;
      padding-bottom: 5px;
      margin: 22px 0 10px;
    }
    .info-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px 16px;
      font-size: 12px;
      margin-bottom: 14px;
    }
    .info-grid div strong { color: #374151; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin-bottom: 12px; }
    th, td { border: 1px solid #e5e7eb; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f3f4f6; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em; color: #374151; }
    .badge {
      display: inline-block;
      padding: 1px 7px;
      border-radius: 99px;
      font-size: 10px;
      font-weight: 700;
      border: 1px solid #d1d5db;
      background: #f3f4f6;
      color: #374151;
    }
    .badge.green { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
    .badge.indigo { background: #eef2ff; color: #4338ca; border-color: #c7d2fe; }
    .badge.amber { background: #fffbeb; color: #b45309; border-color: #fde68a; }
    .badge.red { background: #fff1f2; color: #be123c; border-color: #fecdd3; }
    .entry {
      border: 1px solid #d1d5db;
      border-radius: 8px;
      padding: 12px 14px;
      margin-bottom: 12px;
      background: #fff;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .entry-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      border-bottom: 1px solid #f3f4f6;
      padding-bottom: 6px;
      margin-bottom: 8px;
      font-size: 12px;
    }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
    .subbox { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 7px 9px; font-size: 11.3px; }
    .subbox .st { font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.05em; color: #6b7280; font-weight: 700; margin-bottom: 2px; }
    .proof-box {
      margin-top: 9px;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      padding: 8px;
      background: #f9fafb;
      break-inside: avoid;
    }
    .proof-caption { font-size: 11px; color: #374151; margin-bottom: 6px; }
    .proof-caption a { color: #4f46e5; text-decoration: none; font-weight: 600; }
    .proof-box img {
      display: block;
      max-width: 100%;
      max-height: 290px;
      object-fit: contain;
      border-radius: 5px;
      border: 1px solid #d1d5db;
      background: #fff;
    }
    .proof-empty { font-size: 11px; color: #9ca3af; margin-top: 7px; font-style: italic; }
    .proof-fallback { font-size: 11px; color: #4b5563; }
    .remark {
      margin-top: 7px;
      padding: 6px 9px;
      border-left: 3px solid #4f46e5;
      background: #eef2ff;
      font-size: 11px;
      border-radius: 4px;
    }
    .doc-footer {
      margin-top: 26px;
      padding-top: 10px;
      border-top: 1px solid #e5e7eb;
      display: flex;
      justify-content: space-between;
      font-size: 10.5px;
      color: #6b7280;
    }
    @media print {
      body { background: #fff; }
      .toolbar { display: none !important; }
      .page { box-shadow: none; margin: 0; padding: 0; max-width: 100%; border-radius: 0; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div>
      <strong>${esc(title)}</strong>
      <div style="font-size:11px; color:#a1a1aa;">Click "Print / Save as PDF" → Destination: Save as PDF (includes all attached proof images & links)</div>
    </div>
    <div class="toolbar-actions">
      <button class="tb-btn" id="btn-dl-html">Download HTML Copy</button>
      <button class="tb-btn primary" id="btn-print-pdf">Print / Save as PDF</button>
      <button class="tb-btn" onclick="window.close()">Close</button>
    </div>
  </div>

  <div class="page">
    <div class="doc-header">
      <div>
        <div class="org-tag">${esc(cfg.orgName)} · ${esc(cfg.appName)}</div>
        <h1>${esc(title)}</h1>
        <p class="subtitle">${esc(subtitle)}</p>
      </div>
      <div class="meta-right">
        <div><strong>Generated:</strong> ${esc(todayLabel())}</div>
        <div><strong>Target:</strong> ${esc(cfg.targetHours)} OJT Hours</div>
      </div>
    </div>

    ${bodyHtml}

    <div class="doc-footer">
      <span>${esc(cfg.orgName)} — Official OJT Record</span>
      <span>Verified via ${esc(cfg.appName)} · ${esc(todayLabel())}</span>
    </div>
  </div>

  <script>
    document.getElementById('btn-print-pdf').onclick = () => window.print();
    document.getElementById('btn-dl-html').onclick = () => {
      const html = '<!DOCTYPE html>' + document.documentElement.outerHTML;
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = ${JSON.stringify(filename + ".html")};
      a.click();
      URL.revokeObjectURL(a.href);
    };
  </script>
</body>
</html>`;
}

function presentReport(html, filename, toast) {
  const win = window.open("", "_blank");
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    toast?.(`Report ready — click "Print / Save as PDF"`, "success");
    return true;
  }
  // Popup blocked fallback: download standalone printable HTML file
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${filename}.html`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast?.(`Popup blocked — downloaded ${filename}.html (open & Print → Save as PDF)`, "info");
  return false;
}

function reviewBadge(status) {
  if (status === "Approved") return `<span class="badge green">Approved</span>`;
  if (status === "Needs Revision") return `<span class="badge red">Needs Revision</span>`;
  return `<span class="badge amber">Pending Review</span>`;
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
    <div class="kpi-grid">
      <div class="kpi"><div class="label">Total OJT Hours</div><div class="val">${formatHours(totalMins)}</div></div>
      <div class="kpi"><div class="label">Target Progress</div><div class="val">${pct}%</div></div>
      <div class="kpi"><div class="label">Work Logs & Proofs</div><div class="val">${workLogs.length}</div></div>
      <div class="kpi"><div class="label">Avg Learning Score</div><div class="val">${avgLearn}/5</div></div>
    </div>

    <h2>Student Profile</h2>
    <div class="info-grid">
      <div><strong>Full Name:</strong> ${esc(student.name)}</div>
      <div><strong>Stream / Course:</strong> ${esc(student.stream || "—")}</div>
      <div><strong>College / Institute:</strong> ${esc(student.college || "—")}</div>
      <div><strong>Area / Location:</strong> ${esc(student.area || "—")}</div>
      <div><strong>Email:</strong> ${esc(student.email || "—")}</div>
      <div><strong>Phone:</strong> ${esc(student.phone || "—")}</div>
      <div><strong>Assigned Group(s):</strong> ${esc(groupNames)}</div>
      <div><strong>Interest / Track:</strong> ${esc(student.interest || "—")}</div>
    </div>

    <h2>Attendance Log (${attendance.length} sessions)</h2>
    ${attendance.length ? `
      <table>
        <thead><tr><th>Date</th><th>Check In</th><th>Check Out</th><th>Duration</th><th>Status</th></tr></thead>
        <tbody>
          ${attendance.map(a => `
            <tr>
              <td>${esc(a.date)}</td>
              <td>${esc(a.checkIn || "—")}</td>
              <td>${esc(a.checkOut || "—")}</td>
              <td>${a.durationMins ? formatHours(a.durationMins) : "—"}</td>
              <td><span class="badge ${a.status === "Completed" ? "green" : "amber"}">${esc(a.status)}</span></td>
            </tr>`).join("")}
        </tbody>
      </table>` : `<p style="color:#6b7280;">No attendance sessions recorded.</p>`}

    <h2>Daily Work Logs & Attached Proofs (${workLogs.length})</h2>
    ${workLogs.length ? workLogs.map((l, idx) => {
      const grp = groups.find(g => g.id === l.groupId);
      const tsk = tasks.find(t => t.id === l.taskId);
      return `
        <div class="entry">
          <div class="entry-head">
            <div><strong>#${workLogs.length - idx} · ${esc(l.date)}</strong> ${l.timestamp ? `(${esc(l.timestamp)})` : ""}</div>
            <div>
              ${grp ? `<span class="badge indigo">${esc(grp.name)}</span>` : ""}
              ${tsk ? `<span class="badge">${esc(tsk.title)}</span>` : ""}
              ${reviewBadge(l.reviewStatus)}
            </div>
          </div>
          <div><strong>Work Done:</strong> ${esc(l.workDone)}</div>
          <div class="two-col">
            <div class="subbox"><div class="st">What Was Learned</div>${esc(l.learned)}</div>
            <div class="subbox"><div class="st">Outcome / Result</div>${esc(l.outcome)}</div>
          </div>
          ${l.mentorRemark ? `<div class="remark"><strong>Mentor Remark:</strong> ${esc(l.mentorRemark)}</div>` : ""}
          ${renderProofBlock(l)}
        </div>`;
    }).join("") : `<p style="color:#6b7280;">No work logs submitted yet.</p>`}

    <h2>Daily Learning Reflections (${feedbacks.length})</h2>
    ${feedbacks.length ? `
      <table>
        <thead><tr><th>Date</th><th>Mood</th><th>Score</th><th>How Learned</th><th>Challenges & Resolution</th><th>Flag</th></tr></thead>
        <tbody>
          ${feedbacks.map(f => `
            <tr>
              <td>${esc(f.date)}</td>
              <td>${esc(f.mood)}</td>
              <td>${esc(f.learningScore)}/5</td>
              <td>${esc(f.howLearned)}</td>
              <td><strong>Challenge:</strong> ${esc(f.challenges || "None")}<br/><strong>Tackled:</strong> ${esc(f.howTackled || "—")}</td>
              <td>${f.needsHelp ? `<span class="badge red">Needs Help</span>` : "—"}</td>
            </tr>`).join("")}
        </tbody>
      </table>` : `<p style="color:#6b7280;">No feedback reflections submitted yet.</p>`}
  `;

  const html = buildReportDocument({
    title: `${student.name} — OJT Individual Record`,
    subtitle: `${student.stream || "OJT Student"} · ${student.college || cfg.orgName}`,
    filename,
    cfg,
    bodyHtml
  });
  presentReport(html, filename, toast);
}

export function openGroupPdfReport({ group, cfg, members, tasks, attendance, workLogs, feedbacks, toast }) {
  const getStuName = id => members.find(m => m.id === id)?.name || id;
  const doneTasks = tasks.filter(t => t.status === "Completed").length;
  const totalMins = attendance
    .filter(a => a.status === "Completed")
    .reduce((sum, a) => sum + Number(a.durationMins || 0), 0);
  const filename = `${safeFileSlug(group.name)}_Group_OJT_Report_${todayFileStamp()}`;

  const bodyHtml = `
    <div class="kpi-grid">
      <div class="kpi"><div class="label">Group Members</div><div class="val">${members.length}</div></div>
      <div class="kpi"><div class="label">Combined Hours</div><div class="val">${formatHours(totalMins)}</div></div>
      <div class="kpi"><div class="label">Tasks Completed</div><div class="val">${doneTasks}/${tasks.length}</div></div>
      <div class="kpi"><div class="label">Total Work Proofs</div><div class="val">${workLogs.length}</div></div>
    </div>

    <div class="info-grid">
      <div><strong>Group Name:</strong> ${esc(group.name)}</div>
      <div><strong>Track / Focus:</strong> ${esc(group.track || "General OJT")}</div>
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
      </table>` : `<p style="color:#6b7280;">No members assigned to this group.</p>`}

    <h2>Assigned Tasks & Status (${tasks.length})</h2>
    ${tasks.length ? `
      <table>
        <thead><tr><th>Task</th><th>Priority</th><th>Due Date</th><th>Status</th></tr></thead>
        <tbody>
          ${tasks.map(t => `
            <tr>
              <td><strong>${esc(t.title)}</strong>${t.description ? `<div style="color:#4b5563; font-size:10.5px;">${esc(t.description)}</div>` : ""}</td>
              <td><span class="badge ${t.priority === "High" ? "red" : ""}">${esc(t.priority)}</span></td>
              <td>${esc(t.dueDate)}</td>
              <td><span class="badge ${t.status === "Completed" ? "green" : t.status === "In Progress" ? "amber" : ""}">${esc(t.status)}</span></td>
            </tr>`).join("")}
        </tbody>
      </table>` : `<p style="color:#6b7280;">No tasks assigned yet.</p>`}

    <h2>Complete Group Work Timeline & Attached Proofs (${workLogs.length})</h2>
    ${workLogs.length ? workLogs.map((l, idx) => {
      const tsk = tasks.find(t => t.id === l.taskId);
      return `
        <div class="entry">
          <div class="entry-head">
            <div><strong>#${workLogs.length - idx} · ${esc(getStuName(l.studentId))}</strong> — ${esc(l.timestamp || l.date)}</div>
            <div>
              ${tsk ? `<span class="badge indigo">${esc(tsk.title)}</span>` : ""}
              ${reviewBadge(l.reviewStatus)}
            </div>
          </div>
          <div><strong>Work Done:</strong> ${esc(l.workDone)}</div>
          <div class="two-col">
            <div class="subbox"><div class="st">What Was Learned</div>${esc(l.learned)}</div>
            <div class="subbox"><div class="st">Outcome / Result</div>${esc(l.outcome)}</div>
          </div>
          ${l.mentorRemark ? `<div class="remark"><strong>Mentor Remark:</strong> ${esc(l.mentorRemark)}</div>` : ""}
          ${renderProofBlock(l)}
        </div>`;
    }).join("") : `<p style="color:#6b7280;">No work logs submitted by this group yet.</p>`}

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
              <td>${esc(f.challenges || "None")} ${f.howTackled ? `→ ${esc(f.howTackled)}` : ""} ${f.needsHelp ? `<span class="badge red">Needs Help</span>` : ""}</td>
            </tr>`).join("")}
        </tbody>
      </table>` : `<p style="color:#6b7280;">No feedback reflections submitted yet.</p>`}
  `;

  const html = buildReportDocument({
    title: `${group.name} — Whole Group OJT Report`,
    subtitle: `Track: ${group.track || "General OJT"} · ${members.length} members · ${workLogs.length} attached proofs`,
    filename,
    cfg,
    bodyHtml
  });
  presentReport(html, filename, toast);
}
