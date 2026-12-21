(function (global) {
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderAttendanceDonutSVG(cls) {
    const sessions = Object.values(cls.attendance || {});
    let p = 0, a = 0, l = 0, e = 0;
    for (const sess of sessions) {
      for (const rec of Object.values(sess.records || {})) {
        if (!rec || !rec.status) continue;
        if (rec.status === 'P') p++;
        else if (rec.status === 'A') a++;
        else if (rec.status === 'L') l++;
        else if (rec.status === 'E') e++;
      }
    }

    const total = p + a + l + e;
    if (total === 0) {
      return '<div class="chart-empty">Mark at least one attendance session to see the attendance breakdown chart.</div>';
    }

    const countable = p + a + l;
    const attPct = countable > 0 ? Math.round(((p + l) / countable) * 100) : 100;

    const r = 46;
    const c = 2 * Math.PI * r;
    const segments = [
      { label: 'Present', val: p, color: '#16a34a' },
      { label: 'Late', val: l, color: '#d97706' },
      { label: 'Excused', val: e, color: '#2563eb' },
      { label: 'Absent', val: a, color: '#dc2626' }
    ].filter(s => s.val > 0);

    let offset = 0;
    const circles = segments.map(seg => {
      const len = (seg.val / total) * c;
      const dash = `${len.toFixed(2)} ${(c - len).toFixed(2)}`;
      const svg = `<circle class="donut-seg" cx="64" cy="64" r="${r}" fill="none" stroke="${seg.color}" stroke-width="15" stroke-linecap="butt" stroke-dasharray="${dash}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 64 64)" />`;
      offset += len;
      return svg;
    }).join('');

    return `
      <div class="chart-donut-wrap">
        <svg viewBox="0 0 128 128" width="136" height="136" class="chart-svg" role="img" aria-label="Attendance distribution donut chart">
          <circle cx="64" cy="64" r="${r}" fill="none" stroke="var(--chart-track)" stroke-width="15" />
          ${circles}
          <text x="64" y="61" text-anchor="middle" font-size="22" font-weight="800" fill="var(--text)">${attPct}%</text>
          <text x="64" y="77" text-anchor="middle" font-size="10" font-weight="600" fill="var(--text-muted)">Attended</text>
        </svg>
        <div class="chart-legend">
          <div class="chart-legend-item"><span class="legend-dot" style="background:#16a34a"></span><span>Present</span><strong>${p}</strong></div>
          <div class="chart-legend-item"><span class="legend-dot" style="background:#dc2626"></span><span>Absent</span><strong>${a}</strong></div>
          <div class="chart-legend-item"><span class="legend-dot" style="background:#d97706"></span><span>Late</span><strong>${l}</strong></div>
          <div class="chart-legend-item"><span class="legend-dot" style="background:#2563eb"></span><span>Excused</span><strong>${e}</strong></div>
        </div>
      </div>
    `;
  }

  function renderSessionTrendSVG(cls) {
    const sessions = Object.values(cls.attendance || {})
      .sort((a, b) => (a.date + a.session).localeCompare(b.date + b.session))
      .slice(-10);

    if (!sessions.length) {
      return '<div class="chart-empty">Record attendance sessions to view the session-by-session trend graph.</div>';
    }

    const minReq = Number(cls.minAttendancePct ?? 75);
    const W = 420;
    const H = 170;
    const padL = 32;
    const padR = 12;
    const padT = 18;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const step = plotW / sessions.length;
    const barW = Math.min(28, Math.max(12, step * 0.58));

    const threshY = padT + plotH * (1 - Math.min(100, Math.max(0, minReq)) / 100);

    const bars = sessions.map((sess, i) => {
      const vals = Object.values(sess.records || {});
      const p = vals.filter(r => r.status === 'P' || r.status === 'L').length;
      const a = vals.filter(r => r.status === 'A').length;
      const denom = p + a;
      const pct = denom > 0 ? Math.round((p / denom) * 100) : 0;
      const bh = (pct / 100) * plotH;
      const x = padL + i * step + (step - barW) / 2;
      const y = padT + plotH - bh;
      const color = pct < minReq ? '#ef4444' : '#4f46e5';
      const label = (sess.date || '').slice(5) || sess.session;
      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${color}">
            <title>${esc(sess.date)} (${esc(sess.session)}): ${pct}% (${p}/${denom})</title>
          </rect>
          <text x="${(x + barW / 2).toFixed(1)}" y="${Math.max(11, y - 4).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--text)">${pct}%</text>
          <text x="${(x + barW / 2).toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="9" fill="var(--text-muted)">${esc(label)}</text>
        </g>
      `;
    }).join('');

    return `
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg-wide" role="img" aria-label="Session attendance trend bar chart">
        <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="var(--border-strong)" stroke-width="1" />
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="var(--border-strong)" stroke-width="1" />
        <text x="${padL - 4}" y="${padT + 4}" text-anchor="end" font-size="9" fill="var(--text-muted)">100%</text>
        <text x="${padL - 4}" y="${padT + plotH}" text-anchor="end" font-size="9" fill="var(--text-muted)">0%</text>
        <line class="trend-thresh" x1="${padL}" y1="${threshY.toFixed(1)}" x2="${W - padR}" y2="${threshY.toFixed(1)}" stroke="#f59e0b" stroke-width="1.4" stroke-dasharray="4 3" />
        <text x="${W - padR}" y="${(threshY - 3).toFixed(1)}" text-anchor="end" font-size="8.5" font-weight="700" fill="var(--warning)">Min ${minReq}%</text>
        ${bars}
      </svg>
    `;
  }

  function renderGradeDistributionSVG(cls) {
    const Store = global.ClassStore;
    const students = cls.students || [];
    const buckets = [
      { grade: 'A+', color: '#16a34a', count: 0 },
      { grade: 'A', color: '#22c55e', count: 0 },
      { grade: 'B+', color: '#0d9488', count: 0 },
      { grade: 'B', color: '#2563eb', count: 0 },
      { grade: 'C', color: '#4f46e5', count: 0 },
      { grade: 'D', color: '#d97706', count: 0 },
      { grade: 'F', color: '#dc2626', count: 0 }
    ];

    let totalGraded = 0;
    for (const st of students) {
      const mk = Store.getStudentMarksSummary(cls, st.id);
      const b = buckets.find(x => x.grade === mk.grade);
      if (b) {
        b.count++;
        totalGraded++;
      }
    }

    if (!totalGraded) {
      return '<div class="chart-empty">Enter numeric marks to see the class grade distribution diagram.</div>';
    }

    const maxCount = Math.max(1, ...buckets.map(b => b.count));
    const W = 400;
    const H = 165;
    const padL = 26;
    const padR = 10;
    const padT = 20;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const step = plotW / buckets.length;
    const barW = Math.min(34, step * 0.6);

    const bars = buckets.map((b, i) => {
      const bh = (b.count / maxCount) * plotH;
      const x = padL + i * step + (step - barW) / 2;
      const y = padT + plotH - bh;
      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="5" fill="${b.color}" opacity="${b.count ? 1 : 0.18}">
            <title>Grade ${b.grade}: ${b.count} student(s)</title>
          </rect>
          ${b.count > 0 ? `<text x="${(x + barW / 2).toFixed(1)}" y="${Math.max(12, y - 4).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--text)">${b.count}</text>` : ''}
          <text x="${(x + barW / 2).toFixed(1)}" y="${H - 9}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-muted)">${b.grade}</text>
        </g>
      `;
    }).join('');

    return `
      <svg viewBox="0 0 ${W} ${H}" class="chart-svg-wide" role="img" aria-label="Grade distribution bar chart">
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="var(--border-strong)" stroke-width="1" />
        ${bars}
      </svg>
    `;
  }

  function renderCriteriaBarsHTML(cls) {
    const criteria = (cls.criteria || []).filter(c => c.type === 'numeric');
    const students = cls.students || [];
    if (!criteria.length || !students.length) {
      return '<div class="chart-empty">Add students and numeric marks to compare average performance across criteria.</div>';
    }

    const rows = criteria.map(cr => {
      let sum = 0;
      let count = 0;
      const max = Number(cr.maxScore) || 100;
      for (const st of students) {
        const entry = (cls.marks || {})[`${st.id}::${cr.id}`];
        if (!entry || entry.value === '' || entry.value === null || entry.value === undefined) continue;
        const val = Number(entry.value);
        if (!Number.isNaN(val)) {
          sum += val;
          count++;
        }
      }
      const avgPct = count > 0 ? Math.min(100, Math.round(((sum / count) / max) * 100)) : null;
      const avgRaw = count > 0 ? (sum / count).toFixed(1) : '—';
      const color = avgPct === null ? '#cbd5e1' : avgPct >= 75 ? '#16a34a' : avgPct >= 50 ? '#4f46e5' : '#dc2626';
      return { name: cr.name, max, count, avgPct, avgRaw, color };
    });

    return `
      <div class="chart-hbar-list">
        ${rows.map(r => `
          <div class="chart-hbar-row">
            <div class="chart-hbar-head">
              <span><strong>${esc(r.name)}</strong> <span style="color:var(--text-muted);font-size:11px">(${r.count}/${students.length} graded)</span></span>
              <span><strong>${r.avgPct !== null ? r.avgPct + '%' : '—'}</strong> <span style="color:var(--text-muted);font-size:11px">(${r.avgRaw}/${r.max})</span></span>
            </div>
            <div class="progress-bar">
              <div class="progress-fill" style="width:${r.avgPct ?? 0}%;background:${r.color}"></div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderStudentMiniAnalytics(cls, studentId) {
    const Store = global.ClassStore;
    const att = Store.getStudentAttendanceStats(cls, studentId);
    const pct = att.percentage ?? 0;
    const r = 28;
    const c = 2 * Math.PI * r;
    const fill = (pct / 100) * c;
    const color = att.percentage === null ? '#94a3b8' : pct < (cls.minAttendancePct ?? 75) ? '#dc2626' : '#16a34a';

    const criteria = (cls.criteria || []).filter(cr => cr.type === 'numeric');
    const crBars = criteria.map(cr => {
      const val = cls.marks?.[`${studentId}::${cr.id}`]?.value;
      const max = Number(cr.maxScore) || 100;
      const hasVal = val !== undefined && val !== '' && val !== null && !Number.isNaN(Number(val));
      const p = hasVal ? Math.min(100, Math.round((Number(val) / max) * 100)) : 0;
      return `
        <div class="chart-hbar-row">
          <div class="chart-hbar-head">
            <span>${esc(cr.name)}</span>
            <strong>${hasVal ? `${val}/${max} (${p}%)` : '—'}</strong>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="width:${p}%"></div></div>
        </div>
      `;
    }).join('');

    return `
      <div class="student-mini-analytics">
        <div class="mini-ring-box">
          <svg viewBox="0 0 72 72" width="76" height="76">
            <circle cx="36" cy="36" r="${r}" fill="none" stroke="var(--chart-track)" stroke-width="8" />
            <circle class="mini-ring-arc" cx="36" cy="36" r="${r}" fill="none" stroke="${color}" stroke-width="8" stroke-dasharray="${fill.toFixed(1)} ${(c - fill).toFixed(1)}" transform="rotate(-90 36 36)" />
            <text x="36" y="40" text-anchor="middle" font-size="14" font-weight="800" fill="var(--text)">${att.percentage !== null ? pct + '%' : '—'}</text>
          </svg>
          <div style="font-size:11px;color:var(--text-muted);text-align:center">Attendance</div>
        </div>
        <div class="chart-hbar-list" style="flex:1">
          ${crBars || '<div class="chart-empty" style="padding:10px">No numeric criteria yet.</div>'}
        </div>
      </div>
    `;
  }

  global.AtTrackCharts = {
    renderAttendanceDonutSVG,
    renderSessionTrendSVG,
    renderGradeDistributionSVG,
    renderCriteriaBarsHTML,
    renderStudentMiniAnalytics
  };
})(window);
