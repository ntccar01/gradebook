// ----- Single Student Adjust Modal UI -----
function openSingleAdjustModal(rIdx) {
  const sheet = getActiveSheet();
  const stu = sheet.students[rIdx];
  if (isExamBanned(stu)) {
    notify('此生目前備註為「扣考」，學期總成績依規定自動標註為 0 分。\n若需微調成績，請先將該生備註欄由「扣考」改回「空白」。');
    return;
  }
  editingStudentIdx = rIdx;

  const g = computeStudentGrades(sheet, stu);
  const th = g.thresholds;
  const stuLabel = `${stu.seatNo ? stu.seatNo + '號 ' : ''}${stu.studentId || ''} ${stu.name || '(未填姓名)'}${th.isIndig ? ' [原]' : ''}`.trim();
  document.getElementById('singleAdjTitle').textContent = `🎯 學期總成績微調｜${stuLabel}`;

  const curScore = g.finalScore ?? th.pass;
  document.getElementById('adjTargetScore').value = curScore;

  // Dynamic quick-pass button tailored to student's threshold (40 / 50 / 60)
  const quickBtn = document.getElementById('btnQuickPassScore');
  if (quickBtn) {
    quickBtn.textContent = th.isIndig ? `設為 ${th.pass} (${th.gradeLevel}年級原住民及格)` : `設為 ${th.pass} (及格)`;
    quickBtn.onclick = () => setQuickTargetScore(th.pass);
  }

  // Populate category select (default: practical -> 1 職業道德, academic -> 2 作業/平時)
  const catSel = document.getElementById('adjTargetCatSelect');
  const defCatIdx = sheet.type === 'practical' ? 1 : 2;
  catSel.innerHTML = sheet.categories.map((c, idx) => {
    const locked = isLockedExamCat(sheet, idx);
    return `<option value="${idx}" ${idx === defCatIdx ? 'selected' : ''} ${locked ? 'disabled' : ''}>${escHtml(c.title)}（佔 ${c.weight}%）${locked ? '｜考試成績・鎖定不調整' : ''}</option>`;
  }).join('');
  const reasonEl = document.getElementById('adjReasonInput');
  if (reasonEl) reasonEl.value = '';

  populateAdjTargetColSelect();
  document.getElementById('chkAllowCrossCat').checked = false;

  const hasSnapshot = stu.adjustment && stu.adjustment.mode !== 'none';
  document.getElementById('btnRestoreSingleOriginal').style.display = hasSnapshot ? 'inline-flex' : 'none';

  selectSingleAdjMode(stu.adjustment?.mode === 'override' ? 'override' : 'backcalc');

  const origInfo = hasSnapshot && stu.adjustment.originalRawFinal !== null
    ? `（微調前原始總分：<b>${stu.adjustment.originalRawFinal}</b> 分）`
    : '';
  document.getElementById('singleAdjCurrentSummary').innerHTML = `
    <div>適用評量標準：<b style="color:${th.isIndig ? '#0369a1' : '#334155'}">${escHtml(th.label)}</b></div>
    <div style="margin-top:3px;">目前帳面計算加權總和：<b>${g.hasAnyValidScore ? g.totalWeightedExact.toFixed(2) : '--'}</b>
    → 學期總成績：<b>${g.finalScore ?? '--'}</b> 分 ${origInfo}</div>
  `;

  openModal('singleAdjustModal');
  previewSingleBackcalc();
}

function populateAdjTargetColSelect() {
  const sheet = getActiveSheet();
  const cIdx = Number(document.getElementById('adjTargetCatSelect').value) || 0;
  const cat = sheet.categories[cIdx];
  const colSel = document.getElementById('adjTargetColSelect');

  let html = `<option value="auto_filled">平均微調本大項所有已填分欄位（推薦）</option>`;
  cat.cols.forEach((col, i) => {
    const label = (col.name || '').trim() || `空白欄 ${i + 1}`;
    html += `<option value="${col.id}">僅單獨調整「${escHtml(label)}」一欄</option>`;
  });
  colSel.innerHTML = html;
}

function selectSingleAdjMode(mode) {
  singleAdjMode = mode;
  document.getElementById('cardModeBackcalc').classList.toggle('selected', mode === 'backcalc');
  document.getElementById('cardModeOverride').classList.toggle('selected', mode === 'override');
  document.getElementById('backcalcOptionsArea').style.display = mode === 'backcalc' ? 'flex' : 'none';
  previewSingleBackcalc();
}

function setQuickTargetScore(val) {
  document.getElementById('adjTargetScore').value = val;
  previewSingleBackcalc();
}

function stepQuickTargetScore(delta) {
  const el = document.getElementById('adjTargetScore');
  const cur = Number(el.value) || 0;
  el.value = Math.max(0, Math.min(100, cur + delta));
  previewSingleBackcalc();
}

function previewSingleBackcalc() {
  const sheet = getActiveSheet();
  const stu = sheet.students[editingStudentIdx];
  if (!stu) return;

  const targetVal = Number(document.getElementById('adjTargetScore').value);
  const previewEl = document.getElementById('singleAdjPreviewResult');
  const applyBtn = document.getElementById('btnApplySingleAdj');

  if (!Number.isFinite(targetVal) || targetVal < 0 || targetVal > 100) {
    previewEl.innerHTML = `<span style="color:var(--danger); font-weight:700;">請輸入 0 ~ 100 之間的目標分數。</span>`;
    applyBtn.disabled = true;
    return;
  }

  if (singleAdjMode === 'override') {
    lastBackcalcPlan = null;
    applyBtn.disabled = false;
    previewEl.innerHTML = `將直接把該生「學期成績」指定為 <b>${roundHalfUp(targetVal)}</b> 分（前方各分項成績保持不變）。`;
    return;
  }

  // Simulate from original unadjusted scores if student was already back-calculated before!
  const workingStu = cloneStudentWithRestoredSnapshot(stu);
  const cIdx = Number(document.getElementById('adjTargetCatSelect').value) || 0;
  const colOpt = document.getElementById('adjTargetColSelect').value;
  const allowCross = document.getElementById('chkAllowCrossCat').checked;

  const plan = solveBackcalculation(sheet, workingStu, targetVal, cIdx, colOpt, allowCross);
  lastBackcalcPlan = plan;

  if (!plan.ok) {
    applyBtn.disabled = true;
    previewEl.innerHTML = `<span style="color:var(--danger); font-weight:700;">⚠️ ${escHtml(plan.reason)}</span>`;
    return;
  }

  applyBtn.disabled = false;
  const curFinalNow = computeStudentGrades(sheet, stu).finalScore;
  const dirTxt = (curFinalNow !== null && roundHalfUp(targetVal) < curFinalNow)
    ? `<div style="margin-bottom:6px;padding:6px 8px;border-radius:6px;background:#fff7ed;border:1px solid #fdba74;color:#9a3412;font-weight:700;">⬇ 調降：${curFinalNow} → ${roundHalfUp(targetVal)} 分。只會調整此學生的平時／職業道德等欄位，期中、期末與測驗成績不會被更動。</div>`
    : '';
  // Build before/after diff table
  const colNameLookup = {};
  sheet.categories.forEach(cat => cat.cols.forEach((c, idx) => {
    colNameLookup[c.id] = `${cat.title} - ${(c.name || '').trim() || ('欄位' + (idx + 1))}`;
  }));

  let rowsHtml = '';
  for (const [colId, newVal] of Object.entries(plan.newScoresMap)) {
    const oldVal = workingStu.scores[colId] ?? '(空白)';
    rowsHtml += `<tr>
      <td>${escHtml(colNameLookup[colId] || colId)}</td>
      <td>${escHtml(oldVal === '' ? '(空白)' : oldVal)}</td>
      <td style="font-weight:700; color:var(--purple);">${escHtml(newVal)}</td>
    </tr>`;
  }

  previewEl.innerHTML = `
    ${dirTxt}
    <div style="margin-bottom:6px; font-weight:700; color:var(--success);">
      ✅ 回推試算成功！調整後加權總和 = ${plan.totalExact.toFixed(2)} → 四捨五入學期成績 = <b>${roundHalfUp(targetVal)}</b> 分
      ${plan.paperMatches ? '（紙本小計相加亦 100% 吻合）' : ''}
    </div>
    <table class="mini-table">
      <thead><tr><th>回推調整欄位</th><th>原始分數</th><th>回推後分數</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}

function cloneStudentWithRestoredSnapshot(stu) {
  const copy = JSON.parse(JSON.stringify(stu));
  if (copy.adjustment?.mode === 'backcalc' && copy.adjustment.snapshotScores) {
    for (const [colId, oldVal] of Object.entries(copy.adjustment.snapshotScores)) {
      if (oldVal === null || oldVal === undefined || oldVal === '') delete copy.scores[colId];
      else copy.scores[colId] = oldVal;
    }
  }
  return copy;
}

function applySingleAdjustment() {
  const sheet = getActiveSheet();
  const stu = sheet.students[editingStudentIdx];
  if (!stu) return;
  const target = roundHalfUp(Number(document.getElementById('adjTargetScore').value));
  const reasonEl = document.getElementById('adjReasonInput');
  const reason = reasonEl ? reasonEl.value.trim() : '';
  // 以「尚未套用目前微調」的原始狀態作為比較基準
  const preStu = cloneStudentWithRestoredSnapshot(stu);
  const curFinal = computeStudentGrades(sheet, stu).finalScore;
  const isLowering = curFinal !== null && target < curFinal;
  if (isLowering) {
    const who = `${stu.seatNo ? stu.seatNo + '號 ' : ''}${stu.name || stu.studentId || '此學生'}`;
    if (!confirm(`確定要把「${who}」的學期總成績由 ${curFinal} 分調降為 ${target} 分嗎？\n\n影響 1 位學生；只調整其平時／職業道德等欄位，期中、期末與測驗成績不會變動。\n此操作會寫入調分紀錄，之後仍可用「還原原始分數」復原。`)) return;
  }
  pushUndoSnapshot('微調單一學生學期總分');
  const auditBefore = auditSnap(sheet, stu);

  // First restore any prior backcalc snapshot cleanly so original baseline is never lost
  if (stu.adjustment?.mode === 'backcalc' && stu.adjustment.snapshotScores) {
    for (const [colId, oldVal] of Object.entries(stu.adjustment.snapshotScores)) {
      if (oldVal === '' || oldVal === null) delete stu.scores[colId];
      else stu.scores[colId] = oldVal;
    }
  }

  const baseGrade = computeStudentGrades(sheet, stu);
  const origFinal = baseGrade.calcRoundedFinal;

  if (singleAdjMode === 'override') {
    stu.adjustment = {
      mode: 'override',
      targetScore: target,
      originalRawFinal: origFinal,
      snapshotScores: null
    };
  } else {
    if (!lastBackcalcPlan || !lastBackcalcPlan.ok) return;
    const snapshot = {};
    for (const colId of Object.keys(lastBackcalcPlan.newScoresMap)) {
      snapshot[colId] = stu.scores[colId] ?? '';
      stu.scores[colId] = lastBackcalcPlan.newScoresMap[colId];
    }
    stu.adjustment = {
      mode: 'backcalc',
      targetScore: target,
      originalRawFinal: origFinal,
      snapshotScores: snapshot
    };
  }

  const action = singleAdjMode === 'override' ? 'override' : (isLowering ? 'lower' : 'backcalc');
  auditCommit(sheet, stu, auditBefore, action, reason);
  saveState();
  closeModal('singleAdjustModal');
  renderAll();
  notify(isLowering ? `已調降為 ${target} 分，並寫入調分紀錄。` : `已調整為 ${target} 分，並寫入調分紀錄。`, 'success');
}

function restoreStudentOriginalScores(idx = null) {
  const sheet = getActiveSheet();
  const rIdx = idx !== null ? idx : editingStudentIdx;
  const stu = sheet.students[rIdx];
  if (!stu || !stu.adjustment) return;
  const auditBefore = auditSnap(sheet, stu);

  if (stu.adjustment.mode === 'backcalc' && stu.adjustment.snapshotScores) {
    for (const [colId, oldVal] of Object.entries(stu.adjustment.snapshotScores)) {
      if (oldVal === '' || oldVal === null) delete stu.scores[colId];
      else stu.scores[colId] = oldVal;
    }
  }
  stu.adjustment = { mode: 'none', targetScore: null, originalRawFinal: null, snapshotScores: null };
  auditCommit(sheet, stu, auditBefore, 'restore', '');
  saveState();
  if (idx === null) closeModal('singleAdjustModal');
  renderAll();
}

// ----- Batch Adjustment & 55~59 Borderline Rescue Modal -----
function openBatchAdjustModal() {
  renderBorderlineRescueList();
  openModal('batchAdjustModal');
}

function renderBorderlineRescueList() {
  const sheet = getActiveSheet();
  const candidates = [];
  sheet.students.forEach((stu, rIdx) => {
    if (stu.excluded || isExamBanned(stu)) return;
    const g = computeStudentGrades(sheet, stu);
    const th = g.thresholds;
    if (g.finalScore !== null && g.finalScore >= th.rescueMin && g.finalScore < th.pass) {
      candidates.push({ rIdx, stu, g, th });
    }
  });

  const area = document.getElementById('borderlineListArea');
  if (candidates.length === 0) {
    area.innerHTML = `<div class="preview-box" style="color:var(--muted);">目前本表沒有距及格線差 1 ~ 5 分的邊緣待救學生（一般生 55~59／高一原 35~39／高二原 45~49）。</div>`;
    return;
  }

  let rows = '';
  for (const item of candidates) {
    const idBadge = item.th.isIndig ? `<span style="color:#0369a1;font-weight:700;">原 (${item.th.pass}及格)</span>` : `一般 (60及格)`;
    rows += `<tr>
      <td>${escHtml(item.stu.seatNo)}</td>
      <td>${escHtml(item.stu.studentId)}</td>
      <td><b>${escHtml(item.stu.name)}</b></td>
      <td>${idBadge}</td>
      <td style="color:var(--warn); font-weight:700;">${item.g.finalScore} 分 (${item.g.totalWeightedExact.toFixed(1)})</td>
      <td>
        <button class="btn btn-purple btn-sm" onclick="rescueStudentToPass(${item.rIdx})">一鍵回推至 ${item.th.pass} 分</button>
      </td>
    </tr>`;
  }

  area.innerHTML = `
    <div style="margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
      <span>共發現 <b>${candidates.length}</b> 位距個人及格線差 1~5 分的學生：</span>
      <button class="btn btn-primary btn-sm" onclick="rescueAllBorderlineToPass()">✨ 全部一鍵回推拉升至各生及格分</button>
    </div>
    <table class="mini-table">
      <thead><tr><th>座號</th><th>學號</th><th>姓名</th><th>身分與及格線</th><th>目前總分</th><th>操作</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function rescueStudentToPass(rIdx, pushUndo = true) {
  const sheet = getActiveSheet();
  const stu = sheet.students[rIdx];
  if (isExamBanned(stu)) return false;
  const th = getStudentThresholds(sheet, stu);
  const targetPass = th.pass;
  const defCatIdx = sheet.type === 'practical' ? 1 : 2;
  const workingStu = cloneStudentWithRestoredSnapshot(stu);
  const plan = solveBackcalculation(sheet, workingStu, targetPass, defCatIdx, 'auto_filled', true);
  if (!plan.ok) {
    notify(`學生 ${stu.name} 無法自動回推至 ${targetPass} 分：${plan.reason}`);
    return false;
  }

  if (pushUndo) pushUndoSnapshot('補救至及格');
  const auditBefore = auditSnap(sheet, stu);
  if (stu.adjustment?.mode === 'backcalc' && stu.adjustment.snapshotScores) {
    for (const [colId, oldVal] of Object.entries(stu.adjustment.snapshotScores)) {
      if (oldVal === '') delete stu.scores[colId];
      else stu.scores[colId] = oldVal;
    }
  }
  const origFinal = computeStudentGrades(sheet, stu).calcRoundedFinal;
  const snapshot = {};
  for (const [colId, newVal] of Object.entries(plan.newScoresMap)) {
    snapshot[colId] = stu.scores[colId] ?? '';
    stu.scores[colId] = newVal;
  }
  stu.adjustment = {
    mode: 'backcalc',
    targetScore: targetPass,
    originalRawFinal: origFinal,
    snapshotScores: snapshot
  };
  auditCommit(sheet, stu, auditBefore, 'rescue', `補救至及格 ${targetPass} 分`);
  saveState();
  renderAll();
  renderBorderlineRescueList();
  return true;
}

function rescueAllBorderlineToPass() {
  const sheet = getActiveSheet();
  const affected = [];
  sheet.students.forEach((stu) => {
    if (stu.excluded || isExamBanned(stu)) return;
    const g = computeStudentGrades(sheet, stu);
    if (g.finalScore !== null && g.finalScore >= g.thresholds.rescueMin && g.finalScore < g.thresholds.pass) {
      affected.push(`${stu.seatNo ? stu.seatNo + '號 ' : ''}${stu.name || stu.studentId || '(未填姓名)'}：${g.finalScore} → ${g.thresholds.pass}`);
    }
  });
  if (affected.length === 0) { notify('目前沒有需要補救的學生。'); return; }
  const preview = affected.slice(0, 12).join('\n') + (affected.length > 12 ? `\n…… 另有 ${affected.length - 12} 位` : '');
  if (!confirm(`即將調整 ${affected.length} 位學生的平時／職業道德等分數（考試成績不動）：\n\n${preview}\n\n每筆變動都會寫入調分紀錄，確定執行？`)) return;
  pushUndoSnapshot('全部邊緣學生補救至及格');
  let count = 0;
  sheet.students.forEach((stu, rIdx) => {
    if (stu.excluded || isExamBanned(stu)) return;
    const g = computeStudentGrades(sheet, stu);
    if (g.finalScore !== null && g.finalScore >= g.thresholds.rescueMin && g.finalScore < g.thresholds.pass) {
      if (rescueStudentToPass(rIdx, false)) count++;
    }
  });
  notify(`已完成 ${count} 位邊緣學生自動回推至及格分數！`);
}

function applyBatchDeltaBackcalc() {
  const delta = roundHalfUp(Number(document.getElementById('batchDeltaInput').value) || 0);
  if (delta === 0) return;
  const sheet = getActiveSheet();
  const defCatIdx = sheet.type === 'practical' ? 1 : 2;
  let updated = 0;
  const eligible = sheet.students.filter(stu => !stu.excluded && !isExamBanned(stu) &&
    computeStudentGrades(sheet, cloneStudentWithRestoredSnapshot(stu)).calcRoundedFinal !== null).length;
  if (eligible === 0) { notify('本表沒有可調整的學生。'); return; }
  if (!confirm(`即將對全班 ${eligible} 位學生的總分${delta > 0 ? '加' : '減'} ${Math.abs(delta)} 分，並調整其平時／職業道德等欄位（考試成績不動）。\n\n影響 ${eligible} 位學生，每筆變動都會寫入調分紀錄。確定執行？`)) return;
  pushUndoSnapshot('全班加減分（自動回推）');

  sheet.students.forEach((stu) => {
    if (stu.excluded || isExamBanned(stu)) return;
    const workingStu = cloneStudentWithRestoredSnapshot(stu);
    const baseG = computeStudentGrades(sheet, workingStu);
    if (baseG.calcRoundedFinal === null) return;

    const target = Math.max(0, Math.min(100, baseG.calcRoundedFinal + delta));
    const plan = solveBackcalculation(sheet, workingStu, target, defCatIdx, 'auto_filled', true);
    if (!plan.ok) return;

    const auditBefore = auditSnap(sheet, stu);
    if (stu.adjustment?.mode === 'backcalc' && stu.adjustment.snapshotScores) {
      for (const [colId, oldVal] of Object.entries(stu.adjustment.snapshotScores)) {
        if (oldVal === '') delete stu.scores[colId];
        else stu.scores[colId] = oldVal;
      }
    }
    const snapshot = {};
    for (const [colId, newVal] of Object.entries(plan.newScoresMap)) {
      snapshot[colId] = stu.scores[colId] ?? '';
      stu.scores[colId] = newVal;
    }
    stu.adjustment = {
      mode: 'backcalc',
      targetScore: target,
      originalRawFinal: baseG.calcRoundedFinal,
      snapshotScores: snapshot
    };
    auditCommit(sheet, stu, auditBefore, 'batch-delta', `全班${delta > 0 ? '加' : '減'} ${Math.abs(delta)} 分`);
    updated++;
  });

  saveState();
  renderAll();
  renderBorderlineRescueList();
  notify(`已對全班 ${updated} 位學生完成總分 ${delta > 0 ? '+' + delta : delta} 分之自動回推！`);
}

function restoreAllStudentsOriginal() {
  const sheet0 = getActiveSheet();
  const n = sheet0.students.filter(st => st.adjustment && st.adjustment.mode !== 'none').length;
  if (n === 0) { notify('本表沒有已微調的學生。'); return; }
  if (!confirm(`確定要將本表 ${n} 位已微調學生還原至微調前的原始分數嗎？（影響 ${n} 位學生，並寫入調分紀錄）`)) return;
  pushUndoSnapshot('全部還原原始分數');
  const sheet = getActiveSheet();
  sheet.students.forEach((_, idx) => restoreStudentOriginalScores(idx));
  renderBorderlineRescueList();
}

