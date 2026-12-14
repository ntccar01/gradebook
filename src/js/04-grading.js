// ----- Score Parsing & Calculation Engine -----
function parseCellScore(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { kind: 'empty', val: null, invalid: false };
  if (s === '缺' || s.toUpperCase() === 'ABS') return { kind: 'absent', val: 0, invalid: false };
  if (s === '免' || s === '免試' || s === '假' || s === '-') return { kind: 'excused', val: null, invalid: false };
  const num = Number(s);
  if (!Number.isNaN(num) && Number.isFinite(num)) {
    if (num < 0 || num > 100) {
      return { kind: 'invalid', val: null, invalid: true };
    }
    return { kind: 'number', val: num, invalid: false };
  }
  return { kind: 'invalid', val: null, invalid: true };
}

function normalizeScoreForExcelExport(raw) {
  const p = parseCellScore(raw);
  if (p.kind === 'absent') return 0;
  if (p.kind === 'number') return p.val;
  if (p.kind === 'excused') return String(raw ?? '').trim();
  return '';
}

function computeStudentGrades(sheet, stu) {
  const catResults = [];
  let hasAnyValidScore = false;
  let totalWeightedExact = 0;

  for (let cIdx = 0; cIdx < sheet.categories.length; cIdx++) {
    const cat = sheet.categories[cIdx];
    const w = Number(cat.weight) || 0;
    let sum = 0;
    let count = 0;

    for (const col of cat.cols) {
      const p = parseCellScore(stu.scores[col.id]);
      if (p.kind === 'number' || p.kind === 'absent') {
        sum += p.val;
        count++;
      }
    }

    if (count > 0) {
      hasAnyValidScore = true;
      const rawAvg = sum / count;
      const weightedExact = rawAvg * (w / 100);
      totalWeightedExact += weightedExact;
      catResults.push({
        hasScore: true,
        count,
        rawAvg,
        weightedExact,
        weightedDisp1: round1(weightedExact).toFixed(1),
        rawAvgDisp1: round1(rawAvg).toFixed(1),
        rawAvgDisp0: String(roundHalfUp(rawAvg))
      });
    } else {
      catResults.push({
        hasScore: false,
        count: 0,
        rawAvg: null,
        weightedExact: 0,
        weightedDisp1: '',
        rawAvgDisp1: '',
        rawAvgDisp0: ''
      });
    }
  }

  const calcRoundedFinal = hasAnyValidScore ? roundHalfUp(totalWeightedExact) : null;
  const banned = isExamBanned(stu);
  const thresholds = getStudentThresholds(sheet, stu);
  let finalScore = calcRoundedFinal;
  const adj = stu.adjustment || { mode: 'none' };

  if (banned) {
    finalScore = 0;
  } else if (adj.mode === 'override' && adj.targetScore !== null && adj.targetScore !== '') {
    finalScore = Number(adj.targetScore);
  }

  return {
    hasAnyValidScore,
    isBanned: banned,
    thresholds,
    catResults,
    totalWeightedExact,
    calcRoundedFinal,
    finalScore
  };
}

function isStudentActiveRow(stu, gradeInfo) {
  const hasIdentity = Boolean((stu.studentId || '').trim() || (stu.name || '').trim());
  return hasIdentity || gradeInfo.hasAnyValidScore || gradeInfo.isBanned;
}

// Check which assessment columns are completely unused (blank name AND no student has any input in it)
function getUnusedColIds(sheet) {
  const unused = new Set();
  for (const cat of sheet.categories) {
    for (const col of cat.cols) {
      const hasName = Boolean((col.name || '').trim());
      if (hasName) continue;
      let hasData = false;
      for (const stu of sheet.students) {
        if (String(stu.scores[col.id] ?? '').trim() !== '') {
          hasData = true;
          break;
        }
      }
      if (!hasData) unused.add(col.id);
    }
  }
  return unused;
}

