/*
 * J-GANTT storage, schema normalization, templates, and version history.
 * Works in both browser (window.JGStorage) and Node (require('./storage.js')).
 */
(function (root) {
  'use strict';

  const JG = root.JGScheduler || (typeof require === 'function' ? require('./scheduler.js') : null);
  const { dayFromStr, strFromDay, todayDay, normalizeCalendar, normalizeLevels } = JG;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  let uidCounter = 0;
  function uid(prefix) {
    uidCounter += 1;
    return `${prefix || 'id'}_${Date.now().toString(36)}_${uidCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  }

  // Timeline zoom ladder from coarsest to finest. `scale` selects the header granularity.
  const ZOOM_LEVELS = [
    { id: 'quarters-compact', scale: 'quarters', label: 'Quarters · compact', pxPerDay: 1.4 },
    { id: 'quarters', scale: 'quarters', label: 'Quarters', pxPerDay: 2.0 },
    { id: 'months', scale: 'months', label: 'Months', pxPerDay: 3.6 },
    { id: 'weeks-compact', scale: 'weeks', label: 'Weeks · compact', pxPerDay: 7 },
    { id: 'weeks', scale: 'weeks', label: 'Weeks', pxPerDay: 14 },
    { id: 'days-compact', scale: 'days', label: 'Days · compact', pxPerDay: 24 },
    { id: 'days', scale: 'days', label: 'Days', pxPerDay: 40 },
    { id: 'days-wide', scale: 'days', label: 'Days · wide', pxPerDay: 72 },
    { id: 'hours', scale: 'hours', label: 'Hours', pxPerDay: 144 },
    { id: 'hours-wide', scale: 'hours', label: 'Hours · wide', pxPerDay: 288 },
  ];
  const DEFAULT_ZOOM_IDX = 6; // Days
  const SAMPLE_ZOOM_IDX = 4;  // Weeks
  const LEGACY_ZOOM_MAP = [1, 2, 4, 6, 8];

  const COLUMN_ORDER = [
    'id', 'wbs', 'ind', 'name', 'dur', 'start', 'finish', 'preds', 'prog', 'assignee',
    'actualStart', 'actualFinish', 'remaining',
    'blStart', 'blFinish', 'blDur', 'varStart', 'varFinish', 'varDur',
    'slack', 'notes',
  ];
  const DEFAULT_COLUMNS = ['id', 'ind', 'name', 'dur', 'start', 'finish', 'preds', 'prog'];
  const COLUMN_LABELS = {
    id: 'Row #',
    wbs: 'WBS',
    ind: 'Indicators',
    name: 'Description',
    dur: 'Duration',
    start: 'Start',
    finish: 'Finish',
    preds: 'Predecessors',
    prog: '% Complete',
    assignee: 'Assignee',
    actualStart: 'Actual Start',
    actualFinish: 'Actual Finish',
    remaining: 'Remaining Duration',
    blStart: 'Baseline Start',
    blFinish: 'Baseline Finish',
    blDur: 'Baseline Duration',
    varStart: 'Start Variance',
    varFinish: 'Finish Variance',
    varDur: 'Duration Variance',
    slack: 'Slack (days)',
    notes: 'Notes',
  };
  const COLUMN_HEAD = {
    id: 'ID',
    wbs: 'WBS',
    ind: 'Info',
    name: 'Description',
    dur: 'Duration',
    start: 'Start',
    finish: 'Finish',
    preds: 'Predecessors',
    prog: '% Done',
    assignee: 'Assignee',
    actualStart: 'Act Start',
    actualFinish: 'Act Finish',
    remaining: 'Remain',
    blStart: 'Baseline Start',
    blFinish: 'Baseline Finish',
    blDur: 'Baseline Dur',
    varStart: 'Start Var',
    varFinish: 'Finish Var',
    varDur: 'Dur Var',
    slack: 'Slack',
    notes: 'Notes',
  };
  const COL_DEFAULT_W = {
    id: 48, wbs: 62, ind: 46, name: 160, dur: 86, start: 132, finish: 126, preds: 108, prog: 86, assignee: 120,
    actualStart: 126, actualFinish: 126, remaining: 92,
    blStart: 126, blFinish: 126, blDur: 98, varStart: 84, varFinish: 86, varDur: 78,
    slack: 74, notes: 180,
  };
  const COL_MIN_RESIZE = {
    id: 34, wbs: 44, ind: 34, name: 70, dur: 56, start: 106, finish: 104, preds: 62, prog: 58, assignee: 64,
    actualStart: 104, actualFinish: 104, remaining: 70,
    blStart: 104, blFinish: 104, blDur: 76, varStart: 66, varFinish: 68, varDur: 64,
    slack: 52, notes: 64,
  };

  const COLOR_PALETTE = [
    { key: 'violet', label: 'Violet', c1: '#7c3aed', c2: '#c084fc', base: 'rgba(124, 58, 237, 0.30)', border: '#a78bfa', glow: 'rgba(124, 58, 237, 0.35)', swatch: 'linear-gradient(90deg, #7c3aed, #c084fc)' },
    { key: 'fuchsia', label: 'Fuchsia', c1: '#c026d3', c2: '#f0abfc', base: 'rgba(192, 38, 211, 0.30)', border: '#f0abfc', glow: 'rgba(192, 38, 211, 0.35)', swatch: 'linear-gradient(90deg, #c026d3, #f0abfc)' },
    { key: 'emerald', label: 'Emerald', c1: '#059669', c2: '#34d399', base: 'rgba(5, 150, 105, 0.30)', border: '#34d399', glow: 'rgba(5, 150, 105, 0.35)', swatch: 'linear-gradient(90deg, #059669, #34d399)' },
    { key: 'amber', label: 'Amber', c1: '#d97706', c2: '#fbbf24', base: 'rgba(217, 119, 6, 0.30)', border: '#fbbf24', glow: 'rgba(217, 119, 6, 0.35)', swatch: 'linear-gradient(90deg, #d97706, #fbbf24)' },
    { key: 'orange', label: 'Orange', c1: '#ea580c', c2: '#fb923c', base: 'rgba(234, 88, 12, 0.30)', border: '#fb923c', glow: 'rgba(234, 88, 12, 0.35)', swatch: 'linear-gradient(90deg, #ea580c, #fb923c)' },
    { key: 'rose', label: 'Rose', c1: '#e11d48', c2: '#fb7185', base: 'rgba(225, 29, 72, 0.30)', border: '#fb7185', glow: 'rgba(225, 29, 72, 0.35)', swatch: 'linear-gradient(90deg, #e11d48, #fb7185)' },
    { key: 'blue', label: 'Blue', c1: '#2563eb', c2: '#60a5fa', base: 'rgba(37, 99, 235, 0.30)', border: '#60a5fa', glow: 'rgba(37, 99, 235, 0.35)', swatch: 'linear-gradient(90deg, #2563eb, #60a5fa)' },
    { key: 'slate', label: 'Slate', c1: '#475569', c2: '#94a3b8', base: 'rgba(71, 85, 105, 0.35)', border: '#94a3b8', glow: 'rgba(71, 85, 105, 0.35)', swatch: 'linear-gradient(90deg, #475569, #94a3b8)' },
  ];
  const COLOR_KEYS = new Set(COLOR_PALETTE.map(c => c.key));

  const STORAGE = {
    index: 'jgantt.v1.index',
    lastProject: 'jgantt.v1.lastProject',
    project: id => 'jgantt.v1.project.' + id,
    history: id => 'jgantt.v1.history.' + id,
    templates: 'jgantt.v1.templates',
    defaults: 'jgantt.v1.defaults',
    theme: 'jgantt.v1.theme',
    uiScale: 'jgantt.v1.uiScale',
    fileMeta: 'jgantt.v1.fileMeta',
  };

  const HISTORY_MIN_INTERVAL_MS = 3 * 60 * 1000; // 3 minutes between automatic snapshots
  const HISTORY_MAX_ITEMS = 12;

  function createStore(backing) {
    const mem = new Map();
    const getBackend = () => {
      if (backing !== undefined) return backing;
      try { return typeof window !== 'undefined' ? window.localStorage : null; }
      catch (e) { return null; }
    };
    return {
      get(k) {
        try {
          const b = getBackend();
          return b ? b.getItem(k) : (mem.has(k) ? mem.get(k) : null);
        } catch (e) { return mem.has(k) ? mem.get(k) : null; }
      },
      set(k, v) {
        try {
          const b = getBackend();
          if (b) { b.setItem(k, v); return true; }
          mem.set(k, v);
          return true;
        } catch (e) { mem.set(k, v); return false; }
      },
      del(k) {
        try { const b = getBackend(); if (b) b.removeItem(k); } catch (e) { /* ignore */ }
        mem.delete(k);
      },
    };
  }

  const defaultStore = createStore();

  function loadIndex(storeArg) {
    const st = storeArg || defaultStore;
    try {
      const raw = st.get(STORAGE.index);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter(e => e && typeof e.id === 'string') : [];
    } catch (e) { return []; }
  }

  function sanitizeCalendar(raw) {
    const nc = normalizeCalendar(raw);
    return { workdays: nc.workdays.slice(), holidays: nc.holidayStrs.slice() };
  }

  function normalizeProject(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tasks)) {
      throw new Error('Not a valid J-GANTT project file');
    }
    const rawUi = (raw.ui && typeof raw.ui === 'object') ? raw.ui : {};
    const startDay = dayFromStr(raw.startDate);
    const cols = (() => {
      if (!Array.isArray(rawUi.columns)) return [...DEFAULT_COLUMNS];
      const seen = new Set();
      const out = [];
      for (const c of rawUi.columns) {
        if (COLUMN_ORDER.includes(c) && !seen.has(c)) { seen.add(c); out.push(c); }
      }
      return out.length ? out : [...DEFAULT_COLUMNS];
    })();
    const colWidths = {};
    if (rawUi.colWidths && typeof rawUi.colWidths === 'object') {
      for (const c of COLUMN_ORDER) {
        const w = Number(rawUi.colWidths[c]);
        if (Number.isFinite(w)) colWidths[c] = clamp(Math.round(w), COL_MIN_RESIZE[c] || 30, 900);
      }
    }
    const rawVersion = Number(raw.version) || 1;
    let zoomIdx = DEFAULT_ZOOM_IDX;
    if (Number.isInteger(rawUi.zoom)) {
      if (rawVersion < 2) zoomIdx = LEGACY_ZOOM_MAP[clamp(rawUi.zoom, 0, LEGACY_ZOOM_MAP.length - 1)];
      else zoomIdx = clamp(rawUi.zoom, 0, ZOOM_LEVELS.length - 1);
    }
    const rawDurUnit = rawUi.durationUnit;
    const durationUnit = (rawDurUnit === 'w' || rawDurUnit === 'm') ? rawDurUnit : 'd';
    const dateFormat = ['locale', 'iso', 'us', 'eu'].includes(rawUi.dateFormat) ? rawUi.dateFormat : 'locale';
    const weekStart = (Number.isInteger(rawUi.weekStart) && rawUi.weekStart >= 0 && rawUi.weekStart <= 6) ? rawUi.weekStart : 1;
    const hoursPerDay = clamp(Math.round(Number(rawUi.hoursPerDay) || 8), 1, 24);
    const statusDay = dayFromStr(raw.statusDate);
    const p = {
      id: (typeof raw.id === 'string' && raw.id) ? raw.id.slice(0, 80) : uid('p'),
      name: (typeof raw.name === 'string' && raw.name.trim()) ? raw.name.trim().slice(0, 120) : 'Untitled Project',
      startDate: startDay !== null ? strFromDay(startDay) : strFromDay(JG.snapFwd(todayDay(), normalizeCalendar(raw.calendar))),
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
      version: 3,
      calendar: sanitizeCalendar(raw.calendar),
      statusDate: statusDay !== null ? strFromDay(statusDay) : null,
      baseline: null,
      ui: {
        zoom: zoomIdx,
        durationUnit,
        criticalPath: !!rawUi.criticalPath,
        columns: cols.length ? cols : [...DEFAULT_COLUMNS],
        colWidths,
        showLabels: rawUi.showLabels !== false,
        showBaseline: rawUi.showBaseline !== false,
        dateFormat,
        weekStart,
        hoursPerDay,
        tableWidth: (typeof rawUi.tableWidth === 'number' && isFinite(rawUi.tableWidth)) ? clamp(rawUi.tableWidth, 0.22, 0.75) : 0.54,
      },
      tasks: [],
    };

    const rawTasks = raw.tasks.slice(0, 5000);
    const oldToNew = new Map();
    const usedIds = new Set();
    let prevLevel = 0;

    for (const rt of rawTasks) {
      if (!rt || typeof rt !== 'object') continue;
      let id = (typeof rt.id === 'string' && rt.id) ? rt.id.slice(0, 80) : uid('t');
      if (usedIds.has(id)) id = uid('t');
      usedIds.add(id);
      if (typeof rt.id === 'string' && rt.id && !oldToNew.has(rt.id)) oldToNew.set(rt.id, id);

      let lvl = Number.isInteger(rt.level) ? rt.level : 0;
      if (lvl < 0) lvl = 0;
      if (p.tasks.length === 0) lvl = 0;
      if (lvl > prevLevel + 1) lvl = prevLevel + 1;
      prevLevel = lvl;

      const hasDur = rt.dur !== undefined && rt.dur !== null && Number.isFinite(Number(rt.dur));
      let dur = hasDur ? clamp(Math.round(Number(rt.dur)), 0, 3650) : 1;
      let milestone = !!rt.milestone;
      if (milestone) dur = 0;
      else if (hasDur && dur === 0) milestone = true;

      const sDay = dayFromStr(rt.start);
      const fDay = dayFromStr(rt.finish);
      const cDay = dayFromStr(rt.constraint);
      const asDay = dayFromStr(rt.actualStart);
      const afDay = dayFromStr(rt.actualFinish);
      const pct = Number.isFinite(Number(rt.percent)) ? clamp(Math.round(Number(rt.percent)), 0, 100) : 0;

      p.tasks.push({
        id,
        name: (typeof rt.name === 'string' && rt.name.trim()) ? rt.name.slice(0, 300) : 'Task',
        dur,
        start: sDay !== null ? strFromDay(sDay) : p.startDate,
        finish: fDay !== null ? strFromDay(fDay) : (sDay !== null ? strFromDay(sDay) : p.startDate),
        percent: pct,
        level: lvl,
        manual: !!rt.manual,
        milestone,
        constraint: cDay !== null ? strFromDay(cDay) : null,
        actualStart: asDay !== null ? strFromDay(asDay) : null,
        actualFinish: afDay !== null ? strFromDay(afDay) : null,
        assignee: typeof rt.assignee === 'string' ? rt.assignee.trim().slice(0, 120) : '',
        notes: typeof rt.notes === 'string' ? rt.notes.slice(0, 5000) : '',
        preds: [],
        collapsed: !!rt.collapsed,
        color: (typeof rt.color === 'string' && COLOR_KEYS.has(rt.color)) ? rt.color : null,
        _rawPreds: Array.isArray(rt.preds) ? rt.preds : [],
      });
    }

    for (const t of p.tasks) {
      const mapped = [];
      const seen = new Set();
      for (const pr of t._rawPreds) {
        let rawId = null, type = 'FS', lag = 0;
        if (typeof pr === 'string') rawId = pr;
        else if (pr && typeof pr === 'object') {
          rawId = typeof pr.id === 'string' ? pr.id : null;
          type = ['FS', 'SS', 'FF', 'SF'].includes(pr.type) ? pr.type : 'FS';
          lag = clamp(Math.trunc(Number(pr.lag) || 0), -365, 365);
        }
        let pid = rawId ? oldToNew.get(rawId) : null;
        if (!pid && rawId && usedIds.has(rawId)) pid = rawId;
        if (!pid || pid === t.id || seen.has(pid)) continue;
        seen.add(pid);
        mapped.push({ id: pid, type, lag });
      }
      t.preds = mapped;
      delete t._rawPreds;
    }

    // Baseline snapshot (map old task ids to normalized ids)
    if (raw.baseline && typeof raw.baseline === 'object' && raw.baseline.tasks && typeof raw.baseline.tasks === 'object') {
      const bt = {};
      for (const oldId of Object.keys(raw.baseline.tasks)) {
        const entry = raw.baseline.tasks[oldId];
        if (!entry || typeof entry !== 'object') continue;
        const nid = oldToNew.get(oldId) || (usedIds.has(oldId) ? oldId : null);
        if (!nid || !usedIds.has(nid)) continue;
        const bs = dayFromStr(entry.start), bf = dayFromStr(entry.finish);
        const bd = Number.isFinite(Number(entry.dur)) ? clamp(Math.round(Number(entry.dur)), 0, 3650) : null;
        if (bs === null && bf === null && bd === null) continue;
        bt[nid] = {
          start: bs !== null ? strFromDay(bs) : null,
          finish: bf !== null ? strFromDay(bf) : null,
          dur: bd,
        };
      }
      if (Object.keys(bt).length) {
        p.baseline = {
          savedAt: typeof raw.baseline.savedAt === 'string' ? raw.baseline.savedAt : new Date().toISOString(),
          tasks: bt,
        };
      }
    }

    normalizeLevels(p.tasks);
    return p;
  }

  function defaultProjectUi(extra, storeArg) {
    const st = storeArg || defaultStore;
    const defaults = (() => {
      try { return JSON.parse(st.get(STORAGE.defaults) || '{}') || {}; } catch (e) { return {}; }
    })();
    const du = [extra && extra.durationUnit, defaults.durationUnit].find(v => v === 'd' || v === 'w' || v === 'm') || 'd';
    return Object.assign({
      zoom: DEFAULT_ZOOM_IDX,
      durationUnit: du,
      criticalPath: false,
      columns: [...DEFAULT_COLUMNS],
      colWidths: {},
      showLabels: true,
      showBaseline: true,
      dateFormat: ['locale', 'iso', 'us', 'eu'].includes(defaults.dateFormat) ? defaults.dateFormat : 'locale',
      weekStart: (Number.isInteger(defaults.weekStart) && defaults.weekStart >= 0 && defaults.weekStart <= 6) ? defaults.weekStart : 1,
      hoursPerDay: clamp(Math.round(Number(defaults.hoursPerDay) || 8), 1, 24),
      tableWidth: 0.54,
    }, extra || {});
  }

  function makeSampleProject(name, startDate, storeArg) {
    const p = {
      id: uid('p'),
      name,
      startDate,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: 3,
      calendar: sanitizeCalendar(null),
      statusDate: null,
      baseline: null,
      ui: defaultProjectUi({ zoom: SAMPLE_ZOOM_IDX, criticalPath: true }, storeArg),
      tasks: [],
    };
    const mk = (nm, dur, level, extra) => {
      const t = Object.assign({
        id: uid('t'), name: nm, dur, level, start: startDate, finish: startDate,
        percent: 0, preds: [], manual: false, milestone: false, constraint: null,
        actualStart: null, actualFinish: null, assignee: '',
        notes: '', collapsed: false,
      }, extra || {});
      p.tasks.push(t);
      return t;
    };
    mk('Website Redesign', 1, 0, { notes: 'Summary task — dates and % complete roll up from the subtasks.' });
    const kick = mk('Kickoff & Planning', 1, 1, { percent: 100 });
    const reqs = mk('Requirements Gathering', 5, 1, { percent: 100, preds: [{ id: kick.id, type: 'FS', lag: 0 }] });
    const design = mk('UX / UI Design', 8, 1, { percent: 60, preds: [{ id: reqs.id, type: 'FS', lag: 0 }] });
    mk('Content Creation', 5, 1, { percent: 35, preds: [{ id: design.id, type: 'SS', lag: 2 }] });
    const dev = mk('Development', 10, 1, { percent: 10, preds: [{ id: design.id, type: 'FS', lag: 0 }] });
    const qa = mk('QA & Testing', 5, 1, { percent: 0, preds: [{ id: dev.id, type: 'FS', lag: 0 }] });
    mk('Launch', 0, 1, { milestone: true, percent: 0, preds: [{ id: qa.id, type: 'FS', lag: 0 }], notes: 'Go-live milestone.' });
    return p;
  }

  const BUILTIN_TEMPLATES = {
    'product-launch': {
      label: 'Product Launch',
      tasks: [
        { key: 'sum', name: 'Product Launch', level: 0, dur: 1, notes: 'End-to-end product launch plan.' },
        { key: 'research', name: 'Market Research', level: 1, dur: 5, percent: 100, color: 'blue' },
        { key: 'personas', name: 'Customer Personas', level: 1, dur: 4, percent: 100, preds: [{ key: 'research' }] },
        { key: 'spec', name: 'Product Specification', level: 1, dur: 6, percent: 70, preds: [{ key: 'personas' }] },
        { key: 'design', name: 'Design & Prototype', level: 1, dur: 8, percent: 40, preds: [{ key: 'spec' }] },
        { key: 'build', name: 'Build MVP', level: 1, dur: 12, percent: 20, preds: [{ key: 'design' }] },
        { key: 'content', name: 'Launch Content', level: 1, dur: 6, preds: [{ key: 'design', type: 'SS', lag: 3 }] },
        { key: 'qa', name: 'QA & Beta Testing', level: 1, dur: 5, preds: [{ key: 'build' }] },
        { key: 'launch', name: 'Launch Day', level: 1, dur: 0, milestone: true, preds: [{ key: 'qa' }, { key: 'content' }] },
        { key: 'review', name: 'Post-launch Review', level: 1, dur: 3, preds: [{ key: 'launch' }] },
      ],
    },
    'home-renovation': {
      label: 'Home Renovation',
      tasks: [
        { key: 'sum', name: 'Home Renovation', level: 0, dur: 1, notes: 'Renovation project plan.' },
        { key: 'design', name: 'Design & Planning', level: 1, dur: 7, percent: 100, color: 'violet' },
        { key: 'permits', name: 'Permits & Approvals', level: 1, dur: 6, percent: 80, preds: [{ key: 'design' }] },
        { key: 'demo', name: 'Demolition', level: 1, dur: 3, preds: [{ key: 'permits' }] },
        { key: 'foundation', name: 'Foundation', level: 1, dur: 5, preds: [{ key: 'demo' }] },
        { key: 'framing', name: 'Framing', level: 1, dur: 6, preds: [{ key: 'foundation' }] },
        { key: 'electrical', name: 'Electrical & Plumbing', level: 1, dur: 7, preds: [{ key: 'framing' }] },
        { key: 'drywall', name: 'Drywall & Insulation', level: 1, dur: 4, preds: [{ key: 'electrical' }] },
        { key: 'finishes', name: 'Flooring & Paint', level: 1, dur: 6, preds: [{ key: 'drywall' }] },
        { key: 'fixtures', name: 'Kitchen & Bath Fixtures', level: 1, dur: 4, preds: [{ key: 'finishes', type: 'SS', lag: 2 }] },
        { key: 'inspection', name: 'Final Inspection', level: 1, dur: 0, milestone: true, preds: [{ key: 'fixtures' }] },
      ],
    },
    'event-planning': {
      label: 'Event Planning',
      tasks: [
        { key: 'sum', name: 'Conference Event', level: 0, dur: 1, notes: 'Event planning and delivery plan.' },
        { key: 'brief', name: 'Event Brief & Budget', level: 1, dur: 3, percent: 100, color: 'emerald' },
        { key: 'venue', name: 'Venue Booking', level: 1, dur: 5, preds: [{ key: 'brief' }] },
        { key: 'speakers', name: 'Speakers & Agenda', level: 1, dur: 7, preds: [{ key: 'brief' }] },
        { key: 'catering', name: 'Catering & Equipment', level: 1, dur: 4, preds: [{ key: 'venue' }] },
        { key: 'promo', name: 'Promotion & Registration', level: 1, dur: 8, preds: [{ key: 'speakers', type: 'SS', lag: 2 }] },
        { key: 'materials', name: 'Materials & Signage', level: 1, dur: 4, preds: [{ key: 'speakers' }] },
        { key: 'rehearsal', name: 'Rehearsal', level: 1, dur: 1, preds: [{ key: 'catering' }, { key: 'materials' }] },
        { key: 'event', name: 'Event Day', level: 1, dur: 0, milestone: true, preds: [{ key: 'rehearsal' }, { key: 'promo' }] },
      ],
    },
    'marketing-campaign': {
      label: 'Marketing Campaign',
      tasks: [
        { key: 'sum', name: 'Marketing Campaign', level: 0, dur: 1, notes: 'Integrated campaign plan.' },
        { key: 'research', name: 'Audience Research', level: 1, dur: 4, percent: 100, color: 'amber' },
        { key: 'strategy', name: 'Campaign Strategy', level: 1, dur: 5, preds: [{ key: 'research' }] },
        { key: 'creative', name: 'Creative Concepts', level: 1, dur: 6, preds: [{ key: 'strategy' }] },
        { key: 'content', name: 'Content Production', level: 1, dur: 7, preds: [{ key: 'creative' }] },
        { key: 'website', name: 'Landing Page', level: 1, dur: 5, preds: [{ key: 'creative', type: 'SS', lag: 1 }] },
        { key: 'ads', name: 'Ad Campaign Setup', level: 1, dur: 4, preds: [{ key: 'content' }, { key: 'website' }] },
        { key: 'launch', name: 'Campaign Launch', level: 1, dur: 0, milestone: true, preds: [{ key: 'ads' }] },
        { key: 'measure', name: 'Measure & Optimize', level: 1, dur: 6, preds: [{ key: 'launch' }] },
      ],
    },
  };

  function loadUserTemplates(storeArg) {
    const st = storeArg || defaultStore;
    try {
      const raw = st.get(STORAGE.templates);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter(t => t && typeof t === 'object' && t.id && t.data) : [];
    } catch (e) { return []; }
  }
  function saveUserTemplates(list, storeArg) {
    const st = storeArg || defaultStore;
    try { st.set(STORAGE.templates, JSON.stringify(list)); } catch (e) { /* ignore */ }
  }

  function makeTemplateProject(templateId, name, startDate, storeArg) {
    if (templateId === 'sample') return makeSampleProject(name, startDate, storeArg);
    if (templateId === 'blank' || !BUILTIN_TEMPLATES[templateId]) {
      return {
        id: uid('p'), name, startDate, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        version: 3, calendar: sanitizeCalendar(null), statusDate: null, baseline: null,
        ui: defaultProjectUi({ zoom: DEFAULT_ZOOM_IDX }, storeArg), tasks: [],
      };
    }
    const def = BUILTIN_TEMPLATES[templateId];
    const p = {
      id: uid('p'), name, startDate, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      version: 3, calendar: sanitizeCalendar(null), statusDate: null, baseline: null,
      ui: defaultProjectUi({ zoom: DEFAULT_ZOOM_IDX }, storeArg), tasks: [],
    };
    const byKey = new Map();
    for (const d of def.tasks) {
      const ms = !!d.milestone;
      const t = {
        id: uid('t'), name: d.name, dur: ms ? 0 : Math.max(1, Math.round(d.dur || 1)),
        level: d.level || 0, start: startDate, finish: startDate,
        percent: clamp(d.percent || 0, 0, 100), preds: [], manual: false, milestone: ms,
        constraint: null, actualStart: null, actualFinish: null, assignee: d.assignee || '',
        notes: d.notes || '', collapsed: false, color: d.color || null,
      };
      p.tasks.push(t);
      if (d.key) byKey.set(d.key, t);
    }
    for (let i = 0; i < def.tasks.length; i++) {
      const d = def.tasks[i], t = p.tasks[i];
      for (const pr of (d.preds || [])) {
        const pt = byKey.get(pr.key || pr);
        if (pt && pt !== t) t.preds.push({ id: pt.id, type: pr.type || 'FS', lag: Number(pr.lag) || 0 });
      }
    }
    normalizeLevels(p.tasks);
    return p;
  }

  function instantiateUserTemplate(rec, name, startDate) {
    const data = JSON.parse(JSON.stringify(rec.data));
    data.id = uid('p');
    data.name = name;
    data.createdAt = new Date().toISOString();
    data.updatedAt = new Date().toISOString();
    data.version = 3;
    const oldStart = dayFromStr(data.startDate);
    const newStartDay = dayFromStr(startDate);
    const delta = (oldStart !== null && newStartDay !== null) ? newStartDay - oldStart : 0;
    data.startDate = startDate;
    data.baseline = null;
    data.statusDate = null;
    if (!data.calendar) data.calendar = sanitizeCalendar(null);
    for (const t of (data.tasks || [])) {
      for (const f of ['start', 'finish', 'constraint', 'actualStart', 'actualFinish']) {
        if (!t[f]) continue;
        const dd = dayFromStr(t[f]);
        if (dd !== null) t[f] = strFromDay(dd + delta);
      }
    }
    return data;
  }

  // ---------- version history ----------

  function loadHistory(id, storeArg) {
    const st = storeArg || defaultStore;
    try {
      const raw = st.get(STORAGE.history(id));
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter(x => x && typeof x === 'object' && typeof x.data === 'string') : [];
    } catch (e) { return []; }
  }

  /**
   * Push a version history snapshot.
   * Automatic calls throttle snapshots to at most once every HISTORY_MIN_INTERVAL_MS
   * (unless the project has no snapshots yet or opts.force is true).
   */
  function pushHistorySnapshot(proj, opts, storeArg) {
    if (!proj) return false;
    const o = opts || {};
    const st = storeArg || defaultStore;
    const nowMs = typeof o.now === 'number' ? o.now : Date.now();
    const minInterval = typeof o.minIntervalMs === 'number' ? o.minIntervalMs : HISTORY_MIN_INTERVAL_MS;
    try {
      const data = JSON.stringify(Object.assign({}, proj, { updatedAt: '' }));
      const list = loadHistory(proj.id, st);
      if (list.length && list[0].data === data) return false;
      if (!o.force && list.length) {
        const lastMs = Date.parse(list[0].at);
        if (Number.isFinite(lastMs) && (nowMs - lastMs) < minInterval) return false;
      }
      list.unshift({
        at: new Date(nowMs).toISOString(),
        name: proj.name,
        taskCount: proj.tasks.length,
        manual: !!o.manual,
        data: data,
      });
      let trimmed = list.slice(0, HISTORY_MAX_ITEMS);
      while (trimmed.length > 0) {
        if (st.set(STORAGE.history(proj.id), JSON.stringify(trimmed))) return true;
        trimmed = trimmed.slice(0, trimmed.length - 1);
      }
      return false;
    } catch (e) { return false; }
  }

  // ---------- local file persistence (File System Access API + IndexedDB) ----------

  const FILE_DB_NAME = 'jgantt-local-files';
  const FILE_DB_VERSION = 1;
  const FILE_STORE_NAME = 'handles';
  const LAST_HANDLE_KEY = '__last_handle__';
  const memFileHandles = new Map();
  let fileDbPromise = null;

  function supportsFileSystemAccess() {
    try { return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function'; }
    catch (e) { return false; }
  }

  function supportsOpenFilePicker() {
    try { return typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function'; }
    catch (e) { return false; }
  }

  function loadAllFileMeta(storeArg) {
    const st = storeArg || defaultStore;
    try {
      const raw = st.get(STORAGE.fileMeta);
      const parsed = raw ? JSON.parse(raw) : {};
      return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch (e) { return {}; }
  }

  function getFileMeta(projectId, storeArg) {
    if (!projectId) return null;
    const all = loadAllFileMeta(storeArg);
    const entry = all[projectId];
    return (entry && typeof entry === 'object') ? entry : null;
  }

  function setFileMeta(projectId, patch, storeArg) {
    if (!projectId || !patch || typeof patch !== 'object') return null;
    const st = storeArg || defaultStore;
    const all = loadAllFileMeta(st);
    const prev = (all[projectId] && typeof all[projectId] === 'object') ? all[projectId] : {};
    const next = {
      name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim().slice(0, 260) : (prev.name || ''),
      savedAt: typeof patch.savedAt === 'string' ? patch.savedAt : (prev.savedAt || null),
      autoSave: typeof patch.autoSave === 'boolean' ? patch.autoSave : !!prev.autoSave,
      hasHandle: typeof patch.hasHandle === 'boolean' ? patch.hasHandle : !!prev.hasHandle,
    };
    all[projectId] = next;
    st.set(STORAGE.fileMeta, JSON.stringify(all));
    return next;
  }

  function deleteFileMeta(projectId, storeArg) {
    if (!projectId) return false;
    const st = storeArg || defaultStore;
    const all = loadAllFileMeta(st);
    if (!(projectId in all)) return false;
    delete all[projectId];
    st.set(STORAGE.fileMeta, JSON.stringify(all));
    return true;
  }

  function openFileHandleDb() {
    if (fileDbPromise) return fileDbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    fileDbPromise = new Promise(resolve => {
      try {
        const req = indexedDB.open(FILE_DB_NAME, FILE_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(FILE_STORE_NAME)) {
            db.createObjectStore(FILE_STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { fileDbPromise = null; resolve(null); };
        req.onblocked = () => { fileDbPromise = null; resolve(null); };
      } catch (e) {
        fileDbPromise = null;
        resolve(null);
      }
    });
    return fileDbPromise;
  }

  async function idbPutHandle(key, handle) {
    const db = await openFileHandleDb();
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(FILE_STORE_NAME, 'readwrite');
        tx.objectStore(FILE_STORE_NAME).put({
          id: key,
          handle,
          name: (handle && typeof handle.name === 'string') ? handle.name : '',
          updatedAt: new Date().toISOString(),
        });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  async function idbGetHandle(key) {
    const db = await openFileHandleDb();
    if (!db) return null;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(FILE_STORE_NAME, 'readonly');
        const req = tx.objectStore(FILE_STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result && req.result.handle ? req.result.handle : null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }

  async function idbDeleteHandle(key) {
    const db = await openFileHandleDb();
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(FILE_STORE_NAME, 'readwrite');
        tx.objectStore(FILE_STORE_NAME).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  async function saveFileHandle(projectId, handle) {
    if (!projectId || !handle) return false;
    memFileHandles.set(projectId, handle);
    memFileHandles.set(LAST_HANDLE_KEY, handle);
    const ok = await idbPutHandle(projectId, handle);
    await idbPutHandle(LAST_HANDLE_KEY, handle);
    return ok || true;
  }

  async function getFileHandle(projectId) {
    if (!projectId) return null;
    if (memFileHandles.has(projectId)) return memFileHandles.get(projectId);
    const h = await idbGetHandle(projectId);
    if (h) memFileHandles.set(projectId, h);
    return h;
  }

  async function getLastFileHandle() {
    if (memFileHandles.has(LAST_HANDLE_KEY)) return memFileHandles.get(LAST_HANDLE_KEY);
    const h = await idbGetHandle(LAST_HANDLE_KEY);
    if (h) memFileHandles.set(LAST_HANDLE_KEY, h);
    return h;
  }

  async function deleteFileHandle(projectId) {
    if (!projectId) return false;
    memFileHandles.delete(projectId);
    return idbDeleteHandle(projectId);
  }

  async function verifyHandlePermission(handle, mode, requestIfPrompt) {
    if (!handle) return 'denied';
    const m = mode === 'read' ? 'read' : 'readwrite';
    try {
      if (typeof handle.queryPermission === 'function') {
        const cur = await handle.queryPermission({ mode: m });
        if (cur === 'granted') return 'granted';
        if (!requestIfPrompt) return cur || 'prompt';
        if (typeof handle.requestPermission === 'function') {
          const req = await handle.requestPermission({ mode: m });
          return req || 'denied';
        }
        return cur || 'denied';
      }
      return 'granted';
    } catch (e) {
      return 'denied';
    }
  }

  function deleteProjectFromStorage(id, storeArg) {
    const st = storeArg || defaultStore;
    const idx = loadIndex(st);
    st.del(STORAGE.project(id));
    st.del(STORAGE.history(id));
    if (st.get(STORAGE.lastProject) === id) st.del(STORAGE.lastProject);
    st.set(STORAGE.index, JSON.stringify(idx.filter(e => e.id !== id)));
    deleteFileMeta(id, st);
    if (!storeArg) deleteFileHandle(id).catch(() => {});
    return true;
  }

  const api = {
    uid,
    ZOOM_LEVELS, DEFAULT_ZOOM_IDX, SAMPLE_ZOOM_IDX, LEGACY_ZOOM_MAP,
    COLUMN_ORDER, DEFAULT_COLUMNS, COLUMN_LABELS, COLUMN_HEAD, COL_DEFAULT_W, COL_MIN_RESIZE,
    COLOR_PALETTE, COLOR_KEYS,
    STORAGE, HISTORY_MIN_INTERVAL_MS, HISTORY_MAX_ITEMS,
    BUILTIN_TEMPLATES,
    createStore, store: defaultStore,
    loadIndex, sanitizeCalendar, normalizeProject, defaultProjectUi,
    makeSampleProject, makeTemplateProject, instantiateUserTemplate,
    loadUserTemplates, saveUserTemplates,
    loadHistory, pushHistorySnapshot, deleteProjectFromStorage,
    supportsFileSystemAccess, supportsOpenFilePicker,
    loadAllFileMeta, getFileMeta, setFileMeta, deleteFileMeta,
    saveFileHandle, getFileHandle, getLastFileHandle, deleteFileHandle,
    verifyHandlePermission,
  };

  root.JGStorage = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
