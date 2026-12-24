(function (global) {
  const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'svg', 'tif', 'tiff', 'avif', 'heic']);

  function getExt(filename) {
    const parts = String(filename || '').toLowerCase().split('.');
    return parts.length > 1 ? parts.pop() : '';
  }

  function isImageFile(file) {
    return (file.type && file.type.startsWith('image/')) || IMAGE_EXTENSIONS.has(getExt(file.name));
  }

  /* ==================== CSV / DELIMITED / TEXT PARSERS ==================== */
  function parseCSVLine(line, delimiter = ',') {
    const cells = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  }

  function detectDelimiter(sampleLines) {
    const text = sampleLines.slice(0, 6).join('\n');
    const counts = {
      '\t': (text.match(/\t/g) || []).length,
      ',': (text.match(/,/g) || []).length,
      ';': (text.match(/;/g) || []).length
    };
    if (counts['\t'] >= counts[','] && counts['\t'] > 0) return '\t';
    if (counts[';'] > counts[','] && counts[';'] > 0) return ';';
    return ',';
  }

  function mapHeaderRole(header) {
    const h = String(header || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!h) return null;
    if (/^(roll|rollno|rollnumber|usn|regno|reg|id|studentid|sno|srno|no)$/.test(h) || h.includes('roll') || h.includes('usn') || h.includes('regno')) return 'rollNo';
    if (/^(name|studentname|fullname|student|candidate)$/.test(h) || h.includes('name')) return 'name';
    if (/^(phone|mobile|contact|email|mail|parentphone|whatsapp|tel)$/.test(h) || h.includes('phone') || h.includes('email') || h.includes('contact')) return 'contact';
    if (/^(tag|group|batch|section|division|house|category)$/.test(h)) return 'tag';
    if (/^(note|notes|remark|remarks|comment)$/.test(h)) return 'notes';
    if (/^(marks|mark|score|total|obtained|grade|internal|external|midterm|quiz|practical|theory|toc)$/.test(h) || h.includes('mark') || h.includes('score')) return 'marks';
    return null;
  }

  function looksLikeContactCell(val) {
    const s = String(val || '').trim();
    if (!s) return false;
    if (/@/.test(s)) return true;
    const digits = s.replace(/\D/g, '');
    return digits.length >= 7 && digits.length <= 15;
  }

  function looksLikeScoreCell(val) {
    const s = String(val || '').trim();
    if (!s) return false;
    if (/^\d{1,3}(?:\.\d+)?(?:\s*\/\s*\d{1,3}(?:\.\d+)?)?%?$/.test(s)) return true;
    return false;
  }

  function parseDelimitedText(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);
    if (!lines.length) return [];

    const delim = detectDelimiter(lines);
    const linesWithDelim = lines.filter(l => l.includes(delim)).length;
    if (lines.length > 3 && linesWithDelim < Math.max(2, Math.floor(lines.length * 0.25))) {
      return global.ClassScanner ? global.ClassScanner.parseStudentLines(rawText) : [];
    }

    let headerIdx = -1;
    let mappedRoles = [];

    // Scan first 5 lines for a table header row (skips document title lines)
    for (let h = 0; h < Math.min(5, lines.length); h++) {
      const cells = parseCSVLine(lines[h], delim);
      if (cells.length < 2) continue;
      const roles = cells.map(mapHeaderRole);
      if (roles.some(r => r === 'name') && roles.some(r => r === 'rollNo' || r === 'marks' || r === 'contact')) {
        headerIdx = h;
        mappedRoles = roles;
        break;
      }
      if (roles.filter(Boolean).length >= 2) {
        headerIdx = h;
        mappedRoles = roles;
        break;
      }
    }

    const hasHeader = headerIdx !== -1;
    const students = [];
    const startIdx = hasHeader ? headerIdx + 1 : 0;

    for (let i = startIdx; i < lines.length; i++) {
      if (/^(form no|test marks|department of|academic year|faculty|h\.?o\.?d|principal|page\s+\d+\s+of\s+\d+)/i.test(lines[i])) continue;
      const cells = parseCSVLine(lines[i], delim);
      if (!cells.some(Boolean)) continue;

      const c0Lower = (cells[0] || '').toLowerCase();
      if (/^(roll\s*no\.?\b|sr\.?\s*no\.?\b|s\.?\s*no\.?\b|name of student\b|pr\s*batch\b|batch[-\s]?[a-z0-9]+\b)/i.test(c0Lower)
        || /\b(name of student|pr\s*batch|practical\s+batches)\b/i.test(c0Lower)) {
        continue;
      }

      if (hasHeader) {
        const rec = { rollNo: '', name: '', contact: '', tag: '', notes: '', marks: null };
        cells.forEach((val, idx) => {
          const role = mappedRoles[idx];
          if (!role || !val) return;
          if (role === 'marks') {
            const num = parseFloat(val);
            if (!Number.isNaN(num)) rec.marks = num;
          } else {
            rec[role] = rec[role] ? rec[role] + ' · ' + val : val;
          }
        });
        if (rec.name && !/^(total|average|mean|max|min)$/i.test(rec.name)) {
          students.push(rec);
        }
      } else if (cells.length >= 2) {
        const c0LooksRoll = /^[a-zA-Z0-9-]{1,14}$/.test(cells[0]) && /\d/.test(cells[0]);
        if (c0LooksRoll && /[A-Za-z]{2,}/.test(cells[1])) {
          const trailingNums = cells.slice(2).filter(looksLikeScoreCell).map(v => parseFloat(v));
          const contactCell = cells.slice(2).find(looksLikeContactCell) || '';
          students.push({
            rollNo: cells[0],
            name: cells[1],
            contact: contactCell,
            tag: '',
            notes: '',
            _nums: trailingNums,
            marks: trailingNums.length ? trailingNums[0] : null
          });
        } else if (/[A-Za-z]{2,}/.test(cells[0])) {
          const second = cells[1] || '';
          const secondIsScore = looksLikeScoreCell(second);
          const contactCell = cells.slice(1).find(looksLikeContactCell) || '';
          students.push({
            rollNo: '',
            name: cells[0],
            contact: contactCell,
            tag: '',
            notes: '',
            _nums: secondIsScore ? [parseFloat(second)] : [],
            marks: secondIsScore ? parseFloat(second) : null
          });
        }
      }
    }

    if (students.length > 0) {
      const hasThreeColReport = students.some(s => s._nums && s._nums.length >= 3);
      if (hasThreeColReport) {
        for (const s of students) {
          const nums = s._nums || [];
          if (nums.length >= 3) {
            s.attended = nums[0];
            s.attPct = nums[1];
            s.marks = nums[2];
          } else if (nums.length === 2) {
            s.attended = nums[0];
            s.attPct = nums[1];
            s.marks = null;
          }
          delete s._nums;
        }
      }
      if (students.length <= 2 && lines.length > 4 && global.ClassScanner) {
        const lineParsed = global.ClassScanner.parseStudentLines(rawText);
        if (lineParsed.length > students.length) return lineParsed;
      }
      return students;
    }
    return global.ClassScanner ? global.ClassScanner.parseStudentLines(rawText) : [];
  }

  function parseJSONStudents(rawText) {
    const data = JSON.parse(rawText);
    let arr = [];
    if (Array.isArray(data)) {
      arr = data;
    } else if (data && Array.isArray(data.students)) {
      arr = data.students;
    } else if (data && Array.isArray(data.classes)) {
      for (const cls of data.classes) {
        if (Array.isArray(cls.students)) arr.push(...cls.students);
      }
    }

    return arr
      .map(item => {
        if (typeof item === 'string') {
          return { rollNo: '', name: item.trim(), contact: '', tag: '', notes: '' };
        }
        if (!item || typeof item !== 'object') return null;
        const name = item.name || item.studentName || item.fullName || item.Name || '';
        if (!String(name).trim()) return null;
        return {
          rollNo: String(item.rollNo ?? item.roll ?? item.usn ?? item.id ?? item.RollNo ?? '').trim(),
          name: String(name).trim(),
          contact: String(item.contact ?? item.phone ?? item.mobile ?? item.email ?? '').trim(),
          tag: String(item.tag ?? item.group ?? item.batch ?? item.section ?? '').trim(),
          notes: String(item.notes ?? item.remarks ?? '').trim()
        };
      })
      .filter(Boolean);
  }

  function parseHTMLOrXMLStudents(rawText) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawText, 'text/html');
    const rows = Array.from(doc.querySelectorAll('tr'));
    if (rows.length) {
      const lines = rows.map(tr =>
        Array.from(tr.querySelectorAll('th, td'))
          .map(cell => cell.textContent.replace(/\s+/g, ' ').trim())
          .join(',')
      ).filter(Boolean);
      return parseDelimitedText(lines.join('\n'));
    }

    const xmlDoc = parser.parseFromString(rawText, 'text/xml');
    const studentNodes = Array.from(xmlDoc.querySelectorAll('student, Student, record, Record, Row'));
    const out = [];
    for (const node of studentNodes) {
      const nameEl = node.querySelector('name, Name, studentName');
      const rollEl = node.querySelector('rollNo, roll, Roll, RollNo, id');
      const contactEl = node.querySelector('contact, phone, email, mobile');
      if (nameEl && nameEl.textContent.trim()) {
        out.push({
          rollNo: rollEl ? rollEl.textContent.trim() : '',
          name: nameEl.textContent.trim(),
          contact: contactEl ? contactEl.textContent.trim() : '',
          tag: '',
          notes: ''
        });
      }
    }
    return out;
  }

  /* ==================== PURE-JS ZIP & DECOMPRESSION HELPERS ==================== */
  async function decompressBytes(bytes, format) {
    if (typeof global.DecompressionStream !== 'function') {
      throw new Error('Browser decompression API unavailable.');
    }
    const ds = new global.DecompressionStream(format);
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  }

  async function readZipEntries(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    const entries = {};

    // Locate End of Central Directory (PK\x05\x06)
    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error('Not a valid ZIP/Office document.');
    }

    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder('utf-8');

    let ptr = cdOffset;
    const cdEnd = cdOffset + cdSize;
    while (ptr < cdEnd && ptr + 46 <= bytes.length) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const compressionMethod = view.getUint16(ptr + 10, true);
      const compressedSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOffset = view.getUint32(ptr + 42, true);

      const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      if (fileName.endsWith('/')) continue;
      if (localHeaderOffset + 30 > bytes.length) continue;

      const lfhNameLen = view.getUint16(localHeaderOffset + 26, true);
      const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      const compressedSlice = bytes.subarray(dataStart, dataStart + compressedSize);

      if (compressionMethod === 0) {
        entries[fileName] = compressedSlice;
      } else if (compressionMethod === 8) {
        try {
          entries[fileName] = await decompressBytes(compressedSlice, 'deflate-raw');
        } catch (e) {
          // Skip unreadable entry
        }
      }
    }
    return entries;
  }

  /* ==================== WORD (.DOCX / .ODT / .RTF) PARSERS ==================== */
  async function parseDOCX(arrayBuffer) {
    const entries = await readZipEntries(arrayBuffer);
    const docBytes = entries['word/document.xml'];
    if (!docBytes) throw new Error('word/document.xml not found in DOCX.');
    const xmlStr = new TextDecoder('utf-8').decode(docBytes);
    const doc = new DOMParser().parseFromString(xmlStr, 'text/xml');

    // Check tables first
    const tableRows = Array.from(doc.getElementsByTagNameNS('*', 'tr'));
    if (tableRows.length) {
      const csvLines = [];
      for (const tr of tableRows) {
        const cells = Array.from(tr.getElementsByTagNameNS('*', 'tc')).map(tc => {
          const texts = Array.from(tc.getElementsByTagNameNS('*', 't')).map(t => t.textContent);
          return texts.join('').replace(/\s+/g, ' ').trim();
        });
        if (cells.some(Boolean)) csvLines.push(cells.map(c => '"' + c.replace(/"/g, '""') + '"').join(','));
      }
      const parsedFromTable = parseDelimitedText(csvLines.join('\n'));
      if (parsedFromTable.length) return parsedFromTable;
    }

    // Fallback: paragraphs
    const paras = Array.from(doc.getElementsByTagNameNS('*', 'p'));
    const lines = paras.map(p => {
      const texts = Array.from(p.getElementsByTagNameNS('*', 't')).map(t => t.textContent);
      return texts.join('').replace(/\s+/g, ' ').trim();
    }).filter(Boolean);

    return parseDelimitedText(lines.join('\n'));
  }

  async function parseODT(arrayBuffer) {
    const entries = await readZipEntries(arrayBuffer);
    const contentBytes = entries['content.xml'];
    if (!contentBytes) throw new Error('content.xml not found in OpenDocument file.');
    const xmlStr = new TextDecoder('utf-8').decode(contentBytes);
    const doc = new DOMParser().parseFromString(xmlStr, 'text/xml');

    const rows = Array.from(doc.getElementsByTagNameNS('*', 'table-row'));
    if (rows.length) {
      const csvLines = [];
      for (const tr of rows) {
        const cells = Array.from(tr.getElementsByTagNameNS('*', 'table-cell')).map(tc =>
          tc.textContent.replace(/\s+/g, ' ').trim()
        );
        if (cells.some(Boolean)) csvLines.push(cells.map(c => '"' + c.replace(/"/g, '""') + '"').join(','));
      }
      const res = parseDelimitedText(csvLines.join('\n'));
      if (res.length) return res;
    }

    const paras = Array.from(doc.getElementsByTagNameNS('*', 'p')).map(p => p.textContent.trim()).filter(Boolean);
    return parseDelimitedText(paras.join('\n'));
  }

  function parseRTF(rawText) {
    const cleaned = String(rawText || '')
      .replace(/\\par[d]?/g, '\n')
      .replace(/\\line/g, '\n')
      .replace(/\\tab/g, '\t')
      .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
      .replace(/[{}]/g, '');
    return parseDelimitedText(cleaned);
  }

  /* ==================== EXCEL (.XLSX) PARSER ==================== */
  function colRefToIndex(ref) {
    const letters = String(ref || '').replace(/\d+/g, '').toUpperCase();
    let idx = 0;
    for (let i = 0; i < letters.length; i++) {
      idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return Math.max(0, idx - 1);
  }

  async function parseXLSX(arrayBuffer) {
    const entries = await readZipEntries(arrayBuffer);
    const decoder = new TextDecoder('utf-8');
    const sharedStrings = [];

    if (entries['xl/sharedStrings.xml']) {
      const ssDoc = new DOMParser().parseFromString(decoder.decode(entries['xl/sharedStrings.xml']), 'text/xml');
      const siNodes = Array.from(ssDoc.getElementsByTagNameNS('*', 'si'));
      for (const si of siNodes) {
        const tNodes = Array.from(si.getElementsByTagNameNS('*', 't'));
        sharedStrings.push(tNodes.map(t => t.textContent).join(''));
      }
    }

    const sheetNames = Object.keys(entries)
      .filter(k => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort();
    if (!sheetNames.length) throw new Error('No worksheets found inside XLSX.');

    const allStudents = [];
    for (const sheetKey of sheetNames) {
      const sheetDoc = new DOMParser().parseFromString(decoder.decode(entries[sheetKey]), 'text/xml');
      const rowNodes = Array.from(sheetDoc.getElementsByTagNameNS('*', 'row'));
      const csvLines = [];

      for (const rNode of rowNodes) {
        const rowArr = [];
        const cellNodes = Array.from(rNode.getElementsByTagNameNS('*', 'c'));
        for (const cNode of cellNodes) {
          const ref = cNode.getAttribute('r');
          const colIdx = ref ? colRefToIndex(ref) : rowArr.length;
          const type = cNode.getAttribute('t');
          let val = '';

          if (type === 'inlineStr') {
            val = Array.from(cNode.getElementsByTagNameNS('*', 't')).map(t => t.textContent).join('');
          } else {
            const vNode = cNode.getElementsByTagNameNS('*', 'v')[0];
            if (vNode) {
              const raw = vNode.textContent;
              if (type === 's') {
                val = sharedStrings[parseInt(raw, 10)] ?? '';
              } else {
                val = raw;
              }
            }
          }
          rowArr[colIdx] = String(val).replace(/\s+/g, ' ').trim();
        }
        if (rowArr.some(Boolean)) {
          csvLines.push(rowArr.map(v => '"' + String(v || '').replace(/"/g, '""') + '"').join(','));
        }
      }

      if (csvLines.length) {
        allStudents.push(...parseDelimitedText(csvLines.join('\n')));
      }
    }
    return allStudents;
  }

  /* ==================== PDF (.PDF) PURE-JS TEXT, CMAP & IMAGE EXTRACTOR ==================== */
  function decodePDFString(str) {
    const unescaped = str
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\\(/g, '(')
      .replace(/\\\)/g, ')')
      .replace(/\\\\/g, '\\')
      .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));

    // UTF-16BE BOM check (\xFE\xFF)
    if (unescaped.length >= 2 && unescaped.charCodeAt(0) === 0xfe && unescaped.charCodeAt(1) === 0xff) {
      let out = '';
      for (let i = 2; i + 1 < unescaped.length; i += 2) {
        out += String.fromCharCode((unescaped.charCodeAt(i) << 8) | unescaped.charCodeAt(i + 1));
      }
      return out;
    }
    return unescaped;
  }

  function hexToUnicode(hexStr) {
    const clean = hexStr.replace(/\s+/g, '');
    let out = '';
    for (let i = 0; i + 3 < clean.length; i += 4) {
      const code = parseInt(clean.slice(i, i + 4), 16);
      if (!Number.isNaN(code) && code > 0) out += String.fromCharCode(code);
    }
    return out;
  }

  function parseToUnicodeCMap(cmapText, map) {
    // beginbfchar ... endbfchar
    const bfcharBlocks = cmapText.match(/beginbfchar[\s\S]*?endbfchar/g) || [];
    for (const blk of bfcharBlocks) {
      const pairRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
      let m;
      while ((m = pairRe.exec(blk)) !== null) {
        map.set(m[1].toUpperCase(), hexToUnicode(m[2]));
      }
    }
    // beginbfrange ... endbfrange
    const bfrangeBlocks = cmapText.match(/beginbfrange[\s\S]*?endbfrange/g) || [];
    for (const blk of bfrangeBlocks) {
      const rangeRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
      let m;
      while ((m = rangeRe.exec(blk)) !== null) {
        const start = parseInt(m[1], 16);
        const end = parseInt(m[2], 16);
        let dst = parseInt(m[3], 16);
        const hexLen = m[1].length;
        for (let code = start; code <= end && code - start < 512; code++) {
          const key = code.toString(16).toUpperCase().padStart(hexLen, '0');
          map.set(key, String.fromCharCode(dst++));
        }
      }
      const arrayRangeRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]+)\]/g;
      while ((m = arrayRangeRe.exec(blk)) !== null) {
        const start = parseInt(m[1], 16);
        const end = parseInt(m[2], 16);
        const hexLen = m[1].length;
        const targets = m[3].match(/<([0-9a-fA-F]+)>/g) || [];
        for (let idx = 0; idx < targets.length && start + idx <= end; idx++) {
          const key = (start + idx).toString(16).toUpperCase().padStart(hexLen, '0');
          map.set(key, hexToUnicode(targets[idx].slice(1, -1)));
        }
      }
    }
  }

  function decodePDFHex(hexRaw, cmap) {
    const hex = hexRaw.replace(/\s+/g, '').toUpperCase();
    if (!hex) return '';
    if (hex.startsWith('FEFF')) {
      return hexToUnicode(hex.slice(4));
    }
    if (cmap && cmap.size > 0) {
      // Try 4-hex-digit (2-byte CID) lookup first, then 2-hex-digit (1-byte)
      if (hex.length % 4 === 0) {
        let matched = 0;
        let out = '';
        for (let i = 0; i < hex.length; i += 4) {
          const chunk = hex.slice(i, i + 4);
          if (cmap.has(chunk)) {
            out += cmap.get(chunk);
            matched++;
          } else {
            const val = parseInt(chunk, 16);
            if (val >= 32 && val < 127) out += String.fromCharCode(val);
          }
        }
        if (matched > 0) return out;
      }
      if (hex.length % 2 === 0) {
        let matched = 0;
        let out = '';
        for (let i = 0; i < hex.length; i += 2) {
          const chunk = hex.slice(i, i + 2);
          if (cmap.has(chunk)) {
            out += cmap.get(chunk);
            matched++;
          } else {
            const val = parseInt(chunk, 16);
            if (val >= 32 && val < 127) out += String.fromCharCode(val);
          }
        }
        if (matched > 0) return out;
      }
    }
    // Fallback: UTF-16BE vs single-byte ASCII
    let ascii = '';
    for (let i = 0; i + 1 < hex.length; i += 2) {
      const code = parseInt(hex.slice(i, i + 2), 16);
      if (code >= 32 && code <= 126) ascii += String.fromCharCode(code);
    }
    return ascii;
  }

  function extractPDFOperatorsText(contentStr, cmap) {
    const items = [];
    const btBlocks = contentStr.match(/BT[\s\S]*?ET/g) || [contentStr];

    for (const block of btBlocks) {
      let x = 0;
      let y = 0;
      let lineYStep = 14;
      const opRe = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+Tm|(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+T[dD]|\bT\*|(-?\d+(?:\.\d+)?)\s+TL|\((?:\\.|[^\\)])*\)\s*(?:Tj|'|")|<[0-9a-fA-F\s]+>\s*(?:Tj|'|")|\[(?:[^\[\]]|\((?:\\.|[^\\)])*\)|<[0-9a-fA-F\s]+>)*\]\s*TJ/g;
      let m;
      while ((m = opRe.exec(block)) !== null) {
        const tok = m[0];
        if (m[1] !== undefined) {
          // Tm: e=m[5], f=m[6]
          x = parseFloat(m[5]) || 0;
          y = parseFloat(m[6]) || 0;
        } else if (m[7] !== undefined) {
          // Td / TD
          x += parseFloat(m[7]) || 0;
          y += parseFloat(m[8]) || 0;
        } else if (tok === 'T*') {
          y -= lineYStep;
        } else if (m[9] !== undefined) {
          lineYStep = Math.abs(parseFloat(m[9])) || 14;
        } else {
          let txt = '';
          if (tok.startsWith('(')) {
            txt = decodePDFString(tok.slice(1, tok.lastIndexOf(')')));
          } else if (tok.startsWith('<')) {
            txt = decodePDFHex(tok.slice(1, tok.lastIndexOf('>')), cmap);
          } else if (tok.startsWith('[')) {
            const parts = tok.match(/\((?:\\.|[^\\)])*\)|<[0-9a-fA-F\s]+>/g) || [];
            txt = parts.map(p => p.startsWith('(')
              ? decodePDFString(p.slice(1, -1))
              : decodePDFHex(p.slice(1, -1), cmap)
            ).join('');
          }
          const cleaned = txt.replace(/\s+/g, ' ').trim();
          if (cleaned) {
            items.push({ x, y, text: cleaned });
            x += cleaned.length * 4;
          }
        }
      }
    }

    if (!items.length) return [];

    // Group items by baseline Y (2.5pt tolerance) to reconstruct exact table rows
    const rows = [];
    for (const it of items) {
      let row = rows.find(r => Math.abs(r.y - it.y) <= 2.5);
      if (!row) {
        row = { y: it.y, cells: [] };
        rows.push(row);
      }
      row.cells.push(it);
    }

    // Sort top-to-bottom (higher Y is higher on PDF page)
    rows.sort((a, b) => b.y - a.y);

    return rows.map(r => {
      r.cells.sort((a, b) => a.x - b.x);
      // Merge cells: separate wide column gaps with comma so CSV parser catches columns cleanly
      let line = '';
      let prevEnd = null;
      for (const c of r.cells) {
        if (prevEnd !== null) {
          const gap = c.x - prevEnd;
          line += gap > 14 ? ', ' : ' ';
        }
        line += c.text;
        prevEnd = c.x + c.text.length * 4.5;
      }
      return line.trim();
    }).filter(Boolean);
  }

  async function parsePDF(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const latin1 = new TextDecoder('latin1').decode(bytes);
    const contentStreams = [];
    const embeddedImages = [];
    const cmap = new Map();

    const streamRegex = /stream(\r\n|\r|\n)([\s\S]*?)endstream/g;
    let match;
    while ((match = streamRegex.exec(latin1)) !== null) {
      const headerContext = latin1.slice(Math.max(0, match.index - 240), match.index);
      const streamStart = match.index + 6 + match[1].length;
      let streamEnd = streamStart + match[2].length;
      // Trim trailing newline right before endstream
      while (streamEnd > streamStart && (bytes[streamEnd - 1] === 10 || bytes[streamEnd - 1] === 13)) {
        streamEnd--;
      }
      const streamBytes = bytes.subarray(streamStart, streamEnd);

      if (/\/DCTDecode\b/.test(headerContext)) {
        embeddedImages.push(new Blob([streamBytes], { type: 'image/jpeg' }));
        continue;
      }

      let text = '';
      if (/\/FlateDecode\b/.test(headerContext)) {
        try {
          const inflated = await decompressBytes(streamBytes, 'deflate');
          text = new TextDecoder('latin1').decode(inflated);
        } catch (e) {
          try {
            const inflatedRaw = await decompressBytes(streamBytes, 'deflate-raw');
            text = new TextDecoder('latin1').decode(inflatedRaw);
          } catch (e2) {
            continue;
          }
        }
      } else {
        text = match[2];
      }

      if (text.includes('beginbfchar') || text.includes('beginbfrange')) {
        parseToUnicodeCMap(text, cmap);
      }
      if (text.includes('Tj') || text.includes('TJ')) {
        contentStreams.push(text);
      }
    }

    const extractedLines = [];
    for (const cs of contentStreams) {
      extractedLines.push(...extractPDFOperatorsText(cs, cmap));
    }

    const rawText = extractedLines.join('\n');
    const students = parseDelimitedText(rawText);
    return { students, embeddedImages, rawText, rawLineCount: extractedLines.length };
  }

  /* ==================== FILE & FOLDER ORCHESTRATOR ==================== */
  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(new Error('Failed to read ' + file.name));
      r.readAsText(file);
    });
  }

  function readFileAsBuffer(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error('Failed to read ' + file.name));
      r.readAsArrayBuffer(file);
    });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  async function parseFilesForStudents(fileList) {
    const files = Array.from(fileList || []);
    const allStudents = [];
    const processedFiles = [];
    const imageFiles = [];
    const unsupportedFiles = [];
    const rawTextChunks = [];

    for (const file of files) {
      const ext = getExt(file.name);
      const displayName = file.webkitRelativePath || file.name;

      if (isImageFile(file)) {
        imageFiles.push(file);
        continue;
      }

      try {
        let parsed = [];

        if (ext === 'pdf') {
          const buf = await readFileAsBuffer(file);
          const pdfRes = await parsePDF(buf);
          parsed = pdfRes.students;
          if (pdfRes.rawText) rawTextChunks.push(pdfRes.rawText);
          for (let i = 0; i < pdfRes.embeddedImages.length; i++) {
            const imgBlob = pdfRes.embeddedImages[i];
            const imgFile = new File([imgBlob], `${file.name}-page-${i + 1}.jpg`, { type: 'image/jpeg' });
            imageFiles.push(imgFile);
          }
          processedFiles.push({
            name: displayName,
            count: parsed.length,
            note: parsed.length === 0 && pdfRes.embeddedImages.length
              ? 'Scanned PDF (saved embedded page image(s) for OCR/Scanner)'
              : ''
          });
        } else if (ext === 'docx') {
          const buf = await readFileAsBuffer(file);
          parsed = await parseDOCX(buf);
          processedFiles.push({ name: displayName, count: parsed.length });
        } else if (ext === 'xlsx') {
          const buf = await readFileAsBuffer(file);
          parsed = await parseXLSX(buf);
          processedFiles.push({ name: displayName, count: parsed.length });
        } else if (ext === 'odt' || ext === 'ods') {
          const buf = await readFileAsBuffer(file);
          parsed = await parseODT(buf);
          processedFiles.push({ name: displayName, count: parsed.length });
        } else if (ext === 'rtf') {
          const text = await readFileAsText(file);
          parsed = parseRTF(text);
          rawTextChunks.push(text);
          processedFiles.push({ name: displayName, count: parsed.length });
        } else if (ext === 'json') {
          const text = await readFileAsText(file);
          parsed = parseJSONStudents(text);
          processedFiles.push({ name: displayName, count: parsed.length });
        } else if (ext === 'html' || ext === 'htm' || ext === 'xml' || ext === 'xls') {
          const text = await readFileAsText(file);
          parsed = text.includes('<') ? parseHTMLOrXMLStudents(text) : parseDelimitedText(text);
          processedFiles.push({ name: displayName, count: parsed.length });
        } else {
          // Universal text fallback for .csv, .tsv, .txt, .md, .log, or any other text-based file
          const text = await readFileAsText(file);
          // Reject pure binary garbage with many null bytes
          if (/\x00{3,}/.test(text.slice(0, 512))) {
            unsupportedFiles.push(`${displayName} (binary format — export as PDF, DOCX, XLSX, CSV, or image)`);
            continue;
          }
          rawTextChunks.push(text);
          parsed = (text.includes(',') || text.includes('\t') || text.includes(';'))
            ? parseDelimitedText(text)
            : (global.ClassScanner ? global.ClassScanner.parseStudentLines(text) : parseDelimitedText(text));
          processedFiles.push({ name: displayName, count: parsed.length });
        }

        if (parsed.length) {
          allStudents.push(...parsed);
        }
      } catch (err) {
        unsupportedFiles.push(`${displayName} (${err.message})`);
      }
    }

    return {
      students: allStudents,
      processedFiles,
      imageFiles,
      unsupportedFiles,
      rawText: rawTextChunks.join('\n')
    };
  }

  function mergeStudentsIntoClass(cls, parsedStudents, updateExisting = true) {
    if (!cls.students) cls.students = [];
    const Store = global.ClassStore;
    let added = 0;
    let updated = 0;
    let skipped = 0;

    for (const item of parsedStudents) {
      const name = String(item.name || '').trim();
      if (!name) continue;
      const rollNo = String(item.rollNo || '').trim();

      let existing = cls.students.find(s => String(s.name || '').trim().toLowerCase() === name.toLowerCase());
      if (!existing && rollNo) {
        existing = cls.students.find(s =>
          String(s.rollNo || '').trim().toLowerCase() === rollNo.toLowerCase() &&
          /^student\s+/i.test(String(s.name || '').trim())
        );
      }

      if (existing) {
        if (updateExisting) {
          existing.name = name;
          if (rollNo) existing.rollNo = rollNo;
          if (item.contact) existing.contact = item.contact;
          if (item.tag) existing.tag = item.tag;
          if (item.notes) existing.notes = item.notes;
          updated++;
        } else {
          skipped++;
        }
      } else {
        const assignedRoll = rollNo || String(cls.students.length + 1);
        cls.students.push({
          id: Store.uid('st'),
          rollNo: assignedRoll,
          name,
          contact: item.contact || '',
          tag: item.tag || '',
          notes: item.notes || ''
        });
        added++;
      }
    }

    cls.strength = Math.max(cls.strength || 0, cls.students.length);
    return { added, updated, skipped };
  }

  function mergeStudentsAndMarksIntoClass(cls, parsedStudents, options = {}) {
    const updateExisting = options.updateExisting !== false;
    const importMarks = Boolean(options.importMarks);
    const criterionName = String(options.criterionName || 'Imported Marks').trim();
    const maxScore = Math.max(1, Number(options.maxScore) || 100);

    const stats = mergeStudentsIntoClass(cls, parsedStudents, updateExisting);
    let marksSaved = 0;

    const withMarks = parsedStudents.filter(s => s.marks !== null && s.marks !== undefined && !Number.isNaN(Number(s.marks)));
    if (importMarks && withMarks.length) {
      if (!cls.criteria) cls.criteria = [];
      let cr = cls.criteria.find(c => c.name.toLowerCase() === criterionName.toLowerCase());
      if (!cr) {
        const highestMark = Math.max(...withMarks.map(s => Number(s.marks) || 0));
        const smartMax = highestMark <= 10 ? 10 : highestMark <= 20 ? 20 : highestMark <= 25 ? 25 : highestMark <= 50 ? 50 : highestMark <= 100 ? 100 : highestMark;
        cr = {
          id: global.ClassStore.uid('cr'),
          name: criterionName,
          category: 'Imported',
          type: 'numeric',
          maxScore: options.maxScore ? Number(options.maxScore) : smartMax,
          weightPct: 20
        };
        cls.criteria.push(cr);
      }
      if (!cls.marks) cls.marks = {};
      for (const item of withMarks) {
        const roll = String(item.rollNo || '').trim().toLowerCase();
        const name = String(item.name || '').trim().toLowerCase();
        const st = cls.students.find(s => name && String(s.name || '').trim().toLowerCase() === name)
          || cls.students.find(s => roll && String(s.rollNo || '').trim().toLowerCase() === roll);
        if (st) {
          cls.marks[`${st.id}::${cr.id}`] = { value: Number(item.marks), note: 'Imported' };
          marksSaved++;
        }
      }
    }

    return { ...stats, marksSaved };
  }

  global.ClassImporter = {
    parseFilesForStudents,
    parseDelimitedText,
    mergeStudentsIntoClass,
    mergeStudentsAndMarksIntoClass,
    blobToDataUrl
  };
})(window);
