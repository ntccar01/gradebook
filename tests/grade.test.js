// 計分與回推的特徵測試（characterization）：鎖定目前行為，拆檔後必須維持一致。
// 用法：node --test tests/            （預設測 baseline.index.html）
//       GB_TARGET=index.html node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { loadFromHtml } = require('./harness');
const target = path.resolve(__dirname, '..', process.env.GB_TARGET || 'baseline.index.html');
const A = loadFromHtml(target);

function acad(scores, extra = {}) {
  const sheet = A.createSheet('academic');
  const stu = A.createBlankStudent();
  stu.scores = scores; Object.assign(stu, extra);
  return { sheet, stu };
}
const prac = (scores, extra = {}) => {
  const sheet = A.createSheet('practical');
  const stu = A.createBlankStudent();
  stu.scores = scores; Object.assign(stu, extra);
  return { sheet, stu };
};
// 學科：期中30%(2欄) 期末30%(1欄) 平時40%
const total = (sheet, stu) => A.computeStudentGrades(sheet, stu);

test('四捨五入：.5 進位、浮點誤差不影響', () => {
  assert.strictEqual(A.roundHalfUp(59.5), 60);
  assert.strictEqual(A.roundHalfUp(59.49), 59);
  assert.strictEqual(A.roundHalfUp(0.5), 1);
  assert.strictEqual(A.roundHalfUp(1.005 * 100 / 100 + 73.5 - 1.005), 74);
  assert.strictEqual(A.round1(12.25), 12.3);
  assert.strictEqual(A.round1(12.249), 12.2);
});

test('學科：加權總分 74.5 → 75', () => {
  const { sheet, stu } = acad({ a_m_1: '80', a_m_2: '70', a_f_1: '60', a_d_1: '90', a_d_2: '80' });
  const g = total(sheet, stu);
  assert.ok(Math.abs(g.totalWeightedExact - 74.5) < 1e-9);
  assert.strictEqual(g.calcRoundedFinal, 75);
  assert.strictEqual(g.finalScore, 75);
});

test('缺考(缺)計 0 分並列入平均；免試(免)不列入', () => {
  let { sheet, stu } = acad({ a_m_1: '80', a_m_2: '缺', a_f_1: '100', a_d_1: '100' });
  let g = total(sheet, stu);
  // 期中平均 (80+0)/2=40→12；期末 30；平時 40 → 82
  assert.strictEqual(g.calcRoundedFinal, 82);
  ({ sheet, stu } = acad({ a_m_1: '80', a_m_2: '免', a_f_1: '100', a_d_1: '100' }));
  g = total(sheet, stu);
  // 期中只算 80→24；期末30；平時40 → 94
  assert.strictEqual(g.calcRoundedFinal, 94);
});

test('全部空白：無有效成績，總分為 null', () => {
  const { sheet, stu } = acad({});
  const g = total(sheet, stu);
  assert.strictEqual(g.hasAnyValidScore, false);
  assert.strictEqual(g.calcRoundedFinal, null);
});

test('權重為 0 的大項不影響總分', () => {
  const { sheet, stu } = acad({ a_m_1: '0', a_f_1: '100', a_d_1: '100' });
  sheet.categories[0].weight = 0; sheet.categories[1].weight = 60;
  assert.strictEqual(total(sheet, stu).calcRoundedFinal, 100);
});

test('超出範圍或非數字視為 invalid，不計入', () => {
  assert.strictEqual(A.parseCellScore('101').kind, 'invalid');
  assert.strictEqual(A.parseCellScore('-1').kind, 'invalid');
  assert.strictEqual(A.parseCellScore('abc').kind, 'invalid');
  assert.strictEqual(A.parseCellScore('').kind, 'empty');
  assert.strictEqual(A.parseCellScore(' 85 ').val, 85);
});

test('扣考：總分一律 0', () => {
  const { sheet, stu } = acad({ a_m_1: '90', a_f_1: '90', a_d_1: '90' }, { remark: '扣考' });
  assert.strictEqual(total(sheet, stu).finalScore, 0);
});

test('指定總分(override)覆蓋計算值，但 calcRoundedFinal 保持原值', () => {
  const { sheet, stu } = acad({ a_m_1: '50', a_f_1: '50', a_d_1: '50' });
  stu.adjustment = { mode: 'override', targetScore: 60, originalRawFinal: 50, snapshotScores: null };
  const g = total(sheet, stu);
  assert.strictEqual(g.calcRoundedFinal, 50);
  assert.strictEqual(g.finalScore, 60);
});

test('原住民分年級及格線', () => {
  const mk = (gl, note) => A.getStudentThresholds({ meta: { gradeLevel: gl } }, { identityNote: note });
  assert.deepStrictEqual([mk(1, '原').pass, mk(1, '原').makeup], [40, 30]);
  assert.deepStrictEqual([mk(2, '原').pass, mk(2, '原').makeup], [50, 40]);
  assert.strictEqual(mk(3, '原').pass, 60);
  assert.strictEqual(mk(1, '').pass, 60);
});

test('實習：權重 60/25/15 的加權', () => {
  const { sheet, stu } = prac({ p_s_1: '80', p_s_2: '80', p_e_1: '100', p_k_1: '60' });
  const g = total(sheet, stu);
  // 48 + 25 + 9 = 82
  assert.strictEqual(g.calcRoundedFinal, 82);
});

test('distributeIntegerSum：總和精確、範圍 0~100', () => {
  const r = A.distributeIntegerSum([70, 70, 70], 200);
  assert.strictEqual(r.reduce((a, b) => a + b, 0), 200);
  assert.ok(r.every(v => v >= 0 && v <= 100));
  const r2 = A.distributeIntegerSum([90, 90], 200);
  assert.deepStrictEqual(r2, [100, 100]);
});

test('回推：單一大項調整後，總分正好等於目標', () => {
  for (const target of [40, 55, 60, 75, 90]) {
    const { sheet, stu } = acad({ a_m_1: '50', a_m_2: '50', a_f_1: '50', a_d_1: '50', a_d_2: '50' });
    const plan = A.solveBackcalculation(sheet, stu, target, 2, 'auto_filled', false);
    if (!plan.ok) continue; // 範圍外者另測
    const s2 = JSON.parse(JSON.stringify(stu));
    Object.assign(s2.scores, plan.newScoresMap);
    assert.strictEqual(total(sheet, s2).calcRoundedFinal, target, `target=${target}`);
  }
});

test('回推：超出可達範圍回傳 ok:false 並附上可達範圍', () => {
  const { sheet, stu } = acad({ a_m_1: '0', a_m_2: '0', a_f_1: '0', a_d_1: '50' });
  const plan = A.solveBackcalculation(sheet, stu, 100, 2, 'auto_filled', false);
  assert.strictEqual(plan.ok, false);
  assert.ok(plan.maxFinal < 100);
});

test('回推：配分為 0% 的大項無法使用', () => {
  const { sheet, stu } = acad({ a_d_1: '50' });
  sheet.categories[2].weight = 0;
  assert.strictEqual(A.solveBackcalculation(sheet, stu, 60, 2).ok, false);
});

// ===== 步驟5：考試成績鎖定與調降 =====
const EXAM_ACAD = ['a_m_1', 'a_m_2', 'a_f_1'];

test('學科：跨大項回推（升或降）絕不動期中／期末考', () => {
  for (const target of [20, 40, 60, 75, 95]) {
    const { sheet, stu } = acad({ a_m_1: '50', a_m_2: '50', a_f_1: '50', a_d_1: '60', a_d_2: '40' });
    const plan = A.solveBackcalculation(sheet, stu, target, 2, 'auto_filled', true);
    if (!plan.ok) continue;
    for (const id of EXAM_ACAD) assert.ok(!(id in plan.newScoresMap), `target=${target} 動到 ${id}`);
    const s2 = JSON.parse(JSON.stringify(stu)); Object.assign(s2.scores, plan.newScoresMap);
    assert.strictEqual(total(sheet, s2).calcRoundedFinal, target, `target=${target}`);
  }
});

test('調降：總分降低、只動平時欄、結果精確等於目標、分數不低於 0', () => {
  const { sheet, stu } = acad({ a_m_1: '80', a_m_2: '80', a_f_1: '80', a_d_1: '90', a_d_2: '80' });
  const before = total(sheet, stu).calcRoundedFinal;           // 82
  const plan = A.solveBackcalculation(sheet, stu, 70, 2, 'auto_filled', false);
  assert.ok(plan.ok && 70 < before);
  const s2 = JSON.parse(JSON.stringify(stu)); Object.assign(s2.scores, plan.newScoresMap);
  assert.strictEqual(total(sheet, s2).calcRoundedFinal, 70);
  for (const v of Object.values(plan.newScoresMap)) assert.ok(Number(v) >= 0 && Number(v) <= 100);
  assert.deepStrictEqual(Object.keys(plan.newScoresMap).sort(), ['a_d_1', 'a_d_2']);
});

test('調降：降幅平均分攤到各平時欄（不會只砍一欄）', () => {
  const { sheet, stu } = acad({ a_m_1: '80', a_m_2: '80', a_f_1: '80', a_d_1: '90', a_d_2: '90', a_d_3: '90' });
  const plan = A.solveBackcalculation(sheet, stu, 68, 2, 'auto_filled', false);
  assert.ok(plan.ok);
  const vals = Object.values(plan.newScoresMap).map(Number);
  assert.ok(Math.max(...vals) - Math.min(...vals) <= 1, JSON.stringify(plan.newScoresMap));
});

test('調降：平時欄已到 0 仍達不到目標時，回報可達最低分，且不動考試欄', () => {
  const { sheet, stu } = acad({ a_m_1: '80', a_m_2: '80', a_f_1: '80', a_d_1: '50' });
  const plan = A.solveBackcalculation(sheet, stu, 10, 2, 'auto_filled', true);
  assert.strictEqual(plan.ok, false);
  // 考試 (80*.3 + 80*.3)=48，平時最低 0 → 最低 48
  assert.strictEqual(plan.minFinal, 48);
  assert.ok(/不會被更動/.test(plan.reason));
});

test('不能直接選考試大項來回推', () => {
  const { sheet, stu } = acad({ a_m_1: '50', a_f_1: '50', a_d_1: '50' });
  assert.strictEqual(A.solveBackcalculation(sheet, stu, 60, 0).ok, false);
  assert.strictEqual(A.solveBackcalculation(sheet, stu, 60, 1).ok, false);
});

test('實習：相關知識(期中/期末/工安測驗)鎖定；跨大項只動技能與職業道德', () => {
  const { sheet, stu } = prac({ p_s_1: '70', p_s_2: '70', p_e_1: '70', p_e_2: '70', p_k_1: '50', p_k_2: '50', p_k_3: '50' });
  assert.strictEqual(JSON.stringify(A.getLockedExamCatIdxs(sheet)), '[2]');
  assert.strictEqual(A.solveBackcalculation(sheet, stu, 60, 2).ok, false);
  for (const target of [55, 62, 80]) {
    const plan = A.solveBackcalculation(sheet, stu, target, 1, 'auto_filled', true);
    assert.ok(plan.ok, `target=${target}`);
    for (const id of ['p_k_1', 'p_k_2', 'p_k_3']) assert.ok(!(id in plan.newScoresMap));
    const s2 = JSON.parse(JSON.stringify(stu)); Object.assign(s2.scores, plan.newScoresMap);
    assert.strictEqual(total(sheet, s2).calcRoundedFinal, target);
  }
});

// ===== 步驟3：資料版本與遷移 =====
test('遷移：舊版(無 schemaVersion)升級為 v2 並補上 auditLog，不改動原物件', () => {
  const old = { version: '1.0', sheets: [] };
  const up = A.migrateState(old);
  assert.strictEqual(up.schemaVersion, 2);
  assert.strictEqual(JSON.stringify(up.auditLog), '[]');
  assert.strictEqual(old.schemaVersion, undefined);
});

test('遷移：比目前新的資料版本會被拒絕（避免讀壞新版備份）', () => {
  assert.throws(() => A.migrateState({ schemaVersion: 99 }), /較新版本/);
});

test('稽核：清理非法紀錄、CSV 防公式注入與逗號跳脫', () => {
  assert.strictEqual(JSON.stringify(A.cleanAuditLog('x')), '[]');
  assert.strictEqual(A.cleanAuditLog([null, { t: 'a', name: 5 }]).length, 1);
  assert.strictEqual(A.csvCell('a,b'), '"a,b"');
  assert.strictEqual(A.csvCell('=1+1'), "'=1+1");
  assert.strictEqual(A.csvCell('-5'), '-5');
});

test('輸入檢核說明文字', () => {
  assert.ok(A.scoreProblemText('101'));
  assert.ok(A.scoreProblemText('-3'));
  assert.ok(A.scoreProblemText('abc'));
  assert.strictEqual(A.scoreProblemText('85'), '');
  assert.strictEqual(A.scoreProblemText('缺'), '');
});
