/* The rules of the attendance portal, without any page code, so that the tests can run them in Node. */
(function (root, factory) {
  if (typeof module === 'object') module.exports = factory();
  else root.Core = factory();
})(typeof self === 'undefined' ? this : self, () => {
  const COURSES = [
    ['Computer Science and Engineering', 'CSE'], ['Artificial Intelligence and Machine Learning', 'AIML'],
    ['Artificial Intelligence and Data Science', 'AIDS'], ['Information Technology', 'IT'],
    ['Electronics and Communication Engineering', 'ECE'], ['Electrical and Electronics Engineering', 'EEE'],
    ['Mechanical Engineering', 'MECH'], ['Civil Engineering', 'CIVIL'], ['Biomedical Engineering', 'BME'],
    ['Biotechnology', 'BT'], ['Chemical Engineering', 'CHEM'], ['Aerospace Engineering', 'AERO'],
    ['Automobile Engineering', 'AUTO'], ['Mechatronics Engineering', 'MCT'], ['Cyber Security', 'CS'],
    ['Computer Science and Business Systems', 'CSBS'], ['Robotics and Automation', 'RA'],
    ['Agricultural Engineering', 'AGRI'], ['Marine Engineering', 'MARINE'], ['Aeronautical Engineering', 'AERO'],
    ['Food Technology', 'FT'],
  ].map(([name, short]) => ({ name, short }));

  // Checked in this order; whole words only, so "Architecture" is not taken for IT
  const HINTS = [
    [/machine learning|\baiml\b/, 'AIML'], [/data science|\baids\b/, 'AIDS'], [/business systems|\bcsbs\b/, 'CSBS'],
    [/cyber/, 'CS'], [/computer science|\bcse\b/, 'CSE'], [/information technology|\bit\b/, 'IT'],
    [/electronics and comm|\bece\b/, 'ECE'], [/electrical|\beee\b/, 'EEE'], [/mechatronics|\bmct\b/, 'MCT'],
    [/mechanical|\bmech\b/, 'MECH'], [/\bcivil\b/, 'CIVIL'], [/bio-?medical|\bbme\b/, 'BME'], [/bio-?tech|\bbt\b/, 'BT'],
    [/chemical/, 'CHEM'], [/aerospace|aeronautical/, 'AERO'], [/automobile/, 'AUTO'], [/robotics/, 'RA'],
    [/agricultur/, 'AGRI'], [/marine/, 'MARINE'], [/food/, 'FT'],
  ];
  function guessShort(dept) {
    const text = String(dept).trim().toLowerCase();
    if (!text) return '';
    const exact = COURSES.find((c) => c.name.toLowerCase() === text || c.short.toLowerCase() === text);
    if (exact) return exact.short;
    const hint = HINTS.find(([test]) => test.test(text));
    return hint ? hint[1] : '';
  }

  const className = (year, short, section) => `${year || 'I'} ${short || 'ENGG'}${section && section !== 'None' ? ` - ${section}` : ''}`;
  function classParts(text) {
    const [left, section] = String(text || 'II CSE - A').split(/\s+-\s*/);
    const [year, ...short] = left.trim().split(/\s+/);
    return { year: year || 'II', short: short.join(' ') || 'CSE', section: section || 'None' };
  }

  // ---------- roster ----------
  const byRoll = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
  const rollsOf = (roster) => Object.keys(roster).sort(byRoll);

  /** Rows of a sheet to { roll: NAME }. Repeated rolls are reported, the first one is kept. */
  function studentsFromRows(rows) {
    const students = {};
    const repeated = [];
    const clean = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
    let rollCol = 0;
    let nameCol = 1;
    let start = 0;
    for (let r = 0; r < Math.min((rows || []).length, 15); r++) {
      const cells = Array.from(rows[r] || [], (v) => clean(v).toLowerCase());
      // Best match first, so a serial number column (S.No) is not taken as the roll number
      const find = (...tests) => {
        for (const test of tests) { const c = cells.findIndex((v) => test.test(v)); if (c !== -1) return c; }
        return -1;
      };
      const roll = find(/roll/, /\breg/, /\bid\b/, /^r\.? ?no\.?$/, /^s\.? ?no\.?$/);
      const name = find(/student.*name/, /name of the student/, /^name/, /name/, /^students?$/);
      if (roll !== -1 && name !== -1 && roll !== name) { rollCol = roll; nameCol = name; start = r + 1; break; }
    }
    for (const row of (rows || []).slice(start)) {
      if (!Array.isArray(row)) continue;
      const roll = clean(row[rollCol]);
      const name = clean(row[nameCol]).toUpperCase();
      if (!roll || !name || !/\d/.test(roll)) continue; // titles and notes have no number
      const taken = Object.keys(students).find((x) => x.toLowerCase() === roll.toLowerCase());
      if (taken) { if (students[taken] !== name) repeated.push(roll); } else students[roll] = name;
    }
    return { students, repeated };
  }

  function parseCSV(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    const body = String(text).replace(/^\ufeff/, '');
    const comma = (body.split('\n')[0].match(/;/g) || []).length > (body.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (quoted) {
        if (c === '"' && body[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === comma) { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((v) => v.trim()));
  }

  // ---------- typed roll numbers ----------
  /** Finds the students for a typed text. The last digits are enough when only one student fits. */
  function matchRolls(text, roster) {
    const all = rollsOf(roster);
    const exact = new Map(all.map((r) => [r.toLowerCase(), r]));
    const rolls = [];
    const unknown = [];
    const unclear = [];
    const add = (roll) => { if (!rolls.includes(roll)) rolls.push(roll); };
    const pieces = String(text || '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)
      .flatMap((p) => (exact.has(p.toLowerCase()) ? [p] : p.split(/\s+/)));
    for (const piece of pieces) {
      const t = piece.toLowerCase();
      if (exact.has(t)) { add(exact.get(t)); continue; }
      const tries = /^\d+$/.test(t) ? [t.padStart(3, '0'), t.padStart(2, '0'), t] : [t];
      const found = tries.map((end) => all.filter((r) => r.toLowerCase().endsWith(end)));
      const one = found.find((list) => list.length === 1);
      if (one) add(one[0]);
      else if (found.some((list) => list.length)) { if (!unclear.includes(piece)) unclear.push(piece); } else if (!unknown.includes(piece)) unknown.push(piece);
    }
    return { rolls, unknown, unclear };
  }

  // ---------- one session ----------
  const two = (n) => String(n).padStart(2, '0');
  const isoDay = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const showDay = (iso) => iso.split('-').reverse().join('/');
  /** Forenoon before 12:30, afternoon from then on */
  const sessionAt = (d) => (d.getHours() * 60 + d.getMinutes() < 750 ? 'FN' : 'AN');

  function makeRecord({ date, session, roster, absent, duty, user, now = new Date() }) {
    const [year, month, day] = date.split('-');
    const total = rollsOf(roster).length;
    const present = total - absent.length - duty.length;
    const people = (rolls) => [...rolls].sort(byRoll).map((roll) => ({ roll, name: roster[roll] }));
    return {
      date, displayDate: showDay(date), session, year, month, day,
      time: now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }),
      classSection: user.classSection || 'Class Attendance', deptName: user.deptName || '',
      totalStudents: total, presentCount: present, absCount: absent.length, odCount: duty.length,
      percentage: total ? Math.round((present / total) * 100) : 0,
      absentees: people(absent), onDuty: people(duty),
      roster: rollsOf(roster), // who was in the class on that day
      savedAt: now.toISOString(),
    };
  }

  function reportText(r) {
    const list = (people) => people.map((p) => `${p.roll} - ${p.name}\n`).join('');
    return `${r.displayDate} (${r.session})\n${r.classSection}\nTOTAL STUDENTS ON-ROLL: ${r.totalStudents}\n`
      + `TODAY'S NUMBER OF PHYSICAL PRESENT: ${r.presentCount}\nNUMBER OF STUDENTS ABSENT: ${r.absCount}\n`
      + `NUMBER OF STUDENTS WITH PERMITTED ON-DUTY: ${r.odCount}\nATTENDANCE PERCENTAGE: ${r.percentage}%\n\n`
      + `ABSENTEES (${r.absCount}) :\n${list(r.absentees)}\nON-DUTY STUDENTS (${r.odCount}) :\n${list(r.onDuty)}`.trimEnd();
  }

  // ---------- all sessions: store[year][month][day][FN or AN] ----------
  function putRecord(store, r) {
    const day = (((store[r.year] ||= {})[r.month] ||= {})[r.day] ||= {});
    const replaced = Boolean(day[r.session]);
    day[r.session] = r;
    return replaced;
  }
  function getRecord(store, date, session) {
    const [y, m, d] = date.split('-');
    return store[y]?.[m]?.[d]?.[session] || null;
  }
  function removeRecord(store, date, session) {
    const [y, m, d] = date.split('-');
    if (!getRecord(store, date, session)) return;
    delete store[y][m][d][session];
    if (!Object.keys(store[y][m][d]).length) delete store[y][m][d];
    if (!Object.keys(store[y][m]).length) delete store[y][m];
    if (!Object.keys(store[y]).length) delete store[y];
  }
  /** Records from one day to another, oldest first */
  function records(store, from = '0000-00-00', to = '9999-99-99') {
    const list = [];
    for (const y of Object.keys(store)) for (const m of Object.keys(store[y])) for (const d of Object.keys(store[y][m])) {
      const date = `${y}-${m}-${d}`;
      if (date >= from && date <= to) for (const s of ['FN', 'AN']) if (store[y][m][d][s]) list.push({ ...store[y][m][d][s], date, session: s });
    }
    return list.sort((a, b) => a.date.localeCompare(b.date) || b.session.localeCompare(a.session));
  }

  const has = (people, roll) => (people || []).some((p) => p.roll === roll);
  /** 'P', 'A', 'OD', or '' when the student was not in the class that day. Old records have no class list. */
  const markOf = (r, roll) => (has(r.absentees, roll) ? 'A' : has(r.onDuty, roll) ? 'OD' : r.roster && !r.roster.includes(roll) ? '' : 'P');

  /** Attendance of each student. On-duty counts as attended. */
  function studentStats(list, roster) {
    return rollsOf(roster).map((roll) => {
      const s = { roll, name: roster[roll], sessions: 0, present: 0, onDuty: 0, absent: 0, absentOn: [] };
      for (const r of list) {
        const mark = markOf(r, roll);
        if (!mark) continue;
        s.sessions++;
        if (mark === 'A') { s.absent++; s.absentOn.push(`${showDay(r.date)} ${r.session}`); } else if (mark === 'OD') s.onDuty++; else s.present++;
      }
      s.percent = s.sessions ? Math.round(((s.present + s.onDuty) / s.sessions) * 1000) / 10 : null;
      return s;
    });
  }
  /** Sessions in a row that a student must attend to reach the limit */
  function sessionsNeeded(s, limit) {
    if (s.percent === null || s.percent >= limit || limit >= 100) return 0;
    return Math.ceil((limit * s.sessions - 100 * (s.present + s.onDuty)) / (100 - limit));
  }

  /** Changes a roll number in every saved record too, so the history stays with the student */
  function renameRoll(store, from, to, name) {
    for (const r of Object.values(store).flatMap((y) => Object.values(y)).flatMap((m) => Object.values(m)).flatMap((d) => Object.values(d))) {
      for (const p of [...(r.absentees || []), ...(r.onDuty || [])]) if (p.roll === from) { p.roll = to; p.name = name; }
      if (r.roster) r.roster = r.roster.map((x) => (x === from ? to : x));
    }
  }

  // ---------- sheets ----------
  function summaryRows(list) {
    const people = (p) => p.map((x) => `${x.roll}-${x.name}`).join('; ');
    return list.map((r) => ({
      Date: showDay(r.date), Session: r.session, Class: r.classSection, Department: r.deptName, 'Total Roll': r.totalStudents,
      'Physical Present': r.presentCount, 'Absentees Count': r.absCount, 'Absentees List': people(r.absentees),
      'On-Duty Count': r.odCount, 'On-Duty List': people(r.onDuty), 'Attendance %': r.percentage,
    }));
  }
  /** One row for each student, one column for each session */
  function registerRows(list, roster) {
    const stats = studentStats(list, roster);
    return stats.map((s) => {
      const row = { 'Roll No': s.roll, 'Student Name': s.name };
      for (const r of list) row[`${showDay(r.date).slice(0, 5)} ${r.session}`] = markOf(r, s.roll) || '-';
      return Object.assign(row, { Sessions: s.sessions, Present: s.present, 'On-Duty': s.onDuty, Absent: s.absent, '%': s.percent ?? '' });
    });
  }
  const statRows = (stats) => stats.map((s) => ({
    'Roll No': s.roll, 'Student Name': s.name, Sessions: s.sessions, Present: s.present, 'On-Duty': s.onDuty, Absent: s.absent, 'Attendance %': s.percent ?? '', 'Absent On': s.absentOn.join('; '),
  }));
  function toCSV(rows) {
    const heads = Object.keys(rows[0] || {});
    // A cell that starts like a formula is kept as text
    const cell = (v) => `"${String(v ?? '').replace(/^(?=[=+@])/, "'").replace(/"/g, '""')}"`;
    return [heads, ...rows.map((r) => heads.map((h) => r[h]))].map((line) => line.map(cell).join(',')).join('\r\n');
  }

  /** Checks a backup file and returns its students and records */
  function readBackup(text) {
    let b;
    try { b = JSON.parse(text); } catch (e) { throw new Error('This is not a backup file of the attendance portal.'); }
    const plain = (o) => o && typeof o === 'object' && !Array.isArray(o);
    if (!plain(b) || b.app !== 'attendance-portal' || !plain(b.students) || !plain(b.records)) throw new Error('This is not a backup file of the attendance portal.');
    const students = {};
    for (const [roll, name] of Object.entries(b.students)) if (roll.trim() && typeof name === 'string') students[roll] = name;
    const store = {};
    for (const r of records(b.records)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
      const people = (list) => (Array.isArray(list) ? list : []).map((p) => ({ roll: String(p.roll), name: String(p.name) }));
      const n = (v) => Number(v) || 0;
      const [year, month, day] = r.date.split('-');
      putRecord(store, {
        date: r.date, displayDate: showDay(r.date), session: r.session, year, month, day, time: String(r.time || ''),
        classSection: String(r.classSection || ''), deptName: String(r.deptName || ''),
        totalStudents: n(r.totalStudents), presentCount: n(r.presentCount), absCount: n(r.absCount), odCount: n(r.odCount), percentage: n(r.percentage),
        absentees: people(r.absentees), onDuty: people(r.onDuty), ...(Array.isArray(r.roster) && { roster: r.roster.map(String) }), savedAt: String(r.savedAt || ''),
      });
    }
    return { students, records: store, className: String(b.className || '') };
  }

  return { COURSES, guessShort, className, classParts, byRoll, rollsOf, studentsFromRows, parseCSV, matchRolls, isoDay, showDay, sessionAt, makeRecord, reportText, putRecord, getRecord, removeRecord, records, markOf, studentStats, sessionsNeeded, renameRoll, summaryRows, registerRows, statRows, toCSV, readBackup };
});
