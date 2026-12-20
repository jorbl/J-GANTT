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
  assert.strictEqual(by('summary').percent, 40);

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

test('wouldCreateCycle detects direct, indirect, and summary cycles while allowing diamond DAGs', () => {
  const tasks = [
    mk('sum', { level: 0 }),
    mk('a', { level: 1 }),
    mk('b', { level: 1, preds: [{ id: 'a', type: 'FS', lag: 0 }] }),
    mk('c', { level: 1, preds: [{ id: 'b', type: 'FS', lag: 0 }] }),
    mk('x', { level: 0, preds: [{ id: 'sum', type: 'FS', lag: 0 }] }),
  ];
  // Valid diamond/transitive link a -> c is NOT a cycle
  assert.strictEqual(JG.wouldCreateCycle(tasks, 'a', 'c'), false);
  // Direct cycle b -> a and indirect cycle c -> a
  assert.strictEqual(JG.wouldCreateCycle(tasks, 'b', 'a'), true);
  assert.strictEqual(JG.wouldCreateCycle(tasks, 'c', 'a'), true);
  // Summary hierarchy cycle: x depends on sum, sum rolls up a, so x -> a would cycle
  assert.strictEqual(JG.wouldCreateCycle(tasks, 'x', 'a'), true);
  // Ancestor summary as predecessor of its child: sum -> a would cycle
  assert.strictEqual(JG.wouldCreateCycle(tasks, 'sum', 'a'), true);
});

test('0-day milestones in FS chains consume 0 working days and preserve critical path', () => {
  const tasks = [
    mk('a', { dur: 5 }),                                               // Mon 12-21 .. Fri 12-25
    mk('m', { dur: 0, milestone: true, preds: [{ id: 'a', type: 'FS', lag: 0 }] }), // Mon 12-28
    mk('b', { dur: 3, preds: [{ id: 'm', type: 'FS', lag: 0 }] }),     // Mon 12-28 .. Wed 12-30
    mk('c', { dur: 2, preds: [{ id: 'm', type: 'FS', lag: 1 }] }),     // Tue 12-29 .. Wed 12-30
  ];
  const d = JG.computeSchedule({ startDate: '2026-12-21', tasks });
  assert.strictEqual(tasks[0].finish, '2026-12-25');
  assert.strictEqual(tasks[1].start, '2026-12-28');
  assert.strictEqual(tasks[1].finish, '2026-12-28');
  assert.strictEqual(tasks[2].start, '2026-12-28');
  assert.strictEqual(tasks[2].finish, '2026-12-30');
  assert.strictEqual(tasks[3].start, '2026-12-29');
  assert.strictEqual(tasks[3].finish, '2026-12-30');
  assert.strictEqual(d.info.get('a').critical, true);
  assert.strictEqual(d.info.get('a').float, 0);
  assert.strictEqual(d.info.get('m').critical, true);
  assert.strictEqual(d.info.get('m').float, 0);
  assert.strictEqual(d.info.get('b').critical, true);
  assert.strictEqual(d.info.get('b').float, 0);
});

test('nested summary % complete weights by total leaf work, with milestone-only fallback', () => {
  const tasks = [
    mk('root', { level: 0 }),
    mk('sub', { level: 1 }),
    mk('t1', { level: 2, dur: 1, start: '2026-12-21', percent: 100 }),
    mk('t2', { level: 2, dur: 1, start: '2027-01-19', percent: 100 }), // 20 working days later -> sub span = 22d, work = 2d
    mk('t3', { level: 1, dur: 10, start: '2026-12-21', percent: 0 }),  // work = 10d
    mk('msRoot', { level: 0 }),
    mk('m1', { level: 1, dur: 0, milestone: true, percent: 100 }),
    mk('m2', { level: 1, dur: 0, milestone: true, percent: 0 }),
  ];
  JG.computeSchedule({ startDate: '2026-12-21', tasks });
  assert.strictEqual(tasks[1].percent, 100);
  assert.strictEqual(tasks[0].percent, 17); // 2 / (2 + 10) = 16.67% -> 17% (not span-distorted 69%)
  assert.strictEqual(tasks[5].percent, 50); // milestone-only summary averages 100% and 0%
});

test('manual successor does not corrupt predecessor float or critical path', () => {
  const tasks = [
    mk('a', { dur: 5, start: '2026-12-21' }), // 12-21 .. 12-25
    mk('man', { dur: 2, start: '2026-12-22', manual: true, preds: [{ id: 'a', type: 'FS', lag: 0 }] }),
    mk('afterMan', { dur: 10, preds: [{ id: 'man', type: 'FS', lag: 0 }] }), // 12-24 .. 01-06
  ];
  const d = JG.computeSchedule({ startDate: '2026-12-21', tasks });
  // `man` ignores `a`, so `a` has positive float to projectFinish (2027-01-06) and is NOT critical
  assert.strictEqual(d.info.get('a').critical, false);
  assert.ok(d.info.get('a').float > 0, 'expected positive float for a, got ' + d.info.get('a').float);
});

test('stale start constraint is cleared when task has no predecessors or is manual', () => {
  const tasks = [
    mk('a', { dur: 3, start: '2026-12-28', preds: [], constraint: '2026-12-28' }),
    mk('b', { dur: 2, start: '2026-12-22', manual: true, preds: [{ id: 'a', type: 'FS', lag: 0 }], constraint: '2026-12-30' }),
  ];
  JG.computeSchedule({ startDate: '2026-12-21', tasks });
  assert.strictEqual(tasks[0].constraint, null);
  assert.strictEqual(tasks[0].start, '2026-12-28');
  assert.strictEqual(tasks[1].constraint, null);
});

test('workdaysPerWeek reflects custom calendar workweeks', () => {
  assert.strictEqual(JG.workdaysPerWeek(JG.normalizeCalendar(null)), 5);
  assert.strictEqual(JG.workdaysPerWeek(JG.normalizeCalendar({ workweek: 'sat-thu' })), 6);
  assert.strictEqual(JG.workdaysPerWeek(JG.normalizeCalendar({ workdays: [false, true, true, true, true, false, false] })), 4);
});

test('computeWbsCodes generates hierarchical outline numbers and computeSchedule exposes them', () => {
  const tasks = [
    mk('p1', { level: 0 }),
    mk('a', { level: 1 }),
    mk('a1', { level: 2 }),
    mk('a2', { level: 2 }),
    mk('b', { level: 1 }),
    mk('p2', { level: 0 }),
    mk('c', { level: 1 }),
  ];
  const d = JG.computeSchedule({ startDate: '2026-12-21', tasks });
  assert.strictEqual(d.wbs.get('p1'), '1');
  assert.strictEqual(d.wbs.get('a'), '1.1');
  assert.strictEqual(d.wbs.get('a1'), '1.1.1');
  assert.strictEqual(d.wbs.get('a2'), '1.1.2');
  assert.strictEqual(d.wbs.get('b'), '1.2');
  assert.strictEqual(d.wbs.get('p2'), '2');
  assert.strictEqual(d.wbs.get('c'), '2.1');
});

if (process.exitCode) console.error('\nSome tests failed.'); else console.log(`\nAll ${passed} tests passed.`);
