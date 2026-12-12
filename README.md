# AtTrack — Offline-First Teacher Attendance, Marks & Criteria Tracker

**Live App:** [https://sp1788412-a11y.github.io/At_track/](https://sp1788412-a11y.github.io/At_track/)  
**Repository:** [https://github.com/sp1788412-a11y/At_track](https://github.com/sp1788412-a11y/At_track)

**AtTrack** is a fast, offline-first Progressive Web App (PWA) built for teachers in schools, colleges, coaching institutes, and workshops. Track unlimited classes, student rosters, daily/session attendance, marks, custom grading criteria, visual analytics, and WhatsApp summaries—all stored safely on your device even when campus internet is unavailable.

---

## Why AtTrack?
- **Starts Clean (No Dummy Clutter)**: Opens with a blank workspace ready for your own classes (with an optional *Load Sample Demo* button if you want to explore first).
- **Works Offline in Classrooms**: Dual-layer device storage (`IndexedDB` + `localStorage`) and Service Worker caching (`sw.js`) keep your app and data working without Wi-Fi or mobile data.
- **Many Classes, One Switcher**: Switch between all your classes/batches in one tap from the top **`Classes:`** bar, or clone an existing class setup for another division.
- **Visual Graphs & Diagrams**: Built-in offline SVG charts show Attendance Breakdown (Donut), Session-by-Session Attendance Trends vs. Minimum %, Grade Distribution (`A+` to `F`), Criteria Averages, and per-student mini analytics.
- **Easy 1-Click Downloads**: Export Excel-ready UTF-8 CSVs (**Attendance Register**, **Marks & Grades**, or **Full Consolidated Report**), print/save PDFs, or download full JSON backups right from Overview, Attendance, Marks, or Reports.
- **Universal File, Folder & Camera Import**:
  - Upload `.pdf`, `.docx`, `.xlsx`, `.odt`, `.rtf`, `.csv`, `.tsv`, `.txt`, `.json`, `.html`, `.xml`, images, or entire folders—defaulting to **Attendance Roster Only (Roll & Name)**, with a toggle for **Roster + Marks**.
  - Snap/upload photos of paper registers using **Camera Scan** (works offline via the **Offline Scan Queue**, or extracts text via OCR when online).
- **AtTrack Assistant Chatbot**: Generates copy-and-share WhatsApp attendance summaries (**Roll + Name**, **Roll Nos Only**, or **Absent Only**), accepts file/folder uploads inside chat, and supports quick commands like `mark 103 absent` or `low attendance`.

---

## How to Install AtTrack

### Option A: Install as an App on Your Phone or Computer (Recommended)
1. Open **[https://sp1788412-a11y.github.io/At_track/](https://sp1788412-a11y.github.io/At_track/)**.
2. Install to your device:
   - **Android (Chrome / Edge)**: Tap the **`⋮`** menu → **Install app** (or **Add to Home screen**).
   - **iPhone / iPad (Safari)**: Tap the **Share** button (`□↑`) → **Add to Home Screen** → **Add**.
   - **Windows / Mac (Chrome / Edge)**: Click the **Install icon** (`⊕` / monitor-down arrow) on the right side of the address bar → **Install**.
3. Once installed, AtTrack opens in its own window and works **offline** without needing an internet connection.

### Option B: Run Locally Without Any Server or Installation
1. Download or clone the repository:
   ```powershell
   git clone https://github.com/sp1788412-a11y/At_track.git
   ```
2. Open the folder and double-click **`index.html`** in Chrome, Edge, or any modern browser.
   - *(Tip: For full PWA Service Worker caching locally, serve the folder over HTTP—for example `python -m http.server 8080` or VS Code Live Server—and open `http://localhost:8080`.)*

---

## Quick Teacher Workflow
1. **Create a Class**: Click **`+ Create Your First Class`** (or **`+ Add Class`**), set class name, subject, target strength, and minimum attendance % alert.
2. **Add Students**: Use **Quick Add**, **Generate 1..N Rolls**, **Upload File / Folder** (PDF/Word/Excel/CSV/Folder), or **Camera Scan**.
3. **Take Attendance**: Pick Date & Session (`Morning`, `Lecture 1`, `Lab`, etc.), mark `P` / `A` / `L` / `E`, then tap **`WhatsApp / Share Summary`** to copy or share Present/Absent lists.
4. **Track Marks & View Diagrams**: Add exams/criteria in **Marks & Criteria**, check live charts in **Overview** & **Reports & Export**, and download CSVs or JSON backups anytime.

---

## Project Structure
- `index.html` — App shell, navigation & responsive header
- `styles.css` — Light workspace styling, charts, mobile layout & print styles
- `manifest.json` & `sw.js` — PWA install manifest & offline Service Worker cache
- `icons/attrack-logo.svg` — AtTrack app logo & favicon
- `js/store.js` — `IndexedDB` + `localStorage` persistence, backup reminder & CSV builders
- `js/charts.js` — Offline SVG charts (Donut, Session Trend, Grade Distribution, Criteria Bars)
- `js/scanner.js` — Camera capture, contrast enhancement, OCR & smart text parsers
- `js/importer.js` — Offline PDF, Word, Excel, CSV, JSON & folder reader
- `js/chatbot.js` — AtTrack Assistant & WhatsApp summary generator
- `js/app.js` — Main UI controller, modals & downloads

---

## Data Privacy & Backups
All student lists, attendance records, marks, and queued scan photos stay **100% locally on your device** (`IndexedDB` + `localStorage`). Use **Reports & Export → Full App Backup (JSON)** periodically to save a portable backup file if you switch devices or clear browser data.
