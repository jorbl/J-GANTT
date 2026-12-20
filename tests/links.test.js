'use strict';

const assert = require('assert');
const EXP = require('../export.js');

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

const ROW_H = 36;
const BAR_HALF_H = 8; // bars are 16px tall centered on bar.y

function bar(row, left, right) {
  return { row, y: row * ROW_H + ROW_H / 2, left, right };
}

/**
 * Checks whether any orthogonal segment in `pts` enters the interior of `rect`
 * [left, right] x [y - BAR_HALF_H, y + BAR_HALF_H].
 * Endpoints touching the outer edge of source/target bars (e.g. x === a.right) are allowed.
 */
function segmentCrossesBar(p0, p1, b) {
  const eps = 0.05;
  const top = b.y - BAR_HALF_H;
  const bot = b.y + BAR_HALF_H;
  const minX = Math.min(p0.x, p1.x);
  const maxX = Math.max(p0.x, p1.x);
  const minY = Math.min(p0.y, p1.y);
  const maxY = Math.max(p0.y, p1.y);

  if (Math.abs(p0.y - p1.y) < eps) {
    // Horizontal segment at y = p0.y
    const y = p0.y;
    if (y <= top + eps || y >= bot - eps) return false;
    return maxX > b.left + eps && minX < b.right - eps;
  }
  if (Math.abs(p0.x - p1.x) < eps) {
    // Vertical segment at x = p0.x
    const x = p0.x;
    if (x <= b.left + eps || x >= b.right - eps) return false;
    return maxY > top + eps && minY < bot - eps;
  }
  throw new Error(`Non-orthogonal segment: (${p0.x},${p0.y}) -> (${p1.x},${p1.y})`);
}

function assertNoBarCrossings(geo, allBars, context) {
  assert.ok(Array.isArray(geo.points) && geo.points.length >= 2, `${context}: missing points`);
  for (let i = 0; i < geo.points.length - 1; i++) {
    const p0 = geo.points[i], p1 = geo.points[i + 1];
    for (const b of allBars) {
      assert.strictEqual(
        segmentCrossesBar(p0, p1, b),
        false,
        `${context}: segment (${p0.x},${p0.y})->(${p1.x},${p1.y}) crossed bar row=${b.row} [${b.left},${b.right}] y=${b.y}`
      );
    }
  }
}

test('adjacent FS link routes through inter-row gutter without crossing bars and ends with modern dot', () => {
  const a = bar(0, 100, 200);
  const b = bar(1, 200, 320);
  const all = [a, b];
  const geo = EXP.linkGeometry(a, b, 'FS', { rowH: ROW_H, obstacles: all });
  assertNoBarCrossings(geo, all, 'adjacent FS');
  assert.ok(geo.dotX < b.left, `dotX (${geo.dotX}) should sit just outside b.left (${b.left})`);
  assert.strictEqual(geo.dotY, b.y);
  const d = EXP.linkPathD(geo);
  assert.ok(/ Q /.test(d), 'path should have rounded Q corners: ' + d);
  assert.ok(!/ C /.test(d), 'path should not use old cubic Bezier C: ' + d);
  assert.strictEqual(EXP.linkChevron, undefined, 'chevron helper should be removed');
});

test('spaced FS link uses clean Z-route without crossing bars', () => {
  const a = bar(0, 100, 180);
  const b = bar(1, 260, 360);
  const all = [a, b];
  const geo = EXP.linkGeometry(a, b, 'FS', { rowH: ROW_H, obstacles: all });
  assertNoBarCrossings(geo, all, 'spaced FS');
  assert.strictEqual(geo.points.length, 4);
});

test('non-adjacent FS link routes cleanly around blocking intermediate bars', () => {
  const a = bar(0, 100, 220);
  const blocker1 = bar(1, 120, 280); // blocks both exitX (232) and entryX (208)
  const blocker2 = bar(2, 180, 260);
  const b = bar(3, 220, 340);
  const all = [a, blocker1, blocker2, b];
  const geo = EXP.linkGeometry(a, b, 'FS', { rowH: ROW_H, obstacles: all });
  assertNoBarCrossings(geo, all, 'non-adjacent FS with blockers');
});

test('backward FS link (negative lag / lead) avoids source, target, and intermediate bars', () => {
  const a = bar(0, 200, 360);
  const mid1 = bar(1, 150, 320);
  const mid2 = bar(2, 120, 400);
  const b = bar(3, 180, 280);
  const all = [a, mid1, mid2, b];
  const geo = EXP.linkGeometry(a, b, 'FS', { rowH: ROW_H, obstacles: all });
  assertNoBarCrossings(geo, all, 'backward FS with blockers');
});

test('SS, FF, and SF links avoid protruding intermediate bars and place dot on correct side', () => {
  const a = bar(0, 200, 320);
  const wideMid = bar(1, 80, 460);
  const b = bar(2, 220, 340);
  const all = [a, wideMid, b];

  const ss = EXP.linkGeometry(a, b, 'SS', { rowH: ROW_H, obstacles: all });
  assertNoBarCrossings(ss, all, 'SS with wide blocker');
  assert.ok(ss.dotX < b.left);

  const ff = EXP.linkGeometry(a, b, 'FF', { rowH: ROW_H, obstacles: all });
  assertNoBarCrossings(ff, all, 'FF with wide blocker');
  assert.ok(ff.dotX > b.right);

  const sf = EXP.linkGeometry(a, b, 'SF', { rowH: ROW_H, obstacles: all });
  assertNoBarCrossings(sf, all, 'SF with wide blocker');
  assert.ok(sf.dotX > b.right);
});

test('upward dependency links (target above source) avoid intermediate bars', () => {
  const a = bar(4, 160, 260);
  const b1 = bar(3, 100, 300);
  const b2 = bar(2, 140, 340);
  const b3 = bar(1, 120, 280);
  const target = bar(0, 260, 380);
  const all = [target, b3, b2, b1, a];

  for (const type of ['FS', 'SS', 'FF', 'SF']) {
    const geo = EXP.linkGeometry(a, target, type, { rowH: ROW_H, obstacles: all });
    assertNoBarCrossings(geo, all, `upward ${type}`);
  }
});

test('dense random Gantt schedules produce zero bar crossings across all dependency types', () => {
  // Deterministic PRNG for reproducible exhaustive verification
  let seed = 42;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
  const types = ['FS', 'SS', 'FF', 'SF'];
  for (let trial = 0; trial < 25; trial++) {
    const bars = [];
    for (let r = 0; r < 10; r++) {
      const left = Math.round(rand() * 400);
      const width = 20 + Math.round(rand() * 200);
      bars.push(bar(r, left, left + width));
    }
    for (let i = 0; i < bars.length; i++) {
      for (let j = 0; j < bars.length; j++) {
        if (i === j) continue;
        const type = types[(i + j + trial) % types.length];
        const geo = EXP.linkGeometry(bars[i], bars[j], type, { rowH: ROW_H, obstacles: bars });
        assertNoBarCrossings(geo, bars, `trial=${trial} ${i}->${j} ${type}`);
      }
    }
  }
});

if (process.exitCode) console.error('\nSome tests failed.');
else console.log(`\nAll ${passed} tests passed.`);
