/* Run with: node tests/scheduler.test.js */
'use strict';
const assert = require('assert');
const JG = require('../scheduler.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok  - ' + name); }
  catch (e) { console.error('FAIL - ' + name + '\n' + (e && e.stack || e)); process.exitCode = 1; }
}

function mk(id, extra) {
  return Object.assign({
    id, name: id, dur: 1, level: 0, start: '2026-12-21', finish: '2026-12-21',
    percent: 0, preds: [], manual: false, milestone: false, constraint: null, notes: '', collapsed: false,
  }, extra || {});
}

test('date parsing / formatting', () => {
  assert.strictEqual(JG.dayFromStr('2026-12-21'), 20808);
  assert.strictEqual(JG.strFromDay(20808), '2026-12-21');
  assert.strictEqual(JG.dayFromStr('2026-02-31'), null);
  assert.strictEqual(JG.dayFromStr('nope'), null);
  assert.strictEqual(JG.dow(JG.dayFromStr('2026-12-21')), 1); // Monday
});

test('working day arithmetic', () => {
  const mon = JG.dayFromStr('2026-12-21');
  const fri = JG.dayFromStr('2026-12-25');
  const mon2 = JG.dayFromStr('2026-12-28');
  assert.strictEqual(JG.shiftWorkdays(fri, 1), mon2);
  assert.strictEqual(JG.shiftWorkdays(mon, 4), fri);
  assert.strictEqual(JG.shiftWorkdays(mon2, -1), fri);
  assert.strictEqual(JG.shiftWorkdays(JG.dayFromStr('2026-12-26'), 0), mon2); // Sat -> Mon
  assert.strictEqual(JG.workdaysInclusive(mon, fri), 5);
  assert.strictEqual(JG.workdaysInclusive(fri, mon2), 2);
  assert.strictEqual(JG.workdayDiff(JG.dayFromStr('2027-01-06'), JG.dayFromStr('2027-01-29')), 17);
});

test('sample project scheduling (FS / SS / milestone / rollup / critical path)', () => {
  const tasks = [
    mk('summary', { level: 0 }),
    mk('kick', { level: 1, dur: 1, percent: 100 }),
    mk('req', { level: 1, dur: 5, percent: 100, preds: [{ id: 'kick', type: 'FS', lag: 0 }] }),
    mk('design', { level: 1, dur: 8, percent: 60, preds: [{ id: 'req', type: 'FS', lag: 0 }] }),
    mk('content', { level: 1, dur: 5, percent: 35, preds: [{ id: 'design', type: 'SS', lag: 2 }] }),
    mk('dev', { level: 1, dur: 10, percent: 10, preds: [{ id: 'design', type: 'FS', lag: 0 }] }),
    mk('qa', { level: 1, dur: 5, percent: 0, preds: [{ id: 'dev', type: 'FS', lag: 0 }] }),
    mk('launch', { level: 1, dur: 0, milestone: true, preds: [{ id: 'qa', type: 'FS', lag: 0 }] }),
  ];
  const proj = { startDate: '2026-12-21', tasks };
  const d = JG.computeSchedule(proj);
  const by = id => tasks.find(t => t.id === id);

  assert.strictEqual(by('kick').start, '2026-12-21');
  assert.strictEqual(by('req').start, '2026-12-22');
  assert.strictEqual(by('req').finish, '2026-12-28');
  assert.strictEqual(by('design').start, '2026-12-29');
  assert.strictEqual(by('design').finish, '2027-01-07');
  assert.strictEqual(by('content').start, '2026-12-31');
  assert.strictEqual(by('content').finish, '2027-01-06');
  assert.strictEqual(by('dev').start, '2027-01-08');
  assert.strictEqual(by('dev').finish, '2027-01-21');
  assert.strictEqual(by('qa').start, '2027-01-22');
  assert.strictEqual(by('qa').finish, '2027-01-28');
  assert.strictEqual(by('launch').start, '2027-01-29');
  assert.strictEqual(by('launch').finish, '2027-01-29');

  assert.strictEqual(by('summary').start, '2026-12-21');
  assert.strictEqual(by('summary').finish, '2027-01-29');
  assert.strictEqual(by('summary').percent, 39);

  assert.strictEqual(d.info.get('kick').critical, true);
  assert.strictEqual(d.info.get('req').critical, true);
  assert.strictEqual(d.info.get('design').critical, true);
  assert.strictEqual(d.info.get('dev').critical, true);
  assert.strictEqual(d.info.get('qa').critical, true);
  assert.strictEqual(d.info.get('launch').critical, true);
  assert.strictEqual(d.info.get('content').critical, false);
  assert.strictEqual(d.info.get('content').float, 17);
  assert.strictEqual(d.info.get('summary').critical, true);
  assert.strictEqual(d.info.get('summary').float, 0);
});

test('FS lag positive and negative (lead)', () => {
  const tasks = [
    mk('a', { dur: 5 }),
    mk('b', { dur: 1, preds: [{ id: 'a', type: 'FS', lag: 2 }] }),
    mk('c', { dur: 1, preds: [{ id: 'a', type: 'FS', lag: -1 }] }),
  ];
  JG.computeSchedule({ startDate: '2026-12-21', tasks });
  assert.strictEqual(tasks[0].finish, '2026-12-25');
  assert.strictEqual(tasks[1].start, '2026-12-30'); // Mon 28 (1), Tue 29 (2), Wed 30
  assert.strictEqual(tasks[2].start, '2026-12-25');
});

test('FF / SF / SS dependency types', () => {
  const tasks = [
    mk('a', { dur: 5 }),                                                       // 12-21 .. 12-25
    mk('ss', { dur: 2, preds: [{ id: 'a', type: 'SS', lag: 2 }] }),             // 12-23 .. 12-24
    mk('ff', { dur: 3, start: '2026-12-21', preds: [{ id: 'a', type: 'FF', lag: 0 }] }), // ends 12-25 => 12-23..12-25
    mk('sf', { dur: 2, preds: [{ id: 'a', type: 'SF', lag: 0 }] }),             // ends 12-21 => 12-18..12-21
  ];
  JG.computeSchedule({ startDate: '2026-12-21', tasks });
  assert.strictEqual(tasks[1].start, '2026-12-23');
  assert.strictEqual(tasks[1].finish, '2026-12-24');
  assert.strictEqual(tasks[2].finish, '2026-12-25');
  assert.strictEqual(tasks[2].start, '2026-12-23');
  assert.strictEqual(tasks[3].finish, '2026-12-21');
  assert.strictEqual(tasks[3].start, '2026-12-18');
});

test('manual scheduling ignores predecessors; auto with constraint uses start-no-earlier-than', () => {
  const tasks = [
    mk('a', { dur: 5 }),
    mk('manual', { dur: 2, start: '2026-12-22', manual: true, preds: [{ id: 'a', type: 'FS', lag: 0 }] }),
    mk('auto', { dur: 2, preds: [{ id: 'a', type: 'FS', lag: 0 }], constraint: '2026-12-30' }),
  ];
  const d = JG.computeSchedule({ startDate: '2026-12-21', tasks });
  assert.strictEqual(tasks[1].start, '2026-12-22'); // manual keeps its start
  assert.strictEqual(tasks[1].finish, '2026-12-23');
  assert.strictEqual(tasks[2].start, '2026-12-30'); // pushed by constraint
  assert.strictEqual(d.info.get('manual').critical, false);
});

test('summary tasks roll up nested children and cannot carry predecessors', () => {
  const tasks = [
    mk('p', { level: 0 }),
    mk('s', { level: 1 }),
    mk('a', { level: 2, dur: 2, start: '2026-12-21' }),
    mk('b', { level: 2, dur: 3, start: '2026-12-23' }),
    mk('c', { level: 1, dur: 1, start: '2026-12-21', preds: [{ id: 's', type: 'FS', lag: 0 }] }),
  ];
  const d = JG.computeSchedule({ startDate: '2026-12-21', tasks });
  assert.strictEqual(tasks[1].start, '2026-12-21');
  assert.strictEqual(tasks[1].finish, '2026-12-25');
  assert.strictEqual(tasks[0].finish, '2026-12-28'); // c starts after summary s finishes
  assert.strictEqual(tasks[2].start, '2026-12-21');
  assert.strictEqual(tasks[3].start, '2026-12-23');
  assert.strictEqual(tasks[4].start, '2026-12-28');
});

test('dependency cycle is detected and does not hang', () => {
  const tasks = [
    mk('a', { preds: [{ id: 'b', type: 'FS', lag: 0 }] }),
    mk('b', { preds: [{ id: 'a', type: 'FS', lag: 0 }] }),
    mk('c', { preds: [{ id: 'b', type: 'FS', lag: 0 }], dur: 2 }),
  ];
  const d = JG.computeSchedule({ startDate: '2026-12-21', tasks });
  assert.strictEqual(d.info.get('a').cyclic, true);
  assert.strictEqual(d.info.get('b').cyclic, true);
  assert.strictEqual(d.info.get('c').cyclic, false);
  assert.strictEqual(tasks[2].start, '2026-12-21');
});

if (process.exitCode) console.error('\nSome tests failed.'); else console.log(`\nAll ${passed} tests passed.`);
