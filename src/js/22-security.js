// =========================================================================
//   個資保護：密碼加密儲存（AES-GCM 256 + PBKDF2-SHA256）、閒置自動鎖定、復原碼
//   設計：資料用隨機的「資料金鑰」加密；資料金鑰再分別用「密碼」與「復原碼」各包一份。
//   所以忘記密碼時，用復原碼即可解開並重設密碼，不會遺失資料。
//   金鑰只存在記憶體；鎖定後即從記憶體清除。
// =========================================================================
let LOCK_META_KEY = 'ntc_gradebook_lock_v1';
const SEC_PBKDF2_ITER = 310000;
const SEC_RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // 去除易混淆的 I L O 0 1

let secMeta = null;            // 鎖定設定（存在 localStorage；內含「被包起來的」金鑰，不含明文金鑰）
let secRawKey = null;          // 資料金鑰（僅記憶體）
let secKey = null;             // CryptoKey（僅記憶體）
let secLatestText = null;
let secWriting = null;
let secFailCount = 0;
let secNextTryAt = 0;
let secLastActivity = Date.now();
let secIdleChecker = null;
let secPendingRecoveryCode = '';

const secTextEnc = new TextEncoder();
const secTextDec = new TextDecoder();

function secU8ToB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function secB64ToU8(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
function secRand(n) { return crypto.getRandomValues(new Uint8Array(n)); }
function secSupported() { return Boolean(window.crypto && crypto.subtle && crypto.getRandomValues); }

function secLoadMeta() {
  try {
    const r = localStorage.getItem(LOCK_META_KEY);
    secMeta = r ? JSON.parse(r) : null;
  } catch (_) { secMeta = null; }
  return secMeta;
}
function secSaveMeta() { localStorage.setItem(LOCK_META_KEY, JSON.stringify(secMeta)); }
function secIsEnabled() { return Boolean(secMeta && secMeta.pw && secMeta.rc); }

async function secDeriveKey(secret, salt, iter, usages) {
  const base = await crypto.subtle.importKey('raw', secTextEnc.encode(String(secret).normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, usages);
}
async function secWrap(raw, secret, iter) {
  const salt = secRand(16), iv = secRand(12);
  const k = await secDeriveKey(secret, salt, iter, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, raw));
  return { salt: secU8ToB64(salt), iv: secU8ToB64(iv), ct: secU8ToB64(ct) };
}
async function secUnwrap(w, secret, iter) {
  const k = await secDeriveKey(secret, secB64ToU8(w.salt), iter, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: secB64ToU8(w.iv) }, k, secB64ToU8(w.ct)));
}
function secImportData(raw) { return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); }

async function secEncryptText(text, key = secKey) {
  const iv = secRand(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, secTextEnc.encode(text)));
  return { ntcEnc: 1, iv: secU8ToB64(iv), ct: secU8ToB64(ct) };
}
async function secDecryptEnvelope(env, key = secKey) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: secB64ToU8(env.iv) }, key, secB64ToU8(env.ct));
  return secTextDec.decode(pt);
}

function secNormCode(code) { return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function secGenRecoveryCode() {
  const bytes = secRand(20);
  let out = '';
  for (let i = 0; i < 20; i++) {
    out += SEC_RECOVERY_ALPHABET[bytes[i] % SEC_RECOVERY_ALPHABET.length];
    if (i % 5 === 4 && i < 19) out += '-';
  }
  return out;
}

// ----- 加密寫入（序列化、合併連續儲存；鎖定時會先等寫入完成） -----
function secPersistEncrypted() {
  if (!secKey) throw new Error('尚未解鎖，無法儲存');
  secLatestText = JSON.stringify(appState);
  if (!secWriting) secWriting = secWriteLoop();
}
async function secWriteLoop() {
  try {
    while (secLatestText !== null) {
      const text = secLatestText;
      secLatestText = null;
      const env = await secEncryptText(text);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(env));
    }
    lastSaveFailed = false;
  } catch (e) {
    lastSaveFailed = true;
    const el = document.getElementById('saveStatus');
    if (el) { el.style.background = '#dc2626'; el.style.color = '#fff'; el.textContent = '⚠️ 加密儲存失敗！請立即點「💾 備份專案」下載留底'; }
    notify('⚠️ 加密儲存失敗：' + e.message + '。請立即下載備份。', 'error');
  } finally {
    secWriting = null;
  }
}
async function secFlush() { while (secWriting) await secWriting; }

// ----- 啟用／停用／改密碼／復原碼 -----
async function secEnable(password) {
  if (!secSupported()) throw new Error('此瀏覽器或連線環境不支援加密功能（需要 https 網址，或直接開啟本機檔案）。');
  if (!appState) throw new Error('資料尚未載入');
  if (String(password).length < 6) throw new Error('密碼至少需要 6 個字元。');
  const raw = secRand(32);
  const code = secGenRecoveryCode();
  const meta = {
    v: 1, iter: SEC_PBKDF2_ITER,
    pw: await secWrap(raw, password, SEC_PBKDF2_ITER),
    rc: await secWrap(raw, secNormCode(code), SEC_PBKDF2_ITER),
    idleMin: 10, createdAt: new Date().toISOString()
  };
  const key = await secImportData(raw);
  const env = await secEncryptText(JSON.stringify(appState), key);
  const prevData = localStorage.getItem(STORAGE_KEY);
  try {
    localStorage.setItem(LOCK_META_KEY, JSON.stringify(meta));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(env));
  } catch (e) {
    try { localStorage.removeItem(LOCK_META_KEY); if (prevData !== null) localStorage.setItem(STORAGE_KEY, prevData); } catch (_) { /* ignore */ }
    throw new Error('寫入瀏覽器儲存空間失敗：' + e.message);
  }
  secMeta = meta; secRawKey = raw; secKey = key;
  secPurgeSessionTraces();
  secStartIdleWatch();
  secUpdateButtons();
  return code;
}

async function secVerifyPassword(password) {
  if (!secIsEnabled()) throw new Error('尚未啟用密碼保護');
  try { return await secUnwrap(secMeta.pw, password, secMeta.iter); }
  catch (_) { throw new Error('密碼不正確'); }
}

async function secDisable(password) {
  await secVerifyPassword(password);
  await secFlush();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  localStorage.removeItem(LOCK_META_KEY);
  secMeta = null; secKey = null; secRawKey = null;
  clearInterval(secIdleChecker); secIdleChecker = null;
  secUpdateButtons();
}

async function secChangePassword(oldPw, newPw) {
  await secVerifyPassword(oldPw);
  if (String(newPw).length < 6) throw new Error('新密碼至少需要 6 個字元。');
  secMeta.pw = await secWrap(secRawKey, newPw, secMeta.iter);
  secSaveMeta();
}

async function secRegenerateRecovery(password) {
  await secVerifyPassword(password);
  const code = secGenRecoveryCode();
  secMeta.rc = await secWrap(secRawKey, secNormCode(code), secMeta.iter);
  secSaveMeta();
  return code;
}

function secSetIdleMinutes(n) {
  if (!secIsEnabled()) return;
  secMeta.idleMin = Number(n) || 0;
  secSaveMeta();
}

// 清掉可能留在 sessionStorage 的明文復原記錄
function secPurgeSessionTraces() {
  try { sessionStorage.removeItem(UNDO_SESSION_KEY); sessionStorage.removeItem(REDO_SESSION_KEY); } catch (_) { /* ignore */ }
}

// ----- 加密備份檔 -----
async function secBuildEncryptedBackup() {
  const env = await secEncryptText(JSON.stringify(appState));
  return { ntcEncBackup: 1, savedAt: new Date().toISOString(), lock: { v: 1, iter: secMeta.iter, pw: secMeta.pw, rc: secMeta.rc }, iv: env.iv, ct: env.ct };
}
async function secDecryptBackup(bk, secret) {
  const lock = bk.lock || {};
  let raw = null;
  try { raw = await secUnwrap(lock.pw, secret, lock.iter); } catch (_) { /* 再試復原碼 */ }
  if (!raw) { try { raw = await secUnwrap(lock.rc, secNormCode(secret), lock.iter); } catch (_) { /* ignore */ } }
  if (!raw) throw new Error('密碼或復原碼不正確');
  const key = await secImportData(raw);
  return secDecryptEnvelope({ iv: bk.iv, ct: bk.ct }, key);
}
async function confirmEncryptedRestore() {
  const pw = document.getElementById('restorePwInput').value;
  const errEl = document.getElementById('restorePwErr');
  if (!pendingEncryptedBackup) { closeModal('restorePwModal'); return; }
  errEl.textContent = '解密中…';
  try {
    const text = await secDecryptBackup(pendingEncryptedBackup, pw);
    pendingEncryptedBackup = null;
    closeModal('restorePwModal');
    restoreFromParsed(JSON.parse(text));
  } catch (e) {
    errEl.textContent = e.message || '解密失敗';
  }
}

// ----- 鎖定／解鎖 -----
async function lockNow() {
  if (!secIsEnabled() || !appState) return;
  await secFlush();
  appState = null; secKey = null; secRawKey = null;
  undoStack = []; redoStack = [];
  secPurgeSessionTraces();
  document.querySelectorAll('.modal-backdrop.open').forEach(m => m.classList.remove('open'));
  showLockScreen(false);
}

function showLockScreen(orphan) {
  const w = typeof wsCurrent === 'function' ? wsCurrent() : null;
  document.body.classList.add('gb-locked');
  document.getElementById('lockOverlay').style.display = 'flex';
  document.getElementById('lockTitle').textContent = w ? `🔒 ${w.name}` : '🔒 成績登錄系統已鎖定';
  document.getElementById('lockHint').textContent = orphan ? '' : '資料已鎖定，輸入密碼後才能再開啟。';
  document.getElementById('lockMsg').textContent = orphan
    ? '找不到解鎖資訊，加密的資料無法讀取。您可以刪除這個工作區後重新建立，再用「載入備份」還原。' : '';
  showLockPanel(orphan ? 'reset' : 'pw');
}
function wsToggleHelp(btn) {
  const box = btn.nextElementSibling;
  const open = box.style.display === 'none';
  box.style.display = open ? 'block' : 'none';
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
}
function showLockPanel(which) {
  const ids = { pick: 'lockPanelPick', create: 'lockPanelCreate', pw: 'lockPanelPw', recover: 'lockPanelRecover', reset: 'lockPanelReset' };
  for (const [k, id] of Object.entries(ids)) document.getElementById(id).style.display = k === which ? 'block' : 'none';
  const first = { pw: 'lockPwInput', recover: 'lockRecoverCode', reset: 'lockResetConfirm', create: 'wsNewName' }[which];
  setTimeout(() => {
    // 只在使用者還沒點進任何輸入欄時才自動對焦，避免搶走正在輸入的欄位
    const panel = document.getElementById(ids[which]);
    const el = document.getElementById(first);
    if (el && !(panel && panel.contains(document.activeElement) && document.activeElement !== panel)) el.focus();
  }, 30);
}
function secCheckThrottle() {
  const wait = secNextTryAt - Date.now();
  if (wait > 0) { document.getElementById('lockMsg').textContent = `嘗試次數過多，請 ${Math.ceil(wait / 1000)} 秒後再試。`; return false; }
  return true;
}
function secRegisterFail() {
  secFailCount++;
  if (secFailCount >= 3) secNextTryAt = Date.now() + Math.min(30, Math.pow(2, secFailCount - 2)) * 1000;
}

async function secLoadDecryptedState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  const env = JSON.parse(raw);
  if (!env || !env.ntcEnc) throw new Error('儲存內容不是加密格式');
  return validateAndNormalizeState(JSON.parse(await secDecryptEnvelope(env)));
}

async function secFinishUnlock(st) {
  appState = st || createDefaultAppState();
  secFailCount = 0; secNextTryAt = 0;
  document.getElementById('lockOverlay').style.display = 'none';
  document.body.classList.remove('gb-locked');
  document.getElementById('lockPwInput').value = '';
  document.getElementById('lockRecoverCode').value = '';
  document.getElementById('lockRecoverPw1').value = '';
  document.getElementById('lockRecoverPw2').value = '';
  document.getElementById('lockMsg').textContent = '';
  secLastActivity = Date.now();
  secStartIdleWatch();
  secUpdateButtons();
  if (currentWsId && wsRegistry) { wsRegistry.lastId = currentWsId; wsSaveRegistry(); }
  wsUpdateTopbar();
  renderAll();
  initBackupSystem();
  if (!st) saveState();
}

async function submitUnlock() {
  if (!secCheckThrottle()) return;
  const pw = document.getElementById('lockPwInput').value;
  const msg = document.getElementById('lockMsg');
  msg.textContent = '解鎖中…';
  let raw;
  try { raw = await secUnwrap(secMeta.pw, pw, secMeta.iter); }
  catch (_) { secRegisterFail(); msg.textContent = '密碼不正確。'; return; }
  try {
    secRawKey = raw; secKey = await secImportData(raw);
    await secFinishUnlock(await secLoadDecryptedState());
  } catch (e) {
    secKey = null; secRawKey = null;
    msg.textContent = '密碼正確，但資料讀取失敗（可能已損毀）：' + e.message;
  }
}

async function submitRecoveryUnlock() {
  if (!secCheckThrottle()) return;
  const code = document.getElementById('lockRecoverCode').value;
  const p1 = document.getElementById('lockRecoverPw1').value;
  const p2 = document.getElementById('lockRecoverPw2').value;
  const msg = document.getElementById('lockMsg');
  if (p1.length < 6) { msg.textContent = '新密碼至少需要 6 個字元。'; return; }
  if (p1 !== p2) { msg.textContent = '兩次輸入的新密碼不一致。'; return; }
  msg.textContent = '解鎖中…';
  let raw;
  try { raw = await secUnwrap(secMeta.rc, secNormCode(code), secMeta.iter); }
  catch (_) { secRegisterFail(); msg.textContent = '復原碼不正確。'; return; }
  try {
    secRawKey = raw; secKey = await secImportData(raw);
    secMeta.pw = await secWrap(raw, p1, secMeta.iter);
    secSaveMeta();
    await secFinishUnlock(await secLoadDecryptedState());
    notify('已用復原碼解鎖並設定新密碼。復原碼仍然有效，請繼續妥善保存。', 'success');
  } catch (e) {
    secKey = null; secRawKey = null;
    msg.textContent = '資料讀取失敗：' + e.message;
  }
}

function submitLockReset() {
  const v = document.getElementById('lockResetConfirm').value.trim();
  if (v !== '清除全部資料') { document.getElementById('lockMsg').textContent = '請完整輸入「清除全部資料」以確認。'; return; }
  const w = wsCurrent();
  if (w) { wsDeleteKeys(w.id); wsRemoveFromRegistry(w.id); }    // 只刪這一位老師的工作區，不影響其他老師
  document.getElementById('lockResetConfirm').value = '';
  wsShowPicker();
  notify(w ? `已清除「${w.name}」的工作區。其他老師的資料不受影響。` : '已清除。', 'success');
}

// ----- 閒置自動鎖定 -----
function secStartIdleWatch() {
  clearInterval(secIdleChecker);
  secIdleChecker = setInterval(() => {
    if (!secIsEnabled() || !appState) return;
    const min = Number(secMeta.idleMin) || 0;
    if (min > 0 && Date.now() - secLastActivity > min * 60000) lockNow();
  }, 10000);
}
['keydown', 'mousedown', 'mousemove', 'touchstart', 'wheel', 'scroll'].forEach(ev =>
  window.addEventListener(ev, () => { secLastActivity = Date.now(); }, { passive: true, capture: true }));

function secUpdateButtons() {
  if (typeof wsUpdateTopbar === 'function') wsUpdateTopbar();
}

// ----- 設定視窗 -----
function openSecurityModal() {
  renderSecurityModal();
  openModal('securityModal');
}

function renderSecurityModal() {
  renderSecurityModalInner();
  document.getElementById('securityModalBody').insertAdjacentHTML('afterbegin', wsSectionHtml());
}

function wsSectionHtml() {
  const w = wsCurrent();
  if (!w) return '';
  const prot = secIsEnabled();
  return `<div class="sec-section">
      <h4>👤 目前的工作區：${escHtml(w.name)}</h4>
      <div class="sec-row"><input type="text" id="wsRenameInput" maxlength="${WS_NAME_MAX}" value="${escHtml(w.name)}">
        <button class="btn btn-outline btn-sm" onclick="wsRename(document.getElementById('wsRenameInput').value)">重新命名</button></div>
      <details><summary style="cursor:pointer;color:var(--danger);font-weight:700;">刪除這個工作區…</summary>
        <div class="sec-section" style="margin-top:8px;">
          <div class="sec-note">會永久刪除此瀏覽器中「${escHtml(w.name)}」的所有資料，其他老師不受影響。建議先下載備份。</div>
          ${prot ? '<input type="password" id="wsDelPw" placeholder="輸入密碼確認" autocomplete="current-password">' : ''}
          <input type="text" id="wsDelConfirm" placeholder="輸入工作區名稱「${escHtml(w.name)}」確認" autocomplete="off">
          <div class="sec-row"><button class="btn btn-danger btn-sm" onclick="wsDeleteCurrent()">永久刪除此工作區</button></div>
        </div></details>
    </div>`;
}

function renderSecurityModalInner() {
  const host = document.getElementById('securityModalBody');
  if (!secSupported()) {
    host.innerHTML = '<div class="sec-warn">此瀏覽器或目前的連線方式不支援加密功能。請改用 Chrome／Edge，並從 https 網址（GitHub Pages）開啟。</div>';
    return;
  }
  if (!secIsEnabled()) {
    host.innerHTML = `
      <div class="sec-warn">若多位老師共用同一台電腦、同一個瀏覽器帳號，成績與學號姓名等個資會被其他人看到。建議啟用密碼保護。</div>
      <div class="sec-section">
        <h4>啟用密碼保護</h4>
        <input type="password" id="secNewPw1" placeholder="設定密碼（至少 6 個字元）" autocomplete="new-password">
        <input type="password" id="secNewPw2" placeholder="再輸入一次密碼" autocomplete="new-password">
        <div class="sec-note">• 資料會以 AES-256 加密後才存進瀏覽器；沒有密碼無法讀取。<br>
          • 啟用後會產生一組「<b>復原碼</b>」，忘記密碼時可用它救回資料。<b>請務必保存。</b><br>
          • 之後匯出的備份檔可選擇加密；自動備份一律加密。<br>
          • 啟用「之前」下載過的備份檔仍是明文，不會自動變成加密，請自行刪除不需要的舊檔。<br>
          • 匯出的 Excel／列印資料不受加密保護。</div>
        <div class="sec-row"><button class="btn btn-primary" onclick="uiEnableLock()">🔒 啟用密碼保護</button></div>
      </div>`;
    return;
  }
  const idle = Number(secMeta.idleMin) || 0;
  host.innerHTML = `
    <div class="sec-section">
      <h4>✅ 密碼保護已啟用</h4>
      <div class="sec-row">
        <label>閒置自動鎖定：
          <select onchange="secSetIdleMinutes(this.value); notify('已更新閒置鎖定時間', 'success');">
            ${[[0, '不自動鎖定'], [5, '5 分鐘'], [10, '10 分鐘'], [30, '30 分鐘'], [60, '60 分鐘']].map(([v, t]) => `<option value="${v}" ${idle === v ? 'selected' : ''}>${t}</option>`).join('')}
          </select></label>
        <button class="btn btn-outline btn-sm" onclick="closeModal('securityModal'); lockNow();">🔐 立即鎖定</button>
      </div>
      <div class="sec-note">離開座位或下課前，請按上方「🔐 立即鎖定」。鎖定後畫面上的資料會被隱藏，需輸入密碼才能再開啟。</div>
    </div>
    <div class="sec-section">
      <h4>修改密碼</h4>
      <input type="password" id="secOldPw" placeholder="目前的密碼" autocomplete="current-password">
      <input type="password" id="secChgPw1" placeholder="新密碼（至少 6 個字元）" autocomplete="new-password">
      <input type="password" id="secChgPw2" placeholder="再輸入一次新密碼" autocomplete="new-password">
      <div class="sec-row"><button class="btn btn-outline btn-sm" onclick="uiChangePassword()">修改密碼</button></div>
    </div>
    <div class="sec-section">
      <h4>重新產生復原碼</h4>
      <input type="password" id="secRcPw" placeholder="輸入目前密碼確認" autocomplete="current-password">
      <div class="sec-note">舊的復原碼會失效（但用舊碼加密過的舊備份檔仍需要舊碼）。</div>
      <div class="sec-row"><button class="btn btn-outline btn-sm" onclick="uiRegenerateRecovery()">產生新的復原碼</button></div>
    </div>
    <div class="sec-section">
      <h4>停用密碼保護</h4>
      <input type="password" id="secOffPw" placeholder="輸入目前密碼確認" autocomplete="current-password">
      <div class="sec-row"><button class="btn btn-danger btn-sm" onclick="uiDisableLock()">停用並改回未加密儲存</button></div>
    </div>`;
}

async function uiEnableLock() {
  const p1 = document.getElementById('secNewPw1').value, p2 = document.getElementById('secNewPw2').value;
  if (p1 !== p2) { notify('兩次輸入的密碼不一致。', 'error'); return; }
  try {
    const code = await secEnable(p1);
    showRecoveryCode(code);
    renderSecurityModal();
    notify('已啟用密碼保護。', 'success');
  } catch (e) { notify(e.message, 'error'); }
}
async function uiChangePassword() {
  const o = document.getElementById('secOldPw').value, n1 = document.getElementById('secChgPw1').value, n2 = document.getElementById('secChgPw2').value;
  if (n1 !== n2) { notify('兩次輸入的新密碼不一致。', 'error'); return; }
  try { await secChangePassword(o, n1); notify('密碼已修改。', 'success'); renderSecurityModal(); }
  catch (e) { notify(e.message, 'error'); }
}
async function uiRegenerateRecovery() {
  try { showRecoveryCode(await secRegenerateRecovery(document.getElementById('secRcPw').value)); renderSecurityModal(); }
  catch (e) { notify(e.message, 'error'); }
}
async function uiDisableLock() {
  if (!confirm('停用後，資料會改以「未加密」方式存在這台電腦的瀏覽器，共用電腦的其他人將能看到。確定停用？')) return;
  try { await secDisable(document.getElementById('secOffPw').value); notify('已停用密碼保護。', 'success'); renderSecurityModal(); }
  catch (e) { notify(e.message, 'error'); }
}

function showRecoveryCode(code) {
  secPendingRecoveryCode = code;
  document.getElementById('recoveryCodeText').textContent = code;
  document.getElementById('recoveryCodeSavedChk').checked = false;
  document.getElementById('btnRecoveryCodeDone').disabled = true;
  openModal('recoveryCodeModal');
}
function closeRecoveryCodeModal() {
  secPendingRecoveryCode = '';
  document.getElementById('recoveryCodeText').textContent = '';
  closeModal('recoveryCodeModal');
}
function copyRecoveryCode() {
  if (!secPendingRecoveryCode) return;
  (navigator.clipboard ? navigator.clipboard.writeText(secPendingRecoveryCode) : Promise.reject())
    .then(() => notify('已複製復原碼。', 'success')).catch(() => notify('無法自動複製，請手動抄寫。', 'error'));
}
function downloadRecoveryCode() {
  if (!secPendingRecoveryCode) return;
  const w = wsCurrent();
  const tag = wsFileTag();
  const txt = `成績登錄系統 復原碼\r\n所屬老師：${w ? w.name : ''}\r\n建立日期：${todaySlash()}\r\n\r\n${secPendingRecoveryCode}\r\n\r\n用途：忘記密碼時，在鎖定畫面點「忘記密碼？使用復原碼」輸入此碼即可救回資料。\r\n請保存在安全的地方，不要放在共用電腦上，也不要與備份檔放在一起。\r\n`;
  triggerBlobDownload(new Blob([txt], { type: 'text/plain;charset=utf-8' }), `成績登錄系統_復原碼${tag ? '_' + tag : ''}_${todaySlash().replace(/\//g, '')}.txt`);
}
