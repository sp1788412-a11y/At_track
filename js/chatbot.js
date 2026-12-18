(function (global) {
  let rootEl = null;
  let isOpen = false;
  let messages = [];
  let appCallbacks = null;
  let lastSummaryMode = 'both'; // 'both' | 'rolls' | 'names' | 'absent'
  let pendingMarksData = null;

  function escapeHTML(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatStudentList(list, mode) {
    if (!list.length) return 'None';
    if (mode === 'rolls') {
      return list.map(s => s.rollNo || s.name).join(', ');
    }
    if (mode === 'names') {
      return list.map(s => s.name).join(', ');
    }
    return list.map(s => `${s.rollNo ? s.rollNo + ' - ' : ''}${s.name}`).join('\n');
  }

  function buildAttendanceShareText(cls, state, mode = 'both') {
    const Store = global.ClassStore;
    const students = Store.sortStudents(cls.students || []);
    const sessionKey = Store.getSessionKey(state.selectedDate, state.selectedSession);
    const sess = cls.attendance?.[sessionKey];

    const present = [];
    const absent = [];
    const late = [];
    const excused = [];
    const unmarked = [];

    for (const st of students) {
      const status = sess?.records?.[st.id]?.status || '';
      if (status === 'P') present.push(st);
      else if (status === 'A') absent.push(st);
      else if (status === 'L') late.push(st);
      else if (status === 'E') excused.push(st);
      else unmarked.push(st);
    }

    const total = students.length;
    const attendedCount = present.length + late.length;
    const header = [
      `*${cls.name}*${cls.subject ? ' — ' + cls.subject : ''}`,
      `Date: ${state.selectedDate} | Session: ${state.selectedSession}`,
      `Strength: ${attendedCount}/${total} Present (${absent.length} Absent${late.length ? `, ${late.length} Late` : ''}${excused.length ? `, ${excused.length} Excused` : ''})`
    ].join('\n');

    if (mode === 'absent') {
      return [
        header,
        '',
        `*Absent Students (${absent.length}):*`,
        formatStudentList(absent, 'both'),
        late.length ? `\n*Late (${late.length}):*\n${formatStudentList(late, 'both')}` : '',
        excused.length ? `\n*Excused (${excused.length}):*\n${formatStudentList(excused, 'both')}` : ''
      ].filter(Boolean).join('\n');
    }

    const parts = [header];
    if (mode === 'rolls') {
      parts.push('', `*Present Roll Nos (${present.length}):* ${formatStudentList(present, 'rolls')}`);
      if (late.length) parts.push(`*Late Roll Nos (${late.length}):* ${formatStudentList(late, 'rolls')}`);
      parts.push(`*Absent Roll Nos (${absent.length}):* ${formatStudentList(absent, 'rolls')}`);
      if (excused.length) parts.push(`*Excused Roll Nos (${excused.length}):* ${formatStudentList(excused, 'rolls')}`);
    } else if (mode === 'names') {
      parts.push('', `*Present (${present.length}):* ${formatStudentList(present, 'names')}`);
      if (late.length) parts.push(`*Late (${late.length}):* ${formatStudentList(late, 'names')}`);
      parts.push(`*Absent (${absent.length}):* ${formatStudentList(absent, 'names')}`);
      if (excused.length) parts.push(`*Excused (${excused.length}):* ${formatStudentList(excused, 'names')}`);
    } else {
      parts.push('', `*Present (${present.length}):*`, formatStudentList(present, 'both'));
      if (late.length) parts.push('', `*Late (${late.length}):*`, formatStudentList(late, 'both'));
      parts.push('', `*Absent (${absent.length}):*`, formatStudentList(absent, 'both'));
      if (excused.length) parts.push('', `*Excused (${excused.length}):*`, formatStudentList(excused, 'both'));
    }

    if (unmarked.length && unmarked.length < total) {
      parts.push('', `_Unmarked (${unmarked.length}): ${unmarked.map(s => s.rollNo || s.name).join(', ')}_`);
    }

    return parts.join('\n');
  }

  function addMessage(sender, text, options = {}) {
    messages.push({
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sender, // 'bot' | 'user'
      text,
      shareText: options.shareText || '',
      actionButtons: options.actionButtons || []
    });
    renderChatMessages();
    if (isOpen && global.AtTrackMotion) {
      global.AtTrackMotion.animateLatestChatMessage(document.getElementById('cbMessages'));
    }
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {
      // Fallback to execCommand below
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  function postAttendanceSummary(mode = 'both') {
    const state = appCallbacks.getState();
    const cls = global.ClassStore.getActiveClass(state);
    if (!cls) {
      addMessage('bot', 'No class is currently selected. Create or select a class first!');
      return;
    }
    if (!cls.students || !cls.students.length) {
      addMessage('bot', `"${cls.name}" has no students yet. You can send me a CSV/TXT/JSON file or folder of students right here!`);
      return;
    }

    lastSummaryMode = mode;
    const shareText = buildAttendanceShareText(cls, state, mode);
    const labelMap = {
      both: 'Roll No + Name Summary',
      rolls: 'Roll Numbers Only Summary',
      names: 'Names Only Summary',
      absent: 'Absent Students Summary'
    };
    addMessage('bot', `Here is your **${labelMap[mode] || 'Attendance Summary'}** ready to copy or share on WhatsApp:`, {
      shareText
    });
  }

  async function handleFilesUploaded(fileList, sourceLabel = 'files') {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const state = appCallbacks.getState();
    const cls = global.ClassStore.getActiveClass(state);
    if (!cls) {
      addMessage('bot', 'Please create or select a class first before uploading student files.');
      return;
    }

    addMessage('user', `Uploaded ${files.length} ${sourceLabel} to "${cls.name}"`);

    const result = await global.ClassImporter.parseFilesForStudents(files);
    const firstFileName = files[0]?.name ? files[0].name.replace(/\.[^.]+$/, '') : 'Imported Marks';
    const marksList = result.students.filter(s => s.marks !== null && s.marks !== undefined);
    // Default to Roster Only (Roll No + Name) for attendance; offer 1-click marks import if marks exist
    const stats = global.ClassImporter.mergeStudentsAndMarksIntoClass(cls, result.students, {
      updateExisting: true,
      importMarks: false,
      criterionName: firstFileName
    });

    pendingMarksData = marksList.length
      ? { classId: cls.id, students: result.students, criterionName: firstFileName, count: marksList.length }
      : null;

    let queuedImages = 0;
    if (result.imageFiles.length) {
      for (const imgFile of result.imageFiles) {
        try {
          const dataUrl = await global.ClassImporter.blobToDataUrl(imgFile);
          await global.ClassStore.saveOfflineScan({
            id: global.ClassStore.uid('scan'),
            classId: cls.id,
            mode: 'students',
            dataUrl,
            rawText: '',
            createdAt: new Date().toISOString()
          });
          queuedImages++;
        } catch (e) {
          // Ignore image read failure
        }
      }
    }

    if (stats.added > 0 || stats.updated > 0) {
      appCallbacks.onDataChanged();
    }

    const lines = [
      `Processed ${result.processedFiles.length} data file(s) for "${cls.name}" (Roster Only: Roll No & Name):`,
      `• Added ${stats.added} new student(s)`,
      `• Updated ${stats.updated} existing student(s)`
    ];
    if (marksList.length > 0) {
      lines.push(`• Also found ${marksList.length} mark(s) (skipped by default for attendance — tap below to import marks too)`);
    }
    if (queuedImages > 0) {
      lines.push(`• Saved ${queuedImages} image(s) to Offline Scan Queue (open in Reports or Scanner)`);
    }
    if (result.unsupportedFiles.length) {
      lines.push(`• Skipped unsupported file(s): ${result.unsupportedFiles.slice(0, 4).join(', ')}${result.unsupportedFiles.length > 4 ? '...' : ''}`);
      lines.push(`Tip: For Excel spreadsheets, save/export as .csv, .tsv, or .json for instant offline import.`);
    }

    const actionButtons = [{ label: 'View Student List', action: 'view_students' }];
    if (marksList.length > 0) {
      actionButtons.push({ label: `+ Also Import ${marksList.length} Marks`, action: 'import_pending_marks' });
    }

    addMessage('bot', lines.join('\n'), { actionButtons });
  }

  function handleUserCommand(rawInput) {
    const text = String(rawInput || '').trim();
    if (!text) return;

    addMessage('user', text);
    const lower = text.toLowerCase();
    const state = appCallbacks.getState();
    const cls = global.ClassStore.getActiveClass(state);

    if (lower.includes('help') || lower === '?') {
      addMessage('bot', [
        'I work 100% offline! Here is what you can ask or send me:',
        '• "summary" or "whatsapp" — Present & Absent summary ready to share',
        '• "roll only" / "names only" / "absent only" — Switch summary format',
        '• "low attendance" — Students below minimum %',
        '• "marks" — Class marks & top performers',
        '• "add student 115 Kavya Rao" — Quick-add a student',
        '• "mark 103 absent" / "mark 103 present" — Update today\'s attendance',
        '• Use 📎 File or 📁 Folder below to import student lists from files/folders!'
      ].join('\n'));
      return;
    }

    if (!cls) {
      addMessage('bot', 'No class is selected right now. Click "+ Add Class" at the top to create one.');
      return;
    }

    // Add student command: "add student 109 Priya Nair" or "add student Priya Nair"
    const addMatch = text.match(/^add\s+student\s+(.+)$/i);
    if (addMatch) {
      const rest = addMatch[1].trim();
      const parsed = global.ClassScanner.parseStudentLines(rest, (cls.students?.length || 0) + 1);
      if (parsed.length) {
        const res = global.ClassImporter.mergeStudentsIntoClass(cls, parsed, true);
        appCallbacks.onDataChanged();
        addMessage('bot', `Done! Added ${res.added} / updated ${res.updated} student (${parsed[0].rollNo} · ${parsed[0].name}) in "${cls.name}".`);
      } else {
        addMessage('bot', 'Could not parse student name. Try: add student 110 Meera Rao');
      }
      return;
    }

    // Quick mark command: "mark 103 absent" or "mark Aarav present"
    const markMatch = text.match(/^mark\s+(.+?)\s+(present|absent|late|excused|p|a|l|e)$/i);
    if (markMatch) {
      const query = markMatch[1].trim().toLowerCase();
      const statusToken = markMatch[2].toLowerCase();
      const statusMap = { present: 'P', p: 'P', absent: 'A', a: 'A', late: 'L', l: 'L', excused: 'E', e: 'E' };
      const code = statusMap[statusToken];

      const st = (cls.students || []).find(s =>
        String(s.rollNo || '').toLowerCase() === query ||
        String(s.name || '').toLowerCase().includes(query)
      );
      if (!st) {
        addMessage('bot', `Could not find student "${markMatch[1]}" in ${cls.name}.`);
        return;
      }

      const key = global.ClassStore.getSessionKey(state.selectedDate, state.selectedSession);
      if (!cls.attendance) cls.attendance = {};
      if (!cls.attendance[key]) {
        cls.attendance[key] = { date: state.selectedDate, session: state.selectedSession, records: {} };
      }
      const prevNote = cls.attendance[key].records[st.id]?.note || '';
      cls.attendance[key].records[st.id] = { status: code, note: prevNote };
      appCallbacks.onDataChanged();
      addMessage('bot', `Marked ${st.rollNo ? st.rollNo + ' · ' : ''}${st.name} as ${code} for ${state.selectedDate} (${state.selectedSession}). Want the updated summary?`, {
        actionButtons: [{ label: 'Generate Updated Summary', action: 'gen_summary' }]
      });
      return;
    }

    if (lower.includes('roll')) {
      postAttendanceSummary('rolls');
      return;
    }
    if (lower.includes('name')) {
      postAttendanceSummary('names');
      return;
    }
    if (lower.includes('absent')) {
      postAttendanceSummary('absent');
      return;
    }
    if (lower.includes('summary') || lower.includes('whatsapp') || lower.includes('share') || lower.includes('present') || lower.includes('attendance')) {
      if (lower.includes('low') || lower.includes('short') || lower.includes('defaulter')) {
        // Handle low attendance below
      } else {
        postAttendanceSummary('both');
        return;
      }
    }

    if (lower.includes('low') || lower.includes('short') || lower.includes('defaulter')) {
      const minReq = cls.minAttendancePct ?? 75;
      const lowList = global.ClassStore.sortStudents(cls.students || [])
        .map(st => ({ st, att: global.ClassStore.getStudentAttendanceStats(cls, st.id) }))
        .filter(x => x.att.percentage !== null && x.att.percentage < minReq);

      if (!lowList.length) {
        addMessage('bot', `Great news! No students in "${cls.name}" are below ${minReq}% attendance.`);
      } else {
        const shareText = [
          `*${cls.name} — Low Attendance Alert (<${minReq}%)*`,
          ...lowList.map(x => `• ${x.st.rollNo ? x.st.rollNo + ' - ' : ''}${x.st.name}: ${x.att.percentage}%`)
        ].join('\n');
        addMessage('bot', `Found ${lowList.length} student(s) below ${minReq}% attendance:`, { shareText });
      }
      return;
    }

    if (lower.includes('mark') || lower.includes('score') || lower.includes('grade') || lower.includes('top')) {
      const ranked = (cls.students || [])
        .map(st => ({ st, mk: global.ClassStore.getStudentMarksSummary(cls, st.id) }))
        .filter(x => x.mk.finalPct !== null)
        .sort((a, b) => b.mk.finalPct - a.mk.finalPct);

      if (!ranked.length) {
        addMessage('bot', `No marks have been entered yet for "${cls.name}".`);
      } else {
        const shareText = [
          `*${cls.name} — Marks Summary*`,
          ...ranked.map((x, idx) => `${idx + 1}. ${x.st.rollNo ? x.st.rollNo + ' - ' : ''}${x.st.name}: ${x.mk.finalPct}% (${x.mk.grade})`)
        ].join('\n');
        addMessage('bot', `Marks summary for ${ranked.length} student(s):`, { shareText });
      }
      return;
    }

    if (lower.includes('class')) {
      const list = state.classes.map(c => `• ${c.name} (${(c.students || []).length} students)`).join('\n');
      addMessage('bot', `Your classes (${state.classes.length}):\n${list}`);
      return;
    }

    addMessage('bot', 'I didn\'t catch that — tap one of the quick buttons below ("Summary", "Roll Nos Only", "Absent Only", "Low Attendance") or attach a student file/folder using 📎 or 📁!');
  }

  function renderChatMessages() {
    const box = document.getElementById('cbMessages');
    if (!box) return;

    box.innerHTML = messages.map(m => {
      const isBot = m.sender === 'bot';
      return `
        <div class="cb-msg ${isBot ? 'cb-bot' : 'cb-user'}">
          <div class="cb-bubble">
            <div class="cb-text">${escapeHTML(m.text).replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')}</div>
            ${m.shareText ? `
              <div class="cb-share-box">
                <pre class="cb-share-pre">${escapeHTML(m.shareText)}</pre>
                <div class="cb-share-actions">
                  <button type="button" class="btn btn-primary btn-sm" data-cb-copy="${escapeHTML(m.id)}">&#128203; Copy</button>
                  <button type="button" class="btn btn-accent btn-sm" data-cb-wa="${escapeHTML(m.id)}">WhatsApp</button>
                  <button type="button" class="btn btn-sm" data-cb-share="${escapeHTML(m.id)}">Share</button>
                </div>
              </div>
            ` : ''}
            ${m.actionButtons && m.actionButtons.length ? `
              <div class="cb-share-actions" style="margin-top:8px">
                ${m.actionButtons.map(ab => `<button type="button" class="btn btn-sm" data-cb-action="${escapeHTML(ab.action)}">${escapeHTML(ab.label)}</button>`).join('')}
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    box.querySelectorAll('[data-cb-copy]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const msg = messages.find(x => x.id === btn.dataset.cbCopy);
        if (!msg) return;
        const ok = await copyText(msg.shareText);
        if (ok) {
          btn.textContent = 'Copied!';
          appCallbacks.toast('Message copied! Ready to paste in WhatsApp.', 'success');
          setTimeout(() => { btn.innerHTML = '&#128203; Copy'; }, 1800);
        } else {
          const pre = btn.closest('.cb-share-box')?.querySelector('.cb-share-pre');
          if (pre) {
            const range = document.createRange();
            range.selectNodeContents(pre);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
          }
          appCallbacks.toast('Summary selected — press Ctrl+C to copy!', 'info');
        }
      });
    });

    box.querySelectorAll('[data-cb-wa]').forEach(btn => {
      btn.addEventListener('click', () => {
        const msg = messages.find(x => x.id === btn.dataset.cbWa);
        if (!msg) return;
        const url = `https://wa.me/?text=${encodeURIComponent(msg.shareText)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      });
    });

    box.querySelectorAll('[data-cb-share]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const msg = messages.find(x => x.id === btn.dataset.cbShare);
        if (!msg) return;
        if (navigator.share) {
          try {
            await navigator.share({ title: 'Attendance Summary', text: msg.shareText });
            return;
          } catch (e) {
            if (e && e.name === 'AbortError') return;
          }
        }
        await copyText(msg.shareText);
        appCallbacks.toast('Copied to clipboard for sharing!', 'info');
      });
    });

    box.querySelectorAll('[data-cb-action]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.cbAction === 'view_students') appCallbacks.switchView('students');
        if (btn.dataset.cbAction === 'gen_summary') postAttendanceSummary(lastSummaryMode);
        if (btn.dataset.cbAction === 'import_pending_marks' && pendingMarksData) {
          const state = appCallbacks.getState();
          const targetCls = state.classes.find(c => c.id === pendingMarksData.classId);
          if (targetCls) {
            const res = global.ClassImporter.mergeStudentsAndMarksIntoClass(targetCls, pendingMarksData.students, {
              updateExisting: true,
              importMarks: true,
              criterionName: pendingMarksData.criterionName
            });
            appCallbacks.onDataChanged();
            addMessage('bot', `Imported ${res.marksSaved} mark(s) into criterion "${pendingMarksData.criterionName}"!`, {
              actionButtons: [{ label: 'Open Marks & Criteria', action: 'view_marks' }]
            });
            pendingMarksData = null;
          }
        }
        if (btn.dataset.cbAction === 'view_marks') appCallbacks.switchView('marks');
      });
    });

    box.scrollTop = box.scrollHeight;
  }

  function refreshContext() {
    const subEl = document.getElementById('cbSubtitle');
    if (!subEl || !appCallbacks) return;
    const state = appCallbacks.getState();
    const cls = global.ClassStore.getActiveClass(state);
    subEl.textContent = cls
      ? `${cls.name} · ${state.selectedDate} (${state.selectedSession})`
      : 'No class selected';
  }

  function setOpen(open) {
    isOpen = open;
    const drawer = document.getElementById('cbDrawer');
    const launcher = document.getElementById('cbLauncher');
    if (open) {
      refreshContext();
      renderChatMessages();
    }
    if (global.AtTrackMotion) {
      if (open) global.AtTrackMotion.animateChatbotOpen(drawer, launcher);
      else global.AtTrackMotion.animateChatbotClose(drawer, launcher);
    } else {
      if (drawer) drawer.classList.toggle('hidden', !open);
      if (launcher) launcher.classList.toggle('hidden', open);
    }
  }

  function openWithSummary(mode = 'both') {
    setOpen(true);
    postAttendanceSummary(mode);
  }

  function init(callbacks) {
    appCallbacks = callbacks;
    if (rootEl) return;

    rootEl = document.createElement('div');
    rootEl.className = 'cb-root no-print';
    rootEl.innerHTML = `
      <button type="button" class="cb-launcher" id="cbLauncher" title="Open AtTrack Assistant">
        <span>&#128172;</span>
        <span>Assistant</span>
      </button>

      <section class="cb-drawer hidden" id="cbDrawer" aria-label="Teacher Assistant Chatbot">
        <header class="cb-header">
          <div>
            <div class="cb-title">AtTrack Assistant</div>
            <div class="cb-subtitle" id="cbSubtitle">Ready offline</div>
          </div>
          <button type="button" class="icon-btn" id="cbCloseBtn" aria-label="Close assistant" style="background:rgba(255,255,255,0.14);border-color:transparent;color:#fff">&times;</button>
        </header>

        <div class="cb-quick-chips">
          <button type="button" class="cb-chip" data-cb-quick="summary">Summary</button>
          <button type="button" class="cb-chip" data-cb-quick="rolls">Roll Nos Only</button>
          <button type="button" class="cb-chip" data-cb-quick="absent">Absent Only</button>
          <button type="button" class="cb-chip" data-cb-quick="low">Low Att %</button>
          <button type="button" class="cb-chip" data-cb-quick="marks">Marks</button>
        </div>

        <div class="cb-messages" id="cbMessages"></div>

        <div class="cb-drop-hint hidden" id="cbDropHint">Drop student files or folders here to import</div>

        <form class="cb-input-bar" id="cbForm">
          <label class="icon-btn" title="Send any student file (PDF, Word, Excel, Image, CSV, TXT, etc.)" style="cursor:pointer;flex-shrink:0;font-size:15px">
            &#128206;
            <input type="file" id="cbFileInput" name="cbFileInput" multiple class="hidden" />
          </label>
          <label class="icon-btn" title="Upload a folder of student files" style="cursor:pointer;flex-shrink:0;font-size:15px">
            &#128193;
            <input type="file" id="cbFolderInput" name="cbFolderInput" webkitdirectory directory multiple class="hidden" />
          </label>
          <input type="text" id="cbTextInput" name="cbTextInput" aria-label="Message assistant" class="input" placeholder="Ask for summary, mark roll, or upload file..." style="flex:1;min-width:0" />
          <button type="submit" class="btn btn-primary btn-sm">Send</button>
        </form>
      </section>
    `;
    document.body.appendChild(rootEl);

    messages = [
      {
        id: 'msg_welcome',
        sender: 'bot',
        text: 'Hi! Tap "Summary" anytime after taking attendance to copy & share Present/Absent lists on WhatsApp.\n\nYou can also send a student file (📎) or folder (📁) here to import student details offline!',
        shareText: '',
        actionButtons: []
      }
    ];

    document.getElementById('cbLauncher').addEventListener('click', () => setOpen(true));
    document.getElementById('cbCloseBtn').addEventListener('click', () => setOpen(false));

    rootEl.querySelectorAll('[data-cb-quick]').forEach(btn => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.cbQuick;
        if (q === 'summary') postAttendanceSummary('both');
        else if (q === 'rolls') postAttendanceSummary('rolls');
        else if (q === 'absent') postAttendanceSummary('absent');
        else if (q === 'low') handleUserCommand('low attendance');
        else if (q === 'marks') handleUserCommand('marks summary');
      });
    });

    document.getElementById('cbForm').addEventListener('submit', e => {
      e.preventDefault();
      const inp = document.getElementById('cbTextInput');
      const val = inp.value;
      inp.value = '';
      handleUserCommand(val);
    });

    document.getElementById('cbFileInput').addEventListener('change', async e => {
      if (e.target.files?.length) {
        await handleFilesUploaded(e.target.files, 'file(s)');
        e.target.value = '';
      }
    });

    document.getElementById('cbFolderInput').addEventListener('change', async e => {
      if (e.target.files?.length) {
        await handleFilesUploaded(e.target.files, 'folder file(s)');
        e.target.value = '';
      }
    });

    // Drag and drop files into chat drawer
    const drawer = document.getElementById('cbDrawer');
    const dropHint = document.getElementById('cbDropHint');
    drawer.addEventListener('dragover', e => {
      e.preventDefault();
      dropHint.classList.remove('hidden');
    });
    drawer.addEventListener('dragleave', () => dropHint.classList.add('hidden'));
    drawer.addEventListener('drop', async e => {
      e.preventDefault();
      dropHint.classList.add('hidden');
      if (e.dataTransfer?.files?.length) {
        await handleFilesUploaded(e.dataTransfer.files, 'dropped file(s)');
      }
    });

    refreshContext();
  }

  global.ClassChatbot = {
    init,
    setOpen,
    openWithSummary,
    postAttendanceSummary,
    refreshContext
  };
})(window);
