(function (global) {
  const Store = global.ClassStore;
  const Scanner = global.ClassScanner;
  const Cloud = global.AtTrackCloud;
  const Motion = global.AtTrackMotion;

  let state = Store.loadState();
  let modalStateToken = 0;
  let activeModalCleanup = null;
  let deferredInstallPrompt = null;
  let cloudSyncTimer = null;
  let searchQuery = '';
  let attendanceFilter = 'ALL';
  let selectedReportMonth = 'ALL';
  let defaulterThresholdOverride = null;
  let scannerState = {
    mode: 'students', // 'students' | 'marks'
    hasImage: false,
    rawText: '',
    parsedStudents: [],
    parsedMarks: [],
    targetCriterionId: '',
    newCriterionName: 'Scanned Test',
    newCriterionMax: 20
  };

  const els = {
    sidebar: document.getElementById('sidebar'),
    openSidebarBtn: document.getElementById('openSidebarBtn'),
    closeSidebarBtn: document.getElementById('closeSidebarBtn'),
    sidebarClassList: document.getElementById('sidebarClassList'),
    sidebarAddClassBtn: document.getElementById('sidebarAddClassBtn'),
    sidebarScanBtn: document.getElementById('sidebarScanBtn'),
    topClassPills: document.getElementById('topClassPills'),
    topAddClassBtn: document.getElementById('topAddClassBtn'),
    manageClassesBtn: document.getElementById('manageClassesBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    installAppBtn: document.getElementById('installAppBtn'),
    accountBtn: document.getElementById('accountBtn'),
    topScanBtn: document.getElementById('topScanBtn'),
    classBanner: document.getElementById('classBanner'),
    mainContent: document.getElementById('mainContent'),
    storageStatus: document.getElementById('storageStatus'),
    networkPill: document.getElementById('networkPill'),
    networkDot: document.getElementById('networkDot'),
    networkText: document.getElementById('networkText'),
    modalBackdrop: document.getElementById('modalBackdrop'),
    modalCard: document.getElementById('modalCard'),
    modalTitle: document.getElementById('modalTitle'),
    modalBody: document.getElementById('modalBody'),
    modalCloseBtn: document.getElementById('modalCloseBtn'),
    toastContainer: document.getElementById('toastContainer')
  };

  function escapeHTML(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(message, type = 'info') {
    const div = document.createElement('div');
    div.className = `toast toast-${type}`;
    div.textContent = message;
    els.toastContainer.appendChild(div);
    if (Motion) {
      Motion.animateToastIn(div);
      setTimeout(() => Motion.animateToastOut(div, () => div.remove()), 3000);
    } else {
      setTimeout(() => div.remove(), 3200);
    }
  }

  function updateThemeButtonUI() {
    if (!els.themeToggleBtn) return;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    els.themeToggleBtn.innerHTML = isDark ? '&#9728;' : '&#9790;';
    els.themeToggleBtn.title = isDark ? 'Switch to Classroom Daylight theme' : 'Switch to Midnight Chalkboard theme';
    els.themeToggleBtn.setAttribute('aria-label', els.themeToggleBtn.title);
  }

  function toggleTheme() {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const next = isDark ? 'light' : 'dark';
    if (next === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    try {
      localStorage.setItem('attrack_theme_v1', next);
    } catch (e) {}
    updateThemeButtonUI();
    toast(next === 'dark' ? 'Midnight Chalkboard theme enabled' : 'Classroom Daylight theme enabled', 'info');
  }

  function updateAccountButtonUI() {
    if (!els.accountBtn) return;
    const sess = Cloud ? Cloud.loadSession() : null;
    if (sess) {
      const label = String(sess.teacherName || sess.identifier || 'Account');
      const short = label.length > 15 ? label.slice(0, 14) + '…' : label;
      els.accountBtn.innerHTML = sess.mode === 'cloud'
        ? `&#9729;&#65039; <span class="btn-label-mobile-hide">${escapeHTML(short)}</span>`
        : `&#128100; <span class="btn-label-mobile-hide">${escapeHTML(short)}</span>`;
      els.accountBtn.classList.add('is-signed-in');
      els.accountBtn.title = `Signed in as ${sess.identifier} (${sess.mode === 'cloud' ? 'Cloud Sync Active' : 'Local Profile'})`;
    } else {
      els.accountBtn.innerHTML = '&#128100; <span class="btn-label-mobile-hide">Sign In</span>';
      els.accountBtn.classList.remove('is-signed-in');
      els.accountBtn.title = 'Sign in with Email or Phone to backup & recover your data';
    }
  }

  function updateInstallButtonUI() {
    if (!els.installAppBtn) return;
    const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (isStandalone) {
      els.installAppBtn.innerHTML = '&#9989; <span class="btn-label-mobile-hide">App Installed</span>';
      els.installAppBtn.classList.remove('is-ready');
      els.installAppBtn.title = 'AtTrack is installed on this device';
    } else if (deferredInstallPrompt) {
      els.installAppBtn.innerHTML = '&#128242; <span class="btn-label-mobile-hide">Install App</span>';
      els.installAppBtn.classList.add('is-ready');
      els.installAppBtn.title = 'Click to install AtTrack on your device now';
    } else {
      els.installAppBtn.innerHTML = '&#128242; <span class="btn-label-mobile-hide">Install App</span>';
      els.installAppBtn.classList.remove('is-ready');
      els.installAppBtn.title = 'See 3-step guide to install AtTrack on Phone or PC';
    }
  }

  function scheduleCloudSync() {
    if (!Cloud || !Cloud.isCloudConfigured() || navigator.onLine === false) return;
    const sess = Cloud.loadSession();
    if (!sess || sess.mode !== 'cloud') return;
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(async () => {
      try {
        const synced = await Cloud.pushToCloud(state);
        if (synced && els.storageStatus) {
          const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          els.storageStatus.innerHTML = `<span class="dot-online"></span> Cloud &amp; offline synced · ${t}`;
        }
      } catch (e) {
        // Offline / retry later silently; local offline save already succeeded
      }
    }, 1600);
  }

  function persist(silent = false, markEdited = !silent) {
    if (markEdited) {
      state.hasUserEdits = true;
      state.isDemo = false;
    }
    const ok = Store.saveState(state);
    if (ok) {
      const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      els.storageStatus.innerHTML = `<span class="dot-online"></span> Saved offline · ${t}`;
      if (markEdited) scheduleCloudSync();
    } else if (!silent) {
      toast('Warning: Could not save to device storage.', 'error');
    }
  }

  function updateNetworkStatus() {
    const online = navigator.onLine !== false;
    if (!els.networkPill || !els.networkDot || !els.networkText) return;
    els.networkPill.classList.toggle('is-offline', !online);
    els.networkDot.className = online ? 'dot-online' : 'dot-offline';
    els.networkText.textContent = online ? 'Online · Saved Offline' : 'Offline Mode · Saved in App';
  }

  async function saveBackupToDevice() {
    state.lastBackupAt = new Date().toISOString();
    state.backupSnoozedUntil = null;
    const json = JSON.stringify(state, null, 2);
    const filename = `attrack-offline-backup-${Store.todayISO()}.json`;
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: 'AtTrack Backup JSON', accept: { 'application/json': ['.json'] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(json);
        await writable.close();
        persist(true, false);
        renderMainView();
        toast('Backup saved directly to your device file!', 'success');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    persist(true, false);
    downloadFile(filename, json, 'application/json');
    renderMainView();
    toast('Backup JSON downloaded to device.', 'success');
  }

  function downloadFile(filename, content, mimeType) {
    const finalContent = (mimeType && mimeType.includes('csv') && typeof content === 'string')
      ? '\uFEFF' + content
      : content;
    const blob = new Blob([finalContent], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadClassCSV(cls, kind) {
    const safeSlug = (cls.name || 'class').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (kind === 'attendance') {
      downloadFile(`${safeSlug}-attendance.csv`, Store.buildAttendanceRegisterCSV(cls), 'text/csv;charset=utf-8;');
      toast('Attendance CSV downloaded!', 'success');
    } else if (kind === 'marks') {
      downloadFile(`${safeSlug}-marks.csv`, Store.buildMarksCSV(cls), 'text/csv;charset=utf-8;');
      toast('Marks CSV downloaded!', 'success');
    } else {
      downloadFile(`${safeSlug}-full-report.csv`, Store.buildClassReportCSV(cls), 'text/csv;charset=utf-8;');
      toast('Full report CSV downloaded!', 'success');
    }
  }

  function openModal(title, html, onMount) {
    if (activeModalCleanup) {
      try { activeModalCleanup(); } catch (e) {}
      activeModalCleanup = null;
    }
    modalStateToken++;
    els.modalTitle.textContent = title;
    els.modalBody.innerHTML = html;
    if (Motion) {
      Motion.animateModalOpen(els.modalBackdrop, els.modalCard);
    } else {
      els.modalBackdrop.classList.remove('hidden');
    }
    if (onMount) onMount(els.modalBody);
  }

  function closeModal() {
    if (activeModalCleanup) {
      try { activeModalCleanup(); } catch (e) {}
      activeModalCleanup = null;
    }
    Scanner.stopCamera();
    const token = ++modalStateToken;
    if (Motion) {
      Motion.animateModalClose(els.modalBackdrop, els.modalCard, () => {
        if (token === modalStateToken) {
          els.modalBody.innerHTML = '';
        }
      });
    } else {
      els.modalBackdrop.classList.add('hidden');
      els.modalBody.innerHTML = '';
    }
  }

  function switchClass(classId) {
    state.activeClassId = classId;
    searchQuery = '';
    attendanceFilter = 'ALL';
    persist(true);
    renderAll();
  }

  function switchView(view) {
    state.activeView = view;
    persist(true);
    renderNav();
    renderMainView();
    els.sidebar.classList.remove('open');
  }

  function renderNav() {
    document.querySelectorAll('.nav-item[data-view], .mobile-nav-item[data-view]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === state.activeView);
    });
    if (Motion && Motion.syncNavFlipIndicator) Motion.syncNavFlipIndicator();
  }

  function renderClassSwitchers() {
    const classes = state.classes;
    const activeId = state.activeClassId;

    // Sidebar list
    els.sidebarClassList.innerHTML = classes.map(cls => {
      const count = (cls.students || []).length;
      const strength = cls.strength || count;
      return `
        <button class="sidebar-class-btn ${cls.id === activeId ? 'active' : ''}" data-select-class="${escapeHTML(cls.id)}">
          <span class="class-dot" style="background:${escapeHTML(cls.color || '#4f46e5')}"></span>
          <div class="sidebar-class-meta">
            <div class="sidebar-class-title">${escapeHTML(cls.name)}</div>
            <div class="sidebar-class-sub">${escapeHTML(cls.institutionType)} · ${count}/${strength}</div>
          </div>
        </button>
      `;
    }).join('');

    // Topbar "Many Classes" pills
    els.topClassPills.innerHTML = classes.map(cls => {
      const count = (cls.students || []).length;
      return `
        <button class="class-pill ${cls.id === activeId ? 'active' : ''}" data-select-class="${escapeHTML(cls.id)}">
          <span class="class-dot" style="background:${escapeHTML(cls.color || '#4f46e5')}"></span>
          <span>${escapeHTML(cls.name)}</span>
          <span class="class-pill-count">${count}</span>
        </button>
      `;
    }).join('');

    document.querySelectorAll('[data-select-class]').forEach(btn => {
      btn.addEventListener('click', () => switchClass(btn.dataset.selectClass));
    });
  }

  function renderClassBanner() {
    const cls = Store.getActiveClass(state);
    if (!cls) {
      els.classBanner.innerHTML = `
        <div class="class-banner-left">
          <div>
            <h1 class="class-banner-title">No Classes Yet</h1>
            <div class="class-banner-meta">Create your first class to start tracking attendance, marks, and criteria.</div>
          </div>
        </div>
        <div class="class-banner-actions">
          <button class="btn btn-primary" id="bannerAddClassBtn">+ Create First Class</button>
        </div>
      `;
      document.getElementById('bannerAddClassBtn')?.addEventListener('click', () => openClassModal());
      return;
    }

    const enrolled = (cls.students || []).length;
    const strength = cls.strength || enrolled;
    const initials = (cls.name || 'C').split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('');
    els.classBanner.style.setProperty('--class-accent', cls.color || '#4f46e5');

    els.classBanner.innerHTML = `
      <div class="class-banner-left">
        <div class="class-badge-lg" style="background:${escapeHTML(cls.color || '#4f46e5')}">${escapeHTML(initials || 'C')}</div>
        <div>
          <h1 class="class-banner-title">${escapeHTML(cls.name)}</h1>
          <div class="class-banner-meta">
            <span class="meta-tag">${escapeHTML(cls.institutionType || 'Class')}</span>
            ${cls.subject ? `<span>${escapeHTML(cls.subject)}</span>` : ''}
            ${cls.section ? `<span>· ${escapeHTML(cls.section)}</span>` : ''}
            ${cls.schedule ? `<span>· ${escapeHTML(cls.schedule)}</span>` : ''}
            <span>· Strength: <strong>${enrolled}/${strength}</strong></span>
          </div>
        </div>
      </div>
      <div class="class-banner-actions no-print">
        <button class="btn btn-sm" id="bannerTakeAttBtn">&#10003; Take Attendance</button>
        <button class="btn btn-sm" id="bannerScanBtn">&#128247; Scan List / Marks</button>
        <button class="btn btn-sm" id="bannerEditClassBtn">&#9998; Edit Class</button>
      </div>
    `;

    document.getElementById('bannerTakeAttBtn')?.addEventListener('click', () => switchView('attendance'));
    document.getElementById('bannerScanBtn')?.addEventListener('click', () => openScannerModal('students'));
    document.getElementById('bannerEditClassBtn')?.addEventListener('click', () => openClassModal(cls));
    if (Motion) Motion.animateClassBanner(els.classBanner);
  }

  function renderMainView() {
    const cls = Store.getActiveClass(state);
    if (!cls) {
      els.classBanner.style.setProperty('--class-accent', '#4f46e5');
      els.mainContent.innerHTML = `
        <div class="welcome-bento">
          <div class="welcome-hero-card">
            <span class="welcome-kicker">&#9889; Offline-First Teacher Studio</span>
            <div class="welcome-brand-row">
              <img src="icons/attrack-logo.svg" alt="AtTrack logo" width="56" height="56" style="border-radius:15px;box-shadow:var(--shadow)" />
              <div>
                <h2 class="welcome-title">Welcome to AtTrack</h2>
                <div class="hint" style="margin-top:3px">Clean workspace — zero temporary clutter</div>
              </div>
            </div>
            <p class="welcome-subtitle">Track multiple classes, daily attendance, custom criteria &amp; marks, PDF/Camera roster imports, and WhatsApp roll summaries—even with zero Wi-Fi inside classrooms.</p>
            <div class="welcome-chips">
              <span class="welcome-chip">&#128247; Camera &amp; PDF Scan</span>
              <span class="welcome-chip">&#128172; WhatsApp Summaries</span>
              <span class="welcome-chip">&#128202; Live SVG Charts</span>
              <span class="welcome-chip">&#9729;&#65039; Email / Phone Recovery</span>
            </div>
            <div class="welcome-actions">
              <button class="btn btn-primary" id="emptyCreateClassBtn">+ Create Your First Class</button>
              <button class="btn" id="emptyRecoverBtn">&#128100; Sign In / Recover Data</button>
              <button class="btn" id="emptyInstallBtn">&#128242; How to Install App</button>
              <button class="btn btn-ghost" id="emptyLoadDemoBtn">Load Sample Demo</button>
            </div>
          </div>

          <div class="welcome-preview-stack">
            <div class="preview-bento-card">
              <div class="stat-top">
                <span class="stat-label">Live Telemetry Preview</span>
                <span class="badge badge-success">Offline Ready</span>
              </div>
              <div style="display:flex;align-items:center;gap:14px;margin-top:12px">
                <svg viewBox="0 0 72 72" width="68" height="68" aria-hidden="true">
                  <circle cx="36" cy="36" r="28" fill="none" stroke="var(--chart-track)" stroke-width="8" />
                  <circle class="mini-ring-arc" cx="36" cy="36" r="28" fill="none" stroke="#16a34a" stroke-width="8" stroke-dasharray="161 176" transform="rotate(-90 36 36)" />
                  <text x="36" y="40" text-anchor="middle" font-size="14" font-weight="800" fill="var(--text)">92%</text>
                </svg>
                <div>
                  <div style="font-weight:700;font-size:15px">Instant Attendance &amp; Marks</div>
                  <div style="font-size:12.5px;color:var(--text-muted);margin-top:2px">Donut graphs, session trends, and grade bars draw automatically as you mark.</div>
                </div>
              </div>
            </div>
            <div class="preview-bento-card preview-dark">
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:700;color:#5eead4">
                <span>&#128172; 1-Tap WhatsApp Summary</span>
                <span>Morning Session</span>
              </div>
              <div class="preview-wa-bubble">
                Present (42): 01..44<br />
                Absent (2): 14 Aarav, 29 Diya<br />
                Attendance: 95%
              </div>
            </div>
          </div>
        </div>
      `;
      document.getElementById('emptyCreateClassBtn')?.addEventListener('click', () => openClassModal());
      document.getElementById('emptyRecoverBtn')?.addEventListener('click', () => openAccountModal());
      document.getElementById('emptyInstallBtn')?.addEventListener('click', () => handleInstallClick());
      document.getElementById('emptyLoadDemoBtn')?.addEventListener('click', () => {
        state = Store.createSeedState();
        state.explicitDemo = true;
        persist(false, false);
        renderAll();
        toast('Sample demo classes loaded!', 'info');
      });
      if (Motion) Motion.animateViewTransition(els.mainContent);
      return;
    }

    switch (state.activeView) {
      case 'attendance':
        renderAttendanceView(cls);
        break;
      case 'students':
        renderStudentsView(cls);
        break;
      case 'marks':
        renderMarksView(cls);
        break;
      case 'reports':
        renderReportsView(cls);
        break;
      case 'overview':
      default:
        renderOverviewView(cls);
        break;
    }
    if (Motion) Motion.animateViewTransition(els.mainContent);
  }

  /* ==================== OVERVIEW VIEW ==================== */
  function renderOverviewView(cls) {
    const students = Store.sortStudents(cls.students || []);
    const enrolled = students.length;
    const strength = cls.strength || enrolled;
    const attOverview = Store.getClassAttendanceOverview(cls);
    const criteria = cls.criteria || [];

    let markPctSum = 0;
    let markPctCount = 0;
    const attentionList = [];

    for (const st of students) {
      const att = Store.getStudentAttendanceStats(cls, st.id);
      const mk = Store.getStudentMarksSummary(cls, st.id);
      if (mk.finalPct !== null) {
        markPctSum += mk.finalPct;
        markPctCount++;
      }
      const lowAtt = att.percentage !== null && att.percentage < (cls.minAttendancePct ?? 75);
      const lowMark = mk.finalPct !== null && mk.finalPct < 45;
      if (lowAtt || lowMark) {
        attentionList.push({ st, att, mk, lowAtt, lowMark });
      }
    }
    const avgMarksPct = markPctCount > 0 ? Math.round(markPctSum / markPctCount) : null;

    const recentSessions = Object.values(cls.attendance || {})
      .sort((a, b) => (b.date + b.session).localeCompare(a.date + a.session))
      .slice(0, 5);

    const showBackupTip = Store.needsBackupReminder(state);

    els.mainContent.innerHTML = `
      ${showBackupTip ? `
        <div class="toolbar no-print" style="background:var(--warning-soft);border-color:#fcd34d">
          <div style="font-size:13px;color:#92400e">
            <strong>Backup Reminder:</strong> Your attendance &amp; marks are stored locally on this device. Export a quick JSON backup to keep a safe copy.
          </div>
          <div class="toolbar-group">
            <button class="btn btn-primary btn-sm" id="ovBackupNowBtn">Backup Now</button>
            <button class="btn btn-sm" id="ovSnoozeBackupBtn">Remind Later</button>
          </div>
        </div>
      ` : ''}
      <div class="stats-grid">
        <div class="stat-card" style="--stat-accent:#4f46e5">
          <div class="stat-top">
            <div class="stat-label">Enrolled / Strength</div>
            <span class="stat-icon">&#128101;</span>
          </div>
          <div class="stat-value"><span class="stat-value-num">${enrolled}</span> <span style="font-size:16px;color:var(--text-muted);font-weight:600">/ ${strength}</span></div>
          <div class="stat-sub">${strength > enrolled ? `${strength - enrolled} seats remaining` : 'Roster filled'}</div>
        </div>
        <div class="stat-card" style="--stat-accent:#16a34a">
          <div class="stat-top">
            <div class="stat-label">Average Attendance</div>
            <span class="stat-icon" style="background:var(--success-soft);color:var(--success)">&#10003;</span>
          </div>
          <div class="stat-value"><span class="stat-value-num">${attOverview.averagePct !== null ? attOverview.averagePct + '%' : '—'}</span></div>
          <div class="stat-sub">${attOverview.sessionCount} session(s) recorded</div>
        </div>
        <div class="stat-card" style="--stat-accent:#0d9488">
          <div class="stat-top">
            <div class="stat-label">Average Score</div>
            <span class="stat-icon" style="background:var(--accent-soft);color:var(--accent)">&#9733;</span>
          </div>
          <div class="stat-value"><span class="stat-value-num">${avgMarksPct !== null ? avgMarksPct + '%' : '—'}</span></div>
          <div class="stat-sub">${criteria.length} tracking criteria active</div>
        </div>
        <div class="stat-card" style="--stat-accent:${attentionList.length ? '#dc2626' : '#16a34a'}">
          <div class="stat-top">
            <div class="stat-label">Needs Attention</div>
            <span class="stat-icon" style="background:${attentionList.length ? 'var(--danger-soft)' : 'var(--success-soft)'};color:${attentionList.length ? 'var(--danger)' : 'var(--success)'}">!</span>
          </div>
          <div class="stat-value" style="color:${attentionList.length ? 'var(--danger)' : 'var(--success)'}"><span class="stat-value-num">${attentionList.length}</span></div>
          <div class="stat-sub">Below ${cls.minAttendancePct ?? 75}% att. or 45% marks</div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Attendance Breakdown</h3>
            <button class="btn btn-sm" id="ovDlAttBtn">&#11015; Attendance CSV</button>
          </div>
          <div class="card-body">
            ${global.AtTrackCharts ? global.AtTrackCharts.renderAttendanceDonutSVG(cls) : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Session Attendance Trend</h3>
            <span style="font-size:11px;color:var(--text-muted)">Last 10 sessions</span>
          </div>
          <div class="card-body">
            ${global.AtTrackCharts ? global.AtTrackCharts.renderSessionTrendSVG(cls) : ''}
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Grade Distribution</h3>
            <button class="btn btn-sm" id="ovDlMarksBtn">&#11015; Marks CSV</button>
          </div>
          <div class="card-body">
            ${global.AtTrackCharts ? global.AtTrackCharts.renderGradeDistributionSVG(cls) : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Criteria Averages</h3>
            <button class="btn btn-sm" id="ovDlFullBtn">&#11015; Full Report CSV</button>
          </div>
          <div class="card-body">
            ${global.AtTrackCharts ? global.AtTrackCharts.renderCriteriaBarsHTML(cls) : ''}
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Quick Actions</h3>
          </div>
          <div class="card-body" style="display:flex;flex-wrap:wrap;gap:10px;">
            <button class="btn btn-primary" data-quick-view="attendance">&#10003; Mark Today's Attendance</button>
            <button class="btn btn-accent" id="ovScanStudentsBtn">&#128247; Scan Student List</button>
            <button class="btn btn-accent" id="ovScanMarksBtn">&#128247; Scan Marks Sheet</button>
            <button class="btn" data-quick-view="students">+ Add Students / Strength</button>
            <button class="btn" data-quick-view="marks">+ Add Marks / Criteria</button>
            <button class="btn" id="ovAddClassBtn">+ Add Another Class</button>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Recent Attendance Sessions</h3>
            <button class="btn btn-sm" data-quick-view="attendance">Open Roll Call</button>
          </div>
          <div class="card-body">
            ${recentSessions.length === 0 ? `
              <div class="empty-state" style="padding:18px 8px">No attendance sessions recorded yet.</div>
            ` : `
              <table>
                <thead>
                  <tr><th>Date</th><th>Session</th><th>Present</th><th>Absent</th><th></th></tr>
                </thead>
                <tbody>
                  ${recentSessions.map(s => {
                    const vals = Object.values(s.records || {});
                    const p = vals.filter(r => r.status === 'P' || r.status === 'L').length;
                    const a = vals.filter(r => r.status === 'A').length;
                    return `
                      <tr>
                        <td><strong>${escapeHTML(s.date)}</strong></td>
                        <td>${escapeHTML(s.session)}</td>
                        <td><span class="badge badge-success">${p}</span></td>
                        <td><span class="badge badge-danger">${a}</span></td>
                        <td><button class="btn btn-sm" data-jump-session="${escapeHTML(s.date)}::${escapeHTML(s.session)}">Edit</button></td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            `}
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Criteria Configured (${criteria.length})</h3>
            <button class="btn btn-sm" id="ovAddCriterionBtn">+ Add Criterion</button>
          </div>
          <div class="card-body">
            ${criteria.length === 0 ? `
              <div class="empty-state" style="padding:18px 8px">No grading criteria added yet.</div>
            ` : `
              <table>
                <thead>
                  <tr><th>Criterion</th><th>Category</th><th>Max Score</th><th>Weight</th></tr>
                </thead>
                <tbody>
                  ${criteria.map(c => `
                    <tr>
                      <td><strong>${escapeHTML(c.name)}</strong></td>
                      <td><span class="badge badge-neutral">${escapeHTML(c.category || 'General')}</span></td>
                      <td>${c.type === 'numeric' ? c.maxScore : escapeHTML(c.type)}</td>
                      <td>${c.weightPct ? c.weightPct + '%' : '—'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            `}
            ${Number(cls.attendanceWeightPct) > 0 ? `<p style="margin:10px 0 0;font-size:12px;color:var(--text-muted)">Attendance contributes <strong>${cls.attendanceWeightPct}%</strong> to final weighted score.</p>` : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Students Needing Attention</h3>
            <button class="btn btn-sm" id="ovDefaulterNoticeBtn">&#9888; Defaulter Notice</button>
          </div>
          <div class="card-body">
            ${attentionList.length === 0 ? `
              <div class="empty-state" style="padding:18px 8px">All students are currently above minimum thresholds!</div>
            ` : `
              <table>
                <thead>
                  <tr><th>Student</th><th>Attendance</th><th>Score</th></tr>
                </thead>
                <tbody>
                  ${attentionList.map(item => `
                    <tr>
                      <td>
                        <button class="btn btn-ghost btn-sm" data-open-student="${escapeHTML(item.st.id)}" style="padding:2px 6px">
                          ${escapeHTML(item.st.rollNo ? item.st.rollNo + ' · ' : '')}${escapeHTML(item.st.name)}
                        </button>
                      </td>
                      <td>${item.att.percentage !== null ? `<span class="badge ${item.lowAtt ? 'badge-danger' : 'badge-success'}">${item.att.percentage}%</span>` : '—'}</td>
                      <td>${item.mk.finalPct !== null ? `<span class="badge ${item.lowMark ? 'badge-danger' : 'badge-info'}">${item.mk.finalPct}%</span>` : '—'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            `}
          </div>
        </div>
      </div>
    `;

    document.getElementById('ovDlAttBtn')?.addEventListener('click', () => downloadClassCSV(cls, 'attendance'));
    document.getElementById('ovDlMarksBtn')?.addEventListener('click', () => downloadClassCSV(cls, 'marks'));
    document.getElementById('ovDlFullBtn')?.addEventListener('click', () => downloadClassCSV(cls, 'full'));
    document.getElementById('ovBackupNowBtn')?.addEventListener('click', saveBackupToDevice);
    document.getElementById('ovSnoozeBackupBtn')?.addEventListener('click', () => {
      state.backupSnoozedUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      persist(true, false);
      renderOverviewView(cls);
    });
    els.mainContent.querySelectorAll('[data-quick-view]').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.quickView));
    });
    document.getElementById('ovScanStudentsBtn')?.addEventListener('click', () => openScannerModal('students'));
    document.getElementById('ovScanMarksBtn')?.addEventListener('click', () => openScannerModal('marks'));
    document.getElementById('ovAddClassBtn')?.addEventListener('click', () => openClassModal());
    document.getElementById('ovAddCriterionBtn')?.addEventListener('click', () => openCriterionModal(cls));
    document.getElementById('ovDefaulterNoticeBtn')?.addEventListener('click', () => openDefaulterNoticeModal(cls));
    els.mainContent.querySelectorAll('[data-jump-session]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [date, session] = btn.dataset.jumpSession.split('::');
        state.selectedDate = date;
        state.selectedSession = session;
        switchView('attendance');
      });
    });
    els.mainContent.querySelectorAll('[data-open-student]').forEach(btn => {
      btn.addEventListener('click', () => openStudentProfileModal(cls, btn.dataset.openStudent));
    });
  }

  /* ==================== ATTENDANCE VIEW ==================== */
  function renderAttendanceView(cls) {
    const students = Store.sortStudents(cls.students || []);
    const sessionKey = Store.getSessionKey(state.selectedDate, state.selectedSession);
    const sessionObj = (cls.attendance || {})[sessionKey] || {
      date: state.selectedDate,
      session: state.selectedSession,
      records: {}
    };

    const existingSessions = Object.values(cls.attendance || {})
      .sort((a, b) => (b.date + b.session).localeCompare(a.date + a.session));

    // Counts for active session
    let pCount = 0, aCount = 0, lCount = 0, eCount = 0, uCount = 0;
    for (const st of students) {
      const status = sessionObj.records?.[st.id]?.status || '';
      if (status === 'P') pCount++;
      else if (status === 'A') aCount++;
      else if (status === 'L') lCount++;
      else if (status === 'E') eCount++;
      else uCount++;
    }

    const q = searchQuery.trim().toLowerCase();
    const filtered = students.filter(st => {
      const recStatus = sessionObj.records?.[st.id]?.status || 'UNMARKED';
      if (attendanceFilter !== 'ALL' && recStatus !== attendanceFilter) return false;
      if (!q) return true;
      return (
        (st.name || '').toLowerCase().includes(q) ||
        (st.rollNo || '').toLowerCase().includes(q) ||
        (st.tag || '').toLowerCase().includes(q)
      );
    });

    els.mainContent.innerHTML = `
      <div class="toolbar">
        <div class="toolbar-group">
          <div class="field">
            <label for="attDateInput">Date</label>
            <input type="date" id="attDateInput" class="input" value="${escapeHTML(state.selectedDate)}" />
          </div>
          <div class="field">
            <label for="attSessionInput">Session / Period</label>
            <input type="text" id="attSessionInput" class="input" list="sessionPresets" value="${escapeHTML(state.selectedSession)}" placeholder="e.g. Morning, Lecture 1" style="width:160px" />
            <datalist id="sessionPresets">
              <option value="Morning"></option>
              <option value="Afternoon"></option>
              <option value="Lecture 1"></option>
              <option value="Lecture 2"></option>
              <option value="Lab"></option>
              <option value="Evening Batch"></option>
            </datalist>
          </div>
          ${existingSessions.length ? `
            <div class="field">
              <label for="attJumpSelect">Recorded Sessions (${existingSessions.length})</label>
              <select id="attJumpSelect" class="select">
                <option value="">Jump to saved session...</option>
                ${existingSessions.map(s => {
                  const k = Store.getSessionKey(s.date, s.session);
                  return `<option value="${escapeHTML(k)}" ${k === sessionKey ? 'selected' : ''}>${escapeHTML(s.date)} · ${escapeHTML(s.session)}</option>`;
                }).join('')}
              </select>
            </div>
          ` : ''}
        </div>
        <div class="toolbar-group">
          <button class="btn btn-primary btn-sm" id="rapidRollCallBtn">&#9889; Rapid Roll-Call</button>
          <button class="btn btn-success btn-sm" id="markAllPresentBtn">&#10003; Mark All Present</button>
          <button class="btn btn-sm" id="markRemainingPresentBtn">Fill Unmarked Present</button>
          <button class="btn btn-accent btn-sm" id="attChatbotSummaryBtn">&#128172; WhatsApp / Share Summary</button>
          <button class="btn btn-sm" id="attDownloadCsvBtn">&#11015; Download CSV</button>
          <button class="btn btn-sm" id="clearSessionBtn">Clear Session</button>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card"><div class="stat-label">Present</div><div class="stat-value" id="attStatP" style="color:var(--success)">${pCount}</div></div>
        <div class="stat-card"><div class="stat-label">Absent</div><div class="stat-value" id="attStatA" style="color:var(--danger)">${aCount}</div></div>
        <div class="stat-card"><div class="stat-label">Late</div><div class="stat-value" id="attStatL" style="color:var(--warning)">${lCount}</div></div>
        <div class="stat-card"><div class="stat-label">Excused / Unmarked</div><div class="stat-value" id="attStatEU">${eCount} <span style="font-size:15px;color:var(--text-muted)">/ ${uCount}</span></div></div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="toolbar-group">
            <input type="search" id="attSearchInput" name="attSearchInput" aria-label="Search attendance list" class="input" placeholder="Search roll no or name..." value="${escapeHTML(searchQuery)}" />
            <select id="attFilterSelect" name="attFilterSelect" aria-label="Filter attendance status" class="select">
              <option value="ALL" ${attendanceFilter === 'ALL' ? 'selected' : ''}>All (${students.length})</option>
              <option value="P" ${attendanceFilter === 'P' ? 'selected' : ''}>Present (${pCount})</option>
              <option value="A" ${attendanceFilter === 'A' ? 'selected' : ''}>Absent (${aCount})</option>
              <option value="L" ${attendanceFilter === 'L' ? 'selected' : ''}>Late (${lCount})</option>
              <option value="E" ${attendanceFilter === 'E' ? 'selected' : ''}>Excused (${eCount})</option>
              <option value="UNMARKED" ${attendanceFilter === 'UNMARKED' ? 'selected' : ''}>Unmarked (${uCount})</option>
            </select>
          </div>
          <div style="font-size:12px;color:var(--text-muted)">
            P = Present · A = Absent · L = Late · E = Excused
          </div>
        </div>
        <div class="table-wrap">
          ${students.length === 0 ? `
            <div class="empty-state">
              <h3>No students in this class yet</h3>
              <p>Add students manually or scan a class list with your camera.</p>
              <button class="btn btn-primary" id="attGoStudentsBtn">Go to Students &amp; Strength</button>
            </div>
          ` : `
            <table class="mobile-card-table mobile-att-table">
              <thead>
                <tr>
                  <th>Roll No</th>
                  <th>Student Name</th>
                  <th>Status</th>
                  <th>Session Remark</th>
                  <th>Overall %</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map(st => {
                  const rec = sessionObj.records?.[st.id] || { status: '', note: '' };
                  const stats = Store.getStudentAttendanceStats(cls, st.id);
                  const minReq = cls.minAttendancePct ?? 75;
                  const low = stats.percentage !== null && stats.percentage < minReq;
                  const rowCls = rec.status ? `att-row-${rec.status}` : '';
                  return `
                    <tr class="${rowCls}" data-att-row="${escapeHTML(st.id)}">
                      <td data-col="roll"><span class="roll-mono">${escapeHTML(st.rollNo || '—')}</span></td>
                      <td data-col="name">
                        <button class="btn btn-ghost btn-sm" data-open-student="${escapeHTML(st.id)}" style="padding:2px 6px;font-weight:600">
                          ${escapeHTML(st.name)}
                        </button>
                        ${st.tag ? `<span class="badge badge-neutral">${escapeHTML(st.tag)}</span>` : ''}
                      </td>
                      <td data-col="status">
                        <div class="att-btn-group">
                          ${['P', 'A', 'L', 'E'].map(code => `
                            <button class="att-btn ${rec.status === code ? 'active' : ''}" data-att-student="${escapeHTML(st.id)}" data-status="${code}">${code}</button>
                          `).join('')}
                        </div>
                      </td>
                      <td data-col="note">
                        <input type="text" class="input att-note-input" style="padding:4px 8px;width:160px" name="attNote_${escapeHTML(st.id)}" aria-label="Session remark for ${escapeHTML(st.name)}" placeholder="Optional note..." value="${escapeHTML(rec.note || '')}" data-att-note="${escapeHTML(st.id)}" />
                      </td>
                      <td data-col="overall" data-att-overall="${escapeHTML(st.id)}">
                        ${stats.percentage === null ? '<span class="badge badge-neutral">No data</span>' : `
                          <span class="badge ${low ? 'badge-danger' : 'badge-success'}">${stats.percentage}% (${stats.present + stats.late}/${stats.present + stats.absent + stats.late})</span>
                        `}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          `}
        </div>
      </div>
    `;

    document.getElementById('attDateInput')?.addEventListener('change', e => {
      state.selectedDate = e.target.value || Store.todayISO();
      persist(true);
      if (global.ClassChatbot) global.ClassChatbot.refreshContext();
      renderAttendanceView(cls);
    });

    document.getElementById('attSessionInput')?.addEventListener('change', e => {
      state.selectedSession = e.target.value.trim() || 'Morning';
      persist(true);
      if (global.ClassChatbot) global.ClassChatbot.refreshContext();
      renderAttendanceView(cls);
    });

    document.getElementById('attJumpSelect')?.addEventListener('change', e => {
      if (!e.target.value) return;
      const [d, s] = e.target.value.split('::');
      state.selectedDate = d;
      state.selectedSession = s;
      persist(true);
      renderAttendanceView(cls);
    });

    document.getElementById('attSearchInput')?.addEventListener('input', e => {
      searchQuery = e.target.value;
      renderAttendanceView(cls);
      const inp = document.getElementById('attSearchInput');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    document.getElementById('attFilterSelect')?.addEventListener('change', e => {
      attendanceFilter = e.target.value;
      renderAttendanceView(cls);
    });

    document.getElementById('attGoStudentsBtn')?.addEventListener('click', () => switchView('students'));

    function ensureSession() {
      if (!cls.attendance) cls.attendance = {};
      if (!cls.attendance[sessionKey]) {
        cls.attendance[sessionKey] = {
          date: state.selectedDate,
          session: state.selectedSession,
          records: {}
        };
      }
      return cls.attendance[sessionKey];
    }

    document.getElementById('markAllPresentBtn')?.addEventListener('click', () => {
      const sess = ensureSession();
      for (const st of students) {
        const prevNote = sess.records[st.id]?.note || '';
        sess.records[st.id] = { status: 'P', note: prevNote };
      }
      persist();
      toast(`Marked all ${students.length} students Present.`, 'success');
      renderAttendanceView(cls);
    });

    document.getElementById('markRemainingPresentBtn')?.addEventListener('click', () => {
      const sess = ensureSession();
      let changed = 0;
      for (const st of students) {
        if (!sess.records[st.id] || !sess.records[st.id].status) {
          sess.records[st.id] = { status: 'P', note: '' };
          changed++;
        }
      }
      persist();
      toast(`Marked ${changed} unmarked student(s) Present.`, 'success');
      renderAttendanceView(cls);
    });

    document.getElementById('attChatbotSummaryBtn')?.addEventListener('click', () => {
      if (global.ClassChatbot) global.ClassChatbot.openWithSummary('both');
    });

    document.getElementById('rapidRollCallBtn')?.addEventListener('click', () => {
      if (!students.length) {
        toast('Add students first to start Rapid Roll-Call.', 'info');
        return;
      }
      openRapidRollCallModal(cls, sessionKey, ensureSession);
    });

    document.getElementById('attDownloadCsvBtn')?.addEventListener('click', () => downloadClassCSV(cls, 'attendance'));

    document.getElementById('clearSessionBtn')?.addEventListener('click', () => {
      if (cls.attendance && cls.attendance[sessionKey]) {
        delete cls.attendance[sessionKey];
        persist();
        toast('Session attendance cleared.', 'info');
        renderAttendanceView(cls);
      }
    });

    function refreshAttendanceCountsInPlace() {
      const sess = cls.attendance?.[sessionKey];
      let p = 0, a = 0, l = 0, e = 0, u = 0;
      for (const st of students) {
        const s = sess?.records?.[st.id]?.status || '';
        if (s === 'P') p++;
        else if (s === 'A') a++;
        else if (s === 'L') l++;
        else if (s === 'E') e++;
        else u++;
      }
      const elP = document.getElementById('attStatP');
      const elA = document.getElementById('attStatA');
      const elL = document.getElementById('attStatL');
      const elEU = document.getElementById('attStatEU');
      if (elP) elP.textContent = p;
      if (elA) elA.textContent = a;
      if (elL) elL.textContent = l;
      if (elEU) elEU.innerHTML = `${e} <span style="font-size:15px;color:var(--text-muted)">/ ${u}</span>`;

      const sel = document.getElementById('attFilterSelect');
      if (sel && sel.options.length >= 6) {
        sel.options[0].text = `All (${students.length})`;
        sel.options[1].text = `Present (${p})`;
        sel.options[2].text = `Absent (${a})`;
        sel.options[3].text = `Late (${l})`;
        sel.options[4].text = `Excused (${e})`;
        sel.options[5].text = `Unmarked (${u})`;
      }
    }

    els.mainContent.querySelectorAll('[data-att-student]').forEach(btn => {
      btn.addEventListener('click', () => {
        const stId = btn.dataset.attStudent;
        const status = btn.dataset.status;
        const sess = ensureSession();
        const prev = sess.records[stId] || { status: '', note: '' };
        const nextStatus = prev.status === status ? '' : status;
        sess.records[stId] = {
          status: nextStatus,
          note: prev.note || ''
        };
        persist(true, true);

        if (attendanceFilter !== 'ALL') {
          const y = window.scrollY;
          renderAttendanceView(cls);
          window.scrollTo(0, y);
          return;
        }

        // In-place DOM update: zero scroll-jump for large rosters
        els.mainContent.querySelectorAll(`[data-att-student="${stId}"]`).forEach(b => {
          b.classList.toggle('active', b.dataset.status === nextStatus);
        });
        const rowEl = els.mainContent.querySelector(`[data-att-row="${stId}"]`);
        if (rowEl) {
          rowEl.classList.remove('att-row-P', 'att-row-A', 'att-row-L', 'att-row-E');
          if (nextStatus) rowEl.classList.add(`att-row-${nextStatus}`);
        }
        const overallCell = els.mainContent.querySelector(`[data-att-overall="${stId}"]`);
        if (overallCell) {
          const stats = Store.getStudentAttendanceStats(cls, stId);
          const minReq = cls.minAttendancePct ?? 75;
          const low = stats.percentage !== null && stats.percentage < minReq;
          overallCell.innerHTML = stats.percentage === null
            ? '<span class="badge badge-neutral">No data</span>'
            : `<span class="badge ${low ? 'badge-danger' : 'badge-success'}">${stats.percentage}% (${stats.present + stats.late}/${stats.present + stats.absent + stats.late})</span>`;
        }
        refreshAttendanceCountsInPlace();
      });
    });

    els.mainContent.querySelectorAll('[data-att-note]').forEach(inp => {
      inp.addEventListener('change', () => {
        const stId = inp.dataset.attNote;
        const sess = ensureSession();
        const prev = sess.records[stId] || { status: '', note: '' };
        sess.records[stId] = { status: prev.status, note: inp.value.trim() };
        persist(true, true);
      });
    });

    els.mainContent.querySelectorAll('[data-open-student]').forEach(btn => {
      btn.addEventListener('click', () => openStudentProfileModal(cls, btn.dataset.openStudent));
    });
  }

  /* ==================== STUDENTS & STRENGTH VIEW ==================== */
  function renderStudentsView(cls) {
    const students = Store.sortStudents(cls.students || []);
    const enrolled = students.length;
    const strength = cls.strength || enrolled;
    const fillPct = strength > 0 ? Math.min(100, Math.round((enrolled / strength) * 100)) : 100;

    const q = searchQuery.trim().toLowerCase();
    const filtered = students.filter(st => {
      if (!q) return true;
      return (
        (st.name || '').toLowerCase().includes(q) ||
        (st.rollNo || '').toLowerCase().includes(q) ||
        (st.tag || '').toLowerCase().includes(q) ||
        (st.contact || '').toLowerCase().includes(q)
      );
    });

    els.mainContent.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Class Strength &amp; Quick Roster Tools</h3>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px">
              Enrolled <strong>${enrolled}</strong> of Target Strength <strong>${strength}</strong> (${fillPct}%)
            </div>
          </div>
          <div class="toolbar-group">
            <label for="classStrengthInput" style="font-size:12px;font-weight:600;color:var(--text-muted)">Target Strength:</label>
            <input type="number" id="classStrengthInput" name="classStrengthInput" class="input" min="1" max="1000" value="${escapeHTML(strength)}" style="width:82px" />
            <button class="btn btn-sm" id="generateRollListBtn">Generate 1..N Rolls</button>
            <button class="btn btn-sm" id="bulkPasteStudentsBtn">Bulk Paste / CSV</button>
            <button class="btn btn-sm" id="importFileFolderBtn">&#128193; Upload File / Folder</button>
            <button class="btn btn-accent btn-sm" id="studentsScanBtn">&#128247; Camera Scan List</button>
          </div>
        </div>
        <div class="card-body">
          <div class="progress-bar" style="margin-bottom:14px">
            <div class="progress-fill" style="width:${fillPct}%"></div>
          </div>

          <form id="quickAddStudentForm" class="toolbar-group" style="background:var(--surface-alt);padding:12px;border-radius:10px;border:1px solid var(--border)">
            <input type="text" id="qaRoll" name="qaRoll" aria-label="Roll number" class="input" placeholder="Roll No (auto)" style="width:120px" />
            <input type="text" id="qaName" name="qaName" aria-label="Student full name" class="input" placeholder="Student Full Name *" required style="flex:1;min-width:190px" />
            <input type="text" id="qaTag" name="qaTag" aria-label="Group or tag" class="input" placeholder="Group / Tag (optional)" style="width:150px" />
            <input type="text" id="qaContact" name="qaContact" aria-label="Phone or email" class="input" placeholder="Phone / Email (optional)" style="width:170px" />
            <button type="submit" class="btn btn-primary">+ Add Student</button>
          </form>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Student List (${filtered.length})</h3>
          <div class="toolbar-group">
            <input type="search" id="studentSearchInput" name="studentSearchInput" aria-label="Search students" class="input" placeholder="Search roll, name, tag..." value="${escapeHTML(searchQuery)}" />
          </div>
        </div>
        <div class="table-wrap">
          ${filtered.length === 0 ? `
            <div class="empty-state">
              <h3>No matching students</h3>
              <p>Use the Quick Add bar above, paste a list, generate by strength, or scan a register with your camera.</p>
            </div>
          ` : `
            <table class="mobile-card-table mobile-stu-table">
              <thead>
                <tr>
                  <th>Roll No</th>
                  <th>Name</th>
                  <th>Tag / Group</th>
                  <th>Contact</th>
                  <th>Attendance</th>
                  <th>Overall Score</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map(st => {
                  const att = Store.getStudentAttendanceStats(cls, st.id);
                  const mk = Store.getStudentMarksSummary(cls, st.id);
                  return `
                    <tr>
                      <td data-col="roll"><span class="roll-mono">${escapeHTML(st.rollNo || '—')}</span></td>
                      <td data-col="name">
                        <button class="btn btn-ghost btn-sm" data-open-student="${escapeHTML(st.id)}" style="padding:2px 6px;font-weight:700">
                          ${escapeHTML(st.name)}
                        </button>
                      </td>
                      <td data-col="tag">${st.tag ? `<span class="badge badge-neutral">${escapeHTML(st.tag)}</span>` : '—'}</td>
                      <td data-col="contact">${escapeHTML(st.contact || '—')}</td>
                      <td data-col="att">${att.percentage !== null ? `<span class="badge ${att.percentage < (cls.minAttendancePct ?? 75) ? 'badge-danger' : 'badge-success'}">${att.percentage}%</span>` : '—'}</td>
                      <td data-col="marks">${mk.finalPct !== null ? `<span class="badge badge-info">${mk.finalPct}% (${mk.grade})</span>` : '—'}</td>
                      <td data-col="actions">
                        <div class="toolbar-group" style="gap:4px">
                          <button class="btn btn-sm" data-open-student="${escapeHTML(st.id)}">Details</button>
                          <button class="btn btn-sm" style="color:var(--danger)" data-delete-student="${escapeHTML(st.id)}">Remove</button>
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          `}
        </div>
      </div>
    `;

    document.getElementById('classStrengthInput')?.addEventListener('change', e => {
      const val = Math.max(1, parseInt(e.target.value, 10) || 1);
      cls.strength = val;
      persist();
      renderClassBanner();
      renderClassSwitchers();
      renderStudentsView(cls);
      toast(`Class strength updated to ${val}.`, 'success');
    });

    document.getElementById('generateRollListBtn')?.addEventListener('click', () => openGenerateByStrengthModal(cls));
    document.getElementById('bulkPasteStudentsBtn')?.addEventListener('click', () => openBulkPasteModal(cls));
    document.getElementById('importFileFolderBtn')?.addEventListener('click', () => openFileFolderImportModal(cls));
    document.getElementById('studentsScanBtn')?.addEventListener('click', () => openScannerModal('students'));

    document.getElementById('quickAddStudentForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const rollInput = document.getElementById('qaRoll').value.trim();
      const name = document.getElementById('qaName').value.trim();
      const tag = document.getElementById('qaTag').value.trim();
      const contact = document.getElementById('qaContact').value.trim();
      if (!name) return;

      const nextRoll = rollInput || String((cls.students?.length || 0) + 1);
      cls.students.push({
        id: Store.uid('st'),
        rollNo: nextRoll,
        name,
        tag,
        contact,
        notes: ''
      });
      if (cls.students.length > (cls.strength || 0)) {
        cls.strength = cls.students.length;
      }
      persist();
      toast(`Added ${name} (Roll ${nextRoll}).`, 'success');
      renderClassBanner();
      renderClassSwitchers();
      renderStudentsView(cls);
    });

    document.getElementById('studentSearchInput')?.addEventListener('input', e => {
      searchQuery = e.target.value;
      renderStudentsView(cls);
      const inp = document.getElementById('studentSearchInput');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });

    els.mainContent.querySelectorAll('[data-open-student]').forEach(btn => {
      btn.addEventListener('click', () => openStudentProfileModal(cls, btn.dataset.openStudent));
    });

    els.mainContent.querySelectorAll('[data-delete-student]').forEach(btn => {
      btn.addEventListener('click', () => {
        const stId = btn.dataset.deleteStudent;
        const st = cls.students.find(s => s.id === stId);
        if (!st) return;
        cls.students = cls.students.filter(s => s.id !== stId);
        persist();
        toast(`Removed ${st.name}.`, 'info');
        renderClassBanner();
        renderClassSwitchers();
        renderStudentsView(cls);
      });
    });
  }

  /* ==================== MARKS & CRITERIA VIEW ==================== */
  function renderMarksView(cls) {
    const students = Store.sortStudents(cls.students || []);
    const criteria = cls.criteria || [];

    els.mainContent.innerHTML = `
      <div class="toolbar">
        <div class="toolbar-group">
          <button class="btn btn-primary btn-sm" id="addCriterionBtn">+ Add Criterion / Exam</button>
          <button class="btn btn-accent btn-sm" id="scanMarksBtn">&#128247; Scan Marks Sheet</button>
          <button class="btn btn-sm" id="marksDownloadCsvBtn">&#11015; Download Marks CSV</button>
          <button class="btn btn-sm" id="attWeightBtn">Attendance Weight: ${cls.attendanceWeightPct || 0}%</button>
        </div>
        <div style="font-size:12px;color:var(--text-muted)">
          Type marks directly in cells — auto-saves immediately.
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Marks &amp; Criteria Matrix</h3>
          <div style="font-size:12px;color:var(--text-muted)">
            ${criteria.length} criteria · ${students.length} students
          </div>
        </div>
        <div class="table-wrap">
          ${students.length === 0 ? `
            <div class="empty-state">
              <h3>No students in this class</h3>
              <p>Add students first before entering marks.</p>
              <button class="btn btn-primary" id="marksGoStudentsBtn">Add Students</button>
            </div>
          ` : `
            <table>
              <thead>
                <tr>
                  <th>Roll</th>
                  <th>Student Name</th>
                  <th>Att %</th>
                  ${criteria.map(cr => `
                    <th>
                      <div style="display:flex;align-items:center;gap:6px">
                        <span>${escapeHTML(cr.name)}</span>
                        <button class="chip-btn" style="background:var(--surface);color:var(--text);border-color:var(--border-strong)" data-edit-criterion="${escapeHTML(cr.id)}" title="Edit criterion">&#9998;</button>
                      </div>
                      <div style="font-weight:500;font-size:10px;color:var(--text-muted);text-transform:none">
                        ${cr.type === 'numeric' ? `Max ${cr.maxScore}` : cr.type} · Wt ${cr.weightPct || 0}%
                      </div>
                    </th>
                  `).join('')}
                  <th>Final %</th>
                  <th>Grade</th>
                </tr>
              </thead>
              <tbody>
                ${students.map(st => {
                  const att = Store.getStudentAttendanceStats(cls, st.id);
                  const summary = Store.getStudentMarksSummary(cls, st.id);
                  return `
                    <tr>
                      <td><strong>${escapeHTML(st.rollNo || '—')}</strong></td>
                      <td>
                        <button class="btn btn-ghost btn-sm" data-open-student="${escapeHTML(st.id)}" style="padding:2px 6px;font-weight:600">
                          ${escapeHTML(st.name)}
                        </button>
                      </td>
                      <td>${att.percentage !== null ? `${att.percentage}%` : '—'}</td>
                      ${criteria.map(cr => {
                        const key = `${st.id}::${cr.id}`;
                        const val = cls.marks?.[key]?.value ?? '';
                        if (cr.type === 'passfail') {
                          return `
                            <td>
                              <select class="select" style="padding:4px 6px" name="mk_${escapeHTML(key)}" aria-label="${escapeHTML(cr.name)} for ${escapeHTML(st.name)}" data-mark-cell="${escapeHTML(key)}" data-mark-type="passfail">
                                <option value="" ${val === '' ? 'selected' : ''}>—</option>
                                <option value="Pass" ${val === 'Pass' ? 'selected' : ''}>Pass</option>
                                <option value="Fail" ${val === 'Fail' ? 'selected' : ''}>Fail</option>
                                <option value="Exempt" ${val === 'Exempt' ? 'selected' : ''}>Exempt</option>
                              </select>
                            </td>
                          `;
                        }
                        if (cr.type === 'grade') {
                          return `
                            <td>
                              <input type="text" class="score-input" name="mk_${escapeHTML(key)}" aria-label="${escapeHTML(cr.name)} for ${escapeHTML(st.name)}" placeholder="A / B" value="${escapeHTML(val)}" data-mark-cell="${escapeHTML(key)}" data-mark-type="grade" />
                            </td>
                          `;
                        }
                        return `
                          <td>
                            <input type="number" step="0.5" min="0" max="${escapeHTML(cr.maxScore)}" class="score-input" name="mk_${escapeHTML(key)}" aria-label="${escapeHTML(cr.name)} for ${escapeHTML(st.name)}" placeholder="—" value="${escapeHTML(val)}" data-mark-cell="${escapeHTML(key)}" data-mark-type="numeric" data-student-id="${escapeHTML(st.id)}" />
                          </td>
                        `;
                      }).join('')}
                      <td data-summary-pct="${escapeHTML(st.id)}">
                        ${summary.finalPct !== null ? `<strong>${summary.finalPct}%</strong>` : '—'}
                      </td>
                      <td data-summary-grade="${escapeHTML(st.id)}">
                        <span class="badge ${summary.finalPct !== null && summary.finalPct < 45 ? 'badge-danger' : 'badge-info'}">${escapeHTML(summary.grade)}</span>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          `}
        </div>
      </div>
    `;

    document.getElementById('addCriterionBtn')?.addEventListener('click', () => openCriterionModal(cls));
    document.getElementById('scanMarksBtn')?.addEventListener('click', () => openScannerModal('marks'));
    document.getElementById('marksDownloadCsvBtn')?.addEventListener('click', () => downloadClassCSV(cls, 'marks'));
    document.getElementById('marksGoStudentsBtn')?.addEventListener('click', () => switchView('students'));
    document.getElementById('attWeightBtn')?.addEventListener('click', () => openClassModal(cls));

    els.mainContent.querySelectorAll('[data-edit-criterion]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cr = cls.criteria.find(c => c.id === btn.dataset.editCriterion);
        if (cr) openCriterionModal(cls, cr);
      });
    });

    els.mainContent.querySelectorAll('[data-mark-cell]').forEach(input => {
      const handler = () => {
        const key = input.dataset.markCell;
        const type = input.dataset.markType;
        if (!cls.marks) cls.marks = {};

        let val = input.value.trim();
        if (type === 'numeric' && val !== '') {
          val = Number(val);
          if (Number.isNaN(val)) return;
        }
        cls.marks[key] = { value: val, note: cls.marks[key]?.note || '' };
        persist(true, true);

        const stId = input.dataset.studentId;
        if (stId) {
          const summary = Store.getStudentMarksSummary(cls, stId);
          const pctCell = els.mainContent.querySelector(`[data-summary-pct="${stId}"]`);
          const gradeCell = els.mainContent.querySelector(`[data-summary-grade="${stId}"]`);
          if (pctCell) pctCell.innerHTML = summary.finalPct !== null ? `<strong>${summary.finalPct}%</strong>` : '—';
          if (gradeCell) gradeCell.innerHTML = `<span class="badge ${summary.finalPct !== null && summary.finalPct < 45 ? 'badge-danger' : 'badge-info'}">${escapeHTML(summary.grade)}</span>`;
        }
      };
      input.addEventListener('change', handler);
      if (input.tagName === 'INPUT') input.addEventListener('input', handler);
    });

    els.mainContent.querySelectorAll('[data-open-student]').forEach(btn => {
      btn.addEventListener('click', () => openStudentProfileModal(cls, btn.dataset.openStudent));
    });
  }

  /* ==================== REPORTS & EXPORT VIEW ==================== */
  function renderReportsView(cls) {
    const students = Store.sortStudents(cls.students || []);
    const criteria = cls.criteria || [];
    const registerData = Store.getMonthlyRegisterData(cls, selectedReportMonth);
    if (selectedReportMonth !== 'ALL' && registerData.availableMonths.length && !registerData.availableMonths.includes(selectedReportMonth)) {
      selectedReportMonth = 'ALL';
    }
    const minDefault = Number(cls.minAttendancePct ?? 75);
    const activeThreshold = defaulterThresholdOverride !== null ? defaulterThresholdOverride : minDefault;
    const defaulters = Store.getDefaulterList(cls, activeThreshold);

    const formatMonthLabel = ym => {
      if (!ym || ym === 'ALL') return 'All Recorded Sessions';
      const [y, m] = ym.split('-');
      const d = new Date(Number(y), Number(m) - 1, 1);
      return Number.isNaN(d.getTime()) ? ym : d.toLocaleDateString([], { month: 'long', year: 'numeric' });
    };

    els.mainContent.innerHTML = `
      <div class="card no-print">
        <div class="card-header">
          <h3 class="card-title">Easy Downloads &amp; Backups</h3>
          <div class="toolbar-group">
            <label class="btn btn-sm" style="cursor:pointer">
              Restore JSON
              <input type="file" id="restoreJsonInput" accept=".json,application/json" class="hidden" />
            </label>
            <button class="btn btn-sm" style="color:var(--danger)" id="resetAppBtn">Start Fresh / Clear Data</button>
          </div>
        </div>
        <div class="card-body">
          <div class="download-grid">
            <button class="download-tile" id="exportFullCsvBtn">
              <span class="download-tile-title">&#11015; Full Class Report (CSV)</span>
              <span class="download-tile-sub">Students, attendance %, all marks &amp; grades (Excel-ready)</span>
            </button>
            <button class="download-tile" id="exportAttRegisterBtn">
              <span class="download-tile-title">&#11015; Attendance Register (CSV)</span>
              <span class="download-tile-sub">Day-by-day P/A/L/E register across all sessions</span>
            </button>
            <button class="download-tile" id="exportMarksCsvBtn">
              <span class="download-tile-title">&#11015; Marks &amp; Grades (CSV)</span>
              <span class="download-tile-sub">All criteria scores, final %, and letter grades</span>
            </button>
            <button class="download-tile" id="printReportBtn">
              <span class="download-tile-title">&#128424; Print / Save as PDF</span>
              <span class="download-tile-sub">Clean formatted report for school/college submission</span>
            </button>
            <button class="download-tile" id="backupJsonBtn">
              <span class="download-tile-title">&#128190; Full App Backup (JSON)</span>
              <span class="download-tile-sub">Save all classes &amp; data to restore on any device</span>
            </button>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><h3 class="card-title">Attendance Breakdown &amp; Trend</h3></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:14px">
            ${global.AtTrackCharts ? global.AtTrackCharts.renderAttendanceDonutSVG(cls) : ''}
            ${global.AtTrackCharts ? global.AtTrackCharts.renderSessionTrendSVG(cls) : ''}
          </div>
        </div>
        <div class="card">
          <div class="card-header"><h3 class="card-title">Grade Distribution &amp; Criteria Averages</h3></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:14px">
            ${global.AtTrackCharts ? global.AtTrackCharts.renderGradeDistributionSVG(cls) : ''}
            ${global.AtTrackCharts ? global.AtTrackCharts.renderCriteriaBarsHTML(cls) : ''}
          </div>
        </div>
      </div>

      <!-- Defaulter List & Attendance Alert Card -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">&#9888; Defaulter List (&lt; ${activeThreshold}% Attendance)</h3>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px">
              ${defaulters.length} student(s) currently below ${activeThreshold}% threshold
            </div>
          </div>
          <div class="toolbar-group no-print">
            <select id="repDefaulterThreshold" class="select" aria-label="Defaulter attendance threshold">
              <option value="${minDefault}" ${activeThreshold === minDefault ? 'selected' : ''}>Class Min (${minDefault}%)</option>
              ${[75, 65, 60, 50].filter(v => v !== minDefault).map(v => `
                <option value="${v}" ${activeThreshold === v ? 'selected' : ''}>Below ${v}%</option>
              `).join('')}
            </select>
            <button class="btn btn-primary btn-sm" id="repDefaulterNoticeBtn">&#128172; WhatsApp / Print Notice</button>
          </div>
        </div>
        <div class="table-wrap">
          ${defaulters.length === 0 ? `
            <div class="empty-state" style="padding:20px 12px">
              All students with recorded sessions are at or above <strong>${activeThreshold}%</strong> attendance.
            </div>
          ` : `
            <table>
              <thead>
                <tr>
                  <th>Roll</th>
                  <th>Student Name</th>
                  <th>Attended</th>
                  <th>Attendance %</th>
                  <th>Shortfall</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${defaulters.map(d => `
                  <tr>
                    <td><span class="roll-mono">${escapeHTML(d.student.rollNo || '—')}</span></td>
                    <td><strong>${escapeHTML(d.student.name)}</strong></td>
                    <td>${d.att.present + d.att.late} / ${d.countable}</td>
                    <td><strong style="color:var(--danger)">${d.att.percentage}%</strong></td>
                    <td>-${d.shortfall}%</td>
                    <td>
                      <span class="badge ${d.severity === 'critical' ? 'badge-danger' : 'badge-warning'}">
                        ${d.severity === 'critical' ? 'Critical' : 'Warning'}
                      </span>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `}
        </div>
      </div>

      <!-- Official Monthly Attendance Register Sheet -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">&#128197; Official Monthly Attendance Register — ${escapeHTML(formatMonthLabel(selectedReportMonth))}</h3>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px">
              ${escapeHTML(cls.name)}${cls.subject ? ' · ' + escapeHTML(cls.subject) : ''} · ${registerData.sessions.length} session(s)
            </div>
          </div>
          <div class="toolbar-group no-print">
            <select id="repMonthSelect" class="select" aria-label="Select month for register">
              <option value="ALL" ${selectedReportMonth === 'ALL' ? 'selected' : ''}>All Recorded Sessions</option>
              ${registerData.availableMonths.map(ym => `
                <option value="${escapeHTML(ym)}" ${selectedReportMonth === ym ? 'selected' : ''}>${escapeHTML(formatMonthLabel(ym))}</option>
              `).join('')}
            </select>
            <button class="btn btn-sm" id="repExportMonthCsvBtn">&#11015; Export Register CSV</button>
            <button class="btn btn-primary btn-sm" id="repPrintRegisterBtn">&#128424; Print Official Sheet</button>
          </div>
        </div>
        <div class="table-wrap">
          ${registerData.sessions.length === 0 || students.length === 0 ? `
            <div class="empty-state" style="padding:20px 12px">
              No attendance sessions recorded for this period yet.
            </div>
          ` : `
            <table class="register-table">
              <thead>
                <tr>
                  <th>Roll</th>
                  <th>Student Name</th>
                  ${registerData.sessions.map(s => `
                    <th title="${escapeHTML(s.date + ' · ' + s.session)}">
                      <div>${escapeHTML((s.date || '').slice(5))}</div>
                      <div style="font-size:9px;font-weight:500;opacity:0.8">${escapeHTML((s.session || '').slice(0, 6))}</div>
                    </th>
                  `).join('')}
                  <th>P</th>
                  <th>A</th>
                  <th>Period %</th>
                </tr>
              </thead>
              <tbody>
                ${registerData.rows.map(r => `
                  <tr>
                    <td><span class="roll-mono">${escapeHTML(r.student.rollNo || '—')}</span></td>
                    <td><strong>${escapeHTML(r.student.name)}</strong></td>
                    ${r.cells.map(code => `
                      <td>
                        <span class="reg-pill ${code ? 'reg-' + escapeHTML(code) : 'reg-none'}">${code ? escapeHTML(code) : '·'}</span>
                      </td>
                    `).join('')}
                    <td>${r.present + r.late}</td>
                    <td>${r.absent}</td>
                    <td>
                      <strong>${r.periodPct !== null ? r.periodPct + '%' : '—'}</strong>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `}
        </div>
        <div class="print-sign-footer">
          <div>Faculty Signature: ________________________</div>
          <div>HOD / Principal Signature: ________________________</div>
        </div>
      </div>

      <div class="card no-print" id="offlineVaultCard">
        <div class="card-header">
          <div>
            <h3 class="card-title">Offline Storage &amp; Saved Scan Queue</h3>
            <div style="font-size:12px;color:var(--text-muted);margin-top:2px" id="offlineVaultSummary">
              Checking offline storage...
            </div>
          </div>
          <div class="toolbar-group">
            <button class="btn btn-sm" id="saveDeviceBackupBtn">Save Backup File to Device</button>
          </div>
        </div>
        <div class="card-body" id="offlineScanQueueBody">
          <div style="color:var(--text-muted);font-size:12px">Loading offline scan queue...</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">${escapeHTML(cls.name)} — Consolidated Summary Report</h3>
          <span style="font-size:12px;color:var(--text-muted)">Generated ${new Date().toLocaleDateString()}</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Roll</th>
                <th>Name</th>
                <th>P</th>
                <th>A</th>
                <th>L</th>
                <th>E</th>
                <th>Att %</th>
                ${criteria.map(c => `<th>${escapeHTML(c.name)}</th>`).join('')}
                <th>Overall %</th>
                <th>Grade</th>
              </tr>
            </thead>
            <tbody>
              ${students.map(st => {
                const att = Store.getStudentAttendanceStats(cls, st.id);
                const mk = Store.getStudentMarksSummary(cls, st.id);
                return `
                  <tr>
                    <td><strong>${escapeHTML(st.rollNo || '—')}</strong></td>
                    <td>${escapeHTML(st.name)}</td>
                    <td>${att.present}</td>
                    <td>${att.absent}</td>
                    <td>${att.late}</td>
                    <td>${att.excused}</td>
                    <td><strong>${att.percentage !== null ? att.percentage + '%' : '—'}</strong></td>
                    ${criteria.map(c => {
                      const v = cls.marks?.[`${st.id}::${c.id}`]?.value;
                      return `<td>${v !== undefined && v !== '' ? escapeHTML(v) : '—'}</td>`;
                    }).join('')}
                    <td><strong>${mk.finalPct !== null ? mk.finalPct + '%' : '—'}</strong></td>
                    <td><span class="badge badge-info">${escapeHTML(mk.grade)}</span></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('exportFullCsvBtn')?.addEventListener('click', () => downloadClassCSV(cls, 'full'));
    document.getElementById('exportAttRegisterBtn')?.addEventListener('click', () => downloadClassCSV(cls, 'attendance'));
    document.getElementById('exportMarksCsvBtn')?.addEventListener('click', () => downloadClassCSV(cls, 'marks'));
    document.getElementById('repDefaulterThreshold')?.addEventListener('change', e => {
      defaulterThresholdOverride = Number(e.target.value);
      renderReportsView(cls);
    });
    document.getElementById('repDefaulterNoticeBtn')?.addEventListener('click', () => {
      openDefaulterNoticeModal(cls, activeThreshold);
    });
    document.getElementById('repMonthSelect')?.addEventListener('change', e => {
      selectedReportMonth = e.target.value || 'ALL';
      renderReportsView(cls);
    });
    document.getElementById('repExportMonthCsvBtn')?.addEventListener('click', () => {
      const slug = (cls.name || 'class').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const mSlug = selectedReportMonth === 'ALL' ? 'all-sessions' : selectedReportMonth;
      downloadFile(`${slug}-register-${mSlug}.csv`, Store.buildMonthlyRegisterCSV(cls, selectedReportMonth), 'text/csv;charset=utf-8;');
      toast(`Downloaded register CSV (${formatMonthLabel(selectedReportMonth)}).`, 'success');
    });
    document.getElementById('repPrintRegisterBtn')?.addEventListener('click', () => window.print());

    document.getElementById('printReportBtn')?.addEventListener('click', () => window.print());

    document.getElementById('backupJsonBtn')?.addEventListener('click', saveBackupToDevice);
    document.getElementById('saveDeviceBackupBtn')?.addEventListener('click', saveBackupToDevice);

    // Populate Offline Storage Diagnostics & Saved Scan Queue asynchronously
    (async () => {
      const summaryEl = document.getElementById('offlineVaultSummary');
      const queueBody = document.getElementById('offlineScanQueueBody');
      if (!summaryEl || !queueBody) return;

      const info = await Store.getOfflineStorageInfo(state);
      const usageMB = info.usageBytes !== null ? (info.usageBytes / (1024 * 1024)).toFixed(2) + ' MB used' : 'Local storage';
      summaryEl.innerHTML = `
        IndexedDB: <strong>${info.indexedDbActive ? 'Active' : 'Unavailable'}</strong> ·
        Protection: <strong>${info.persisted ? 'Persistent (Protected)' : 'Standard'}</strong> ·
        Stored: <strong>${info.classCount}</strong> classes, <strong>${info.totalStudents}</strong> students, <strong>${info.totalSessions}</strong> sessions (${usageMB})
      `;

      const scans = await Store.listOfflineScans(cls.id);
      if (!scans.length) {
        queueBody.innerHTML = `
          <div style="color:var(--text-muted);font-size:12px">
            No saved scan photos queued for this class. When network is unavailable in college, capture a photo in <strong>Camera Scan</strong> and click <strong>Save Photo Offline</strong> to store it here.
          </div>
        `;
        return;
      }

      queueBody.innerHTML = `
        <div class="offline-scan-grid">
          ${scans.map(sc => `
            <div class="offline-scan-card">
              <img src="${sc.dataUrl}" alt="Saved scan" />
              <div class="offline-scan-meta">
                <div><strong>${sc.mode === 'marks' ? 'Marks Sheet' : 'Student List'}</strong> · ${new Date(sc.createdAt).toLocaleString()}</div>
                <div class="toolbar-group" style="gap:6px">
                  <button class="btn btn-primary btn-sm" data-open-offline-scan="${escapeHTML(sc.id)}">Open in Scanner</button>
                  <button class="btn btn-sm" style="color:var(--danger)" data-del-offline-scan="${escapeHTML(sc.id)}">Delete</button>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      `;

      queueBody.querySelectorAll('[data-open-offline-scan]').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = scans.find(x => x.id === btn.dataset.openOfflineScan);
          if (item) openScannerModal(item.mode || 'students', item);
        });
      });

      queueBody.querySelectorAll('[data-del-offline-scan]').forEach(btn => {
        btn.addEventListener('click', async () => {
          await Store.deleteOfflineScan(btn.dataset.delOfflineScan);
          toast('Deleted saved scan from offline queue.', 'info');
          renderReportsView(cls);
        });
      });
    })();

    document.getElementById('restoreJsonInput')?.addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!parsed || !Array.isArray(parsed.classes)) throw new Error('Invalid backup format.');
          state = parsed;
          if (!state.activeClassId && state.classes.length) state.activeClassId = state.classes[0].id;
          persist();
          renderAll();
          toast('Backup restored successfully!', 'success');
        } catch (err) {
          toast(`Restore failed: ${err.message}`, 'error');
        }
      };
      reader.readAsText(file);
    });

    document.getElementById('resetAppBtn')?.addEventListener('click', () => {
      openModal('Reset or Clear Data', `
        <p>Choose how you want to reset your workspace:</p>
        <div style="display:flex;flex-direction:column;gap:10px">
          <button class="btn" id="resetStartEmptyBtn">Clear Everything &amp; Start Blank (0 classes)</button>
          <button class="btn" id="resetLoadDemoBtn">Reload Sample Demo Classes</button>
        </div>
      `, () => {
        document.getElementById('resetStartEmptyBtn')?.addEventListener('click', () => {
          state = {
            version: 1,
            activeClassId: null,
            activeView: 'overview',
            selectedDate: Store.todayISO(),
            selectedSession: 'Morning',
            classes: []
          };
          persist();
          closeModal();
          renderAll();
          toast('Workspace cleared. Ready to add your first class!', 'info');
        });
        document.getElementById('resetLoadDemoBtn')?.addEventListener('click', () => {
          state = Store.createSeedState();
          persist();
          closeModal();
          renderAll();
          toast('Sample classes reloaded.', 'success');
        });
      });
    });
  }

  /* ==================== MODALS: CLASS, MANAGE CLASSES, STUDENT, CRITERION ==================== */
  function openClassModal(existingCls = null) {
    const isEdit = Boolean(existingCls);
    const chosenColor = existingCls?.color || Store.CLASS_COLORS[state.classes.length % Store.CLASS_COLORS.length];

    openModal(isEdit ? `Edit Class — ${existingCls.name}` : 'Add New Class', `
      <form id="classForm" class="form-grid">
        <div class="field">
          <label for="cfName">Class / Batch Name *</label>
          <input type="text" id="cfName" class="input" required placeholder="e.g. Grade 9 - B, CS-201, Yoga Batch" value="${escapeHTML(existingCls?.name || '')}" />
        </div>
        <div class="field">
          <label for="cfType">Institution / Profession</label>
          <select id="cfType" class="select">
            ${Store.INSTITUTION_TYPES.map(t => `<option value="${escapeHTML(t)}" ${(existingCls?.institutionType || 'School') === t ? 'selected' : ''}>${escapeHTML(t)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="cfSubject">Subject / Course / Skill</label>
          <input type="text" id="cfSubject" class="input" placeholder="e.g. Physics, Python, Guitar" value="${escapeHTML(existingCls?.subject || '')}" />
        </div>
        <div class="field">
          <label for="cfSection">Section / Room / Batch</label>
          <input type="text" id="cfSection" class="input" placeholder="e.g. Section A, Room 12" value="${escapeHTML(existingCls?.section || '')}" />
        </div>
        <div class="field">
          <label for="cfStrength">Target Class Strength</label>
          <input type="number" id="cfStrength" class="input" min="1" max="1000" value="${escapeHTML(existingCls?.strength || 30)}" />
        </div>
        <div class="field">
          <label for="cfMinAtt">Minimum Attendance % Alert</label>
          <input type="number" id="cfMinAtt" class="input" min="0" max="100" value="${escapeHTML(existingCls?.minAttendancePct ?? 75)}" />
        </div>
        <div class="field">
          <label for="cfAttWeight">Attendance Weight in Final Score (%)</label>
          <input type="number" id="cfAttWeight" class="input" min="0" max="100" value="${escapeHTML(existingCls?.attendanceWeightPct ?? 0)}" />
        </div>
        <div class="field">
          <label for="cfSchedule">Schedule / Timing</label>
          <input type="text" id="cfSchedule" class="input" placeholder="e.g. Mon, Wed, Fri · 10:00 AM" value="${escapeHTML(existingCls?.schedule || '')}" />
        </div>
        <div class="field field-full">
          <label>Class Color Tag</label>
          <div class="swatch-row" id="classColorSwatches">
            ${Store.CLASS_COLORS.map(c => `
              <button type="button" class="swatch ${c === chosenColor ? 'active' : ''}" data-color="${c}" style="background:${c}"></button>
            `).join('')}
          </div>
        </div>
        <div class="field field-full">
          <label for="cfNotes">Notes</label>
          <input type="text" id="cfNotes" class="input" placeholder="Optional class notes..." value="${escapeHTML(existingCls?.notes || '')}" />
        </div>
        <div class="modal-footer field-full">
          ${isEdit ? `<button type="button" class="btn" style="margin-right:auto;color:var(--danger)" id="deleteClassBtn">Delete Class</button>` : ''}
          <button type="button" class="btn" id="cancelClassBtn">Cancel</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Create Class'}</button>
        </div>
      </form>
    `, () => {
      let selectedColor = chosenColor;
      document.querySelectorAll('#classColorSwatches .swatch').forEach(sw => {
        sw.addEventListener('click', () => {
          selectedColor = sw.dataset.color;
          document.querySelectorAll('#classColorSwatches .swatch').forEach(x => x.classList.remove('active'));
          sw.classList.add('active');
        });
      });

      document.getElementById('cancelClassBtn')?.addEventListener('click', closeModal);

      document.getElementById('deleteClassBtn')?.addEventListener('click', () => {
        state.classes = state.classes.filter(c => c.id !== existingCls.id);
        state.activeClassId = state.classes[0]?.id || null;
        persist();
        closeModal();
        renderAll();
        toast(`Deleted class "${existingCls.name}".`, 'info');
      });

      document.getElementById('classForm')?.addEventListener('submit', e => {
        e.preventDefault();
        const data = {
          name: document.getElementById('cfName').value.trim(),
          institutionType: document.getElementById('cfType').value,
          subject: document.getElementById('cfSubject').value.trim(),
          section: document.getElementById('cfSection').value.trim(),
          strength: Math.max(1, parseInt(document.getElementById('cfStrength').value, 10) || 30),
          minAttendancePct: Math.min(100, Math.max(0, parseInt(document.getElementById('cfMinAtt').value, 10) || 75)),
          attendanceWeightPct: Math.min(100, Math.max(0, parseInt(document.getElementById('cfAttWeight').value, 10) || 0)),
          schedule: document.getElementById('cfSchedule').value.trim(),
          notes: document.getElementById('cfNotes').value.trim(),
          color: selectedColor
        };
        if (!data.name) return;

        if (isEdit) {
          Object.assign(existingCls, data);
          toast(`Updated "${data.name}".`, 'success');
        } else {
          const newCls = {
            id: Store.uid('cls'),
            ...data,
            students: [],
            criteria: [
              { id: Store.uid('cr'), name: 'Quiz / Test', type: 'numeric', maxScore: 20, weightPct: 30, category: 'Exam' },
              { id: Store.uid('cr'), name: 'Assignment', type: 'numeric', maxScore: 20, weightPct: 20, category: 'Coursework' },
              { id: Store.uid('cr'), name: 'Final Exam', type: 'numeric', maxScore: 100, weightPct: 50, category: 'Exam' }
            ],
            attendance: {},
            marks: {}
          };
          state.classes.push(newCls);
          state.activeClassId = newCls.id;
          toast(`Created class "${data.name}"!`, 'success');
        }
        persist();
        closeModal();
        renderAll();
      });
    });
  }

  function openManageClassesModal() {
    openModal(`All Classes (${state.classes.length})`, `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
        <span style="color:var(--text-muted);font-size:13px">Switch, duplicate, edit, or add as many classes as you teach.</span>
        <button class="btn btn-primary btn-sm" id="mcAddClassBtn">+ Add New Class</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Class</th>
              <th>Type</th>
              <th>Students / Strength</th>
              <th>Sessions</th>
              <th>Criteria</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${state.classes.map(c => `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:8px">
                    <span class="class-dot" style="background:${escapeHTML(c.color || '#4f46e5')}"></span>
                    <div>
                      <strong>${escapeHTML(c.name)}</strong>
                      <div style="font-size:11px;color:var(--text-muted)">${escapeHTML(c.subject || '')} ${c.section ? '· ' + escapeHTML(c.section) : ''}</div>
                    </div>
                  </div>
                </td>
                <td><span class="badge badge-neutral">${escapeHTML(c.institutionType)}</span></td>
                <td>${(c.students || []).length} / ${c.strength || (c.students || []).length}</td>
                <td>${Object.keys(c.attendance || {}).length}</td>
                <td>${(c.criteria || []).length}</td>
                <td>
                  <div class="toolbar-group" style="gap:4px">
                    <button class="btn btn-primary btn-sm" data-mc-open="${escapeHTML(c.id)}">Open</button>
                    <button class="btn btn-sm" data-mc-dup="${escapeHTML(c.id)}" title="Clone class setup">Clone</button>
                    <button class="btn btn-sm" data-mc-edit="${escapeHTML(c.id)}">Edit</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `, () => {
      document.getElementById('mcAddClassBtn')?.addEventListener('click', () => openClassModal());
      document.querySelectorAll('[data-mc-open]').forEach(b => {
        b.addEventListener('click', () => {
          closeModal();
          switchClass(b.dataset.mcOpen);
        });
      });
      document.querySelectorAll('[data-mc-edit]').forEach(b => {
        b.addEventListener('click', () => {
          const cls = state.classes.find(c => c.id === b.dataset.mcEdit);
          if (cls) openClassModal(cls);
        });
      });
      document.querySelectorAll('[data-mc-dup]').forEach(b => {
        b.addEventListener('click', () => {
          const src = state.classes.find(c => c.id === b.dataset.mcDup);
          if (!src) return;
          const clone = {
            ...JSON.parse(JSON.stringify(src)),
            id: Store.uid('cls'),
            name: `${src.name} (Copy)`,
            attendance: {},
            marks: {}
          };
          clone.students = clone.students.map(s => ({ ...s, id: Store.uid('st') }));
          clone.criteria = clone.criteria.map(cr => ({ ...cr, id: Store.uid('cr') }));
          state.classes.push(clone);
          state.activeClassId = clone.id;
          persist();
          closeModal();
          renderAll();
          toast(`Cloned "${src.name}".`, 'success');
        });
      });
    });
  }

  function openGenerateByStrengthModal(cls) {
    openModal('Generate Students by Strength', `
      <p style="margin:0;color:var(--text-muted)">Quickly create roll numbers based on your class strength. You can rename students anytime or scan names later.</p>
      <form id="genStrengthForm" class="form-grid">
        <div class="field">
          <label for="gsCount">Total Roll Numbers to Generate</label>
          <input type="number" id="gsCount" class="input" min="1" max="500" value="${escapeHTML(cls.strength || 30)}" />
        </div>
        <div class="field">
          <label for="gsStart">Starting Roll Number</label>
          <input type="number" id="gsStart" class="input" min="1" value="1" />
        </div>
        <div class="field">
          <label for="gsPrefix">Roll Prefix (optional)</label>
          <input type="text" id="gsPrefix" class="input" placeholder="e.g. CS or 10" />
        </div>
        <div class="field">
          <label for="gsLabel">Default Name Prefix</label>
          <input type="text" id="gsLabel" class="input" value="Student" />
        </div>
        <div class="modal-footer field-full">
          <button type="button" class="btn" id="gsCancelBtn">Cancel</button>
          <button type="submit" class="btn btn-primary">Generate Students</button>
        </div>
      </form>
    `, () => {
      document.getElementById('gsCancelBtn')?.addEventListener('click', closeModal);
      document.getElementById('genStrengthForm')?.addEventListener('submit', e => {
        e.preventDefault();
        const count = Math.max(1, parseInt(document.getElementById('gsCount').value, 10) || 1);
        const start = Math.max(1, parseInt(document.getElementById('gsStart').value, 10) || 1);
        const prefix = document.getElementById('gsPrefix').value.trim();
        const label = document.getElementById('gsLabel').value.trim() || 'Student';
        const existingRolls = new Set((cls.students || []).map(s => String(s.rollNo).trim()));

        let added = 0;
        for (let i = 0; i < count; i++) {
          const num = start + i;
          const rollNo = prefix ? `${prefix}${String(num).padStart(2, '0')}` : String(num);
          if (existingRolls.has(rollNo)) continue;
          cls.students.push({
            id: Store.uid('st'),
            rollNo,
            name: `${label} ${rollNo}`,
            contact: '',
            tag: '',
            notes: ''
          });
          added++;
        }
        cls.strength = Math.max(cls.strength || 0, cls.students.length);
        persist();
        closeModal();
        renderAll();
        toast(`Generated ${added} student roll entries.`, 'success');
      });
    });
  }

  function openBulkPasteModal(cls) {
    openModal('Bulk Paste / CSV Import Students', `
      <p style="margin:0;color:var(--text-muted)">Paste student names (one per line), or <code>RollNo, Name</code>, or <code>101 Aarav Sharma</code>.</p>
      <textarea id="bulkPasteArea" class="textarea" placeholder="101, Aarav Sharma, 9876543210&#10;102, Diya Patel&#10;Rohan Verma"></textarea>
      <div class="toolbar-group">
        <label class="btn btn-sm" style="cursor:pointer">
          Load from Any Text / Doc File
          <input type="file" id="bulkFileInput" name="bulkFileInput" class="hidden" />
        </label>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn" id="bulkCancelBtn">Cancel</button>
        <button type="button" class="btn btn-primary" id="bulkImportBtn">Import Students</button>
      </div>
    `, () => {
      document.getElementById('bulkCancelBtn')?.addEventListener('click', closeModal);
      document.getElementById('bulkFileInput')?.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        const res = await global.ClassImporter.parseFilesForStudents([file]);
        if (res.students.length) {
          document.getElementById('bulkPasteArea').value = res.students
            .map(s => [s.rollNo, s.name, s.contact].filter(Boolean).join(', '))
            .join('\n');
        } else {
          const r = new FileReader();
          r.onload = () => {
            document.getElementById('bulkPasteArea').value = String(r.result || '');
          };
          r.readAsText(file);
        }
      });
      document.getElementById('bulkImportBtn')?.addEventListener('click', () => {
        const raw = document.getElementById('bulkPasteArea').value;
        const parsed = Scanner.parseStudentLines(raw, (cls.students?.length || 0) + 1);
        if (!parsed.length) {
          toast('No valid student lines detected.', 'error');
          return;
        }
        const existingRolls = new Set((cls.students || []).map(s => String(s.rollNo).trim().toLowerCase()));
        let added = 0;
        for (const item of parsed) {
          let roll = item.rollNo;
          if (existingRolls.has(roll.toLowerCase())) {
            roll = String((cls.students?.length || 0) + 1);
          }
          existingRolls.add(roll.toLowerCase());
          cls.students.push({
            id: Store.uid('st'),
            rollNo: roll,
            name: item.name,
            contact: item.contact || '',
            tag: '',
            notes: ''
          });
          added++;
        }
        cls.strength = Math.max(cls.strength || 0, cls.students.length);
        persist();
        closeModal();
        renderAll();
        toast(`Imported ${added} students into ${cls.name}.`, 'success');
      });
    });
  }

  function openFileFolderImportModal(cls) {
    let stagedStudents = [];
    let stagedImages = [];
    let importMode = 'roster'; // 'roster' | 'marks'

    openModal(`Import Students from Any File or Folder — ${cls.name}`, `
      <p style="margin:0;color:var(--text-muted)">
        Supports <strong>all file types</strong> offline: <strong>PDF</strong>, <strong>Word</strong> (<code>.docx</code>, <code>.odt</code>, <code>.rtf</code>), <strong>Excel</strong> (<code>.xlsx</code>, <code>.xls</code>, <code>.ods</code>), <strong>Images</strong>, <strong>CSV / TXT / JSON / HTML / XML</strong>, or an entire <strong>Folder</strong>!
      </p>
      <div class="toolbar" style="box-shadow:none">
        <div class="toolbar-group">
          <label class="btn btn-primary btn-sm" style="cursor:pointer">
            &#128206; Choose File(s) (All Types)
            <input type="file" id="ffFileInput" name="ffFileInput" multiple class="hidden" />
          </label>
          <label class="btn btn-accent btn-sm" style="cursor:pointer">
            &#128193; Upload Folder
            <input type="file" id="ffFolderInput" name="ffFolderInput" webkitdirectory directory multiple class="hidden" />
          </label>
        </div>
        <div class="toolbar-group">
          <span style="font-size:12px;font-weight:700;color:var(--text-muted)">Extract:</span>
          <button type="button" class="btn btn-primary btn-sm" id="ffModeRosterBtn">Attendance Roster (Roll &amp; Name)</button>
          <button type="button" class="btn btn-sm" id="ffModeMarksBtn">Roster + Marks</button>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <div id="ffSummary" class="ocr-status" style="flex:1">No files selected yet.</div>
        <label for="ffUpdateExisting" style="font-size:12px;display:flex;align-items:center;gap:6px;cursor:pointer">
          <input type="checkbox" id="ffUpdateExisting" name="ffUpdateExisting" checked /> Update existing if matched
        </label>
      </div>
      <div id="ffMarksBar" class="hidden" style="background:var(--surface-alt);border:1px solid var(--border);padding:8px 12px;border-radius:8px;display:flex;flex-wrap:wrap;gap:10px;align-items:center">
        <label for="ffImportMarksChk" style="font-size:12px;font-weight:700;display:flex;align-items:center;gap:6px;cursor:pointer">
          <input type="checkbox" id="ffImportMarksChk" name="ffImportMarksChk" checked /> Import detected Marks into Criterion:
        </label>
        <input type="text" id="ffMarksCrName" name="ffMarksCrName" aria-label="Criterion name for imported marks" class="input" style="padding:5px 9px;width:180px" value="Imported Marks" />
      </div>
      <div id="ffPreview" style="max-height:220px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;padding:8px">
        <div style="color:var(--text-muted);font-size:12px;text-align:center;padding:18px">Student data read from your file or folder will appear here.</div>
      </div>
      <details id="ffRawDetails">
        <summary style="cursor:pointer;font-size:12px;font-weight:600;color:var(--text-muted)">View / Paste / Edit Extracted Text</summary>
        <div style="margin-top:8px;display:flex;flex-direction:column;gap:8px">
          <textarea id="ffRawArea" name="ffRawArea" aria-label="Extracted raw text" class="textarea" style="min-height:110px" placeholder="Extracted PDF/file text appears here, or paste lines directly..."></textarea>
          <div><button type="button" class="btn btn-sm" id="ffReparseBtn">Parse / Re-Parse Text</button></div>
        </div>
      </details>
      <div class="modal-footer">
        <button type="button" class="btn hidden" id="ffScanImgBtn" style="margin-right:auto">&#128247; Scan Image with Camera/OCR</button>
        <button type="button" class="btn" id="ffCancelBtn">Cancel</button>
        <button type="button" class="btn btn-primary" id="ffImportBtn" disabled>Add Students to Class</button>
      </div>
    `, () => {
      const summaryEl = document.getElementById('ffSummary');
      const previewEl = document.getElementById('ffPreview');
      const importBtn = document.getElementById('ffImportBtn');
      const scanImgBtn = document.getElementById('ffScanImgBtn');
      const updateChk = document.getElementById('ffUpdateExisting');
      const marksBar = document.getElementById('ffMarksBar');
      const importMarksChk = document.getElementById('ffImportMarksChk');
      const marksCrName = document.getElementById('ffMarksCrName');
      const rawDetails = document.getElementById('ffRawDetails');
      const rawArea = document.getElementById('ffRawArea');
      const modeRosterBtn = document.getElementById('ffModeRosterBtn');
      const modeMarksBtn = document.getElementById('ffModeMarksBtn');

      function setImportMode(mode) {
        importMode = mode;
        modeRosterBtn.classList.toggle('btn-primary', mode === 'roster');
        modeMarksBtn.classList.toggle('btn-primary', mode === 'marks');
        renderStagedPreview();
      }

      modeRosterBtn?.addEventListener('click', () => setImportMode('roster'));
      modeMarksBtn?.addEventListener('click', () => setImportMode('marks'));

      function renderStagedPreview() {
        const hasMarks = importMode === 'marks' && stagedStudents.some(s => s.marks !== null && s.marks !== undefined);
        const hasAtt = importMode === 'marks' && stagedStudents.some(s => s.attended !== null && s.attended !== undefined);
        const hasContact = stagedStudents.some(s => s.contact);
        marksBar.classList.toggle('hidden', !hasMarks);

        if (!stagedStudents.length && stagedImages.length) {
          previewEl.innerHTML = `
            <div style="font-size:12px;color:var(--text-muted);padding:8px">
              Selected <strong>${stagedImages.length}</strong> image(s). Click <strong>Scan Image with Camera/OCR</strong> to extract names/marks right now, or click <strong>Add Students to Class</strong> to store them in the Offline Scan Queue.
            </div>
          `;
        } else if (!stagedStudents.length) {
          previewEl.innerHTML = `<div style="color:var(--text-muted);font-size:12px;text-align:center;padding:18px">No student rows found in selected files. Open "View / Paste / Edit Extracted Text" below to inspect or paste text.</div>`;
        } else {
          previewEl.innerHTML = `
            <table>
              <thead><tr><th>Roll No</th><th>Student Name</th>${hasAtt ? '<th>Attended</th>' : ''}${hasMarks ? '<th>Marks</th>' : ''}${hasContact ? '<th>Contact</th>' : ''}</tr></thead>
              <tbody>
                ${stagedStudents.slice(0, 120).map(s => `
                  <tr>
                    <td><strong>${escapeHTML(s.rollNo || 'Auto')}</strong></td>
                    <td>${escapeHTML(s.name)}</td>
                    ${hasAtt ? `<td>${s.attended !== null && s.attended !== undefined ? escapeHTML(s.attended) + (s.attPct !== null && s.attPct !== undefined ? ` (${s.attPct}%)` : '') : '—'}</td>` : ''}
                    ${hasMarks ? `<td>${s.marks !== null && s.marks !== undefined ? `<span class="badge badge-info">${escapeHTML(s.marks)}</span>` : '—'}</td>` : ''}
                    ${hasContact ? `<td>${escapeHTML(s.contact || '—')}</td>` : ''}
                  </tr>
                `).join('')}
              </tbody>
            </table>
            ${stagedStudents.length > 120 ? `<div style="font-size:11px;color:var(--text-muted);padding:6px">Showing first 120 of ${stagedStudents.length} students...</div>` : ''}
          `;
        }
        importBtn.disabled = stagedStudents.length === 0 && stagedImages.length === 0;
      }

      async function handleSelection(fileList) {
        if (!fileList || !fileList.length) return;
        summaryEl.textContent = `Reading ${fileList.length} file(s)...`;
        const res = await global.ClassImporter.parseFilesForStudents(fileList);
        stagedStudents = res.students;
        stagedImages = res.imageFiles;

        const firstFileName = fileList[0]?.name ? fileList[0].name.replace(/\.[^.]+$/, '') : 'Imported Marks';
        marksCrName.value = firstFileName;

        const marksCount = stagedStudents.filter(s => s.marks !== null && s.marks !== undefined).length;
        const notes = res.processedFiles.map(f => f.note).filter(Boolean);
        summaryEl.innerHTML = `
          Read <strong>${res.processedFiles.length}</strong> file(s) ·
          Found <strong>${stagedStudents.length}</strong> student(s) (Roll &amp; Name)
          ${marksCount ? ` · ${marksCount} mark(s) available in <em>Roster + Marks</em> mode` : ''}
          ${stagedImages.length ? ` · <strong>${stagedImages.length}</strong> image(s) (ready for OCR Scanner or Offline Queue)` : ''}
          ${notes.length ? `<div style="margin-top:4px">${escapeHTML(notes[0])}</div>` : ''}
          ${res.unsupportedFiles.length ? `<div style="margin-top:4px;color:var(--warning)">Skipped: ${escapeHTML(res.unsupportedFiles.slice(0, 3).join(', '))}</div>` : ''}
        `;

        scanImgBtn.classList.toggle('hidden', stagedImages.length === 0);
        if (res.rawText && res.rawText.trim()) {
          rawArea.value = res.rawText.trim();
          rawDetails.open = stagedStudents.length === 0;
        }
        renderStagedPreview();
      }

      document.getElementById('ffReparseBtn')?.addEventListener('click', () => {
        stagedStudents = global.ClassImporter.parseDelimitedText(rawArea.value);
        const marksCount = stagedStudents.filter(s => s.marks !== null && s.marks !== undefined).length;
        summaryEl.innerHTML = `Parsed <strong>${stagedStudents.length}</strong> student(s) (Roll &amp; Name)${marksCount ? ` · ${marksCount} mark(s) available in <em>Roster + Marks</em> mode` : ''}.`;
        renderStagedPreview();
      });

      document.getElementById('ffFileInput')?.addEventListener('change', e => handleSelection(e.target.files));
      document.getElementById('ffFolderInput')?.addEventListener('change', e => handleSelection(e.target.files));
      document.getElementById('ffCancelBtn')?.addEventListener('click', closeModal);
      scanImgBtn?.addEventListener('click', async () => {
        if (!stagedImages.length) return;
        const dataUrl = await global.ClassImporter.blobToDataUrl(stagedImages[0]);
        openScannerModal('students', { mode: 'students', dataUrl, rawText: '' });
      });

      importBtn?.addEventListener('click', async () => {
        const shouldImportMarks = importMode === 'marks' && importMarksChk.checked;
        const rosterToSave = shouldImportMarks
          ? stagedStudents
          : stagedStudents.map(s => ({ rollNo: s.rollNo, name: s.name, contact: s.contact, tag: s.tag, notes: s.notes }));

        const stats = global.ClassImporter.mergeStudentsAndMarksIntoClass(cls, rosterToSave, {
          updateExisting: updateChk.checked,
          importMarks: shouldImportMarks,
          criterionName: marksCrName.value.trim() || 'Imported Marks'
        });
        let queuedImg = 0;
        for (const imgFile of stagedImages) {
          try {
            const dataUrl = await global.ClassImporter.blobToDataUrl(imgFile);
            await Store.saveOfflineScan({
              id: Store.uid('scan'),
              classId: cls.id,
              mode: 'students',
              dataUrl,
              rawText: '',
              createdAt: new Date().toISOString()
            });
            queuedImg++;
          } catch (e) {}
        }
        persist();
        closeModal();
        renderAll();
        toast(`Imported ${stats.added} new, updated ${stats.updated} student(s)${stats.marksSaved ? `, saved ${stats.marksSaved} mark(s)` : ''}${queuedImg ? `, queued ${queuedImg} image(s)` : ''}!`, 'success');
      });
    });
  }

  function openStudentProfileModal(cls, studentId) {
    const st = (cls.students || []).find(s => s.id === studentId);
    if (!st) return;
    const att = Store.getStudentAttendanceStats(cls, st.id);
    const mk = Store.getStudentMarksSummary(cls, st.id);
    const criteria = cls.criteria || [];
    const sessions = Object.values(cls.attendance || {})
      .sort((a, b) => (b.date + b.session).localeCompare(a.date + a.session));

    openModal(`Student Profile — ${st.name}`, `
      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-label">Attendance</div>
          <div class="stat-value">${att.percentage !== null ? att.percentage + '%' : '—'}</div>
          <div class="stat-sub">P:${att.present} · A:${att.absent} · L:${att.late} · E:${att.excused}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">Overall Score</div>
          <div class="stat-value">${mk.finalPct !== null ? mk.finalPct + '%' : '—'}</div>
          <div class="stat-sub">Grade: ${escapeHTML(mk.grade)}</div>
        </div>
      </div>

      ${global.AtTrackCharts ? global.AtTrackCharts.renderStudentMiniAnalytics(cls, st.id) : ''}

      <form id="studentEditForm" class="form-grid">
        <div class="field">
          <label for="seRoll">Roll No</label>
          <input type="text" id="seRoll" name="seRoll" class="input" value="${escapeHTML(st.rollNo || '')}" />
        </div>
        <div class="field">
          <label for="seName">Full Name *</label>
          <input type="text" id="seName" name="seName" class="input" required value="${escapeHTML(st.name)}" />
        </div>
        <div class="field">
          <label for="seTag">Tag / Group</label>
          <input type="text" id="seTag" name="seTag" class="input" value="${escapeHTML(st.tag || '')}" />
        </div>
        <div class="field">
          <label for="seContact">Phone / Email</label>
          <input type="text" id="seContact" name="seContact" class="input" value="${escapeHTML(st.contact || '')}" />
        </div>
        <div class="field field-full">
          <label for="seNotes">Teacher Notes</label>
          <input type="text" id="seNotes" name="seNotes" class="input" value="${escapeHTML(st.notes || '')}" />
        </div>
        <div class="field field-full" style="flex-direction:row;justify-content:flex-end;gap:8px">
          <button type="submit" class="btn btn-primary btn-sm">Update Student Info</button>
        </div>
      </form>

      <div class="grid-2">
        <div>
          <h4 style="margin:0 0 8px">Marks &amp; Criteria</h4>
          ${criteria.length === 0 ? '<p style="color:var(--text-muted)">No criteria set.</p>' : `
            <table>
              <thead><tr><th>Criterion</th><th>Score</th></tr></thead>
              <tbody>
                ${criteria.map(c => {
                  const val = cls.marks?.[`${st.id}::${c.id}`]?.value;
                  return `<tr><td>${escapeHTML(c.name)}</td><td><strong>${val !== undefined && val !== '' ? escapeHTML(val) : '—'}</strong> ${c.type === 'numeric' ? '/ ' + c.maxScore : ''}</td></tr>`;
                }).join('')}
              </tbody>
            </table>
          `}
        </div>
        <div>
          <h4 style="margin:0 0 8px">Attendance History</h4>
          ${sessions.length === 0 ? '<p style="color:var(--text-muted)">No sessions yet.</p>' : `
            <div style="max-height:200px;overflow-y:auto">
              <table>
                <thead><tr><th>Date</th><th>Session</th><th>Status</th></tr></thead>
                <tbody>
                  ${sessions.map(s => {
                    const rec = s.records?.[st.id];
                    const code = rec?.status || '—';
                    const clsBadge = code === 'P' ? 'badge-success' : code === 'A' ? 'badge-danger' : code === 'L' ? 'badge-warning' : code === 'E' ? 'badge-info' : 'badge-neutral';
                    return `<tr><td>${escapeHTML(s.date)}</td><td>${escapeHTML(s.session)}</td><td><span class="badge ${clsBadge}">${escapeHTML(code)}</span></td></tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      </div>
    `, () => {
      document.getElementById('studentEditForm')?.addEventListener('submit', e => {
        e.preventDefault();
        st.rollNo = document.getElementById('seRoll').value.trim();
        st.name = document.getElementById('seName').value.trim() || st.name;
        st.tag = document.getElementById('seTag').value.trim();
        st.contact = document.getElementById('seContact').value.trim();
        st.notes = document.getElementById('seNotes').value.trim();
        persist();
        closeModal();
        renderAll();
        toast(`Updated ${st.name}.`, 'success');
      });
    });
  }

  function openCriterionModal(cls, existingCr = null) {
    const isEdit = Boolean(existingCr);
    openModal(isEdit ? `Edit Criterion — ${existingCr.name}` : 'Add Grading Criterion / Assessment', `
      <form id="criterionForm" class="form-grid">
        <div class="field">
          <label for="crName">Criterion / Exam Name *</label>
          <input type="text" id="crName" class="input" required placeholder="e.g. Midterm, Lab Viva, Discipline" value="${escapeHTML(existingCr?.name || '')}" />
        </div>
        <div class="field">
          <label for="crCategory">Category</label>
          <input type="text" id="crCategory" class="input" list="crCategoryList" value="${escapeHTML(existingCr?.category || 'Exam')}" />
          <datalist id="crCategoryList">
            <option value="Exam"></option>
            <option value="Quiz"></option>
            <option value="Coursework"></option>
            <option value="Lab / Practical"></option>
            <option value="Participation"></option>
            <option value="Behavior / Criteria"></option>
          </datalist>
        </div>
        <div class="field">
          <label for="crType">Evaluation Type</label>
          <select id="crType" class="select">
            <option value="numeric" ${(existingCr?.type || 'numeric') === 'numeric' ? 'selected' : ''}>Numeric Marks (0 to Max)</option>
            <option value="grade" ${existingCr?.type === 'grade' ? 'selected' : ''}>Letter Grade / Label</option>
            <option value="passfail" ${existingCr?.type === 'passfail' ? 'selected' : ''}>Pass / Fail / Exempt</option>
          </select>
        </div>
        <div class="field" id="crMaxField">
          <label for="crMax">Maximum Marks</label>
          <input type="number" id="crMax" class="input" min="1" max="10000" value="${escapeHTML(existingCr?.maxScore ?? 20)}" />
        </div>
        <div class="field">
          <label for="crWeight">Weightage in Final % (0 = unweighted)</label>
          <input type="number" id="crWeight" class="input" min="0" max="100" value="${escapeHTML(existingCr?.weightPct ?? 20)}" />
        </div>
        <div class="modal-footer field-full">
          ${isEdit ? `<button type="button" class="btn" style="margin-right:auto;color:var(--danger)" id="deleteCrBtn">Delete Criterion</button>` : ''}
          <button type="button" class="btn" id="cancelCrBtn">Cancel</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'Save Criterion' : 'Add Criterion'}</button>
        </div>
      </form>
    `, () => {
      const typeSel = document.getElementById('crType');
      const maxField = document.getElementById('crMaxField');
      function syncTypeVis() {
        maxField.classList.toggle('hidden', typeSel.value !== 'numeric');
      }
      typeSel.addEventListener('change', syncTypeVis);
      syncTypeVis();

      document.getElementById('cancelCrBtn')?.addEventListener('click', closeModal);
      document.getElementById('deleteCrBtn')?.addEventListener('click', () => {
        cls.criteria = cls.criteria.filter(c => c.id !== existingCr.id);
        persist();
        closeModal();
        renderAll();
        toast(`Deleted criterion "${existingCr.name}".`, 'info');
      });

      document.getElementById('criterionForm')?.addEventListener('submit', e => {
        e.preventDefault();
        const payload = {
          name: document.getElementById('crName').value.trim(),
          category: document.getElementById('crCategory').value.trim() || 'General',
          type: typeSel.value,
          maxScore: Math.max(1, Number(document.getElementById('crMax').value) || 100),
          weightPct: Math.max(0, Math.min(100, Number(document.getElementById('crWeight').value) || 0))
        };
        if (!payload.name) return;

        if (isEdit) {
          Object.assign(existingCr, payload);
          toast(`Updated "${payload.name}".`, 'success');
        } else {
          if (!cls.criteria) cls.criteria = [];
          cls.criteria.push({ id: Store.uid('cr'), ...payload });
          toast(`Added criterion "${payload.name}".`, 'success');
        }
        persist();
        closeModal();
        renderAll();
      });
    });
  }

  /* ==================== CAMERA & IMAGE OCR SCANNER MODAL ==================== */
  function openScannerModal(initialMode = 'students', preloadedScan = null) {
    const cls = Store.getActiveClass(state);
    if (!cls) {
      toast('Create a class first before scanning.', 'error');
      openClassModal();
      return;
    }

    scannerState = {
      mode: preloadedScan?.mode || initialMode,
      hasImage: false,
      rawText: preloadedScan?.rawText || '',
      parsedStudents: [],
      parsedMarks: [],
      targetCriterionId: cls.criteria?.[0]?.id || '__new__',
      newCriterionName: 'Scanned Assessment',
      newCriterionMax: 20,
      offlineScanId: preloadedScan?.id || null
    };

    openModal(`Camera & Image Scanner — ${cls.name}`, `
      <div class="toolbar" style="padding:10px 12px;box-shadow:none">
        <div class="toolbar-group">
          <span style="font-weight:700;font-size:12px;color:var(--text-muted)">Scan Mode:</span>
          <button type="button" class="btn btn-sm ${scannerState.mode === 'students' ? 'btn-primary' : ''}" id="scModeStudents">Student List</button>
          <button type="button" class="btn btn-sm ${scannerState.mode === 'marks' ? 'btn-primary' : ''}" id="scModeMarks">Marks Data</button>
        </div>
        <div class="toolbar-group">
          <label style="font-size:12px;display:flex;align-items:center;gap:5px;cursor:pointer">
            <input type="checkbox" id="scEnhanceChk" checked /> Enhance contrast
          </label>
        </div>
      </div>

      <div class="scanner-grid">
        <div style="display:flex;flex-direction:column;gap:10px">
          <div class="camera-stage" id="scStage">
            <video id="scVideo" class="hidden" playsinline muted></video>
            <canvas id="scCanvas" class="hidden"></canvas>
            <div id="scPlaceholder" style="padding:20px;text-align:center">
              <div style="font-size:28px;margin-bottom:6px">&#128247;</div>
              <div>Start camera, snap/upload a photo of a register or marks sheet, or try a sample sheet.</div>
            </div>
          </div>

          <div class="scanner-controls">
            <button type="button" class="btn btn-primary btn-sm" id="scStartCamBtn">Start Camera</button>
            <button type="button" class="btn btn-success btn-sm hidden" id="scCaptureBtn">Capture Photo</button>
            <label class="btn btn-sm" style="cursor:pointer">
              Upload / Snap Photo
              <input type="file" id="scFileInput" accept="image/*" capture="environment" class="hidden" />
            </label>
            <button type="button" class="btn btn-sm" id="scSampleBtn">Load Sample Sheet</button>
            <button type="button" class="btn btn-accent btn-sm" id="scRunOcrBtn">Run OCR Scan</button>
            <button type="button" class="btn btn-sm" id="scSaveOfflineBtn" title="Store photo inside app for offline use">Save Photo Offline</button>
          </div>

          <div class="ocr-status" id="scStatus">Ready. Capture or upload an image, then click "Run OCR Scan" (or paste text directly on the right).</div>
        </div>

        <div style="display:flex;flex-direction:column;gap:10px">
          <div class="field">
            <label for="scRawText">Recognized / Editable Text (one student or score per line)</label>
            <textarea id="scRawText" class="textarea" style="min-height:150px" placeholder="Example for Students:&#10;101 Aarav Sharma&#10;102 Diya Patel&#10;&#10;Example for Marks:&#10;101 Aarav Sharma 18&#10;102 Diya Patel 20"></textarea>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm" id="scParseTextBtn">Parse Text into Table</button>
          </div>
          <div id="scPreviewWrap" style="max-height:220px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;padding:8px">
            <div style="color:var(--text-muted);font-size:12px;text-align:center;padding:18px">Parsed rows will appear here for review before saving.</div>
          </div>
        </div>
      </div>

      <div id="scTargetCriterionBar" class="${scannerState.mode === 'marks' ? '' : 'hidden'}" style="background:var(--surface-alt);border:1px solid var(--border);padding:10px 12px;border-radius:10px;display:flex;flex-wrap:wrap;gap:10px;align-items:center">
        <label for="scCriterionSelect" style="font-size:12px;font-weight:700">Save Marks Into:</label>
        <select id="scCriterionSelect" name="scCriterionSelect" class="select">
          ${(cls.criteria || []).map(c => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)} (Max ${c.maxScore})</option>`).join('')}
          <option value="__new__">+ Create New Criterion</option>
        </select>
        <input type="text" id="scNewCrName" name="scNewCrName" aria-label="New criterion name" class="input ${(cls.criteria || []).length ? 'hidden' : ''}" placeholder="New criterion name" value="Scanned Test" />
        <input type="number" id="scNewCrMax" name="scNewCrMax" aria-label="New criterion max marks" class="input ${(cls.criteria || []).length ? 'hidden' : ''}" placeholder="Max" value="20" style="width:80px" />
      </div>

      <div class="modal-footer">
        <button type="button" class="btn" id="scCloseBtn">Cancel</button>
        <button type="button" class="btn btn-primary" id="scSaveBtn">Save Scanned Data to Class</button>
      </div>
    `, () => {
      const videoEl = document.getElementById('scVideo');
      const canvasEl = document.getElementById('scCanvas');
      const placeholderEl = document.getElementById('scPlaceholder');
      const statusEl = document.getElementById('scStatus');
      const rawTextEl = document.getElementById('scRawText');
      const previewWrap = document.getElementById('scPreviewWrap');
      const enhanceChk = document.getElementById('scEnhanceChk');
      const captureBtn = document.getElementById('scCaptureBtn');
      const crSelect = document.getElementById('scCriterionSelect');
      const newCrName = document.getElementById('scNewCrName');
      const newCrMax = document.getElementById('scNewCrMax');

      function showCanvas() {
        scannerState.hasImage = true;
        placeholderEl.classList.add('hidden');
        videoEl.classList.add('hidden');
        canvasEl.classList.remove('hidden');
      }

      function renderParsedPreview() {
        if (scannerState.mode === 'students') {
          const rows = scannerState.parsedStudents;
          if (!rows.length) {
            previewWrap.innerHTML = `<div style="color:var(--text-muted);font-size:12px;text-align:center;padding:18px">No student rows parsed yet.</div>`;
            return;
          }
          previewWrap.innerHTML = `
            <table>
              <thead><tr><th>Roll</th><th>Name</th><th></th></tr></thead>
              <tbody>
                ${rows.map((r, i) => `
                  <tr>
                    <td><input type="text" class="input" style="padding:3px 6px;width:72px" name="ps_roll_${i}" aria-label="Roll number row ${i + 1}" value="${escapeHTML(r.rollNo)}" data-ps-roll="${i}" /></td>
                    <td><input type="text" class="input" style="padding:3px 6px;width:100%" name="ps_name_${i}" aria-label="Student name row ${i + 1}" value="${escapeHTML(r.name)}" data-ps-name="${i}" /></td>
                    <td><button type="button" class="btn btn-sm" style="color:var(--danger)" data-ps-del="${i}">&times;</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `;
          previewWrap.querySelectorAll('[data-ps-roll]').forEach(inp => {
            inp.addEventListener('input', () => { rows[inp.dataset.psRoll].rollNo = inp.value; });
          });
          previewWrap.querySelectorAll('[data-ps-name]').forEach(inp => {
            inp.addEventListener('input', () => { rows[inp.dataset.psName].name = inp.value; });
          });
          previewWrap.querySelectorAll('[data-ps-del]').forEach(btn => {
            btn.addEventListener('click', () => {
              rows.splice(Number(btn.dataset.psDel), 1);
              renderParsedPreview();
            });
          });
        } else {
          const rows = scannerState.parsedMarks;
          const students = Store.sortStudents(cls.students || []);
          if (!rows.length) {
            previewWrap.innerHTML = `<div style="color:var(--text-muted);font-size:12px;text-align:center;padding:18px">No marks rows parsed yet.</div>`;
            return;
          }
          previewWrap.innerHTML = `
            <table>
              <thead><tr><th>Scanned</th><th>Matched Student</th><th>Score</th><th></th></tr></thead>
              <tbody>
                ${rows.map((r, i) => `
                  <tr>
                    <td style="font-size:11px;color:var(--text-muted)">${escapeHTML(r.rollNo ? r.rollNo + ' · ' : '')}${escapeHTML(r.name)}</td>
                    <td>
                      <select class="select" style="padding:3px 6px;max-width:170px" name="pm_student_${i}" aria-label="Matched student row ${i + 1}" data-pm-student="${i}">
                        <option value="">-- Unmatched (Skip) --</option>
                        ${students.map(s => `<option value="${escapeHTML(s.id)}" ${s.id === r.matchedStudentId ? 'selected' : ''}>${escapeHTML(s.rollNo ? s.rollNo + ' · ' : '')}${escapeHTML(s.name)}</option>`).join('')}
                      </select>
                    </td>
                    <td><input type="number" step="0.5" class="score-input" style="width:64px" name="pm_score_${i}" aria-label="Score row ${i + 1}" value="${escapeHTML(r.score)}" data-pm-score="${i}" /></td>
                    <td><button type="button" class="btn btn-sm" style="color:var(--danger)" data-pm-del="${i}">&times;</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `;
          previewWrap.querySelectorAll('[data-pm-student]').forEach(sel => {
            sel.addEventListener('change', () => { rows[sel.dataset.pmStudent].matchedStudentId = sel.value; });
          });
          previewWrap.querySelectorAll('[data-pm-score]').forEach(inp => {
            inp.addEventListener('input', () => { rows[inp.dataset.pmScore].score = Number(inp.value); });
          });
          previewWrap.querySelectorAll('[data-pm-del]').forEach(btn => {
            btn.addEventListener('click', () => {
              rows.splice(Number(btn.dataset.pmDel), 1);
              renderParsedPreview();
            });
          });
        }
      }

      function parseCurrentRawText() {
        const text = rawTextEl.value;
        scannerState.rawText = text;
        if (scannerState.mode === 'students') {
          scannerState.parsedStudents = Scanner.parseStudentLines(text, (cls.students?.length || 0) + 1);
          statusEl.textContent = `Parsed ${scannerState.parsedStudents.length} student(s). Review & edit on the right before saving.`;
        } else {
          scannerState.parsedMarks = Scanner.parseMarksLines(text, cls.students || []);
          const matchedCount = scannerState.parsedMarks.filter(r => r.matchedStudentId).length;
          statusEl.textContent = `Parsed ${scannerState.parsedMarks.length} marks row(s) (${matchedCount} matched to class roster).`;
        }
        renderParsedPreview();
      }

      function setMode(mode) {
        scannerState.mode = mode;
        document.getElementById('scModeStudents').classList.toggle('btn-primary', mode === 'students');
        document.getElementById('scModeMarks').classList.toggle('btn-primary', mode === 'marks');
        document.getElementById('scTargetCriterionBar').classList.toggle('hidden', mode !== 'marks');
        parseCurrentRawText();
      }

      document.getElementById('scModeStudents')?.addEventListener('click', () => setMode('students'));
      document.getElementById('scModeMarks')?.addEventListener('click', () => setMode('marks'));

      function syncNewCrFields() {
        const isNew = crSelect.value === '__new__';
        newCrName.classList.toggle('hidden', !isNew);
        newCrMax.classList.toggle('hidden', !isNew);
      }
      crSelect?.addEventListener('change', syncNewCrFields);
      syncNewCrFields();

      document.getElementById('scStartCamBtn')?.addEventListener('click', async () => {
        try {
          statusEl.textContent = 'Starting camera...';
          await Scanner.startCamera(videoEl);
          placeholderEl.classList.add('hidden');
          canvasEl.classList.add('hidden');
          videoEl.classList.remove('hidden');
          captureBtn.classList.remove('hidden');
          statusEl.textContent = 'Camera active. Hold the student list or marks sheet steady and click "Capture Photo".';
        } catch (err) {
          statusEl.textContent = err.message;
          toast(err.message, 'error');
        }
      });

      captureBtn?.addEventListener('click', () => {
        Scanner.drawVideoToCanvas(videoEl, canvasEl, enhanceChk.checked);
        Scanner.stopCamera();
        captureBtn.classList.add('hidden');
        showCanvas();
        statusEl.textContent = 'Photo captured! Click "Run OCR Scan" to extract text.';
      });

      document.getElementById('scFileInput')?.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          Scanner.stopCamera();
          captureBtn.classList.add('hidden');
          await Scanner.drawImageFileToCanvas(file, canvasEl, enhanceChk.checked);
          showCanvas();
          statusEl.textContent = 'Image loaded! Click "Run OCR Scan" to extract text.';
        } catch (err) {
          statusEl.textContent = err.message;
          toast(err.message, 'error');
        }
      });

      document.getElementById('scSampleBtn')?.addEventListener('click', () => {
        Scanner.stopCamera();
        captureBtn.classList.add('hidden');
        Scanner.drawSampleSheetToCanvas(canvasEl, scannerState.mode);
        showCanvas();
        // Also populate sample text immediately if offline, or let OCR run
        statusEl.textContent = 'Sample register sheet loaded! Click "Run OCR Scan" to test OCR extraction.';
      });

      document.getElementById('scRunOcrBtn')?.addEventListener('click', async () => {
        if (!scannerState.hasImage) {
          toast('Capture a camera photo, upload an image, or load the sample sheet first.', 'error');
          return;
        }
        statusEl.textContent = 'Running OCR recognition...';
        try {
          const text = await Scanner.runOCR(canvasEl, (st, pct) => {
            statusEl.textContent = pct !== null ? `OCR: ${st} (${pct}%)` : `OCR: ${st}`;
          });
          rawTextEl.value = text.trim();
          parseCurrentRawText();
        } catch (err) {
          statusEl.textContent = err.message;
          toast('OCR unavailable — you can paste or type lines in the text box and click "Parse Text".', 'info');
        }
      });

      document.getElementById('scParseTextBtn')?.addEventListener('click', parseCurrentRawText);

      document.getElementById('scSaveOfflineBtn')?.addEventListener('click', async () => {
        if (!scannerState.hasImage) {
          toast('Capture a camera photo or upload an image first.', 'error');
          return;
        }
        const scanItem = {
          id: scannerState.offlineScanId || Store.uid('scan'),
          classId: cls.id,
          mode: scannerState.mode,
          dataUrl: Scanner.canvasToDataUrl(canvasEl),
          rawText: rawTextEl.value,
          createdAt: new Date().toISOString()
        };
        const ok = await Store.saveOfflineScan(scanItem);
        if (ok) {
          scannerState.offlineScanId = scanItem.id;
          statusEl.textContent = 'Photo saved offline inside the app! You can transcribe it now or reopen it anytime from Reports & Export.';
          toast('Scan photo saved offline in IndexedDB!', 'success');
        } else {
          toast('Could not save photo offline in this browser.', 'error');
        }
      });

      if (preloadedScan?.dataUrl) {
        Scanner.drawDataUrlToCanvas(preloadedScan.dataUrl, canvasEl)
          .then(() => {
            showCanvas();
            if (preloadedScan.rawText) {
              rawTextEl.value = preloadedScan.rawText;
              parseCurrentRawText();
            }
            statusEl.textContent = 'Loaded saved offline photo. Click "Run OCR Scan" (when online) or type/paste lines on the right.';
          })
          .catch(err => {
            statusEl.textContent = err.message;
          });
      }

      document.getElementById('scCloseBtn')?.addEventListener('click', closeModal);

      document.getElementById('scSaveBtn')?.addEventListener('click', () => {
        if (scannerState.mode === 'students') {
          const rows = scannerState.parsedStudents.filter(r => r.name && r.name.trim());
          if (!rows.length) {
            toast('No student rows to save.', 'error');
            return;
          }
          const existingRolls = new Set((cls.students || []).map(s => String(s.rollNo).trim().toLowerCase()));
          let added = 0;
          for (const r of rows) {
            let roll = String(r.rollNo || '').trim();
            if (!roll || existingRolls.has(roll.toLowerCase())) {
              roll = String((cls.students?.length || 0) + 1);
            }
            existingRolls.add(roll.toLowerCase());
            cls.students.push({
              id: Store.uid('st'),
              rollNo: roll,
              name: r.name.trim(),
              contact: r.contact || '',
              tag: 'Scanned',
              notes: ''
            });
            added++;
          }
          cls.strength = Math.max(cls.strength || 0, cls.students.length);
          persist();
          closeModal();
          renderAll();
          toast(`Saved ${added} scanned student(s) to ${cls.name}!`, 'success');
        } else {
          const rows = scannerState.parsedMarks.filter(r => r.matchedStudentId && !Number.isNaN(r.score));
          if (!rows.length) {
            toast('No matched student marks to save.', 'error');
            return;
          }
          let crId = crSelect.value;
          if (crId === '__new__') {
            const newCr = {
              id: Store.uid('cr'),
              name: newCrName.value.trim() || 'Scanned Assessment',
              category: 'Exam',
              type: 'numeric',
              maxScore: Math.max(1, Number(newCrMax.value) || 20),
              weightPct: 20
            };
            if (!cls.criteria) cls.criteria = [];
            cls.criteria.push(newCr);
            crId = newCr.id;
          }
          if (!cls.marks) cls.marks = {};
          for (const r of rows) {
            cls.marks[`${r.matchedStudentId}::${crId}`] = { value: r.score, note: 'Scanned' };
          }
          persist();
          closeModal();
          switchView('marks');
          toast(`Saved ${rows.length} scanned mark(s) into gradebook!`, 'success');
        }
      });
    });
  }

  /* ==================== DEFAULTER NOTICE & RAPID ROLL-CALL ==================== */
  function openDefaulterNoticeModal(cls, customThreshold) {
    let threshold = Number.isFinite(Number(customThreshold))
      ? Number(customThreshold)
      : Number(cls.minAttendancePct ?? 75);

    const renderNotice = () => {
      const defaulters = Store.getDefaulterList(cls, threshold);
      const noticeText = Store.buildDefaulterNoticeText(cls, threshold);

      openModal(`Defaulter Notice (< ${threshold}% Attendance)`, `
        <div class="toolbar-group" style="justify-content:space-between;margin-bottom:10px">
          <div style="font-size:13px">
            <strong>${defaulters.length}</strong> student(s) below <strong>${threshold}%</strong> in ${escapeHTML(cls.name)}
          </div>
          <select id="defModalThreshold" class="select" aria-label="Filter defaulter threshold">
            ${[75, 70, 65, 60, 50].includes(Number(cls.minAttendancePct ?? 75)) ? '' : `<option value="${Number(cls.minAttendancePct ?? 75)}">Class Min (${Number(cls.minAttendancePct ?? 75)}%)</option>`}
            ${[75, 70, 65, 60, 50].map(v => `<option value="${v}" ${threshold === v ? 'selected' : ''}>Below ${v}%</option>`).join('')}
          </select>
        </div>

        <pre class="defaulter-notice-pre" id="defNoticePre">${escapeHTML(noticeText)}</pre>

        <div class="modal-actions" style="justify-content:flex-start;flex-wrap:wrap;margin-top:10px">
          <button class="btn btn-primary" id="defCopyBtn">&#128203; Copy Notice</button>
          <button class="btn btn-accent" id="defWhatsappBtn">&#128172; Open in WhatsApp</button>
          <button class="btn" id="defPrintBtn">&#128424; Print Report</button>
          <button class="btn btn-ghost" id="defCloseBtn">Close</button>
        </div>
      `, body => {
        body.querySelector('#defModalThreshold')?.addEventListener('change', e => {
          threshold = Number(e.target.value);
          renderNotice();
        });
        body.querySelector('#defCopyBtn')?.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(noticeText);
            toast('Defaulter notice copied for WhatsApp / Notice Board!', 'success');
          } catch (e) {
            toast('Copy failed — select text in box manually.', 'error');
          }
        });
        body.querySelector('#defWhatsappBtn')?.addEventListener('click', () => {
          const url = 'https://wa.me/?text=' + encodeURIComponent(noticeText);
          window.open(url, '_blank', 'noopener,noreferrer');
        });
        body.querySelector('#defPrintBtn')?.addEventListener('click', () => {
          closeModal();
          switchView('reports');
          setTimeout(() => window.print(), 250);
        });
        body.querySelector('#defCloseBtn')?.addEventListener('click', closeModal);
      });
    };

    renderNotice();
  }

  function parseRollTokenList(rawText, students) {
    const tokens = String(rawText || '')
      .split(/[\s,;]+/)
      .map(t => t.trim())
      .filter(Boolean);
    const matchedIds = new Set();

    for (const tok of tokens) {
      const rangeMatch = tok.match(/^(\d+)\s*-\s*(\d+)$/);
      if (rangeMatch) {
        const a = Number(rangeMatch[1]);
        const b = Number(rangeMatch[2]);
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        for (const st of students) {
          const n = Number(String(st.rollNo || '').replace(/\D+/g, ''));
          if (!Number.isNaN(n) && n >= lo && n <= hi) matchedIds.add(st.id);
        }
        continue;
      }
      const lowTok = tok.toLowerCase();
      for (const st of students) {
        const rn = String(st.rollNo || '').trim().toLowerCase();
        if (rn === lowTok || rn.replace(/^0+/, '') === lowTok.replace(/^0+/, '')) {
          matchedIds.add(st.id);
        }
      }
    }
    return matchedIds;
  }

  function openRapidRollCallModal(cls, sessionKey, ensureSession) {
    const students = Store.sortStudents(cls.students || []);
    if (!students.length) return;
    let mode = 'cards'; // 'cards' | 'rolls'
    let idx = 0;
    const sess = ensureSession();
    // Jump automatically to the first unmarked student so resuming is instant
    const firstUnmarked = students.findIndex(st => !sess.records?.[st.id]?.status);
    if (firstUnmarked >= 0) idx = firstUnmarked;
    const pickedAbsentIds = new Set(
      students.filter(st => sess.records?.[st.id]?.status === 'A').map(st => st.id)
    );

    const renderRapid = () => {
      const current = students[idx] || students[0];
      const recStatus = sess.records?.[current.id]?.status || '';
      const stats = Store.getStudentAttendanceStats(cls, current.id);
      const markedCount = students.filter(st => Boolean(sess.records?.[st.id]?.status)).length;
      const pctDone = Math.round((markedCount / students.length) * 100);

      openModal(`Rapid Roll-Call · ${state.selectedDate} (${state.selectedSession})`, `
        <div class="auth-tabs" style="margin-bottom:10px">
          <button type="button" class="auth-tab ${mode === 'cards' ? 'active' : ''}" id="rapidTabCards">&#9889; Flash-Card Mode</button>
          <button type="button" class="auth-tab ${mode === 'rolls' ? 'active' : ''}" id="rapidTabRolls">&#128290; Quick Absent Rolls</button>
        </div>

        ${mode === 'cards' ? `
          <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-muted);margin-bottom:6px">
            <span>Student <strong>${idx + 1}</strong> of <strong>${students.length}</strong></span>
            <span>Marked: <strong>${markedCount}/${students.length}</strong> (${pctDone}%)</span>
          </div>
          <div class="progress-bar" style="margin-bottom:12px">
            <div class="progress-fill" style="width:${pctDone}%"></div>
          </div>

          <div class="rapid-stage">
            <span class="rapid-roll-badge">Roll: ${escapeHTML(current.rollNo || '—')}</span>
            <h3 class="rapid-student-name">${escapeHTML(current.name)}</h3>
            <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;font-size:12px">
              ${stats.percentage !== null ? `<span class="badge ${stats.percentage < (cls.minAttendancePct ?? 75) ? 'badge-danger' : 'badge-success'}">Overall ${stats.percentage}%</span>` : '<span class="badge badge-neutral">No prior sessions</span>'}
              ${recStatus ? `<span class="badge badge-info">Current: ${escapeHTML(recStatus)}</span>` : '<span class="badge badge-neutral">Unmarked</span>'}
            </div>

            <div class="rapid-actions-grid">
              <button type="button" class="btn rapid-action-btn rapid-btn-P" data-rapid-mark="P">&#10003; Present (P)</button>
              <button type="button" class="btn rapid-action-btn rapid-btn-A" data-rapid-mark="A">&#10007; Absent (A)</button>
              <button type="button" class="btn rapid-action-btn rapid-btn-L" data-rapid-mark="L">&#9201; Late (L)</button>
              <button type="button" class="btn rapid-action-btn rapid-btn-E" data-rapid-mark="E">&#128221; Excused (E)</button>
            </div>
          </div>

          <div class="modal-actions" style="justify-content:space-between;margin-top:12px">
            <div class="toolbar-group">
              <button type="button" class="btn btn-sm" id="rapidPrevBtn" ${idx === 0 ? 'disabled' : ''}>&larr; Prev</button>
              <button type="button" class="btn btn-sm" id="rapidNextBtn" ${idx >= students.length - 1 ? 'disabled' : ''}>Skip &rarr;</button>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="rapidDoneBtn">Done &amp; Save</button>
          </div>
          <div class="hint" style="margin-top:6px">Keyboard: <strong>P</strong> = Present · <strong>A</strong> = Absent · <strong>L</strong> = Late · <strong>E</strong> = Excused · <strong>&larr;/&rarr;</strong> = Prev/Next</div>
        ` : `
          <p class="hint" style="margin-top:0">Type absent roll numbers (e.g. <code>102, 105, 110-112</code>) or tap roll chips below, then apply to all <strong>${students.length}</strong> students in one click:</p>
          <div class="field" style="margin-bottom:10px">
            <label for="rapidRollInput">Entered Roll Numbers (${pickedAbsentIds.size} selected)</label>
            <input type="text" id="rapidRollInput" class="input" placeholder="e.g. 102, 105, 108-110" value="${escapeHTML(students.filter(st => pickedAbsentIds.has(st.id)).map(st => st.rollNo || '').filter(Boolean).join(', '))}" />
          </div>
          <div class="rapid-roll-chips" id="rapidChipGrid">
            ${students.map(st => `
              <button type="button" class="rapid-chip ${pickedAbsentIds.has(st.id) ? 'is-picked' : ''}" data-pick-roll="${escapeHTML(st.id)}" title="${escapeHTML(st.name)}">
                ${escapeHTML(st.rollNo || st.name.slice(0, 6))}
              </button>
            `).join('')}
          </div>
          <div class="modal-actions" style="justify-content:flex-start;flex-wrap:wrap;margin-top:12px">
            <button type="button" class="btn btn-primary" id="applyAbsentRestPresentBtn">Mark Selected Absent &amp; Rest Present</button>
            <button type="button" class="btn" id="applyPresentRestAbsentBtn">Mark Selected Present &amp; Rest Absent</button>
          </div>
        `}
      `, body => {
        body.querySelector('#rapidTabCards')?.addEventListener('click', () => {
          mode = 'cards';
          renderRapid();
        });
        body.querySelector('#rapidTabRolls')?.addEventListener('click', () => {
          mode = 'rolls';
          renderRapid();
        });

        const advanceOrFinish = code => {
          const prevNote = sess.records[current.id]?.note || '';
          sess.records[current.id] = { status: code, note: prevNote };
          persist(true, true);
          if (idx < students.length - 1) {
            idx++;
            renderRapid();
          } else {
            closeModal();
            renderAttendanceView(cls);
            toast(`Rapid Roll-Call finished (${students.length} students)!`, 'success');
          }
        };

        body.querySelectorAll('[data-rapid-mark]').forEach(btn => {
          btn.addEventListener('click', () => advanceOrFinish(btn.dataset.rapidMark));
        });
        body.querySelector('#rapidPrevBtn')?.addEventListener('click', () => {
          if (idx > 0) {
            idx--;
            renderRapid();
          }
        });
        body.querySelector('#rapidNextBtn')?.addEventListener('click', () => {
          if (idx < students.length - 1) {
            idx++;
            renderRapid();
          }
        });
        body.querySelector('#rapidDoneBtn')?.addEventListener('click', () => {
          closeModal();
          renderAttendanceView(cls);
          toast('Attendance saved!', 'success');
        });

        body.querySelectorAll('[data-pick-roll]').forEach(btn => {
          btn.addEventListener('click', () => {
            const id = btn.dataset.pickRoll;
            if (pickedAbsentIds.has(id)) pickedAbsentIds.delete(id);
            else pickedAbsentIds.add(id);
            btn.classList.toggle('is-picked', pickedAbsentIds.has(id));
            const inp = body.querySelector('#rapidRollInput');
            if (inp) {
              inp.value = students.filter(st => pickedAbsentIds.has(st.id)).map(st => st.rollNo || '').filter(Boolean).join(', ');
            }
          });
        });

        const syncFromText = () => {
          const inp = body.querySelector('#rapidRollInput');
          if (!inp) return;
          const parsed = parseRollTokenList(inp.value, students);
          pickedAbsentIds.clear();
          parsed.forEach(id => pickedAbsentIds.add(id));
          body.querySelectorAll('[data-pick-roll]').forEach(btn => {
            btn.classList.toggle('is-picked', pickedAbsentIds.has(btn.dataset.pickRoll));
          });
        };

        body.querySelector('#rapidRollInput')?.addEventListener('input', syncFromText);

        body.querySelector('#applyAbsentRestPresentBtn')?.addEventListener('click', () => {
          syncFromText();
          for (const st of students) {
            const prevNote = sess.records[st.id]?.note || '';
            sess.records[st.id] = { status: pickedAbsentIds.has(st.id) ? 'A' : 'P', note: prevNote };
          }
          persist();
          closeModal();
          renderAttendanceView(cls);
          toast(`Marked ${pickedAbsentIds.size} absent and ${students.length - pickedAbsentIds.size} present!`, 'success');
        });

        body.querySelector('#applyPresentRestAbsentBtn')?.addEventListener('click', () => {
          syncFromText();
          for (const st of students) {
            const prevNote = sess.records[st.id]?.note || '';
            sess.records[st.id] = { status: pickedAbsentIds.has(st.id) ? 'P' : 'A', note: prevNote };
          }
          persist();
          closeModal();
          renderAttendanceView(cls);
          toast(`Marked ${pickedAbsentIds.size} present and ${students.length - pickedAbsentIds.size} absent!`, 'success');
        });

        const onKey = e => {
          if (mode !== 'cards') return;
          const tag = (e.target && e.target.tagName) || '';
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
          const k = e.key.toUpperCase();
          if (k === 'P') { e.preventDefault(); advanceOrFinish('P'); }
          else if (k === 'A') { e.preventDefault(); advanceOrFinish('A'); }
          else if (k === 'L') { e.preventDefault(); advanceOrFinish('L'); }
          else if (k === 'E') { e.preventDefault(); advanceOrFinish('E'); }
          else if (e.key === 'ArrowLeft' && idx > 0) { e.preventDefault(); idx--; renderRapid(); }
          else if (e.key === 'ArrowRight' && idx < students.length - 1) { e.preventDefault(); idx++; renderRapid(); }
        };
        document.addEventListener('keydown', onKey);
        activeModalCleanup = () => document.removeEventListener('keydown', onKey);
      });
    };

    renderRapid();
  }

  /* ==================== INSTALL GUIDE & ACCOUNT RECOVERY ==================== */
  const LIVE_APP_URL = 'https://sp1788412-a11y.github.io/At_track/';

  function applyRecoveredState(rawData, sourceLabel = 'Cloud') {
    const normalized = Store.normalizeState ? Store.normalizeState(rawData) : rawData;
    if (!normalized || !Array.isArray(normalized.classes)) {
      throw new Error('Backup data is invalid or corrupted.');
    }
    state = normalized;
    state.hasUserEdits = true;
    state.isDemo = false;
    Store.saveState(state);
    renderAll();
    toast(`Recovered ${state.classes.length} class(es) from ${sourceLabel}!`, 'success');
  }

  async function handleInstallClick() {
    if (deferredInstallPrompt) {
      try {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          deferredInstallPrompt = null;
          updateInstallButtonUI();
          toast('AtTrack is being installed on your device!', 'success');
          return;
        }
      } catch (e) {
        // Fall through to clear step-by-step guide modal
      }
    }
    openInstallGuideModal();
  }

  function openInstallGuideModal() {
    const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const isLocalFile = location.protocol === 'file:';

    openModal('Install AtTrack as an App (Works Offline)', `
      ${isStandalone ? `
        <div class="cloud-badge cloud-on" style="margin-bottom:12px">
          &#9989; AtTrack is already installed and running in app mode on this device!
        </div>
      ` : ''}

      ${deferredInstallPrompt ? `
        <div style="background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;padding:12px;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div>
            <strong>Ready to install in 1 click!</strong>
            <div class="hint" style="margin:2px 0 0">Your browser supports direct app installation.</div>
          </div>
          <button class="btn btn-primary" id="modalNativeInstallBtn">&#128242; Install AtTrack Now</button>
        </div>
      ` : ''}

      ${isLocalFile ? `
        <div class="cloud-badge cloud-local" style="display:flex;border-radius:10px;padding:10px 12px;margin-bottom:12px">
          Notice: You opened a local file (<code>file://</code>). Browsers only show the Install button when you open the live <code>https://</code> link below:
        </div>
      ` : ''}

      <div class="install-link-box">
        <span style="font-size:12px;font-weight:700;color:#312e81">App Link:</span>
        <span class="install-link-code" id="installAppUrlText">${LIVE_APP_URL}</span>
        <button class="btn btn-sm" id="copyInstallUrlBtn">Copy Link</button>
      </div>

      <p class="hint" style="margin-bottom:4px">Once installed, AtTrack opens from your Home Screen / Desktop with its own icon and works even with <strong>no internet</strong> in your college.</p>

      <div class="install-guide-grid">
        <div class="install-step-card">
          <h4>&#128241; Android Phone (Chrome)</h4>
          <ol>
            <li>Open the App Link above in <strong>Google Chrome</strong>.</li>
            <li>Tap the <strong>&#8942; (3 dots)</strong> at the top-right corner.</li>
            <li>Tap <strong>Install app</strong> (or <em>Add to Home screen</em>) &rarr; <strong>Install</strong>.</li>
          </ol>
        </div>
        <div class="install-step-card">
          <h4>&#127822; iPhone / iPad (Safari)</h4>
          <ol>
            <li>Open the App Link above in <strong>Safari</strong>.</li>
            <li>Tap the <strong>Share icon</strong> (box with upward arrow &#8593;).</li>
            <li>Scroll down and tap <strong>Add to Home Screen</strong> &rarr; <strong>Add</strong>.</li>
          </ol>
        </div>
        <div class="install-step-card">
          <h4>&#128187; Windows / Mac (Chrome or Edge)</h4>
          <ol>
            <li>Open the App Link in <strong>Chrome</strong> or <strong>Edge</strong>.</li>
            <li>Look at the right side of the address bar and click the <strong>Install icon</strong> (computer with down arrow).</li>
            <li>Click <strong>Install</strong> to add AtTrack to Desktop &amp; Start Menu.</li>
          </ol>
        </div>
      </div>

      <div class="modal-actions" style="margin-top:16px">
        <button class="btn btn-primary" id="closeInstallGuideBtn">Got It</button>
      </div>
    `, body => {
      body.querySelector('#closeInstallGuideBtn')?.addEventListener('click', closeModal);
      body.querySelector('#modalNativeInstallBtn')?.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          deferredInstallPrompt = null;
          updateInstallButtonUI();
          closeModal();
          toast('AtTrack installed on your device!', 'success');
        }
      });
      body.querySelector('#copyInstallUrlBtn')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(LIVE_APP_URL);
          toast('App link copied! Paste in Chrome or Safari to install.', 'success');
        } catch (e) {
          toast('Select and copy the link shown in the box.', 'info');
        }
      });
    });
  }

  function openAccountModal() {
    if (!Cloud) {
      toast('Account module unavailable.', 'error');
      return;
    }
    const sess = Cloud.loadSession();
    const cloudConfigured = Cloud.isCloudConfigured();
    const cfg = Cloud.getConfig();
    let authMode = 'signin';

    const renderModalContent = () => {
      const currentSess = Cloud.loadSession();
      const configuredNow = Cloud.isCloudConfigured();
      const cfgNow = Cloud.getConfig();

      const cloudConfigHTML = `
        <details class="cloud-setup-box" ${!configuredNow ? '' : ''}>
          <summary>&#9881;&#65039; Cloud Backup Server Setup (Free Supabase) ${configuredNow ? '· Configured' : '· Not Connected Yet'}</summary>
          <p class="hint" style="margin:8px 0">
            To recover classes after uninstalling the app or on a new phone, connect a free <strong>Supabase</strong> project (instructions in README). Paste your Project URL &amp; Anon Key below (or permanently in <code>js/config.js</code>):
          </p>
          <div class="field" style="margin-bottom:8px">
            <label for="sbUrlInput">Supabase Project URL</label>
            <input class="input" id="sbUrlInput" value="${escapeHTML(cfgNow.url)}" placeholder="https://xxxxx.supabase.co" />
          </div>
          <div class="field" style="margin-bottom:10px">
            <label for="sbKeyInput">Supabase Anon Public Key</label>
            <input class="input" id="sbKeyInput" value="${escapeHTML(cfgNow.anonKey)}" placeholder="eyJhbGciOi..." />
          </div>
          <button type="button" class="btn btn-sm btn-primary" id="saveCloudCfgBtn">Save Cloud Server Settings</button>
        </details>
      `;

      const offlineRecoveryHTML = `
        <div class="cloud-setup-box" style="margin-top:12px">
          <div style="font-weight:600;font-size:13px;margin-bottom:6px">&#128190; Instant File Recovery (Works Even Without Cloud / Internet)</div>
          <p class="hint" style="margin:0 0 8px">Save a backup file before uninstalling, or restore a previously saved <code>.json</code> file anytime:</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-sm" id="accDownloadBackupBtn">&#11015;&#65039; Download Recovery File (.json)</button>
            <label class="btn btn-sm" style="cursor:pointer;margin:0">
              &#128194; Restore from Backup File
              <input type="file" id="accRestoreFileInput" accept=".json,application/json" style="display:none" />
            </label>
          </div>
        </div>
      `;

      if (currentSess) {
        const isCloud = currentSess.mode === 'cloud';
        openModal('Teacher Account & Data Recovery', `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px">
            <div>
              <div style="font-size:16px;font-weight:700">${escapeHTML(currentSess.teacherName || currentSess.identifier)}</div>
              <div class="hint" style="margin:2px 0 0">Email / Phone: <strong>${escapeHTML(currentSess.identifier)}</strong></div>
            </div>
            <span class="cloud-badge ${isCloud ? 'cloud-on' : 'cloud-local'}">
              ${isCloud ? '&#9729;&#65039; Cloud Recovery Active' : '&#128244; Local Profile (Device-Only)'}
            </span>
          </div>

          ${!isCloud ? `
            <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:10px 12px;font-size:12.5px;color:#92400e;margin-bottom:12px">
              <strong>Important:</strong> You are using a Local Profile because Cloud Server is not connected yet. Before uninstalling the app, click <strong>Download Recovery File</strong> below or connect free Supabase Cloud Sync so uninstalling never loses your classes.
            </div>
          ` : `
            <p class="hint" style="margin-bottom:12px">Your classes, attendance, and marks sync under <strong>${escapeHTML(currentSess.identifier)}</strong> whenever you have internet, so reinstalling and signing in restores everything.</p>
          `}

          <div id="accStatusMsg" class="hint" style="color:var(--danger);margin-bottom:8px"></div>

          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
            ${isCloud ? `
              <button class="btn btn-primary" id="accPushCloudBtn">&#9729;&#65039; Save to Cloud Now</button>
              <button class="btn" id="accPullCloudBtn">&#128260; Recover Data from Cloud</button>
            ` : ''}
            <button class="btn btn-ghost" id="accSignOutBtn" style="color:var(--danger)">Sign Out</button>
          </div>

          ${offlineRecoveryHTML}
          ${cloudConfigHTML}
        `, bindSignedInEvents);
        return;
      }

      openModal('Sign In / Create Account for Recovery', `
        <div class="cloud-badge ${configuredNow ? 'cloud-on' : 'cloud-local'}" style="margin-bottom:10px">
          ${configuredNow
            ? '&#9729;&#65039; Cloud Server Connected — Uninstall Recovery Enabled'
            : '&#128244; Cloud Server Not Configured — Creates Local Profile (+ JSON Backup)'}
        </div>
        <p class="hint" style="margin-bottom:12px">
          Sign in with your <strong>Email or Phone Number</strong> so your attendance, marks, and classes can be recovered if you uninstall the app or switch devices.
        </p>

        <div class="auth-tabs">
          <button type="button" class="auth-tab ${authMode === 'signin' ? 'active' : ''}" id="tabSignInBtn">Sign In &amp; Recover</button>
          <button type="button" class="auth-tab ${authMode === 'signup' ? 'active' : ''}" id="tabSignUpBtn">Create Account</button>
        </div>

        <form id="authForm">
          <div class="field" id="authNameWrap" style="margin-bottom:10px;${authMode === 'signup' ? '' : 'display:none'}">
            <label for="authNameInput">Teacher Name</label>
            <input class="input" id="authNameInput" placeholder="e.g. Prof. Sharma" />
          </div>
          <div class="field" style="margin-bottom:10px">
            <label for="authIdInput">Email Address or Phone Number *</label>
            <input class="input" id="authIdInput" placeholder="e.g. teacher@college.edu or 9876543210" required />
          </div>
          <div class="field" style="margin-bottom:12px">
            <label for="authPassInput">Password or 6+ Digit PIN *</label>
            <input class="input" type="password" id="authPassInput" placeholder="Minimum 6 characters" minlength="6" required />
          </div>

          <div id="authErrorMsg" style="color:var(--danger);font-size:12.5px;margin-bottom:10px;min-height:16px"></div>

          <div class="modal-actions" style="justify-content:flex-start">
            <button type="submit" class="btn btn-primary" id="authSubmitBtn">
              ${authMode === 'signup' ? 'Create Account & Save Data' : 'Sign In'}
            </button>
          </div>
        </form>

        <div id="cloudConflictBox" style="display:none;margin-top:12px;padding:12px;background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px"></div>

        ${offlineRecoveryHTML}
        ${cloudConfigHTML}
      `, bindAuthFormEvents);
    };

    const bindCommonEvents = body => {
      body.querySelector('#saveCloudCfgBtn')?.addEventListener('click', () => {
        const url = body.querySelector('#sbUrlInput').value.trim();
        const key = body.querySelector('#sbKeyInput').value.trim();
        Cloud.saveRuntimeConfig(url, key);
        toast(url && key ? 'Cloud Server saved! Sign in or create an account now.' : 'Cloud Server settings cleared.', 'info');
        renderModalContent();
      });

      body.querySelector('#accDownloadBackupBtn')?.addEventListener('click', saveBackupToDevice);
      body.querySelector('#accRestoreFileInput')?.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          applyRecoveredState(parsed, file.name);
          closeModal();
        } catch (err) {
          toast('Could not restore: ' + (err.message || 'Invalid JSON file'), 'error');
        }
      });
    };

    const bindSignedInEvents = body => {
      bindCommonEvents(body);
      const statusEl = body.querySelector('#accStatusMsg');

      body.querySelector('#accPushCloudBtn')?.addEventListener('click', async () => {
        try {
          statusEl.style.color = 'var(--text-muted)';
          statusEl.textContent = 'Uploading backup to cloud...';
          await Cloud.pushToCloud(state);
          statusEl.textContent = '';
          toast('All classes backed up to cloud!', 'success');
        } catch (err) {
          statusEl.style.color = 'var(--danger)';
          statusEl.textContent = err.message || 'Cloud upload failed.';
        }
      });

      body.querySelector('#accPullCloudBtn')?.addEventListener('click', async () => {
        try {
          statusEl.style.color = 'var(--text-muted)';
          statusEl.textContent = 'Checking cloud backup...';
          const res = await Cloud.pullFromCloud();
          if (!res || !res.data || !Array.isArray(res.data.classes) || !res.data.classes.length) {
            statusEl.style.color = 'var(--text-muted)';
            statusEl.textContent = 'No saved classes found in cloud for this account yet.';
            return;
          }
          applyRecoveredState(res.data, 'Cloud Backup');
          closeModal();
        } catch (err) {
          statusEl.style.color = 'var(--danger)';
          statusEl.textContent = err.message || 'Cloud recovery failed.';
        }
      });

      body.querySelector('#accSignOutBtn')?.addEventListener('click', () => {
        Cloud.signOut();
        updateAccountButtonUI();
        toast('Signed out. Local device data kept safe.', 'info');
        renderModalContent();
      });
    };

    const bindAuthFormEvents = body => {
      bindCommonEvents(body);
      body.querySelector('#tabSignInBtn')?.addEventListener('click', () => {
        authMode = 'signin';
        renderModalContent();
      });
      body.querySelector('#tabSignUpBtn')?.addEventListener('click', () => {
        authMode = 'signup';
        renderModalContent();
      });

      body.querySelector('#authForm')?.addEventListener('submit', async e => {
        e.preventDefault();
        const errEl = body.querySelector('#authErrorMsg');
        const submitBtn = body.querySelector('#authSubmitBtn');
        const identifier = body.querySelector('#authIdInput').value.trim();
        const password = body.querySelector('#authPassInput').value;
        const teacherName = body.querySelector('#authNameInput')?.value.trim() || '';

        errEl.textContent = '';
        submitBtn.disabled = true;
        submitBtn.textContent = authMode === 'signup' ? 'Creating account...' : 'Signing in...';

        try {
          const newSess = authMode === 'signup'
            ? await Cloud.signUp(identifier, password, teacherName)
            : await Cloud.signIn(identifier, password);

          updateAccountButtonUI();

          if (newSess.mode === 'cloud') {
            if (authMode === 'signup') {
              if ((state.classes || []).length > 0) {
                await Cloud.pushToCloud(state);
              }
              closeModal();
              toast(`Welcome ${newSess.teacherName}! Cloud backup is active.`, 'success');
              return;
            }

            // Sign-in: check cloud backup for recovery
            const cloudRow = await Cloud.pullFromCloud();
            const cloudClasses = cloudRow?.data?.classes || [];
            const localHasData = Boolean(state.hasUserEdits && (state.classes || []).length);

            if (cloudClasses.length && !localHasData) {
              applyRecoveredState(cloudRow.data, 'Cloud Account');
              closeModal();
              return;
            }

            if (cloudClasses.length && localHasData) {
              const box = body.querySelector('#cloudConflictBox');
              box.style.display = 'block';
              box.innerHTML = `
                <div style="font-weight:700;font-size:13px;margin-bottom:6px">Signed in! Both your Cloud (${cloudClasses.length} classes) and this Device (${state.classes.length} classes) have data.</div>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <button type="button" class="btn btn-primary btn-sm" id="chooseCloudBtn">Recover Cloud Data</button>
                  <button type="button" class="btn btn-sm" id="chooseLocalBtn">Keep Device Data &amp; Sync Up</button>
                </div>
              `;
              box.querySelector('#chooseCloudBtn')?.addEventListener('click', () => {
                applyRecoveredState(cloudRow.data, 'Cloud Account');
                closeModal();
              });
              box.querySelector('#chooseLocalBtn')?.addEventListener('click', async () => {
                await Cloud.pushToCloud(state);
                closeModal();
                toast('Kept device data and updated cloud backup!', 'success');
              });
              submitBtn.disabled = false;
              submitBtn.textContent = 'Signed In';
              return;
            }

            if (localHasData && !cloudClasses.length) {
              await Cloud.pushToCloud(state);
            }
            closeModal();
            toast(`Signed in as ${newSess.identifier}!`, 'success');
          } else {
            closeModal();
            toast(`Signed in locally as ${newSess.identifier}. Connect free Supabase or download a JSON backup for uninstall recovery.`, 'info');
          }
        } catch (err) {
          errEl.textContent = err.message || 'Authentication failed.';
          submitBtn.disabled = false;
          submitBtn.textContent = authMode === 'signup' ? 'Create Account & Save Data' : 'Sign In';
        }
      });
    };

    renderModalContent();
  }

  /* ==================== APP BOOTSTRAP & GLOBAL EVENTS ==================== */
  function renderAll() {
    renderClassSwitchers();
    renderNav();
    renderClassBanner();
    renderMainView();
    if (global.ClassChatbot) global.ClassChatbot.refreshContext();
  }

  function bindGlobalEvents() {
    document.querySelectorAll('.nav-item[data-view], .mobile-nav-item[data-view]').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    els.openSidebarBtn?.addEventListener('click', () => els.sidebar.classList.add('open'));
    els.closeSidebarBtn?.addEventListener('click', () => els.sidebar.classList.remove('open'));
    document.addEventListener('click', e => {
      if (els.sidebar?.classList.contains('open')) {
        if (!els.sidebar.contains(e.target) && !els.openSidebarBtn?.contains(e.target)) {
          els.sidebar.classList.remove('open');
        }
      }
    });
    els.sidebarAddClassBtn?.addEventListener('click', () => openClassModal());
    els.topAddClassBtn?.addEventListener('click', () => openClassModal());
    els.manageClassesBtn?.addEventListener('click', () => openManageClassesModal());
    els.themeToggleBtn?.addEventListener('click', () => toggleTheme());
    els.installAppBtn?.addEventListener('click', () => handleInstallClick());
    els.accountBtn?.addEventListener('click', () => openAccountModal());
    els.sidebarScanBtn?.addEventListener('click', () => openScannerModal('students'));
    els.topScanBtn?.addEventListener('click', () => openScannerModal(state.activeView === 'marks' ? 'marks' : 'students'));
    els.modalCloseBtn?.addEventListener('click', closeModal);
    els.modalBackdrop?.addEventListener('click', e => {
      if (e.target === els.modalBackdrop) closeModal();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !els.modalBackdrop.classList.contains('hidden')) {
        closeModal();
      }
    });
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      deferredInstallPrompt = e;
      updateInstallButtonUI();
    });
    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      updateInstallButtonUI();
      toast('AtTrack installed on your device!', 'success');
    });
    window.addEventListener('online', () => {
      updateNetworkStatus();
      scheduleCloudSync();
    });
    window.addEventListener('offline', updateNetworkStatus);
  }

  async function initApp() {
    bindGlobalEvents();
    updateThemeButtonUI();
    updateNetworkStatus();
    updateInstallButtonUI();
    updateAccountButtonUI();
    if (global.ClassChatbot) {
      global.ClassChatbot.init({
        getState: () => state,
        onDataChanged: () => {
          persist();
          renderAll();
        },
        switchView: v => switchView(v),
        toast
      });
    }
    renderAll();
    if (Motion) {
      Motion.bindInteractiveFeedback();
      Motion.animateAppBoot();
    }

    // Hydrate from IndexedDB if localStorage was cleared or older
    const recovered = await Store.hydrateFromIndexedDB(state);
    if (recovered) {
      state = recovered;
      renderAll();
      toast('Restored your offline data from device storage.', 'info');
    }

    // Auto-recover from Cloud if signed in on a fresh/reinstalled device
    if (Cloud && Cloud.isCloudConfigured() && navigator.onLine !== false) {
      const sess = Cloud.loadSession();
      if (sess && sess.mode === 'cloud' && !state.hasUserEdits && !(state.classes || []).length) {
        try {
          const cloudRow = await Cloud.pullFromCloud();
          if (cloudRow && cloudRow.data && Array.isArray(cloudRow.data.classes) && cloudRow.data.classes.length) {
            applyRecoveredState(cloudRow.data, 'Cloud Account');
          }
        } catch (e) {
          // Non-fatal if offline or token needs refresh on manual sign-in
        }
      }
    }

    // Register Service Worker when served over HTTP/HTTPS for full offline app caching
    if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  initApp();
})(window);
