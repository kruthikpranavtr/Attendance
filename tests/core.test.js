const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../docs/core.js');

const roster = { 714023148001: 'ASHA', 714023148002: 'BALA', 714023148012: 'CHITRA', 714023148112: 'DEEPAK' };
const user = { classSection: 'II AIML - A', deptName: 'AIML' };
const rec = (date, session, absent, duty = [], r = roster) => C.makeRecord({ date, session, roster: r, absent, duty, user });

test('department names give the right short form', () => {
  for (const [name, short] of [['Computer Science and Engineering', 'CSE'], ['cse', 'CSE'], ['CSE (AIML)', 'AIML'], ['B.Tech Information Technology', 'IT'],
    ['Computer Science and Business Systems', 'CSBS'], ['CSE (Cyber Security)', 'CS'], ['Mechatronics', 'MCT'], ['Architecture', ''], ['Commerce with literature', '']]) assert.equal(C.guessShort(name), short, name);
});

test('class names go both ways', () => {
  assert.equal(C.className('III', 'ECE', 'B'), 'III ECE - B');
  assert.equal(C.className('I', 'IT', 'None'), 'I IT');
  assert.deepEqual(C.classParts('III ECE - B'), { year: 'III', short: 'ECE', section: 'B' });
  assert.deepEqual(C.classParts('I IT'), { year: 'I', short: 'IT', section: 'None' });
});

test('a sheet with a title, a serial column and a repeated roll is read correctly', () => {
  const { students, repeated } = C.studentsFromRows([['Sri Shakthi Institute'], [], ['S.No', 'Register No', 'Name of the Student'], [1, 714023148001, 'Asha  K'], [2, 714023148002, 'Bala'], [3, 714023148002, 'Other'], ['', '', ''], ['Total', '', '2']]);
  assert.deepEqual(students, { 714023148001: 'ASHA K', 714023148002: 'BALA' });
  assert.deepEqual(repeated, ['714023148002']);
  assert.deepEqual(C.studentsFromRows([['101', 'ravi']]).students, { 101: 'RAVI' });
  assert.deepEqual(C.studentsFromRows([]).students, {});
});

test('CSV with quotes, semicolons and a BOM', () => {
  assert.deepEqual(C.parseCSV('\ufeffRoll,Name\r\n1,"K, ""Raj"""\r\n\r\n2,Mani'), [['Roll', 'Name'], ['1', 'K, "Raj"'], ['2', 'Mani']]);
  assert.deepEqual(C.parseCSV('Roll;Name\n1;A'), [['Roll', 'Name'], ['1', 'A']]);
});

test('typed roll numbers: full, last digits, repeats and mistakes', () => {
  assert.deepEqual(C.matchRolls('714023148001, 1, 2', roster).rolls, ['714023148001', '714023148002']);
  assert.deepEqual(C.matchRolls('12 112', roster).rolls, ['714023148012', '714023148112']);
  assert.deepEqual(C.matchRolls('9, 01', roster), { rolls: ['714023148001'], unknown: ['9'], unclear: [] });
  assert.deepEqual(C.matchRolls('5', { A15: 'X', B15: 'Y' }).unclear, ['5']);
  assert.deepEqual(C.matchRolls('21cs1', { '21CS1': 'X' }).rolls, ['21CS1']);
  assert.deepEqual(C.matchRolls('21 CS 1', { '21 CS 1': 'X' }).rolls, ['21 CS 1']);
});

test('one session: counts, percentage and report', () => {
  const r = rec('2026-09-11', 'FN', ['714023148002'], ['714023148001']);
  assert.deepEqual([r.totalStudents, r.presentCount, r.absCount, r.odCount, r.percentage], [4, 2, 1, 1, 50]);
  assert.match(C.reportText(r), /^11\/09\/2026 \(FN\)\nII AIML - A\nTOTAL STUDENTS ON-ROLL: 4\n/);
  assert.match(C.reportText(r), /ABSENTEES \(1\) :\n714023148002 - BALA\n\nON-DUTY STUDENTS \(1\) :\n714023148001 - ASHA$/);
});

test('session of the day changes at 12:30', () => {
  assert.equal(C.sessionAt(new Date(2026, 0, 1, 12, 29)), 'FN');
  assert.equal(C.sessionAt(new Date(2026, 0, 1, 12, 30)), 'AN');
});

test('saving the same session again replaces it, the other session stays', () => {
  const store = {};
  assert.equal(C.putRecord(store, rec('2026-09-11', 'FN', ['714023148002'])), false);
  C.putRecord(store, rec('2026-09-11', 'AN', []));
  assert.equal(C.putRecord(store, rec('2026-09-11', 'FN', [])), true);
  assert.equal(C.records(store).length, 2);
  assert.deepEqual(C.records(store).map((r) => r.session), ['FN', 'AN']);
  C.removeRecord(store, '2026-09-11', 'FN');
  C.removeRecord(store, '2026-09-11', 'AN');
  assert.deepEqual(store, {});
});

test('student percentages: on-duty counts, students who joined later are not marked present before', () => {
  const store = {};
  const { 714023148112: late, ...before } = roster;
  C.putRecord(store, rec('2026-09-10', 'FN', ['714023148001'], [], before));
  C.putRecord(store, rec('2026-09-11', 'FN', ['714023148001'], ['714023148002']));
  C.putRecord(store, rec('2026-09-11', 'AN', []));
  const [asha, bala, , deepak] = C.studentStats(C.records(store), roster);
  assert.deepEqual([asha.sessions, asha.absent, asha.percent], [3, 2, 33.3]);
  assert.deepEqual(asha.absentOn, ['10/09/2026 FN', '11/09/2026 FN']);
  assert.deepEqual([bala.onDuty, bala.percent], [1, 100]);
  assert.deepEqual([deepak.name, deepak.sessions, deepak.percent], [late, 2, 100]);
  assert.equal(C.records(store, '2026-09-11', '2026-09-30').length, 2);
  // 1 of 3 attended: five more give 6 of 8 = 75%
  assert.equal(C.sessionsNeeded(asha, 75), 5);
  assert.equal(C.sessionsNeeded(bala, 75), 0);
});

test('records from the older version (no class list) still count', () => {
  const old = rec('2026-09-10', 'FN', ['714023148001']);
  delete old.roster;
  const store = {};
  C.putRecord(store, old);
  assert.deepEqual(C.studentStats(C.records(store), roster).map((s) => s.percent), [0, 100, 100, 100]);
});

test('a changed roll number keeps its history', () => {
  const store = {};
  C.putRecord(store, rec('2026-09-10', 'FN', ['714023148001']));
  C.renameRoll(store, '714023148001', '999', 'ASHA K');
  const r = C.getRecord(store, '2026-09-10', 'FN');
  assert.deepEqual(r.absentees, [{ roll: '999', name: 'ASHA K' }]);
  assert.ok(r.roster.includes('999') && !r.roster.includes('714023148001'));
});

test('sheets', () => {
  const store = {};
  C.putRecord(store, rec('2026-09-10', 'FN', ['714023148001'], ['714023148002']));
  const [asha, bala, chitra] = C.registerRows(C.records(store), roster);
  assert.deepEqual([asha['10/09 FN'], bala['10/09 FN'], chitra['10/09 FN']], ['A', 'OD', 'P']);
  assert.equal(C.summaryRows(C.records(store))[0]['Absentees List'], '714023148001-ASHA');
  assert.equal(C.toCSV([{ a: '=1+1', b: 'x "y"' }]), '"a","b"\r\n"\'=1+1","x ""y"""');
});

test('backup: good file comes back the same, other files are refused', () => {
  const store = {};
  C.putRecord(store, rec('2026-09-10', 'FN', ['714023148001'], ['714023148002']));
  const text = JSON.stringify({ app: 'attendance-portal', className: 'II AIML - A', students: roster, records: store });
  const back = C.readBackup(text);
  assert.deepEqual(back.records, store);
  assert.deepEqual(back.students, roster);
  for (const bad of ['', '[]', '{}', '{"app":"attendance-portal"}', '{"app":"x","students":{},"records":{}}']) assert.throws(() => C.readBackup(bad), /not a backup file/);
});
