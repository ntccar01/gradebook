// ----- Render Official Grade Table -----
function renderTable() {
  const sheet = getActiveSheet();
  const isPrac = sheet.type === 'practical';
  const unusedCols = getUnusedColIds(sheet);
  const hideEmptyInPrint = Boolean(appState.printOptions.hideEmptyCols);

  if (isPrac) {
    renderPracticalTable(sheet, unusedCols, hideEmptyInPrint);
  } else {
    renderAcademicTable(sheet, unusedCols, hideEmptyInPrint);
  }
  updateSheetHeaderDOM();
}

function countVisibleColsInCat(cat, unusedCols, hideEmptyInPrint) {
  if (!hideEmptyInPrint) return cat.cols.length;
  let cnt = 0;
  for (const col of cat.cols) {
    if (!unusedCols.has(col.id)) cnt++;
  }
  // Ensure at least 1 col stays visible so category header never collapses to 0
  return Math.max(1, cnt);
}

function renderPracticalTable(sheet, unusedCols, hideEmptyInPrint) {
  // Determine which columns are hidden during print
  const hiddenSet = new Set();
  if (hideEmptyInPrint) {
    for (const cat of sheet.categories) {
      const nonEmptyCount = cat.cols.filter(c => !unusedCols.has(c.id)).length;
      cat.cols.forEach((c, idx) => {
        if (unusedCols.has(c.id)) {
          // Keep first column if entire category is blank
          if (nonEmptyCount === 0 && idx === 0) return;
          hiddenSet.add(c.id);
        }
      });
    }
  }

  // Total visible data columns (excluding no-print ctrl col):
  // 4 student cols + sum(cat visible cols + 1 subtotal) + 2 final cols
  const catSpans = sheet.categories.map(cat =>
    cat.cols.filter(c => !hiddenSet.has(c.id)).length + 1
  );
  const totalVisibleCols = 4 + catSpans.reduce((a, b) => a + b, 0) + 2;

  // Build <colgroup> proportional widths for A4 landscape perfection
  let colgroupHtml = '<colgroup>';
  colgroupHtml += '<col style="width:48px">'; // 學號
  colgroupHtml += '<col style="width:23px">'; // 座號
  colgroupHtml += '<col style="width:34px">'; // 身分註記
  colgroupHtml += '<col style="width:56px">'; // 學生姓名
  for (const cat of sheet.categories) {
    for (const col of cat.cols) {
      const cls = hiddenSet.has(col.id) ? ' class="print-empty-col"' : '';
      colgroupHtml += `<col style="width:22px"${cls}>`;
    }
    colgroupHtml += '<col style="width:28px">'; // 平均(加權)
  }
  colgroupHtml += '<col style="width:32px">'; // 學期成績
  colgroupHtml += '<col style="width:40px">'; // 備註
  colgroupHtml += '<col class="ctrl-col no-print" style="width:42px">'; // 操作
  colgroupHtml += '</colgroup>';

  // Header rows 1 ~ 4
  let theadHtml = `<thead>
    <tr class="title-row">
      <th colspan="${totalVisibleCols}" id="liveSheetTitleText"></th>
      <th class="ctrl-col no-print" style="border:none !important; background:transparent !important;"></th>
    </tr>
    <tr>
      <th colspan="4" rowspan="2" class="class-box" id="liveSheetClassText"></th>`;

  sheet.categories.forEach((cat, cIdx) => {
    theadHtml += `
      <th colspan="${catSpans[cIdx]}" class="cat-header">
        ${escHtml(cat.title)}（佔
        <input type="number" class="weight-input" min="0" max="100" step="1" value="${escHtml(cat.weight)}"
               onchange="updateCategoryWeight(${cIdx}, this.value)" title="點擊微調配分百分比">
        <span class="weight-print-text">${escHtml(cat.weight)}</span>％）
      </th>`;
  });

  theadHtml += `
      <th rowspan="3" class="final-th">學期<br>成績</th>
      <th rowspan="3" class="subtotal-th">備註</th>
      <th rowspan="3" class="ctrl-col no-print">列操作</th>
    </tr>
    <tr>`;

  sheet.categories.forEach((cat, cIdx) => {
    theadHtml += `<th colspan="${catSpans[cIdx]}" class="cat-desc">${escHtml(cat.desc)}</th>`;
  });

  theadHtml += `</tr><tr>
      <th class="subtotal-th">學號</th>
      <th class="subtotal-th">座號</th>
      <th class="subtotal-th">身分<br>註記</th>
      <th class="subtotal-th">學生姓名</th>`;

  sheet.categories.forEach((cat, cIdx) => {
    cat.cols.forEach((col, colIdx) => {
      const empCls = hiddenSet.has(col.id) ? ' print-empty-col' : '';
      theadHtml += `
        <th class="subcol-th${empCls}">
          <div class="subcol-wrap">
            <textarea class="col-name-input" placeholder="自訂"
              onchange="updateSubColName(${cIdx}, ${colIdx}, this.value)"
              title="點擊自訂評量項目名稱">${escHtml(col.name)}</textarea>
            <span class="col-name-print">${escHtml(col.name)}</span>
            <button class="col-quick-btn no-print" onclick="openColQuickModal(${cIdx}, ${colIdx})" title="整欄快速填分 / 加減分">⚡</button>
          </div>
        </th>`;
    });
    theadHtml += `<th class="subtotal-th" title="加權後得分 = 該大項平均 × 配分%">平均</th>`;
  });

  theadHtml += `</tr></thead>`;

  // Body rows
  let tbodyHtml = '<tbody>';
  sheet.students.forEach((stu, rIdx) => {
    const g = computeStudentGrades(sheet, stu);
    const matchesFilter = checkStudentMatchesFilter(stu, g);
    const rowCls = [
      'stu-row',
      stu.excluded ? 'row-excluded' : '',
      activeFilterMode !== 'all' && matchesFilter ? 'row-highlight-filter' : ''
    ].filter(Boolean).join(' ');

    tbodyHtml += `<tr class="${rowCls}" data-row="${rIdx}">`;

    // Basic info: 學號, 座號, 身分註記, 學生姓名
    tbodyHtml += renderBasicCell(rIdx, 'studentId', stu.studentId, 0, '');
    tbodyHtml += renderBasicCell(rIdx, 'seatNo', stu.seatNo, 1, '');
    tbodyHtml += renderIdentitySelectCell(rIdx, stu.identityNote, 2);
    tbodyHtml += renderBasicCell(rIdx, 'name', stu.name, 3, 'name-input');

    let navColCursor = 4;
    sheet.categories.forEach((cat, cIdx) => {
      cat.cols.forEach((col) => {
        const rawVal = stu.scores[col.id] ?? '';
        const empCls = hiddenSet.has(col.id) ? ' print-empty-col' : '';
        tbodyHtml += renderScoreCell(rIdx, col.id, rawVal, navColCursor++, stu, empCls, g.thresholds.pass);
      });
      const cr = g.catResults[cIdx];
      const tip = cr.hasScore ? `原始平均 ${cr.rawAvgDisp1} × ${cat.weight}% = ${cr.weightedDisp1}` : '';
      tbodyHtml += `<td class="subtotal-td" id="sub_${rIdx}_${cIdx}" title="${escHtml(tip)}">${escHtml(cr.weightedDisp1)}</td>`;
    });

    // Final semester grade
    tbodyHtml += renderFinalGradeTd(rIdx, stu, g);

    // Remark (空白 / 扣考 / 自訂)
    tbodyHtml += renderRemarkSelectCell(rIdx, stu.remark, navColCursor++);

    // Row actions
    tbodyHtml += renderRowCtrlTd(rIdx, stu);
    tbodyHtml += `</tr>`;
  });
  tbodyHtml += '</tbody>';

  const compactCls = hiddenSet.size > 4 ? ' compact-hidden-cols' : '';
  document.getElementById('tableContainer').innerHTML =
    `<table class="grade-table table-practical${compactCls}">${colgroupHtml}${theadHtml}${tbodyHtml}</table>`;
}

function renderAcademicTable(sheet, unusedCols, hideEmptyInPrint) {
  const hiddenSet = new Set();
  if (hideEmptyInPrint) {
    for (const cat of sheet.categories) {
      const nonEmptyCount = cat.cols.filter(c => !unusedCols.has(c.id)).length;
      cat.cols.forEach((c, idx) => {
        if (unusedCols.has(c.id)) {
          if (nonEmptyCount === 0 && idx === 0) return;
          hiddenSet.add(c.id);
        }
      });
    }
  }

  // Academic columns (unified with Practical: separate 身分註記 on left & 備註 on right):
  // Basic: 學號, 座號, 身分註記, 姓名 (4 cols)
  // Cat 0 (期中考): visible cols + 平均 + 加權 (vis0 + 2)
  // Cat 1 (期末考): visible cols + 加權 (vis1 + 1)
  // Cat 2 (作業成績 vis2 cols) + 平時成績 (平均 + 加權 = 2 cols)
  // 學期總分 (1) + 備註 (1)
  const vis0 = sheet.categories[0].cols.filter(c => !hiddenSet.has(c.id)).length;
  const vis1 = sheet.categories[1].cols.filter(c => !hiddenSet.has(c.id)).length;
  const vis2 = sheet.categories[2].cols.filter(c => !hiddenSet.has(c.id)).length;
  const totalVisibleCols = 4 + (vis0 + 2) + (vis1 + 1) + (vis2 + 2) + 2;

  let colgroupHtml = '<colgroup>';
  colgroupHtml += '<col style="width:52px">'; // 學號
  colgroupHtml += '<col style="width:26px">'; // 座號
  colgroupHtml += '<col style="width:36px">'; // 身分註記
  colgroupHtml += '<col style="width:60px">'; // 姓名

  // Cat 0
  for (const col of sheet.categories[0].cols) {
    const cls = hiddenSet.has(col.id) ? ' class="print-empty-col"' : '';
    colgroupHtml += `<col style="width:35px"${cls}>`;
  }
  colgroupHtml += '<col style="width:35px"><col style="width:35px">';

  // Cat 1
  for (const col of sheet.categories[1].cols) {
    const cls = hiddenSet.has(col.id) ? ' class="print-empty-col"' : '';
    colgroupHtml += `<col style="width:36px"${cls}>`;
  }
  colgroupHtml += '<col style="width:35px">';

  // Cat 2
  for (const col of sheet.categories[2].cols) {
    const cls = hiddenSet.has(col.id) ? ' class="print-empty-col"' : '';
    colgroupHtml += `<col style="width:36px"${cls}>`;
  }
  colgroupHtml += '<col style="width:35px"><col style="width:35px">';

  colgroupHtml += '<col style="width:38px">'; // 學期總分
  colgroupHtml += '<col style="width:46px">'; // 備註
  colgroupHtml += '<col class="ctrl-col no-print" style="width:42px">';
  colgroupHtml += '</colgroup>';

  const c0 = sheet.categories[0];
  const c1 = sheet.categories[1];
  const c2 = sheet.categories[2];

  let theadHtml = `<thead>
    <tr class="title-row">
      <th colspan="${totalVisibleCols}" id="liveSheetTitleText"></th>
      <th class="ctrl-col no-print" style="border:none !important; background:transparent !important;"></th>
    </tr>
    <tr>
      <th colspan="4" class="class-box" id="liveSheetClassText"></th>
      <th colspan="${vis0 + 2}" class="cat-header">
        ${escHtml(c0.title)}（<input type="number" class="weight-input" min="0" max="100" step="1" value="${escHtml(c0.weight)}" onchange="updateCategoryWeight(0, this.value)"><span class="weight-print-text">${escHtml(c0.weight)}</span>％）
      </th>
      <th colspan="${vis1 + 1}" class="cat-header">
        ${escHtml(c1.title)}（<input type="number" class="weight-input" min="0" max="100" step="1" value="${escHtml(c1.weight)}" onchange="updateCategoryWeight(1, this.value)"><span class="weight-print-text">${escHtml(c1.weight)}</span>％）
      </th>
      <th colspan="${vis2}" class="cat-header">${escHtml(c2.title)}</th>
      <th colspan="2" class="cat-header">
        平時成績（<input type="number" class="weight-input" min="0" max="100" step="1" value="${escHtml(c2.weight)}" onchange="updateCategoryWeight(2, this.value)"><span class="weight-print-text">${escHtml(c2.weight)}</span>％）
      </th>
      <th rowspan="2" class="final-th">學期<br>總分</th>
      <th rowspan="2" class="subtotal-th">備註</th>
      <th rowspan="2" class="ctrl-col no-print">列操作</th>
    </tr>
    <tr>
      <th class="subtotal-th">學號</th>
      <th class="subtotal-th">座號</th>
      <th class="subtotal-th">身分<br>註記</th>
      <th class="subtotal-th">姓名</th>`;

  // Cat 0 subcols
  c0.cols.forEach((col, colIdx) => {
    const empCls = hiddenSet.has(col.id) ? ' print-empty-col' : '';
    theadHtml += renderSubcolTh(0, colIdx, col, empCls);
  });
  theadHtml += `<th class="subtotal-th">平均</th><th class="subtotal-th">${Number((c0.weight / 100).toFixed(2))}</th>`;

  // Cat 1 subcols
  c1.cols.forEach((col, colIdx) => {
    const empCls = hiddenSet.has(col.id) ? ' print-empty-col' : '';
    theadHtml += renderSubcolTh(1, colIdx, col, empCls);
  });
  theadHtml += `<th class="subtotal-th">${Number((c1.weight / 100).toFixed(2))}</th>`;

  // Cat 2 subcols
  c2.cols.forEach((col, colIdx) => {
    const empCls = hiddenSet.has(col.id) ? ' print-empty-col' : '';
    theadHtml += renderSubcolTh(2, colIdx, col, empCls);
  });
  theadHtml += `<th class="subtotal-th">平均</th><th class="subtotal-th">${Number((c2.weight / 100).toFixed(2))}</th>`;
  theadHtml += `</tr></thead>`;

  // Body
  let tbodyHtml = '<tbody>';
  sheet.students.forEach((stu, rIdx) => {
    const g = computeStudentGrades(sheet, stu);
    const matchesFilter = checkStudentMatchesFilter(stu, g);
    const rowCls = [
      'stu-row',
      stu.excluded ? 'row-excluded' : '',
      activeFilterMode !== 'all' && matchesFilter ? 'row-highlight-filter' : ''
    ].filter(Boolean).join(' ');

    tbodyHtml += `<tr class="${rowCls}" data-row="${rIdx}">`;
    tbodyHtml += renderBasicCell(rIdx, 'studentId', stu.studentId, 0, '');
    tbodyHtml += renderBasicCell(rIdx, 'seatNo', stu.seatNo, 1, '');
    tbodyHtml += renderIdentitySelectCell(rIdx, stu.identityNote, 2);
    tbodyHtml += renderBasicCell(rIdx, 'name', stu.name, 3, 'name-input');

    let navColCursor = 4;

    // Cat 0
    c0.cols.forEach((col) => {
      const empCls = hiddenSet.has(col.id) ? ' print-empty-col' : '';
      tbodyHtml += renderScoreCell(rIdx, col.id, stu.scores[col.id] ?? '', navColCursor++, stu, empCls, g.thresholds.pass);
    });
    tbodyHtml += `<td class="subtotal-td" id="subraw_${rIdx}_0">${escHtml(g.catResults[0].rawAvgDisp1)}</td>`;
    tbodyHtml += `<td class="subtotal-td" id="sub_${rIdx}_0">${escHtml(g.catResults[0].weightedDisp1)}</td>`;

    // Cat 1
    c1.cols.forEach((col) => {
      const empCls = hiddenSet.has(col.id) ? ' print-empty-col' : '';
      tbodyHtml += renderScoreCell(rIdx, col.id, stu.scores[col.id] ?? '', navColCursor++, stu, empCls, g.thresholds.pass);
    });
    tbodyHtml += `<td class="subtotal-td" id="sub_${rIdx}_1">${escHtml(g.catResults[1].weightedDisp1)}</td>`;

    // Cat 2
    c2.cols.forEach((col) => {
      const empCls = hiddenSet.has(col.id) ? ' print-empty-col' : '';
      tbodyHtml += renderScoreCell(rIdx, col.id, stu.scores[col.id] ?? '', navColCursor++, stu, empCls, g.thresholds.pass);
    });
    tbodyHtml += `<td class="subtotal-td" id="subraw_${rIdx}_2">${escHtml(g.catResults[2].rawAvgDisp1)}</td>`;
    tbodyHtml += `<td class="subtotal-td" id="sub_${rIdx}_2">${escHtml(g.catResults[2].weightedDisp1)}</td>`;

    // Final semester grade
    tbodyHtml += renderFinalGradeTd(rIdx, stu, g);

    // 備註 (空白 / 扣考 / 自訂)
    tbodyHtml += renderRemarkSelectCell(rIdx, stu.remark, navColCursor++);

    tbodyHtml += renderRowCtrlTd(rIdx, stu);
    tbodyHtml += `</tr>`;
  });
  tbodyHtml += '</tbody>';

  document.getElementById('tableContainer').innerHTML =
    `<table class="grade-table table-academic">${colgroupHtml}${theadHtml}${tbodyHtml}</table>`;
}

function renderSubcolTh(cIdx, colIdx, col, empCls) {
  return `
    <th class="subcol-th${empCls}">
      <div class="subcol-wrap">
        <textarea class="col-name-input" placeholder="自訂"
          onchange="updateSubColName(${cIdx}, ${colIdx}, this.value)"
          title="點擊自訂評量項目名稱">${escHtml(col.name)}</textarea>
        <span class="col-name-print">${escHtml(col.name)}</span>
        <button class="col-quick-btn no-print" onclick="openColQuickModal(${cIdx}, ${colIdx})" title="整欄快速填分 / 加減分">⚡</button>
      </div>
    </th>`;
}

function renderBasicCell(rIdx, field, val, navCol, extraCls) {
  return `
    <td>
      <input type="text" class="cell-input ${extraCls}"
        data-r="${rIdx}" data-navc="${navCol}" data-field="${field}"
        value="${escHtml(val)}"
        oninput="handleBasicInput(${rIdx}, '${field}', this)"
        onkeydown="handleGridKeydown(event, ${rIdx}, ${navCol})"
        onpaste="handleGridPaste(event, ${rIdx}, '${field}', true)">
      <span class="cell-print-val">${escHtml(val)}</span>
    </td>`;
}

function renderIdentitySelectCell(rIdx, val, navCol) {
  const clean = String(val ?? '').trim();
  const isIndig = clean === '原';
  const hasCustom = clean !== '' && clean !== '原';
  const activeCls = isIndig ? 'indig-active' : '';
  return `
    <td>
      <select class="cell-input cell-select ${activeCls}"
        data-r="${rIdx}" data-navc="${navCol}" data-field="identityNote"
        onchange="handleIdentitySelect(${rIdx}, this)"
        onkeydown="handleGridKeydown(event, ${rIdx}, ${navCol})"
        title="選擇原住民身分（標註「原」，依本表年級自動套用 40/50/60 分及格線）">
        <option value="" ${clean === '' ? 'selected' : ''}></option>
        <option value="原" ${isIndig ? 'selected' : ''}>原</option>
        ${hasCustom ? `<option value="${escHtml(clean)}" selected>${escHtml(clean)}</option>` : ''}
        <option value="__custom__">其他...</option>
      </select>
      <span class="cell-print-val">${escHtml(clean)}</span>
    </td>`;
}

function renderRemarkSelectCell(rIdx, val, navCol) {
  const clean = String(val ?? '').trim();
  const isBan = clean === '扣考';
  const hasCustom = clean !== '' && clean !== '扣考';
  const activeCls = isBan ? 'ban-active' : (clean === '' ? 'remark-empty' : '');
  return `
    <td>
      <select class="cell-input cell-select ${activeCls}"
        data-r="${rIdx}" data-navc="${navCol}" data-field="remark"
        onchange="handleRemarkSelect(${rIdx}, this)"
        onkeydown="handleGridKeydown(event, ${rIdx}, ${navCol})"
        title="選擇「扣考」時，學期總成績將自動標註為 0 分">
        <option value="" ${clean === '' ? 'selected' : ''}>空白</option>
        <option value="扣考" ${isBan ? 'selected' : ''}>扣考</option>
        ${hasCustom ? `<option value="${escHtml(clean)}" selected>${escHtml(clean)}</option>` : ''}
        <option value="__custom__">自訂...</option>
      </select>
      <span class="cell-print-val">${escHtml(clean)}</span>
    </td>`;
}

function renderScoreCell(rIdx, colId, val, navCol, stu, tdExtraCls = '', passThreshold = 60) {
  const clsInfo = getScoreVisualClass(val, stu, colId, passThreshold);
  return `
    <td class="${tdExtraCls.trim()}">
      <input type="text" inputmode="decimal" class="cell-input ${clsInfo.inputCls}"
        data-r="${rIdx}" data-navc="${navCol}" data-colid="${colId}"
        value="${escHtml(val)}" title="${escHtml(scoreProblemText(val))}" ${clsInfo.inputCls.includes('score-invalid') ? 'aria-invalid="true"' : ''}
        oninput="handleScoreInput(${rIdx}, '${colId}', this)"
        onkeydown="handleGridKeydown(event, ${rIdx}, ${navCol})"
        onpaste="handleGridPaste(event, ${rIdx}, '${colId}', false)">
      <span class="cell-print-val ${clsInfo.printCls}">${escHtml(val)}</span>
    </td>`;
}

function getScoreVisualClass(val, stu, colId, passThreshold = 60) {
  const p = parseCellScore(val);
  const isBackcalced = Boolean(stu.adjustment?.mode === 'backcalc' && stu.adjustment?.snapshotScores && (colId in stu.adjustment.snapshotScores));
  const classes = [];
  let printCls = '';
  if (p.invalid) classes.push('score-invalid');
  else if (p.kind === 'absent') classes.push('score-absent');
  else if (p.kind === 'excused') classes.push('score-excused');
  else if (p.kind === 'number' && p.val < passThreshold) {
    classes.push('score-fail');
    printCls = 'fail-val';
  }
  if (isBackcalced) classes.push('score-backcalced');
  return { inputCls: classes.join(' '), printCls };
}

function renderFinalGradeTd(rIdx, stu, g) {
  const hasFinal = g.finalScore !== null && g.finalScore !== undefined;
  const disp = hasFinal ? String(g.finalScore) : '';
  const tdCls = ['final-td'];
  const th = g.thresholds;
  let badgeHtml = '';
  let tip = `適用標準：${th.label}｜點擊可微調學期總成績（自動回推平時／職業道德分數）`;

  if (g.isBanned) {
    tdCls.push('grade-deadfail');
    badgeHtml = `<span class="adj-dot" style="background:#fee2e2;color:#b91c1c;" title="備註為扣考，總成績自動歸 0">扣考</span>`;
    tip = `此生備註為「扣考」，學期總成績自動標註為 0 分（將備註改回空白即可恢復原計算成績：${g.calcRoundedFinal ?? '無'}）`;
  } else {
    if (hasFinal && !stu.excluded) {
      if (g.finalScore < th.makeup) tdCls.push('grade-deadfail');
      else if (g.finalScore < th.pass) tdCls.push('grade-makeup');
    }
    const adj = stu.adjustment || { mode: 'none' };
    if (adj.mode === 'backcalc') {
      tdCls.push('grade-adjusted');
      badgeHtml = `<span class="adj-dot" title="已自動回推（微調前原分：${adj.originalRawFinal}）">回推</span>`;
      tip = `已自動回推（原 ${adj.originalRawFinal} 分 → ${disp} 分）｜${th.label}｜點擊可修改或一鍵還原`;
    } else if (adj.mode === 'override') {
      tdCls.push('grade-adjusted');
      badgeHtml = `<span class="adj-dot" title="已手動覆寫（公式計算分：${g.calcRoundedFinal ?? '-'}）">指定</span>`;
      tip = `已直接指定總分（原公式分：${g.calcRoundedFinal ?? '-'}）｜${th.label}｜點擊可修改或還原`;
    }
  }

  return `
    <td class="${tdCls.join(' ')}" id="final_${rIdx}" onclick="openSingleAdjustModal(${rIdx})" title="${escHtml(tip)}">
      <span class="no-print">${escHtml(disp)}${badgeHtml}</span>
      <span class="cell-print-val">${escHtml(disp)}</span>
    </td>`;
}

function renderRowCtrlTd(rIdx, stu) {
  return `
    <td class="ctrl-col no-print">
      <div class="row-ctrl-btns">
        <button class="icon-btn" onclick="toggleExcludeRow(${rIdx})" title="${stu.excluded ? '恢復計入班級統計' : '標記休學/轉出（不計入班級平均與及格率）'}">
          ${stu.excluded ? '↩' : '休'}
        </button>
        <button class="icon-btn del" onclick="deleteStudentRow(${rIdx})" title="刪除此列">✕</button>
      </div>
    </td>`;
}

