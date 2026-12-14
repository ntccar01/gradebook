
// Clean external score strings (e.g., Google Forms "85 / 100", "85分", "缺考" -> "缺", "公假"/"請假" -> "免")
function cleanExternalScoreToken(raw) {
  let s = String(raw ?? '').trim();
  if (!s) return '';
  if (s === '缺' || s === '缺考' || s.toUpperCase() === 'ABS') return '缺';
  if (s === '免' || s === '假' || s === '公假' || s === '請假' || s === '免計') return '免';
  // Google Forms quiz format: "85 / 100" or "85.5 / 100"
  const slashMatch = s.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*\d+(?:\.\d+)?$/);
  if (slashMatch) return slashMatch[1];
  // Trailing "分" e.g. "88分"
  const ptMatch = s.match(/^(-?\d+(?:\.\d+)?)\s*分$/);
  if (ptMatch) return ptMatch[1];
  return s;
}

function isPlausibleScoreValue(raw) {
  const cleaned = cleanExternalScoreToken(raw);
  if (!cleaned) return false;
  if (cleaned === '缺' || cleaned === '免') return true;
  const num = Number(cleaned);
  return !Number.isNaN(num) && Number.isFinite(num) && num >= 0 && num <= 100;
}

/**
 * Smart Student Matcher: matches an array of candidate key strings from an external row
 * against active students in `sheet` by:
 * 1) Exact studentId
 * 2) Exact name (ignoring spaces)
 * 3) Combined string containing known studentId or unique student name (e.g. "115002 陳大華" or "02 陳大華")
 * 4) Exact seatNo (only when allowSeatMatch is true and key is 1~2 digits or ends with "號")
 */
function findMatchingStudentIndex(sheet, keyTokens, allowSeatMatch = true) {
  const tokens = (Array.isArray(keyTokens) ? keyTokens : [keyTokens])
    .map(t => String(t ?? '').trim())
    .filter(Boolean);
  if (tokens.length === 0) return -1;

  // Pre-build normalized student records for active rows
  const activeRecords = [];
  const nameFreq = new Map();
  const seatFreq = new Map();
  sheet.students.forEach((stu, idx) => {
    const sid = String(stu.studentId ?? '').trim().toUpperCase();
    const nm = String(stu.name ?? '').replace(/\s+/g, '');
    const seatRaw = String(stu.seatNo ?? '').trim();
    const seatNum = /^\d+$/.test(seatRaw) ? parseInt(seatRaw, 10) : null;
    if (!sid && !nm && seatNum === null) return;
    activeRecords.push({ idx, sid, nm, seatNum });
    if (nm) nameFreq.set(nm, (nameFreq.get(nm) || 0) + 1);
    if (seatNum !== null) seatFreq.set(seatNum, (seatFreq.get(seatNum) || 0) + 1);
  });

  // Pass 1: Exact studentId
  for (const tok of tokens) {
    const up = tok.toUpperCase();
    const hit = activeRecords.find(r => r.sid && r.sid === up);
    if (hit) return hit.idx;
  }

  // Extract optional seat number hint from tokens for disambiguating duplicate names
  let seatHint = null;
  if (allowSeatMatch) {
    for (const tok of tokens) {
      const m = tok.match(/^0*(\d{1,2})號?$/);
      if (m) { seatHint = parseInt(m[1], 10); break; }
    }
  }

  // Pass 2: Exact student name (must be unique in class, or disambiguated by seatHint)
  for (const tok of tokens) {
    const cleanNm = tok.replace(/\s+/g, '');
    if (!cleanNm) continue;
    const freq = nameFreq.get(cleanNm) || 0;
    if (freq === 1) {
      const hit = activeRecords.find(r => r.nm === cleanNm);
      if (hit) return hit.idx;
    } else if (freq > 1 && seatHint !== null) {
      const narrowed = activeRecords.filter(r => r.nm === cleanNm && r.seatNum === seatHint);
      if (narrowed.length === 1) return narrowed[0].idx;
    }
  }

  // Pass 3: Combined string containing studentId or unique student name (e.g. Google Forms "02 陳大華")
  for (const tok of tokens) {
    const up = tok.toUpperCase();
    const cleanTok = tok.replace(/\s+/g, '');
    const idHit = activeRecords.find(r => r.sid && r.sid.length >= 4 && up.includes(r.sid));
    if (idHit) return idHit.idx;

    const nmHit = activeRecords.find(r => r.nm && r.nm.length >= 2 && nameFreq.get(r.nm) === 1 && cleanTok.includes(r.nm));
    if (nmHit) return nmHit.idx;
  }

  // Pass 4: Seat number match (only when unique seat number in class AND no conflicting name token was supplied)
  const hasNonSeatNameToken = tokens.some(tok => !/^0*\d{1,2}號?$/.test(tok));
  if (allowSeatMatch && !hasNonSeatNameToken) {
    for (const tok of tokens) {
      const m = tok.match(/^0*(\d{1,2})號?$/);
      if (m) {
        const sn = parseInt(m[1], 10);
        if (seatFreq.get(sn) === 1) {
          const hit = activeRecords.find(r => r.seatNum === sn);
          if (hit) return hit.idx;
        }
      }
    }
  }

  return -1;
}

