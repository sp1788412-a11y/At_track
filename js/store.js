(function (global) {
  const STORAGE_KEY = 'classpulse_v1_data';
  const IDB_NAME = 'ClassPulseDB';
  const IDB_VERSION = 1;
  const STORE_APP_STATE = 'appState';
  const STORE_OFFLINE_SCANS = 'offlineScans';

  const CLASS_COLORS = [
    '#4f46e5', '#0d9488', '#2563eb', '#db2777',
    '#d97706', '#7c3aed', '#059669', '#dc2626'
  ];

  const INSTITUTION_TYPES = [
    'School',
    'College / University',
    'Coaching / Tuition',
    'Workshop / Training',
    'Music / Sports / Arts',
    'Custom'
  ];

  let dbPromise = null;
  let isPersistedStorage = false;

  function uid(prefix = 'id') {
    return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function shiftDateISO(daysDelta) {
    const d = new Date();
    d.setDate(d.getDate() + daysDelta);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function openDB() {
    if (dbPromise) return dbPromise;
    if (!global.indexedDB) {
      dbPromise = Promise.resolve(null);
      return dbPromise;
    }
    dbPromise = new Promise(resolve => {
      try {
        const req = global.indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = e => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_APP_STATE)) {
            db.createObjectStore(STORE_APP_STATE, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_OFFLINE_SCANS)) {
            const scanStore = db.createObjectStore(STORE_OFFLINE_SCANS, { keyPath: 'id' });
            scanStore.createIndex('classId', 'classId', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (err) {
        console.warn('IndexedDB unavailable:', err);
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persisted) {
        isPersistedStorage = await navigator.storage.persisted();
        if (!isPersistedStorage && navigator.storage.persist) {
          isPersistedStorage = await navigator.storage.persist();
        }
      }
    } catch (e) {
      // Ignore if unsupported
    }
    return isPersistedStorage;
  }

  async function saveStateToIDB(state) {
    const db = await openDB();
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_APP_STATE, 'readwrite');
        tx.objectStore(STORE_APP_STATE).put({ id: 'primary', data: state, updatedAt: Date.now() });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  async function loadStateFromIDB() {
    const db = await openDB();
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_APP_STATE, 'readonly');
        const req = tx.objectStore(STORE_APP_STATE).get('primary');
        req.onsuccess = () => resolve(req.result ? req.result.data : null);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  }

  async function saveOfflineScan(scanItem) {
    const db = await openDB();
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_OFFLINE_SCANS, 'readwrite');
        tx.objectStore(STORE_OFFLINE_SCANS).put(scanItem);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  async function listOfflineScans(classId = null) {
    const db = await openDB();
    if (!db) return [];
    return new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_OFFLINE_SCANS, 'readonly');
        const store = tx.objectStore(STORE_OFFLINE_SCANS);
        const req = store.getAll();
        req.onsuccess = () => {
          let items = req.result || [];
          if (classId) items = items.filter(x => x.classId === classId);
          items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          resolve(items);
        };
        req.onerror = () => resolve([]);
      } catch (e) {
        resolve([]);
      }
    });
  }

  async function deleteOfflineScan(id) {
    const db = await openDB();
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_OFFLINE_SCANS, 'readwrite');
        tx.objectStore(STORE_OFFLINE_SCANS).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  async function getOfflineStorageInfo(state) {
    const db = await openDB();
    const scans = await listOfflineScans();
    let estimate = null;
    try {
      if (navigator.storage && navigator.storage.estimate) {
        estimate = await navigator.storage.estimate();
      }
    } catch (e) {
      // Ignore
    }
    const totalStudents = (state.classes || []).reduce((sum, c) => sum + (c.students || []).length, 0);
    const totalSessions = (state.classes || []).reduce((sum, c) => sum + Object.keys(c.attendance || {}).length, 0);
    return {
      indexedDbActive: Boolean(db),
      persisted: isPersistedStorage,
      queuedScansCount: scans.length,
      classCount: (state.classes || []).length,
      totalStudents,
      totalSessions,
      usageBytes: estimate?.usage ?? null,
      quotaBytes: estimate?.quota ?? null
    };
  }

  function createSeedState() {
    const d0 = todayISO();
    const d1 = shiftDateISO(-1);
    const d2 = shiftDateISO(-2);

    const cls1 = {
      id: 'cls_school_10a',
      name: 'Grade 10 - Section A',
      subject: 'Mathematics & Science',
      section: 'Room 204',
      institutionType: 'School',
      strength: 8,
      minAttendancePct: 75,
      attendanceWeightPct: 10,
      color: '#4f46e5',
      schedule: 'Mon-Fri · 9:00 AM',
      notes: 'Board exam preparation batch',
      students: [
        { id: 'st_1', rollNo: '101', name: 'Aarav Sharma', contact: '9876543210', tag: 'Regular', notes: '' },
        { id: 'st_2', rollNo: '102', name: 'Diya Patel', contact: '9876543211', tag: 'Monitor', notes: '' },
        { id: 'st_3', rollNo: '103', name: 'Rohan Verma', contact: '9876543212', tag: 'Regular', notes: '' },
        { id: 'st_4', rollNo: '104', name: 'Meera Nair', contact: '9876543213', tag: 'Regular', notes: '' },
        { id: 'st_5', rollNo: '105', name: 'Kabir Khan', contact: '9876543214', tag: 'Sports', notes: 'Afternoon practice' },
        { id: 'st_6', rollNo: '106', name: 'Ananya Gupta', contact: '9876543215', tag: 'Regular', notes: '' }
      ],
      criteria: [
        { id: 'cr_q1', name: 'Unit Quiz 1', type: 'numeric', maxScore: 20, weightPct: 20, category: 'Exam' },
        { id: 'cr_mid', name: 'Midterm Exam', type: 'numeric', maxScore: 100, weightPct: 50, category: 'Exam' },
        { id: 'cr_hw', name: 'Assignments & Notebook', type: 'numeric', maxScore: 20, weightPct: 20, category: 'Coursework' }
      ],
      attendance: {
        [d2 + '::Morning']: {
          date: d2,
          session: 'Morning',
          records: {
            st_1: { status: 'P', note: '' },
            st_2: { status: 'P', note: '' },
            st_3: { status: 'A', note: 'Fever' },
            st_4: { status: 'P', note: '' },
            st_5: { status: 'L', note: 'Bus delay' },
            st_6: { status: 'P', note: '' }
          }
        },
        [d1 + '::Morning']: {
          date: d1,
          session: 'Morning',
          records: {
            st_1: { status: 'P', note: '' },
            st_2: { status: 'P', note: '' },
            st_3: { status: 'A', note: '' },
            st_4: { status: 'P', note: '' },
            st_5: { status: 'P', note: '' },
            st_6: { status: 'P', note: '' }
          }
        },
        [d0 + '::Morning']: {
          date: d0,
          session: 'Morning',
          records: {
            st_1: { status: 'P', note: '' },
            st_2: { status: 'P', note: '' },
            st_3: { status: 'P', note: '' },
            st_4: { status: 'P', note: '' },
            st_5: { status: 'P', note: '' },
            st_6: { status: 'E', note: 'Olympiad' }
          }
        }
      },
      marks: {
        'st_1::cr_q1': { value: 18, note: '' },
        'st_1::cr_mid': { value: 86, note: '' },
        'st_1::cr_hw': { value: 19, note: '' },
        'st_2::cr_q1': { value: 19, note: '' },
        'st_2::cr_mid': { value: 94, note: '' },
        'st_2::cr_hw': { value: 20, note: '' },
        'st_3::cr_q1': { value: 11, note: 'Needs revision' },
        'st_3::cr_mid': { value: 58, note: '' },
        'st_3::cr_hw': { value: 14, note: '' },
        'st_4::cr_q1': { value: 16, note: '' },
        'st_4::cr_mid': { value: 78, note: '' },
        'st_4::cr_hw': { value: 18, note: '' },
        'st_5::cr_q1': { value: 14, note: '' },
        'st_5::cr_mid': { value: 72, note: '' },
        'st_5::cr_hw': { value: 15, note: '' },
        'st_6::cr_q1': { value: 17, note: '' },
        'st_6::cr_mid': { value: 84, note: '' },
        'st_6::cr_hw': { value: 19, note: '' }
      }
    };

    const cls2 = {
      id: 'cls_college_cs301',
      name: 'B.Tech CS-301',
      subject: 'Data Structures & Algorithms',
      section: 'Lab Batch B',
      institutionType: 'College / University',
      strength: 5,
      minAttendancePct: 75,
      attendanceWeightPct: 5,
      color: '#0d9488',
      schedule: 'Tue, Thu · 11:00 AM',
      notes: 'Includes practical viva & lab evaluation',
      students: [
        { id: 'cs_1', rollNo: '23CS01', name: 'Ishaan Mehta', contact: 'ishaan@univ.edu', tag: 'Lab Group 1', notes: '' },
        { id: 'cs_2', rollNo: '23CS02', name: 'Priya Nair', contact: 'priya@univ.edu', tag: 'Lab Group 1', notes: '' },
        { id: 'cs_3', rollNo: '23CS03', name: 'Siddharth Rao', contact: 'sid@univ.edu', tag: 'Lab Group 2', notes: '' },
        { id: 'cs_4', rollNo: '23CS04', name: 'Neha Kulkarni', contact: 'neha@univ.edu', tag: 'Lab Group 2', notes: '' }
      ],
      criteria: [
        { id: 'cr_lab', name: 'Lab Practical', type: 'numeric', maxScore: 30, weightPct: 30, category: 'Lab' },
        { id: 'cr_viva', name: 'Oral Viva', type: 'numeric', maxScore: 20, weightPct: 20, category: 'Practical' },
        { id: 'cr_end', name: 'Semester Exam', type: 'numeric', maxScore: 100, weightPct: 45, category: 'Exam' }
      ],
      attendance: {
        [d1 + '::Lecture 1']: {
          date: d1,
          session: 'Lecture 1',
          records: {
            cs_1: { status: 'P', note: '' },
            cs_2: { status: 'P', note: '' },
            cs_3: { status: 'A', note: '' },
            cs_4: { status: 'P', note: '' }
          }
        }
      },
      marks: {
        'cs_1::cr_lab': { value: 27, note: '' },
        'cs_1::cr_viva': { value: 18, note: '' },
        'cs_1::cr_end': { value: 88, note: '' },
        'cs_2::cr_lab': { value: 29, note: '' },
        'cs_2::cr_viva': { value: 19, note: '' },
        'cs_2::cr_end': { value: 92, note: '' }
      }
    };

    const cls3 = {
      id: 'cls_coaching_eve',
      name: 'Evening Skill Batch',
      subject: 'Communication & Aptitude',
      section: 'Batch 2',
      institutionType: 'Coaching / Tuition',
      strength: 4,
      minAttendancePct: 80,
      attendanceWeightPct: 0,
      color: '#d97706',
      schedule: 'Sat, Sun · 5:30 PM',
      notes: 'Tracks participation and mock test readiness',
      students: [
        { id: 'ev_1', rollNo: 'B01', name: 'Vikram Joshi', contact: '', tag: 'Weekday', notes: '' },
        { id: 'ev_2', rollNo: 'B02', name: 'Sanya Malhotra', contact: '', tag: 'Weekday', notes: '' },
        { id: 'ev_3', rollNo: 'B03', name: 'Devika Iyer', contact: '', tag: 'Weekend', notes: '' }
      ],
      criteria: [
        { id: 'cr_mock', name: 'Mock Test', type: 'numeric', maxScore: 50, weightPct: 60, category: 'Test' },
        { id: 'cr_part', name: 'Participation', type: 'numeric', maxScore: 10, weightPct: 40, category: 'Criteria' }
      ],
      attendance: {},
      marks: {}
    };

    return {
      version: 1,
      activeClassId: cls1.id,
      activeView: 'overview',
      selectedDate: d0,
      selectedSession: 'Morning',
      lastSavedAt: new Date().toISOString(),
      isDemo: true,
      classes: [cls1, cls2, cls3]
    };
  }

  function createEmptyState() {
    return {
      version: 1,
      activeClassId: null,
      activeView: 'overview',
      selectedDate: todayISO(),
      selectedSession: 'Morning',
      lastSavedAt: new Date().toISOString(),
      isDemo: false,
      classes: []
    };
  }

  function normalizeState(parsed) {
    if (!parsed || !Array.isArray(parsed.classes)) return null;
    if (!parsed.activeClassId && parsed.classes.length) {
      parsed.activeClassId = parsed.classes[0].id;
    }
    if (!parsed.selectedDate) parsed.selectedDate = todayISO();
    if (!parsed.selectedSession) parsed.selectedSession = 'Morning';
    return parsed;
  }

  function isStaleAutoDemo(parsed) {
    return Boolean(parsed && parsed.isDemo && !parsed.hasUserEdits && !parsed.explicitDemo);
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const empty = createEmptyState();
        saveState(empty);
        return empty;
      }
      const parsed = normalizeState(JSON.parse(raw));
      if (!parsed || isStaleAutoDemo(parsed)) {
        const empty = createEmptyState();
        saveState(empty);
        return empty;
      }
      return parsed;
    } catch (e) {
      console.error('Failed to load state from localStorage:', e);
      return createEmptyState();
    }
  }

  async function hydrateFromIndexedDB(currentState) {
    await requestPersistentStorage();
    const idbState = normalizeState(await loadStateFromIDB());
    const hasLocal = Boolean(localStorage.getItem(STORAGE_KEY));

    if (idbState && !isStaleAutoDemo(idbState)) {
      const idbTime = new Date(idbState.lastSavedAt || 0).getTime();
      const curTime = new Date(currentState?.lastSavedAt || 0).getTime();
      const currentIsBlank = !currentState?.classes?.length && !currentState?.hasUserEdits;
      if (!hasLocal || (currentIsBlank && idbState.classes.length > 0) || idbTime > curTime + 500) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(idbState));
        } catch (e) {
          // Ignore quota error on localStorage
        }
        return idbState;
      }
    }

    await saveStateToIDB(currentState);
    return null;
  }

  function saveState(state) {
    state.lastSavedAt = new Date().toISOString();
    let lsOk = true;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      lsOk = false;
      console.warn('localStorage write warning (falling back to IndexedDB):', e);
    }
    saveStateToIDB(state);
    return lsOk || Boolean(global.indexedDB);
  }

  function getActiveClass(state) {
    return state.classes.find(c => c.id === state.activeClassId) || state.classes[0] || null;
  }

  function getSessionKey(date, session) {
    return date + '::' + (session || 'Morning').trim();
  }

  function getStudentAttendanceStats(cls, studentId) {
    const sessions = Object.values(cls.attendance || {});
    let present = 0;
    let absent = 0;
    let late = 0;
    let excused = 0;
    let markedSessions = 0;

    for (const sess of sessions) {
      const rec = sess.records && sess.records[studentId];
      if (!rec || !rec.status) continue;
      markedSessions++;
      if (rec.status === 'P') present++;
      else if (rec.status === 'A') absent++;
      else if (rec.status === 'L') late++;
      else if (rec.status === 'E') excused++;
    }

    const countable = present + absent + late;
    let percentage = null;
    if (countable > 0) {
      percentage = Math.round(((present + late) / countable) * 100);
    } else if (markedSessions > 0 && excused === markedSessions) {
      percentage = 100;
    }

    return {
      present,
      absent,
      late,
      excused,
      markedSessions,
      percentage
    };
  }

  function getClassAttendanceOverview(cls) {
    const students = cls.students || [];
    const sessions = Object.values(cls.attendance || {});
    let totalPctSum = 0;
    let totalPctCount = 0;
    let atRiskCount = 0;
    const minReq = Number(cls.minAttendancePct ?? 75);

    for (const st of students) {
      const stStats = getStudentAttendanceStats(cls, st.id);
      if (stStats.percentage !== null) {
        totalPctSum += stStats.percentage;
        totalPctCount++;
        if (stStats.percentage < minReq) atRiskCount++;
      }
    }

    return {
      sessionCount: sessions.length,
      averagePct: totalPctCount > 0 ? Math.round(totalPctSum / totalPctCount) : null,
      atRiskCount
    };
  }

  function computeGrade(pct) {
    if (pct === null || Number.isNaN(pct)) return '—';
    if (pct >= 90) return 'A+';
    if (pct >= 80) return 'A';
    if (pct >= 70) return 'B+';
    if (pct >= 60) return 'B';
    if (pct >= 50) return 'C';
    if (pct >= 40) return 'D';
    return 'F';
  }

  function getStudentMarksSummary(cls, studentId) {
    const criteria = cls.criteria || [];
    const marks = cls.marks || {};
    let weightedAchieved = 0;
    let totalWeightUsed = 0;
    let rawScoreSum = 0;
    let rawMaxSum = 0;

    for (const cr of criteria) {
      if (cr.type !== 'numeric') continue;
      const entry = marks[studentId + '::' + cr.id];
      if (!entry || entry.value === '' || entry.value === null || entry.value === undefined) continue;
      const val = Number(entry.value);
      const max = Number(cr.maxScore) || 100;
      const weight = Number(cr.weightPct) || 0;
      if (Number.isNaN(val)) continue;

      rawScoreSum += val;
      rawMaxSum += max;

      if (weight > 0) {
        weightedAchieved += (val / max) * weight;
        totalWeightUsed += weight;
      }
    }

    const attWeight = Number(cls.attendanceWeightPct) || 0;
    if (attWeight > 0) {
      const att = getStudentAttendanceStats(cls, studentId);
      if (att.percentage !== null) {
        weightedAchieved += (att.percentage / 100) * attWeight;
        totalWeightUsed += attWeight;
      }
    }

    let finalPct = null;
    if (totalWeightUsed > 0) {
      finalPct = Math.round((weightedAchieved / totalWeightUsed) * 100);
    } else if (rawMaxSum > 0) {
      finalPct = Math.round((rawScoreSum / rawMaxSum) * 100);
    }

    return {
      finalPct,
      grade: computeGrade(finalPct),
      rawScoreSum: Math.round(rawScoreSum * 100) / 100,
      rawMaxSum
    };
  }

  function sortStudents(students) {
    return [...students].sort((a, b) => {
      const ra = String(a.rollNo || '').trim();
      const rb = String(b.rollNo || '').trim();
      const na = Number(ra);
      const nb = Number(rb);
      if (!Number.isNaN(na) && !Number.isNaN(nb) && ra !== '' && rb !== '') {
        return na - nb;
      }
      if (ra && rb && ra !== rb) return ra.localeCompare(rb, undefined, { numeric: true });
      return (a.name || '').localeCompare(b.name || '');
    });
  }

  function escapeCSV(val) {
    const s = String(val ?? '');
    if (/[",\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function buildClassReportCSV(cls) {
    const students = sortStudents(cls.students || []);
    const criteria = cls.criteria || [];
    const headers = [
      'Roll No',
      'Student Name',
      'Tag/Group',
      'Contact',
      'Present',
      'Absent',
      'Late',
      'Excused',
      'Attendance %',
      ...criteria.map(c => c.name + ' (' + (c.type === 'numeric' ? 'Max ' + c.maxScore : c.type) + ')'),
      'Overall %',
      'Grade'
    ];

    const rows = [headers.map(escapeCSV).join(',')];

    for (const st of students) {
      const att = getStudentAttendanceStats(cls, st.id);
      const mk = getStudentMarksSummary(cls, st.id);
      const markCells = criteria.map(c => {
        const entry = (cls.marks || {})[st.id + '::' + c.id];
        return entry && entry.value !== undefined && entry.value !== null ? entry.value : '';
      });

      const row = [
        st.rollNo,
        st.name,
        st.tag,
        st.contact,
        att.present,
        att.absent,
        att.late,
        att.excused,
        att.percentage === null ? '' : att.percentage + '%',
        ...markCells,
        mk.finalPct === null ? '' : mk.finalPct + '%',
        mk.grade
      ];
      rows.push(row.map(escapeCSV).join(','));
    }

    return rows.join('\n');
  }

  function buildAttendanceRegisterCSV(cls) {
    const students = sortStudents(cls.students || []);
    const sessionKeys = Object.keys(cls.attendance || {}).sort();
    const headers = ['Roll No', 'Student Name', ...sessionKeys, 'Attendance %'];
    const rows = [headers.map(escapeCSV).join(',')];

    for (const st of students) {
      const att = getStudentAttendanceStats(cls, st.id);
      const cells = sessionKeys.map(k => {
        const rec = cls.attendance[k]?.records?.[st.id];
        return rec ? rec.status : '';
      });
      rows.push([
        st.rollNo,
        st.name,
        ...cells,
        att.percentage === null ? '' : att.percentage + '%'
      ].map(escapeCSV).join(','));
    }
    return rows.join('\n');
  }

  function buildMarksCSV(cls) {
    const students = sortStudents(cls.students || []);
    const criteria = cls.criteria || [];
    const headers = [
      'Roll No',
      'Student Name',
      ...criteria.map(c => c.name + ' (' + (c.type === 'numeric' ? 'Max ' + c.maxScore : c.type) + ')'),
      'Final %',
      'Grade'
    ];
    const rows = [headers.map(escapeCSV).join(',')];

    for (const st of students) {
      const mk = getStudentMarksSummary(cls, st.id);
      const cells = criteria.map(c => {
        const entry = (cls.marks || {})[st.id + '::' + c.id];
        return entry && entry.value !== undefined && entry.value !== null ? entry.value : '';
      });
      rows.push([
        st.rollNo,
        st.name,
        ...cells,
        mk.finalPct === null ? '' : mk.finalPct + '%',
        mk.grade
      ].map(escapeCSV).join(','));
    }
    return rows.join('\n');
  }

  function getMonthlyRegisterData(cls, monthKey = 'ALL') {
    const students = sortStudents(cls.students || []);
    const allSessions = Object.values(cls.attendance || {})
      .sort((a, b) => (a.date + a.session).localeCompare(b.date + b.session));

    const monthsSet = new Set();
    for (const s of allSessions) {
      if (s.date && /^\d{4}-\d{2}/.test(s.date)) {
        monthsSet.add(s.date.slice(0, 7));
      }
    }
    const availableMonths = [...monthsSet].sort((a, b) => b.localeCompare(a));

    const sessions = (monthKey && monthKey !== 'ALL')
      ? allSessions.filter(s => (s.date || '').startsWith(monthKey))
      : allSessions;

    const rows = students.map(st => {
      let present = 0;
      let absent = 0;
      let late = 0;
      let excused = 0;
      const cells = sessions.map(sess => {
        const status = sess.records?.[st.id]?.status || '';
        if (status === 'P') present++;
        else if (status === 'A') absent++;
        else if (status === 'L') late++;
        else if (status === 'E') excused++;
        return status;
      });
      const countable = present + absent + late;
      const periodPct = countable > 0
        ? Math.round(((present + late) / countable) * 100)
        : (excused > 0 ? 100 : null);
      const overall = getStudentAttendanceStats(cls, st.id);
      return {
        student: st,
        cells,
        present,
        absent,
        late,
        excused,
        periodPct,
        overallPct: overall.percentage
      };
    });

    return { availableMonths, sessions, rows };
  }

  function buildMonthlyRegisterCSV(cls, monthKey = 'ALL') {
    const { sessions, rows } = getMonthlyRegisterData(cls, monthKey);
    const sessionLabels = sessions.map(s => `${s.date} (${s.session})`);
    const headers = ['Roll No', 'Student Name', ...sessionLabels, 'P', 'A', 'L', 'E', 'Period %', 'Overall %'];
    const csvRows = [headers.map(escapeCSV).join(',')];

    for (const r of rows) {
      csvRows.push([
        r.student.rollNo,
        r.student.name,
        ...r.cells.map(c => c || '-'),
        r.present,
        r.absent,
        r.late,
        r.excused,
        r.periodPct === null ? '' : r.periodPct + '%',
        r.overallPct === null ? '' : r.overallPct + '%'
      ].map(escapeCSV).join(','));
    }
    return csvRows.join('\n');
  }

  function getDefaulterList(cls, thresholdPct) {
    const minReq = Number.isFinite(Number(thresholdPct))
      ? Number(thresholdPct)
      : Number(cls.minAttendancePct ?? 75);
    const students = sortStudents(cls.students || []);
    const list = [];

    for (const st of students) {
      const att = getStudentAttendanceStats(cls, st.id);
      if (att.percentage !== null && att.percentage < minReq) {
        const countable = att.present + att.absent + att.late;
        list.push({
          student: st,
          att,
          countable,
          shortfall: minReq - att.percentage,
          severity: att.percentage < Math.max(40, minReq - 15) ? 'critical' : 'warning'
        });
      }
    }
    return list.sort((a, b) => (a.att.percentage ?? 0) - (b.att.percentage ?? 0));
  }

  function buildDefaulterNoticeText(cls, thresholdPct) {
    const minReq = Number.isFinite(Number(thresholdPct))
      ? Number(thresholdPct)
      : Number(cls.minAttendancePct ?? 75);
    const list = getDefaulterList(cls, minReq);
    const header = `*Attendance Alert (< ${minReq}%)*\n*Class:* ${cls.name}${cls.subject ? ' (' + cls.subject + ')' : ''}\n*Date:* ${todayISO()}`;
    if (!list.length) {
      return `${header}\n\nAll students meet the ${minReq}% minimum attendance requirement.`;
    }
    const lines = list.map((d, idx) =>
      `${idx + 1}. ${d.student.rollNo ? d.student.rollNo + ' - ' : ''}${d.student.name}: *${d.att.percentage}%* (${d.att.present + d.att.late}/${d.countable} attended)`
    );
    return `${header}\n*Students Below ${minReq}% (${list.length}):*\n${lines.join('\n')}\n\nPlease ensure regular attendance going forward.`;
  }

  function needsBackupReminder(state) {
    if (!state || !state.hasUserEdits || !(state.classes || []).length) return false;
    const now = Date.now();
    if (state.backupSnoozedUntil && now < new Date(state.backupSnoozedUntil).getTime()) {
      return false;
    }
    if (!state.lastBackupAt) return true;
    return (now - new Date(state.lastBackupAt).getTime()) > 7 * 24 * 60 * 60 * 1000;
  }

  global.ClassStore = {
    STORAGE_KEY,
    CLASS_COLORS,
    INSTITUTION_TYPES,
    uid,
    todayISO,
    createEmptyState,
    createSeedState,
    normalizeState,
    loadState,
    hydrateFromIndexedDB,
    saveState,
    needsBackupReminder,
    saveOfflineScan,
    listOfflineScans,
    deleteOfflineScan,
    getOfflineStorageInfo,
    getActiveClass,
    getSessionKey,
    getStudentAttendanceStats,
    getClassAttendanceOverview,
    getStudentMarksSummary,
    computeGrade,
    sortStudents,
    buildClassReportCSV,
    buildAttendanceRegisterCSV,
    buildMonthlyRegisterCSV,
    getMonthlyRegisterData,
    getDefaulterList,
    buildDefaulterNoticeText,
    buildMarksCSV
  };
})(window);
