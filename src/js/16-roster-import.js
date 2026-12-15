// =========================================================================
//   STUDENT ROSTER IMPORT (Paste + CSV Big5/UTF8 + Pure-JS Offline XLSX Reader)
// =========================================================================
function openImportModal() {
  document.getElementById('rosterPasteArea').value = '';
  document.getElementById('rosterFileInput').value = '';
  parsedImportRows = [];

  // Populate other sheets dropdown
  const sel = document.getElementById('copyFromSheetSelect');
  let opts = '<option value="">📋 或從其他已建工作表帶入名單...</option>';
  for (const s of appState.sheets) {
    if (s.id === appState.activeSheetId) continue;
    opts += `<option value="${s.id}">帶入「${escHtml(s.tabName)}」學生名單</option>`;
  }
  sel.innerHTML = opts;

  const skipEl = document.getElementById('importSkipExcluded');
  if (skipEl) skipEl.checked = true;
  document.getElementById('rosterPreviewBox').textContent = '請在上方貼上資料或上傳檔案，系統將即時預覽解析結果（座號自動取學號最後兩碼）。';
  openModal('importModal');
}

function loadRosterFromOtherSheet(sheetId) {
  if (!sheetId) return;
  const src = appState.sheets.find(s => s.id === sheetId);
  if (!src) return;
  const skipExcluded = Boolean(document.getElementById('importSkipExcluded')?.checked);
  const lines = [];
  for (const stu of src.students) {
    if (skipExcluded && stu.excluded) continue;
    if (!(stu.studentId || '').trim() && !(stu.name || '').trim()) continue;
    if (stu.identityNote) lines.push(`${stu.studentId}\t${stu.identityNote}\t${stu.name}`);
    else lines.push(`${stu.studentId}\t${stu.name}`);
  }
  document.getElementById('rosterPasteArea').value = lines.join('\n');
  previewRosterParse();
}

function previewRosterParse() {
  const raw = document.getElementById('rosterPasteArea').value;
  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    parsedImportRows = [];
    document.getElementById('rosterPreviewBox').textContent = '尚未偵測到名單內容。';
    return;
  }

  const matrix = lines.map(line => {
    if (line.includes('\t')) return line.split('\t').map(x => x.trim());
    if (line.includes(',')) return splitCsvLine(line).map(x => x.trim());
    return line.split(/\s+/).map(x => x.trim());
  });

  parsedImportRows = extractStudentsFromMatrix(matrix);
  renderImportPreviewBox();
}

function splitCsvLine(line) {
  const res = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (ch === ',' && !inQ) { res.push(cur); cur = ''; }
    else cur += ch;
  }
  res.push(cur);
  return res;
}

function extractStudentsFromMatrix(matrix) {
  if (!matrix || matrix.length === 0) return [];

  // 1. Check if any of the first 6 rows is a header row containing 學號 / 姓名
  let headerRowIdx = -1;
  let idCol = -1, nameCol = -1, noteCol = -1;

  for (let r = 0; r < Math.min(8, matrix.length); r++) {
    const row = matrix[r];
    row.forEach((cell, c) => {
      const clean = String(cell || '').replace(/\s+/g, '');
      if (idCol === -1 && (clean === '學號' || clean.includes('學號'))) idCol = c;
      if (nameCol === -1 && (clean === '姓名' || clean === '學生姓名')) nameCol = c;
      if (noteCol === -1 && (clean.includes('身分') || clean.includes('身份'))) noteCol = c;
    });
    if (idCol !== -1 || nameCol !== -1) {
      headerRowIdx = r;
      break;
    }
  }

  const startR = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
  const results = [];

  for (let r = startR; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.every(c => !String(c || '').trim())) continue;

    let studentId = '', name = '', identityNote = '';

    if (headerRowIdx >= 0) {
      if (idCol >= 0) studentId = String(row[idCol] ?? '').trim();
      if (nameCol >= 0) name = String(row[nameCol] ?? '').trim();
      if (noteCol >= 0) identityNote = String(row[noteCol] ?? '').trim();
    } else {
      // Heuristic column detection per row
      const nonEmpty = row.map(c => String(c ?? '').trim()).filter(Boolean);
      if (nonEmpty.length === 1) {
        if (/[0-9]{3,}/.test(nonEmpty[0])) studentId = nonEmpty[0];
        else name = nonEmpty[0];
      } else if (nonEmpty.length === 2) {
        if (/[0-9]{3,}/.test(nonEmpty[0])) {
          studentId = nonEmpty[0];
          name = nonEmpty[1];
        } else if (/[0-9]{3,}/.test(nonEmpty[1])) {
          name = nonEmpty[0];
          studentId = nonEmpty[1];
        } else {
          studentId = nonEmpty[0];
          name = nonEmpty[1];
        }
      } else if (nonEmpty.length >= 3) {
        // Check if col 1 is a 1-2 digit seat number (e.g., 115001 | 01 | 王小明 or 01 | 115001 | 王小明)
        const idIdx = nonEmpty.findIndex(v => /^[A-Za-z]?\d{4,}$/.test(v));
        if (idIdx >= 0) {
          studentId = nonEmpty[idIdx];
          const rest = nonEmpty.filter((_, idx) => idx !== idIdx && !/^\d{1,2}$/.test(nonEmpty[idx]));
          if (rest.length === 1) name = rest[0];
          else if (rest.length >= 2) {
            // In template: 學號, 座號, 身分註記, 學生姓名 -> or 學號, 姓名, 備註
            const identityKeywords = ['原住民', '身障', '特教', '僑生', '外籍', '低收', '中低', '軍公教', '技優'];
            if (identityKeywords.some(k => rest[0].includes(k))) {
              identityNote = rest[0];
              name = rest[1];
            } else {
              name = rest[0];
              identityNote = rest[1];
            }
          }
        } else {
          studentId = nonEmpty[0];
          name = nonEmpty[1];
          identityNote = nonEmpty[2];
        }
      }
    }

    // Skip accidental header words
    if (studentId === '學號' || name === '姓名' || name === '學生姓名') continue;
    if (!studentId && !name) continue;

    const seatNo = deriveSeatFromStudentId(studentId, appState.seatPadZero);
    results.push({ studentId, seatNo, name, identityNote: normalizeIdentityNote(identityNote) });
  }
  return results;
}

function renderImportPreviewBox() {
  const box = document.getElementById('rosterPreviewBox');
  if (parsedImportRows.length === 0) {
    box.innerHTML = `<span style="color:var(--warn);">未能解析出有效學生資料，請確認格式。</span>`;
    return;
  }
  const sample = parsedImportRows.slice(0, 8);
  let rowsHtml = sample.map(s => `
    <tr>
      <td>${escHtml(s.studentId)}</td>
      <td style="font-weight:700; color:var(--accent);">${escHtml(s.seatNo)}</td>
      <td>${escHtml(s.name)}</td>
      <td>${escHtml(s.identityNote)}</td>
    </tr>`).join('');
  if (parsedImportRows.length > 8) {
    rowsHtml += `<tr><td colspan="4" style="color:var(--muted);">... 還有 ${parsedImportRows.length - 8} 位學生 ...</td></tr>`;
  }

  box.innerHTML = `
    <div style="margin-bottom:6px; font-weight:700; color:var(--success);">
      ✅ 成功解析出 ${parsedImportRows.length} 位學生（座號已自動擷取學號末兩碼）：
    </div>
    <table class="mini-table">
      <thead><tr><th>學號</th><th>自動座號</th><th>學生姓名</th><th>身分註記</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}

async function handleRosterFileUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const buf = await file.arrayBuffer();
    const ext = file.name.toLowerCase().split('.').pop();
    let matrix = [];

    if (ext === 'xlsx') {
      matrix = await parseXlsxFirstSheetOffline(buf);
    } else {
      // Decode UTF-8 with fallback to Big5 (common in Taiwan school exports)
      let text = '';
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
      } catch {
        text = new TextDecoder('big5').decode(buf);
      }
      const lines = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(l => l.trim() !== '');
      matrix = lines.map(l => l.includes('\t') ? l.split('\t') : splitCsvLine(l));
    }

    parsedImportRows = extractStudentsFromMatrix(matrix);
    // Also populate textarea for easy review/tweaking
    document.getElementById('rosterPasteArea').value = parsedImportRows
      .map(r => r.identityNote ? `${r.studentId}\t${r.identityNote}\t${r.name}` : `${r.studentId}\t${r.name}`)
      .join('\n');
    renderImportPreviewBox();
  } catch (err) {
    console.error(err);
    notify('檔案讀取失敗：' + err.message + '\n建議您也可以直接在 Excel 選取學號與姓名，複製貼上至文字框！');
  }
}

function confirmRosterImport() {
  if (parsedImportRows.length === 0) {
    notify('目前沒有可匯入的名單資料！');
    return;
  }
  const sheet = getActiveSheet();
  pushUndoSnapshot('匯入學生名單');
  const mode = document.querySelector('input[name="importMode"]:checked')?.value || 'replace';

  if (mode === 'replace') {
    const minRows = sheet.type === 'practical' ? 27 : 20;
    const newList = parsedImportRows.map(r => ({
      ...createBlankStudent(),
      studentId: r.studentId,
      seatNo: deriveSeatFromStudentId(r.studentId, appState.seatPadZero),
      name: r.name,
      identityNote: r.identityNote
    }));
    while (newList.length < minRows) newList.push(createBlankStudent());
    sheet.students = newList;
  } else if (mode === 'merge') {
    const byId = new Map();
    sheet.students.forEach(s => {
      if ((s.studentId || '').trim()) byId.set(s.studentId.trim(), s);
    });
    for (const r of parsedImportRows) {
      const key = (r.studentId || '').trim();
      if (key && byId.has(key)) {
        const existing = byId.get(key);
        if (r.name) existing.name = r.name;
        if (r.identityNote) existing.identityNote = r.identityNote;
        if (!existing.seatManual) existing.seatNo = deriveSeatFromStudentId(key, appState.seatPadZero);
      } else {
        // Fill first blank slot or push
        const blankIdx = sheet.students.findIndex(s => !isStudentActiveRow(s, computeStudentGrades(sheet, s)));
        const fresh = {
          ...createBlankStudent(),
          studentId: r.studentId,
          seatNo: deriveSeatFromStudentId(r.studentId, appState.seatPadZero),
          name: r.name,
          identityNote: r.identityNote
        };
        if (blankIdx >= 0) sheet.students[blankIdx] = fresh;
        else sheet.students.push(fresh);
      }
    }
  } else if (mode === 'append') {
    const active = sheet.students.filter(s => isStudentActiveRow(s, computeStudentGrades(sheet, s)));
    const added = parsedImportRows.map(r => ({
      ...createBlankStudent(),
      studentId: r.studentId,
      seatNo: deriveSeatFromStudentId(r.studentId, appState.seatPadZero),
      name: r.name,
      identityNote: r.identityNote
    }));
    sheet.students = [...active, ...added];
  }

  saveState();
  closeModal('importModal');
  renderAll();
}

