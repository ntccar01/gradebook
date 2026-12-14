// =========================================================================
//   OPTION B: AUTOMATIC BACK-CALCULATION ENGINE (自動回推平時/職業道德分數)
// =========================================================================

// 考試成績鎖定：回推、補救及格、調降一律不得更動這些大項的分數。
//   學科成績冊：期中考、期末考（大項 0、1）；實習成績冊：相關知識（期中測驗、期末測驗、工安測驗，大項 2）。
function getLockedExamCatIdxs(sheet) {
  return sheet && sheet.type === 'academic' ? [0, 1] : [2];
}
function isLockedExamCat(sheet, catIdx) {
  return getLockedExamCatIdxs(sheet).includes(catIdx);
}

/**
 * Finds clean integer scores in [0, 100] for target columns so that:
 * 1. Exact formula ROUND(S1 + S2 + S3, 0) === targetFinal
 * 2. Paper 1-decimal sum ROUND(round1(S1) + round1(S2) + round1(S3), 0) === targetFinal (whenever achievable)
 * 3. Total weighted sum is as close to targetFinal.0 as possible, with minimal score distortion.
 */
function solveBackcalculation(sheet, stu, targetFinal, catIdx, colOption = 'auto_filled', allowCrossCat = false) {
  const target = Math.max(0, Math.min(100, roundHalfUp(Number(targetFinal))));
  const cat = sheet.categories[catIdx];
  const wCat = Number(cat.weight) || 0;
  if (isLockedExamCat(sheet, catIdx)) {
    return { ok: false, reason: `「${cat.title}」屬於考試成績，系統不會自動調整。請改選「平時／作業／職業道德」等項目，或勾選「連同其他大項一併微調」（仍不會動到考試成績）。` };
  }
  if (wCat <= 0) {
    return { ok: false, reason: `「${cat.title}」配分比例為 0%，無法用於回推分數。` };
  }

  // Determine which columns in catIdx are adjustable vs fixed
  let adjustableCols = [];
  if (colOption === 'auto_filled') {
    adjustableCols = cat.cols.filter(col => {
      const p = parseCellScore(stu.scores[col.id]);
      return p.kind === 'number' || p.kind === 'absent';
    });
    // If student has no filled scores in this category yet, pick named cols (or first col)
    if (adjustableCols.length === 0) {
      const named = cat.cols.filter(col => (col.name || '').trim() !== '');
      adjustableCols = named.length > 0 ? [named[0]] : [cat.cols[0]];
    }
  } else {
    const found = cat.cols.find(c => c.id === colOption);
    adjustableCols = found ? [found] : [cat.cols[0]];
  }

  const adjIds = new Set(adjustableCols.map(c => c.id));

  // Fixed numeric columns inside the same category
  let fixedSum = 0;
  let fixedCount = 0;
  for (const col of cat.cols) {
    if (adjIds.has(col.id)) continue;
    const p = parseCellScore(stu.scores[col.id]);
    if (p.kind === 'number' || p.kind === 'absent') {
      fixedSum += p.val;
      fixedCount++;
    }
  }

  // Other categories exact & 1-decimal sums
  let otherExactSum = 0;
  let otherRound1Sum = 0;
  sheet.categories.forEach((otherCat, idx) => {
    if (idx === catIdx) return;
    let s = 0, cnt = 0;
    for (const col of otherCat.cols) {
      const p = parseCellScore(stu.scores[col.id]);
      if (p.kind === 'number' || p.kind === 'absent') {
        s += p.val;
        cnt++;
      }
    }
    if (cnt > 0) {
      const we = (s / cnt) * ((Number(otherCat.weight) || 0) / 100);
      otherExactSum += we;
      otherRound1Sum += round1(we);
    }
  });

  const m = adjustableCols.length;
  const totalDenom = m + fixedCount;
  const baseScores = adjustableCols.map(col => {
    const p = parseCellScore(stu.scores[col.id]);
    return (p.kind === 'number' || p.kind === 'absent') ? Math.max(0, Math.min(100, roundHalfUp(p.val))) : 70;
  });
  const currentSumX = baseScores.reduce((a, b) => a + b, 0);

  // Search all possible integer sums X in [0, 100 * m]
  let bestCandidate = null;
  for (let X = 0; X <= 100 * m; X++) {
    const catAvg = (X + fixedSum) / totalDenom;
    const catWeighted = catAvg * (wCat / 100);
    const totalExact = otherExactSum + catWeighted;
    if (roundHalfUp(totalExact) !== target) continue;

    const totalRound1 = otherRound1Sum + round1(catWeighted);
    const paperMatches = (roundHalfUp(totalRound1) === target);
    const distCenter = Math.abs(totalExact - target);
    const distMove = Math.abs(X - currentSumX);

    // Score candidate: prioritize paperMatches, then closeness to target.0, then smallest change
    const cost = (paperMatches ? 0 : 1000) + distCenter * 10 + distMove * 0.001;
    if (!bestCandidate || cost < bestCandidate.cost) {
      bestCandidate = { X, catAvg, catWeighted, totalExact, paperMatches, cost };
    }
  }

  if (bestCandidate) {
    const distributed = distributeIntegerSum(baseScores, bestCandidate.X);
    const newScoresMap = {};
    adjustableCols.forEach((col, i) => {
      newScoresMap[col.id] = String(distributed[i]);
    });
    return {
      ok: true,
      newScoresMap,
      totalExact: bestCandidate.totalExact,
      paperMatches: bestCandidate.paperMatches,
      usedCrossCat: false
    };
  }

  // Try 1-decimal step within single category if integer sum skipped over narrow high-weight window
  for (let X10 = 0; X10 <= 1000 * m; X10++) {
    const X = X10 / 10;
    const catAvg = (X + fixedSum) / totalDenom;
    const catWeighted = catAvg * (wCat / 100);
    const totalExact = otherExactSum + catWeighted;
    if (roundHalfUp(totalExact) === target) {
      const perCol = round1(X / m);
      const newScoresMap = {};
      adjustableCols.forEach(col => { newScoresMap[col.id] = String(perCol); });
      return {
        ok: true,
        newScoresMap,
        totalExact,
        paperMatches: roundHalfUp(otherRound1Sum + round1(catWeighted)) === target,
        usedCrossCat: false
      };
    }
  }

  // If still unreachable (clamped by 0 or 100) and allowCrossCat is enabled: adjust across all active categories!
  if (allowCrossCat) {
    return solveCrossCategoryBackcalc(sheet, stu, target);
  }

  // Compute min & max reachable final grade using only this category
  const minW = (fixedSum / totalDenom) * (wCat / 100);
  const maxW = ((100 * m + fixedSum) / totalDenom) * (wCat / 100);
  const minFinal = roundHalfUp(otherExactSum + minW);
  const maxFinal = roundHalfUp(otherExactSum + maxW);

  return {
    ok: false,
    minFinal,
    maxFinal,
    reason: `僅調整所選欄位（0~100分範圍內），學期成績可達範圍為 ${minFinal} ~ ${maxFinal} 分，無法單靠此項達到 ${target} 分。可勾選上方「允許自動連同其他大項一併微調」或改用直接指定總分。`
  };
}

function distributeIntegerSum(baseArr, targetSum) {
  const res = baseArr.map(v => Math.max(0, Math.min(100, roundHalfUp(v))));
  let cur = res.reduce((a, b) => a + b, 0);
  let guard = 0;
  while (cur !== targetSum && guard++ < 20000) {
    if (cur < targetSum) {
      // Pick eligible cell (<100) with lowest current value to raise evenly
      let pick = -1;
      for (let i = 0; i < res.length; i++) {
        if (res[i] < 100 && (pick === -1 || res[i] < res[pick])) pick = i;
      }
      if (pick === -1) break;
      res[pick]++;
      cur++;
    } else {
      // Pick eligible cell (>0) with highest current value to lower evenly
      let pick = -1;
      for (let i = 0; i < res.length; i++) {
        if (res[i] > 0 && (pick === -1 || res[i] > res[pick])) pick = i;
      }
      if (pick === -1) break;
      res[pick]--;
      cur--;
    }
  }
  return res;
}

function solveCrossCategoryBackcalc(sheet, stu, target) {
  // 跨大項調整：只動「平時／作業／職業道德／實習技能」等非考試大項；考試大項（見 getLockedExamCatIdxs）原分數不動。
  const lockedIdx = new Set(getLockedExamCatIdxs(sheet));
  const lockedWeighted = {};
  const catColGroups = sheet.categories.map((cat, idx) => {
    const filled = cat.cols.filter(col => {
      const p = parseCellScore(stu.scores[col.id]);
      return p.kind === 'number' || p.kind === 'absent';
    });
    if (lockedIdx.has(idx)) {
      // 鎖定的大項：以目前實際分數計算固定貢獻值，不納入可調欄位
      let sum = 0;
      filled.forEach(col => { sum += parseCellScore(stu.scores[col.id]).val; });
      lockedWeighted[idx] = filled.length > 0 ? (sum / filled.length) * ((Number(cat.weight) || 0) / 100) : 0;
      return [];
    }
    if (filled.length > 0) return filled;
    const named = cat.cols.filter(c => (c.name || '').trim() !== '');
    return named.length > 0 ? [named[0]] : [cat.cols[0]];
  });

  const curMap = {};
  catColGroups.flat().forEach(col => {
    const p = parseCellScore(stu.scores[col.id]);
    curMap[col.id] = (p.kind === 'number' || p.kind === 'absent') ? Math.max(0, Math.min(100, roundHalfUp(p.val))) : 60;
  });

  const evalTotal = (map) => {
    let total = 0;
    sheet.categories.forEach((cat, idx) => {
      const cols = catColGroups[idx];
      if (cols.length === 0) { total += lockedWeighted[idx] || 0; return; }
      const avg = cols.reduce((acc, c) => acc + map[c.id], 0) / cols.length;
      total += avg * ((Number(cat.weight) || 0) / 100);
    });
    return total;
  };

  // 優先調整預設的平時／職業道德大項，再依序動用其他非考試大項
  const defaultCatIdx = sheet.type === 'practical' ? 1 : 2;
  const orderCats = [defaultCatIdx, ...sheet.categories.map((_, i) => i).filter(i => i !== defaultCatIdx)]
    .filter(i => !lockedIdx.has(i));

  let guard = 0;
  while (roundHalfUp(evalTotal(curMap)) !== target && guard++ < 5000) {
    const curTotal = evalTotal(curMap);
    const needUp = curTotal < target;
    let moved = false;

    for (const cIdx of orderCats) {
      const cols = catColGroups[cIdx];
      let pick = null;
      for (const col of cols) {
        if (needUp && curMap[col.id] < 100) {
          if (!pick || curMap[col.id] < curMap[pick.id]) pick = col;
        } else if (!needUp && curMap[col.id] > 0) {
          if (!pick || curMap[col.id] > curMap[pick.id]) pick = col;
        }
      }
      if (pick) {
        curMap[pick.id] += needUp ? 1 : -1;
        moved = true;
        break;
      }
    }
    if (!moved) break;
  }

  const finalTot = evalTotal(curMap);
  if (roundHalfUp(finalTot) === target) {
    const newScoresMap = {};
    for (const [k, v] of Object.entries(curMap)) newScoresMap[k] = String(v);
    return {
      ok: true,
      newScoresMap,
      totalExact: finalTot,
      paperMatches: true,
      usedCrossCat: true
    };
  }
  // 無法達成：算出「考試成績不動」時可到達的範圍，讓老師知道最低／最高能調到幾分
  const lowMap = {}, highMap = {};
  Object.keys(curMap).forEach(k => { lowMap[k] = 0; highMap[k] = 100; });
  const minFinal = roundHalfUp(evalTotal(lowMap));
  const maxFinal = roundHalfUp(evalTotal(highMap));
  return {
    ok: false,
    minFinal,
    maxFinal,
    reason: `考試成績（期中／期末／測驗）不會被更動，其餘項目全部調整後，學期成績只能落在 ${minFinal} ~ ${maxFinal} 分，無法達到 ${target} 分。`
  };
}
