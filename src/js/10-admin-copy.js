// =========================================================================
//   COPY SCORES TO SCHOOL ADMIN SYSTEM (純分數逐項複製，略過休學生)
// =========================================================================
const ADMIN_COPY_PREFS_KEY = 'ntc_gradebook_admin_copy_prefs_v1';
const adminCopyState = {
  selectedKey: '',
  copySeq: 0,
  copiedMeta: {} // `${sheetId}|${itemKey}` -> { time: 'HH:MM:SS', text: string }
};

function loadAdminCopyPrefs() {
  const def = { order: 'id', absentMode: 'blank', absentCode: '', excusedMode: 'blank', excusedCode: '' };
  try {
    const raw = JSON.parse(localStorage.getItem(ADMIN_COPY_PREFS_KEY) || '{}');
    return {
      order: ['id', 'seat', 'table'].includes(raw.order) ? raw.order : def.order,
      absentMode: ['blank', 'zero', 'code'].includes(raw.absentMode) ? raw.absentMode : def.absentMode,
      absentCode: sanitizeAdminCode(raw.absentCode),
      excusedMode: ['blank', 'code'].includes(raw.excusedMode) ? raw.excusedMode : def.excusedMode,
      excusedCode: sanitizeAdminCode(raw.excusedCode)
    };
  } catch (_) {
    return def;
  }
}

function sanitizeAdminCode(v) {
  return String(v ?? '').replace(/[\x00-\x1F\x7F]/g, '').trim().slice(0, 10);
}

function isValidAdminCode(code) {
  if (!code) return false;
  if (/^[=+@]/.test(code)) return false;
  if (code.startsWith('-') && !/^-\d+(\.\d+)?$/.test(code)) return false;
  return true;
}

function saveAdminCopyPrefs(prefs) {
  try {
    localStorage.setItem(ADMIN_COPY_PREFS_KEY, JSON.stringify(prefs));
  } catch (_) { /* ignore */ }
}

function readAdminCopyPrefsFromUI() {
  return {
    order: document.getElementById('adminCopyOrder').value,
    absentMode: document.getElementById('adminCopyAbsentMode').value,
    absentCode: sanitizeAdminCode(document.getElementById('adminCopyAbsentCode').value),
    excusedMode: document.getElementById('adminCopyExcusedMode').value,
    excusedCode: sanitizeAdminCode(document.getElementById('adminCopyExcusedCode').value)
  };
}

function applyXinheDefaultCodes() {
  document.getElementById('adminCopyAbsentMode').value = 'code';
  document.getElementById('adminCopyAbsentCode').value = '-1';
  document.getElementById('adminCopyExcusedMode').value = 'code';
  document.getElementById('adminCopyExcusedCode').value = '-3';
  onAdminCopyPrefChange();
}

// Find the fixed copy items for the active sheet (exam columns + semester final)
function getAdminCopyItems(sheet) {
  const items = [];
  const findCat = (id, fallbackIdx) => sheet.categories.find(c => c.id === id) || sheet.categories[fallbackIdx];

  if (sheet.type === 'practical') {
    const know = findCat('cat_know', 2);
    if (know) {
      const pick = (kw, fallbackId) =>
        know.cols.find(c => String(c.name || '').includes(kw)) || know.cols.find(c => c.id === fallbackId);
      const mid = pick('期中', 'p_k_1');
      const fin = pick('期末', 'p_k_2');
      if (mid) items.push({ key: 'col:' + mid.id, kind: 'col', colId: mid.id, title: '期中測驗', sub: `相關知識－${mid.name || '未命名'}` });
      if (fin && (!mid || fin.id !== mid.id)) items.push({ key: 'col:' + fin.id, kind: 'col', colId: fin.id, title: '期末測驗', sub: `相關知識－${fin.name || '未命名'}` });
    }
  } else {
    const midCat = findCat('cat_mid', 0);
    const finCat = findCat('cat_fin', 1);
    if (midCat) {
      midCat.cols.forEach((col, i) => {
        items.push({ key: 'col:' + col.id, kind: 'col', colId: col.id, title: `第${i + 1}次期中考`, sub: `期中考－${col.name || String(i + 1)}` });
      });
    }
    if (finCat && finCat.cols[0]) {
      const col = finCat.cols[0];
      items.push({ key: 'col:' + col.id, kind: 'col', colId: col.id, title: '期末考', sub: `期末考－${col.name || '成績'}` });
    }
  }
  items.push({ key: 'final', kind: 'final', title: '學期總成績', sub: '扣考自動輸出 0' });
  return items;
}

function findColumnLabel(sheet, colId) {
  for (const cat of sheet.categories) {
    const col = cat.cols.find(c => c.id === colId);
    if (col) return `${cat.title}－${col.name || '未命名欄位'}`;
  }
  return colId;
}

// Rows that are sent to the admin system: real student rows, skipping 休 (excluded) students
function getAdminCopyRows(sheet, order) {
  const rows = [];
  let skippedExcluded = 0;
  sheet.students.forEach((stu, idx) => {
    const g = computeStudentGrades(sheet, stu);
    if (!isStudentActiveRow(stu, g)) return;
    if (stu.excluded) {
      skippedExcluded++;
      return;
    }
    rows.push({ stu, g, idx });
  });

  const numOr = (v, fb) => {
    const n = parseInt(String(v ?? '').replace(/\D/g, ''), 10);
    return Number.isNaN(n) ? fb : n;
  };
  if (order === 'id') {
    rows.sort((a, b) => {
      const ia = String(a.stu.studentId || '').trim();
      const ib = String(b.stu.studentId || '').trim();
      if (ia && ib && ia !== ib) {
        return ia.localeCompare(ib, 'zh-Hant', { numeric: true });
      }
      if (ia && !ib) return -1;
      if (!ia && ib) return 1;
      return a.idx - b.idx;
    });
  } else if (order === 'seat') {
    rows.sort((a, b) => {
      const sa = numOr(a.stu.seatNo, Number.MAX_SAFE_INTEGER);
      const sb = numOr(b.stu.seatNo, Number.MAX_SAFE_INTEGER);
      return sa !== sb ? sa - sb : a.idx - b.idx;
    });
  }
  return { rows, skippedExcluded };
}

// Build the pure value list for one item
function buildAdminCopyValues(sheet, item, prefs) {
  const { rows, skippedExcluded } = getAdminCopyRows(sheet, prefs.order);
  const out = [];
  let blankCount = 0;
  let invalidCount = 0;
  let absentCount = 0;
  let excusedCount = 0;
  let bannedCount = 0;

  for (const r of rows) {
    let value = '';
    let note = '';
    if (item.kind === 'final') {
      if (r.g.isBanned) {
        value = '0';
        note = '扣考';
        bannedCount++;
      } else {
        let rowInvalidCols = 0;
        for (const cat of sheet.categories) {
          for (const col of cat.cols) {
            const cp = parseCellScore(r.stu.scores[col.id]);
            if (cp.invalid || cp.kind === 'invalid') rowInvalidCols++;
          }
        }
        if (rowInvalidCols > 0) {
          invalidCount += rowInvalidCols;
          note = `有 ${rowInvalidCols} 格紅框錯誤`;
        } else if (r.g.finalScore !== null && r.g.finalScore !== undefined && r.g.finalScore !== '') {
          const fn = Number(r.g.finalScore);
          if (!Number.isFinite(fn) || fn < 0 || fn > 100) {
            invalidCount++;
            note = `總分異常：${r.g.finalScore}`;
          } else {
            value = String(fn);
          }
        }
      }
    } else {
      const raw = r.stu.scores[item.colId];
      const p = parseCellScore(raw);
      if (p.invalid || p.kind === 'invalid') {
        invalidCount++;
        note = `錯誤：${String(raw ?? '').trim()}`;
      } else if (p.kind === 'number') {
        value = String(p.val);
      } else if (p.kind === 'absent') {
        absentCount++;
        note = '缺';
        if (prefs.absentMode === 'zero') value = '0';
        else if (prefs.absentMode === 'code') value = prefs.absentCode;
      } else if (p.kind === 'excused') {
        excusedCount++;
        note = String(raw ?? '').trim() === '免試' ? '免試' : '免';
        if (prefs.excusedMode === 'code') value = prefs.excusedCode;
      }
    }
    if (value === '') blankCount++;
    out.push({ seatNo: r.stu.seatNo, studentId: r.stu.studentId, name: r.stu.name, value, note });
  }

  return {
    lines: out,
    text: out.map(o => o.value).join('\n'),
    skippedExcluded,
    blankCount,
    invalidCount,
    absentCount,
    excusedCount,
    bannedCount
  };
}

function validateAdminCopyResult(item, prefs, res) {
  if (item.kind === 'col' && prefs.absentMode === 'code' && res.absentCount > 0) {
    if (!prefs.absentCode) {
      return { ok: false, reason: '⚠️ 您選擇「欣河缺考代碼」但尚未輸入代碼，請先填入缺考代碼再複製。' };
    }
    if (!isValidAdminCode(prefs.absentCode)) {
      return { ok: false, reason: '⚠️ 缺考代碼不可使用公式符號開頭（如 =、+、@ 或非數字負號），請修改為校務系統允許的代碼（例如 -1）。' };
    }
  }
  if (item.kind === 'col' && prefs.excusedMode === 'code' && res.excusedCount > 0) {
    if (!prefs.excusedCode) {
      return { ok: false, reason: '⚠️ 您選擇「欣河免試代碼」但尚未輸入代碼，請先填入免試代碼再複製。' };
    }
    if (!isValidAdminCode(prefs.excusedCode)) {
      return { ok: false, reason: '⚠️ 免試代碼不可使用公式符號開頭（如 =、+、@ 或非數字負號），請修改為校務系統允許的代碼（例如 -3）。' };
    }
  }
  if (res.lines.length === 0) {
    return { ok: false, reason: '⚠️ 本表沒有可複製的學生資料。' };
  }
  if (res.invalidCount > 0) {
    return { ok: false, reason: `⚠️「${item.title}」偵測到 ${res.invalidCount} 格錯誤內容（紅框格），請先回表格修正後再複製，避免貼到校務系統後錯位或總分有誤。` };
  }
  if (res.blankCount === res.lines.length) {
    return { ok: false, reason: `⚠️「${item.title}」全班都還沒有成績，沒有複製任何內容。` };
  }
  return { ok: true, reason: '' };
}

function openAdminCopyModal() {
  adminCopyState.copySeq++;
  const sheet = getActiveSheet();
  const prefs = loadAdminCopyPrefs();
  document.getElementById('adminCopyOrder').value = prefs.order;
  document.getElementById('adminCopyAbsentMode').value = prefs.absentMode;
  document.getElementById('adminCopyAbsentCode').value = prefs.absentCode;
  document.getElementById('adminCopyExcusedMode').value = prefs.excusedMode;
  document.getElementById('adminCopyExcusedCode').value = prefs.excusedCode;

  const items = getAdminCopyItems(sheet);
  if (!items.some(it => it.key === adminCopyState.selectedKey)) {
    adminCopyState.selectedKey = items[0] ? items[0].key : '';
  }

  // Populate "other column" dropdown: named or used columns
  const sel = document.getElementById('adminCopyOtherCol');
  sel.replaceChildren();
  const usedIds = new Set();
  sheet.students.forEach(stu => Object.keys(stu.scores || {}).forEach(k => {
    if (String(stu.scores[k] ?? '').trim() !== '') usedIds.add(k);
  }));
  for (const cat of sheet.categories) {
    for (const col of cat.cols) {
      if (!String(col.name || '').trim() && !usedIds.has(col.id)) continue;
      const opt = document.createElement('option');
      opt.value = col.id;
      opt.textContent = `${cat.title}－${col.name || '未命名欄位'}`;
      sel.appendChild(opt);
    }
  }
  if (!sel.options.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '（目前沒有其他已命名欄位）';
    sel.appendChild(opt);
  }

  setAdminCopyStatus('', '');
  renderAdminCopyItems();
  renderAdminCopyPreview();
  openModal('adminCopyModal');
}

function onAdminCopyPrefChange() {
  adminCopyState.copySeq++;
  const sheet = getActiveSheet();
  const prefs = readAdminCopyPrefsFromUI();
  document.getElementById('adminCopyAbsentCode').disabled = prefs.absentMode !== 'code';
  document.getElementById('adminCopyExcusedCode').disabled = prefs.excusedMode !== 'code';
  saveAdminCopyPrefs(prefs);
  const item = getSelectedAdminItem(sheet);
  const prevMeta = item ? adminCopyState.copiedMeta[`${sheet.id}|${item.key}`] : null;
  if (item && prevMeta) {
    const curRes = buildAdminCopyValues(sheet, item, prefs);
    const curValid = validateAdminCopyResult(item, prefs, curRes).ok;
    if (!curValid || curRes.text !== prevMeta.text) {
      setAdminCopyStatus('warn', '⚠️ 設定已變更，下方預覽已更新；剪貼簿仍為舊內容，請重新點選項目按鈕複製。');
    } else {
      setAdminCopyStatus('', '');
    }
  } else {
    setAdminCopyStatus('', '');
  }
  renderAdminCopyItems();
  renderAdminCopyPreview();
}

function renderAdminCopyItems() {
  const sheet = getActiveSheet();
  const prefs = readAdminCopyPrefsFromUI();
  const wrap = document.getElementById('adminCopyItems');
  wrap.replaceChildren();
  for (const item of getAdminCopyItems(sheet)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'admin-copy-item';
    btn.dataset.key = item.key;
    const meta = adminCopyState.copiedMeta[`${sheet.id}|${item.key}`];
    const curRes = buildAdminCopyValues(sheet, item, prefs);
    const curValid = validateAdminCopyResult(item, prefs, curRes).ok;
    const isFreshCopied = Boolean(meta && curValid && meta.text === curRes.text);
    if (item.key === adminCopyState.selectedKey) btn.classList.add('selected');
    if (isFreshCopied) btn.classList.add('copied');
    const t = document.createElement('span');
    t.className = 'aci-title';
    t.textContent = (isFreshCopied ? '✓ ' : '📋 ') + item.title;
    const s = document.createElement('span');
    s.className = 'aci-sub';
    s.textContent = isFreshCopied ? `已複製 (${meta.time})，可再點一次` : `點一下複製｜${item.sub}`;
    btn.append(t, s);
    btn.addEventListener('click', () => copyAdminItem(item.key));
    wrap.appendChild(btn);
  }
  document.getElementById('adminCopyAbsentCode').disabled =
    document.getElementById('adminCopyAbsentMode').value !== 'code';
  document.getElementById('adminCopyExcusedCode').disabled =
    document.getElementById('adminCopyExcusedMode').value !== 'code';
}

function getSelectedAdminItem(sheet) {
  const key = adminCopyState.selectedKey;
  const fixed = getAdminCopyItems(sheet).find(it => it.key === key);
  if (fixed) return fixed;
  if (key.startsWith('col:')) {
    const colId = key.slice(4);
    return { key, kind: 'col', colId, title: findColumnLabel(sheet, colId), sub: '' };
  }
  return null;
}

function renderAdminCopyPreview() {
  const sheet = getActiveSheet();
  const item = getSelectedAdminItem(sheet);
  const wrap = document.getElementById('adminCopyPreview');
  const out = document.getElementById('adminCopyOutput');
  const label = document.getElementById('adminCopyPreviewLabel');
  wrap.replaceChildren();
  if (!item) {
    out.value = '';
    return;
  }
  const prefs = readAdminCopyPrefsFromUI();
  const res = buildAdminCopyValues(sheet, item, prefs);
  out.value = res.text;
  label.textContent = `核對預覽：「${item.title}」共 ${res.lines.length} 位` +
    (res.skippedExcluded ? `（已略過休學 ${res.skippedExcluded} 位）` : '') +
    '｜座號、學號、姓名僅供核對，不會被複製';

  const table = document.createElement('table');
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  ['第幾行', '座號', '學號', '姓名', '複製的值', '說明'].forEach(h => {
    const th = document.createElement('th');
    th.textContent = h;
    hr.appendChild(th);
  });
  thead.appendChild(hr);
  const tbody = document.createElement('tbody');
  res.lines.forEach((l, i) => {
    const tr = document.createElement('tr');
    const cells = [String(i + 1), l.seatNo || '', l.studentId || '', l.name || '', l.value === '' ? '（空白）' : l.value, l.note];
    cells.forEach((c, ci) => {
      const td = document.createElement('td');
      td.textContent = c;
      if (ci === 4) td.className = l.value === '' ? 'acp-blank' : 'acp-val';
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.append(thead, tbody);
  wrap.appendChild(table);
}

function setAdminCopyStatus(kind, msg) {
  const el = document.getElementById('adminCopyStatus');
  el.className = 'admin-copy-status' + (kind ? ' ' + kind : '');
  el.textContent = msg;
}

function copyAdminOtherColumn() {
  const colId = document.getElementById('adminCopyOtherCol').value;
  if (!colId) return;
  copyAdminItem('col:' + colId);
}

function copyAdminItem(key) {
  const sheet = getActiveSheet();
  adminCopyState.selectedKey = key;
  const item = getSelectedAdminItem(sheet);
  renderAdminCopyItems();
  renderAdminCopyPreview();
  if (!item) return;

  const prefs = readAdminCopyPrefsFromUI();
  const res = buildAdminCopyValues(sheet, item, prefs);
  const validation = validateAdminCopyResult(item, prefs, res);
  if (!validation.ok) {
    setAdminCopyStatus('err', validation.reason);
    return;
  }

  const mySeq = ++adminCopyState.copySeq;
  const mySheetId = sheet.id;
  const myKey = item.key;
  const myText = res.text;
  const isStillCurrent = () => {
    if (mySeq !== adminCopyState.copySeq) return false;
    const activeNow = getActiveSheet();
    if (!activeNow || activeNow.id !== mySheetId || adminCopyState.selectedKey !== myKey) return false;
    const liveItem = getSelectedAdminItem(activeNow);
    const livePrefs = readAdminCopyPrefsFromUI();
    const liveRes = liveItem ? buildAdminCopyValues(activeNow, liveItem, livePrefs) : null;
    return Boolean(liveRes && validateAdminCopyResult(liveItem, livePrefs, liveRes).ok && liveRes.text === myText);
  };

  writeAdminClipboard(myText, isStillCurrent).then(ok => {
    if (!isStillCurrent()) return;

    if (ok) {
      const now = new Date();
      adminCopyState.copiedMeta[`${mySheetId}|${myKey}`] = {
        time: [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, '0')).join(':'),
        text: myText
      };
      renderAdminCopyItems();
      const extra = [];
      if (res.skippedExcluded) extra.push(`已略過休學 ${res.skippedExcluded} 位`);
      if (res.absentCount) extra.push(`缺考 ${res.absentCount} 位`);
      if (res.excusedCount) extra.push(`免試 ${res.excusedCount} 位`);
      if (res.bannedCount) extra.push(`扣考 ${res.bannedCount} 位輸出 0`);
      const blankMsg = res.blankCount ? `；其中 ${res.blankCount} 位為空白，請到校務系統確認` : '';
      setAdminCopyStatus(res.blankCount ? 'warn' : 'ok',
        `✅ 已複製「${item.title}」共 ${res.lines.length} 位學生的分數` +
        (extra.length ? `（${extra.join('、')}）` : '') + blankMsg +
        '。請到校務系統第 1 位學生的成績格按 Ctrl+V 貼上。');
    } else {
      const out = document.getElementById('adminCopyOutput');
      out.focus();
      out.select();
      setAdminCopyStatus('warn', '⚠️ 瀏覽器不允許自動複製，已幫您選取下方「實際複製的內容」，請直接按 Ctrl+C 複製。');
    }
  });
}

function writeAdminClipboard(text, isStillCurrent) {
  const fallback = () => {
    if (typeof isStillCurrent === 'function' && !isStillCurrent()) return false;
    try {
      const ta = document.getElementById('adminCopyOutput');
      ta.value = text;
      ta.focus();
      ta.select();
      return document.execCommand('copy');
    } catch (_) {
      return false;
    }
  };
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallback());
  }
  return Promise.resolve(fallback());
}

