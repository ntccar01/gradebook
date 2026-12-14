// ----- Fast Live Cell Handlers (Zero Re-render Lag While Typing!) -----
function handleBasicInput(rIdx, field, inputEl) {
  const sheet = getActiveSheet();
  const stu = sheet.students[rIdx];
  if (!stu) return;
  pushCellEditUndoOnce(rIdx, field, '修改學生基本資料');
  const val = inputEl.value;
  stu[field] = val;

  // Sync print span next to input
  const printSpan = inputEl.parentElement.querySelector('.cell-print-val');
  if (printSpan) printSpan.textContent = val;

  // Auto-derive seatNo from studentId last 2 digits!
  if (field === 'studentId') {
    if (!stu.seatManual || !(stu.seatNo || '').trim()) {
      stu.seatNo = deriveSeatFromStudentId(val, appState.seatPadZero);
      stu.seatManual = false;
      const tr = inputEl.closest('tr');
      const seatInput = tr?.querySelector('input[data-field="seatNo"]');
      if (seatInput) {
        seatInput.value = stu.seatNo;
        const sp = seatInput.parentElement.querySelector('.cell-print-val');
        if (sp) sp.textContent = stu.seatNo;
      }
    }
  } else if (field === 'seatNo') {
    stu.seatManual = Boolean(val.trim());
  }

  saveState();
  renderStatsAndAlerts();
}

function handleIdentitySelect(rIdx, selEl) {
  const sheet = getActiveSheet();
  const stu = sheet.students[rIdx];
  if (!stu) return;
  let val = selEl.value;
  if (val === '__custom__') {
    const inp = prompt('請輸入自訂身分註記（若為原住民請輸入「原」）：', stu.identityNote || '');
    if (inp === null) {
      renderTable();
      return;
    }
    val = normalizeIdentityNote(inp);
  }
  pushUndoSnapshot('修改身分註記');
  stu.identityNote = val;
  saveState();
  renderTable();
  renderStatsAndAlerts();
}

function handleRemarkSelect(rIdx, selEl) {
  const sheet = getActiveSheet();
  const stu = sheet.students[rIdx];
  if (!stu) return;
  let val = selEl.value;
  if (val === '__custom__') {
    const inp = prompt('請輸入自訂備註文字（輸入「扣考」將自動把總成績標註為 0 分）：', stu.remark || '');
    if (inp === null) {
      renderTable();
      return;
    }
    val = inp.trim();
  }
  pushUndoSnapshot('修改備註/扣考狀態');
  stu.remark = val;
  saveState();
  renderTable();
  renderStatsAndAlerts();
}

function handleScoreInput(rIdx, colId, inputEl) {
  const sheet = getActiveSheet();
  const stu = sheet.students[rIdx];
  if (!stu) return;

  pushCellEditUndoOnce(rIdx, colId, '輸入單格成績');
  const val = inputEl.value;
  stu.scores[colId] = val;
  const th = getStudentThresholds(sheet, stu);

  // Update visual styling of this input & print span immediately
  const clsInfo = getScoreVisualClass(val, stu, colId, th.pass);
  inputEl.className = `cell-input ${clsInfo.inputCls}`;
  const problem = scoreProblemText(val);
  inputEl.title = problem;
  if (problem) inputEl.setAttribute('aria-invalid', 'true'); else inputEl.removeAttribute('aria-invalid');
  const printSpan = inputEl.parentElement.querySelector('.cell-print-val');
  if (printSpan) {
    printSpan.textContent = val;
    printSpan.className = `cell-print-val ${clsInfo.printCls}`;
  }

  // Update this student's subtotals & final grade in-place without losing focus
  refreshSingleRowTotalsDOM(sheet, rIdx);
  saveState();
  renderStatsAndAlerts();
}

function refreshSingleRowTotalsDOM(sheet, rIdx) {
  const stu = sheet.students[rIdx];
  const g = computeStudentGrades(sheet, stu);

  sheet.categories.forEach((cat, cIdx) => {
    const cr = g.catResults[cIdx];
    const subTd = document.getElementById(`sub_${rIdx}_${cIdx}`);
    if (subTd) {
      subTd.textContent = cr.weightedDisp1;
      subTd.title = cr.hasScore ? `原始平均 ${cr.rawAvgDisp1} × ${cat.weight}% = ${cr.weightedDisp1}` : '';
    }
    const subRawTd = document.getElementById(`subraw_${rIdx}_${cIdx}`);
    if (subRawTd) {
      subRawTd.textContent = cr.rawAvgDisp1;
    }
  });

  const finalTd = document.getElementById(`final_${rIdx}`);
  if (finalTd) {
    const temp = document.createElement('tbody');
    temp.innerHTML = `<tr>${renderFinalGradeTd(rIdx, stu, g)}</tr>`;
    finalTd.replaceWith(temp.firstElementChild.firstElementChild);
  }
}

// Excel-like keyboard navigation (Enter -> down, Up/Down/Left/Right)
function handleGridKeydown(e, rIdx, navCol) {
  const sheet = getActiveSheet();
  const maxRow = sheet.students.length - 1;

  if (e.key === 'Enter') {
    e.preventDefault();
    const nextRow = e.shiftKey ? Math.max(0, rIdx - 1) : Math.min(maxRow, rIdx + 1);
    focusGridCell(nextRow, navCol);
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    focusGridCell(Math.min(maxRow, rIdx + 1), navCol);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    focusGridCell(Math.max(0, rIdx - 1), navCol);
  } else if (e.key === 'ArrowRight' && (e.target.tagName === 'SELECT' || e.target.selectionStart === e.target.value.length)) {
    e.preventDefault();
    focusGridCell(rIdx, navCol + 1);
  } else if (e.key === 'ArrowLeft' && (e.target.tagName === 'SELECT' || e.target.selectionStart === 0)) {
    e.preventDefault();
    focusGridCell(rIdx, Math.max(0, navCol - 1));
  }
}

function focusGridCell(rIdx, navCol) {
  const target = document.querySelector(`.cell-input[data-r="${rIdx}"][data-navc="${navCol}"]`);
  if (target) {
    target.focus();
    if (typeof target.select === 'function') target.select();
  }
}

// Multi-cell vertical/2D paste directly inside the grid (just like Excel! — 建議 3: 附貼上提示、一鍵復原與自動濾除誤選之姓名/學號欄)
function handleGridPaste(e, startRow, startKey, isBasicField) {
  const text = (e.clipboardData || window.clipboardData).getData('text');
  if (!text || (!text.includes('\n') && !text.includes('\t'))) return; // Normal single-value paste

  e.preventDefault();
  let rows = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  if (rows[rows.length - 1] === '') rows.pop();
  if (rows.length === 0) return;

  const sheet = getActiveSheet();
  const navDescriptors = buildNavDescriptors(sheet);
  const startNavIdx = navDescriptors.findIndex(d =>
    isBasicField ? (d.isBasic && d.key === startKey) : (!d.isBasic && d.key === startKey)
  );
  if (startNavIdx < 0) return;

  let matrix = rows.map(line => line.split('\t').map(s => s.trim()));

  // Smart guard when pasting into a SCORE column (!isBasicField):
  // ONLY triggers when leading column(s) are non-numeric/ID tokens that actually match known students in this sheet!
  if (!isBasicField) {
    // Strip optional header row ONLY if row 0 explicitly contains header keywords (never strip numeric typos like 850 or blank rows!)
    const hasExplicitHeaderKeyword = matrix[0].some(c =>
      /^(學號|座號|姓名|學生姓名|成績|分數|得分|總分|實作\d*|報告\d*|測驗\d*|期中考?|期末考?|平時成績?|作業\d*|score|name|student\s*id)$/i.test(c)
    );
    if (
      matrix.length > 1 &&
      hasExplicitHeaderKeyword &&
      matrix[0].every(c => c === '' || !isPlausibleScoreValue(c))
    ) {
      matrix = matrix.slice(1);
    }

    const maxCols = Math.max(...matrix.map(r => r.length));
    if (maxCols >= 2) {
      let leadIdentityCols = 0;
      for (let c = 0; c < maxCols - 1; c++) {
        const nonEmpty = matrix.map(r => r[c] || '').filter(Boolean);
        if (nonEmpty.length === 0) break;
        // Identity column cells must either be non-numeric text (names) or >=4-digit student IDs, NOT out-of-range score typos unless matching student IDs
        const idLikeCount = nonEmpty.filter(v => Number.isNaN(Number(v)) || /^[A-Za-z]?\d{4,}$/.test(v)).length;
        if (idLikeCount / nonEmpty.length >= 0.6) {
          leadIdentityCols = c + 1;
        } else {
          break;
        }
      }

      if (leadIdentityCols > 0) {
        let matchHits = 0;
        for (const r of matrix) {
          if (findMatchingStudentIndex(sheet, r.slice(0, leadIdentityCols), false) >= 0) matchHits++;
        }

        // Require actual student ID / Name matches in this class before stripping leading columns!
        if (matchHits > 0) {
          pushUndoSnapshot('表格智慧對位貼上成績');
          const scoreDescs = navDescriptors.slice(startNavIdx).filter(d => !d.isBasic);
          let writtenCells = 0;
          let matchedRows = 0;

          matrix.forEach((r) => {
            const keyPart = r.slice(0, leadIdentityCols);
            const scorePart = r.slice(leadIdentityCols);
            const targetRowIdx = findMatchingStudentIndex(sheet, keyPart, true);
            if (targetRowIdx < 0) return;
            matchedRows++;
            scorePart.forEach((sc, cOffset) => {
              const desc = scoreDescs[cOffset];
              if (!desc) return;
              sheet.students[targetRowIdx].scores[desc.key] = cleanExternalScoreToken(sc);
              writtenCells++;
            });
          });

          saveState();
          renderAll();
          showUndoToast(`✅ 已自動濾除前 ${leadIdentityCols} 欄學號/姓名，精準對位貼入 ${matchedRows} 位學生（共 ${writtenCells} 格成績）`);
          return;
        }
      }
    }
  }

  pushUndoSnapshot('表格直接貼上');

  const neededLen = startRow + matrix.length;
  while (sheet.students.length < neededLen) {
    sheet.students.push(createBlankStudent());
  }

  let writtenCells = 0;
  let maxColsTouched = 0;

  matrix.forEach((cells, rOffset) => {
    maxColsTouched = Math.max(maxColsTouched, cells.length);
    const stu = sheet.students[startRow + rOffset];
    cells.forEach((clean, cOffset) => {
      const desc = navDescriptors[startNavIdx + cOffset];
      if (!desc) return;
      if (desc.isBasic) {
        stu[desc.key] = desc.key === 'identityNote' ? normalizeIdentityNote(clean) : clean;
        if (desc.key === 'studentId' && (!stu.seatManual || !stu.seatNo)) {
          stu.seatNo = deriveSeatFromStudentId(clean, appState.seatPadZero);
        }
      } else {
        stu.scores[desc.key] = cleanExternalScoreToken(clean);
      }
      writtenCells++;
    });
  });

  saveState();
  renderAll();
  showUndoToast(`✅ 已直接貼入 ${matrix.length} 列 × ${maxColsTouched} 欄（共 ${writtenCells} 格資料）`);
}

function buildNavDescriptors(sheet) {
  const list = [];
  list.push({ isBasic: true, key: 'studentId' });
  list.push({ isBasic: true, key: 'seatNo' });
  list.push({ isBasic: true, key: 'identityNote' });
  list.push({ isBasic: true, key: 'name' });
  for (const cat of sheet.categories) {
    for (const col of cat.cols) list.push({ isBasic: false, key: col.id });
  }
  list.push({ isBasic: true, key: 'remark' });
  return list;
}

