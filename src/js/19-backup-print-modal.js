// ----- JSON Project Backup & Restore -----
// exportJsonBackup 已移至 21-backup.js（支援加密備份與備份時間記錄）

let pendingEncryptedBackup = null;

function handleJsonRestore(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => { restoreFromBackupText(String(e.target.result)); };
  reader.readAsText(file, 'utf-8');
  event.target.value = '';
}

// 備份文字 → 判斷是否加密 → 還原
async function restoreFromBackupText(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    notify('載入備份失敗：檔案不是有效的備份檔（' + err.message + '）', 'error');
    return;
  }
  if (parsed && parsed.ntcEncBackup) {
    pendingEncryptedBackup = parsed;
    document.getElementById('restorePwInput').value = '';
    document.getElementById('restorePwErr').textContent = '';
    openModal('restorePwModal');
    setTimeout(() => document.getElementById('restorePwInput').focus(), 50);
    return;
  }
  restoreFromParsed(parsed);
}

function restoreFromParsed(parsed) {
  const prevSnapshotJson = JSON.stringify(appState);
  try {
    const cleanState = validateAndNormalizeState(parsed);
    appState = cleanState;
    // Clear stale pre-restore undo/redo snapshots so Undo won't clobber newly loaded backup
    undoStack = [];
    redoStack = [];
    lastCellEditSnapKey = null;
    hideUndoToast();
    saveUndoSession();
    renderAll();
    const savedOk = saveState();
    if (savedOk) {
      notify(`成功載入備份！共還原 ${appState.sheets.length} 個工作表。`, 'success');
    } else {
      notify(`已載入 ${appState.sheets.length} 個工作表至畫面，但寫入瀏覽器本機儲存失敗（可能為無痕限制或空間不足），關閉網頁前請務必點「備份專案」或「匯出 Excel」保存！`, 'error');
    }
  } catch (err) {
    appState = JSON.parse(prevSnapshotJson);
    renderAll();
    notify('載入備份失敗：' + err.message, 'error');
  }
}

function triggerBlobDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 200);
}

// ----- Print & Modal Controls -----
function togglePrintPreview(on) {
  document.body.classList.toggle('print-preview-mode', on);
  if (on) window.scrollTo(0, 0);
}

function triggerBrowserPrint() {
  window.print();
}

function openUserManual(anchor = '') {
  const url = 'manual.html' + (anchor ? '#' + anchor : '');
  window.open(url, '_blank', 'noopener');
}

function openModal(id) {
  document.getElementById(id).classList.add('open');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

// Close modals on Escape key & Global Ctrl+Z / Ctrl+Y Undo/Redo shortcuts
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal-backdrop.open').forEach(m => m.classList.remove('open'));
    if (document.body.classList.contains('print-preview-mode')) {
      togglePrintPreview(false);
    }
    return;
  }

  // Global Ctrl+Z (Undo) & Ctrl+Y / Ctrl+Shift+Z (Redo) when no modal is open
  const anyModalOpen = document.querySelector('.modal-backdrop.open') !== null;
  if (!anyModalOpen && (e.ctrlKey || e.metaKey)) {
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) {
      if (undoStack.length > 0) {
        e.preventDefault();
        performUndo();
      }
    } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
      if (redoStack.length > 0) {
        e.preventDefault();
        performRedo();
      }
    }
  }
});

