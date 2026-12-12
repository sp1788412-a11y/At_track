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
- **Account Login & Uninstall Recovery (Email / Phone)**: Sign in with Email or Phone Number to sync classes via optional free **Supabase** cloud storage (or use 1-click `.json` recovery files anytime without internet).
- **AtTrack Assistant Chatbot**: Generates copy-and-share WhatsApp attendance summaries (**Roll + Name**, **Roll Nos Only**, or **Absent Only**), accepts file/folder uploads inside chat, and supports quick commands like `mark 103 absent` or `low attendance`.

---

## How to Install AtTrack (No Coding Needed)

You do **not** download `.exe` or `.apk` files from GitHub—AtTrack installs straight from your browser as a Progressive Web App (PWA):

### Option A: Install as an App on Your Phone or Computer (Recommended)
1. Open **[https://sp1788412-a11y.github.io/At_track/](https://sp1788412-a11y.github.io/At_track/)** in Chrome, Edge, or Safari.
2. Click the **`Install App`** button in the top bar (or follow your browser's 2-tap prompt):
   - **Android (Chrome / Edge)**: Tap **`⋮`** (top-right) → **Install app** (or **Add to Home screen**) → **Install**.
   - **iPhone / iPad (Safari)**: Tap **Share** (`□↑`) → **Add to Home Screen** → **Add**.
   - **Windows / Mac (Chrome / Edge)**: Click the **Install** button inside AtTrack or the **Install icon** on the right side of the browser address bar → **Install**.
3. AtTrack now appears on your Home Screen / Desktop with its own icon and opens **even with no internet**.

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
- `js/config.js` — Optional Supabase URL & Anon Key configuration for cloud recovery
- `js/cloud.js` — Email/Phone account sign-in & cloud sync/recovery engine
- `js/app.js` — Main UI controller, modals, install guide & downloads

---

## Enable Email / Phone Cloud Recovery After Uninstall (Free Supabase Setup)

Because GitHub Pages hosts static files only, your data stays on your phone by default (`IndexedDB` + `localStorage`). To make **Email / Phone Sign-In** recover your classes even after uninstalling the app or switching devices, connect a free **Supabase** backend in 3 minutes:

1. Create a free project at [supabase.com](https://supabase.com).
2. Go to **Authentication → Providers → Email** and turn **OFF** *"Confirm email"* (this lets teachers register & recover immediately using either an Email or Phone Number + 6-character PIN/password without needing paid SMS gateways).
3. Open **SQL Editor** in Supabase and run:
   ```sql
   CREATE TABLE IF NOT EXISTS attrack_user_data (
     user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
     identifier TEXT,
     data JSONB NOT NULL,
     updated_at TIMESTAMPTZ DEFAULT NOW()
   );

   ALTER TABLE attrack_user_data ENABLE ROW LEVEL SECURITY;

   GRANT SELECT, INSERT, UPDATE, DELETE ON public.attrack_user_data TO authenticated;

   DROP POLICY IF EXISTS "Users manage own AtTrack data" ON attrack_user_data;

   CREATE POLICY "Users manage own AtTrack data"
     ON attrack_user_data
     FOR ALL
     USING (auth.uid() = user_id)
     WITH CHECK (auth.uid() = user_id);
   ```
4. Copy your **Project URL** and **Anon Public Key** from **Project Settings → API**:
   - Paste them directly inside AtTrack under **Account → Cloud Backup Server Setup**, **OR**
   - Put them permanently in `js/config.js` and push to GitHub so every teacher using your link automatically gets cloud backup & uninstall recovery.

## Data Privacy & Offline Backups
All student lists, attendance records, marks, and queued scan photos stay **locally on your device** (`IndexedDB` + `localStorage`) and only sync to your configured cloud account when signed in online. You can also save/restore a portable `.json` recovery file anytime under **Sign In / Account** or **Reports & Export**.
