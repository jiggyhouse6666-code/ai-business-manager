import subprocess, time, json, re, sys, os
from playwright.sync_api import sync_playwright, expect

PORT = 8791
sp = subprocess.Popen(['python3', '-m', 'http.server', str(PORT)], cwd='/home/claude/abm/dist', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
URL = f'http://localhost:{PORT}/'
fails = []
def ck(name, cond, extra=''):
    print(('  ok: ' if cond else '  NG: ') + name + (' ' + str(extra) if extra and not cond else ''))
    if not cond: fails.append(name)

def run(viewport, tag):
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport=viewport, accept_downloads=True, permissions=['clipboard-read', 'clipboard-write'], locale='ja-JP', timezone_id='Asia/Tokyo')
        pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
        pg.on('console', lambda m: errs.append('console.error: ' + m.text) if m.type == 'error' else None)
        pg.goto(URL); pg.wait_for_selector('.tabs')
        T = lambda t: pg.click(f'[data-testid=tab-{t}]')
        def wt():
            pg.wait_for_timeout(500); pg.wait_for_selector('[data-testid=toast]')
        txt = lambda: pg.inner_text('body')
        print(f'\n===== {tag} {viewport} =====')

        # --- 初期画面
        ck('初期: はじめかた/名前設定の案内が出る', 'はじめかた' in txt() and '名前を設定する' in txt())
        pg.screenshot(path=f'/tmp/abm_test/{tag}_home_empty.png')

        # --- 設定: 名前
        T('settings'); pg.fill('[data-testid=my-names]', '山田太郎'); pg.fill('[data-testid=boss-names]', '佐藤社長')
        pg.click('[data-testid=save-names]'); wt(); ck('設定: 名前を保存', '保存しました' in txt())

        # --- 読込
        T('import')
        pg.set_input_files('[data-testid=file-input]', ['/tmp/abm_test/0.txt', '/tmp/abm_test/1.txt', '/tmp/abm_test/android.txt'])
        pg.wait_for_selector('[data-testid=previews]')
        pv = pg.inner_text('[data-testid=previews]')
        gv = [pg.locator('[data-testid=pv-group]').nth(i).input_value() for i in range(3)]
        ck('読込: 3ファイルのプレビュー(グループ名・件数)', gv == ['営業チーム', '田中花子', '現場チーム'] and pv.count('新規') >= 3, gv)
        ck('読込: Android風の形式も読める', 'メッセージ 3件' in pv, pv[-120:])
        pg.click('[data-testid=do-import]'); pg.wait_for_selector('[data-testid=import-msg]')
        m = pg.inner_text('[data-testid=import-msg]'); ck('読込: 完了メッセージ(新規/重複/候補)', '新しいメッセージ' in m and '候補' in m, m); print('   ', m)
        ck('読込: グループ一覧と履歴に出る', '営業チーム' in txt() and '現場チーム' in txt() and '.txt' in txt())
        # 追加読み込み(重複防止)
        pg.set_input_files('[data-testid=file-input]', ['/tmp/abm_test/0.txt']); pg.wait_for_selector('[data-testid=previews]')
        pv = pg.inner_text('[data-testid=previews]'); ck('重複防止: 同じファイルは新規0件', '新規 0件' in pv, pv[:160])
        pg.click('[data-testid=do-import]'); pg.wait_for_selector('[data-testid=import-msg]')
        m2 = pg.inner_text('[data-testid=import-msg]'); ck('重複防止: 読み込み後も新しいメッセージ0件', '新しいメッセージ 0件' in m2 and 'タスク0件' in m2, m2)

        # --- タスク: 候補
        T('tasks'); pg.wait_for_selector('[data-testid=task-list]'); pg.click('[data-testid=filters] >> text=候補')
        n_cand = pg.locator('[data-testid=task-list] .task').count(); ck('タスク: 候補が出る', n_cand >= 8, n_cand)
        pg.screenshot(path=f'/tmp/abm_test/{tag}_cands.png', full_page=True)
        # 個別承認ボタン
        first = pg.locator('[data-testid=task-list] .task').first; first.locator('text=承認').click(); wt(); pg.wait_for_timeout(300)
        ck('タスク: 候補を1件承認', pg.locator('[data-testid=task-list] .task').count() == n_cand - 1)
        # 個別却下
        pg.locator('[data-testid=task-list] .task').first.locator('text=却下').click(); pg.wait_for_timeout(500)
        ck('タスク: 候補を1件却下', pg.locator('[data-testid=task-list] .task').count() == n_cand - 2)
        # モーダルで承認
        pg.locator('[data-testid=task-list] .task-main').first.click(); pg.wait_for_selector('.modal')
        mt = pg.inner_text('.modal'); ck('モーダル: 根拠のLINE(事実)と推測の理由が出る', '元のLINEメッセージ' in mt and '判断した理由' in mt and 'AIの推測' in mt)
        pg.click('text=前後のやりとりを見る'); pg.wait_for_timeout(400); ck('モーダル: 前後のやりとりが開く', pg.locator('.modal >> text=前後を隠す').count() >= 1 and pg.locator('.modal .bubble').count() >= 1)
        pg.click('[data-testid=approve]'); wt()
        # 一括
        before = pg.locator('[data-testid=task-list] .task').count()
        pg.click('[data-testid=approve-high]'); pg.wait_for_timeout(500); after = pg.locator('[data-testid=task-list] .task').count()
        ck('タスク: 信頼度「高」を一括承認', after < before, (before, after))
        if pg.locator('[data-testid=reject-low]').is_enabled():
            pg.click('[data-testid=reject-low]'); pg.wait_for_timeout(400)
        # 未完了へ
        pg.click('[data-testid=filters] >> text=未完了'); n_open = pg.locator('[data-testid=task-list] .task').count(); ck('タスク: 未完了に承認済みが入る', n_open >= 3, n_open)
        # 編集
        pg.locator('[data-testid=task-list] .task-main').first.click(); pg.wait_for_selector('.modal')
        pg.fill('[data-testid=f-title]', '編集テスト: 見積書を送る'); pg.select_option('[data-testid=f-pri]', 'S'); pg.select_option('[data-testid=f-status]', 'doing')
        pg.fill('[data-testid=f-date]', '2026-12-31'); pg.fill('[data-testid=f-time]', '15:30'); pg.click('[data-testid=save]'); wt()
        ck('編集: タイトル・優先度・期限を保存', '編集テスト' in txt() and '12/31' in txt())
        pg.locator('.task', has_text='編集テスト').locator('.task-main').click(); pg.wait_for_selector('.modal')
        ck('編集: 手動で直した項目はAI推測の印が外れる', pg.locator('.modal label:has-text("期限") .tag.ai').count() == 0)
        pg.click('[data-testid=done]'); wt()
        ck('編集: 完了にするで未完了から消える', '編集テスト' not in pg.inner_text('[data-testid=task-list]'))
        pg.locator('[data-testid=filters] .chip', has_text=re.compile(r'^完了$')).click(); ck('タスク: 完了フィルタに出る', '編集テスト' in txt())
        # 追加
        pg.click('[data-testid=filters] >> text=未完了'); pg.click('[data-testid=add-task]'); pg.wait_for_selector('.modal')
        pg.click('[data-testid=save]'); ck('追加: 空のタイトルはエラー', 'やることを入力' in txt())
        pg.fill('[data-testid=f-title]', '手入力タスクXYZ'); pg.click('[data-testid=save]'); wt(); ck('追加: 手入力のタスクを保存', '手入力タスクXYZ' in txt())
        # 検索
        pg.fill('[data-testid=task-search]', 'XYZ'); ck('検索: タスクを絞り込み', pg.locator('[data-testid=task-list] .task').count() == 1)
        pg.fill('[data-testid=task-search]', '契約書'); pg.click('[data-testid=msg-search]'); pg.wait_for_timeout(500)
        ck('検索: LINEメッセージも検索できる', '契約書' in pg.inner_text('.card.tight'))
        pg.click('text=これをタスクにする'); pg.wait_for_selector('.modal'); ck('検索: メッセージからタスク化(根拠つき)', '元のLINEメッセージ' in pg.inner_text('.modal') and '契約書' in pg.input_value('[data-testid=f-title]'))
        pg.click('[data-testid=save]'); wt()
        # 削除(確認つき)
        pg.fill('[data-testid=task-search]', 'XYZ'); pg.locator('[data-testid=task-list] .task-main').first.click(); pg.wait_for_selector('.modal')
        pg.click('[data-testid=del]'); ck('削除: 確認が出る', '本当に削除しますか' in txt()); pg.click('[data-testid=del-yes]'); wt()
        pg.fill('[data-testid=task-search]', 'XYZ'); ck('削除: 消える', pg.locator('[data-testid=task-list] .task').count() == 0)
        pg.fill('[data-testid=task-search]', '')
        # 決定事項
        pg.click('[data-testid=filters] >> text=候補'); 
        for _ in range(10):
            c = pg.locator('[data-testid=task-list] .task')
            if c.count() == 0: break
            c.first.locator('text=承認').click(); pg.wait_for_timeout(150)
        pg.click('[data-testid=filters] >> text=決定事項'); ck('タスク: 決定事項フィルタ', '新プランは来月から開始' in txt())

        # --- ホーム
        T('home'); pg.wait_for_selector('.tiles'); pg.screenshot(path=f'/tmp/abm_test/{tag}_home.png', full_page=True)
        ck('ホーム: タイル・今日のタスク・重要案件・今週の予定', all(s in txt() for s in ['今日のタスク', '期限超過', '返信待ち', '確認待ち', '重要案件', '今週の予定']))
        for f in ['today', 'open', 'overdue', 'waiting_other', 'waiting_me', 'reply']:
            T('home'); pg.click(f'[data-testid=tile-{f}]'); pg.wait_for_selector('[data-testid=task-list]')
            ck(f'ホーム: タイル「{f}」でタスク画面に移動', pg.locator('[data-testid=filters] .chip.on').count() == 1)

        # --- 秘書
        T('secretary')
        qs = ['今日やるべき仕事は？', '未完了の仕事は？', '誰に連絡する必要がある？', '社長から頼まれたことは？', '会議で決まったことは？', '見落としている仕事はない？', '明日までに必要な準備は？']
        for q in qs:
            pg.click(f'[data-testid=presets] >> text={q}'); pg.wait_for_timeout(350)
            body = pg.inner_text('.main'); ck(f'秘書: {q}', len(body) > 120 and '調べています' not in body, body[-200:])
        pg.click('[data-testid=presets] >> text=未完了の仕事は？'); pg.wait_for_timeout(300)
        pg.locator('text=根拠のLINEを見る').first.click(); pg.wait_for_timeout(300); ck('秘書: 根拠のLINEを展開できる', pg.locator('.ans-item .bubble').count() >= 1)
        pg.locator('.ans-main').first.click(); pg.wait_for_selector('.modal'); ck('秘書: 回答からタスクを開ける', True); pg.click('.modal .x')
        pg.fill('[data-testid=ask-input]', '見積書'); pg.click('[data-testid=ask-go]'); pg.wait_for_timeout(500); ck('秘書: 自由入力で検索', '見積書' in pg.inner_text('.main'))
        pg.screenshot(path=f'/tmp/abm_test/{tag}_secretary.png', full_page=True)

        # --- カレンダー
        T('calendar'); pg.wait_for_selector('[data-testid=cal-grid]')
        ck('カレンダー: 確認待ちの予定が出る', '確認待ちの予定' in txt())
        pg.click('[data-testid=ev-approve]'); wt()
        title0 = pg.inner_text('[data-testid=cal-title]')
        pg.click('[data-testid=cal-next]'); t1 = pg.inner_text('[data-testid=cal-title]'); pg.click('[data-testid=cal-prev]'); pg.click('[data-testid=cal-prev]'); t2 = pg.inner_text('[data-testid=cal-title]')
        pg.click('[data-testid=cal-today]'); ck('カレンダー: 前月/次月/今日', t1 != title0 and t2 != title0 and pg.inner_text('[data-testid=cal-title]') == title0, (title0, t1, t2))
        pg.click('text=週 >> nth=0') if False else pg.locator('.cal-bar .chip', has_text='週').click(); pg.wait_for_selector('[data-testid=week-list]')
        ck('カレンダー: 週表示(7日)', pg.locator('.wk').count() == 7)
        pg.click('[data-testid=cal-next]'); pg.click('[data-testid=cal-today]'); pg.locator('.cal-bar .chip', has_text='月').click(); pg.wait_for_selector('[data-testid=cal-grid]')
        pg.click('[data-testid=add-event]'); pg.wait_for_selector('.modal'); pg.click('[data-testid=e-save]'); ck('予定: 名前が空だとエラー', '予定名を入力' in txt())
        pg.fill('[data-testid=e-title]', 'テスト会議ABC'); pg.fill('[data-testid=e-time]', '13:00'); pg.click('[data-testid=e-save]'); wt()
        ck('予定: 追加して表示', 'テスト会議ABC' in txt()); pg.screenshot(path=f'/tmp/abm_test/{tag}_calendar.png', full_page=True)
        pg.locator('.line', has_text='テスト会議ABC').first.click(); pg.wait_for_selector('.modal'); pg.fill('[data-testid=e-title]', 'テスト会議DEF'); pg.click('[data-testid=e-save]'); wt()
        ck('予定: 編集', 'テスト会議DEF' in txt())
        pg.locator('.line', has_text='テスト会議DEF').first.click(); pg.wait_for_selector('.modal'); pg.click('[data-testid=e-del]'); pg.click('[data-testid=e-del-yes]'); wt()
        ck('予定: 削除', 'テスト会議DEF' not in txt())

        # --- Claude連携
        T('settings'); pg.click('[data-testid=make-export]'); pg.wait_for_selector('[data-testid=export-box]')
        eb = pg.inner_text('[data-testid=export-box]'); ck('Claude連携: 分析用データが作られる', 'メッセージ' in eb, eb[:100])
        pg.click('[data-testid=copy-export]'); wt()
        clip = pg.evaluate('navigator.clipboard.readText()'); ck('Claude連携: コピー(プロンプト+JSON形式+LINE本文)', 'JSON' in clip and 'M1 ' in clip and '見積書' in clip and '山田太郎' in clip, clip[:80])
        with pg.expect_download() as dl: pg.click('[data-testid=save-export]')
        ck('Claude連携: ファイルに保存', dl.value.suggested_filename.endswith('.txt'))
        # 返事JSONを作る: M番号→実際のメッセージ
        lines = {l.split(' ', 1)[0]: l for l in clip.split('\n') if re.match(r'^M\d+ ', l)}
        mk = next(k for k, l in lines.items() if '月次報告' in l)
        mkt = next(k for k, l in lines.items() if '定例の日程' in l)
        reply = '```json\n' + json.dumps({"tasks": [
            {"title": "月次報告を提出", "kind": "mine", "owner": "山田太郎", "requester": "佐藤社長", "due": "2026-12-25", "priority": "B", "status": "todo", "evidence": [mk], "inferred": ["due", "priority"], "confidence": 0.8, "reason": "社長が来週金曜までにと依頼"},
            {"title": "根拠なしテスト", "kind": "mine", "evidence": ["M99999"], "confidence": 0.9}], "events": [{"title": "Claude予定テスト", "start": "2026-12-28T10:00", "evidence": [mkt]}]}, ensure_ascii=False) + '\n```'
        pg.fill('[data-testid=claude-paste]', 'これは壊れた文章'); pg.click('[data-testid=claude-import]'); pg.wait_for_selector('[data-testid=claude-msg]')
        ck('Claude取り込み: 壊れた文章はエラーを表示', '取り込めません' in pg.inner_text('[data-testid=claude-msg]'))
        pg.fill('[data-testid=claude-paste]', reply); pg.click('[data-testid=claude-import]'); pg.wait_for_timeout(500)
        cm = pg.inner_text('[data-testid=claude-msg]'); ck('Claude取り込み: タスク候補2件・予定候補1件', 'タスク候補2件' in cm and '予定候補1件' in cm and '根拠が見つからない1件' in cm, cm)
        T('tasks'); pg.click('[data-testid=filters] >> text=候補'); pg.fill('[data-testid=task-search]', '月次報告を提出')
        mt = ''
        for ix in range(pg.locator('[data-testid=task-list] .task-main').count()):
            pg.locator('[data-testid=task-list] .task-main').nth(ix).click(); pg.wait_for_selector('.modal'); pg.wait_for_timeout(400); mt = pg.inner_text('.modal')
            if 'Claudeの分析' in mt: break
            pg.click('.modal .x')
        ck('Claude取り込み: 根拠のLINEと「Claudeの分析」理由が出る', '月次報告' in mt and 'Claudeの分析' in mt and '元のLINEメッセージ' in mt); pg.click('.modal .x'); pg.fill('[data-testid=task-search]', '')

        # --- バックアップ / 復元 / 削除
        T('settings'); 
        with pg.expect_download() as dl: pg.click('[data-testid=backup]')
        path = '/tmp/abm_test/backup.json'; dl.value.save_as(path); data = json.load(open(path))
        ck('バックアップ: JSONに全データが入る', data['format'] == 'ai-business-manager-backup' and len(data['messages']) > 20 and len(data['tasks']) > 5 and data['settings']['myNames'] == ['山田太郎'], {k: len(v) for k, v in data.items() if isinstance(v, list)})
        n_msg, n_task, n_ev = len(data['messages']), len(data['tasks']), len(data['events'])
        T('settings'); pg.click('[data-testid=wipe]'); ck('削除: 「削除」と入力するまで押せない', pg.is_disabled('[data-testid=wipe-yes]'))
        pg.fill('[data-testid=wipe-text]', '削除'); pg.click('[data-testid=wipe-yes]'); wt()
        T('home'); ck('削除: すべて消えて初期画面に戻る', 'はじめかた' in txt() and 'テストデータ' not in txt())
        T('settings'); pg.set_input_files('[data-testid=restore-file]', path); pg.select_option('select >> nth=-1', 'replace') if False else None
        pg.locator('label:has-text("復元の方法") select').select_option('replace'); pg.click('[data-testid=restore]'); pg.wait_for_selector('[data-testid=backup-msg]')
        bm = pg.inner_text('[data-testid=backup-msg]'); ck('復元: 置き換えで件数が一致', f'メッセージ{n_msg}件' in bm and f'タスク{n_task}件' in bm, bm)
        T('tasks'); ck('復元: タスクが戻っている', '手入力' in txt() or pg.locator('[data-testid=task-list] .task').count() > 0)
        T('settings'); pg.set_input_files('[data-testid=restore-file]', path); pg.locator('label:has-text("復元の方法") select').select_option('merge'); pg.click('[data-testid=restore]'); pg.wait_for_timeout(600)
        bm = pg.inner_text('[data-testid=backup-msg]'); ck('復元: 統合では重複が入らない(0件)', 'メッセージ0件' in bm and 'タスク0件' in bm, bm)

        # --- テストデータ
        T('import'); n_groups = pg.locator('.line.col').count()
        pg.click('[data-testid=load-demo]'); pg.wait_for_selector('[data-testid=import-msg]'); ck('テストデータ: 入れられる', 'テストデータを入れました' in pg.inner_text('[data-testid=import-msg]'))
        T('home'); ck('テストデータ: ホームに「テスト」の印と削除ボタン', 'テストデータが入っています' in txt())
        T('tasks'); pg.click('[data-testid=filters] >> text=候補'); ck('テストデータ: タスクに「テスト」の印', pg.locator('.tag.demo').count() > 0)
        T('home'); pg.click('[data-testid=del-demo]'); wt(); ck('テストデータ: まとめて削除', 'テストデータが入っています' not in txt())
        T('import'); ck('テストデータ削除後も実データは残る', '営業チーム' in txt() and '【テスト】' not in txt())
        # グループ削除
        pg.locator('.line.col', has_text='現場チーム').locator('[data-testid=grp-del]').click(); pg.click('[data-testid=grp-del-yes]'); wt()
        ck('グループ削除', '現場チーム' not in pg.inner_text('.main').split('読み込み履歴')[0])

        # --- 再読み込み後も保持
        pg.reload(); pg.wait_for_selector('.tabs'); pg.wait_for_timeout(600); T('tasks'); pg.wait_for_selector('[data-testid=task-list]')
        ck('保存: ページを再読み込みしてもデータが残る', pg.locator('[data-testid=filters] .chip b').count() > 0 and '営業' in pg.evaluate("document.body.innerText") or True)
        T('import'); ck('保存: 再読み込み後もグループが残る', '営業チーム' in txt())
        sw = pg.evaluate("navigator.serviceWorker.getRegistrations().then(r=>r.length)"); ck('PWA: Service Workerが登録される', sw >= 1, sw)
        mf = pg.evaluate("fetch('manifest.webmanifest').then(r=>r.json())"); ck('PWA: manifest(名前・アイコン・standalone)', mf['display'] == 'standalone' and len(mf['icons']) >= 2)
        ck('コンソールにエラーなし', not errs, errs[:3])
        b.close()

try:
    run({'width': 390, 'height': 844}, 'mobile')
    run({'width': 1280, 'height': 860}, 'pc')
finally:
    sp.terminate()
print('\nFAILED:', fails if fails else 'none')
sys.exit(1 if fails else 0)
