(function (global) {
  let activeStream = null;
  let tesseractLoadPromise = null;

  async function startCamera(videoEl) {
    stopCamera();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Live camera API is unavailable in this browser/context. Use "Upload / Snap Photo" instead.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1600 },
        height: { ideal: 1200 }
      },
      audio: false
    });
    activeStream = stream;
    videoEl.srcObject = stream;
    await videoEl.play();
    return stream;
  }

  function stopCamera() {
    if (activeStream) {
      for (const track of activeStream.getTracks()) {
        track.stop();
      }
      activeStream = null;
    }
  }

  function drawVideoToCanvas(videoEl, canvasEl, enhance = true) {
    const w = videoEl.videoWidth || 1280;
    const h = videoEl.videoHeight || 720;
    canvasEl.width = w;
    canvasEl.height = h;
    const ctx = canvasEl.getContext('2d');
    ctx.drawImage(videoEl, 0, 0, w, h);
    if (enhance) enhanceCanvasForOCR(canvasEl);
  }

  function drawDataUrlToCanvas(dataUrl, canvasEl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not decode saved scan image.'));
      img.onload = () => {
        canvasEl.width = img.width;
        canvasEl.height = img.height;
        const ctx = canvasEl.getContext('2d');
        ctx.drawImage(img, 0, 0, img.width, img.height);
        resolve();
      };
      img.src = dataUrl;
    });
  }

  function canvasToDataUrl(canvasEl) {
    return canvasEl.toDataURL('image/jpeg', 0.85);
  }

  function drawImageFileToCanvas(file, canvasEl, enhance = true) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read selected image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
        img.onload = () => {
          const maxDim = 1800;
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            const scale = maxDim / Math.max(w, h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }
          canvasEl.width = w;
          canvasEl.height = h;
          const ctx = canvasEl.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          if (enhance) enhanceCanvasForOCR(canvasEl);
          resolve();
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function enhanceCanvasForOCR(canvasEl) {
    const ctx = canvasEl.getContext('2d');
    const imgData = ctx.getImageData(0, 0, canvasEl.width, canvasEl.height);
    const data = imgData.data;
    const contrast = 1.35;
    const intercept = 128 * (1 - contrast);

    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      let v = lum * contrast + intercept;
      if (v < 0) v = 0;
      if (v > 255) v = 255;
      data[i] = data[i + 1] = data[i + 2] = v;
    }
    ctx.putImageData(imgData, 0, 0);
  }

  function drawSampleSheetToCanvas(canvasEl, mode) {
    canvasEl.width = 900;
    canvasEl.height = 560;
    const ctx = canvasEl.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, 852, 512);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 28px Arial, sans-serif';
    ctx.fillText(
      mode === 'marks' ? 'QUIZ MARKS SHEET - MAX 20' : 'CLASS REGISTER - STUDENT LIST',
      48,
      74
    );

    ctx.strokeStyle = '#64748b';
    ctx.beginPath();
    ctx.moveTo(48, 92);
    ctx.lineTo(840, 92);
    ctx.stroke();

    ctx.font = '24px Arial, sans-serif';
    const lines = mode === 'marks'
      ? [
          '101   Aarav Sharma   19',
          '102   Diya Patel     20',
          '103   Rohan Verma    14',
          '104   Meera Nair     17',
          '105   Kabir Khan     16',
          '106   Ananya Gupta   18'
        ]
      : [
          '107   Karan Malhotra',
          '108   Sneha Reddy',
          '109   Arjun Deshmukh',
          '110   Pooja Krishnan',
          '111   Nikhil Bansal',
          '112   Tanvi Kulkarni'
        ];

    lines.forEach((line, idx) => {
      ctx.fillText(line, 56, 150 + idx * 58);
    });
  }

  function ensureTesseractLoaded(timeoutMs = 7000) {
    if (global.Tesseract && typeof global.Tesseract.recognize === 'function') {
      return Promise.resolve(global.Tesseract);
    }
    if (navigator.onLine === false) {
      return Promise.reject(new Error('You are offline. You can save this photo to the Offline Scan Queue, or type/paste lines on the right!'));
    }
    if (tesseractLoadPromise) return tesseractLoadPromise;

    tesseractLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      script.async = true;

      const timer = setTimeout(() => {
        tesseractLoadPromise = null;
        reject(new Error('Network timed out loading OCR engine. Save the photo offline or type/paste lines on the right.'));
      }, timeoutMs);

      script.onload = () => {
        clearTimeout(timer);
        if (global.Tesseract && typeof global.Tesseract.recognize === 'function') {
          resolve(global.Tesseract);
        } else {
          tesseractLoadPromise = null;
          reject(new Error('OCR engine did not initialize properly.'));
        }
      };

      script.onerror = () => {
        clearTimeout(timer);
        tesseractLoadPromise = null;
        reject(new Error('No network access to load OCR engine. Click "Save Photo Offline" to store it in the app, or type lines on the right.'));
      };

      document.head.appendChild(script);
    });

    return tesseractLoadPromise;
  }

  async function runOCR(canvasEl, onProgress) {
    const TesseractLib = await ensureTesseractLoaded();
    const result = await TesseractLib.recognize(canvasEl, 'eng', {
      logger: msg => {
        if (onProgress && msg && msg.status) {
          const pct = typeof msg.progress === 'number' ? Math.round(msg.progress * 100) : null;
          onProgress(msg.status, pct);
        }
      }
    });
    return (result && result.data && result.data.text) ? result.data.text : '';
  }

  function isHeaderNoise(line) {
    const lower = line.toLowerCase().trim();
    if (/^\d{1,4}[.):\-\s]+[a-z]{2,}/i.test(lower)) return false;
    return /^(roll|s\.?\s*no|sr\.?\s*no|student|name|marks|score|class|register|quiz|exam|page|total|of lectures|engaged|of \d+|attended|attendance|ca-?i+|mse|form no|test marks|department|academic|semester|faculty|h\.?o\.?d|principal|subject|no\.?\s*name|pr\s*batch|batch[-\s]?[a-z0-9]+)/i.test(lower)
      || /(engineering|college|university|accredited|affiliated|attendance report|lectures engaged|faculty.*principal|name of student|practical\s+batches)/i.test(lower);
  }

  function looksLikeContact(val) {
    const s = String(val || '').trim();
    if (!s) return false;
    if (/@/.test(s)) return true;
    const digits = s.replace(/\D/g, '');
    return digits.length >= 7 && digits.length <= 15;
  }

  function parseStudentLines(rawText, startRollHint = 1) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map(l => l.replace(/[|[\]{}]/g, ' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const results = [];
    let autoRoll = startRollHint;

    for (const line of lines) {
      if (isHeaderNoise(line) || line.length < 2) continue;

      if (line.includes(',') || line.includes('\t')) {
        const parts = line.split(/[\t,]+/).map(p => p.trim()).filter(Boolean);
        if (parts.length >= 2) {
          const firstLooksRoll = /^[a-zA-Z0-9-]{1,14}$/.test(parts[0]) && /\d/.test(parts[0]);
          if (firstLooksRoll) {
            const trailingNums = parts.slice(2).map(v => parseFloat(v)).filter(n => !Number.isNaN(n));
            const contactCell = parts.slice(2).find(looksLikeContact) || '';
            results.push({
              rollNo: parts[0],
              name: parts[1],
              contact: contactCell,
              _nums: trailingNums,
              hasExplicitRoll: true
            });
            continue;
          }
          const contactCell = parts.slice(1).find(looksLikeContact) || '';
          results.push({
            rollNo: String(autoRoll++),
            name: parts[0],
            contact: contactCell,
            _nums: [],
            hasExplicitRoll: false
          });
          continue;
        }
      }

      // Extract Roll No + Name, stripping trailing scores, emails, phone numbers, and status tokens (Pass/Fail/Absent/Present)
      const m = line.match(/^([a-zA-Z0-9-]*\d[a-zA-Z0-9-]*)[.):\-\s]+([A-Za-z][A-Za-z.\s'-]{1,}?)(?:\s+(?:\S+@\S+|\+?\d[\d\s\-()]{6,}|(?:Pass|Fail|Exempt|Present|Absent|Late|Excused|[ABCDF][+-]?)\b|\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?%?)(?:\s+.*)?$|$)/i);
      if (m) {
        const namePart = m[2].trim();
        const restPart = line.slice(line.indexOf(namePart) + namePart.length).trim();
        const trailingNums = restPart
          ? restPart.split(/\s+/).filter(tok => /^\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?%?$/.test(tok)).map(tok => parseFloat(tok)).filter(n => !Number.isNaN(n))
          : [];
        const contactTok = restPart ? (restPart.split(/\s+/).find(looksLikeContact) || '') : '';
        results.push({
          rollNo: m[1].trim(),
          name: namePart,
          contact: contactTok,
          _nums: trailingNums,
          hasExplicitRoll: true
        });
        continue;
      }

      const cleanedName = line.replace(/^[-*•.\s]+/, '').trim();
      if (/[A-Za-z]{2,}/.test(cleanedName)) {
        const nameScore = cleanedName.match(/^([A-Za-z][A-Za-z.\s'-]{1,}?)\s+(\d+(?:\.\d+)?(?:\s*\/\s*\d+)?%?)$/);
        if (nameScore) {
          results.push({
            rollNo: String(autoRoll++),
            name: nameScore[1].trim(),
            contact: '',
            _nums: [parseFloat(nameScore[2])],
            hasExplicitRoll: false
          });
        } else {
          results.push({
            rollNo: String(autoRoll++),
            name: cleanedName,
            contact: '',
            _nums: [],
            hasExplicitRoll: false
          });
        }
      }
    }

    // If most lines have explicit roll numbers, filter out stray unnumbered header/footer fragments
    const explicitCount = results.filter(r => r.hasExplicitRoll).length;
    const filtered = explicitCount >= 3 ? results.filter(r => r.hasExplicitRoll) : results;

    // Detect 3-column attendance+marks pattern (e.g. Attended, % Attendance, Test Marks)
    const hasThreeColReport = filtered.some(r => r._nums && r._nums.length >= 3);

    return filtered.map(r => {
      const nums = r._nums || [];
      let marks = null;
      let attended = null;
      let attPct = null;

      if (hasThreeColReport) {
        if (nums.length >= 3) {
          attended = nums[0];
          attPct = nums[1];
          marks = nums[2];
        } else if (nums.length === 2) {
          attended = nums[0];
          attPct = nums[1];
          marks = null;
        } else if (nums.length === 1) {
          marks = nums[0];
        }
      } else if (nums.length >= 1) {
        marks = nums[0];
      }

      return {
        rollNo: r.rollNo,
        name: r.name,
        contact: r.contact,
        marks,
        attended,
        attPct
      };
    });
  }

  function normalizeStr(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function matchStudent(identifier, rollCandidate, students) {
    if (!students || !students.length) return null;

    if (rollCandidate) {
      const normRoll = normalizeStr(rollCandidate);
      const exactRoll = students.find(s => normalizeStr(s.rollNo) === normRoll);
      if (exactRoll) return exactRoll;
    }

    const normId = normalizeStr(identifier);
    if (!normId) return null;

    const exactName = students.find(s => normalizeStr(s.name) === normId);
    if (exactName) return exactName;

    const partial = students.find(s => {
      const sn = normalizeStr(s.name);
      return sn.includes(normId) || normId.includes(sn);
    });
    return partial || null;
  }

  function parseMarksLines(rawText, existingStudents) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map(l => l.replace(/[|[\]{}]/g, ' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const rows = [];

    for (const line of lines) {
      if (isHeaderNoise(line) || line.length < 2) continue;

      const scoreMatch = line.match(/(.*?)(?:[\s,:\-]+)(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?$/);
      if (!scoreMatch) continue;

      const left = scoreMatch[1].trim();
      const score = Number(scoreMatch[2]);
      const maxHint = scoreMatch[3] ? Number(scoreMatch[3]) : null;
      if (Number.isNaN(score) || !left) continue;

      let rollCandidate = '';
      let nameCandidate = left;

      const rollNameMatch = left.match(/^([a-zA-Z0-9-]*\d[a-zA-Z0-9-]*)[.):\-\s]+(.+)$/);
      if (rollNameMatch) {
        rollCandidate = rollNameMatch[1].trim();
        nameCandidate = rollNameMatch[2].trim();
      } else if (/^[a-zA-Z0-9-]*\d[a-zA-Z0-9-]*$/.test(left)) {
        rollCandidate = left;
        nameCandidate = '';
      }

      const matched = matchStudent(nameCandidate || left, rollCandidate, existingStudents);
      rows.push({
        raw: line,
        rollNo: rollCandidate || (matched ? matched.rollNo : ''),
        name: nameCandidate || (matched ? matched.name : left),
        score,
        maxHint,
        matchedStudentId: matched ? matched.id : '',
        matchedStudentName: matched ? `${matched.rollNo ? matched.rollNo + ' · ' : ''}${matched.name}` : ''
      });
    }

    return rows;
  }

  global.ClassScanner = {
    startCamera,
    stopCamera,
    drawVideoToCanvas,
    drawDataUrlToCanvas,
    canvasToDataUrl,
    drawImageFileToCanvas,
    enhanceCanvasForOCR,
    drawSampleSheetToCanvas,
    runOCR,
    parseStudentLines,
    parseMarksLines
  };
})(window);
