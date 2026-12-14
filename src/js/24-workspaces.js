// =========================================================================
//   多工作區：同一台電腦、同一個瀏覽器可容納多位老師，各自有獨立的資料與密碼。
//   開啟網頁時先「選擇老師」→ 再輸入該老師的密碼。每位老師的資料存在各自的儲存鍵，
//   並各自以自己的密碼加密（見 22-security.js）。
//   ※ 沒設密碼的工作區，資料是明文，任何人用瀏覽器開發人員工具都讀得到。
// =========================================================================
const WS_REGISTRY_KEY = 'ntc_gradebook_workspaces_v1';
const WS_LEGACY_ID = 'legacy';           // 舊版（單人）資料沿用原本的儲存鍵，不搬移、不複製
const WS_NAME_MAX = 20;

let wsRegistry = null;                    // { v:1, list:[{id,name,createdAt}], lastId }
let currentWsId = null;

function wsKeysFor(id) {
  if (id === WS_LEGACY_ID) {
    return { data: 'ntc_vocational_gradebook_v1', lock: 'ntc_gradebook_lock_v1', backup: 'ntc_gradebook_backup_meta_v1',
      undo: 'ntc_gradebook_undo_stack_v1', redo: 'ntc_gradebook_redo_stack_v1', idb: 'backupDir' };
  }
  const p = `ntc_gb_ws_${id}_`;
  return { data: p + 'data', lock: p + 'lock', backup: p + 'backup', undo: p + 'undo', redo: p + 'redo', idb: 'backupDir_' + id };
}

function wsSaveRegistry() {
  localStorage.setItem(WS_REGISTRY_KEY, JSON.stringify(wsRegistry));
}

function wsLoadRegistry() {
  try {
    const raw = localStorage.getItem(WS_REGISTRY_KEY);
    if (raw) {
      const r = JSON.parse(raw);
      if (r && Array.isArray(r.list)) {
        wsRegistry = {
          v: 1,
          lastId: String(r.lastId || ''),
          list: r.list.filter(w => w && w.id && w.name).map(w => ({ id: String(w.id), name: String(w.name).slice(0, WS_NAME_MAX), createdAt: String(w.createdAt || '') }))
        };
        return wsRegistry;
      }
    }
  } catch (_) { /* 損毀時當作沒有登錄表，下面會重建 */ }
  wsRegistry = { v: 1, lastId: '', list: [] };
  // 舊版（單人）資料：納入為第一個工作區，沿用原儲存鍵，原有資料與密碼完全不變。
  try {
    const k = wsKeysFor(WS_LEGACY_ID);
    if (localStorage.getItem(k.data) !== null || localStorage.getItem(k.lock) !== null) {
      wsRegistry.list.push({ id: WS_LEGACY_ID, name: '原有資料', createdAt: new Date().toISOString() });
      wsRegistry.lastId = WS_LEGACY_ID;
    }
    wsSaveRegistry();
  } catch (_) { /* ignore */ }
  return wsRegistry;
}

function wsNewId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(6))).map(b => (b % 36).toString(36)).join('') + Date.now().toString(36).slice(-3);
}

// 檔名用的老師名稱：只保留文字、數字、空白與 . _ -（避免存檔時被系統改名）
function wsFileTag() {
  const w = typeof wsCurrent === 'function' ? wsCurrent() : null;
  const t = w ? w.name.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() : '';
  return t || '';
}

function wsGet(id) { return wsRegistry.list.find(w => w.id === id) || null; }
function wsCurrent() { return currentWsId ? wsGet(currentWsId) : null; }

// 切換到某位老師的儲存空間（只換「鍵」，並清掉上一位在記憶體中的內容）
function wsActivate(id) {
  const k = wsKeysFor(id);
  currentWsId = id;
  STORAGE_KEY = k.data; LOCK_META_KEY = k.lock; BACKUP_META_KEY = k.backup;
  UNDO_SESSION_KEY = k.undo; REDO_SESSION_KEY = k.redo; BACKUP_IDB_KEY = k.idb;
  appState = null; secKey = null; secRawKey = null; secLatestText = null;
  undoStack = []; redoStack = []; lastCellEditSnapKey = null;
  backupMeta = null; backupDirHandle = null; lastSaveFailed = false; changedSinceBackup = false;
  clearTimeout(autoBackupTimer);
  secFailCount = 0; secNextTryAt = 0;
  secLoadMeta();
}

function wsClearMemory() {
  appState = null; secKey = null; secRawKey = null; secLatestText = null; secMeta = null;
  undoStack = []; redoStack = []; lastCellEditSnapKey = null; backupDirHandle = null;
  clearInterval(secIdleChecker); secIdleChecker = null;
  clearTimeout(autoBackupTimer);
  currentWsId = null;
}

function wsNameTaken(name, exceptId) {
  const n = name.trim().toLowerCase();
  return wsRegistry.list.some(w => w.id !== exceptId && w.name.trim().toLowerCase() === n);
}

// ----- 選擇老師畫面 -----
function wsShowPicker() {
  wsClearMemory();
  document.querySelectorAll('.modal-backdrop.open').forEach(m => m.classList.remove('open'));
  document.body.classList.add('gb-locked');
  document.getElementById('lockOverlay').style.display = 'flex';
  document.getElementById('lockMsg').textContent = '';
  wsUpdateTopbar();
  if (wsRegistry.list.length === 0) { wsShowCreate(true); return; }
  document.getElementById('lockTitle').textContent = '🔒 成績登錄系統';
  document.getElementById('lockHint').textContent = '請選擇您的名稱。每位老師的資料與密碼各自獨立。';
  const host = document.getElementById('wsPickerList');
  const sorted = [...wsRegistry.list].sort((a, b) => (a.id === wsRegistry.lastId ? -1 : b.id === wsRegistry.lastId ? 1 : 0));
  host.innerHTML = sorted.map(w => {
    const prot = (() => { try { return localStorage.getItem(wsKeysFor(w.id).lock) !== null; } catch (_) { return false; } })();
    return `<button class="ws-item" data-ws="${escHtml(w.id)}" onclick="wsSelect(this.dataset.ws)"><span class="ws-name">👤 ${escHtml(w.name)}</span><span class="ws-lock">${prot ? '🔒 需密碼' : '🔓 未設密碼'}</span></button>`;
  }).join('');
  showLockPanel('pick');
}

function wsShowCreate(first) {
  document.getElementById('lockTitle').textContent = first ? '👋 歡迎使用成績登錄系統' : '＋ 新增老師工作區';
  document.getElementById('lockHint').textContent = first
    ? '請先建立您自己的名稱與密碼。之後其他老師也可以在同一台電腦建立各自的工作區，資料互不相通。'
    : '建立您自己的名稱與密碼，資料會與其他老師完全分開。';
  document.getElementById('wsCreateBack').style.display = wsRegistry.list.length > 0 ? '' : 'none';
  ['wsNewName', 'wsNewPw1', 'wsNewPw2'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('wsNoPw').checked = false;
  wsToggleNoPw();
  document.getElementById('lockMsg').textContent = '';
  document.body.classList.add('gb-locked');
  document.getElementById('lockOverlay').style.display = 'flex';
  showLockPanel('create');
}

function wsToggleNoPw() {
  const off = document.getElementById('wsNoPw').checked;
  document.getElementById('wsPwFields').style.display = off ? 'none' : 'block';
}

async function submitCreateWorkspace() {
  const msg = document.getElementById('lockMsg');
  const name = document.getElementById('wsNewName').value.trim();
  const noPw = document.getElementById('wsNoPw').checked;
  const p1 = document.getElementById('wsNewPw1').value, p2 = document.getElementById('wsNewPw2').value;
  if (!name) { msg.textContent = '請輸入您的名稱。'; return; }
  if (name.length > WS_NAME_MAX) { msg.textContent = `名稱請在 ${WS_NAME_MAX} 個字以內。`; return; }
  if (wsNameTaken(name)) { msg.textContent = '已經有相同名稱的工作區，請換一個名稱（例如加上科別）。'; return; }
  if (!noPw) {
    if (p1.length < 6) { msg.textContent = '密碼至少需要 6 個字元。'; return; }
    if (p1 !== p2) { msg.textContent = '兩次輸入的密碼不一致。'; return; }
  } else if (!confirm('不設密碼時，這台電腦上的任何人都能打開並看到您的學生名單與成績。\n\n確定不設定密碼？（之後仍可在「🔒 個資保護」啟用）')) return;
  msg.textContent = '建立中…';
  const id = wsNewId();
  wsActivate(id);
  appState = createDefaultAppState();
  let code = '';
  try {
    if (!noPw) code = await secEnable(p1);      // 同時寫入加密後的初始資料
    else if (!saveState()) throw new Error('無法寫入瀏覽器儲存空間');
  } catch (e) {
    wsDeleteKeys(id);
    wsClearMemory();
    msg.textContent = '建立失敗：' + e.message;
    return;
  }
  wsRegistry.list.push({ id, name, createdAt: new Date().toISOString() });
  wsRegistry.lastId = id;
  wsSaveRegistry();
  await secFinishUnlock(appState);
  if (code) showRecoveryCode(code);
}

// 選定某位老師
async function wsSelect(id) {
  if (!wsGet(id)) return;
  wsActivate(id);
  const w = wsGet(id);
  document.getElementById('lockMsg').textContent = '';
  if (secIsEnabled()) {
    document.getElementById('lockTitle').textContent = `🔒 ${w.name}`;
    document.getElementById('lockHint').textContent = '請輸入密碼開啟您的成績資料。';
    document.getElementById('lockPwInput').value = '';
    showLockPanel('pw');
    return;
  }
  // 未設密碼：直接開啟
  loadInitialState();
  if (!appState) { showLockScreen(true); return; }
  loadUndoSession();
  await secFinishUnlock(appState);
}

// 工具列「切換老師」：清掉記憶體中的資料，回到選擇畫面
async function switchWorkspace() {
  if (secWriting) await secFlush();
  secPurgeSessionTraces();
  wsShowPicker();
}

function wsUpdateTopbar() {
  const w = wsCurrent();
  const label = document.getElementById('wsNameLabel');
  if (label) label.textContent = w ? w.name : '';
  const btn = document.getElementById('btnSwitchWs');
  if (btn) btn.style.display = w ? '' : 'none';
}

// ----- 工作區管理（重新命名、刪除） -----
function wsRename(newName) {
  const w = wsCurrent();
  const name = String(newName || '').trim();
  if (!w) return;
  if (!name || name.length > WS_NAME_MAX) { notify(`名稱需為 1～${WS_NAME_MAX} 個字。`, 'error'); return; }
  if (wsNameTaken(name, w.id)) { notify('已經有相同名稱的工作區。', 'error'); return; }
  w.name = name; wsSaveRegistry(); wsUpdateTopbar(); renderSecurityModal();
  notify('已更新名稱。', 'success');
}

function wsDeleteKeys(id) {
  const k = wsKeysFor(id);
  try {
    [k.data, k.lock, k.backup, k.data + '_unreadable_copy'].forEach(key => localStorage.removeItem(key));
    sessionStorage.removeItem(k.undo); sessionStorage.removeItem(k.redo);
  } catch (_) { /* ignore */ }
  try { if (typeof idbDelete === 'function') idbDelete(k.idb); } catch (_) { /* ignore */ }
}

function wsRemoveFromRegistry(id) {
  wsRegistry.list = wsRegistry.list.filter(w => w.id !== id);
  if (wsRegistry.lastId === id) wsRegistry.lastId = '';
  wsSaveRegistry();
}

async function wsDeleteCurrent() {
  const w = wsCurrent();
  if (!w) return;
  try {
    if (secIsEnabled()) {
      const pwEl = document.getElementById('wsDelPw');
      await secVerifyPassword(pwEl ? pwEl.value : '');
    }
  } catch (e) { notify(e.message, 'error'); return; }
  const typed = (document.getElementById('wsDelConfirm') || {}).value || '';
  if (typed.trim() !== w.name) { notify('請在確認欄輸入此工作區的名稱，才能刪除。', 'error'); return; }
  if (!confirm(`即將永久刪除「${w.name}」的所有成績資料（此瀏覽器上的）。\n\n如果沒有備份檔，資料無法救回。確定刪除？`)) return;
  const id = w.id;
  wsDeleteKeys(id);
  wsRemoveFromRegistry(id);
  closeModal('securityModal');
  wsShowPicker();
  notify(`已刪除「${w.name}」的工作區。`, 'success');
}
