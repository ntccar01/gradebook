// ----- Utility Helpers -----
function uid(prefix = 'id') {
  return prefix + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
}

function sanitizeSafeId(rawId, prefix = 'id') {
  const s = String(rawId ?? '').trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(s) ? s : uid(prefix);
}

function roundHalfUp(num) {
  if (!Number.isFinite(num)) return 0;
  return Math.floor(num + 0.5 + 1e-12);
}

function round1(num) {
  if (!Number.isFinite(num)) return 0;
  return Math.floor(num * 10 + 0.5 + 1e-12) / 10;
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function todaySlash() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day}`;
}

// Extract last 2 digits from studentId as seat number
function deriveSeatFromStudentId(studentId, padZero = true) {
  const s = String(studentId ?? '').trim();
  if (!s) return '';
  const digits = s.match(/\d+/g);
  if (!digits) return s.slice(-2);
  const joined = digits.join('');
  if (joined.length >= 2) {
    const last2 = joined.slice(-2);
    return padZero ? last2 : String(parseInt(last2, 10));
  } else {
    return padZero ? joined.padStart(2, '0') : joined;
  }
}

// Auto-infer grade level (1, 2, 3) from class name (e.g., 汽車一甲, 電機2A, 餐飲三乙)
function inferGradeLevelFromClassName(className) {
  const s = String(className ?? '').trim();
  if (!s) return null;
  if (/[一1１]/.test(s)) return 1;
  if (/[二2２]/.test(s)) return 2;
  if (/[三3３]/.test(s)) return 3;
  return null;
}

// Normalize indigenous identity strings (e.g. 原住民, 山地原住民, 平地原住民) to "原"
function normalizeIdentityNote(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (s.includes('原')) return '原';
  return s;
}

function isIndigenousStudent(stu) {
  return String(stu?.identityNote ?? '').trim() === '原';
}

function isExamBanned(stu) {
  return String(stu?.remark ?? '').trim() === '扣考';
}

/**
 * Per-student passing & makeup exam thresholds:
 * - General students (all grades): pass = 60, makeup = 40, rescue = 55..59
 * - Indigenous ("原"):
 *   - Grade 1: pass = 40, makeup = 30 (<30 no makeup), rescue = 35..39
 *   - Grade 2: pass = 50, makeup = 40 (<40 no makeup), rescue = 45..49
 *   - Grade 3: pass = 60, makeup = 40 (<40 no makeup), rescue = 55..59
 */
function getStudentThresholds(sheet, stu) {
  const gl = Number(sheet?.meta?.gradeLevel) || 1;
  if (isIndigenousStudent(stu)) {
    if (gl === 1) {
      return { pass: 40, makeup: 30, rescueMin: 35, isIndig: true, gradeLevel: 1, label: '一年級原住民（40分及格／30分補考）' };
    }
    if (gl === 2) {
      return { pass: 50, makeup: 40, rescueMin: 45, isIndig: true, gradeLevel: 2, label: '二年級原住民（50分及格／40分補考）' };
    }
    return { pass: 60, makeup: 40, rescueMin: 55, isIndig: true, gradeLevel: 3, label: '三年級原住民（60分及格／40分補考）' };
  }
  return { pass: 60, makeup: 40, rescueMin: 55, isIndig: false, gradeLevel: gl, label: '一般生（60分及格／40分補考）' };
}

// ----- Template Factories -----
function createBlankStudent() {
  return {
    id: uid('stu'),
    studentId: '',
    seatNo: '',
    seatManual: false,
    identityNote: '',
    name: '',
    remark: '',
    excluded: false,
    scores: {},
    adjustment: {
      mode: 'none',
      targetScore: null,
      originalRawFinal: null,
      snapshotScores: null
    }
  };
}

function createPracticalCategories() {
  const skillNames = ['實作1', '實作2', '實作3', '實作4', '實作5', '報告1', '報告2', '報告3', '報告4', '報告5', '', ''];
  const ethicsNames = ['出缺席', '態度', '上課狀況', '安全觀念', '', '', '', ''];
  const knowNames = ['期中測驗', '期末測驗', '工安測驗', '', '', '', '', ''];

  return [
    {
      id: 'cat_skill',
      title: '實習技能',
      weight: 60,
      desc: '包含有工作方法、製成品或實習結果、技能測定及實習報告\n（實習報告之成績不得少於總成績１０％）',
      cols: skillNames.map((n, i) => ({ id: `p_s_${i + 1}`, name: n }))
    },
    {
      id: 'cat_ethics',
      title: '職業道德及安全衛生',
      weight: 25,
      desc: '包含有勤惰、服務態度、設備保養、安全觀念、職業倫理等',
      cols: ethicsNames.map((n, i) => ({ id: `p_e_${i + 1}`, name: n }))
    },
    {
      id: 'cat_know',
      title: '相關知識',
      weight: 15,
      desc: '包含有平時測驗及期末測驗',
      cols: knowNames.map((n, i) => ({ id: `p_k_${i + 1}`, name: n }))
    }
  ];
}

function createAcademicCategories() {
  const dailyNames = ['作業平均', '出席與上課', '', '', '', '', '', ''];
  return [
    {
      id: 'cat_mid',
      title: '期中考',
      weight: 30,
      desc: '',
      cols: [
        { id: 'a_m_1', name: '1' },
        { id: 'a_m_2', name: '2' }
      ]
    },
    {
      id: 'cat_fin',
      title: '期末考',
      weight: 30,
      desc: '',
      cols: [
        { id: 'a_f_1', name: '成績' }
      ]
    },
    {
      id: 'cat_daily',
      title: '作業成績',
      subTitle: '平時成績',
      weight: 40,
      desc: '',
      cols: dailyNames.map((n, i) => ({ id: `a_d_${i + 1}`, name: n }))
    }
  ];
}

function createSheet(type = 'practical', metaOverrides = {}, rowCount = null) {
  const isPrac = type === 'practical';
  const count = rowCount ?? (isPrac ? 27 : 20);
  const students = [];
  for (let i = 0; i < count; i++) students.push(createBlankStudent());

  const meta = {
    schoolName: DEFAULT_SCHOOL,
    academicYear: '115',
    semester: '1',
    className: '',
    gradeLevel: 1,
    courseName: '',
    teacherName: '',
    ...metaOverrides
  };
  if (!metaOverrides.gradeLevel && meta.className) {
    meta.gradeLevel = inferGradeLevelFromClassName(meta.className) || 1;
  }

  const label = buildTabTitle(meta, type, 1);

  return {
    id: uid('sheet'),
    tabName: label,
    customTabName: false,
    type,
    meta,
    categories: isPrac ? createPracticalCategories() : createAcademicCategories(),
    students
  };
}

function buildTabTitle(meta, type, fallbackIdx = 1) {
  const cls = (meta.className || '').trim();
  const crs = (meta.courseName || '').trim();
  if (cls && crs) return `${cls}-${crs}`;
  if (cls) return `${cls}-${type === 'practical' ? '實習' : '學科'}`;
  if (crs) return crs;
  return `${type === 'practical' ? '實習成績冊' : '學科成績冊'}${fallbackIdx}`;
}

function getActiveSheet() {
  return appState.sheets.find(s => s.id === appState.activeSheetId) || appState.sheets[0];
}

