"""Uses the portal like a faculty member, on a phone and on a laptop.   python tests/browser_flows.py"""
import functools, http.server, json, sys, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

DOCS = Path(__file__).resolve().parent.parent / 'docs'
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(DOCS)))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{server.server_port}/'
TMP = Path(tempfile.mkdtemp())
errors = []

def check(ok, what):
    print('ok  ' if ok else 'FAIL', what)
    if not ok: errors.append(what)

def flows(browser, width):
    ctx = browser.new_context(viewport={'width': width, 'height': 800}, accept_downloads=True, reduced_motion='reduce', permissions=['clipboard-read', 'clipboard-write'], timezone_id='Asia/Kolkata')
    ctx.set_default_timeout(8000)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(f'{width}px page error: {e}'))
    page.on('console', lambda m: m.type == 'error' and errors.append(f'{width}px console: {m.text}'))
    page.on('dialog', lambda d: d.accept())
    fits = lambda what: check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'{width}px {what}: fits the screen')
    tab = lambda name: page.click(f'.nav-tab-btn[data-tab={name}]')
    def saved(selector):
        with page.expect_download() as d: page.click(selector)
        path = TMP / d.value.suggested_filename
        d.value.save_as(path)
        return path

    page.clock.install(time='2026-09-11T10:00:00+05:30')
    page.goto(URL)
    # register
    page.fill('#reg-faculty', 'Dr. A. Kumar'); page.fill('#reg-dept', 'Artificial Intelligence and Machine Learning')
    check(page.inner_text('#reg-preview') == 'II AIML - A', f'{width}px register: class name is worked out')
    page.fill('#reg-email', 'Kumar'); page.fill('#reg-pwd', 'secret1'); fits('register')
    page.click('#signup-form [type=submit]')
    page.locator('#roster-view').wait_for()
    check('secret1' not in page.evaluate('JSON.stringify(localStorage)'), f'{width}px password is not stored')

    # upload a sheet made by the app's own Excel library
    book = saved('[data-template=xlsx]')
    check(book.stat().st_size > 5000, f'{width}px Excel template')
    page.set_input_files('#file', book); page.get_by_text('2 students added from the file').wait_for()
    sheet = TMP / 'class.csv'
    sheet.write_text('S.No,Register No,Name of the Student\n' + ''.join(f'{i},7140231480{i:02},Student {i}\n' for i in range(1, 13)) + '13,714023148099,"<img src=x onerror=alert(1)>"\n')
    page.set_input_files('#file', sheet); page.click('[data-import=replace]')
    check(page.inner_text('#nav-count') == '13 students', f'{width}px upload replaces the list'); fits('students')

    # forenoon: one tap absent, two taps on-duty, last digits typed
    tab('attendance')
    check(page.get_attribute('[data-session=FN]', 'aria-pressed') == 'true', f'{width}px forenoon is chosen at 10:00')
    page.click('[data-roll="714023148001"]'); page.click('[data-roll="714023148002"]'); page.click('[data-roll="714023148002"]')
    check((page.input_value('#abs'), page.input_value('#od')) == ('714023148001', '714023148002'), f'{width}px taps fill the boxes')
    page.fill('#abs', '1, 3, 77'); page.click('#save')
    check('77' in page.inner_text('#att-msg') and not page.locator('#result').is_visible(), f'{width}px a wrong number is not saved')
    page.fill('#abs', '1, 3'); page.click('#save'); page.locator('#result').wait_for()
    text = page.inner_text('#paa')
    check('11/09/2026 (FN)' in text and 'PHYSICAL PRESENT: 10' in text and '714023148003 - STUDENT 3' in text and '77%' in text, f'{width}px report'); fits('report')
    page.click('[data-report=copy]'); page.get_by_text('The report is copied').wait_for()
    check(page.evaluate('navigator.clipboard.readText()').strip() == text.strip(), f'{width}px copied text is the report')

    # afternoon, then change the forenoon
    page.click('[data-session=AN]'); page.click('#reset'); page.click('[data-roll="714023148001"]'); page.click('#save')
    page.get_by_text('Saved: 11/09/2026 (AN)').wait_for()
    tab('storage')
    check('1 day, 2 sessions' in page.inner_text('#month-count'), f'{width}px register shows both sessions'); fits('register')
    page.click('[data-s=FN] [data-do=edit]')
    check(page.input_value('#abs') == '714023148001, 714023148003', f'{width}px a saved session opens again')
    page.fill('#abs', '1'); page.click('#save'); page.get_by_text('Replaced: 11/09/2026 (FN)').wait_for()
    book = saved_from(page, tab, saved)
    check(book.stat().st_size > 5000, f'{width}px month as Excel')
    csv = saved('[data-export=csv]').read_text(encoding='utf-8-sig')
    check(csv.splitlines()[0].startswith('"Roll No","Student Name","11/09 FN","11/09 AN"') and '"714023148002","STUDENT 2","OD","P"' in csv, f'{width}px register sheet has P, A and OD')

    # percentages
    tab('reports')
    check('1 student below 75%' in page.inner_text('#stats-line'), f'{width}px shortage is found')
    page.click('[data-who="714023148001"]')
    check('11/09/2026 FN, 11/09/2026 AN' in page.inner_text('.detail') and 'next 6 sessions' in page.inner_text('.detail'), f'{width}px student detail')
    page.check('#only-low'); check(page.locator('[data-who]').count() == 1, f'{width}px only below the limit'); fits('percentage')

    # a changed roll number keeps the history
    tab('roster'); page.click('[data-edit="714023148001"]'); page.fill('#edit-roll', '900'); page.click('#edit-form [type=submit]')
    tab('reports'); page.check('#only-low'); check(page.locator('[data-who="900"]').count() == 1, f'{width}px history follows the new roll number')

    # backup, wipe, restore on a new account
    tab('profile'); fits('profile'); backup = saved('#backup')
    page.fill('#pwd-old', 'wrong'); page.fill('#pwd-new', 'secret2'); page.click('#password-form [type=submit]'); page.get_by_text('The current password is wrong').wait_for()
    page.fill('#pwd-old', 'secret1'); page.click('#password-form [type=submit]'); page.get_by_text('The password is changed').wait_for()
    page.reload(); page.locator('#attendance-view').wait_for()
    tab('profile'); page.click('#profile-view [data-logout]')
    page.fill('#login-email', 'KUMAR'); page.fill('#login-pwd', 'secret1'); page.click('#signin-form [type=submit]'); page.get_by_text('Wrong login ID or password').wait_for()
    page.fill('#login-pwd', 'secret2'); page.click('#signin-form [type=submit]'); page.locator('#attendance-view').wait_for()
    tab('profile'); page.click('#delete-account'); page.locator('#signup-form').wait_for()
    check(page.evaluate('Object.keys(localStorage).filter(k => k.includes("user_")).length') == 0, f'{width}px deleting the account removes its data')
    page.fill('#reg-faculty', 'B'); page.fill('#reg-dept', 'IT'); page.fill('#reg-email', 'b'); page.fill('#reg-pwd', 'secret3'); page.click('#signup-form [type=submit]')
    tab('profile'); page.set_input_files('#restore', sheet); page.get_by_text('not a backup file').wait_for()
    page.set_input_files('#restore', backup); page.get_by_text('Restored: 13 students and 2 sessions').wait_for()
    tab('reports'); check('2 sessions saved' in page.inner_text('#stats-line'), f'{width}px backup is restored')

    # without internet
    page.wait_for_function('navigator.serviceWorker.controller !== null')
    ctx.set_offline(True); page.reload(); page.locator('#attendance-view').wait_for(); ctx.set_offline(False)
    check(True, f'{width}px opens without internet')
    ctx.close()

def saved_from(page, tab, saved):
    tab('storage')
    return saved('[data-export=xlsx]')

def old_version(browser):
    """Data that the first version left in the browser still opens"""
    ctx = browser.new_context(); ctx.set_default_timeout(8000); page = ctx.new_page()
    page.goto(URL)
    person = [{'roll': '101', 'name': 'ASHA'}]
    rec = {'date': '2026-09-01', 'displayDate': '01/09/2026', 'session': 'FN', 'year': '2026', 'month': '09', 'day': '01', 'classSection': 'I ECE', 'deptName': 'ECE', 'totalStudents': 2, 'presentCount': 1, 'absCount': 1, 'odCount': 0, 'percentage': 50, 'absentees': person, 'onDuty': []}
    page.evaluate('''([u, s, r]) => { localStorage.setItem('attendance_app_users', u); localStorage.setItem('attendance_app_students_user_1', s); localStorage.setItem('attendance_records_user_1', r); localStorage.setItem('attendance_app_session', 'user_1'); }''',
        [json.dumps([{'id': 'user_1', 'email': 'old@x.in', 'name': 'Old', 'password': 'pw', 'deptName': 'ECE', 'classSection': 'I ECE'}]), json.dumps({'101': 'ASHA', '102': 'BALA'}), json.dumps({'2026': {'09': {'01': {'FN': rec}}}})])
    page.goto(URL + 'atteance.html'); page.locator('#attendance-view').wait_for()
    page.click('.nav-tab-btn[data-tab=reports]'); page.locator('[data-who="101"]').wait_for()
    check('0/1' in page.inner_text('#stats-table') and '"password"' not in page.evaluate('localStorage.attendance_app_users'), 'data of the first version opens, its password is hashed')
    ctx.close()

with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', args=['--no-sandbox'])
    for width in (375, 1280): flows(browser, width)
    old_version(browser)
    browser.close()
print(f'\n{len(errors)} problems'); [print(' -', e) for e in errors]
sys.exit(bool(errors))
