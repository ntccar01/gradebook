// =========================================================================
//   提示訊息（取代會打斷連續輸入的 alert）與儲存格輸入檢核說明
// =========================================================================
function notify(message, kind) {
  const text = String(message ?? '');
  if (!kind) {
    if (/失敗|無法|錯誤|⚠|不正確|損毀|請輸入|不足/.test(text)) kind = 'error';
    else if (/成功|已完成|已匯出|已調|已調降|已載入|已儲存|已啟用|已停用/.test(text)) kind = 'success';
    else kind = 'info';
  }
  const host = document.getElementById('toastHost');
  if (!host) { try { alert(text); } catch (_) { /* ignore */ } return; }
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = text;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  const remove = () => { if (el.parentNode) el.parentNode.removeChild(el); };
  el.onclick = remove;
  host.appendChild(el);
  while (host.children.length > 4) host.removeChild(host.firstChild);
  const ms = kind === 'error' ? Math.min(15000, 6000 + text.length * 60) : Math.min(8000, 3000 + text.length * 40);
  setTimeout(remove, ms);
}

// 儲存格輸入錯誤的說明文字（滑鼠移上去、螢幕閱讀器可讀到）
function scoreProblemText(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const p = parseCellScore(s);
  if (!p.invalid) return '';
  const n = Number(s);
  if (!Number.isNaN(n) && Number.isFinite(n)) {
    return n < 0 ? '分數不可為負數（請輸入 0~100）' : '分數不可超過 100（請輸入 0~100）';
  }
  return '不是有效的分數；請輸入 0~100 的數字，或「缺」「免」';
}
