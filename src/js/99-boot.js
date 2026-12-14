// Boot Application
// 先選擇老師（工作區）→ 若有密碼再輸入密碼 → 才載入該老師的資料。
function bootApp() {
  wsLoadRegistry();
  wsShowPicker();
}
bootApp();
