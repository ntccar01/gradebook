// =========================================================================
//   MULTI-COLUMN / EXTERNAL FILE BATCH SCORE IMPORTER (建議 2)
// =========================================================================
function openMultiScoreImportModal() {
  msiWorkbookSheets = [];
  msiCurrentMatrix = null;
  document.getElementById('msiFileInput').value = '';
  document.getElementById('msiPasteTextarea').value = '';
  document.getElementById('msiSheetSelectWrap').style.display = 'none';
  document.getElementById('msiConfigArea').style.display = 'none';
  document.getElementById('btnConfirmMsiImport').disabled = true;
  openModal('multiScoreImportModal');
}

async function readExternalFileToAllSheets(file) {
  const buf = await file.arrayBuffer();
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext === 'xlsx') {
    return await parseAllXlsxSheetsOffline(buf);
  }
  let text = '';
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    text = new TextDecoder('big5').decode(buf);
  }
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(l => l.trim() !== '');
  const matrix = lines.map(l => l.includes('\t') ? l.split('\t').map(x => x.trim()) : splitCsvLine(l).map(x => x.trim()));
  return [{ name: file.name, matrix }];
}

async function readExternalFileToFirstMatrix(file) {
  const sheets = await readExternalFileToAllSheets(file);
  return sheets[0]?.matrix || [];
}

function detectExternalHeaderRow(matrix) {
  for (let r = 0; r < Math.min(8, matrix.length); r++) {
    const joined = (matrix[r] || []).join(' ');
    if (/學號|姓名|座號|時間戳記|timestamp|score|實作|報告|測驗|期中|期末/i.test(joined)) {
      return r;
    }
  }
  return 0;
}

async function handleMsiFileUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    msiWorkbookSheets = await readExternalFileToAllSheets(file);
    if (msiWorkbookSheets.length === 0) throw new Error('檔案中無有效工作表');
    const wrap = document.getElementById('msiSheetSelectWrap');
    const sel = document.getElementById('msiSheetSelect');
    if (msiWorkbookSheets.length > 1) {
      sel.innerHTML = msiWorkbookSheets.map((s, i) => `<option value="${i}">${escHtml(s.name)}</option>`).join('');
      wrap.style.display = 'inline-flex';
    } else {
      wrap.style.display = 'none';
    }
    document.getElementById('msiPasteTextarea').value = '';
    setupMsiMatrix(msiWorkbookSheets[0].matrix);
  } catch (err) {
    notify('讀取成績檔失敗：' + err.message);
  }
}

function switchMsiWorkbookSheet(idxStr) {
  const s = msiWorkbookSheets[Number(idxStr)];
  if (s) setupMsiMatrix(s.matrix);
}

function handleMsiTextareaInput() {
  const raw = document.getElementById('msiPasteTextarea').value;
  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(l => l.trim() !== '');
  if (lines.length < 2) {
    document.getElementById('msiConfigArea').style.display = 'none';
    document.getElementById('btnConfirmMsiImport').disabled = true;
    return;
  }
  const matrix = lines.map(l => l.includes('\t') ? l.split('\t').map(x => x.trim()) : splitCsvLine(l).map(x => x.trim()));
  document.getElementById('msiSheetSelectWrap').style.display = 'none';
  setupMsiMatrix(matrix);
}

function setupMsiMatrix(matrix) {
  if (!matrix || matrix.length < 2) {
    notify('資料列數不足（請至少包含表頭列與 1 列學生成績）');
    return;
  }
  msiCurrentMatrix = matrix;
  msiHeaderRowIdx = detectExternalHeaderRow(matrix);
  const headers = matrix[msiHeaderRowIdx] || [];
  const maxCols = Math.max(...matrix.slice(msiHeaderRowIdx, msiHeaderRowIdx + 15).map(r => r.length));

  // Populate Key Column Selector
  const keySel = document.getElementById('msiKeyColSelect');
  let keyOpts = `<option value="auto">🤖 自動綜合比對（同時檢查學號 / 姓名 / 座號欄）</option>`;
  for (let c = 0; c < maxCols; c++) {
    const h = String(headers[c] ?? '').trim() || `第 ${c + 1} 欄`;
    keyOpts += `<option value="${c}">指定依「${escHtml(h)}」對位</option>`;
  }
  keySel.innerHTML = keyOpts;

  // Build Target Columns options from active worksheet
  const sheet = getActiveSheet();
  const targetOptionsList = []; // { colId, label, rawName, isBlank }
  sheet.categories.forEach((cat) => {
    cat.cols.forEach((col, cIdx) => {
      const nm = (col.name || '').trim();
      targetOptionsList.push({
        colId: col.id,
        rawName: nm,
        isBlank: nm === '',
        label: `${cat.title} - ${nm || ('空白備用欄 ' + (cIdx + 1))}`
      });
    });
  });

  // Identify non-identity candidate score columns & auto-preselect matching target columns
  const usedTargets = new Set();
  let mapRowsHtml = '';

  for (let c = 0; c < maxCols; c++) {
    const hName = String(headers[c] ?? '').trim() || `欄位 ${c + 1}`;
    const isIdentityCol = /^(學號|座號|姓名|學生姓名|身分註記|身份備註|時間戳記|timestamp|電子郵件|email|班級)$/i.test(hName);

    // Collect up to 3 sample values
    const samples = [];
    let numericSampleHits = 0;
    for (let r = msiHeaderRowIdx + 1; r < Math.min(matrix.length, msiHeaderRowIdx + 12); r++) {
      const v = String(matrix[r]?.[c] ?? '').trim();
      if (v !== '') {
        if (samples.length < 3) samples.push(cleanExternalScoreToken(v));
        if (isPlausibleScoreValue(v)) numericSampleHits++;
      }
    }
    if (isIdentityCol || (samples.length === 0 && !hName)) continue;

    // Auto-match by exact column name if available
    let preTarget = '';
    if (numericSampleHits > 0) {
      const exactHit = targetOptionsList.find(t => t.rawName && t.rawName === hName && !usedTargets.has(t.colId));
      if (exactHit) {
        preTarget = exactHit.colId;
        usedTargets.add(exactHit.colId);
      }
    }

    let selectHtml = `<select class="msi-target-select" data-srccol="${c}" onchange="refreshMsiPreview()" style="width:100%;padding:4px 6px;border-radius:4px;border:1px solid var(--border);">`;
    selectHtml += `<option value="">（不匯入此欄）</option>`;
    for (const t of targetOptionsList) {
      selectHtml += `<option value="${t.colId}" ${t.colId === preTarget ? 'selected' : ''}>${escHtml(t.label)}</option>`;
    }
    selectHtml += `</select>`;

    mapRowsHtml += `<tr>
      <td style="text-align:left;font-weight:700;">${escHtml(hName)}</td>
      <td style="color:var(--muted);font-size:12px;">${escHtml(samples.join(', ') || '(空)')}</td>
      <td>${selectHtml}</td>
    </tr>`;
  }

  document.getElementById('msiColMappingTableWrap').innerHTML = `
    <table class="mini-table">
      <thead><tr><th style="width:32%">外部檔案欄位名稱</th><th style="width:28%">內容預覽（前3筆）</th><th style="width:40%">對應匯入至本表哪一欄</th></tr></thead>
      <tbody>${mapRowsHtml || '<tr><td colspan="3">未偵測到可匯入的成績欄位</td></tr>'}</tbody>
    </table>`;

  document.getElementById('msiConfigArea').style.display = 'flex';
  refreshMsiPreview();
}

function buildMsiExecutionPlan() {
  if (!msiCurrentMatrix) return null;
  const sheet = getActiveSheet();
  const headers = msiCurrentMatrix[msiHeaderRowIdx] || [];
  const keySetting = document.getElementById('msiKeyColSelect').value;

  // Gather selected column mappings: [{ srcCol, targetColId, srcHeader }]
  const mappings = [];
  document.querySelectorAll('.msi-target-select').forEach(sel => {
    if (sel.value) {
      const srcCol = Number(sel.getAttribute('data-srccol'));
      mappings.push({
        srcCol,
        targetColId: sel.value,
        srcHeader: String(headers[srcCol] ?? '').trim()
      });
    }
  });

  const mappedSrcSet = new Set(mappings.map(m => m.srcCol));

  // Determine which columns to use as student identity keys
  let keyCols = [];
  if (keySetting !== 'auto') {
    keyCols = [Number(keySetting)];
  } else {
    headers.forEach((h, idx) => {
      if (mappedSrcSet.has(idx)) return;
      if (/學號|姓名|座號|student|name/i.test(String(h || ''))) keyCols.push(idx);
    });
    if (keyCols.length === 0) {
      // Fallback: all non-mapped columns among first 4 columns
      for (let c = 0; c < Math.min(4, headers.length); c++) {
        if (!mappedSrcSet.has(c)) keyCols.push(c);
      }
    }
  }

  const studentUpdates = new Map(); // rIdx -> { colId: scoreStr }
  const unmatchedRows = [];

  for (let r = msiHeaderRowIdx + 1; r < msiCurrentMatrix.length; r++) {
    const row = msiCurrentMatrix[r] || [];
    if (row.every(x => !String(x ?? '').trim())) continue;
    const keyTokens = keyCols.map(c => row[c]);
    const rIdx = findMatchingStudentIndex(sheet, keyTokens, true);
    if (rIdx >= 0) {
      if (!studentUpdates.has(rIdx)) studentUpdates.set(rIdx, {});
      const rec = studentUpdates.get(rIdx);
      for (const m of mappings) {
        const cleaned = cleanExternalScoreToken(row[m.srcCol]);
        if (cleaned !== '') rec[m.targetColId] = cleaned;
      }
    } else {
      const label = keyTokens.filter(Boolean).join(' ') || `第 ${r + 1} 列`;
      unmatchedRows.push(label);
    }
  }

  return { mappings, studentUpdates, unmatchedRows };
}

function refreshMsiPreview() {
  const plan = buildMsiExecutionPlan();
  const box = document.getElementById('msiMatchSummaryBox');
  const btn = document.getElementById('btnConfirmMsiImport');
  if (!plan) return;

  const sheet = getActiveSheet();
  const activeCount = sheet.students.filter(s => (s.studentId || '').trim() || (s.name || '').trim()).length;

  if (plan.mappings.length === 0) {
    btn.disabled = true;
    box.innerHTML = `<span style="color:var(--warn);font-weight:700;">👆 請在上方表格至少為 1 個外部成績欄選擇「對應匯入至本表哪一欄」。</span>（目前已自動對位識別出本班 <b>${plan.studentUpdates.size} / ${activeCount}</b> 位學生）`;
    return;
  }

  btn.disabled = plan.studentUpdates.size === 0;
  const unmatchHtml = plan.unmatchedRows.length > 0
    ? `<div style="color:var(--muted);font-size:12px;margin-top:4px;">ℹ️ 外部資料另有 ${plan.unmatchedRows.length} 列未對應至本班學生（已自動略過：${escHtml(plan.unmatchedRows.slice(0, 4).join('、'))}${plan.unmatchedRows.length > 4 ? '...' : ''}）</div>`
    : '';

  box.innerHTML = `
    <div style="font-weight:700; color:${plan.studentUpdates.size > 0 ? 'var(--success)' : 'var(--danger)'};">
      ✅ 準備就緒：成功認人對位 <b>${plan.studentUpdates.size} / ${activeCount}</b> 位本班學生，將一次寫入 <b>${plan.mappings.length}</b> 個成績欄位！
    </div>
    ${unmatchHtml}
  `;
}

function confirmMultiScoreImport() {
  const plan = buildMsiExecutionPlan();
  if (!plan || plan.mappings.length === 0 || plan.studentUpdates.size === 0) return;

  const sheet = getActiveSheet();
  const missingMode = document.getElementById('msiMissingMode').value;
  const autoRename = document.getElementById('msiAutoRenameBlank').checked;

  pushUndoSnapshot('批次匯入多欄成績');

  // Auto-rename blank target columns if checked
  if (autoRename) {
    for (const m of plan.mappings) {
      if (!m.srcHeader) continue;
      for (const cat of sheet.categories) {
        const col = cat.cols.find(c => c.id === m.targetColId);
        if (col && !(col.name || '').trim()) {
          col.name = m.srcHeader;
        }
      }
    }
  }

  // Write matched student scores
  for (const [rIdx, scoreMap] of plan.studentUpdates.entries()) {
    Object.assign(sheet.students[rIdx].scores, scoreMap);
  }

  // Handle missing active non-excluded students if requested
  if (missingMode !== 'keep') {
    const fillVal = missingMode === 'absent' ? '缺' : '免';
    sheet.students.forEach((stu, rIdx) => {
      const isActive = Boolean((stu.studentId || '').trim() || (stu.name || '').trim());
      if (!isActive || stu.excluded) return;
      if (!plan.studentUpdates.has(rIdx)) {
        for (const m of plan.mappings) {
          stu.scores[m.targetColId] = fillVal;
        }
      }
    });
  }

  saveState();
  closeModal('multiScoreImportModal');
  renderAll();
  showUndoToast(`✅ 已批次匯入 ${plan.mappings.length} 個欄位（共對位更新 ${plan.studentUpdates.size} 位學生）`);
}

