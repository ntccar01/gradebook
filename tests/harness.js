// 測試工具：從 HTML 內嵌 script 或 src 模組取出純計算函式，不需瀏覽器。
const fs = require('fs');
const vm = require('vm');

const PURE_FUNCS = ['roundHalfUp', 'round1', 'isExamBanned', 'isIndigenousStudent', 'getStudentThresholds',
  'parseCellScore', 'computeStudentGrades', 'distributeIntegerSum', 'solveBackcalculation',
  'solveCrossCategoryBackcalc', 'cloneStudentWithRestoredSnapshot', 'createPracticalCategories',
  'createAcademicCategories', 'createBlankStudent', 'createSheet', 'uid', 'inferGradeLevelFromClassName', 'buildTabTitle',
  'getLockedExamCatIdxs', 'isLockedExamCat', 'migrateState', 'getStateSchemaVersion', 'cleanAuditLog', 'csvCell', 'scoreProblemText',
  'sanitizeSafeId', 'auditSnap', 'auditColLabelMap'];

function extractFunction(src, name) {
  const re = new RegExp('^function ' + name + '\\s*\\(', 'm');
  const m = re.exec(src);
  if (!m) return null;
  let i = src.indexOf('{', m.index + m[0].length);
  // 跳過參數列中的預設值括號：從 '(' 開始配對再找 '{'
  let p = src.indexOf('(', m.index), d = 0;
  for (; p < src.length; p++) { if (src[p] === '(') d++; else if (src[p] === ')') { d--; if (d === 0) break; } }
  i = src.indexOf('{', p);
  let depth = 0, j = i, str = null;
  for (; j < src.length; j++) {
    const c = src[j];
    if (str) { if (c === '\\') j++; else if (c === str) str = null; continue; }
    if (c === '"' || c === "'" || c === '`') { str = c; continue; }
    if (c === '/' && src[j + 1] === '/') { j = src.indexOf('\n', j); continue; }
    if (c === '/' && src[j + 1] === '*') { j = src.indexOf('*/', j) + 1; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) break; }
  }
  return src.slice(m.index, j + 1);
}

function loadFromHtml(file) {
  const html = fs.readFileSync(file, 'utf8');
  const s = html.indexOf('<script>', html.indexOf('<script>') ) ;
  const start = html.indexOf('<script>') + 8;
  const end = html.lastIndexOf('</script>');
  return loadFromSource(html.slice(start, end));
}

function loadFromSource(src) {
  let code = '';
  for (const n of PURE_FUNCS) { const f = extractFunction(src, n); if (f) code += f + '\n'; }
  code = "const DEFAULT_SCHOOL='國立臺東專科學校附設高職部';\nconst STATE_SCHEMA_VERSION=2;\nconst AUDIT_MAX_ENTRIES=5000;\nconst STATE_MIGRATIONS={1:(s)=>{s.auditLog=Array.isArray(s.auditLog)?s.auditLog:[];return s;}};\n" + code;
  const ctx = { Math, Number, String, Object, Array, JSON, Set, Map, Date, Boolean, Date };
  vm.createContext(ctx);
  vm.runInContext(code + '\nthis.api={' + PURE_FUNCS.map(n => `${n}: typeof ${n}==='function'?${n}:undefined`).join(',') + '};', ctx);
  return ctx.api;
}

module.exports = { loadFromHtml, loadFromSource, extractFunction, PURE_FUNCS };
