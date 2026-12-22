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
  const store = defaultStore;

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
      revision: Number.isFinite(Number(raw.revision)) ? Math.max(0, Math.floor(Number(raw.revision))) : 0,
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
      revision: 0,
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
        version: 3, revision: 0, calendar: sanitizeCalendar(null), statusDate: null, baseline: null,
        ui: defaultProjectUi({ zoom: DEFAULT_ZOOM_IDX }, storeArg), tasks: [],
      };
    }
    const def = BUILTIN_TEMPLATES[templateId];
    const p = {
      id: uid('p'), name, startDate, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      version: 3, revision: 0, calendar: sanitizeCalendar(null), statusDate: null, baseline: null,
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
    data.revision = 0;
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

  // ---------- version history helpers ----------

  function appendHistoryEntry(items, project, opts) {
    const o = opts || {};
    const list = Array.isArray(items) ? items.slice() : [];
    const nowMs = typeof o.now === 'number' ? o.now : Date.now();
    const minInterval = typeof o.minIntervalMs === 'number' ? o.minIntervalMs : HISTORY_MIN_INTERVAL_MS;
    let data;
    try {
      data = JSON.stringify(Object.assign({}, project, { updatedAt: '' }));
    } catch (e) {
      return { items: list, added: false };
    }
    if (list.length && list[0].data === data) return { items: list, added: false };
    if (!o.force && list.length) {
      const lastMs = Date.parse(list[0].at);
      if (Number.isFinite(lastMs) && (nowMs - lastMs) < minInterval) return { items: list, added: false };
    }
    list.unshift({
      at: new Date(nowMs).toISOString(),
      name: project.name,
      taskCount: project.tasks.length,
      revision: Number(project.revision) || 0,
      manual: !!o.manual,
      data: data,
    });
    return { items: list.slice(0, HISTORY_MAX_ITEMS), added: true };
  }

  // ---------- persistence: IndexedDB primary, localStorage fallback ----------

  const DB_NAME = 'jgantt-persistence';
  const DB_VERSION = 1;
  const STORE_PROJECTS = 'projects';
  const STORE_HISTORY = 'history';
  const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
  const FILE_FORMAT = 'jgantt-project';
  const FILE_FORMAT_VERSION = 1;
  const FILE_EXTENSION = '.jgantt.json';

  let dbPromise = null;
  let persistenceReady = null;
  const persistence = { ready: false, mode: 'unknown', error: null };
  let indexCache = [];
  let trashCache = [];
  let recordCache = new Map();
  let historyCache = new Map();

  function cloneJson(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function hashString(str) {
    // cyrb53-style non-cryptographic checksum. It catches corruption and accidental
    // mismatches; it is deliberately not presented as tamper-proof security.
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  function contentHash(project) {
    if (!project) return '';
    try {
      // Revision and updatedAt are save metadata, not project content. Ignoring
      // them lets a successful browser autosave keep the last backup hash valid.
      const copy = Object.assign({}, project);
      delete copy.revision;
      delete copy.updatedAt;
      return hashString(JSON.stringify(copy));
    } catch (e) { return ''; }
  }

  function parseArray(raw) {
    try {
      const value = raw ? JSON.parse(raw) : [];
      return Array.isArray(value) ? value : [];
    } catch (e) { return []; }
  }

  function normalizeBackup(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const hash = typeof raw.hash === 'string' ? raw.hash : '';
    const at = typeof raw.at === 'string' ? raw.at : '';
    if (!hash || !at) return null;
    return { hash, at, label: raw.label === 'file' ? 'file' : 'download' };
  }

  function makeIndexEntry(record) {
    return {
      id: record.id,
      name: record.name || 'Untitled Project',
      updatedAt: record.updatedAt || '',
      taskCount: Number.isFinite(Number(record.taskCount)) ? Number(record.taskCount) : 0,
      revision: Number(record.revision) || 0,
      hasBackup: !!(record.backup && record.backup.hash),
      backupAt: record.backup && record.backup.at ? record.backup.at : null,
      backupHash: record.backup && record.backup.hash ? record.backup.hash : null,
      contentHash: record.data ? contentHash(record.data) : null,
    };
  }

  function makeTrashEntry(record) {
    return Object.assign(makeIndexEntry(record), { deletedAt: record.deletedAt || null });
  }

  function sortNewest(list, field) {
    return list.sort((a, b) => {
      const ta = Date.parse(a[field] || '') || 0;
      const tb = Date.parse(b[field] || '') || 0;
      return tb - ta;
    });
  }

  function rebuildCaches() {
    const all = Array.from(recordCache.values());
    indexCache = sortNewest(all.filter(r => !r.deletedAt).map(makeIndexEntry), 'updatedAt');
    trashCache = sortNewest(all.filter(r => r.deletedAt).map(makeTrashEntry), 'deletedAt');
  }

  function cacheRecord(record) {
    if (!record || !record.id) return;
    recordCache.set(record.id, record);
    rebuildCaches();
  }

  function makeRecord(project, extra) {
    const o = extra || {};
    const data = cloneJson(project);
    const now = new Date().toISOString();
    const revision = Number.isInteger(o.revision) ? o.revision : (Number(data.revision) || 0);
    data.revision = revision;
    return {
      id: data.id,
      name: data.name || 'Untitled Project',
      createdAt: data.createdAt || now,
      updatedAt: data.updatedAt || now,
      taskCount: Array.isArray(data.tasks) ? data.tasks.length : 0,
      revision,
      data,
      previous: o.previous ? cloneJson(o.previous) : null,
      backup: normalizeBackup(o.backup),
      deletedAt: o.deletedAt || null,
      deletedAtMs: typeof o.deletedAtMs === 'number' ? o.deletedAtMs : null,
    };
  }

  function recordFromStoredValue(value, fallbackId) {
    let raw = value;
    if (typeof raw === 'string') raw = JSON.parse(raw);
    if (!raw || typeof raw !== 'object') throw new Error('Stored project is not an object');
    // v2 record written by the IndexedDB fallback path.
    if (raw.data && typeof raw.data === 'object' && Array.isArray(raw.data.tasks)) {
      const data = normalizeProject(raw.data);
      if (fallbackId && !data.id) data.id = fallbackId;
      return makeRecord(data, {
        revision: Number.isInteger(raw.revision) ? raw.revision : (Number(data.revision) || 0),
        previous: raw.previous && raw.previous.tasks ? normalizeProject(raw.previous) : null,
        backup: raw.backup,
        deletedAt: raw.deletedAt || null,
        deletedAtMs: raw.deletedAtMs,
      });
    }
    // Legacy raw project stored directly under jgantt.v1.project.<id>.
    const data = normalizeProject(raw);
    if (fallbackId && !data.id) data.id = fallbackId;
    return makeRecord(data);
  }

  function refreshCachesFromLegacy() {
    recordCache = new Map();
    historyCache = new Map();
    const idx = parseArray(store.get(STORAGE.index));
    for (const entry of idx) {
      if (!entry || typeof entry.id !== 'string') continue;
      const raw = store.get(STORAGE.project(entry.id));
      if (!raw) continue;
      try { cacheRecord(recordFromStoredValue(raw, entry.id)); } catch (e) { /* skip damaged entry */ }
    }
    // A fallback-mode project may exist without an index entry (for example after
    // an interrupted migration). Prefer showing it over silently losing it.
    try {
      if (!recordCache.size && typeof localStorage !== 'undefined') {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i) || '';
          if (!key.startsWith('jgantt.v1.project.')) continue;
          const id = key.slice('jgantt.v1.project.'.length);
          try { cacheRecord(recordFromStoredValue(localStorage.getItem(key), id)); } catch (e) { /* skip */ }
        }
      }
    } catch (e) { /* storage unavailable */ }
    for (const rec of recordCache.values()) {
      const rawHist = store.get(STORAGE.history(rec.id));
      const items = parseArray(rawHist).filter(x => x && typeof x.data === 'string');
      historyCache.set(rec.id, items);
    }
    rebuildCaches();
  }

  function idbReq(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
    });
  }

  function idbGetAll(db, storeName) {
    return idbReq(db.transaction(storeName, 'readonly').objectStore(storeName).getAll());
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === 'undefined') {
      dbPromise = Promise.resolve(null);
      return dbPromise;
    }
    dbPromise = new Promise(resolve => {
      let settled = false;
      const finish = value => { if (!settled) { settled = true; resolve(value); } };
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
            db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_HISTORY)) {
            db.createObjectStore(STORE_HISTORY, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            try { db.close(); } catch (e) { /* ignore */ }
            dbPromise = null;
          };
          finish(db);
        };
        req.onerror = () => finish(null);
        req.onblocked = () => finish(null);
      } catch (e) { finish(null); }
    });
    return dbPromise;
  }

  async function refreshCachesFromDb(db) {
    const records = await idbGetAll(db, STORE_PROJECTS);
    const histories = await idbGetAll(db, STORE_HISTORY);
    recordCache = new Map();
    historyCache = new Map();
    for (const raw of records) {
      if (!raw || typeof raw.id !== 'string' || !raw.data) continue;
      try {
        const data = normalizeProject(raw.data);
        const rec = makeRecord(data, {
          revision: Number.isInteger(raw.revision) ? raw.revision : (Number(data.revision) || 0),
          previous: raw.previous && raw.previous.tasks ? normalizeProject(raw.previous) : null,
          backup: raw.backup,
          deletedAt: raw.deletedAt || null,
          deletedAtMs: raw.deletedAtMs,
        });
        recordCache.set(rec.id, rec);
      } catch (e) { /* ignore an unreadable orphan; other projects still load */ }
    }
    for (const raw of histories) {
      if (raw && typeof raw.id === 'string' && Array.isArray(raw.items)) {
        historyCache.set(raw.id, raw.items.filter(x => x && typeof x.data === 'string'));
      }
    }
    rebuildCaches();
  }

  async function migrateLegacyStorage(db) {
    const idx = parseArray(store.get(STORAGE.index));
    if (!idx.length) return 0;
    let migrated = 0;
    const remaining = [];
    for (const entry of idx) {
      if (!entry || typeof entry.id !== 'string') continue;
      const raw = store.get(STORAGE.project(entry.id));
      if (!raw) continue;
      let rec;
      try { rec = recordFromStoredValue(raw, entry.id); } catch (e) { remaining.push(entry); continue; }
      let existing = null;
      try { existing = await idbReq(db.transaction(STORE_PROJECTS, 'readonly').objectStore(STORE_PROJECTS).get(rec.id)); }
      catch (e) { remaining.push(entry); continue; }
      if (existing) { remaining.push(entry); continue; }
      rec.revision = Math.max(1, Number(rec.revision) || 0);
      rec.data.revision = rec.revision;
      rec.deletedAt = null;
      rec.deletedAtMs = null;
      const histItems = parseArray(store.get(STORAGE.history(rec.id))).filter(x => x && typeof x.data === 'string');
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction([STORE_PROJECTS, STORE_HISTORY], 'readwrite');
          tx.objectStore(STORE_PROJECTS).put(rec);
          tx.objectStore(STORE_HISTORY).put({ id: rec.id, items: histItems });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('Migration failed'));
          tx.onabort = () => reject(tx.error || new Error('Migration aborted'));
        });
        migrated++;
        // The IndexedDB transaction committed, so the legacy copy is now redundant.
        try { store.del(STORAGE.project(rec.id)); store.del(STORAGE.history(rec.id)); } catch (e) { /* ignore */ }
      } catch (e) { remaining.push(entry); }
    }
    if (remaining.length) store.set(STORAGE.index, JSON.stringify(remaining));
    else store.del(STORAGE.index);
    return migrated;
  }

  function getPersistenceInfo() {
    return { ready: persistence.ready, mode: persistence.mode, error: persistence.error };
  }

  async function purgeExpiredTrashInternal(db, nowMs) {
    const cutoff = (typeof nowMs === 'number' ? nowMs : Date.now()) - TRASH_RETENTION_MS;
    const expired = Array.from(recordCache.values()).filter(r => r.deletedAt && (r.deletedAtMs || Date.parse(r.deletedAt) || 0) < cutoff);
    for (const rec of expired) {
      try {
        if (db) {
          await new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_PROJECTS, STORE_HISTORY], 'readwrite');
            tx.objectStore(STORE_PROJECTS).delete(rec.id);
            tx.objectStore(STORE_HISTORY).delete(rec.id);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error || new Error('Purge failed'));
            tx.onabort = () => reject(tx.error || new Error('Purge aborted'));
          });
        } else {
          store.del(STORAGE.project(rec.id));
          store.del(STORAGE.history(rec.id));
        }
        recordCache.delete(rec.id);
        historyCache.delete(rec.id);
      } catch (e) { /* next init retries */ }
    }
    if (expired.length) {
      rebuildCaches();
      if (!db) writeLegacyIndex();
    }
    return expired.length;
  }

  function initPersistence() {
    if (persistenceReady) return persistenceReady;
    persistenceReady = (async () => {
      const db = await openDb();
      if (!db) {
        refreshCachesFromLegacy();
        persistence.ready = true;
        persistence.mode = 'localstorage';
        persistence.error = 'IndexedDB is unavailable — using limited localStorage fallback';
        return getPersistenceInfo();
      }
      try {
        await migrateLegacyStorage(db);
        await refreshCachesFromDb(db);
        const purged = await purgeExpiredTrashInternal(db);
        persistence.ready = true;
        persistence.mode = 'indexeddb';
        persistence.error = purged ? 'Old Trash items were removed after 30 days' : null;
      } catch (err) {
        refreshCachesFromLegacy();
        persistence.ready = true;
        persistence.mode = 'localstorage';
        persistence.error = (err && err.message) || 'IndexedDB could not be initialized';
      }
      return getPersistenceInfo();
    })().catch(err => {
      refreshCachesFromLegacy();
      persistence.ready = true;
      persistence.mode = 'localstorage';
      persistence.error = (err && err.message) || 'Storage initialization failed';
      return getPersistenceInfo();
    });
    return persistenceReady;
  }

  function loadIndex() {
    return indexCache.map(entry => Object.assign({}, entry));
  }

  function loadTrashIndex() {
    return trashCache.map(entry => Object.assign({}, entry));
  }

  function loadHistory(id) {
    const list = historyCache.get(id) || [];
    return list.map(item => Object.assign({}, item));
  }

  function getCachedRecord(id) {
    return recordCache.get(id) || null;
  }

  async function getProjectRecord(id) {
    if (!id) return null;
    if (persistence.mode === 'indexeddb') {
      const db = await openDb();
      if (db) {
        try {
          const rec = await idbReq(db.transaction(STORE_PROJECTS, 'readonly').objectStore(STORE_PROJECTS).get(id));
          if (!rec) return null;
          const data = normalizeProject(rec.data);
          const normalized = makeRecord(data, {
            revision: Number.isInteger(rec.revision) ? rec.revision : (Number(data.revision) || 0),
            previous: rec.previous && rec.previous.tasks ? normalizeProject(rec.previous) : null,
            backup: rec.backup,
            deletedAt: rec.deletedAt || null,
            deletedAtMs: rec.deletedAtMs,
          });
          cacheRecord(normalized);
          try {
            const histRec = await idbReq(db.transaction(STORE_HISTORY, 'readonly').objectStore(STORE_HISTORY).get(id));
            historyCache.set(id, histRec && Array.isArray(histRec.items) ? histRec.items : []);
          } catch (e) { /* history is optional for opening a project */ }
          return normalized;
        } catch (e) { /* fall through to cache */ }
      }
    }
    return recordCache.get(id) || null;
  }

  function writeLegacyIndex() {
    const ok1 = store.set(STORAGE.index, JSON.stringify(sortNewest(Array.from(recordCache.values()).filter(r => !r.deletedAt).map(makeIndexEntry), 'updatedAt')));
    let trash = store.get('jgantt.v1.trash');
    if (trash !== null || trashCache.length) {
      store.set('jgantt.v1.trash', JSON.stringify(sortNewest(Array.from(recordCache.values()).filter(r => r.deletedAt).map(makeTrashEntry), 'deletedAt')));
    }
    return ok1;
  }

  async function adoptProject(project, opts) {
    const o = opts || {};
    const data = cloneJson(project);
    if (!data.id) data.id = uid('p');
    const revision = Number.isInteger(data.revision) ? data.revision : 0;
    data.revision = revision;
    const rec = makeRecord(data, {
      revision,
      previous: o.previous || null,
      backup: o.backup || null,
    });
    const historyOpts = { force: true, manual: false };

    if (persistence.mode !== 'indexeddb') {
      const prev = recordCache.get(rec.id);
      if (prev && !o.overwrite) return { ok: false, conflict: true, reason: 'exists', existing: prev };
      if (prev && prev.deletedAt && !o.overwrite) return { ok: false, conflict: true, reason: 'trashed', existing: prev };
      if (prev && o.overwrite) rec.previous = cloneJson(prev.data);
      const items = historyCache.get(rec.id) || [];
      const nextHist = appendHistoryEntry(items, rec.data, historyOpts);
      const storeOk = store.set(STORAGE.project(rec.id), JSON.stringify(rec));
      if (!storeOk) return { ok: false, error: 'Browser storage is full or unavailable' };
      cacheRecord(rec);
      historyCache.set(rec.id, nextHist.items);
      store.set(STORAGE.history(rec.id), JSON.stringify(nextHist.items));
      if (!writeLegacyIndex()) {
        // The project record itself was written and can be recovered; surface the
        // incomplete index update instead of claiming a clean save.
        return { ok: false, error: 'Project saved, but the project list could not be updated' };
      }
      return { ok: true, revision: rec.revision, previous: rec.previous, backup: rec.backup };
    }

    const db = await openDb();
    if (!db) return { ok: false, error: 'IndexedDB is unavailable' };
    return new Promise(resolve => {
      let result = null;
      let settled = false;
      const finish = val => { if (!settled) { settled = true; resolve(val); } };
      try {
        const tx = db.transaction([STORE_PROJECTS, STORE_HISTORY], 'readwrite');
        const pStore = tx.objectStore(STORE_PROJECTS);
        const hStore = tx.objectStore(STORE_HISTORY);
        let finalRecord = null;
        let finalHistory = null;
        const getReq = pStore.get(rec.id);
        getReq.onsuccess = () => {
          const existing = getReq.result;
          if (existing && !o.overwrite) {
            result = { ok: false, conflict: true, reason: existing.deletedAt ? 'trashed' : 'exists', existing };
            try { tx.abort(); } catch (e) { finish(result); }
            return;
          }
          if (existing && o.overwrite) rec.previous = cloneJson(existing.data || rec.previous);
          finalRecord = rec;
          const histReq = hStore.get(rec.id);
          histReq.onsuccess = () => {
            const old = histReq.result;
            const items = old && Array.isArray(old.items) ? old.items : [];
            const nextHist = appendHistoryEntry(items, finalRecord.data, historyOpts);
            finalHistory = nextHist.items;
            pStore.put(finalRecord);
            hStore.put({ id: rec.id, items: finalHistory });
          };
        };
        tx.oncomplete = () => {
          cacheRecord(finalRecord);
          historyCache.set(finalRecord.id, finalHistory || []);
          finish({ ok: true, revision: finalRecord.revision, previous: finalRecord.previous, backup: finalRecord.backup });
        };
        tx.onerror = () => {
          if (!result) result = { ok: false, error: (tx.error && tx.error.message) || 'Could not save project' };
          finish(result);
        };
        tx.onabort = () => {
          if (result && result.existing) cacheRecord(result.existing);
          finish(result || { ok: false, error: 'Save was aborted' });
        };
      } catch (err) { finish({ ok: false, error: err.message || 'Could not save project' }); }
    });
  }

  async function saveProjectRecord(project, opts) {
    const o = opts || {};
    const data = cloneJson(project);
    const expectedRevision = Number.isInteger(o.expectedRevision) ? o.expectedRevision : (Number(data.revision) || 0);
    const nextRevision = expectedRevision + 1;
    data.revision = nextRevision;
    data.updatedAt = o.updatedAt || new Date().toISOString();

    if (persistence.mode !== 'indexeddb') {
      const prev = recordCache.get(project.id);
      if (!prev && expectedRevision > 0) return { ok: false, conflict: true, reason: 'missing' };
      if (prev && prev.deletedAt) return { ok: false, conflict: true, reason: 'trashed', existing: prev };
      if (prev && prev.revision !== expectedRevision) return { ok: false, conflict: true, reason: 'changed', existing: prev };
      const rec = makeRecord(data, {
        revision: nextRevision,
        previous: prev ? prev.data : null,
        backup: prev ? prev.backup : null,
      });
      const items = historyCache.get(rec.id) || [];
      const nextHist = appendHistoryEntry(items, data, { force: !!o.forceHistory, manual: !!o.manual });
      if (!store.set(STORAGE.project(rec.id), JSON.stringify(rec))) {
        persistence.mode = 'memory';
        persistence.error = 'Browser storage is full or unavailable';
        return { ok: false, error: persistence.error };
      }
      cacheRecord(rec);
      historyCache.set(rec.id, nextHist.items);
      store.set(STORAGE.history(rec.id), JSON.stringify(nextHist.items));
      writeLegacyIndex();
      return { ok: true, revision: nextRevision, previous: rec.previous, backup: rec.backup, historyAdded: nextHist.added };
    }

    const db = await openDb();
    if (!db) return { ok: false, error: 'IndexedDB is unavailable' };
    return new Promise(resolve => {
      let result = null;
      let settled = false;
      const finish = val => { if (!settled) { settled = true; resolve(val); } };
      try {
        const tx = db.transaction([STORE_PROJECTS, STORE_HISTORY], 'readwrite');
        const pStore = tx.objectStore(STORE_PROJECTS);
        const hStore = tx.objectStore(STORE_HISTORY);
        let finalRecord = null;
        let finalHistory = null;
        const getReq = pStore.get(project.id);
        getReq.onsuccess = () => {
          const existing = getReq.result;
          if (!existing && expectedRevision > 0) {
            result = { ok: false, conflict: true, reason: 'missing' };
            try { tx.abort(); } catch (e) { finish(result); }
            return;
          }
          if (existing && existing.deletedAt) {
            result = { ok: false, conflict: true, reason: 'trashed', existing };
            try { tx.abort(); } catch (e) { finish(result); }
            return;
          }
          if (existing && (Number(existing.revision) || 0) !== expectedRevision) {
            result = { ok: false, conflict: true, reason: 'changed', existing };
            try { tx.abort(); } catch (e) { finish(result); }
            return;
          }
          const rec = makeRecord(data, {
            revision: nextRevision,
            previous: existing ? existing.data : null,
            backup: existing ? existing.backup : null,
          });
          finalRecord = rec;
          const histReq = hStore.get(rec.id);
          histReq.onsuccess = () => {
            const old = histReq.result;
            const items = old && Array.isArray(old.items) ? old.items : [];
            const nextHist = appendHistoryEntry(items, rec.data, { force: !!o.forceHistory, manual: !!o.manual });
            finalHistory = nextHist.items;
            pStore.put(rec);
            hStore.put({ id: rec.id, items: finalHistory });
          };
        };
        tx.oncomplete = () => {
          if (!finalRecord) { finish({ ok: false, error: 'Save did not complete' }); return; }
          cacheRecord(finalRecord);
          historyCache.set(finalRecord.id, finalHistory || []);
          finish({ ok: true, revision: finalRecord.revision, previous: finalRecord.previous, backup: finalRecord.backup, historyAdded: true });
        };
        tx.onerror = () => {
          if (!result) result = { ok: false, error: (tx.error && tx.error.message) || 'Could not save project' };
          finish(result);
        };
        tx.onabort = () => {
          if (result && result.existing) cacheRecord(result.existing);
          finish(result || { ok: false, error: 'Save was aborted' });
        };
      } catch (err) { finish({ ok: false, error: err.message || 'Could not save project' }); }
    });
  }

  async function pushHistorySnapshot(proj, opts) {
    if (!proj || !proj.id) return false;
    const o = opts || {};
    if (persistence.mode !== 'indexeddb') {
      const items = historyCache.get(proj.id) || [];
      const next = appendHistoryEntry(items, proj, o);
      if (!next.added) return false;
      historyCache.set(proj.id, next.items);
      const ok = store.set(STORAGE.history(proj.id), JSON.stringify(next.items));
      return ok;
    }
    const db = await openDb();
    if (!db) return false;
    return new Promise(resolve => {
      let added = false;
      try {
        const tx = db.transaction(STORE_HISTORY, 'readwrite');
        const storeObj = tx.objectStore(STORE_HISTORY);
        const getReq = storeObj.get(proj.id);
        getReq.onsuccess = () => {
          const old = getReq.result;
          const items = old && Array.isArray(old.items) ? old.items : [];
          const next = appendHistoryEntry(items, proj, o);
          if (!next.added) return;
          added = true;
          storeObj.put({ id: proj.id, items: next.items });
        };
        tx.oncomplete = () => {
          if (added) {
            const items = historyCache.get(proj.id) || [];
            const next = appendHistoryEntry(items, proj, o);
            historyCache.set(proj.id, next.items);
          }
          resolve(added);
        };
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  async function setDownloadInfo(projectId, info) {
    if (!projectId) return false;
    const backup = normalizeBackup(info);
    if (!backup) return false;
    if (persistence.mode !== 'indexeddb') {
      const prev = recordCache.get(projectId);
      if (!prev) return false;
      const rec = Object.assign({}, prev, { backup });
      if (!store.set(STORAGE.project(projectId), JSON.stringify(rec))) return false;
      cacheRecord(rec);
      writeLegacyIndex();
      return true;
    }
    const db = await openDb();
    if (!db) return false;
    return new Promise(resolve => {
      let updated = null;
      try {
        const tx = db.transaction(STORE_PROJECTS, 'readwrite');
        const storeObj = tx.objectStore(STORE_PROJECTS);
        const req = storeObj.get(projectId);
        req.onsuccess = () => {
          if (!req.result) return;
          updated = Object.assign({}, req.result, { backup });
          storeObj.put(updated);
        };
        tx.oncomplete = () => {
          if (updated) cacheRecord(updated);
          resolve(!!updated);
        };
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  async function trashProject(id) {
    if (!id) return false;
    const now = new Date();
    if (persistence.mode !== 'indexeddb') {
      const prev = recordCache.get(id);
      if (!prev || prev.deletedAt) return false;
      const rec = Object.assign({}, prev, { deletedAt: now.toISOString(), deletedAtMs: now.getTime() });
      if (!store.set(STORAGE.project(id), JSON.stringify(rec))) return false;
      cacheRecord(rec);
      writeLegacyIndex();
      return true;
    }
    const db = await openDb();
    if (!db) return false;
    return new Promise(resolve => {
      let updated = null;
      try {
        const tx = db.transaction(STORE_PROJECTS, 'readwrite');
        const storeObj = tx.objectStore(STORE_PROJECTS);
        const req = storeObj.get(id);
        req.onsuccess = () => {
          const prev = req.result;
          if (!prev || prev.deletedAt) return;
          updated = Object.assign({}, prev, { deletedAt: now.toISOString(), deletedAtMs: now.getTime() });
          storeObj.put(updated);
        };
        tx.oncomplete = () => {
          if (updated) cacheRecord(updated);
          resolve(!!updated);
        };
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  async function restoreProjectFromTrash(id) {
    if (!id) return false;
    if (persistence.mode !== 'indexeddb') {
      const prev = recordCache.get(id);
      if (!prev || !prev.deletedAt) return false;
      const rec = Object.assign({}, prev, { deletedAt: null, deletedAtMs: null });
      if (!store.set(STORAGE.project(id), JSON.stringify(rec))) return false;
      cacheRecord(rec);
      writeLegacyIndex();
      return true;
    }
    const db = await openDb();
    if (!db) return false;
    return new Promise(resolve => {
      let updated = null;
      try {
        const tx = db.transaction(STORE_PROJECTS, 'readwrite');
        const storeObj = tx.objectStore(STORE_PROJECTS);
        const req = storeObj.get(id);
        req.onsuccess = () => {
          const prev = req.result;
          if (!prev || !prev.deletedAt) return;
          updated = Object.assign({}, prev, { deletedAt: null, deletedAtMs: null });
          storeObj.put(updated);
        };
        tx.oncomplete = () => {
          if (updated) cacheRecord(updated);
          resolve(!!updated);
        };
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  async function deleteProjectFromStorage(id) {
    if (!id) return false;
    if (persistence.mode !== 'indexeddb') {
      store.del(STORAGE.project(id));
      store.del(STORAGE.history(id));
      recordCache.delete(id);
      historyCache.delete(id);
      rebuildCaches();
      writeLegacyIndex();
      return true;
    }
    const db = await openDb();
    if (!db) return false;
    return new Promise(resolve => {
      try {
        const tx = db.transaction([STORE_PROJECTS, STORE_HISTORY], 'readwrite');
        tx.objectStore(STORE_PROJECTS).delete(id);
        tx.objectStore(STORE_HISTORY).delete(id);
        tx.oncomplete = () => {
          recordCache.delete(id);
          historyCache.delete(id);
          rebuildCaches();
          resolve(true);
        };
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch (e) { resolve(false); }
    });
  }

  async function purgeExpiredTrash(nowMs) {
    const db = persistence.mode === 'indexeddb' ? await openDb() : null;
    return purgeExpiredTrashInternal(db, nowMs);
  }

  // ---------- portable save-file format ----------

  function serializeProjectFile(project, opts) {
    const o = opts || {};
    const data = cloneJson(project);
    const previous = (o.previous && o.previous.id === data.id) ? cloneJson(o.previous) : null;
    return JSON.stringify({
      format: FILE_FORMAT,
      formatVersion: FILE_FORMAT_VERSION,
      documentId: data.id,
      revision: Number(data.revision) || 0,
      savedAt: o.savedAt || new Date().toISOString(),
      checksum: contentHash(data),
      data,
      previous: previous ? {
        revision: Number(previous.revision) || 0,
        checksum: contentHash(previous),
        data: previous,
      } : null,
    }, null, 2);
  }

  function parseProjectFile(text) {
    let raw;
    try { raw = JSON.parse(text); }
    catch (e) { throw new Error('File is not valid JSON'); }
    if (!raw || typeof raw !== 'object') throw new Error('File is not a J-GANTT project');
    if (raw.format === FILE_FORMAT) {
      if (Number(raw.formatVersion) > FILE_FORMAT_VERSION) {
        throw new Error('This project was saved by a newer J-GANTT version and cannot be opened safely');
      }
      if (!raw.data || typeof raw.data !== 'object') throw new Error('Project file has no data');
      const actual = contentHash(raw.data);
      if (typeof raw.checksum === 'string' && raw.checksum && actual !== raw.checksum) {
        throw new Error('Project file checksum does not match — the file may be damaged');
      }
      const project = normalizeProject(raw.data);
      if (raw.documentId && project.id !== raw.documentId) {
        throw new Error('Project identity does not match the file header');
      }
      project.revision = Number.isFinite(Number(raw.revision)) ? Math.max(0, Math.floor(Number(raw.revision))) : project.revision;
      let previous = null;
      if (raw.previous && raw.previous.data) {
        if (typeof raw.previous.checksum === 'string' && raw.previous.checksum &&
            contentHash(raw.previous.data) !== raw.previous.checksum) {
          // A damaged recovery copy is not a reason to reject the still-valid
          // current project, but it must not be offered as a clean restore.
          previous = null;
        } else {
          try { previous = normalizeProject(raw.previous.data); } catch (e) { previous = null; }
        }
      }
      return {
        project,
        previous,
        checksum: actual,
        legacy: false,
        revision: project.revision,
      };
    }
    const project = normalizeProject(raw);
    return { project, previous: null, checksum: contentHash(project), legacy: true, revision: project.revision };
  }

  function suggestedProjectFilename(project) {
    const safe = ((project && project.name) || 'project').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'project';
    return safe + FILE_EXTENSION;
  }

  const api = {
    uid,
    ZOOM_LEVELS, DEFAULT_ZOOM_IDX, SAMPLE_ZOOM_IDX, LEGACY_ZOOM_MAP,
    COLUMN_ORDER, DEFAULT_COLUMNS, COLUMN_LABELS, COLUMN_HEAD, COL_DEFAULT_W, COL_MIN_RESIZE,
    COLOR_PALETTE, COLOR_KEYS,
    STORAGE, HISTORY_MIN_INTERVAL_MS, HISTORY_MAX_ITEMS, TRASH_RETENTION_MS,
    FILE_FORMAT, FILE_FORMAT_VERSION, FILE_EXTENSION,
    BUILTIN_TEMPLATES,
    createStore, store: defaultStore,
    loadIndex, loadTrashIndex, loadHistory, getCachedRecord,
    sanitizeCalendar, normalizeProject, defaultProjectUi,
    makeSampleProject, makeTemplateProject, instantiateUserTemplate,
    loadUserTemplates, saveUserTemplates,
    initPersistence, getPersistenceInfo, getProjectRecord,
    adoptProject, saveProjectRecord, pushHistorySnapshot,
    setDownloadInfo, trashProject, restoreProjectFromTrash,
    deleteProjectFromStorage, purgeExpiredTrash,
    contentHash, serializeProjectFile, parseProjectFile, suggestedProjectFilename,
    appendHistoryEntry,
  };

  root.JGStorage = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
