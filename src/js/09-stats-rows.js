// ----- Header & Weight Updates -----
function updateCategoryWeight(cIdx, rawVal) {
  const sheet = getActiveSheet();
  const num = Number(rawVal);
  sheet.categories[cIdx].weight = Number.isFinite(num) ? Math.max(0, Math.min(100, num)) : 0;
  saveState();
  renderAll();
}

function updateSubColName(cIdx, colIdx, newName) {
  const sheet = getActiveSheet();
  sheet.categories[cIdx].cols[colIdx].name = newName.replace(/\r?\n/g, '');
  saveState();
  renderTable();
  renderStatsAndAlerts();
}

// ----- Statistics & Compliance Alerts -----
function checkStudentMatchesFilter(stu, g) {
  if (stu.excluded || g.finalScore === null) return false;
  const th = g.thresholds;
  if (activeFilterMode === 'makeup') return !g.isBanned && g.finalScore >= th.makeup && g.finalScore < th.pass;
  if (activeFilterMode === 'deadfail') return g.isBanned || g.finalScore < th.makeup;
  if (activeFilterMode === 'rescue') return !g.isBanned && g.finalScore >= th.rescueMin && g.finalScore < th.pass;
  return true;
}

function toggleStatFilter(mode) {
  activeFilterMode = (activeFilterMode === mode) ? 'all' : mode;
  renderTable();
  renderStatsAndAlerts();
}

function renderStatsAndAlerts() {
  const sheet = getActiveSheet();
  const gl = Number(sheet.meta.gradeLevel) || 1;
  const indigPass = gl === 1 ? 40 : (gl === 2 ? 50 : 60);
  const indigMakeup = gl === 1 ? 30 : 40;

  let gradedCount = 0;
  let sumFinal = 0;
  let passCount = 0;
  let makeupCount = 0;
  let deadfailCount = 0;
  let banCount = 0;
  let rescueCount = 0;
  let indigCount = 0;
  let invalidCellCount = 0;
  let textInvalidCount = 0;

  for (const stu of sheet.students) {
    for (const val of Object.values(stu.scores)) {
      if (parseCellScore(val).invalid) {
        invalidCellCount++;
        if (isNonNumericInvalidScore(val)) textInvalidCount++;
      }
    }
    if (stu.excluded) continue;
    if (isIndigenousStudent(stu)) indigCount++;

    const g = computeStudentGrades(sheet, stu);
    if (g.finalScore !== null) {
      const th = g.thresholds;
      gradedCount++;
      sumFinal += g.finalScore; // 扣考生 0 分照常計入總平均與母數
      if (g.isBanned) {
        banCount++;
        deadfailCount++;
      } else if (g.finalScore >= th.pass) {
        passCount++;
      } else if (g.finalScore >= th.makeup) {
        makeupCount++;
      } else {
        deadfailCount++;
      }

      if (!g.isBanned && g.finalScore >= th.rescueMin && g.finalScore < th.pass) {
        rescueCount++;
      }
    }
  }

  const avgStr = gradedCount > 0 ? (sumFinal / gradedCount).toFixed(1) : '--';
  const passRateStr = gradedCount > 0 ? ((passCount / gradedCount) * 100).toFixed(1) + '%' : '--';
  const stdTip = `一般生60及格(40補考)；本表設定${gl}年級原住民「原」為${indigPass}及格(${indigMakeup}補考)`;

  document.getElementById('statsContainer').innerHTML = `
    <span class="stat-chip" title="含原住民註記「原」共 ${indigCount} 人">👥 已評分：${gradedCount} 人${indigCount > 0 ? ` (含原${indigCount})` : ''}</span>
    <span class="stat-chip" title="扣考 0 分生亦列入全班平均計算">📈 全班總平均：${avgStr}</span>
    <span class="stat-chip stat-pass" title="${escHtml(stdTip)}">✅ 及格：${passCount} 人 (${passRateStr})</span>
    <span class="stat-chip stat-warn clickable ${activeFilterMode === 'makeup' ? 'active-filter' : ''}"
          onclick="toggleStatFilter('makeup')" title="點擊高亮可補考名單（${escHtml(stdTip)}）">
      ⚠️ 補考預警：${makeupCount} 人
    </span>
    <span class="stat-chip stat-danger clickable ${activeFilterMode === 'deadfail' ? 'active-filter' : ''}"
          onclick="toggleStatFilter('deadfail')" title="點擊高亮未達補考底線與扣考名單（目前含扣考 ${banCount} 人）">
      🚨 未達補考/扣考：${deadfailCount} 人${banCount > 0 ? ` (扣考${banCount})` : ''}
    </span>
    <span class="stat-chip stat-rescue clickable ${activeFilterMode === 'rescue' ? 'active-filter' : ''}"
          onclick="toggleStatFilter('rescue')" title="點擊高亮距該生及格線差 1~5 分之邊緣名單（一般生55~59 / 高一原35~39 / 高二原45~49）">
      🪄 邊緣待救：${rescueCount} 人
    </span>
    ${activeFilterMode !== 'all' ? `<button class="btn btn-outline btn-sm" onclick="toggleStatFilter('all')">清除篩選高亮</button>` : ''}
  `;

  // Alerts: Weight sum != 100%, invalid score input, Practical report < 10% check
  const alerts = [];
  const totalWeight = sheet.categories.reduce((acc, c) => acc + (Number(c.weight) || 0), 0);
  if (Math.abs(totalWeight - 100) > 0.01) {
    alerts.push({
      type: 'warn',
      msg: `⚠️ 注意：目前三大項配分比例總和為 ${totalWeight}%（並非 100%），請確認表頭配分百分比設定是否正確。`
    });
  }

  if (invalidCellCount > 0) {
    const shiftBtnHtml = textInvalidCount > 0
      ? `<button class="btn btn-primary btn-sm" onclick="shiftScoresLeftOverInvalidCol()" title="僅針對誤貼文字（如姓名）之列，確認後清除該文字並把右側成績往左移回 1 欄">⬅️ 清除誤貼文字並將右側成績往左移回 1 欄</button>`
      : '';
    alerts.push({
      type: 'warn',
      html: `
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;width:100%;">
          <span>🚨 發現 <b>${invalidCellCount}</b> 格成績超出 0~100 範圍或格式有誤（已標紅框，不計入平均）！（缺考請填「缺」、免計請填「免」）</span>
          <span style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" onclick="clearAllInvalidScoreCells()">🧹 一鍵清除紅框錯誤格</button>
            ${shiftBtnHtml}
          </span>
        </div>`
    });
  }

  // Practical report >= 10% check
  if (sheet.type === 'practical') {
    const skillCat = sheet.categories[0];
    const activeCols = skillCat.cols.filter(col =>
      sheet.students.some(stu => {
        const p = parseCellScore(stu.scores[col.id]);
        return p.kind === 'number' || p.kind === 'absent';
      })
    );
    if (activeCols.length > 0) {
      const reportCols = activeCols.filter(col => (col.name || '').includes('報告'));
      const effectiveReportPct = (skillCat.weight * reportCols.length) / activeCols.length;
      if (effectiveReportPct < 9.99) {
        alerts.push({
          type: 'info',
          msg: `ℹ️ 實習報告佔比提醒：目前「${skillCat.title}」共有 ${activeCols.length} 欄已登錄成績，其中名稱含「報告」者有 ${reportCols.length} 欄，折算佔總成績約 ${effectiveReportPct.toFixed(1)}%（範本說明建議實習報告不少於總成績 10%）。`
        });
      }
    }
  }

  const alertsEl = document.getElementById('alertsContainer');
  alertsEl.innerHTML = alerts.map(a =>
    `<div class="alert-banner ${a.type === 'warn' ? 'alert-warn' : 'alert-info'}">${a.html ? a.html : escHtml(a.msg)}</div>`
  ).join('');
}

function clearAllInvalidScoreCells() {
  const sheet = getActiveSheet();
  pushUndoSnapshot('清除紅框錯誤格');
  let cleared = 0;
  for (const stu of sheet.students) {
    for (const [colId, val] of Object.entries(stu.scores)) {
      if (parseCellScore(val).invalid) {
        delete stu.scores[colId];
        cleared++;
      }
    }
  }
  saveState();
  renderAll();
  showUndoToast(`🧹 已清除 ${cleared} 格紅框錯誤內容`);
}

function isNonNumericInvalidScore(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return false;
  return parseCellScore(s).invalid && Number.isNaN(Number(s));
}

function shiftScoresLeftOverInvalidCol() {
  const sheet = getActiveSheet();
  const allCols = sheet.categories.flatMap((c, cIdx) => c.cols.map((col, idx) => ({
    ...col,
    catIdx: cIdx,
    catTitle: c.title,
    fullLabel: `${c.title} - ${(col.name || '').trim() || ('欄位' + (idx + 1))}`
  })));
  // Find first assessment column index containing non-numeric invalid text (e.g. mis-pasted student names, NEVER numeric typos like 850!)
  let firstBadIdx = -1;
  for (let i = 0; i < allCols.length; i++) {
    const cid = allCols[i].id;
    if (sheet.students.some(s => isNonNumericInvalidScore(s.scores[cid]))) {
      firstBadIdx = i;
      break;
    }
  }
  if (firstBadIdx < 0) return;

  const targetRows = sheet.students.filter(s => isNonNumericInvalidScore(s.scores[allCols[firstBadIdx].id]));
  let lastFilledIdx = firstBadIdx;
  for (const stu of targetRows) {
    for (let i = firstBadIdx + 1; i < allCols.length; i++) {
      if (String(stu.scores[allCols[i].id] ?? '').trim() !== '') {
        lastFilledIdx = Math.max(lastFilledIdx, i);
      }
    }
  }

  const colLabel = allCols[firstBadIdx].fullLabel;
  const endLabel = allCols[lastFilledIdx].fullLabel;
  const crossCatNote = allCols[firstBadIdx].catIdx !== allCols[lastFilledIdx].catIdx
    ? `\n⚠️ 注意：平移範圍跨越不同大項（由「${allCols[firstBadIdx].catTitle}」至「${allCols[lastFilledIdx].catTitle}」），請確認這些成績確實均因誤貼而往右偏移了 1 欄！`
    : '';

  if (!confirm(`將清除「${colLabel}」中的誤貼文字（共 ${targetRows.length} 列），並將其右側至「${endLabel}」的分數依序往左平移 1 欄（若結果不符預期可隨時點上方「↩ 復原」退回）。${crossCatNote}\n\n確定要執行左移修正嗎？`)) {
    return;
  }

  pushUndoSnapshot('清除誤貼文字並將成績往左移回 1 欄');
  let affectedRows = 0;
  for (const stu of sheet.students) {
    if (isNonNumericInvalidScore(stu.scores[allCols[firstBadIdx].id])) {
      affectedRows++;
      for (let i = firstBadIdx; i < allCols.length - 1; i++) {
        const nextVal = stu.scores[allCols[i + 1].id];
        if (nextVal !== undefined && nextVal !== '') {
          stu.scores[allCols[i].id] = nextVal;
        } else {
          delete stu.scores[allCols[i].id];
        }
      }
      delete stu.scores[allCols[allCols.length - 1].id];
    }
  }
  saveState();
  renderAll();
  showUndoToast(`⬅️ 已清除誤貼文字並將 ${affectedRows} 位學生的右側成績往左移回 1 欄！`);
}

// ----- Row Operations -----
function addStudentRows(n) {
  const sheet = getActiveSheet();
  for (let i = 0; i < n; i++) sheet.students.push(createBlankStudent());
  saveState();
  renderAll();
}

function deleteStudentRow(rIdx) {
  const sheet = getActiveSheet();
  const stu = sheet.students[rIdx];
  const g = computeStudentGrades(sheet, stu);
  if (isStudentActiveRow(stu, g)) {
    if (!confirm(`確定要刪除第 ${rIdx + 1} 列「${stu.studentId} ${stu.name}」的資料與成績嗎？`)) return;
  }
  pushUndoSnapshot('刪除學生列');
  sheet.students.splice(rIdx, 1);
  if (sheet.students.length === 0) sheet.students.push(createBlankStudent());
  saveState();
  renderAll();
}

function toggleExcludeRow(rIdx) {
  const sheet = getActiveSheet();
  sheet.students[rIdx].excluded = !sheet.students[rIdx].excluded;
  saveState();
  renderAll();
}

function trimEmptyStudentRows() {
  const sheet = getActiveSheet();
  const active = sheet.students.filter(stu => isStudentActiveRow(stu, computeStudentGrades(sheet, stu)));
  if (active.length === 0) {
    notify('目前尚無任何學生資料可保留。');
    return;
  }
  sheet.students = active;
  saveState();
  renderAll();
}

function removeExcludedStudentRows() {
  const sheet = getActiveSheet();
  const excludedRows = sheet.students.filter(stu => Boolean(stu.excluded));
  if (excludedRows.length === 0) {
    notify('目前工作表沒有標記「休」的學生列。');
    return;
  }
  const labels = excludedRows
    .map(s => [s.studentId, s.name].filter(Boolean).join(' ') || '空白列')
    .slice(0, 5);
  const summary = labels.join('、') + (excludedRows.length > 5 ? ` 等共 ${excludedRows.length} 列` : '');
  if (!confirm(`確定要移除本表共 ${excludedRows.length} 列已標記「休」的休學／轉出學生嗎？\n（包含：${summary}）\n移除後仍可按左上角「↩ 復原」救回。`)) {
    return;
  }
  pushUndoSnapshot('移除所有休學列');
  sheet.students = sheet.students.filter(stu => !stu.excluded);
  if (sheet.students.length === 0) sheet.students.push(createBlankStudent());
  saveState();
  renderAll();
  notify(`已移除 ${excludedRows.length} 列休學／轉出學生（可按左上角「↩ 復原」還原）。`, 'ok');
}

function sortStudentsBySeatOrId() {
  const sheet = getActiveSheet();
  const nonEmpty = [];
  const blanks = [];
  for (const stu of sheet.students) {
    if (isStudentActiveRow(stu, computeStudentGrades(sheet, stu))) nonEmpty.push(stu);
    else blanks.push(stu);
  }
  nonEmpty.sort((a, b) => {
    const sa = parseInt(a.seatNo, 10);
    const sb = parseInt(b.seatNo, 10);
    if (!Number.isNaN(sa) && !Number.isNaN(sb) && sa !== sb) return sa - sb;
    return String(a.studentId || '').localeCompare(String(b.studentId || ''), 'zh-Hant', { numeric: true });
  });
  sheet.students = [...nonEmpty, ...blanks];
  saveState();
  renderAll();
}

