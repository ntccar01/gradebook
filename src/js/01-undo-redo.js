function loadUndoSession() {
  if (typeof secIsEnabled === 'function' && secIsEnabled()) return;   // 啟用密碼保護時不把復原記錄（含成績）留在 sessionStorage
  try {
    if (typeof sessionStorage !== 'undefined') {
      const u = sessionStorage.getItem(UNDO_SESSION_KEY);
      const r = sessionStorage.getItem(REDO_SESSION_KEY);
      if (u) undoStack = JSON.parse(u) || [];
      if (r) redoStack = JSON.parse(r) || [];
    }
  } catch (e) {
    undoStack = [];
    redoStack = [];
  }
}

function saveUndoSession() {
  if (typeof secIsEnabled === 'function' && secIsEnabled()) { updateUndoRedoButtonsDOM(); return; }
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(UNDO_SESSION_KEY, JSON.stringify(undoStack));
      sessionStorage.setItem(REDO_SESSION_KEY, JSON.stringify(redoStack));
    }
  } catch (e) { /* ignore quota errors */ }
  updateUndoRedoButtonsDOM();
}

function updateUndoRedoButtonsDOM() {
  const uBtn = document.getElementById('btnTopUndo');
  const rBtn = document.getElementById('btnTopRedo');
  if (uBtn) {
    const cnt = undoStack.length;
    uBtn.disabled = cnt === 0;
    uBtn.classList.toggle('btn-undo-active', cnt > 0);
    const lastLabel = cnt > 0 ? undoStack[cnt - 1].actionLabel : '';
    uBtn.textContent = cnt > 0 ? `↩ 復原 (${cnt})` : '↩ 復原';
    uBtn.title = cnt > 0 ? `點擊復原：${lastLabel}（快速鍵 Ctrl+Z）` : '目前沒有可復原的動作';
  }
  if (rBtn) {
    const rCnt = redoStack.length;
    rBtn.disabled = rCnt === 0;
    const nextLabel = rCnt > 0 ? redoStack[rCnt - 1].actionLabel : '';
    rBtn.title = rCnt > 0 ? `點擊重做：${nextLabel}（快速鍵 Ctrl+Y）` : '目前沒有可重做的動作';
  }
}

function captureSheetSnapshot(sheet, actionLabel) {
  return {
    sheetId: sheet.id,
    actionLabel,
    metaJson: JSON.stringify(sheet.meta),
    categoriesJson: JSON.stringify(sheet.categories),
    studentsJson: JSON.stringify(sheet.students)
  };
}

function pushUndoSnapshot(actionLabel, clearCellKey = true) {
  const sheet = getActiveSheet();
  if (!sheet) return;
  if (clearCellKey) lastCellEditSnapKey = null;
  undoStack.push(captureSheetSnapshot(sheet, actionLabel));
  if (undoStack.length > 15) undoStack.shift();
  redoStack = [];
  saveUndoSession();
}

function pushCellEditUndoOnce(rIdx, fieldOrColKey, label) {
  const sheet = getActiveSheet();
  if (!sheet) return;
  const key = `${sheet.id}_${rIdx}_${fieldOrColKey}`;
  if (lastCellEditSnapKey === key) return;
  pushUndoSnapshot(label, false);
  lastCellEditSnapKey = key;
}

function showUndoToast(message) {
  const toast = document.getElementById('undoToast');
  const msgEl = document.getElementById('undoToastMsg');
  if (!toast || !msgEl) return;
  msgEl.textContent = message;
  toast.classList.add('show');
  if (undoToastTimer) clearTimeout(undoToastTimer);
  undoToastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 20000);
}

function hideUndoToast() {
  const toast = document.getElementById('undoToast');
  if (toast) toast.classList.remove('show');
  if (undoToastTimer) clearTimeout(undoToastTimer);
}

function performUndo() {
  if (undoStack.length === 0) return;
  const snap = undoStack.pop();
  const targetSheet = appState.sheets.find(s => s.id === snap.sheetId);
  if (!targetSheet) return;

  redoStack.push(captureSheetSnapshot(targetSheet, snap.actionLabel));
  appState.activeSheetId = targetSheet.id;
  if (snap.metaJson) targetSheet.meta = JSON.parse(snap.metaJson);
  targetSheet.categories = JSON.parse(snap.categoriesJson);
  targetSheet.students = JSON.parse(snap.studentsJson);
  lastCellEditSnapKey = null;

  hideUndoToast();
  saveUndoSession();
  saveState();
  renderAll();
}

function performRedo() {
  if (redoStack.length === 0) return;
  const snap = redoStack.pop();
  const targetSheet = appState.sheets.find(s => s.id === snap.sheetId);
  if (!targetSheet) return;

  undoStack.push(captureSheetSnapshot(targetSheet, snap.actionLabel));
  appState.activeSheetId = targetSheet.id;
  if (snap.metaJson) targetSheet.meta = JSON.parse(snap.metaJson);
  targetSheet.categories = JSON.parse(snap.categoriesJson);
  targetSheet.students = JSON.parse(snap.studentsJson);
  lastCellEditSnapKey = null;

  hideUndoToast();
  saveUndoSession();
  saveState();
  renderAll();
}
