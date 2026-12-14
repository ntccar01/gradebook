// =========================================================================
//   COLUMN SMART PASTE / UPLOAD & QUICK FILL MODAL (建議 1 + 原快速填分)
// =========================================================================
function openColQuickModal(catIdx, colIdx) {
  const sheet = getActiveSheet();
  const cat = sheet.categories[catIdx];
  const col = cat.cols[colIdx];
  editingColRef = { catIdx, colIdx };
  singleColUploadedMatrix = null;
  singleColPastePlan = null;

  const dispName = (col.name || '').trim() || `空白備用欄 ${colIdx + 1}`;
  document.getElementById('colQuickTitle').textContent = `⚡ ${cat.title}｜${dispName}`;
  document.getElementById('colQuickNameInput').value = col.name || '';
  document.getElementById('colPasteTextarea').value = '';
  document.getElementById('colSingleFileInput').value = '';
  document.getElementById('colSingleFileColPickerWrap').style.display = 'none';
  document.getElementById('colPasteAlignMode').value = 'auto';
  document.getElementById('colPasteMissingMode').value = 'keep';
  document.getElementById('btnApplySingleColPaste').disabled = true;
  document.getElementById('colPastePreviewBox').textContent =
    '請在上方貼上成績或上傳檔案，此處將即時顯示「本班學生姓名 ↔ 即將寫入分數」對照預覽。';

  switchColQuickTab('paste');
  openModal('colQuickModal');
}

function switchColQuickTab(tab) {
  const isPaste = tab === 'paste';
  document.getElementById('colTabBtnPaste').classList.toggle('active', isPaste);
  document.getElementById('colTabBtnFill').classList.toggle('active', !isPaste);
  document.getElementById('colTabPanePaste').style.display = isPaste ? 'flex' : 'none';
  document.getElementById('colTabPaneFill').style.display = isPaste ? 'none' : 'flex';
  document.getElementById('btnApplySingleColPaste').style.display = isPaste ? 'inline-flex' : 'none';
}

async function handleSingleColFileUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const matrix = await readExternalFileToFirstMatrix(file);
    if (!matrix || matrix.length === 0) throw new Error('檔案中沒有資料');
    singleColUploadedMatrix = matrix;

    const maxCols = Math.max(...matrix.slice(0, 10).map(r => r.length));
    const pickerWrap = document.getElementById('colSingleFileColPickerWrap');
    const scoreSel = document.getElementById('colSingleFileScoreCol');

    if (maxCols <= 2) {
      pickerWrap.style.display = 'none';
      document.getElementById('colPasteTextarea').value = matrix
        .filter(r => r.some(c => String(c ?? '').trim() !== ''))
        .map(r => r.join('\t')).join('\n');
      previewSingleColPaste();
    } else {
      // Detect header row & populate score column picker
      const hIdx = detectExternalHeaderRow(matrix);
      const headers = matrix[hIdx] || [];
      const curColName = document.getElementById('colQuickNameInput').value.trim();
      let prePick = maxCols - 1;
      let opts = '';
      for (let c = 0; c < maxCols; c++) {
        const hName = String(headers[c] ?? '').trim() || `第 ${c + 1} 欄`;
        if (curColName && hName === curColName) prePick = c;
        else if (/分數|成績|總分|得分|score/i.test(hName)) prePick = c;
        opts += `<option value="${c}">${escHtml(hName)}</option>`;
      }
      scoreSel.innerHTML = opts;
      scoreSel.value = String(prePick);
      pickerWrap.style.display = 'inline-flex';
      applySingleColFileSelection();
    }
  } catch (err) {
    notify('讀取檔案失敗：' + err.message);
  }
}

function applySingleColFileSelection() {
  if (!singleColUploadedMatrix) return;
  const matrix = singleColUploadedMatrix;
  const scoreCol = Number(document.getElementById('colSingleFileScoreCol').value) || 0;
  const hIdx = detectExternalHeaderRow(matrix);
  const headers = matrix[hIdx] || [];

  // Auto-fill column name if currently blank!
  const nameInp = document.getElementById('colQuickNameInput');
  const chosenHeader = String(headers[scoreCol] ?? '').trim();
  if (!nameInp.value.trim() && chosenHeader && !/分數|成績|總分|score/i.test(chosenHeader)) {
    nameInp.value = chosenHeader;
  }

  // Extract identity columns (學號 / 姓名 / 座號) + chosen score column into textarea
  const idCols = [];
  for (let c = 0; c < headers.length; c++) {
    if (c === scoreCol) continue;
    const h = String(headers[c] ?? '').trim();
    if (/學號|姓名|座號|student|name/i.test(h)) idCols.push(c);
  }
  const lines = [];
  for (let r = hIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const sc = String(row[scoreCol] ?? '').trim();
    const keys = (idCols.length > 0 ? idCols : [0]).filter(c => c !== scoreCol).map(c => String(row[c] ?? '').trim()).filter(Boolean);
    if (!sc && keys.length === 0) continue;
    lines.push(keys.length > 0 ? `${keys.join('\t')}\t${sc}` : sc);
  }
  document.getElementById('colPasteTextarea').value = lines.join('\n');
  document.getElementById('colPasteAlignMode').value = 'auto';
  previewSingleColPaste();
}

function previewSingleColPaste() {
  if (!editingColRef) return;
  const sheet = getActiveSheet();
  const { catIdx, colIdx } = editingColRef;
  const col = sheet.categories[catIdx].cols[colIdx];
  const box = document.getElementById('colPastePreviewBox');
  const applyBtn = document.getElementById('btnApplySingleColPaste');

  const raw = document.getElementById('colPasteTextarea').value;
  // Preserve interior blank lines so blank cells in sequential Excel paste do NOT shift subsequent students up!
  const rawLines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').map(l => l.trim());
  while (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') rawLines.pop();

  if (rawLines.length === 0 || rawLines.every(l => l === '')) {
    singleColPastePlan = null;
    applyBtn.disabled = true;
    box.textContent = '尚未貼上任何成績資料。';
    return;
  }

  // Parse lines into rows of tokens (empty line -> [''])
  let rows = rawLines.map(line => {
    if (line === '') return [''];
    if (line.includes('\t')) return line.split('\t').map(s => s.trim());
    if (line.includes(',')) return splitCsvLine(line).map(s => s.trim());
    // Space-separated e.g. "王小明 85" or "115001 85" (avoid splitting "85 / 100")
    if (!/\d+\s*\/\s*\d+/.test(line) && /\s+/.test(line)) {
      const parts = line.split(/\s+/);
      if (parts.length >= 2) return parts;
    }
    return [line];
  });

  // Skip optional header row if row 0 contains header words and non-numeric score
  if (rows.length > 1) {
    const r0Joined = rows[0].join(' ');
    const lastCell0 = rows[0][rows[0].length - 1];
    if ((/學號|姓名|座號|成績|分數|實作|報告|測驗/.test(r0Joined)) && !isPlausibleScoreValue(lastCell0)) {
      rows = rows.slice(1);
    }
  }

  // Active students in current worksheet (rows that have studentId or name, or if sheet has no names yet, all rows)
  const activeIndices = [];
  sheet.students.forEach((stu, idx) => {
    if ((stu.studentId || '').trim() || (stu.name || '').trim()) activeIndices.push(idx);
  });
  const targetStudentIndices = activeIndices.length > 0
    ? activeIndices
    : sheet.students.map((_, idx) => idx);

  const alignPref = document.getElementById('colPasteAlignMode').value;
  const missingMode = document.getElementById('colPasteMissingMode').value;
  const isMultiCol = rows.some(r => r.length >= 2);

  // Decide effective mode: 'match' vs 'seq'
  let useMatchMode = false;
  if (alignPref === 'match') useMatchMode = true;
  else if (alignPref === 'seq') useMatchMode = false;
  else {
    // 'auto': if rows have >=2 cols and at least 1 row matches a student by ID/Name/Seat, use 'match'!
    if (isMultiCol && activeIndices.length > 0) {
      let probeHits = 0;
      for (const r of rows.slice(0, 10)) {
        const keyPart = r.slice(0, r.length - 1);
        if (findMatchingStudentIndex(sheet, keyPart, true) >= 0) probeHits++;
      }
      useMatchMode = probeHits > 0;
    }
  }

  const updatesMap = new Map(); // rIdx -> newScoreStr
  const unmatchedExternal = [];

  if (useMatchMode) {
    for (const r of rows) {
      if (r.every(c => c === '')) continue;
      if (r.length === 1) {
        unmatchedExternal.push(r[0]);
        continue;
      }
      // Usually last cell is score, preceding cells are ID/Seat/Name; handle reverse [score, name] too
      let scoreToken = cleanExternalScoreToken(r[r.length - 1]);
      let keyTokens = r.slice(0, r.length - 1);
      if (!isPlausibleScoreValue(scoreToken) && r.length === 2 && isPlausibleScoreValue(r[0])) {
        scoreToken = cleanExternalScoreToken(r[0]);
        keyTokens = [r[1]];
      }
      const matchedIdx = findMatchingStudentIndex(sheet, keyTokens, true);
      if (matchedIdx >= 0) {
        updatesMap.set(matchedIdx, scoreToken);
      } else {
        unmatchedExternal.push(r.join(' '));
      }
    }

    // Apply missing student rule for active non-excluded students
    let matchedCount = updatesMap.size;
    if (missingMode !== 'keep') {
      const fillStr = missingMode === 'absent' ? '缺' : '免';
      for (const rIdx of activeIndices) {
        if (sheet.students[rIdx].excluded) continue;
        if (!updatesMap.has(rIdx)) {
          updatesMap.set(rIdx, fillStr);
        }
      }
    }

    singleColPastePlan = { colId: col.id, updatesMap, mode: 'match', matchedCount };
    applyBtn.disabled = matchedCount === 0;

    // Render preview
    let previewRows = '';
    for (const rIdx of targetStudentIndices) {
      const stu = sheet.students[rIdx];
      const oldVal = stu.scores[col.id] ?? '';
      const hasNew = updatesMap.has(rIdx);
      const newVal = hasNew ? updatesMap.get(rIdx) : oldVal;
      const statusHtml = hasNew
        ? (newVal === '缺' && matchedCount < updatesMap.size && !rows.some(x => findMatchingStudentIndex(sheet, x.slice(0, -1), true) === rIdx)
          ? `<span style="color:var(--warn);font-weight:700;">未找到 → 自動填「${escHtml(newVal)}」</span>`
          : `<span style="color:var(--success);font-weight:700;">✓ 認人對位成功</span>`)
        : `<span style="color:var(--muted);">未出現（保持不變）</span>`;

      previewRows += `<tr>
        <td>${escHtml(stu.seatNo)}</td>
        <td>${escHtml(stu.studentId)}</td>
        <td><b>${escHtml(stu.name)}</b></td>
        <td>${escHtml(oldVal || '-')} → <b style="color:var(--accent);">${escHtml(newVal || '-')}</b></td>
        <td>${statusHtml}</td>
      </tr>`;
    }

    const unmatchAlert = unmatchedExternal.length > 0
      ? `<div style="color:var(--danger);font-size:12px;margin-bottom:6px;">❓ 貼上資料中有 ${unmatchedExternal.length} 筆在本班找不到對應學號/姓名：${escHtml(unmatchedExternal.slice(0, 4).join('、'))}${unmatchedExternal.length > 4 ? '...' : ''}</div>`
      : '';

    box.innerHTML = `
      <div style="margin-bottom:6px; font-weight:700; color:${matchedCount > 0 ? 'var(--success)' : 'var(--danger)'};">
        🎯【智慧認人對位模式】已精準配對 ${matchedCount} / ${activeIndices.length} 位本班學生
      </div>
      ${unmatchAlert}
      <div class="scroll-preview">
        <table class="mini-table">
          <thead><tr><th>座號</th><th>學號</th><th>本班姓名</th><th>原分數 → 寫入分數</th><th>對位狀態</th></tr></thead>
          <tbody>${previewRows}</tbody>
        </table>
      </div>`;
  } else {
    // Sequential mode ('seq'): align rows[0..k] onto targetStudentIndices[0..k], preserving blank interior rows!
    const scoresList = rows.map(r => cleanExternalScoreToken(r[r.length - 1]));
    scoresList.forEach((sc, i) => {
      const rIdx = i < targetStudentIndices.length ? targetStudentIndices[i] : (sheet.students.length + (i - targetStudentIndices.length));
      if (sc === '') {
        if (missingMode === 'absent') updatesMap.set(rIdx, '缺');
        else if (missingMode === 'excused') updatesMap.set(rIdx, '免');
        // when missingMode === 'keep', leave blank/existing score untouched while still advancing row index i!
      } else {
        updatesMap.set(rIdx, sc);
      }
    });

    singleColPastePlan = { colId: col.id, updatesMap, mode: 'seq', matchedCount: scoresList.length };
    applyBtn.disabled = scoresList.length === 0;

    const countMismatch = activeIndices.length > 0 && scoresList.length !== activeIndices.length;
    const headerMsg = countMismatch
      ? `<div style="margin-bottom:6px; font-weight:700; color:var(--warn);">⚠️ 筆數提醒：本班有效學生共 ${activeIndices.length} 人，但您貼上了 ${scoresList.length} 筆分數！請務必檢查下方頭尾姓名與分數是否錯位：</div>`
      : `<div style="margin-bottom:6px; font-weight:700; color:var(--success);">✅【依序對齊模式】本班學生 ${activeIndices.length} 人 ↔ 貼上 ${scoresList.length} 筆分數（筆數完全吻合，請核對頭尾）：</div>`;

    const maxPreview = Math.max(targetStudentIndices.length, scoresList.length);
    let previewRows = '';
    for (let i = 0; i < maxPreview; i++) {
      const rIdx = i < targetStudentIndices.length ? targetStudentIndices[i] : null;
      const stu = rIdx !== null ? sheet.students[rIdx] : null;
      const oldVal = stu ? (stu.scores[col.id] ?? '') : '';
      const hasNew = i < scoresList.length;
      const newVal = hasNew ? scoresList[i] : oldVal;
      previewRows += `<tr>
        <td>${escHtml(stu?.seatNo || '')}</td>
        <td>${escHtml(stu?.studentId || '')}</td>
        <td><b>${escHtml(stu?.name || '(將新增空白學生列)')}</b></td>
        <td>${escHtml(oldVal || '-')} → <b style="color:var(--accent);">${escHtml(newVal || '-')}</b></td>
        <td>${hasNew ? '<span style="color:var(--success);">依序第 ' + (i + 1) + ' 筆</span>' : '<span style="color:var(--warn);">未貼到（保持原狀）</span>'}</td>
      </tr>`;
    }

    box.innerHTML = `
      ${headerMsg}
      <div class="scroll-preview">
        <table class="mini-table">
          <thead><tr><th>座號</th><th>學號</th><th>本班姓名</th><th>原分數 → 寫入分數</th><th>順序</th></tr></thead>
          <tbody>${previewRows}</tbody>
        </table>
      </div>`;
  }
}

function confirmSingleColPaste() {
  if (!editingColRef || !singleColPastePlan) return;
  const sheet = getActiveSheet();
  const { catIdx, colIdx } = editingColRef;
  const col = sheet.categories[catIdx].cols[colIdx];

  pushUndoSnapshot(`貼入「${col.name || '單欄'}」成績`);
  col.name = document.getElementById('colQuickNameInput').value.trim();

  for (const [rIdx, newVal] of singleColPastePlan.updatesMap.entries()) {
    while (sheet.students.length <= rIdx) sheet.students.push(createBlankStudent());
    sheet.students[rIdx].scores[col.id] = newVal;
  }

  const labelName = col.name || `欄位${colIdx + 1}`;
  const cnt = singleColPastePlan.updatesMap.size;
  saveState();
  closeModal('colQuickModal');
  renderAll();
  showUndoToast(`✅ 已寫入 ${cnt} 筆成績至「${labelName}」`);
}

function saveColQuickNameAndClose() {
  if (editingColRef) {
    const sheet = getActiveSheet();
    const { catIdx, colIdx } = editingColRef;
    sheet.categories[catIdx].cols[colIdx].name = document.getElementById('colQuickNameInput').value.trim();
    saveState();
    renderAll();
  }
  closeModal('colQuickModal');
}

function applyColQuickFill(onlyEmpty) {
  if (!editingColRef) return;
  const val = Number(document.getElementById('colQuickFillVal').value);
  if (!Number.isFinite(val) || val < 0 || val > 100) {
    notify('請輸入 0 ~ 100 的分數！');
    return;
  }
  const sheet = getActiveSheet();
  const { catIdx, colIdx } = editingColRef;
  const col = sheet.categories[catIdx].cols[colIdx];
  pushUndoSnapshot('整欄快速填分');
  col.name = document.getElementById('colQuickNameInput').value.trim();

  let filled = 0;
  for (const stu of sheet.students) {
    const hasStudent = Boolean((stu.studentId || '').trim() || (stu.name || '').trim());
    if (!hasStudent || stu.excluded) continue;
    const cur = String(stu.scores[col.id] ?? '').trim();
    if (onlyEmpty && cur !== '') continue;
    stu.scores[col.id] = String(val);
    filled++;
  }

  saveState();
  closeModal('colQuickModal');
  renderAll();
  showUndoToast(`✅ 已快速填入 ${filled} 筆基底分數 (${val} 分)`);
}

function applyColQuickDelta() {
  if (!editingColRef) return;
  const delta = Number(document.getElementById('colQuickAddVal').value) || 0;
  const sheet = getActiveSheet();
  const { catIdx, colIdx } = editingColRef;
  const col = sheet.categories[catIdx].cols[colIdx];
  pushUndoSnapshot('整欄加減分');
  col.name = document.getElementById('colQuickNameInput').value.trim();

  let cnt = 0;
  for (const stu of sheet.students) {
    const p = parseCellScore(stu.scores[col.id]);
    if (p.kind === 'number') {
      const next = Math.max(0, Math.min(100, round1(p.val + delta)));
      stu.scores[col.id] = String(next);
      cnt++;
    }
  }

  saveState();
  closeModal('colQuickModal');
  renderAll();
  showUndoToast(`✅ 已對本欄 ${cnt} 筆成績套用 ${delta >= 0 ? '+' + delta : delta} 分`);
}

function clearColumnScores() {
  if (!editingColRef) return;
  const sheet = getActiveSheet();
  const { catIdx, colIdx } = editingColRef;
  const col = sheet.categories[catIdx].cols[colIdx];
  if (!confirm(`確定要清空「${col.name || '此欄'}」的全班分數嗎？`)) return;
  pushUndoSnapshot('清空單欄成績');
  for (const stu of sheet.students) {
    delete stu.scores[col.id];
  }
  saveState();
  closeModal('colQuickModal');
  renderAll();
  showUndoToast(`🗑️ 已清空「${col.name || '單欄'}」成績`);
}

