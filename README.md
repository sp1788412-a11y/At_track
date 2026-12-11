# AtTrack — Offline-First Teacher Attendance, Marks & Criteria Tracker

**AtTrack** is a lightweight, offline-first web application & PWA designed for teachers in schools, colleges, coaching institutes, and workshops to track student attendance, marks, and custom criteria.

## Key Features
- **Multi-Class Switcher**: Manage unlimited classes/batches with one-click switching, class cloning, target strength tracking, and institution presets.
- **Offline-First Storage**: Automatic dual-layer persistence (`IndexedDB` + `localStorage`), persistent storage request, JSON backup/restore, and Service Worker caching (`sw.js`) for reliable use in low/no-network classrooms.
- **Fast Attendance Roll Call**: Date & session/period tracking (`P` Present, `A` Absent, `L` Late, `E` Excused), bulk mark all present, in-place updates without scroll-jump, and automatic low-attendance alerts.
- **Marks & Custom Criteria Matrix**: Track numeric exams, quizzes, lab practicals, letter grades, or pass/fail criteria with configurable weightages and live grade calculation.
- **Universal File & Folder Importer**: Read student lists offline from `.pdf`, `.docx`, `.xlsx`, `.odt`, `.rtf`, `.csv`, `.tsv`, `.txt`, `.json`, `.html`, `.xml`, images, or entire folders—with a **Roster Only (Roll & Name)** default mode and optional **Roster + Marks** import.
- **Camera & Image OCR Scanner**: Capture registers or marks sheets via live camera or photo upload, enhance contrast, queue photos offline in `IndexedDB`, or run in-browser OCR when online.
- **AtTrack Assistant Chatbot**: Built-in offline assistant that generates copy-and-share WhatsApp summaries (Roll + Name, Roll Numbers Only, or Absent Only) and accepts file/folder uploads right inside chat.
- **Reports & Exports**: Export full gradebook CSV, attendance register CSV, or print/save PDF reports.

## Project Structure
- `index.html` — App shell & navigation
- `styles.css` — Responsive light UI & print styles
- `manifest.json` & `sw.js` — PWA manifest & offline caching
- `icons/attrack-logo.svg` — App logo & favicon
- `js/store.js` — IndexedDB + `localStorage` persistence & grade/attendance calculations
- `js/scanner.js` — Camera capture, image enhancement, OCR, and line parsers
- `js/importer.js` — Offline PDF, Word, Excel, CSV, JSON, and folder parser
- `js/chatbot.js` — Offline Assistant & WhatsApp summary generator
- `js/app.js` — Main UI controller & modals

## Publishing on GitHub Pages
1. Push this repository to [sp1788412-a11y/AtTrack](https://github.com/sp1788412-a11y/AtTrack) (`main` branch).
2. Go to **Settings → Pages** in your GitHub repository.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select **`main`** and **`/ (root)`**, and click **Save**.
4. Your live HTTPS PWA URL will be available at `https://sp1788412-a11y.github.io/AtTrack/`.
