// ----- 資料格式版本與遷移 -----
// 規則：每次改動 appState 的儲存結構，就把 STATE_SCHEMA_VERSION 加 1，
// 並在下表補上「從舊版升到下一版」的函式。舊備份檔載入時會自動逐版升級。
const STATE_MIGRATIONS = {
  // v1（無 schemaVersion 欄位的舊資料）→ v2：新增調分稽核紀錄
  1: (s) => {
    s.auditLog = Array.isArray(s.auditLog) ? s.auditLog : [];
    return s;
  }
};

function getStateSchemaVersion(parsed) {
  const n = Number(parsed && parsed.schemaVersion);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

function migrateState(parsed) {
  if (!parsed || typeof parsed !== 'object') return parsed;
  let v = getStateSchemaVersion(parsed);
  if (v > STATE_SCHEMA_VERSION) {
    throw new Error(`此備份由較新版本的系統產生（資料版本 ${v}），目前網頁只支援到版本 ${STATE_SCHEMA_VERSION}。請改用最新版網頁開啟。`);
  }
  let s = JSON.parse(JSON.stringify(parsed));
  while (v < STATE_SCHEMA_VERSION) {
    const fn = STATE_MIGRATIONS[v];
    if (!fn) throw new Error(`找不到從資料版本 ${v} 升級的方法。`);
    s = fn(s);
    v += 1;
    s.schemaVersion = v;
  }
  return s;
}
