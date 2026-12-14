// ----- Persistence -----
function saveState() {
  const el = document.getElementById('saveStatus');
  if (!appState) return false;   // 已鎖定或尚未載入時不寫入，避免覆蓋既有資料
  const stamp = () => {
    const now = new Date();
    return [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
  };
  try {
    if (typeof secIsEnabled === 'function' && secIsEnabled()) {
      secPersistEncrypted();     // 非同步加密寫入；失敗時由該函式顯示紅色警示
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    }
    lastSaveFailed = false;
    if (el) {
      el.style.background = '';
      el.style.color = '';
      el.textContent = `✓ 已自動儲存 (${stamp()})`;
    }
    if (typeof onStateSaved === 'function') onStateSaved();
    return true;
  } catch (e) {
    console.error('Auto-save failed:', e);
    lastSaveFailed = true;
    if (el) {
      el.style.background = '#dc2626';
      el.style.color = '#ffffff';
      el.textContent = '⚠️ 本機自動儲存失敗！請立即點「💾 備份專案」下載留底';
    }
    if (typeof notify === 'function') notify('⚠️ 本機自動儲存失敗（可能是瀏覽器儲存空間已滿或無痕模式）。請立即點「💾 備份專案」下載留底，否則關閉網頁後資料會遺失。', 'error');
    return false;
  }
}

function validateAndNormalizeState(parsed) {
  parsed = migrateState(parsed);
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.sheets) || parsed.sheets.length === 0) {
    throw new Error('備份檔案格式不正確（找不到有效工作表陣列）');
  }

  const cleanSheets = parsed.sheets.map((sh, sIdx) => {
    if (!sh || typeof sh !== 'object' || !Array.isArray(sh.categories) || sh.categories.length < 3 || !Array.isArray(sh.students)) {
      throw new Error(`第 ${sIdx + 1} 個工作表缺少必要的評量分類或學生名單結構`);
    }
    const type = sh.type === 'academic' ? 'academic' : 'practical';
    const rawMeta = (sh.meta && typeof sh.meta === 'object') ? sh.meta : {};
    const meta = {
      schoolName: String(rawMeta.schoolName ?? DEFAULT_SCHOOL),
      academicYear: String(rawMeta.academicYear ?? '115'),
      semester: String(rawMeta.semester ?? '1'),
      className: String(rawMeta.className ?? ''),
      gradeLevel: Number(rawMeta.gradeLevel) || inferGradeLevelFromClassName(rawMeta.className) || 1,
      courseName: String(rawMeta.courseName ?? ''),
      teacherName: String(rawMeta.teacherName ?? '')
    };

    const colIdRemap = new Map();
    const categories = sh.categories.slice(0, 3).map((cat, cIdx) => {
      if (!cat || typeof cat !== 'object' || !Array.isArray(cat.cols) || cat.cols.length === 0) {
        throw new Error(`第 ${sIdx + 1} 個工作表的評量欄位結構損毀`);
      }
      const cols = cat.cols.map((col, kIdx) => {
        if (!col || typeof col !== 'object') throw new Error('欄位格式錯誤');
        const oldId = String(col.id ?? `col_${cIdx}_${kIdx}`);
        const safeColId = sanitizeSafeId(oldId, `c_${cIdx}_${kIdx}`);
        colIdRemap.set(oldId, safeColId);
        return { id: safeColId, name: String(col.name ?? '') };
      });
      return {
        id: sanitizeSafeId(cat.id, `cat_${cIdx}`),
        title: String(cat.title ?? ''),
        subTitle: String(cat.subTitle ?? ''),
        weight: Number.isFinite(Number(cat.weight)) ? Number(cat.weight) : 0,
        desc: String(cat.desc ?? ''),
        cols
      };
    });

    const students = sh.students.map((st) => {
      if (!st || typeof st !== 'object') return createBlankStudent();
      const rawScores = (st.scores && typeof st.scores === 'object') ? st.scores : {};
      const cleanScores = {};
      for (const [k, v] of Object.entries(rawScores)) {
        const mappedKey = colIdRemap.get(k) || sanitizeSafeId(k, 'col');
        cleanScores[mappedKey] = String(v ?? '');
      }

      let idNote = String(st.identityNote ?? '');
      let remark = String(st.remark ?? '');
      if (idNote === '扣考' && !remark) {
        remark = '扣考';
        idNote = '';
      } else {
        idNote = normalizeIdentityNote(idNote);
      }

      const rawAdj = (st.adjustment && typeof st.adjustment === 'object') ? st.adjustment : { mode: 'none' };
      let cleanSnap = null;
      if (rawAdj.snapshotScores && typeof rawAdj.snapshotScores === 'object') {
        cleanSnap = {};
        for (const [k, v] of Object.entries(rawAdj.snapshotScores)) {
          const mappedKey = colIdRemap.get(k) || sanitizeSafeId(k, 'col');
          cleanSnap[mappedKey] = String(v ?? '');
        }
      }

      return {
        id: sanitizeSafeId(st.id, 'stu'),
        studentId: String(st.studentId ?? ''),
        seatNo: String(st.seatNo ?? ''),
        seatManual: Boolean(st.seatManual),
        identityNote: idNote,
        name: String(st.name ?? ''),
        remark,
        excluded: Boolean(st.excluded),
        scores: cleanScores,
        adjustment: {
          mode: ['none', 'backcalc', 'override'].includes(rawAdj.mode) ? rawAdj.mode : 'none',
          targetScore: rawAdj.targetScore !== null && rawAdj.targetScore !== undefined && rawAdj.targetScore !== '' ? Number(rawAdj.targetScore) : null,
          originalRawFinal: rawAdj.originalRawFinal !== null && rawAdj.originalRawFinal !== undefined ? Number(rawAdj.originalRawFinal) : null,
          snapshotScores: cleanSnap
        }
      };
    });

    if (students.length === 0) students.push(createBlankStudent());

    return {
      id: sanitizeSafeId(sh.id, 'sheet'),
      tabName: String(sh.tabName || buildTabTitle(meta, type, sIdx + 1)),
      customTabName: Boolean(sh.customTabName),
      type,
      meta,
      categories,
      students
    };
  });

  const rawPo = (parsed.printOptions && typeof parsed.printOptions === 'object') ? parsed.printOptions : {};
  const requestedActive = String(parsed.activeSheetId ?? '');
  const activeSheetId = cleanSheets.some(s => s.id === requestedActive) ? requestedActive : cleanSheets[0].id;

  return {
    version: '2.0',
    schemaVersion: STATE_SCHEMA_VERSION,
    auditLog: cleanAuditLog(parsed.auditLog),
    activeSheetId,
    seatPadZero: parsed.seatPadZero !== undefined ? Boolean(parsed.seatPadZero) : true,
    printOptions: {
      hideEmptyCols: Boolean(rawPo.hideEmptyCols),
      showSignature: rawPo.showSignature !== undefined ? Boolean(rawPo.showSignature) : true,
      highlightFailInPrint: Boolean(rawPo.highlightFailInPrint)
    },
    sheets: cleanSheets
  };
}

function createDefaultAppState() {
  const sheet1 = createSheet('practical', {}, 27);
  sheet1.tabName = '實習成績冊1';
  const sheet2 = createSheet('academic', {}, 20);
  sheet2.tabName = '學科成績冊1';

  return {
    version: '2.0',
    schemaVersion: STATE_SCHEMA_VERSION,
    auditLog: [],
    activeSheetId: sheet1.id,
    seatPadZero: true,
    printOptions: {
      hideEmptyCols: false,
      showSignature: true,
      highlightFailInPrint: false
    },
    sheets: [sheet1, sheet2]
  };
}

function loadInitialState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.ntcEnc) {
        // 已加密的資料必須經解鎖流程讀取；絕不能在此以預設資料覆蓋。
        appState = null;
        return;
      }
      appState = validateAndNormalizeState(parsed);
      return;
    }
  } catch (e) {
    console.warn('Could not load saved state, initializing default.', e);
    try {
      // 讀取失敗時先把原始內容另存一份，避免被新的預設資料覆蓋而永久遺失。
      const bad = localStorage.getItem(STORAGE_KEY);
      if (bad) localStorage.setItem(STORAGE_KEY + '_unreadable_copy', bad);
      setTimeout(() => { if (typeof notify === 'function') notify('⚠️ 上次儲存的資料無法讀取（可能已損毀）。已為您保留原始內容的副本，並建立空白專案；請改用「載入備份」還原。', 'error'); }, 600);
    } catch (_) { /* ignore */ }
  }

  appState = createDefaultAppState();
  saveState();
}

