// =========================================================================
//   調分稽核紀錄（回推、補救及格、調降總成績、全班加減分、指定總分、還原）
//   每次改動分數或學期總成績，都會寫入 appState.auditLog，可匯出 CSV 備查。
// =========================================================================
const AUDIT_ACTION_LABELS = {
  backcalc: '回推微調（調升）',
  lower: '調降總成績',
  rescue: '補救及格',
  'batch-delta': '全班加減分',
  override: '指定學期總分',
  restore: '還原原始分數'
};

function auditColLabelMap(sheet) {
  const map = {};
  sheet.categories.forEach(cat => cat.cols.forEach((c, idx) => {
    map[c.id] = `${cat.title}－${(c.name || '').trim() || ('欄位' + (idx + 1))}`;
  }));
  return map;
}

// 調整前先拍快照
function auditSnap(sheet, stu) {
  return { scores: Object.assign({}, stu.scores), final: computeStudentGrades(sheet, stu).finalScore };
}

// 調整後比對差異並寫入紀錄；回傳寫入筆數
function auditCommit(sheet, stu, snap, action, reason = '') {
  if (!appState) return 0;
  if (!Array.isArray(appState.auditLog)) appState.auditLog = [];
  const labels = auditColLabelMap(sheet);
  const after = computeStudentGrades(sheet, stu);
  const t = new Date().toISOString();
  const base = {
    t, action,
    sheetId: sheet.id,
    sheet: sheet.tabName || '',
    seat: stu.seatNo || '',
    sid: stu.studentId || '',
    name: stu.name || '',
    totalBefore: snap.final === null || snap.final === undefined ? '' : String(snap.final),
    totalAfter: after.finalScore === null || after.finalScore === undefined ? '' : String(after.finalScore),
    reason: String(reason || '')
  };
  const ids = new Set([...Object.keys(snap.scores), ...Object.keys(stu.scores)]);
  let n = 0;
  for (const id of ids) {
    const b = String(snap.scores[id] ?? '');
    const a = String(stu.scores[id] ?? '');
    if (a === b) continue;
    appState.auditLog.push({ ...base, col: labels[id] || id, before: b, after: a });
    n++;
  }
  if (base.totalBefore !== base.totalAfter) {
    appState.auditLog.push({ ...base, col: '學期總成績', before: base.totalBefore, after: base.totalAfter });
    n++;
  }
  if (appState.auditLog.length > AUDIT_MAX_ENTRIES) {
    appState.auditLog.splice(0, appState.auditLog.length - AUDIT_MAX_ENTRIES);
  }
  return n;
}

function cleanAuditLog(raw) {
  if (!Array.isArray(raw)) return [];
  const s = (v) => String(v ?? '');
  const out = raw.filter(e => e && typeof e === 'object').map(e => ({
    t: s(e.t), action: s(e.action), sheetId: s(e.sheetId), sheet: s(e.sheet), seat: s(e.seat), sid: s(e.sid),
    name: s(e.name), col: s(e.col), before: s(e.before), after: s(e.after),
    totalBefore: s(e.totalBefore), totalAfter: s(e.totalAfter), reason: s(e.reason)
  }));
  return out.length > AUDIT_MAX_ENTRIES ? out.slice(out.length - AUDIT_MAX_ENTRIES) : out;
}

function formatAuditTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso || '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

let auditFilterThisSheet = true;

function openAuditModal() {
  const chk = document.getElementById('auditOnlyThisSheet');
  if (chk) chk.checked = auditFilterThisSheet;
  renderAuditTable();
  openModal('auditModal');
}

function onAuditFilterChange() {
  const chk = document.getElementById('auditOnlyThisSheet');
  auditFilterThisSheet = Boolean(chk && chk.checked);
  renderAuditTable();
}

function getAuditRowsForView() {
  const log = (appState && appState.auditLog) || [];
  const sheet = getActiveSheet();
  return auditFilterThisSheet ? log.filter(e => e.sheetId === sheet.id) : log;
}

function renderAuditTable() {
  const rows = getAuditRowsForView();
  const host = document.getElementById('auditTableHost');
  const info = document.getElementById('auditInfo');
  if (!host) return;
  if (info) info.textContent = `共 ${rows.length} 筆（全部工作表合計 ${((appState && appState.auditLog) || []).length} 筆，最多保留 ${AUDIT_MAX_ENTRIES} 筆）`;
  if (rows.length === 0) {
    host.innerHTML = '<div class="preview-box" style="color:var(--muted);">目前沒有調分紀錄。之後每次使用回推、補救及格、調降、全班加減分、指定總分或還原，都會自動記錄在這裡。</div>';
    return;
  }
  const show = rows.slice(-300).reverse();
  host.innerHTML = `<table class="mini-table"><thead><tr><th>時間</th><th>座號</th><th>姓名</th><th>操作</th><th>欄位</th><th>調整前</th><th>調整後</th><th>原因</th></tr></thead><tbody>${
    show.map(e => `<tr><td>${escHtml(formatAuditTime(e.t))}</td><td>${escHtml(e.seat)}</td><td>${escHtml(e.name)}</td><td>${escHtml(AUDIT_ACTION_LABELS[e.action] || e.action)}</td><td>${escHtml(e.col)}</td><td>${escHtml(e.before === '' ? '(空白)' : e.before)}</td><td><b>${escHtml(e.after === '' ? '(空白)' : e.after)}</b></td><td>${escHtml(e.reason)}</td></tr>`).join('')
  }</tbody></table>${rows.length > 300 ? '<div style="margin-top:6px;color:var(--muted);font-size:12px;">畫面僅顯示最新 300 筆，完整內容請匯出 CSV。</div>' : ''}`;
}

function csvCell(v) {
  const s = String(v ?? '');
  // 避免試算表把以 = + - @ 開頭的文字當成公式執行
  const safe = /^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? "'" + s : s;
  const needQuote = safe.includes('"') || /[,\r\n]/.test(safe);
  return needQuote ? '"' + safe.split('"').join('""') + '"' : safe;
}

function exportAuditCsv() {
  const rows = getAuditRowsForView();
  if (rows.length === 0) { notify('目前沒有可匯出的調分紀錄。'); return; }
  const head = ['時間', '工作表', '座號', '學號', '姓名', '操作類型', '欄位', '調整前', '調整後', '學期總分(前)', '學期總分(後)', '原因'];
  const lines = [head.map(csvCell).join(',')];
  for (const e of rows) {
    lines.push([formatAuditTime(e.t), e.sheet, e.seat, e.sid, e.name, AUDIT_ACTION_LABELS[e.action] || e.action,
      e.col, e.before, e.after, e.totalBefore, e.totalAfter, e.reason].map(csvCell).join(','));
  }
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  triggerBlobDownload(blob, `調分紀錄_${todaySlash().replace(/\//g, '')}.csv`);
  notify(`已匯出 ${rows.length} 筆調分紀錄（CSV 含學號姓名，請妥善保管）。`, 'success');
}
