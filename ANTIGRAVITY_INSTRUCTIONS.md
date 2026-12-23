# Antigravity Token-Saving Instructions & Architecture Spec

Drop `.antigravityrules` (already included in this ZIP) into your project root, and paste the **Starter Prompt** below into Antigravity whenever you want to customize or extend this app.

---

## Copy-Paste Starter Prompt for Antigravity

> You are maintaining an already-working, zero-build Vanilla HTML5/CSS3/ES-Modules OJT Platform located in this workspace (`index.html`, `css/styles.css`, `js/config.js`, `js/icons.js`, `js/api.js`, `js/app.js`, `backend/Code.gs`).
>
> **STRICT TOKEN-SAVING RULES:**
> 1. **DO NOT** convert this project to React/Vite/Tailwind/Next.js or run `npm init` unless I explicitly ask. Keep it zero-build and <100 KB.
> 2. **DO NOT** rewrite entire files when making small changes—inspect only the exact target file from the Architecture Map below and apply minimal surgical diffs.
> 3. **PRESERVE** the pure AMOLED black theme (`--bg: #000000` in `css/styles.css`), GPU-accelerated spring transitions, and CORS-safe `text/plain` POST contract with `backend/Code.gs`.
> 4. **KEEP** Dual-Mode support intact (every new action added to `js/api.js` MUST work in both LocalStorage Demo Mode and Live Google Apps Script `Code.gs` Mode).
>
> **File Responsibility Map (Read ONLY what you need):**
> - `js/config.js` → App title, NGO name, Google Form URL, GAS Web App URL, Admin PIN, 120h target.
> - `js/icons.js` → Inline SVG icons (zero CDN dependencies).
> - `js/api.js` → Data schema, seed demo data, LocalStorage CRUD, and `callGAS()` transport.
> - `js/app.js` → All UI views: Student Check-In/Out, Work Log + Proof Compression, Daily Feedback Modal, Admin Groups, Group Inspector (Tasks / Timeline / Members), Individual Student Drill-Down, CSV Exports.
> - `css/styles.css` → Design tokens, AMOLED layout, animations, responsive rules.
> - `backend/Code.gs` → Google Sheets + Google Form (`Form Responses 1`) + Google Drive (`OJT_Work_Proofs`) backend.
>
> First task: [WRITE YOUR SPECIFIC CHANGE HERE, e.g., "Update js/config.js with my live Google Form URL and add Marathi labels to the Check-In card."]

---

## Data Contract Reference (So Antigravity Never Guesses)
All state lives in `state.db` with 6 flat arrays:
- `students`: `{ id, name, email, phone, college, stream, area, interest, registeredAt }`
- `groups`: `{ id, name, track, description, memberIds[], createdAt }`
- `tasks`: `{ id, groupId, title, description, priority, dueDate, status, createdAt }`
- `attendance`: `{ id, studentId, date, checkIn, checkOut, durationMins, status }`
- `workLogs`: `{ id, studentId, groupId, taskId, date, timestamp, workDone, learned, outcome, proofType, proofUrl, proofName }`
- `feedbacks`: `{ id, studentId, date, timestamp, mood, learningScore, howLearned, challenges, howTackled, needsHelp }`

## How to Save 70%+ Tokens in Antigravity
1. **Point to 1 file per prompt:** Say *"In `js/app.js` inside `renderStudentPortal()`, add..."* instead of *"Look through my project and change..."*.
2. **Never paste `backend/Code.gs` into chat** unless you are adding a new backend sheet/action.
3. **Reuse existing CSS classes** (`.card`, `.log-card`, `.badge-emerald`, `.grid-2`, `.modal-panel`, `.drawer-panel`) instead of asking Antigravity to write new stylesheets.
4. **Match your existing NGO Attendance App:** If you want to copy exact colors or PIN/geo-fence logic from your previous NGO attendance app in Antigravity, just paste that single snippet and tell Antigravity: *"Port only the check-in check inside `API.checkIn()` in `js/api.js`."*
