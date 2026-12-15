// =========================================================================
//   WORKSHEET TABS MANAGEMENT (多班級 / 多課程工作表)
// =========================================================================
function renderTabs() {
  const bar = document.getElementById('tabsBar');
  let html = '';
  appState.sheets.forEach((s, idx) => {
    const isAct = s.id === appState.activeSheetId;
    const tagCls = s.type === 'practical' ? 'p' : 'a';
    const tagTxt = s.type === 'practical' ? '實習' : '學科';
    html += `
      <div class="sheet-tab ${isAct ? 'active' : ''}" onclick="switchSheet('${s.id}')" ondblclick="renameSheetPrompt('${s.id}')" title="雙擊可自訂分頁名稱">
        <span class="tab-tag ${tagCls}">${tagTxt}</span>
        <span>${escHtml(s.tabName || ('工作表' + (idx + 1)))}</span>
        <span class="tab-icon" onclick="event.stopPropagation(); renameSheetPrompt('${s.id}')" title="重新命名分頁">✎</span>
        ${appState.sheets.length > 1 ? `<span class="tab-icon" onclick="event.stopPropagation(); deleteSheet('${s.id}')" title="刪除此工作表">✕</span>` : ''}
      </div>`;
  });

  html += `
    <div class="tab-add-group">
      <button class="btn btn-primary btn-sm" onclick="openNewSheetModal('blank_practical')">＋ 新增工作表 / 複製班級課程</button>
    </div>`;
  bar.innerHTML = html;
}

function switchSheet(sheetId) {
  appState.activeSheetId = sheetId;
  activeFilterMode = 'all';
  saveState();
  renderAll();
}

function renameSheetPrompt(sheetId) {
  const s = appState.sheets.find(x => x.id === sheetId);
  if (!s) return;
  const next = prompt('請輸入工作表分頁名稱：', s.tabName);
  if (next !== null && next.trim() !== '') {
    s.tabName = next.trim();
    s.customTabName = true;
    saveState();
    renderTabs();
  }
}

function deleteSheet(sheetId) {
  if (appState.sheets.length <= 1) return;
  const s = appState.sheets.find(x => x.id === sheetId);
  if (!s) return;
  if (!confirm(`確定要刪除工作表「${s.tabName}」嗎？此動作無法復原（建議可先備份專案）。`)) return;
  appState.sheets = appState.sheets.filter(x => x.id !== sheetId);
  if (appState.activeSheetId === sheetId) {
    appState.activeSheetId = appState.sheets[0].id;
  }
  saveState();
  renderAll();
}

function openNewSheetModal(defaultMode = 'blank_practical') {
  const cur = getActiveSheet();
  document.getElementById('newSheetModeSelect').value = defaultMode;
  document.getElementById('nsYear').value = cur.meta.academicYear || '115';
  document.getElementById('nsSem').value = cur.meta.semester || '1';
  document.getElementById('nsGradeLevel').value = String(cur.meta.gradeLevel || 1);
  document.getElementById('nsTeacher').value = cur.meta.teacherName || '';
  const skipEl = document.getElementById('nsSkipExcluded');
  if (skipEl) skipEl.checked = true;
  toggleNewSheetModeUI();
  openModal('newSheetModal');
}

function autoSyncNewSheetGrade(clsVal) {
  const inferred = inferGradeLevelFromClassName(clsVal);
  if (inferred) {
    document.getElementById('nsGradeLevel').value = String(inferred);
  }
}

function toggleNewSheetModeUI() {
  const cur = getActiveSheet();
  const mode = document.getElementById('newSheetModeSelect').value;
  const skipRow = document.getElementById('nsSkipExcludedRow');
  const hasRosterCopy = (mode === 'copy_roster_practical' || mode === 'copy_roster_academic' || mode === 'copy_all');
  if (skipRow) skipRow.style.display = hasRosterCopy ? 'flex' : 'none';
  if (mode === 'copy_roster_practical' || mode === 'copy_roster_academic') {
    document.getElementById('nsClass').value = cur.meta.className || '';
    document.getElementById('nsGradeLevel').value = String(cur.meta.gradeLevel || 1);
    document.getElementById('nsCourse').value = '';
  } else if (mode === 'copy_structure') {
    document.getElementById('nsClass').value = '';
    document.getElementById('nsCourse').value = cur.meta.courseName || '';
  } else if (mode === 'copy_all') {
    document.getElementById('nsClass').value = cur.meta.className || '';
    document.getElementById('nsGradeLevel').value = String(cur.meta.gradeLevel || 1);
    document.getElementById('nsCourse').value = (cur.meta.courseName || '') + '(副本)';
  } else {
    document.getElementById('nsClass').value = '';
    document.getElementById('nsCourse').value = '';
  }
}

function confirmCreateSheet() {
  const cur = getActiveSheet();
  const mode = document.getElementById('newSheetModeSelect').value;
  const meta = {
    schoolName: cur.meta.schoolName || DEFAULT_SCHOOL,
    academicYear: document.getElementById('nsYear').value.trim() || '115',
    semester: document.getElementById('nsSem').value.trim() || '1',
    className: document.getElementById('nsClass').value.trim(),
    gradeLevel: Number(document.getElementById('nsGradeLevel').value) || 1,
    courseName: document.getElementById('nsCourse').value.trim(),
    teacherName: document.getElementById('nsTeacher').value.trim()
  };

  const skipExcluded = Boolean(document.getElementById('nsSkipExcluded')?.checked);
  let nextSheet = null;
  if (mode === 'blank_practical') {
    nextSheet = createSheet('practical', meta);
  } else if (mode === 'blank_academic') {
    nextSheet = createSheet('academic', meta);
  } else if (mode === 'copy_structure') {
    nextSheet = createSheet(cur.type, meta, cur.students.length);
    nextSheet.categories = JSON.parse(JSON.stringify(cur.categories));
  } else if (mode === 'copy_roster_practical' || mode === 'copy_roster_academic') {
    const targetType = mode === 'copy_roster_practical' ? 'practical' : 'academic';
    const srcStudents = skipExcluded ? cur.students.filter(s => !s.excluded) : cur.students;
    nextSheet = createSheet(targetType, meta, Math.max(1, srcStudents.length));
    nextSheet.students = srcStudents.map(s => ({
      ...createBlankStudent(),
      studentId: s.studentId,
      seatNo: s.seatNo,
      seatManual: s.seatManual,
      identityNote: s.identityNote,
      name: s.name,
      excluded: s.excluded
    }));
    if (nextSheet.students.length === 0) nextSheet.students.push(createBlankStudent());
  } else if (mode === 'copy_all') {
    nextSheet = JSON.parse(JSON.stringify(cur));
    nextSheet.id = uid('sheet');
    nextSheet.meta = meta;
    nextSheet.customTabName = false;
    if (skipExcluded) {
      nextSheet.students = nextSheet.students.filter(s => !s.excluded);
      if (nextSheet.students.length === 0) nextSheet.students.push(createBlankStudent());
    }
  }

  nextSheet.tabName = buildTabTitle(nextSheet.meta, nextSheet.type, appState.sheets.length + 1);
  appState.sheets.push(nextSheet);
  appState.activeSheetId = nextSheet.id;
  saveState();
  closeModal('newSheetModal');
  renderAll();
}

