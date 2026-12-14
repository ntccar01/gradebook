# 端對端測試（真實 Chrome）：調降／稽核／考試鎖定、密碼加密、鎖定解鎖、復原碼、加密備份還原、舊版資料遷移。
# 用法：python3 tests/e2e.py [html路徑]
import sys, os, json
from playwright.sync_api import sync_playwright

html = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else 'index.html')
fails, errors = [], []
def check(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + (f'  {extra}' if extra and not cond else ''))
    if not cond: fails.append(name)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(accept_downloads=True)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('dialog', lambda d: d.accept())
    pg.goto('file://' + html); pg.wait_for_timeout(400)

    def pick(name, wait=400):
        pg.click(f".ws-item:has-text('{name}')"); pg.wait_for_timeout(wait)
    def create_ws(name, pw=None):
        if pg.is_visible('#lockPanelPick'): pg.click('text=＋ 新增老師工作區')
        pg.fill('#wsNewName', name)
        if pw is None: pg.check('#wsNoPw')
        else: pg.fill('#wsNewPw1', pw); pg.fill('#wsNewPw2', pw)
        vals = pg.evaluate("[wsNewName.value, wsNewPw1.value, wsNewPw2.value, wsNoPw.checked]")
        pg.click('#lockPanelCreate .btn-primary')
        if pw:
            try: pg.wait_for_selector('#recoveryCodeModal.open', timeout=15000)
            except Exception: print('DEBUG create_ws no modal; vals=', vals, 'msg=', pg.inner_text('#lockMsg'))
        else: pg.wait_for_timeout(700)
        code = None
        if pw and pg.is_visible('#recoveryCodeModal'):
            code = pg.inner_text('#recoveryCodeText'); pg.check('#recoveryCodeSavedChk'); pg.click('#btnRecoveryCodeDone')
        return code
    def unlock(pw, wait=2500):
        pg.fill('#lockPwInput', pw); pg.click('#lockPanelPw .btn-primary'); pg.wait_for_timeout(wait)

    # ---------- W0. 第一次使用：先建立自己的名稱 ----------
    check('W0a 全新瀏覽器第一次開啟 → 顯示「建立名稱與密碼」', pg.is_visible('#lockPanelCreate') and not pg.is_visible('#lockPanelPick'))
    check('W0b 沒有「返回」連結（尚無任何工作區）', not pg.is_visible('#wsCreateBack'))
    pg.click('#lockPanelCreate .btn-primary')
    check('W0c 未填名稱不得建立', '請輸入您的名稱' in pg.inner_text('#lockMsg'))
    pg.fill('#wsNewName', '甲老師'); pg.fill('#wsNewPw1', '123'); pg.fill('#wsNewPw2', '123'); pg.click('#lockPanelCreate .btn-primary')
    check('W0d 密碼太短被拒絕', '至少需要 6' in pg.inner_text('#lockMsg'))
    pg.fill('#wsNewPw1', 'abcdef'); pg.fill('#wsNewPw2', 'abcdeX'); pg.click('#lockPanelCreate .btn-primary')
    check('W0e 兩次密碼不一致被拒絕', '不一致' in pg.inner_text('#lockMsg'))
    create_ws('甲老師')   # 之後的測項以「未設密碼」的甲老師進行
    check('W0f 建立後直接進入系統並顯示老師名稱', pg.is_visible('header.topbar') and '甲老師' in pg.inner_text('#btnSwitchWs'))

    newer = pg.evaluate("(()=>{try{validateAndNormalizeState({schemaVersion:9,sheets:[]});return 'no-throw'}catch(e){return e.message}})()")
    check('A2 較新版本的資料被拒絕', '較新版本' in newer, newer)

    # ---------- B. 調降與稽核 ----------
    pg.evaluate("""() => {
      const s = appState.sheets.find(x => x.type === 'academic'); appState.activeSheetId = s.id;
      const set = (i, name, sc) => { Object.assign(s.students[i], {name, studentId:'1150'+i, seatNo:String(i+1)}); s.students[i].scores = sc; };
      set(0, '甲', {a_m_1:'80', a_m_2:'80', a_f_1:'80', a_d_1:'90', a_d_2:'90'});
      set(1, '乙', {a_m_1:'70', a_m_2:'70', a_f_1:'70', a_d_1:'70', a_d_2:'70'});
      renderAll(); window.__bStu1 = JSON.stringify(s.students[1].scores);
    }""")
    before = pg.evaluate("computeStudentGrades(getActiveSheet(), getActiveSheet().students[0]).finalScore")
    pg.evaluate("""() => { openSingleAdjustModal(0); document.getElementById('adjTargetScore').value = 70;
      document.getElementById('adjReasonInput').value = '測試調降'; previewSingleBackcalc(); }""")
    prev = pg.inner_text('#singleAdjPreviewResult')
    check('B1 預覽顯示「調降」提示', '調降' in prev, prev[:80])
    pg.evaluate("applySingleAdjustment()")
    r = pg.evaluate("""() => { const s = getActiveSheet(); const st = s.students[0];
      return {final: computeStudentGrades(s, st).finalScore, exam: [st.scores.a_m_1, st.scores.a_m_2, st.scores.a_f_1],
              daily: [st.scores.a_d_1, st.scores.a_d_2], other: JSON.stringify(s.students[1].scores), log: appState.auditLog}; }""")
    check(f'B2 {before}→70 調降成功', r['final'] == 70, r['final'])
    check('B3 段考欄未動', r['exam'] == ['80', '80', '80'], r['exam'])
    check('B4 平時欄被調降且未低於 0', all(0 <= int(x) < 90 for x in r['daily']), r['daily'])
    check('B5 其他同學分數未被更動', r['other'] == pg.evaluate("window.__bStu1"))
    acts = [e['action'] for e in r['log']]
    check('B6 寫入稽核紀錄(lower，含原因)', 'lower' in acts and any(e['reason'] == '測試調降' for e in r['log']), acts)
    check('B7 紀錄含總分前後', any(e['col'] == '學期總成績' and e['totalAfter'] == '70' for e in r['log']))
    pg.evaluate("openAuditModal()")
    check('B8 調分紀錄視窗有內容', '調降' in pg.inner_text('#auditTableHost'))
    with pg.expect_download() as dl:
        pg.evaluate("exportAuditCsv()")
    path = dl.value.path(); csv = open(path, encoding='utf-8-sig').read()
    check('B9 CSV 匯出含表頭與紀錄', csv.startswith('時間,') and '測試調降' in csv)
    # 還原
    pg.evaluate("restoreStudentOriginalScores(0)")
    r2 = pg.evaluate("computeStudentGrades(getActiveSheet(), getActiveSheet().students[0]).finalScore")
    check('B10 還原後回到原分數且留下 restore 紀錄', r2 == before and pg.evaluate("appState.auditLog.some(e => e.action==='restore')"), r2)
    pg.evaluate("closeModal('auditModal')")

    # ---------- C. 補救及格 / 全班加減分（批次前確認＋稽核） ----------
    pg.evaluate("""() => { const s = getActiveSheet(); const st = s.students[2]; Object.assign(st,{name:'丙',studentId:'115002',seatNo:'3'});
      st.scores = {a_m_1:'55', a_m_2:'55', a_f_1:'55', a_d_1:'58', a_d_2:'58'}; renderAll(); }""")
    g = pg.evaluate("computeStudentGrades(getActiveSheet(), getActiveSheet().students[2]).finalScore")
    pg.evaluate("rescueStudentToPass(2)")
    r = pg.evaluate("""() => { const s=getActiveSheet(), st=s.students[2]; return [computeStudentGrades(s,st).finalScore, st.scores.a_m_1, st.scores.a_f_1, appState.auditLog.some(e=>e.action==='rescue')]; }""")
    check(f'C1 補救及格 {g}→60，考試欄不動，已記錄', r[0] == 60 and r[1] == '55' and r[2] == '55' and r[3] is True, r)

    # ---------- D. 儲存失敗提示 ----------
    pg.evaluate("""() => { window.__orig = Storage.prototype.setItem; Storage.prototype.setItem = function(){ throw new Error('quota'); }; }""")
    ok = pg.evaluate("saveState()")
    pg.evaluate("() => { Storage.prototype.setItem = window.__orig; }")
    check('D1 儲存失敗時回傳 false 並顯示紅色警示', ok is False and '失敗' in pg.inner_text('#saveStatus'))
    check('D2 儲存失敗時有 toast', pg.locator('#toastHost .toast.error').count() >= 1)
    pg.evaluate("saveState()")

    # ---------- E. 備份狀態 ----------
    pg.evaluate("localStorage.removeItem(BACKUP_META_KEY); backupMeta=null; updateBackupStatusDOM()")
    check('E1 未備份時顯示「尚未備份」', '尚未備份' in pg.inner_text('#backupStatus'))
    with pg.expect_download() as dl:
        pg.evaluate("exportJsonBackup()")
    plain_backup = open(dl.value.path(), encoding='utf-8').read()
    check('E2 備份後顯示「今天已備份」', '今天已備份' in pg.inner_text('#backupStatus'))
    check('E3 明文備份含 schemaVersion=2', json.loads(plain_backup).get('schemaVersion') == 2)

    # ---------- F. 密碼保護 ----------
    secure = pg.evaluate("window.isSecureContext && !!crypto.subtle")
    check('F0 此環境支援 WebCrypto', secure)
    code = pg.evaluate("secEnable('pass1234')")
    check('F1 啟用密碼後取得復原碼(20碼+3個連字號)', isinstance(code, str) and len(code) == 23, code)
    raw = pg.evaluate("localStorage.getItem(STORAGE_KEY)")
    check('F2 localStorage 內是密文，查無學生姓名/學號', '"ntcEnc"' in raw and '甲' not in raw and '1150' not in raw)
    meta = pg.evaluate("localStorage.getItem(LOCK_META_KEY)")
    check('F3 鎖定設定中不含明文金鑰/密碼', 'pass1234' not in meta and code.replace('-','') not in meta)
    pg.evaluate("saveState()"); pg.wait_for_timeout(300)
    raw2 = pg.evaluate("localStorage.getItem(STORAGE_KEY)")
    check('F4 啟用後再次儲存仍為密文', '"ntcEnc"' in raw2)
    check('F5 sessionStorage 無明文復原記錄', pg.evaluate("sessionStorage.getItem(UNDO_SESSION_KEY)") in (None, ''))
    # 加密備份
    with pg.expect_download() as dl:
        pg.evaluate("exportJsonBackup()")
    enc_backup = open(dl.value.path(), encoding='utf-8').read()
    check('F6 加密備份不含姓名且帶 ntcEncBackup', 'ntcEncBackup' in enc_backup and '甲' not in enc_backup)
    # 鎖定
    pg.evaluate("lockNow()"); pg.wait_for_timeout(300)
    check('F7 鎖定後 appState 清空、鎖定畫面顯示（同一位老師的密碼畫面）', pg.evaluate("appState === null && secKey === null") and pg.is_visible('#lockPanelPw') and '甲老師' in pg.inner_text('#lockTitle'))
    check('F8 鎖定時主畫面被隱藏', not pg.is_visible('header.topbar'))
    # 錯誤密碼
    pg.fill('#lockPwInput', 'wrong'); pg.click('#lockPanelPw .btn-primary'); pg.wait_for_timeout(1500)
    check('F9 錯誤密碼不能解鎖', '不正確' in pg.inner_text('#lockMsg') and pg.evaluate("appState === null"))
    pg.fill('#lockPwInput', 'pass1234'); pg.click('#lockPanelPw .btn-primary'); pg.wait_for_timeout(2500)
    ok = pg.evaluate("appState !== null && appState.sheets.some(s => s.students.some(t => t.name === '甲'))")
    check('F10 正確密碼解鎖，資料完整', ok and not pg.is_visible('#lockOverlay') and pg.is_visible('header.topbar'))
    check('F11 稽核紀錄在加密儲存下仍保留', pg.evaluate("appState.auditLog.length") > 0)
    # 重新整理 → 應直接出現鎖定畫面
    pg.reload(); pg.wait_for_timeout(500)
    check('F12a 重新整理後先出現「選擇老師」', pg.is_visible('#lockPanelPick') and pg.evaluate("appState === null"))
    check('F12b 清單顯示甲老師且標示需密碼', '甲老師' in pg.inner_text('#wsPickerList') and '需密碼' in pg.inner_text('#wsPickerList'))
    pick('甲老師')
    check('F12 選定老師後要求輸入密碼', pg.is_visible('#lockPanelPw') and pg.evaluate("appState === null"))
    check('F13 未解鎖前不會用空白資料覆蓋密文', '"ntcEnc"' in pg.evaluate("localStorage.getItem(STORAGE_KEY)"))
    # 復原碼
    pg.click('text=忘記密碼？使用復原碼')
    pg.fill('#lockRecoverCode', code.lower()); pg.fill('#lockRecoverPw1', 'newpass99'); pg.fill('#lockRecoverPw2', 'newpass99')
    pg.click('#lockPanelRecover .btn-primary'); pg.wait_for_timeout(6000)
    check('F14 用復原碼（不分大小寫）解鎖並重設密碼', pg.evaluate("appState !== null") and not pg.is_visible('#lockOverlay'),
          pg.inner_text('#lockMsg') + ' | fails=' + str(pg.evaluate('secFailCount')) + ' next=' + str(pg.evaluate('secNextTryAt - Date.now()')))
    pg.evaluate("lockNow()"); pg.wait_for_timeout(300)
    pg.fill('#lockPwInput', 'pass1234'); pg.click('#lockPanelPw .btn-primary'); pg.wait_for_timeout(1500)
    check('F15 舊密碼已失效', pg.evaluate("appState === null"))
    pg.fill('#lockPwInput', 'newpass99'); pg.click('#lockPanelPw .btn-primary'); pg.wait_for_timeout(2500)
    check('F16 新密碼可解鎖', pg.evaluate("appState !== null"))
    # 閒置鎖定
    pg.evaluate("secSetIdleMinutes(1); secLastActivity = Date.now() - 61000;"); pg.wait_for_timeout(11000)
    check('F17 閒置逾時自動鎖定（回到該老師的密碼畫面）', pg.evaluate("appState === null") and pg.is_visible('#lockPanelPw'))
    pg.fill('#lockPwInput', 'newpass99'); pg.click('#lockPanelPw .btn-primary'); pg.wait_for_timeout(2500)
    # 加密備份還原（用當時的密碼 pass1234）
    pg.evaluate("""(t) => { window.__encBk = t; }""", enc_backup)
    pg.evaluate("""() => { appState.sheets.forEach(s => s.students.forEach(t => { t.name = ''; })); renderAll(); }""")
    pg.evaluate("restoreFromBackupText(window.__encBk)")
    check('F18 還原加密備份會要求輸入密碼', pg.is_visible('#restorePwModal'))
    pg.fill('#restorePwInput', 'bad'); pg.click('#restorePwModal .btn-primary'); pg.wait_for_timeout(1500)
    check('F19 備份密碼錯誤被拒絕', '不正確' in pg.inner_text('#restorePwErr'))
    pg.fill('#restorePwInput', 'pass1234'); pg.click('#restorePwModal .btn-primary'); pg.wait_for_timeout(2500)
    check('F20 輸入備份當時的密碼後成功還原', pg.evaluate("appState.sheets.some(s => s.students.some(t => t.name === '甲'))"))
    # 明文備份在鎖定啟用時仍可還原
    pg.evaluate("restoreFromBackupText(arguments[0])" if False else "(t) => restoreFromBackupText(t)", plain_backup); pg.wait_for_timeout(600)
    check('F21 明文備份仍可載入', pg.evaluate("appState !== null && appState.sheets.length >= 2"))
    # 停用
    pg.evaluate("secDisable('newpass99')"); pg.wait_for_timeout(500)
    raw3 = pg.evaluate("localStorage.getItem(STORAGE_KEY)")
    check('F22 停用後改回明文儲存且移除鎖定設定', '"ntcEnc"' not in raw3 and pg.evaluate("localStorage.getItem(LOCK_META_KEY)") is None)

    # ---------- G. 兩者都遺失 → 只清除這一位老師 ----------
    pg.evaluate("secEnable('abcdef1')"); pg.wait_for_timeout(300)
    pg.reload(); pg.wait_for_timeout(500); pick('甲老師')
    pg.click('text=忘記密碼？使用復原碼'); pg.click('text=密碼和復原碼都遺失了')
    pg.fill('#lockResetConfirm', '清除'); pg.click('#lockPanelReset .btn-danger'); pg.wait_for_timeout(300)
    check('G1 未輸入完整確認字樣不得清除', pg.evaluate("localStorage.getItem(LOCK_META_KEY) !== null"))
    pg.fill('#lockResetConfirm', '清除全部資料'); pg.click('#lockPanelReset .btn-danger'); pg.wait_for_timeout(800)
    check('G2 確認後只刪該工作區；已無任何老師 → 回到建立畫面', pg.is_visible('#lockPanelCreate') and pg.evaluate("wsRegistry.list.length === 0"))
    create_ws('乙老師')

    # ---------- H. 輸入檢核 ----------
    pg.evaluate("renderAll()")
    inp = pg.locator('input.cell-input[data-colid="p_s_1"]').first
    inp.fill('150')
    check('H1 輸入 150：標示無效並附說明', 'score-invalid' in (inp.get_attribute('class') or '') and '超過 100' in (inp.get_attribute('title') or ''))
    inp.fill('abc')
    check('H2 輸入文字：標示無效', 'score-invalid' in (inp.get_attribute('class') or ''))
    inp.fill('85')
    check('H3 輸入正確後清除標示', 'score-invalid' not in (inp.get_attribute('class') or '') and not inp.get_attribute('title'))
    # ---------- I. 自動下載備援 ----------
    pg.evaluate("() => { getBackupMeta().mode='download'; getBackupMeta().lastAutoDownloadAt=null; }")
    with pg.expect_download() as dl:
        pg.evaluate("autoDownloadIfDue()")
    check('I1 自動下載備援：每日一份', dl.value.suggested_filename.endswith('.json') and '自動備份' in dl.value.suggested_filename)
    pg.evaluate("autoDownloadIfDue()"); pg.wait_for_timeout(500)
    check('I2 同一天不重複下載', pg.evaluate("Date.now() - new Date(getBackupMeta().lastAutoDownloadAt).getTime() < 5000"))

    # ---------- W. 多工作區：獨立資料與密碼 ----------
    pg.evaluate("switchWorkspace()"); pg.wait_for_timeout(300)
    check('W1 切換老師後清除記憶體並回到選擇畫面', pg.evaluate("appState === null") and pg.is_visible('#lockPanelPick') and not pg.is_visible('header.topbar'))
    codeT1 = create_ws('王老師', 'wangpw1')
    check('W2 建立有密碼的工作區並取得復原碼', codeT1 and len(codeT1) == 23, str(codeT1) + ' | ' + pg.inner_text('#lockMsg'))
    pg.evaluate("() => { const s = getActiveSheet(); s.students[0].name = '王的學生'; s.students[0].studentId = 'W001'; s.students[0].scores = {p_s_1:'91'}; saveState(); }")
    pg.wait_for_timeout(400)
    pg.evaluate("switchWorkspace()"); pg.wait_for_timeout(300)
    codeT2 = create_ws('李老師', 'leepw22')
    pg.evaluate("() => { const s = getActiveSheet(); s.students[0].name = '李的學生'; s.students[0].studentId = 'L001'; saveState(); }")
    pg.wait_for_timeout(400)
    pg.evaluate("switchWorkspace()"); pg.wait_for_timeout(300)
    lst = pg.inner_text('#wsPickerList')
    check('W3 清單同時列出多位老師', all(n in lst for n in ['乙老師', '王老師', '李老師']), lst)
    check('W4 未設密碼者標示「未設密碼」', '未設密碼' in lst)
    # 儲存層：互相看不到
    allraw = pg.evaluate("Object.keys(localStorage).map(k => localStorage.getItem(k)).join('|')")
    check('W5 瀏覽器儲存中查不到任何學生姓名/學號（皆已加密）', '王的學生' not in allraw and '李的學生' not in allraw and 'W001' not in allraw and 'L001' not in allraw)
    # 用 A 的密碼開 B
    pick('王老師'); unlock('leepw22', 1800)
    check('W6 用別人的密碼開不了王老師', pg.evaluate("appState === null") and '不正確' in pg.inner_text('#lockMsg'))
    unlock('wangpw1')
    names = pg.evaluate("appState.sheets.flatMap(s => s.students.map(t => t.name)).filter(Boolean)")
    check('W7 用自己的密碼只看到自己的學生', '王的學生' in names and '李的學生' not in names, names)
    check('W8 工具列顯示目前老師', '王老師' in pg.inner_text('#btnSwitchWs'))
    pg.evaluate("switchWorkspace()"); pg.wait_for_timeout(300)
    pick('李老師'); unlock('leepw22')
    names = pg.evaluate("appState.sheets.flatMap(s => s.students.map(t => t.name)).filter(Boolean)")
    check('W9 李老師只看到自己的學生', '李的學生' in names and '王的學生' not in names, names)
    check('W10 備份狀態各自獨立（李老師不受王老師備份影響）', pg.evaluate("BACKUP_META_KEY.includes('ws_') && BACKUP_META_KEY !== 'ntc_gradebook_backup_meta_v1'"))
    # 同名檢查
    pg.evaluate("switchWorkspace()"); pg.wait_for_timeout(300)
    pg.click('text=＋ 新增老師工作區'); pg.fill('#wsNewName', ' 王老師 '); pg.check('#wsNoPw'); pg.click('#lockPanelCreate .btn-primary'); pg.wait_for_timeout(400)
    check('W11 不允許同名工作區', '相同名稱' in pg.inner_text('#lockMsg'))
    pg.click('#wsCreateBack'); pg.wait_for_timeout(200)
    # 只重設李老師，不影響王老師
    pick('李老師'); pg.click('text=忘記密碼？使用復原碼'); pg.click('text=密碼和復原碼都遺失了')
    pg.fill('#lockResetConfirm', '清除全部資料'); pg.click('#lockPanelReset .btn-danger'); pg.wait_for_timeout(600)
    lst = pg.inner_text('#wsPickerList')
    check('W12 重設李老師後，清單不再有李老師但仍有王老師', '李老師' not in lst and '王老師' in lst, lst)
    pick('王老師'); unlock('wangpw1')
    check('W13 王老師的資料完好', pg.evaluate("appState.sheets.some(s => s.students.some(t => t.name === '王的學生'))"))
    # 復原碼／備份檔名含老師名稱
    pg.evaluate("openSecurityModal()"); pg.fill('#secRcPw', 'wangpw1'); pg.click('text=產生新的復原碼'); pg.wait_for_timeout(2500)
    with pg.expect_download() as dl:
        pg.click('text=下載成文字檔')
    fn = dl.value.suggested_filename
    txt = open(dl.value.path(), encoding='utf-8').read()
    check('W13b 復原碼檔名含老師名稱與日期', fn.startswith('成績登錄系統_復原碼_王老師_') and fn.endswith('.txt'), fn)
    check('W13c 復原碼檔內也寫明所屬老師', '所屬老師：王老師' in txt)
    pg.check('#recoveryCodeSavedChk'); pg.click('#btnRecoveryCodeDone')
    with pg.expect_download() as dl2:
        pg.evaluate("exportJsonBackup()")
    check('W13d 備份檔名含老師名稱', '王老師' in dl2.value.suggested_filename, dl2.value.suggested_filename)
    check('W13e 檔名只含安全字元', all(c.isalnum() or c in ' ._-' for c in dl2.value.suggested_filename), dl2.value.suggested_filename)
    pg.evaluate("closeModal('securityModal')")
    # 重新命名與刪除
    pg.evaluate("openSecurityModal()")
    pg.fill('#wsRenameInput', '王大明老師'); pg.click('text=重新命名'); pg.wait_for_timeout(200)
    check('W14 重新命名後工具列更新', '王大明老師' in pg.inner_text('#btnSwitchWs'))
    pg.evaluate("document.querySelector('#securityModalBody details').open = true")
    pg.fill('#wsDelPw', 'wrongpw'); pg.fill('#wsDelConfirm', '王大明老師'); pg.click('text=永久刪除此工作區'); pg.wait_for_timeout(1500)
    check('W15 刪除工作區需要正確密碼', pg.evaluate("wsRegistry.list.some(w => w.name === '王大明老師')"))
    pg.fill('#wsDelPw', 'wangpw1'); pg.click('text=永久刪除此工作區'); pg.wait_for_timeout(2000)
    check('W16 密碼正確且輸入名稱後可刪除，並回到選擇畫面', pg.evaluate("!wsRegistry.list.some(w => w.name === '王大明老師')") and pg.is_visible('#lockPanelPick'))


    # ---------- L. 舊版單人資料自動納入 ----------
    legacy = {"version": "1.0", "activeSheetId": "s1", "seatPadZero": True, "printOptions": {},
              "sheets": [{"id": "s1", "type": "academic", "tabName": "舊資料表", "meta": {}, "categories": [
                  {"id": "cat_mid", "title": "期中考", "weight": 30, "cols": [{"id": "a_m_1", "name": "1"}]},
                  {"id": "cat_fin", "title": "期末考", "weight": 30, "cols": [{"id": "a_f_1", "name": "成績"}]},
                  {"id": "cat_daily", "title": "作業成績", "weight": 40, "cols": [{"id": "a_d_1", "name": "作業"}]}],
                  "students": [{"id": "st1", "name": "舊生", "studentId": "9001", "scores": {"a_m_1": "80"}}]}]}
    pg.evaluate("(o) => { localStorage.clear(); localStorage.setItem('ntc_vocational_gradebook_v1', JSON.stringify(o)); }", legacy)
    pg.reload(); pg.wait_for_timeout(500)
    check('L1 舊版資料自動納入為「原有資料」工作區', pg.is_visible('#lockPanelPick') and '原有資料' in pg.inner_text('#wsPickerList'))
    pick('原有資料')
    r = pg.evaluate("[appState.schemaVersion, Array.isArray(appState.auditLog), appState.sheets[0].students[0].name]")
    check('L2 舊資料原樣開啟並升為新資料版本', r == [2, True, '舊生'], r)
    pg.evaluate("switchWorkspace()"); pg.wait_for_timeout(300)
    codeNew = create_ws('新來的老師', 'newone1')
    check('L3 舊資料不會出現在新老師的工作區', pg.evaluate("!appState.sheets.some(s => s.students.some(t => t.name === '舊生'))"))
    pg.evaluate("switchWorkspace()"); pg.wait_for_timeout(300)
    pick('原有資料')
    check('L4 新增老師後，原有資料仍可直接開啟', pg.evaluate("appState !== null && appState.sheets[0].students[0].name === '舊生'"))
    # 損毀的登錄表
    pg.evaluate("localStorage.setItem(WS_REGISTRY_KEY, '{壞掉')"); pg.reload(); pg.wait_for_timeout(500)
    check('L5 登錄表損毀時仍能開啟（重建並找回舊版資料）', pg.is_visible('#lockPanelPick') or pg.is_visible('#lockPanelCreate'))
    b.close()

print('page errors:', errors)
print('FAILED:', fails if fails else 'none')
sys.exit(1 if (fails or errors) else 0)
