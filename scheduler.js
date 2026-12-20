/*
 * J-GANTT scheduling engine (pure logic, no DOM).
 * Working days default to Monday–Friday (configurable calendar + holidays). Dates are represented as integer "day numbers"
 * (days since 1970-01-01 UTC) internally to avoid DST / timezone bugs.
 */
(function (root) {
  'use strict';

  const DAY_MS = 86400000;
  const DEFAULT_WORKDAYS = [false, true, true, true, true, true, false]; // Sun..Sat

  function clampNum(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function pad2(n) { return String(n).padStart(2, '0'); }

  // ---------- date helpers ----------

  function dayFromStr(s) {
    if (typeof s !== 'string') return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s.trim());
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const day = Math.floor(Date.UTC(y, mo - 1, d) / DAY_MS);
    const chk = new Date(day * DAY_MS);
    if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d) return null;
    return day;
  }

  function strFromDay(n) {
    const d = new Date(Math.round(n) * DAY_MS);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }

  function todayDay() {
    const now = new Date();
    return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS);
  }

  function dow(n) { return new Date(n * DAY_MS).getUTCDay(); } // 0 Sun .. 6 Sat

  /** Normalize a stored calendar into fast lookup structures. */
  function normalizeCalendar(raw) {
    let workdays = DEFAULT_WORKDAYS.slice();
    const holidays = new Set();
    if (raw && typeof raw === 'object') {
      if (Array.isArray(raw.workdays) && raw.workdays.length === 7) {
        workdays = raw.workdays.map((v, i) => !!v);
      } else if (raw.workweek === 'sun-thu') {
        workdays = [true, true, true, true, true, false, false]; // Sun..Thu
      } else if (raw.workweek === 'sat-thu') {
        workdays = [true, true, true, true, true, true, false]; // Sat..Thu
      }
      if (!workdays.some(Boolean)) workdays = DEFAULT_WORKDAYS.slice();
      const list = Array.isArray(raw.holidays) ? raw.holidays : [];
      for (const h of list) {
        const d = dayFromStr(h);
        if (d !== null) holidays.add(d);
      }
    }
    const holidayStrs = Array.from(holidays).sort((a, b) => a - b).map(strFromDay);
    return { workdays: workdays, holidays: holidays, holidayStrs: holidayStrs };
  }

  const DEFAULT_CAL = normalizeCalendar(null);

  function isWorkday(n, cal) {
    const c = cal || DEFAULT_CAL;
    return !!c.workdays[dow(n)] && !c.holidays.has(n);
  }
  function workdaysPerWeek(cal) {
    const c = cal || DEFAULT_CAL;
    let n = 0;
    for (let i = 0; i < 7; i++) if (c.workdays[i]) n += 1;
    return n || 5;
  }
  function snapFwd(n, cal) { let x = n; while (!isWorkday(x, cal)) x += 1; return x; }
  function snapBwd(n, cal) { let x = n; while (!isWorkday(x, cal)) x -= 1; return x; }

  /** Move `count` working days from date n (count may be 0, negative). Always returns a working day. */
  function shiftWorkdays(n, count, cal) {
    const c = Math.trunc(Number(count) || 0);
    if (c === 0) return snapFwd(n, cal);
    if (c > 0) {
      let cur = snapFwd(n, cal), left = c;
      while (left > 0) { cur += 1; if (isWorkday(cur, cal)) left -= 1; }
      return cur;
    }
    let cur = snapBwd(n, cal), left = -c;
    while (left > 0) { cur -= 1; if (isWorkday(cur, cal)) left -= 1; }
    return cur;
  }

  /** Number of working days in the inclusive range [a, b]. */
  function workdaysInclusive(a, b, cal) {
    if (b < a) return 0;
    let cur = snapFwd(a, cal), count = 0;
    while (cur <= b) { if (isWorkday(cur, cal)) count += 1; cur += 1; }
    return count;
  }

  /** Number of working days you can move forward from `a` up to `b` (total float calculation). */
  function workdayDiff(a, b, cal) {
    if (b <= a) return 0;
    let cur = snapFwd(a, cal), cnt = 0;
    while (cur < b) {
      const nxt = shiftWorkdays(cur, 1, cal);
      if (nxt <= b) { cnt += 1; cur = nxt; } else break;
    }
    return cnt;
  }

  function signedWorkdayDiff(a, b, cal) {
    if (a === b) return 0;
    if (b > a) return workdayDiff(a, b, cal);
    return -workdayDiff(b, a, cal);
  }

  function startOfWeek(n, weekStart) {
    const ws = Number.isInteger(weekStart) ? weekStart : 1;
    return n - ((dow(n) - ws + 7) % 7);
  }
  function startOfWeekMonday(n) { return startOfWeek(n, 1); }

  function monthStart(n) {
    const d = new Date(n * DAY_MS);
    return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / DAY_MS);
  }
  function addMonths(n, k) {
    const d = new Date(n * DAY_MS);
    return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, 1) / DAY_MS);
  }

  // ---------- structure helpers ----------

  /** Ensure outline levels are valid: first row level 0 and no level jumps > 1. */
  function normalizeLevels(tasks) {
    let prev = 0;
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      let lvl = Number.isInteger(t.level) ? t.level : 0;
      if (lvl < 0) lvl = 0;
      if (i === 0) lvl = 0;
      if (lvl > prev + 1) lvl = prev + 1;
      t.level = lvl;
      prev = lvl;
    }
    return tasks;
  }

  /**
   * Build the outline tree from flat tasks + levels.
   * Returns { roots, nodeOf, parentOf, summaryIds, childrenOf }.
   */
  function analyzeStructure(tasks) {
    const roots = [];
    const stack = [];
    const nodeOf = new Map();
    const parentOf = new Map();
    const childrenOf = new Map();
    const summaryIds = new Set();

    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      const node = { task, index: i, children: [], parent: null };
      nodeOf.set(task.id, node);
      while (stack.length && stack[stack.length - 1].task.level >= task.level) stack.pop();
      if (stack.length) {
        node.parent = stack[stack.length - 1];
        node.parent.children.push(node);
        parentOf.set(task.id, node.parent.task.id);
      } else {
        roots.push(node);
      }
      stack.push(node);
    }
    for (const node of nodeOf.values()) {
      if (node.children.length) {
        summaryIds.add(node.task.id);
        childrenOf.set(node.task.id, node.children.map(c => c.task));
      }
    }
    return { roots, nodeOf, parentOf, summaryIds, childrenOf };
  }

  /** Compute hierarchical WBS outline codes (e.g. "1", "1.1", "1.2", "2") for each task id. */
  function computeWbsCodes(tasks, structureArg) {
    const structure = structureArg || analyzeStructure(tasks || []);
    const wbs = new Map();
    function walk(nodes, prefix) {
      for (let i = 0; i < nodes.length; i++) {
        const code = prefix ? `${prefix}.${i + 1}` : String(i + 1);
        wbs.set(nodes[i].task.id, code);
        if (nodes[i].children.length) walk(nodes[i].children, code);
      }
    }
    walk(structure.roots, '');
    return wbs;
  }

  function findCycleNodes(tasks, adj) {
    const color = new Map();
    const stack = [];
    const cyc = new Set();
    function dfs(u) {
      color.set(u, 1);
      stack.push(u);
      const nexts = adj.get(u) || [];
      for (let i = 0; i < nexts.length; i++) {
        const v = nexts[i];
        const c = color.get(v) || 0;
        if (c === 0) dfs(v);
        else if (c === 1) {
          const idx = stack.lastIndexOf(v);
          if (idx >= 0) for (let k = idx; k < stack.length; k++) cyc.add(stack[k]);
        }
      }
      stack.pop();
      color.set(u, 2);
    }
    for (const t of tasks) if (!color.get(t.id)) dfs(t.id);
    return cyc;
  }

  /**
   * Check whether adding predecessor edge `predId -> taskId` would create a cycle
   * across both dependency edges and summary/child hierarchy rollup edges.
   */
  function wouldCreateCycle(tasks, predId, taskId) {
    if (!predId || !taskId || predId === taskId) return true;
    if (!Array.isArray(tasks) || !tasks.length) return false;
    const structure = analyzeStructure(tasks);
    const adj = new Map(tasks.map(t => [t.id, []]));
    for (const t of tasks) {
      if (structure.summaryIds.has(t.id)) continue;
      for (const p of (t.preds || [])) {
        if (p && adj.has(p.id)) adj.get(p.id).push(t.id);
      }
    }
    for (const [sid, kids] of structure.childrenOf) {
      for (const k of kids) {
        if (adj.has(k.id)) adj.get(k.id).push(sid);
      }
    }
    const seen = new Set();
    const stack = [taskId];
    while (stack.length) {
      const cur = stack.pop();
      if (cur === predId) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      const nexts = adj.get(cur) || [];
      for (let i = 0; i < nexts.length; i++) stack.push(nexts[i]);
    }
    return false;
  }

  // ---------- scheduling ----------

  /**
   * Compute the schedule IN PLACE on project.tasks.
   * Mutates task.start / task.finish / task.dur (summaries) / task.percent (summaries)
   * and sanitized task.preds.
   * Returns derived info: { summaryIds, childrenOf, cyclic, info: Map(id -> {float, critical, cyclic}) }
   */
  function computeSchedule(proj) {
    const tasks = proj.tasks;
    const cal = normalizeCalendar(proj.calendar);
    const info = new Map();
    const projectStartDay = snapFwd(dayFromStr(proj.startDate) !== null ? dayFromStr(proj.startDate) : todayDay(), cal);

    normalizeLevels(tasks);
    const structure = analyzeStructure(tasks);
    const summaryIds = structure.summaryIds;
    const childrenOf = structure.childrenOf;
    const byId = new Map(tasks.map(t => [t.id, t]));

    // --- sanitize task fields ---
    for (const t of tasks) {
      const seen = new Set();
      const clean = [];
      const rawPreds = Array.isArray(t.preds) ? t.preds : [];
      for (const p of rawPreds) {
        if (!p || typeof p.id !== 'string') continue;
        if (p.id === t.id || !byId.has(p.id) || seen.has(p.id)) continue;
        seen.add(p.id);
        clean.push({
          id: p.id,
          type: ['FS', 'SS', 'FF', 'SF'].includes(p.type) ? p.type : 'FS',
          lag: clampNum(Math.trunc(Number(p.lag) || 0), -365, 365),
        });
      }
      t.preds = summaryIds.has(t.id) ? [] : clean;
      t.percent = clampNum(Math.round(Number(t.percent) || 0), 0, 100);
      if (summaryIds.has(t.id)) {
        t.manual = false;
        t.milestone = false;
        t.constraint = null;
      } else {
        const durNum = Number(t.dur);
        let dur = Number.isFinite(durNum) ? clampNum(Math.round(durNum), 0, 3650) : 1;
        const ms = !!t.milestone || dur === 0;
        t.milestone = ms;
        t.dur = ms ? 0 : Math.max(1, dur);
        if (t.manual || !t.preds.length) t.constraint = null;
      }
    }

    // --- edges ---
    const depEdges = [];
    for (const t of tasks) {
      for (const p of t.preds) depEdges.push({ from: p.id, to: t.id, type: p.type, lag: p.lag });
    }
    const sumEdges = [];
    for (const [sid, kids] of childrenOf) for (const k of kids) sumEdges.push({ from: k.id, to: sid });

    const adj = new Map(tasks.map(t => [t.id, []]));
    for (const e of depEdges) if (adj.has(e.from) && adj.has(e.to)) adj.get(e.from).push(e.to);
    for (const e of sumEdges) adj.get(e.from).push(e.to);

    const cyclic = findCycleNodes(tasks, adj);
    const active = tasks.filter(t => !cyclic.has(t.id)).map(t => t.id);
    const activeSet = new Set(active);

    // --- topological order (Kahn) ---
    const indeg = new Map(active.map(id => [id, 0]));
    const outs = new Map(active.map(id => [id, []]));
    function addEdge(u, v) {
      if (u === v || !activeSet.has(u) || !activeSet.has(v)) return;
      outs.get(u).push(v);
      indeg.set(v, indeg.get(v) + 1);
    }
    for (const e of depEdges) addEdge(e.from, e.to);
    for (const e of sumEdges) addEdge(e.from, e.to);

    const queue = active.filter(id => indeg.get(id) === 0);
    const order = [];
    for (let qi = 0; qi < queue.length; qi++) {
      const id = queue[qi];
      order.push(id);
      for (const v of outs.get(id)) {
        const d = indeg.get(v) - 1;
        indeg.set(v, d);
        if (d === 0) queue.push(v);
      }
    }
    const orderedSet = new Set(order);
    for (const id of active) if (!orderedSet.has(id)) cyclic.add(id);

    // --- forward pass ---
    const sched = new Map();
    const pctOf = t => clampNum(Math.round(Number(t.percent) || 0), 0, 100);

    for (const id of order) {
      const t = byId.get(id);
      if (!t) continue;

      if (summaryIds.has(id)) {
        const rawKids = childrenOf.get(id) || [];
        const kids = rawKids.map(k => sched.get(k.id)).filter(Boolean);
        if (!kids.length) {
          // Degenerate summary (e.g. all children are in a cycle): preserve something sensible.
          const sd = dayFromStr(t.start);
          const s = snapFwd(sd !== null ? sd : projectStartDay, cal);
          const d = Math.max(0, Math.round(Number(t.dur) || 0));
          const pct = pctOf(t);
          sched.set(id, { start: s, finish: d > 0 ? shiftWorkdays(s, d - 1, cal) : s, dur: d, work: d, doneWork: d * pct / 100, percent: pct });
        } else {
          let s = Infinity, f = -Infinity, wsum = 0, doneSum = 0, msum = 0, mcnt = 0;
          for (const k of kids) {
            if (k.start < s) s = k.start;
            if (k.finish > f) f = k.finish;
            const w = k.work || 0;
            if (w > 0) {
              wsum += w;
              doneSum += (k.doneWork != null ? k.doneWork : w * k.percent / 100);
            }
            msum += k.percent;
            mcnt += 1;
          }
          sched.set(id, {
            start: s,
            finish: f,
            dur: workdaysInclusive(s, f, cal),
            work: wsum,
            doneWork: doneSum,
            percent: wsum > 0 ? Math.round((doneSum / wsum) * 100) : (mcnt ? Math.round(msum / mcnt) : 0),
          });
        }
        continue;
      }

      const manual = !!t.manual;
      const milestone = !!t.milestone || t.dur === 0;
      const dur = milestone ? 0 : clampNum(Math.round(Number(t.dur) || 1), 1, 3650);
      const sd = dayFromStr(t.start);
      const baseStart = snapFwd(sd !== null ? sd : projectStartDay, cal);

      const predResults = [];
      for (const p of t.preds) {
        const ps = sched.get(p.id);
        if (ps) predResults.push({ p, ps });
      }

      let start;
      if (manual) {
        start = baseStart;
      } else if (predResults.length) {
        let req = -Infinity;
        for (const { p, ps } of predResults) {
          let sReq;
          if (p.type === 'SS') {
            sReq = shiftWorkdays(ps.start, p.lag, cal);
          } else if (p.type === 'FF') {
            const fReq = shiftWorkdays(ps.finish, p.lag, cal);
            sReq = dur > 0 ? shiftWorkdays(fReq, -(dur - 1), cal) : fReq;
          } else if (p.type === 'SF') {
            const fReq = shiftWorkdays(ps.start, p.lag, cal);
            sReq = dur > 0 ? shiftWorkdays(fReq, -(dur - 1), cal) : fReq;
          } else { // FS: 0-day milestones take no working day, so successors start on the same day + lag
            sReq = shiftWorkdays(ps.finish, (ps.dur > 0 ? 1 : 0) + p.lag, cal);
          }
          if (sReq > req) req = sReq;
        }
        start = req;
        if (t.constraint) {
          const cd = dayFromStr(t.constraint);
          if (cd !== null) {
            const cs = snapFwd(cd, cal);
            if (cs > start) start = cs;
          }
        }
      } else {
        start = baseStart;
      }

      const finish = dur > 0 ? shiftWorkdays(start, dur - 1, cal) : start;
      const pct = pctOf(t);
      sched.set(id, { start, finish, dur, work: dur, doneWork: dur * pct / 100, percent: pct });
    }

    // --- cyclic fallback (keeps the app responsive; flagged as an error) ---
    for (const id of cyclic) {
      const t = byId.get(id);
      if (!t) continue;
      const milestone = !!t.milestone || t.dur === 0;
      const dur = milestone ? 0 : Math.max(1, Math.round(Number(t.dur) || 1));
      const sd = dayFromStr(t.start);
      const s = snapFwd(sd !== null ? sd : projectStartDay, cal);
      const pct = pctOf(t);
      sched.set(id, { start: s, finish: dur > 0 ? shiftWorkdays(s, dur - 1, cal) : s, dur, work: dur, doneWork: dur * pct / 100, percent: pct });
    }

    // --- write results back to tasks ---
    let projectFinish = -Infinity;
    for (const t of tasks) {
      const s = sched.get(t.id);
      if (!s) continue;
      t.start = strFromDay(s.start);
      t.finish = strFromDay(s.finish);
      t.dur = s.dur;
      if (summaryIds.has(t.id)) t.percent = s.percent;
      if (s.finish > projectFinish) projectFinish = s.finish;
    }
    if (projectFinish === -Infinity) projectFinish = projectStartDay;

    // --- backward pass for total float / critical path ---
    const depOut = new Map(tasks.map(t => [t.id, []]));
    for (const e of depEdges) {
      if (cyclic.has(e.from) || cyclic.has(e.to)) continue;
      const succ = byId.get(e.to);
      if (succ && succ.manual) continue; // manual tasks ignore predecessor constraints
      depOut.get(e.from).push(e);
    }
    const sumOut = new Map(tasks.map(t => [t.id, []]));
    for (const e of sumEdges) {
      if (cyclic.has(e.from) || cyclic.has(e.to)) continue;
      sumOut.get(e.from).push(e.to);
    }

    const lateFinish = new Map();
    const floatMap = new Map();

    for (let oi = order.length - 1; oi >= 0; oi--) {
      const id = order[oi];
      const s = sched.get(id);
      if (!s) continue;
      let lf = projectFinish;

      for (const e of depOut.get(id) || []) {
        const ss = sched.get(e.to);
        const slf = lateFinish.get(e.to);
        if (!ss || slf === undefined) continue;
        const sDur = ss.dur || 0;
        const sls = sDur > 0 ? shiftWorkdays(slf, -(sDur - 1), cal) : slf;
        const lag = e.lag || 0;
        let reqLF;
        if (e.type === 'FS') {
          reqLF = shiftWorkdays(sls, -((s.dur > 0 ? 1 : 0) + lag), cal);
        } else if (e.type === 'SS') {
          const ls = shiftWorkdays(sls, -lag, cal);
          reqLF = s.dur > 0 ? shiftWorkdays(ls, s.dur - 1, cal) : ls;
        } else if (e.type === 'FF') {
          reqLF = shiftWorkdays(slf, -lag, cal);
        } else { // SF
          const ls = shiftWorkdays(slf, -lag, cal);
          reqLF = s.dur > 0 ? shiftWorkdays(ls, s.dur - 1, cal) : ls;
        }
        if (reqLF < lf) lf = reqLF;
      }
      for (const to of sumOut.get(id) || []) {
        const toLF = lateFinish.get(to);
        if (toLF !== undefined && toLF < lf) lf = toLF;
      }

      lateFinish.set(id, lf);
      const fl = signedWorkdayDiff(s.finish, lf, cal);
      floatMap.set(id, fl);
    }

    // --- critical flags ---
    const leafCritical = new Map();
    for (const t of tasks) {
      if (cyclic.has(t.id)) {
        info.set(t.id, { float: null, critical: false, cyclic: true });
        continue;
      }
      if (summaryIds.has(t.id)) continue;
      const fl = floatMap.has(t.id) ? floatMap.get(t.id) : null;
      const crit = fl !== null && fl <= 0 && !t.manual;
      leafCritical.set(t.id, crit);
      info.set(t.id, { float: fl, critical: crit, cyclic: false });
    }

    const criticalMemo = new Map();
    function summaryCritical(sid) {
      if (criticalMemo.has(sid)) return criticalMemo.get(sid);
      let res = false;
      for (const kid of childrenOf.get(sid) || []) {
        if (cyclic.has(kid.id)) continue;
        if (summaryIds.has(kid.id)) {
          if (summaryCritical(kid.id)) { res = true; break; }
        } else if (leafCritical.get(kid.id)) { res = true; break; }
      }
      criticalMemo.set(sid, res);
      return res;
    }
    for (const [sid] of childrenOf) {
      if (cyclic.has(sid)) { info.set(sid, { float: null, critical: false, cyclic: true }); continue; }
      const fl = floatMap.has(sid) ? floatMap.get(sid) : null;
      info.set(sid, { float: fl, critical: summaryCritical(sid), cyclic: false });
    }

    const wbs = computeWbsCodes(tasks, structure);
    return { summaryIds, childrenOf, cyclic, info, wbs, structure };
  }

  const api = {
    DAY_MS,
    DEFAULT_WORKDAYS,
    dayFromStr, strFromDay, todayDay,
    dow, normalizeCalendar, isWorkday, workdaysPerWeek, snapFwd, snapBwd, shiftWorkdays, workdaysInclusive, workdayDiff, signedWorkdayDiff,
    startOfWeek, startOfWeekMonday, monthStart, addMonths,
    normalizeLevels, analyzeStructure, computeWbsCodes, findCycleNodes, wouldCreateCycle, computeSchedule,
  };

  root.JGScheduler = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
