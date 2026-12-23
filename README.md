# Aaramb OJT

**Aaramb OJT** is a lightweight, mobile-first On-the-Job Training (OJT) tracking platform built for **Navjeevan Lok Vikas Sanstha**. Supports both **AMOLED Dark Mode** and **Light Mode**, live **Google Sheets & Google Drive** storage, Android APK, and instant GitHub Pages web hosting.

## Live Links
- **Website (GitHub Pages):** https://swaroopwaghmare5u-create.github.io/aaramb-ojt/
- **Android APK Download:** [Download Aaramb-OJT.apk (Latest Release)](https://github.com/swaroopwaghmare5u-create/aaramb-ojt/releases/latest/download/Aaramb-OJT.apk)

## Features
- **Student Login, Create Account & Admin Login:** Secure salted SHA-256 password auth synced straight to Google Sheets (`Students_Manual` & `Student_Auth`).
- **1-Tap Check-In / Check-Out:** Live IST clock, active session timer, and 120-hour OJT target progress bar.
- **Daily Work Log + Google Drive Proof Storage:** Logs work done, learning, and outcome with auto-compressed photo/file uploads saved directly inside Google Drive (`OJT_Work_Proofs`).
- **Dark & Light Mode:** Toggle instantly between pure AMOLED black and crisp light mode from the header.
- **Admin Command Center (6 Tabs):**
  - **Groups & Work:** Create, edit, and delete groups; assign, edit, and delete tasks with overdue alerts.
  - **Students & Attendance:** Search/filter by status & group, Top OJT Hours leaderboard, manual attendance logging, edit/remove students, and CSV exports.
  - **Work Proofs Review Hub:** Filter by status/group/date and approve or request revision with mentor remarks.
  - **Daily Feedback:** Reflections & mentor-help flags with date filtering and CSV export.
  - **Announcements:** Post normal or high-priority notices shown to all students.
  - **Drive & Settings:** Live Drive & Sheet connection status, direct folder/sheet links, Form URL, target hours, and masked password change.
- **Individual & Whole Group PDF Reports (with Attached Proofs):** Clean A4 printable PDF exports embedding Google Drive proof thumbnails, base64 images, clickable Drive links, attendance logs, tasks, reflections, and mentor remarks.

## Run Locally
Open `index.html` with VS Code Live Server or:
```bash
python -m http.server 8088
```

## Google Apps Script Backend
The backend lives in `backend/Code.gs` and connects directly to your Google Form's linked Google Sheet and Google Drive folder (`OJT_Work_Proofs`).
1. Open your Google Sheet → **Extensions → Apps Script**.
2. Paste `backend/Code.gs`, save, and deploy as **Web App** (Execute as: **Me**, Access: **Anyone**).
3. Paste the `/exec` URL in **Admin → Drive & Settings** (or configure it in `js/config.js`).
