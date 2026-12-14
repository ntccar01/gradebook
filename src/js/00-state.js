/* =========================================================================
   國立臺東專科學校附設高職部｜網頁式成績登錄系統
   Single-File Offline-Ready Application (Auto-Save + Back-Calculation + Pure-JS XLSX + A4 Landscape Print)
   ========================================================================= */

let STORAGE_KEY = 'ntc_vocational_gradebook_v1';   // 會依「目前選擇的老師工作區」改寫，見 24-workspaces.js
const DEFAULT_SCHOOL = '國立臺東專科學校附設高職部';
const STATE_SCHEMA_VERSION = 2;      // 資料格式版本：改動儲存結構時 +1，並在 STATE_MIGRATIONS 補遷移函式
const AUDIT_MAX_ENTRIES = 5000;      // 調分稽核紀錄上限（超過時刪除最舊者）

let appState = null;
let activeFilterMode = 'all'; // 'all' | 'makeup' (40~59) | 'deadfail' (<40) | 'rescue' (55~59)
let parsedImportRows = [];
let editingStudentIdx = null;
let singleAdjMode = 'backcalc';
let lastBackcalcPlan = null;
let editingColRef = null; // { catIdx, colIdx }

// Persistent Undo / Redo stacks (saved in sessionStorage so F5 refresh keeps Undo history!)
let UNDO_SESSION_KEY = 'ntc_gradebook_undo_stack_v1';
let REDO_SESSION_KEY = 'ntc_gradebook_redo_stack_v1';
let undoStack = [];
let redoStack = [];
let undoToastTimer = null;
let lastCellEditSnapKey = null; // Prevents pushing multiple undo steps while typing digits in the same cell

// Single-col & Multi-col import transient state
let singleColUploadedMatrix = null;
let singleColPastePlan = null;
let msiWorkbookSheets = [];
let msiCurrentMatrix = null;
let msiHeaderRowIdx = 0;

