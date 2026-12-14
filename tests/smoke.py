# 瀏覽器煙霧測試：開啟建置後的 index.html，確認沒有 JS 錯誤、能建立資料並計分。
# 用法：python3 tests/smoke.py [html路徑]
import sys, os, json
from playwright.sync_api import sync_playwright
html = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else 'index.html')
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    pg.on('dialog', lambda d: d.accept())
    pg.goto('file://' + html)
    pg.wait_for_timeout(500)
    pg.fill('#wsNewName', '測試老師'); pg.check('#wsNoPw'); pg.click('#lockPanelCreate .btn-primary'); pg.wait_for_timeout(800)
    n = pg.evaluate("appState.sheets.length")
    pg.evaluate("""() => { const s=getActiveSheet(); const st=s.students[0]; st.name='測試'; st.studentId='115001';
      st.scores['p_s_1']='80'; renderAll(); }""")
    final = pg.evaluate("computeStudentGrades(getActiveSheet(), getActiveSheet().students[0]).finalScore")
    print('sheets:', n, 'final:', final)
    b.close()
print('errors:', errors)
sys.exit(1 if errors else 0)
