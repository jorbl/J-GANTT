'use strict';

const assert = require('assert');
const JG = require('../scheduler.js');
const CSV = require('../csv.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('ok  -', name);
  } catch (err) {
    console.error('FAIL -', name);
    console.error(err.stack || err.message);
    process.exitCode = 1;
  }
}

test('csvEscape quotes commas, quotes, tabs, and newlines', () => {
  assert.strictEqual(CSV.csvEscape('plain'), 'plain');
  assert.strictEqual(CSV.csvEscape('a, b'), '"a, b"');
  assert.strictEqual(CSV.csvEscape('say "hi"'), '"say ""hi"""');
  assert.strictEqual(CSV.csvEscape('line1\nline2'), '"line1\nline2"');
  assert.strictEqual(CSV.csvEscape('a\tb'), '"a\tb"');
});

test('parseDelimitedText handles CSV quotes, embedded newlines, BOM, and TSV detection', () => {
  const csv = '\uFEFFDescription,Duration,Notes\r\n"Task, A",5,"Line 1\n""quoted"""\r\nTask B,3,plain\r\n';
  const r1 = CSV.parseDelimitedText(csv);
  assert.deepStrictEqual(r1.headers, ['Description', 'Duration', 'Notes']);
  assert.strictEqual(r1.rows.length, 2);
  assert.strictEqual(r1.rows[0][0], 'Task, A');
  assert.strictEqual(r1.rows[0][2], 'Line 1\n"quoted"');

  const tsv = 'Description\tDuration\tAssignee\nTask 1\t2\tAlice\nTask 2\t4\tBob';
  const r2 = CSV.parseDelimitedText(tsv);
  assert.deepStrictEqual(r2.headers, ['Description', 'Duration', 'Assignee']);
  assert.strictEqual(r2.rows[1][2], 'Bob');
});

test('mapCsvHeader recognizes standard, WBS, and assignee aliases', () => {
  assert.strictEqual(CSV.mapCsvHeader('Task Name'), 'name');
  assert.strictEqual(CSV.mapCsvHeader('WBS Code'), 'wbs');
  assert.strictEqual(CSV.mapCsvHeader('Assigned To'), 'assignee');
  assert.strictEqual(CSV.mapCsvHeader('Owner'), 'assignee');
  assert.strictEqual(CSV.mapCsvHeader('Resource'), 'assignee');
  assert.strictEqual(CSV.mapCsvHeader('% Complete'), 'prog');
  assert.strictEqual(CSV.mapCsvHeader('Act Start'), 'actualStart');
});

test('parseFlexibleDate respects locale, US, EU, and unambiguous DD/MM fallback', () => {
  assert.strictEqual(JG.strFromDay(CSV.parseFlexibleDate('2027-03-15', 'iso')), '2027-03-15');
  assert.strictEqual(JG.strFromDay(CSV.parseFlexibleDate('03/15/2027', 'us')), '2027-03-15');
  assert.strictEqual(JG.strFromDay(CSV.parseFlexibleDate('15/03/2027', 'eu')), '2027-03-15');
  assert.strictEqual(JG.strFromDay(CSV.parseFlexibleDate('25/04/2027', 'locale')), '2027-04-25');
});

test('parseDurationString honors custom workweeks', () => {
  const cal5 = JG.normalizeCalendar(null);
  const cal6 = JG.normalizeCalendar({ workweek: 'sat-thu' });
  assert.strictEqual(CSV.parseDurationString('2w', 'd', cal5), 10);
  assert.strictEqual(CSV.parseDurationString('2w', 'd', cal6), 12);
  assert.strictEqual(CSV.parseDurationString('1m', 'd', cal6), 24);
  assert.strictEqual(CSV.parseDurationString('3.5', 'd', cal5), 4);
});

test('parseImportTasks imports WBS outline levels, assignees, diamond DAGs, and rejects cycles', () => {
  const tsv = [
    'WBS\tDescription\tDuration\tStart\tPredecessors\tAssignee\tColor',
    '1\tPhase 1\t1\t2027-01-04\t\tLead\tblue',
    '1.1\tTask A\t4\t2027-01-04\t\tAlice\temerald',
    '1.2\tTask B\t3\t\t2FS+1\tBob\t',
    '1.3\tTask C\t2\t\t2SS\tCarol\t',
    '1.4\tMerge\t0\t\t3FS, 4FS\tAlice\t',
  ].join('\n');
  const res = CSV.parseImportTasks(tsv, { projectStartDate: '2027-01-04' });
  assert.ok(!res.error, res.error);
  assert.strictEqual(res.tasks.length, 5);
  assert.strictEqual(res.tasks[0].level, 0);
  assert.strictEqual(res.tasks[1].level, 1);
  assert.strictEqual(res.tasks[1].assignee, 'Alice');
  assert.strictEqual(res.tasks[1].color, 'emerald');
  assert.strictEqual(res.tasks[2].preds.length, 1);
  assert.strictEqual(res.tasks[2].preds[0].lag, 1);
  assert.strictEqual(res.tasks[4].milestone, true);
  assert.strictEqual(res.tasks[4].preds.length, 2); // diamond DAG allowed

  // Direct cycle must be rejected
  const cycCsv = 'Description,Duration,Predecessors\nA,2,2\nB,2,1';
  const cycRes = CSV.parseImportTasks(cycCsv, { projectStartDate: '2027-01-04' });
  assert.strictEqual(cycRes.tasks[0].preds.length, 1);
  assert.strictEqual(cycRes.tasks[1].preds.length, 0); // cycle back-edge skipped
});

if (process.exitCode) console.error('\nSome tests failed.');
else console.log(`\nAll ${passed} tests passed.`);
