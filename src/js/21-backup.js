// =========================================================================
//   資料遺失防護：備份狀態、關閉分頁提醒、自動備份（資料夾 / 自動下載備援）、從備份資料夾還原
// =========================================================================
let BACKUP_IDB_KEY = 'backupDir';
let BACKUP_META_KEY = 'ntc_gradebook_backup_meta_v1';   // 每台電腦／瀏覽器各自的備份狀態（不隨專案備份檔走）
const BACKUP_WARN_DAYS = 7;
const AUTO_BACKUP_DELAY_MS = 20000;
function backupFolderLatestName() {
  const tag = typeof wsFileTag === 'function' ? wsFileTag() : '';
  return `成績登錄系統_自動備份${tag ? '_' + tag : ''}_最新.json`;
}

let lastSaveFailed = false;
let changedSinceBackup = false;
let backupDirHandle = null;
let autoBackupTimer = null;
let backupMeta = null;

function loadBackupMeta() {
  const def = { lastBackupAt: null, mode: 'download', lastAutoDownloadAt: null, folderName: '', lastFolderBackupAt: null };
  try { return Object.assign(def, JSON.parse(localStorage.getItem(BACKUP_META_KEY) || '{}')); } catch (_) { return def; }
}
function saveBackupMeta() {
  try { localStorage.setItem(BACKUP_META_KEY, JSON.stringify(backupMeta)); } catch (_) { /* ignore */ }
}
function getBackupMeta() { if (!backupMeta) backupMeta = loadBackupMeta(); return backupMeta; }

function daysSinceBackup() {
  const m = getBackupMeta();
  if (!m.lastBackupAt) return null;
  const ms = Date.now() - new Date(m.lastBackupAt).getTime();
  return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 86400000)) : null;
}

function markBackupDone() {
  const m = getBackupMeta();
  m.lastBackupAt = new Date().toISOString();
  saveBackupMeta();
  changedSinceBackup = false;
  updateBackupStatusDOM();
}

function updateBackupStatusDOM() {
  const el = document.getElementById('backupStatus');
  if (!el) return;
  const d = daysSinceBackup();
  el.classList.remove('backup-old');
  if (d === null) {
    el.textContent = '⚠️ 尚未備份';
    el.classList.add('backup-old');
  } else if (d === 0) {
    el.textContent = '💾 今天已備份';
  } else {
    el.textContent = `💾 距上次備份 ${d} 天`;
    if (d > BACKUP_WARN_DAYS) el.classList.add('backup-old');
  }
}

function hasMeaningfulData() {
  if (!appState) return false;
  return appState.sheets.some(sh => sh.students.some(st =>
    (st.studentId || '').trim() || (st.name || '').trim() || Object.values(st.scores || {}).some(v => String(v).trim() !== '')));
}

window.addEventListener('beforeunload', (e) => {
  const d = daysSinceBackup();
  const stale = d === null || d > BACKUP_WARN_DAYS;
  if (lastSaveFailed || (changedSinceBackup && stale && hasMeaningfulData())) {
    e.preventDefault();
    e.returnValue = '';
  }
});

// saveState 成功後呼叫
function onStateSaved() {
  changedSinceBackup = true;
  scheduleAutoBackup();
}

// ----- 組出備份內容（已啟用密碼保護時一律加密） -----
async function buildBackupText(forcePlain = false) {
  if (!forcePlain && typeof secIsEnabled === 'function' && secIsEnabled()) {
    return JSON.stringify(await secBuildEncryptedBackup(), null, 1);
  }
  return JSON.stringify(appState, null, 2);
}

function backupFileName(prefix = '成績登錄系統備份') {
  const sheet = getActiveSheet();
  const tag = typeof wsFileTag === 'function' ? wsFileTag() : '';
  return `${prefix}${tag ? '_' + tag : ''}_${(sheet && sheet.meta.academicYear) || ''}學年_${todaySlash().replace(/\//g, '')}.json`;
}

// 手動備份按鈕
async function exportJsonBackup() {
  try {
    let forcePlain = false;
    if (typeof secIsEnabled === 'function' && secIsEnabled()) {
      forcePlain = !confirm('目前已啟用密碼保護。\n\n按「確定」＝下載「加密」備份（開啟時需要密碼，較安全，建議）。\n按「取消」＝下載未加密的明文備份（含學號姓名，任何人都能開啟）。');
    }
    const text = await buildBackupText(forcePlain);
    triggerBlobDownload(new Blob([text], { type: 'application/json' }), backupFileName(forcePlain || !secIsEnabled() ? '成績登錄系統備份' : '成績登錄系統加密備份'));
    markBackupDone();
    notify('備份檔已下載。請放到雲端硬碟或隨身碟等「不是這台電腦」的地方。', 'success');
  } catch (e) {
    notify('備份失敗：' + e.message, 'error');
  }
}

// ----- IndexedDB：保存資料夾授權（FileSystemDirectoryHandle 不能放 localStorage） -----
function idbOpen() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('ntc_gradebook_handles', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('h');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet(key) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const r = db.transaction('h').objectStore('h').get(key);
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
}
async function idbSet(key, val) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('h', 'readwrite'); tx.objectStore('h').put(val, key);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
}
async function idbDelete(key) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('h', 'readwrite'); tx.objectStore('h').delete(key);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
}

function folderBackupSupported() { return typeof window.showDirectoryPicker === 'function' && typeof indexedDB !== 'undefined'; }

async function initBackupSystem() {
  getBackupMeta();
  updateBackupStatusDOM();
  if (folderBackupSupported() && getBackupMeta().mode === 'folder') {
    try { backupDirHandle = (await idbGet(BACKUP_IDB_KEY)) || null; } catch (_) { backupDirHandle = null; }
  }
}

async function folderPermission(interactive) {
  if (!backupDirHandle) return false;
  try {
    let p = await backupDirHandle.queryPermission({ mode: 'readwrite' });
    if (p === 'granted') return true;
    if (interactive) p = await backupDirHandle.requestPermission({ mode: 'readwrite' });
    return p === 'granted';
  } catch (_) { return false; }
}

async function writeFolderFile(name, text) {
  const fh = await backupDirHandle.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
}

async function runFolderBackup(interactive = false) {
  if (!appState || !backupDirHandle) return false;
  if (!(await folderPermission(interactive))) return false;
  try {
    const text = await buildBackupText();
    await writeFolderFile(backupFolderLatestName(), text);
    const day = todaySlash().replace(/\//g, '');
    await writeFolderFile(`成績登錄系統_自動備份${wsFileTag() ? '_' + wsFileTag() : ''}_${day}.json`, text);   // 每天保留一份，同一天覆蓋
    const m = getBackupMeta(); m.lastFolderBackupAt = new Date().toISOString(); saveBackupMeta();
    markBackupDone();
    return true;
  } catch (e) {
    console.warn('資料夾備份失敗', e);
    notify('自動備份到資料夾失敗：' + e.message, 'error');
    return false;
  }
}

function scheduleAutoBackup() {
  const m = getBackupMeta();
  if (m.mode === 'off' || !appState) return;
  clearTimeout(autoBackupTimer);
  autoBackupTimer = setTimeout(async () => {
    if (!appState) return;
    if (m.mode === 'folder' && backupDirHandle) {
      if (await runFolderBackup(false)) return;
      // 授權過期或失敗：提示老師，並退回「每日自動下載」，避免整天都沒備份
      updateBackupStatusDOM();
      notify('備份資料夾需要重新授權，已暫時改為自動下載。請點上方「🗄️ 自動備份」重新啟用。', 'warn');
    }
    await autoDownloadIfDue();
  }, AUTO_BACKUP_DELAY_MS);
}

// 備援：沒有綁定資料夾（或瀏覽器不支援）時，每天最多自動下載一份
async function autoDownloadIfDue() {
  const m = getBackupMeta();
  if (m.mode === 'off') return;
  const last = m.lastAutoDownloadAt ? new Date(m.lastAutoDownloadAt).getTime() : 0;
  if (Date.now() - last < 20 * 3600 * 1000) return;
  try {
    const text = await buildBackupText();
    triggerBlobDownload(new Blob([text], { type: 'application/json' }), backupFileName('成績登錄系統自動備份'));
    m.lastAutoDownloadAt = new Date().toISOString(); saveBackupMeta();
    markBackupDone();
    notify('已自動下載一份備份檔到「下載」資料夾。', 'info');
  } catch (e) { console.warn('自動下載備份失敗', e); }
}

// ----- 設定視窗 -----
function openBackupModal() {
  renderBackupModal();
  openModal('backupModal');
}

function renderBackupModal() {
  const m = getBackupMeta();
  const host = document.getElementById('backupModalBody');
  const d = daysSinceBackup();
  const supported = folderBackupSupported();
  const encNote = (typeof secIsEnabled === 'function' && secIsEnabled())
    ? '<div class="sec-note">✅ 已啟用密碼保護：自動備份檔會加密，開啟時需要密碼。</div>'
    : '<div class="sec-warn">⚠️ 尚未啟用密碼保護：自動備份檔是「明文」，含學號與姓名。若與其他老師共用電腦，建議先到「🔒 個資保護」啟用密碼。</div>';
  host.innerHTML = `
    <div class="sec-section">
      <h4>目前狀態</h4>
      <div>${d === null ? '⚠️ 尚未備份過' : (d === 0 ? '✅ 今天已備份' : `上次備份：${d} 天前`)}
        ${m.lastFolderBackupAt ? `<br><span class="sec-note">最近一次寫入資料夾：${escHtml(formatAuditTime(m.lastFolderBackupAt))}</span>` : ''}</div>
      <div class="sec-note">備份檔請保存在「這台電腦以外」的地方（雲端硬碟、隨身碟）。瀏覽器的資料被清除、換電腦或換瀏覽器時，本機資料會消失。</div>
    </div>
    ${encNote}
    <div class="sec-section">
      <h4>自動備份方式</h4>
      <label class="chk-label"><input type="radio" name="bkMode" value="folder" ${m.mode === 'folder' ? 'checked' : ''} ${supported ? '' : 'disabled'} onchange="setBackupMode('folder')"> 寫入指定資料夾（Chrome／Edge，建議選雲端硬碟同步資料夾）${supported ? '' : '<span class="sec-note">（此瀏覽器不支援）</span>'}</label>
      <label class="chk-label"><input type="radio" name="bkMode" value="download" ${m.mode === 'download' ? 'checked' : ''} onchange="setBackupMode('download')"> 每天自動下載一份到「下載」資料夾（備援，所有瀏覽器可用）</label>
      <label class="chk-label"><input type="radio" name="bkMode" value="off" ${m.mode === 'off' ? 'checked' : ''} onchange="setBackupMode('off')"> 不自動備份（只靠手動按「💾 備份專案」）</label>
      <div class="sec-row">
        <button class="btn btn-outline btn-sm" ${supported ? '' : 'disabled'} onclick="chooseBackupFolder()">📁 選擇／更換備份資料夾</button>
        <span class="sec-note">${m.folderName ? '目前資料夾：' + escHtml(m.folderName) : '尚未選擇資料夾'}</span>
      </div>
      <div class="sec-note">資料夾模式每次編輯後約 20 秒寫入「${escHtml(backupFolderLatestName())}」，並每天另存一份帶日期的檔案。瀏覽器重新開啟後可能要求重新授權。</div>
    </div>
    <div class="sec-section">
      <h4>立即操作</h4>
      <div class="sec-row">
        <button class="btn btn-primary btn-sm" onclick="exportJsonBackup()">💾 現在下載備份</button>
        <button class="btn btn-outline btn-sm" ${supported && m.folderName ? '' : 'disabled'} onclick="runFolderBackupNow()">⬆ 現在寫入備份資料夾</button>
        <button class="btn btn-outline btn-sm" ${supported && m.folderName ? '' : 'disabled'} onclick="restoreFromBackupFolder()">⬇ 從備份資料夾還原最近一次備份</button>
      </div>
    </div>`;
}

function setBackupMode(mode) {
  const m = getBackupMeta();
  if (mode === 'folder' && !backupDirHandle) { chooseBackupFolder(); return; }
  m.mode = mode; saveBackupMeta(); renderBackupModal();
}

async function chooseBackupFolder() {
  if (!folderBackupSupported()) { notify('此瀏覽器不支援資料夾備份，請改用自動下載。'); return; }
  try {
    const h = await window.showDirectoryPicker({ id: 'ntc-gradebook-backup', mode: 'readwrite' });
    backupDirHandle = h;
    await idbSet(BACKUP_IDB_KEY, h);
    const m = getBackupMeta(); m.mode = 'folder'; m.folderName = h.name; saveBackupMeta();
    const ok = await runFolderBackup(true);
    notify(ok ? `已設定備份資料夾「${h.name}」，並完成第一次備份。` : '已選擇資料夾，但第一次寫入失敗。', ok ? 'success' : 'error');
  } catch (e) {
    if (e && e.name !== 'AbortError') notify('無法設定備份資料夾：' + e.message, 'error');
  }
  renderBackupModal();
}

async function runFolderBackupNow() {
  const ok = await runFolderBackup(true);
  notify(ok ? '已寫入備份資料夾。' : '寫入失敗，請確認已授權該資料夾。', ok ? 'success' : 'error');
  renderBackupModal();
}

async function restoreFromBackupFolder() {
  if (!backupDirHandle || !(await folderPermission(true))) { notify('尚未授權備份資料夾。', 'error'); return; }
  try {
    const fh = await backupDirHandle.getFileHandle(backupFolderLatestName());
    const file = await fh.getFile();
    const text = await file.text();
    const when = new Date(file.lastModified);
    if (!confirm(`要用備份資料夾中的「最近一次自動備份」取代目前畫面上的資料嗎？\n\n備份時間：${formatAuditTime(when.toISOString())}\n（目前資料會被取代，可先按取消、另外下載一份備份。）`)) return;
    await restoreFromBackupText(text);
  } catch (e) {
    notify('找不到可還原的自動備份：' + e.message, 'error');
  }
}
