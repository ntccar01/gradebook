// ----- Full Render Pipeline -----
function renderAll() {
  applyPrintBodyClasses();
  renderMetaInputs();
  renderTable();
  renderStatsAndAlerts();
  renderTabs();
  renderSignatureFooter();
  updateUndoRedoButtonsDOM();
}

function applyPrintBodyClasses() {
  const po = appState.printOptions;
  document.body.classList.toggle('print-hide-empty', Boolean(po.hideEmptyCols));
  document.body.classList.toggle('print-highlight-fail', Boolean(po.highlightFailInPrint));
  document.getElementById('chkShowSig').checked = Boolean(po.showSignature);
  document.getElementById('chkHideEmpty').checked = Boolean(po.hideEmptyCols);
  document.getElementById('chkPrintFail').checked = Boolean(po.highlightFailInPrint);
}

function renderSignatureFooter() {
  const footer = document.getElementById('signatureFooter');
  footer.classList.toggle('hidden', !appState.printOptions.showSignature);
  document.getElementById('sigPrintDate').textContent = `列印日期：${todaySlash()}`;
}

function renderMetaInputs() {
  const sheet = getActiveSheet();
  const m = sheet.meta;
  const isPrac = sheet.type === 'practical';
  const container = document.getElementById('metaInputsContainer');

  container.innerHTML = `
    <span class="type-pill ${isPrac ? 'type-practical' : 'type-academic'}">
      ${isPrac ? '🛠️ 實習成績冊範本' : '📘 學科成績冊範本'}
    </span>
    <div class="field-inline">
      <label>校名抬頭</label>
      <input type="text" style="width:205px" value="${escHtml(m.schoolName)}"
             oninput="updateMetaField('schoolName', this.value)">
    </div>
    <div class="field-inline">
      <label>學年度</label>
      <input type="text" style="width:54px; text-align:center" value="${escHtml(m.academicYear)}"
             oninput="updateMetaField('academicYear', this.value)" placeholder="115">
    </div>
    <div class="field-inline">
      <label>學期</label>
      <input type="text" style="width:42px; text-align:center" value="${escHtml(m.semester)}"
             oninput="updateMetaField('semester', this.value)" placeholder="1">
    </div>
    <div class="field-inline">
      <label>班級</label>
      <input type="text" style="width:100px" value="${escHtml(m.className)}"
             oninput="updateMetaField('className', this.value)" placeholder="例：汽車一甲">
    </div>
    <div class="field-inline">
      <label>年級</label>
      <select id="metaGradeLevelSelect" onchange="updateGradeLevel(this.value)" title="影響原住民「原」學生及格分：一年級40分(30補考)、二年級50分(40補考)、三年級60分(40補考)">
        <option value="1" ${Number(m.gradeLevel) === 1 ? 'selected' : ''}>一年級 (原40及格)</option>
        <option value="2" ${Number(m.gradeLevel) === 2 ? 'selected' : ''}>二年級 (原50及格)</option>
        <option value="3" ${Number(m.gradeLevel) === 3 ? 'selected' : ''}>三年級 (原60及格)</option>
      </select>
    </div>
    <div class="field-inline">
      <label>${isPrac ? '科目' : '課程'}</label>
      <input type="text" style="width:145px" value="${escHtml(m.courseName)}"
             oninput="updateMetaField('courseName', this.value)" placeholder="輸入科目/課程名稱">
    </div>
    <div class="field-inline">
      <label>教師</label>
      <input type="text" style="width:95px" value="${escHtml(m.teacherName)}"
             oninput="updateMetaField('teacherName', this.value)" placeholder="教師姓名">
    </div>
    <div class="divider-v"></div>
    <div class="field-inline">
      <label>座號格式</label>
      <select onchange="toggleSeatPadFormat(this.value === 'pad')">
        <option value="pad" ${appState.seatPadZero ? 'selected' : ''}>末兩碼補零 (01)</option>
        <option value="int" ${!appState.seatPadZero ? 'selected' : ''}>整數不補零 (1)</option>
      </select>
    </div>
  `;
}

function updateMetaField(key, val) {
  const sheet = getActiveSheet();
  sheet.meta[key] = val;
  if (key === 'className') {
    const inferred = inferGradeLevelFromClassName(val);
    if (inferred && inferred !== Number(sheet.meta.gradeLevel)) {
      sheet.meta.gradeLevel = inferred;
      const sel = document.getElementById('metaGradeLevelSelect');
      if (sel) sel.value = String(inferred);
      renderTable();
      renderStatsAndAlerts();
    }
  }
  if (!sheet.customTabName && (key === 'className' || key === 'courseName')) {
    const idx = appState.sheets.indexOf(sheet) + 1;
    sheet.tabName = buildTabTitle(sheet.meta, sheet.type, idx);
    renderTabs();
  }
  updateSheetHeaderDOM();
  saveState();
}

function updateGradeLevel(val) {
  const sheet = getActiveSheet();
  sheet.meta.gradeLevel = Number(val) || 1;
  saveState();
  renderTable();
  renderStatsAndAlerts();
}

function updateSheetHeaderDOM() {
  const sheet = getActiveSheet();
  const m = sheet.meta;
  const yr = (m.academicYear || 'OO').trim();
  const sem = (m.semester || 'O').trim();
  const cls = (m.className || '').trim();
  const crs = (m.courseName || '').trim();
  const tch = (m.teacherName || '').trim();
  const sch = (m.schoolName || DEFAULT_SCHOOL).trim();

  const elTitle = document.getElementById('liveSheetTitleText');
  if (elTitle) {
    if (sheet.type === 'practical') {
      elTitle.innerHTML = `
        <div class="title-flex">
          <span class="title-main">${escHtml(sch)} ${escHtml(yr)} 學年度第 ${escHtml(sem)} 學期實習成績表</span>
          <span class="title-meta">
            <span>教師：${escHtml(tch || '　　　')}</span>
            <span>科目：${escHtml(crs || '　　　　　')}</span>
          </span>
        </div>`;
    } else {
      elTitle.innerHTML = `
        <div class="title-flex">
          <span class="title-main">${escHtml(sch)}　${escHtml(yr)} 學年度 第 ${escHtml(sem)} 學期</span>
          <span class="title-meta">
            <span>課程：${escHtml(crs || '　　　　　')}</span>
            <span>教師：${escHtml(tch || '　　　')}</span>
          </span>
        </div>`;
    }
  }
  const elClass = document.getElementById('liveSheetClassText');
  if (elClass) {
    elClass.textContent = `班級：${cls}`;
  }
}

function toggleSeatPadFormat(padZero) {
  appState.seatPadZero = padZero;
  const sheet = getActiveSheet();
  for (const stu of sheet.students) {
    if (!stu.seatManual && (stu.studentId || '').trim()) {
      stu.seatNo = deriveSeatFromStudentId(stu.studentId, padZero);
    } else if ((stu.seatNo || '').trim() && /^\d+$/.test(stu.seatNo.trim())) {
      const n = parseInt(stu.seatNo.trim(), 10);
      stu.seatNo = padZero ? String(n).padStart(2, '0') : String(n);
    }
  }
  saveState();
  renderTable();
}

function updatePrintOption(key, val) {
  appState.printOptions[key] = val;
  saveState();
  applyPrintBodyClasses();
  renderSignatureFooter();
  renderTable(); // Refresh dynamic colspans for print-hide-empty
}

