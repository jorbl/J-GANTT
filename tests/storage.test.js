'use strict';

const assert = require('assert');
const ST = require('../storage.js');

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

function makeFakeStore() {
  const map = new Map();
  return ST.createStore({
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  });
}

test('normalizeProject migrates legacy zoom, preserves assignee, and remaps duplicate task/baseline IDs', () => {
  const raw = {
    version: 1,
    name: 'Legacy Plan',
    startDate: '2027-01-04',
    ui: { zoom: 2, columns: ['id', 'wbs', 'name', 'assignee', 'invalidCol'] },
    tasks: [
      { id: 'dup', name: 'First', dur: 3, assignee: 'Alice' },
      { id: 'dup', name: 'Second', dur: 2, preds: [{ id: 'dup', type: 'FS', lag: 1 }] },
    ],
    baseline: {
      savedAt: '2027-01-01T00:00:00.000Z',
      tasks: { dup: { start: '2027-01-04', finish: '2027-01-06', dur: 3 } },
    },
  };
  const p = ST.normalizeProject(raw);
  assert.strictEqual(p.version, 3);
  assert.strictEqual(p.ui.zoom, ST.LEGACY_ZOOM_MAP[2]);
  assert.deepStrictEqual(p.ui.columns, ['id', 'wbs', 'name', 'assignee']);
  assert.strictEqual(p.tasks[0].assignee, 'Alice');
  assert.strictEqual(p.tasks[1].assignee, '');
  assert.notStrictEqual(p.tasks[0].id, p.tasks[1].id);
  assert.strictEqual(p.tasks[1].preds[0].id, p.tasks[0].id);
  assert.ok(p.baseline && p.baseline.tasks[p.tasks[0].id]);
});

test('pushHistorySnapshot throttles automatic snapshots, deduplicates, and honors force/manual', () => {
  const st = makeFakeStore();
  const p = ST.makeSampleProject('Hist Test', '2027-01-04', st);
  const t0 = 1_700_000_000_000;

  // First snapshot always saves
  assert.strictEqual(ST.pushHistorySnapshot(p, { now: t0 }, st), true);
  assert.strictEqual(ST.loadHistory(p.id, st).length, 1);

  // Identical state does not duplicate even if forced
  assert.strictEqual(ST.pushHistorySnapshot(p, { now: t0 + 500_000, force: true }, st), false);

  // Modified within throttle interval is skipped automatically
  p.tasks[1].name = 'Updated Kickoff';
  assert.strictEqual(ST.pushHistorySnapshot(p, { now: t0 + 10_000 }, st), false);
  assert.strictEqual(ST.loadHistory(p.id, st).length, 1);

  // Manual force overrides throttle
  assert.strictEqual(ST.pushHistorySnapshot(p, { now: t0 + 15_000, force: true, manual: true }, st), true);
  let list = ST.loadHistory(p.id, st);
  assert.strictEqual(list.length, 2);
  assert.strictEqual(list[0].manual, true);

  // Automatic save after minInterval succeeds
  p.tasks[1].name = 'Updated Kickoff 2';
  assert.strictEqual(ST.pushHistorySnapshot(p, { now: t0 + 15_000 + ST.HISTORY_MIN_INTERVAL_MS + 1000 }, st), true);
  list = ST.loadHistory(p.id, st);
  assert.strictEqual(list.length, 3);
  assert.strictEqual(list[0].manual, false);
});

test('deleteProjectFromStorage removes project, index entry, lastProject, and orphaned history', () => {
  const st = makeFakeStore();
  const p = ST.makeSampleProject('To Delete', '2027-01-04', st);
  st.set(ST.STORAGE.project(p.id), JSON.stringify(p));
  st.set(ST.STORAGE.lastProject, p.id);
  st.set(ST.STORAGE.index, JSON.stringify([{ id: p.id, name: p.name, updatedAt: p.updatedAt, taskCount: p.tasks.length }]));
  ST.pushHistorySnapshot(p, { force: true }, st);

  assert.ok(st.get(ST.STORAGE.history(p.id)));
  ST.deleteProjectFromStorage(p.id, st);

  assert.strictEqual(st.get(ST.STORAGE.project(p.id)), null);
  assert.strictEqual(st.get(ST.STORAGE.history(p.id)), null);
  assert.strictEqual(st.get(ST.STORAGE.lastProject), null);
  assert.deepStrictEqual(ST.loadIndex(st), []);
});

test('makeTemplateProject builds all built-in templates with valid predecessor IDs', () => {
  for (const key of Object.keys(ST.BUILTIN_TEMPLATES)) {
    const p = ST.makeTemplateProject(key, 'T ' + key, '2027-02-01');
    const ids = new Set(p.tasks.map(t => t.id));
    assert.ok(p.tasks.length >= 5, key);
    for (const t of p.tasks) {
      for (const pr of t.preds) assert.ok(ids.has(pr.id), `${key}: invalid pred ${pr.id}`);
    }
  }
});

test('fileMeta persists remembered file metadata and cleans up on project delete', () => {
  const st = makeFakeStore();
  const p = ST.makeSampleProject('Local Proj', '2027-01-04', st);
  st.set(ST.STORAGE.project(p.id), JSON.stringify(p));
  st.set(ST.STORAGE.index, JSON.stringify([{ id: p.id, name: p.name, updatedAt: p.updatedAt, taskCount: p.tasks.length }]));

  assert.strictEqual(ST.getFileMeta(p.id, st), null);
  const saved = ST.setFileMeta(p.id, { name: 'Local_Proj.jgantt.json', savedAt: '2027-01-05T10:00:00.000Z', autoSave: true, hasHandle: true }, st);
  assert.strictEqual(saved.name, 'Local_Proj.jgantt.json');
  assert.strictEqual(saved.autoSave, true);
  assert.strictEqual(saved.hasHandle, true);

  // Patch preserves prior fields
  const patched = ST.setFileMeta(p.id, { autoSave: false }, st);
  assert.strictEqual(patched.name, 'Local_Proj.jgantt.json');
  assert.strictEqual(patched.autoSave, false);
  assert.strictEqual(ST.loadAllFileMeta(st)[p.id].name, 'Local_Proj.jgantt.json');

  // Deleting project removes fileMeta
  ST.deleteProjectFromStorage(p.id, st);
  assert.strictEqual(ST.getFileMeta(p.id, st), null);
});

(async () => {
  try {
    const fakeHandle = {
      name: 'remembered.jgantt.json',
      queryPermission: async () => 'prompt',
      requestPermission: async () => 'granted',
    };
    await ST.saveFileHandle('proj_handle_1', fakeHandle);
    const got = await ST.getFileHandle('proj_handle_1');
    assert.strictEqual(got, fakeHandle);
    assert.strictEqual(await ST.getLastFileHandle(), fakeHandle);
    assert.strictEqual(await ST.verifyHandlePermission(got, 'readwrite', false), 'prompt');
    assert.strictEqual(await ST.verifyHandlePermission(got, 'readwrite', true), 'granted');
    await ST.deleteFileHandle('proj_handle_1');
    assert.strictEqual(await ST.getFileHandle('proj_handle_1'), null);
    passed++;
    console.log('ok  - file handle cache stores, queries permissions, remembers last handle, and deletes cleanly');
  } catch (err) {
    console.error('FAIL - file handle cache');
    console.error(err.stack || err.message);
    process.exitCode = 1;
  }
  if (process.exitCode) console.error('\nSome tests failed.');
  else console.log(`\nAll ${passed} tests passed.`);
})();
