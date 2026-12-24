/* The pages of the portal. The rules (counting, matching, sheets) are in core.js. */
(() => {
  const C = window.Core;
  const $ = (id) => document.getElementById(id);
  const all = (q) => [...document.querySelectorAll(q)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const KEYS = { users: 'attendance_app_users', session: 'attendance_app_session', students: 'attendance_app_students_', records: 'attendance_records_', backup: 'attendance_backup_' };

  let user = null;
  let roster = {};
  let store = {};
  let chosenSession = null; // null: follows the clock
  let shown = null; // the record in the report card

  // ---------- saving ----------
  const read = (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) ?? empty; } catch (e) { return empty; } };
  function write(key, value) {
    try { localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value)); return true; } catch (e) {
      toast('Not saved: the storage of this browser is full or switched off. Download a backup now.');
      return false;
    }
  }
  const users = () => read(KEYS.users, []);
  const saveUser = () => write(KEYS.users, users().map((u) => (u.id === user.id ? user : u)));
  const saveRoster = () => { const ok = write(KEYS.students + user.id, roster); drawCounts(); return ok; };
  const saveStore = () => write(KEYS.records + user.id, store);

  let toastTimer;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').style.display = 'none'; }, 4000);
  }
  function say(id, text) { $(id).textContent = text; $(id).hidden = !text; }
  const nice = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // ---------- passwords: only a salted hash is kept ----------
  const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  async function hash(password, salt) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 210000 }, key, 256)));
  }
  async function setPassword(u, password) {
    if (!crypto.subtle) { u.password = password; return; } // plain http on another machine
    u.salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    u.passwordHash = await hash(password, u.salt);
    delete u.password;
  }
  const isPassword = async (u, password) => (u.passwordHash ? (await hash(password, u.salt)) === u.passwordHash : u.password === password);

  // ---------- account ----------
  function authMode(mode) {
    $('signin-form').hidden = mode !== 'signin';
    $('signup-form').hidden = mode !== 'signup';
    all('[data-auth]').forEach((b) => { b.classList.toggle('active', b.dataset.auth === mode); b.setAttribute('aria-pressed', b.dataset.auth === mode); });
    say('auth-msg', '');
  }
  function showAuth() {
    user = null; roster = {}; store = {};
    all('main').forEach((m) => { m.hidden = m.id !== 'auth-view'; });
    $('navbar').hidden = true;
    document.title = 'College Attendance Portal';
    authMode(users().length ? 'signin' : 'signup');
  }
  function open(u, tab = 'attendance') {
    user = u;
    roster = read(KEYS.students + u.id, {});
    store = read(KEYS.records + u.id, {});
    write(KEYS.session, u.id);
    $('auth-view').hidden = true;
    $('navbar').hidden = false;
    $('search').value = '';
    $('att-date').max = $('att-date').value = C.isoDay(new Date());
    chosenSession = null;
    clearForm();
    drawClass();
    drawCounts();
    fillProfile();
    show(tab);
  }

  // One class form is on the register page and one on the profile page
  function classForm(pre) {
    const f = { dept: $(`${pre}-dept`), year: $(`${pre}-year`), short: $(`${pre}-short`), section: $(`${pre}-section`) };
    const value = () => ({ deptName: f.dept.value.trim(), year: f.year.value, deptShort: f.short.value.trim().toUpperCase(), section: f.section.value });
    const preview = () => { const v = value(); $(`${pre}-preview`).textContent = C.className(v.year, v.deptShort, v.section); };
    f.dept.addEventListener('input', () => { const s = C.guessShort(f.dept.value); if (s) f.short.value = s; preview(); });
    [f.year, f.short, f.section].forEach((el) => el.addEventListener('input', preview));
    return {
      value: () => { const v = value(); return { ...v, classSection: C.className(v.year, v.deptShort, v.section) }; },
      fill: (u) => {
        const old = C.classParts(u.classSection);
        f.dept.value = u.deptName || ''; f.year.value = u.year ?? old.year; f.short.value = u.deptShort ?? old.short; f.section.value = u.section ?? old.section;
        preview();
      },
    };
  }
  const regClass = classForm('reg');
  const profClass = classForm('prof');

  $('signin-form').onsubmit = async (e) => {
    e.preventDefault();
    const id = $('login-email').value.trim().toLowerCase();
    const found = users().find((u) => u.email.toLowerCase() === id);
    if (!found || !(await isPassword(found, $('login-pwd').value))) return say('auth-msg', 'Wrong login ID or password. Accounts exist only in the browser where they were registered.');
    e.target.reset();
    open(found);
  };
  $('signup-form').onsubmit = async (e) => {
    e.preventDefault();
    const email = $('reg-email').value.trim();
    if (users().some((u) => u.email.toLowerCase() === email.toLowerCase())) return say('auth-msg', 'This login ID already has an account. Please sign in.');
    const u = { id: `user_${Date.now()}`, email, name: $('reg-faculty').value.trim(), ...regClass.value() };
    await setPassword(u, $('reg-pwd').value);
    if (!write(KEYS.users, [...users(), u])) return;
    e.target.reset();
    open(u, 'roster');
    toast(`${u.classSection} is ready. Now add your students.`);
  };
  function fillProfile() {
    profClass.fill(user);
    $('prof-faculty').value = user.name || '';
    $('prof-email').value = user.email || '';
    const last = localStorage.getItem(KEYS.backup + user.id);
    $('backup-line').textContent = last ? `Last backup from this browser: ${C.showDay(last)}` : 'No backup was downloaded from this browser yet.';
  }
  $('profile-form').onsubmit = (e) => {
    e.preventDefault();
    const email = $('prof-email').value.trim();
    if (users().some((u) => u.id !== user.id && u.email.toLowerCase() === email.toLowerCase())) return say('profile-msg', 'Another account already uses this login ID.');
    say('profile-msg', '');
    Object.assign(user, profClass.value(), { name: $('prof-faculty').value.trim(), email });
    if (saveUser()) toast('Saved.');
    drawClass();
  };
  $('password-form').onsubmit = async (e) => {
    e.preventDefault();
    if (!(await isPassword(user, $('pwd-old').value))) return say('pwd-msg', 'The current password is wrong.');
    say('pwd-msg', '');
    await setPassword(user, $('pwd-new').value);
    if (saveUser()) toast('The password is changed.');
    e.target.reset();
  };
  $('delete-account').onclick = () => {
    if (!confirm(`Delete the account of ${user.classSection} with its students and all attendance? This cannot be undone.`)) return;
    write(KEYS.users, users().filter((u) => u.id !== user.id));
    [KEYS.students, KEYS.records, KEYS.backup].forEach((k) => localStorage.removeItem(k + user.id));
    localStorage.removeItem(KEYS.session);
    showAuth();
    toast('The account is deleted.');
  };

  // ---------- frame ----------
  function show(tab) {
    all('main').forEach((m) => { m.hidden = m.id !== `${tab}-view`; });
    all('.nav-tab-btn').forEach((b) => { b.classList.toggle('active', b.dataset.tab === tab); b.toggleAttribute('aria-current', b.dataset.tab === tab); });
    if (tab === 'attendance') drawPick();
    if (tab === 'storage') { fillMonths(); drawDays(); }
    if (tab === 'reports') { fillRange(); drawStats(); }
    if (tab === 'roster') { cancelImport(); drawRoster(); }
    if (tab === 'profile') fillProfile();
    window.scrollTo(0, 0);
  }
  function drawClass() {
    $('nav-class').textContent = user.classSection;
    all('[data-class-name]').forEach((el) => { el.textContent = user.classSection; });
    $('dept-name').textContent = user.deptName;
    document.title = `${user.classSection} | Attendance`;
  }
  function drawCounts() {
    const n = Object.keys(roster).length;
    $('nav-count').textContent = nice(n, 'student');
    $('roster-title').textContent = nice(n, 'student');
    $('empty-roster').hidden = n > 0;
    $('take').hidden = n === 0;
    $('clear-roster').hidden = n === 0;
  }

  // ---------- take attendance ----------
  const session = () => chosenSession || C.sessionAt(new Date());
  const typed = () => ({ absent: C.matchRolls($('abs').value, roster), duty: C.matchRolls($('od').value, roster) });

  function drawPick() {
    if (!user) return;
    all('[data-session]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.session === session()));
    const { absent, duty } = typed();
    const mark = (roll) => (absent.rolls.includes(roll) ? 'A' : duty.rolls.includes(roll) ? 'OD' : '');
    const word = { A: 'Absent', OD: 'On-duty', '': 'Present' };
    const rolls = C.rollsOf(roster);
    if ($('pick').dataset.rolls !== JSON.stringify(roster)) {
      $('pick').innerHTML = rolls.map((r) => `<button type="button" data-roll="${esc(r)}"><b></b><span>${esc(roster[r])}</span></button>`).join('');
      $('pick').dataset.rolls = JSON.stringify(roster);
    }
    [...$('pick').children].forEach((b) => {
      const m = mark(b.dataset.roll);
      b.dataset.mark = m;
      b.firstChild.textContent = m ? `${b.dataset.roll} · ${word[m]}` : b.dataset.roll;
      b.setAttribute('aria-label', `${b.dataset.roll} ${roster[b.dataset.roll]}: ${word[m]}`);
    });
    const hint = ({ rolls: ok, unknown, unclear }) => [`${ok.length} selected`, unknown.length && `${unknown.length} not in the list`, unclear.length && `${unclear.length} not clear`].filter(Boolean).join(', ');
    $('abs-hint').textContent = hint(absent);
    $('od-hint').textContent = hint(duty);
    $('live-count').textContent = `${rolls.length - new Set([...absent.rolls, ...duty.rolls]).size} present, ${absent.rolls.length} absent, ${duty.rolls.length} on-duty`;
    drawAlready();
  }
  function drawAlready() {
    const r = $('att-date').value && C.getRecord(store, $('att-date').value, session());
    $('already').hidden = !r || (shown && shown.savedAt === r.savedAt);
    if (r) $('already').innerHTML = `Already saved: ${nice(r.absCount, 'absentee')}, ${r.odCount} on-duty. Saving again replaces it. <button type="button" class="btn-secondary btn-sm" id="load-old">Open it here</button>`;
  }
  // The two text boxes hold the truth; a tap rewrites them
  $('pick').onclick = (e) => {
    const b = e.target.closest('[data-roll]');
    if (!b) return;
    const { roll } = b.dataset;
    const { absent, duty } = typed();
    const next = { '': 'A', A: 'OD', OD: '' }[b.dataset.mark];
    const text = (m, mark) => [...m.rolls.filter((r) => r !== roll), ...(next === mark ? [roll] : [])].sort(C.byRoll).concat(m.unknown, m.unclear).join(', ');
    $('abs').value = text(absent, 'A');
    $('od').value = text(duty, 'OD');
    edited();
  };
  function edited() { say('att-msg', ''); drawPick(); }
  $('abs').oninput = $('od').oninput = edited;
  $('att-date').oninput = () => { hideResult(); drawPick(); };
  all('[data-session]').forEach((b) => { b.onclick = () => { chosenSession = b.dataset.session; hideResult(); drawPick(); }; });
  $('already').onclick = (e) => { if (e.target.id === 'load-old') loadRecord($('att-date').value, session()); };
  function loadRecord(date, s) {
    const r = C.getRecord(store, date, s);
    const known = (people) => people.map((p) => p.roll).filter((x) => x in roster).join(', ');
    $('att-date').value = date;
    chosenSession = s;
    $('abs').value = known(r.absentees);
    $('od').value = known(r.onDuty);
    say('att-msg', '');
    showResult(r);
    show('attendance');
  }
  function hideResult() { $('result').hidden = true; shown = null; }
  function clearForm() { $('abs').value = ''; $('od').value = ''; say('att-msg', ''); hideResult(); }
  $('reset').onclick = () => { clearForm(); drawPick(); };

  $('save').onclick = () => {
    const date = $('att-date').value;
    const { absent, duty } = typed();
    const wrong = [...absent.unknown, ...duty.unknown];
    const unclear = [...absent.unclear, ...duty.unclear];
    const both = absent.rolls.filter((r) => duty.rolls.includes(r));
    const problem = !date ? 'Choose the date.'
      : date > C.isoDay(new Date()) ? 'The date is in the future.'
        : wrong.length ? `Not in the student list: ${wrong.join(', ')}. Nothing was saved.`
          : unclear.length ? `More than one student fits: ${unclear.join(', ')}. Type more digits. Nothing was saved.`
            : both.length ? `Both absent and on-duty: ${both.join(', ')}. Keep each student in one box. Nothing was saved.` : '';
    if (problem) return say('att-msg', problem);
    say('att-msg', '');
    const r = C.makeRecord({ date, session: session(), roster, absent: absent.rolls, duty: duty.rolls, user });
    chosenSession = r.session; // stays on this session after 12:30
    const replaced = C.putRecord(store, r);
    if (!saveStore()) return;
    showResult(r);
    drawPick();
    $('result').scrollIntoView({ block: 'start', behavior: 'smooth' });
    toast(`${replaced ? 'Replaced' : 'Saved'}: ${r.displayDate} (${r.session})`);
  };
  function showResult(r) {
    shown = r;
    $('stat-total').textContent = r.totalStudents;
    $('stat-present').textContent = r.presentCount;
    $('stat-absent').textContent = r.absCount;
    $('stat-od').textContent = r.odCount;
    $('stat-pct').textContent = `${r.percentage}%`;
    $('paa').textContent = C.reportText(r);
    $('result').hidden = false;
  }

  // ---------- reports: copy, share, files ----------
  async function copy(text, done = 'Copied.') {
    try { await navigator.clipboard.writeText(text); } catch (e) {
      const t = document.createElement('textarea');
      t.value = text; t.style.cssText = 'position:fixed;opacity:0';
      document.body.append(t); t.select();
      const ok = document.execCommand('copy');
      t.remove();
      if (!ok) return toast('Copying is not allowed in this browser.');
    }
    toast(done);
  }
  async function share(text) {
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  }
  function download(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
    a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const fileName = (...parts) => [user.classSection, ...parts].join(' ').replace(/[^\p{L}\p{N}]+/gu, '_');
  function reportAction(kind, r) {
    const text = C.reportText(r);
    if (kind === 'copy') copy(text, 'The report is copied.');
    if (kind === 'share') share(text);
    if (kind === 'txt') download(`${fileName('Report', r.date, r.session)}.txt`, text, 'text/plain;charset=utf-8');
  }
  all('[data-report]').forEach((b) => { b.onclick = () => reportAction(b.dataset.report, shown); });

  let xlsxLoading;
  const needXLSX = () => (window.XLSX ? Promise.resolve() : (xlsxLoading = xlsxLoading || new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'xlsx.full.min.js';
    s.onload = ok;
    s.onerror = () => { xlsxLoading = null; no(new Error('The Excel part could not be loaded. Use CSV instead.')); };
    document.head.append(s);
  })));
  async function saveSheets(name, format, sheets) {
    if (format === 'csv') return download(`${name}.csv`, `\ufeff${C.toCSV(sheets[0][1])}`, 'text/csv;charset=utf-8');
    try { await needXLSX(); } catch (e) { return toast(e.message); }
    const book = XLSX.utils.book_new();
    for (const [title, rows] of sheets) {
      const sheet = XLSX.utils.json_to_sheet(rows);
      sheet['!cols'] = Object.keys(rows[0]).map((h) => ({ wch: Math.min(40, Math.max(h.length, ...rows.map((r) => String(r[h] ?? '').length)) + 1) }));
      XLSX.utils.book_append_sheet(book, sheet, title);
    }
    XLSX.writeFile(book, `${name}.xlsx`);
  }

  // ---------- register ----------
  const monthName = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  function fillMonths() {
    const now = C.isoDay(new Date()).slice(0, 7);
    const months = [...new Set([now, ...C.records(store).map((r) => r.date.slice(0, 7))])].sort().reverse();
    const keep = months.includes($('month').value) ? $('month').value : now;
    $('month').innerHTML = months.map((m) => `<option value="${m}">${monthName(m)}</option>`).join('');
    $('month').value = keep;
  }
  const monthRecords = () => C.records(store, `${$('month').value}-01`, `${$('month').value}-31`);
  function drawDays() {
    const list = monthRecords();
    const days = [...new Set(list.map((r) => r.date))].reverse();
    $('month-count').textContent = `${nice(days.length, 'day')}, ${nice(list.length, 'session')} saved in ${monthName($('month').value)}.`;
    const box = (date, s) => {
      const r = C.getRecord(store, date, s);
      const title = s === 'FN' ? 'Forenoon (FN)' : 'Afternoon (AN)';
      if (!r) return `<div class="session-box"><div class="session-title"><span>${title}</span></div><p style="font-size:.8rem; color:var(--text-muted)">Not saved</p></div>`;
      const rolls = (people) => esc(people.map((p) => p.roll).join(', ') || 'None');
      return `<div class="session-box has-data" data-date="${date}" data-s="${s}">
        <div class="session-title"><span>${title}</span><span class="badge badge-cyan">${r.percentage}% present</span></div>
        <div style="font-size:.82rem; line-height:1.7; overflow-wrap:anywhere">Present: <b class="present">${r.presentCount} / ${r.totalStudents}</b><br>Absent (${r.absCount}): <span class="absent">${rolls(r.absentees)}</span><br>On-duty (${r.odCount}): <span class="duty">${rolls(r.onDuty)}</span></div>
        <div class="session-actions"><button type="button" class="btn-primary" data-do="view" aria-expanded="false">Report</button><button type="button" class="btn-secondary" data-do="copy">Copy</button><button type="button" class="btn-secondary" data-do="share">Share</button><button type="button" class="btn-secondary" data-do="edit">Change</button><button type="button" class="action-del-btn" data-do="delete">Delete</button></div>
        <div class="report" hidden></div></div>`;
    };
    $('days').innerHTML = days.length ? days.map((d) => `<div class="storage-day-card"><div class="day-header"><strong style="font-size:1.05rem">${C.showDay(d)}</strong><span style="font-size:.8rem; color:var(--text-muted)">${new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })}</span></div><div class="sessions-grid">${box(d, 'FN')}${box(d, 'AN')}</div></div>`).join('')
      : '<div class="empty-state"><span class="empty-state-icon">📅</span><p><strong>Nothing is saved for this month.</strong></p></div>';
  }
  $('month').onchange = drawDays;
  $('days').onclick = (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    const box = b.closest('[data-date]');
    const { date, s } = box.dataset;
    const r = C.getRecord(store, date, s);
    const act = b.dataset.do;
    if (act === 'copy' || act === 'share') return reportAction(act, r);
    if (act === 'edit') return loadRecord(date, s);
    if (act === 'view') {
      const view = box.querySelector('.report');
      view.textContent = C.reportText(r);
      view.hidden = !view.hidden;
      b.setAttribute('aria-expanded', !view.hidden);
      b.textContent = view.hidden ? 'Report' : 'Hide';
      return;
    }
    if (!confirm(`Delete the attendance of ${C.showDay(date)} (${s})?`)) return;
    C.removeRecord(store, date, s);
    saveStore();
    if (shown && shown.date === date && shown.session === s) hideResult();
    const m = $('month').value;
    fillMonths();
    if ([...$('month').options].some((o) => o.value === m)) $('month').value = m;
    drawDays();
    toast('Deleted.');
  };
  all('[data-export]').forEach((b) => { b.onclick = async () => {
    const list = monthRecords();
    if (!list.length) return toast('Nothing is saved for this month.');
    const register = C.registerRows(list, roster);
    await saveSheets(fileName('Attendance', $('month').value), b.dataset.export, [...(register.length ? [['Register', register]] : []), ['Sessions', C.summaryRows(list)]]);
  }; });

  // ---------- student percentage ----------
  function fillRange() {
    const list = C.records(store);
    const today = C.isoDay(new Date());
    $('to').max = $('from').max = today;
    if (!$('from').value || $('from').dataset.user !== user.id) {
      $('from').value = list.length ? list[0].date : today;
      $('to').value = today;
      $('from').dataset.user = user.id;
      $('limit').value = user.limit || 75;
      $('only-low').checked = false;
    }
  }
  function stats() {
    const limit = Math.min(99, Math.max(1, Number($('limit').value) || 75));
    const list = C.records(store, $('from').value || undefined, $('to').value || undefined);
    const students = C.studentStats(list, roster);
    return { limit, list, students, low: students.filter((s) => s.percent !== null && s.percent < limit) };
  }
  function drawStats() {
    const { limit, list, students, low } = stats();
    const rows = $('only-low').checked ? low : students;
    $('stats-line').textContent = !students.length ? 'The student list is empty.' : !list.length ? 'Nothing is saved between these dates.'
      : `${nice(list.length, 'session')} saved. ${low.length ? `${nice(low.length, 'student')} below ${limit}%.` : `No student is below ${limit}%.`}`;
    $('stats-table').tBodies[0].innerHTML = list.length ? rows.map((s) => `<tr class="${low.includes(s) ? 'low' : ''}"><td>${esc(s.roll)}</td><td><button type="button" class="name-btn" data-who="${esc(s.roll)}" aria-expanded="false">${esc(s.name)}</button></td><td class="num">${s.present + s.onDuty}/${s.sessions}</td><td class="num hide-phone">${s.onDuty}</td><td class="num hide-phone">${s.absent}</td><td class="num"><b class="${low.includes(s) ? 'absent' : 'present'}">${s.percent === null ? '-' : `${s.percent}%`}</b></td></tr>`).join('') : '';
  }
  ['from', 'to', 'only-low'].forEach((id) => { $(id).onchange = drawStats; });
  $('limit').oninput = () => { drawStats(); user.limit = stats().limit; saveUser(); };
  $('stats-table').onclick = (e) => {
    const b = e.target.closest('[data-who]');
    if (!b) return;
    const row = b.closest('tr');
    if (row.nextSibling?.className === 'detail') { row.nextSibling.remove(); b.setAttribute('aria-expanded', false); return; }
    const { students, limit } = stats();
    const s = students.find((x) => x.roll === b.dataset.who);
    const need = C.sessionsNeeded(s, limit);
    const tr = document.createElement('tr');
    tr.className = 'detail';
    tr.innerHTML = `<td colspan="6">${s.absent ? `Absent on: ${esc(s.absentOn.join(', '))}` : 'Never absent between these dates.'}${need ? `<br>Must attend the next ${nice(need, 'session')} without a break to reach ${limit}%.` : ''}</td>`;
    row.after(tr);
    b.setAttribute('aria-expanded', true);
  };
  all('[data-stats]').forEach((b) => { b.onclick = () => {
    const { limit, list, students, low } = stats();
    if (!list.length) return toast('Nothing is saved between these dates.');
    const range = `${C.showDay($('from').value)} to ${C.showDay($('to').value)}`;
    if (b.dataset.stats === 'copy') {
      if (!low.length) return toast(`No student is below ${limit}%.`);
      return copy(`${user.classSection}\nATTENDANCE BELOW ${limit}% (${range})\n\n${low.map((s) => `${s.roll} - ${s.name}: ${s.percent}%`).join('\n')}`, 'The shortage list is copied.');
    }
    const rows = C.statRows($('only-low').checked ? low : students);
    if (!rows.length) return toast(`No student is below ${limit}%.`);
    saveSheets(fileName('Student percentage', $('from').value, $('to').value), b.dataset.stats, [['Percentage', rows]]);
  }; });

  // ---------- students ----------
  function drawRoster() {
    const q = $('search').value.trim().toLowerCase();
    const rolls = C.rollsOf(roster);
    const rows = rolls.map((r, i) => [r, i + 1]).filter(([r]) => !q || r.toLowerCase().includes(q) || roster[r].toLowerCase().includes(q));
    $('roster-body').innerHTML = rows.map(([r, i]) => `<tr><td class="hide-phone" style="color:var(--text-muted)">${i}</td><td><strong class="present">${esc(r)}</strong></td><td>${esc(roster[r])}</td><td style="text-align:center; white-space:nowrap"><button type="button" class="action-edit-btn" data-edit="${esc(r)}">Change</button><button type="button" class="action-del-btn" data-remove="${esc(r)}">Remove</button></td></tr>`).join('')
      || `<tr><td colspan="4" style="text-align:center; color:var(--text-muted); padding:24px">${rolls.length ? 'No student fits the search.' : 'No students yet.'}</td></tr>`;
  }
  $('search').oninput = drawRoster;
  const takenBy = (roll, except) => Object.keys(roster).find((r) => r !== except && r.toLowerCase() === roll.toLowerCase());
  $('add-form').onsubmit = (e) => {
    e.preventDefault();
    const roll = $('new-roll').value.trim();
    const name = $('new-name').value.trim().toUpperCase();
    if (!roll || !name) return;
    if (/[,;]/.test(roll)) return toast('A roll number cannot have a comma.');
    const taken = takenBy(roll);
    if (taken) return toast(`${taken} already belongs to ${roster[taken]}.`);
    roster[roll] = name;
    saveRoster();
    drawRoster();
    e.target.reset();
    $('new-roll').focus();
    toast(`${roll} ${name} added.`);
  };
  $('roster-body').onclick = (e) => {
    const { edit, remove } = e.target.dataset;
    if (edit) openEdit(edit);
    if (remove && confirm(`Remove ${remove} ${roster[remove]} from the list? Saved sessions keep their counts.`)) {
      delete roster[remove];
      saveRoster();
      drawRoster();
      toast('Removed.');
    }
  };
  $('clear-roster').onclick = () => {
    if (!confirm('Remove all students from the list? Saved sessions keep their counts.')) return;
    roster = {};
    saveRoster();
    drawRoster();
  };

  let editing = null;
  function openEdit(roll) {
    editing = roll;
    $('edit-roll').value = roll;
    $('edit-name').value = roster[roll];
    say('edit-msg', '');
    $('modal').style.display = 'flex';
    $('edit-name').focus();
  }
  const closeEdit = () => { $('modal').style.display = 'none'; editing = null; };
  $('edit-cancel').onclick = closeEdit;
  $('modal').onclick = (e) => { if (e.target === $('modal')) closeEdit(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && editing !== null) closeEdit(); });
  $('edit-form').onsubmit = (e) => {
    e.preventDefault();
    const roll = $('edit-roll').value.trim();
    const name = $('edit-name').value.trim().toUpperCase();
    if (!roll || !name || /[,;]/.test(roll)) return say('edit-msg', 'Enter a roll number without a comma, and the name.');
    const taken = takenBy(roll, editing);
    if (taken) return say('edit-msg', `${taken} already belongs to ${roster[taken]}.`);
    delete roster[editing];
    roster[roll] = name;
    C.renameRoll(store, editing, roll, name);
    saveRoster();
    saveStore();
    closeEdit();
    drawRoster();
    toast('Saved.');
  };

  // ---------- upload ----------
  let incoming = null;
  function cancelImport() { incoming = null; $('import-choice').hidden = true; say('roster-msg', ''); }
  async function readFile(file) {
    if (!file) return;
    cancelImport();
    try {
      let rows;
      if (/\.csv$/i.test(file.name)) rows = C.parseCSV(await file.text());
      else if (/\.xlsx?$/i.test(file.name)) {
        await needXLSX();
        const book = XLSX.read(await file.arrayBuffer());
        // The first sheet that has students
        for (const n of book.SheetNames) { rows = XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1 }); if (Object.keys(C.studentsFromRows(rows).students).length) break; }
      } else throw new Error('Choose an .xlsx, .xls or .csv file.');
      const { students, repeated } = C.studentsFromRows(rows);
      const n = Object.keys(students).length;
      if (!n) throw new Error('No students were found. The sheet needs a column "Roll No" and a column "Student Name".');
      incoming = students;
      const first = C.rollsOf(students).slice(0, 3).map((r) => `${r} ${students[r]}`).join('\n');
      const note = repeated.length ? `\nThese roll numbers are in the file twice, the first one is used: ${repeated.join(', ')}` : '';
      if (Object.keys(roster).length) {
        say('roster-msg', `${nice(n, 'student')} found in ${file.name}:\n${first}${n > 3 ? '\n…' : ''}${note}`);
        $('import-choice').hidden = false;
      } else { finishImport('replace'); if (note) say('roster-msg', note.trim()); }
    } catch (e) { say('roster-msg', e.message); }
  }
  function finishImport(how) {
    const n = Object.keys(incoming).length;
    if (how === 'replace') roster = incoming;
    else for (const [roll, name] of Object.entries(incoming)) roster[takenBy(roll) || roll] = name;
    cancelImport();
    if (saveRoster()) toast(`${nice(n, 'student')} added from the file.`);
    drawRoster();
  }
  all('[data-import]').forEach((b) => { b.onclick = () => (b.dataset.import === 'cancel' ? cancelImport() : finishImport(b.dataset.import)); });
  $('file').onchange = (e) => { readFile(e.target.files[0]); e.target.value = ''; };
  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((n) => $('drop').addEventListener(n, (e) => {
    e.preventDefault();
    $('drop').classList.toggle('dragover', n.startsWith('dragenter') || n === 'dragover');
    if (n === 'drop') readFile(e.dataTransfer.files[0]);
  }));
  all('[data-template]').forEach((b) => { b.onclick = () => saveSheets('Student_list', b.dataset.template, [['Students', [{ 'Roll No': '101', 'Student Name': 'STUDENT NAME 1' }, { 'Roll No': '102', 'Student Name': 'STUDENT NAME 2' }]]]); });

  // ---------- backup ----------
  $('backup').onclick = () => {
    const today = C.isoDay(new Date());
    download(`${fileName('Backup', today)}.json`, JSON.stringify({ app: 'attendance-portal', savedOn: today, className: user.classSection, students: roster, records: store }), 'application/json');
    write(KEYS.backup + user.id, today);
    fillProfile();
  };
  $('restore').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const b = C.readBackup(await file.text());
      const text = `${nice(Object.keys(b.students).length, 'student')} and ${nice(C.records(b.records).length, 'session')}${b.className ? ` of ${b.className}` : ''}`;
      if (!confirm(`Restore ${text}? This replaces the students and the attendance of ${user.classSection} in this browser.`)) return;
      roster = b.students;
      store = b.records;
      $('from').value = '';
      if (saveRoster() && saveStore()) toast(`Restored: ${text}.`);
      clearForm();
    } catch (err) { toast(err.message); }
  };

  // ---------- start ----------
  document.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (tab && user) show(tab.dataset.tab);
    if (e.target.closest('[data-logout]') && confirm('Log out?')) { localStorage.removeItem(KEYS.session); showAuth(); }
  });
  all('[data-auth]').forEach((b) => { b.onclick = () => authMode(b.dataset.auth); });
  // The session follows the clock while the page stays open, also over midnight
  setInterval(() => { if (!user) return; const now = C.isoDay(new Date()); if ($('att-date').max !== now) $('att-date').max = now; if (!$('attendance-view').hidden && !shown) drawPick(); }, 30000);
  // Changes in another tab of the same browser
  window.addEventListener('storage', (e) => {
    if (!user) return;
    if (e.key === KEYS.students + user.id) { roster = read(e.key, {}); drawCounts(); } else if (e.key === KEYS.records + user.id) store = read(e.key, {}); else return;
    const tab = document.querySelector('.nav-tab-btn.active');
    if (tab && editing === null && tab.dataset.tab !== 'profile') show(tab.dataset.tab);
  });

  (async () => {
    $('courses').innerHTML = C.COURSES.map((c) => `<option value="${c.name}">`).join('');
    $('shorts').innerHTML = [...new Set(C.COURSES.map((c) => c.short))].map((s) => `<option value="${s}">`).join('');
    regClass.fill({ deptName: '', year: 'II', deptShort: '', section: 'A' });
    // Accounts from the first version: the demo account goes, plain passwords become hashes
    const list = users().filter((u) => u.id !== 'demo-aiml' && u.email !== 'faculty@college.edu');
    for (const u of list) if (u.password) await setPassword(u, u.password);
    if (list.length || users().length) write(KEYS.users, list);
    const last = localStorage.getItem(KEYS.session);
    const found = last && list.find((u) => u.id === last || u.email.toLowerCase() === last.toLowerCase());
    if (found) open(found); else showAuth();
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  })();
})();
