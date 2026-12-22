/* ==========================================================================
   J-GANTT — application logic
   ========================================================================== */
'use strict';

(function () {
  const JG = window.JGScheduler;
  const ST = window.JGStorage;
  const CSV = window.JGCsv;
  const EXP = window.JGExport;

  const {
    DAY_MS, dayFromStr, strFromDay, todayDay, dow, monthStart, addMonths,
    normalizeCalendar, signedWorkdayDiff,
    normalizeLevels, analyzeStructure, computeSchedule,
  } = JG;
  const {
    uid,
    ZOOM_LEVELS, DEFAULT_ZOOM_IDX, SAMPLE_ZOOM_IDX, LEGACY_ZOOM_MAP,
    COLUMN_ORDER, DEFAULT_COLUMNS, COLUMN_LABELS, COLUMN_HEAD, COL_DEFAULT_W, COL_MIN_RESIZE,
    COLOR_PALETTE, COLOR_KEYS, STORAGE, BUILTIN_TEMPLATES,
    store, loadIndex, loadTrashIndex, sanitizeCalendar, normalizeProject, defaultProjectUi,
    makeSampleProject, makeTemplateProject, instantiateUserTemplate,
    loadUserTemplates, saveUserTemplates, loadHistory,
    initPersistence, getPersistenceInfo, getProjectRecord,
    adoptProject, saveProjectRecord, setDownloadInfo,
    trashProject, restoreProjectFromTrash, deleteProjectFromStorage,
    contentHash, serializeProjectFile, parseProjectFile, suggestedProjectFilename,
  } = ST;

  // Active project calendar / localization wrappers (all app date logic goes through these).
  let activeCal = normalizeCalendar(null);
  let activeWeekStart = 1;
  function refreshCalendar() {
    activeCal = normalizeCalendar(project ? project.calendar : null);
    activeWeekStart = (project && project.ui && Number.isInteger(project.ui.weekStart)) ? project.ui.weekStart : 1;
  }
  function snapFwd(n) { return JG.snapFwd(n, activeCal); }
  function snapBwd(n) { return JG.snapBwd(n, activeCal); }
  function shiftWorkdays(n, count) { return JG.shiftWorkdays(n, count, activeCal); }
  function workdaysInclusive(a, b) { return JG.workdaysInclusive(a, b, activeCal); }
  function workdayDiff(a, b) { return JG.workdayDiff(a, b, activeCal); }
  function isWorkdayDay(n) { return JG.isWorkday(n, activeCal); }
  function startOfWeekMonday(n) { return JG.startOfWeek(n, activeWeekStart); }
  function workdayVariance(aStr, bStr) {
    const a = dayFromStr(aStr), b = dayFromStr(bStr);
    if (a === null || b === null) return null;
    return signedWorkdayDiff(a, b, activeCal);
  }

  // ---------- small helpers ----------

  const $id = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const escAttr = esc;
  const pad2 = n => String(n).padStart(2, '0');

  // ---------- DOM refs ----------

  const welcomeEl = $id('welcome');
  const newProjName = $id('newProjName');
  const newProjStart = $id('newProjStart');
  const newBlankBtn = $id('newBlankBtn');
  const newSampleBtn = $id('newSampleBtn');
  const newTemplateSel = $id('newTemplate');
  const newTemplateBtn = $id('newTemplateBtn');
  const welcomeImportBtn = $id('welcomeImportBtn');
  const recentList = $id('recentList');
  const welcomeTheme = $id('welcomeTheme');

  const brandHome = $id('brandHome');
  const projectNameInput = $id('projectName');
  const btnUndo = $id('btnUndo');
  const btnRedo = $id('btnRedo');
  const btnSaveJson = $id('btnSaveJson');
  const btnLoadJson = $id('btnLoadJson');
  const btnHome = $id('btnHome');
  const btnTheme = $id('btnTheme');
  const btnHelp = $id('btnHelp');
  const storageNotice = $id('storageNotice');

  const btnExport = $id('btnExport');
  const btnData = $id('btnData');
  const btnSettings = $id('btnSettings');
  const btnUiOut = $id('btnUiOut');
  const btnUiIn = $id('btnUiIn');

  const btnAddTask = $id('btnAddTask');
  const btnIndent = $id('btnIndent');
  const btnOutdent = $id('btnOutdent');
  const btnLinkPrev = $id('btnLinkPrev');
  const btnUnlink = $id('btnUnlink');
  const btnDelete = $id('btnDelete');
  const btnCritical = $id('btnCritical');
  const btnLabels = $id('btnLabels');
  const btnZoomOut = $id('btnZoomOut');
  const zoomSelect = $id('zoomSelect');
  const btnZoomIn = $id('btnZoomIn');
  const btnZoomFit = $id('btnZoomFit');
  const btnToday = $id('btnToday');
  const btnColumns = $id('btnColumns');
  const durFormat = $id('durFormat');
  const taskSearchInput = $id('taskSearch');
  const taskFilterSel = $id('taskFilter');
  const phaseFilterSel = $id('phaseFilter');
  const groupTasksSel = $id('groupTasks');
  const btnExpandAll = $id('btnExpandAll');
  const btnCollapseAll = $id('btnCollapseAll');
  const csvFileInput = $id('csvFile');

  const workspace = $id('workspace');
  const tablePane = $id('tablePane');
  const tableInner = $id('tableInner');
  const tableHeader = $id('tableHeader');
  const tableRows = $id('tableRows');
  const splitter = $id('splitter');
  const chartPane = $id('chartPane');
  const timeline = $id('timeline');
  const chartHeader = $id('chartHeader');
  const hdrTop = $id('hdrTop');
  const hdrBottom = $id('hdrBottom');
  const chartBody = $id('chartBody');

  const statusLeft = $id('statusLeft');
  const statusMid = $id('statusMid');
  const statusRight = $id('statusRight');

  const contextMenu = $id('contextMenu');
  const barTooltip = $id('barTooltip');
  const modalRoot = $id('modalRoot');
  const modalCard = $id('modalCard');
  const toastsRoot = $id('toasts');
  const importFile = $id('importFile');

  // ---------- constants ----------

  const ROW_H = 36;
  const HEADER_H = 52;

  function durationFactors() {
    const w = JG.workdaysPerWeek(activeCal);
    return { d: 1, w: w, m: w * 4 };
  }
  const UI_SCALE_MIN = 0.75;
  const UI_SCALE_MAX = 1.35;
  const UI_SCALE_STEP = 0.05;

  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // ---------- state ----------

  let project = null;        // active project object
  let derived = null;        // scheduling info from computeSchedule
  let selectedId = null;     // primary selected task (toolbar / details)
  let selectedIds = new Set(); // all selected task ids (Ctrl / Shift multi-selection)
  let selectionAnchorId = null; // anchor for Shift+click range selection
  let undoStack = [];
  let redoStack = [];
  let saveTimer = null;
  let saveChain = Promise.resolve();
  let editEpoch = 0;
  let browserDirty = false;
  let saveState = 'saved'; // saved | pending | error | conflict
  let saveError = '';
  let currentBackup = null;
  let previousSnapshot = null;
  let lastRange = null;      // { start, end, px } of the last chart render
  let pendingScrollAnchor = null; // { day, offsetX } after zoom
  let pendingFocus = null;   // { id, field } after table re-render
  let renderCache = null;    // per-render cache during renderAll()
  let modalPrevFocus = null; // element focused prior to opening modal
  let drag = null;
  let rowDrag = null;
  let colDrag = null;
  let linkDrag = null;
  let menuCtx = null;
  let storageWarned = false;
  let uiScale = 1;
  let taskSearch = '';
  let taskFilter = 'all';
  let taskPhase = '';
  let groupBy = 'none';
  let rowClipboard = [];
  let lastPhaseSig = '';

  // ---------- icons ----------

  const ICON_PATHS = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
    pencil: '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l4 4"/>',
    diamond: '<path d="M12 2.5l8.5 9.5L12 21.5 3.5 12z"/>',
    indent: '<path d="M3 5h18M11 12h10M3 19h18"/><path d="M3 9l4 3-4 3z" fill="currentColor" stroke="none"/>',
    outdent: '<path d="M3 5h18M11 12h10M3 19h18"/><path d="M7 9L3 12l4 3z" fill="currentColor" stroke="none"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    unlink: '<path d="M8.5 15.5L7 17a4 4 0 0 1-5.66-5.66l1.5-1.5"/><path d="M15.5 8.5L17 7a4 4 0 0 1 5.66 5.66l-1.5 1.5"/><path d="M4 4l16 16"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    square: '<rect x="4" y="4" width="16" height="16" rx="3"/>',
    chevronRight: '<path d="M9 6l6 6-6 6"/>',
    chevronDown: '<path d="M6 9l6 6 6-6"/>',
    zap: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
    arrowUp: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    arrowDown: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
    note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
    pin: '<path d="M9 4h6l-1 6 3 3H7l3-3-1-6z"/><path d="M12 13v7"/>',
    rotate: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3"/><path d="M7 21v-7h10v7"/>',
    openFolder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3z"/><path d="M4 10h17l-2.1 8.2a2 2 0 0 1-1.9 1.4H6.1a2 2 0 0 1-1.9-1.4z"/><path d="M8 14h8M8 17h5"/>',
    folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
    layout: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M3 10h6"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.6 2.6 0 1 1 4.2 2c-.9.6-1.7 1.1-1.7 2.2M12 17h.01"/>',
    undo: '<path d="M8 5L3 10l5 5"/><path d="M3 10h11a5 5 0 0 1 0 10h-3"/>',
    redo: '<path d="M16 5l5 5-5 5"/><path d="M21 10H10a5 5 0 0 0 0 10h3"/>',
    zoomIn: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6M11 8v6"/>',
    zoomOut: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6"/>',
    columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>',
    subtask: '<path d="M6 4v9a3 3 0 0 0 3 3h11"/><path d="M16 12l4 4-4 4"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 9v5M12 17h.01"/>',
    grip: '<g fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></g>',
    uiIn: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3M12 8v6M9 11h6"/>',
    uiOut: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3M9 11h6"/>',
    tag: '<path d="M20.6 13.4L12 22 3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/>',
    pdf: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 16h2a1 1 0 0 0 0-2H8v4M13 14v4h1.5a1.5 1.5 0 0 0 1.5-1.5v-1a1.5 1.5 0 0 0-1.5-1.5H13z"/>',
    droplet: '<path d="M12 2.7s6.5 6.6 6.5 11.3a6.5 6.5 0 0 1-13 0C5.5 9.3 12 2.7 12 2.7z"/>',
    table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.55-1.1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.14.37.5.62.9.68H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1.32z"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 7v5l3 2"/>',
    baseline: '<path d="M5 3v18"/><path d="M5 4h12l-2 4 2 4H5"/>',
    filter: '<path d="M3 5h18l-7 8v5l-4 2v-7z"/>',
  };

  function icon(name, size) {
    const s = size || 16;
    const body = ICON_PATHS[name] || ICON_PATHS.info;
    return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  function hydrateIcons() {
    document.querySelectorAll('[data-icon]').forEach(el => {
      if (el.dataset.iconDone) return;
      el.dataset.iconDone = '1';
      el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, 16));
    });
  }

  // ---------- date formatting ----------

  function dateParts(n) {
    const d = new Date(n * DAY_MS);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), w: d.getUTCDay() };
  }
  function fmtShort(n) { const p = dateParts(n); return `${MONTHS_SHORT[p.m]} ${p.d}`; }
  function fmtFull(n) { const p = dateParts(n); return `${WDAYS[p.w]}, ${MONTHS_SHORT[p.m]} ${p.d}, ${p.y}`; }
  function fmtLocaleDate(n) {
    try { return new Date(n * DAY_MS).toLocaleDateString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' }); }
    catch (e) { return strFromDay(n); }
  }
  function fmtDay(n) {
    if (n === null || n === undefined) return '';
    const mode = project && project.ui ? (project.ui.dateFormat || 'locale') : 'locale';
    const p = dateParts(n);
    if (mode === 'iso') return `${p.y}-${String(p.m + 1).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
    if (mode === 'us') return `${String(p.m + 1).padStart(2, '0')}/${String(p.d).padStart(2, '0')}/${p.y}`;
    if (mode === 'eu') return `${String(p.d).padStart(2, '0')}/${String(p.m + 1).padStart(2, '0')}/${p.y}`;
    return fmtLocaleDate(n);
  }
  function fmtDateStr(s) {
    const d = dayFromStr(s);
    return d === null ? String(s || '') : fmtDay(d);
  }
  function dateCellHtml(cls, field, iso, title) {
    const shown = iso ? fmtDateStr(iso) : '—';
    return `<div class="cell ${cls} date-cell"><span class="date-display${iso ? '' : ' empty'}">${esc(shown)}</span><input class="cell-input date" type="date" data-field="${field}" value="${escAttr(iso || '')}" title="${escAttr(title)}"></div>`;
  }
  function hoursTickLabels() {
    const hpd = project && project.ui ? clamp(Number(project.ui.hoursPerDay) || 8, 1, 24) : 8;
    const start = 8; // working day starts at 08:00
    const out = [];
    for (let k = 0; k < 4; k++) {
      const mins = Math.round((start + (hpd * k) / 4) * 60);
      const hh = Math.floor(mins / 60) % 24;
      const mm = mins % 60;
      out.push(`${pad2(hh)}:${pad2(mm)}`);
    }
    return out;
  }

  function durationParts(days, unit) {
    const d = Math.max(0, Math.round(Number(days) || 0));
    const u = (unit === 'w' || unit === 'm') ? unit : 'd';
    const factors = durationFactors();
    const v = d / factors[u];
    const num = Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
    return { num: num, unit: u, text: num + u };
  }

  function formatDuration(days, unit) {
    return durationParts(days, unit).text;
  }

  function parseDurationInput(text, defaultUnit) {
    return CSV.parseDurationString(text, defaultUnit, activeCal);
  }
  function formatUpdated(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return 'Unknown date';
    try { return d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); }
    catch (e) { return d.toLocaleString(); }
  }

  // ---------- toasts ----------

  function toast(msg, type) {
    const kind = type || 'info';
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    const ico = kind === 'ok' ? 'check' : kind === 'err' ? 'alert' : 'info';
    el.innerHTML = `<span class="toast-ico">${icon(ico, 15)}</span><span>${esc(msg)}</span>`;
    toastsRoot.appendChild(el);
    while (toastsRoot.children.length > 4) toastsRoot.removeChild(toastsRoot.firstChild);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 240);
    }, 2800);
  }

  // ---------- modal (with focus trap, focus restoration, and styled confirmation) ----------

  function modalFocusable() {
    return Array.from(modalCard.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      .filter(el => el.offsetParent !== null || el.getClientRects().length > 0);
  }

  function trapModalFocus(ev) {
    if (!isModalOpen() || ev.key !== 'Tab') return;
    const list = modalFocusable();
    if (!list.length) { ev.preventDefault(); return; }
    const first = list[0], last = list[list.length - 1];
    const cur = document.activeElement;
    if (ev.shiftKey) {
      if (cur === first || !modalCard.contains(cur)) { ev.preventDefault(); last.focus(); }
    } else {
      if (cur === last || !modalCard.contains(cur)) { ev.preventDefault(); first.focus(); }
    }
  }

  function openModal(buildFn, cls) {
    closeContextMenu();
    if (modalRoot.hidden) modalPrevFocus = document.activeElement;
    modalCard.className = 'modal-card' + (cls ? ' ' + cls : '');
    modalCard.innerHTML = '';
    buildFn(modalCard);
    modalRoot.hidden = false;
    if (!modalCard.contains(document.activeElement)) {
      const list = modalFocusable();
      if (list.length) list[0].focus();
    }
  }
  function closeModal() {
    if (modalRoot.hidden) return;
    modalRoot.hidden = true;
    modalCard.innerHTML = '';
    modalCard.className = 'modal-card';
    const prev = modalPrevFocus;
    modalPrevFocus = null;
    if (prev && document.contains(prev) && typeof prev.focus === 'function') {
      try { prev.focus({ preventScroll: true }); } catch (e) { prev.focus(); }
    }
  }
  function isModalOpen() { return !modalRoot.hidden; }

  function openConfirmModal(opts) {
    const o = opts || {};
    openModal(card => {
      card.innerHTML = `
        <div class="modal-head">
          <span class="modal-ico">${icon(o.danger ? 'alert' : 'info', 20)}</span>
          <h3 class="modal-title">${esc(o.title || 'Confirm')}</h3>
          <button class="icon-btn" type="button" data-close-modal title="Close" aria-label="Close">${icon('x', 16)}</button>
        </div>
        <p style="margin:6px 0 18px;color:var(--text-2);line-height:1.5">${esc(o.message || 'Are you sure?')}</p>
        <div class="modal-actions">
          <span class="spacer"></span>
          <button class="btn" type="button" id="confirmCancel" data-close-modal>${esc(o.cancelLabel || 'Cancel')}</button>
          <button class="btn ${o.danger ? 'danger' : 'primary'}" type="button" id="confirmOk">${esc(o.confirmLabel || 'Confirm')}</button>
        </div>`;
      const okBtn = card.querySelector('#confirmOk');
      okBtn.addEventListener('click', () => {
        closeModal();
        if (typeof o.onConfirm === 'function') o.onConfirm();
      });
      okBtn.focus();
    });
  }

  // ---------- context menu (with keyboard navigation) ----------

  function openContextMenu(x, y, build) {
    menuCtx = { x, y, build, flat: [], subEl: null };
    renderMenuItems();
    contextMenu.classList.add('open');
    positionMenu();
  }

  function closeContextMenu() {
    menuCtx = null;
    contextMenu.classList.remove('open');
    contextMenu.innerHTML = '';
  }

  function refreshMenu() {
    if (!menuCtx) return;
    renderMenuItems();
    positionMenu();
  }

  function renderMenuItems() {
    if (!menuCtx) return;
    const items = menuCtx.build() || [];
    const flat = [];
    contextMenu.innerHTML = buildMenuHtml(items, flat);
    menuCtx.flat = flat;
    menuCtx.subEl = null;
  }

  function menuActionableItems(container) {
    return Array.from((container || contextMenu).children)
      .filter(el => el.matches('.menu-item[data-menu-idx]:not(.disabled)'));
  }

  function setMenuKbdFocus(el) {
    contextMenu.querySelectorAll('.menu-item.kbd-focus').forEach(x => x.classList.remove('kbd-focus'));
    if (el) el.classList.add('kbd-focus');
  }

  function handleContextMenuKey(ev) {
    if (!menuCtx || !contextMenu.classList.contains('open')) return false;
    const container = menuCtx.subEl || contextMenu;
    const items = menuActionableItems(container);
    const cur = container.querySelector(':scope > .menu-item.kbd-focus');
    const curIdx = cur ? items.indexOf(cur) : -1;

    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!items.length) return true;
      const step = ev.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = curIdx < 0 ? (step > 0 ? 0 : items.length - 1) : (curIdx + step + items.length) % items.length;
      setMenuKbdFocus(items[nextIdx]);
      return true;
    }
    if (ev.key === 'ArrowRight') {
      if (cur && cur.classList.contains('has-sub')) {
        const sub = cur.querySelector(':scope > .menu-sub');
        if (sub) {
          ev.preventDefault();
          sub.style.display = 'block';
          menuCtx.subEl = sub;
          const subItems = menuActionableItems(sub);
          if (subItems.length) setMenuKbdFocus(subItems[0]);
          return true;
        }
      }
      return false;
    }
    if (ev.key === 'ArrowLeft') {
      if (menuCtx.subEl) {
        ev.preventDefault();
        const parentItem = menuCtx.subEl.parentElement;
        menuCtx.subEl.style.display = '';
        menuCtx.subEl = null;
        if (parentItem && parentItem.classList.contains('menu-item')) setMenuKbdFocus(parentItem);
        return true;
      }
      return false;
    }
    if (ev.key === 'Enter' || ev.key === ' ') {
      if (!cur) return false;
      ev.preventDefault();
      if (cur.classList.contains('has-sub')) {
        const sub = cur.querySelector(':scope > .menu-sub');
        if (sub) {
          sub.style.display = 'block';
          menuCtx.subEl = sub;
          const subItems = menuActionableItems(sub);
          if (subItems.length) setMenuKbdFocus(subItems[0]);
        }
        return true;
      }
      const item = menuCtx.flat[Number(cur.dataset.menuIdx)];
      if (item && !item.disabled && typeof item.action === 'function') {
        const keep = !!item.keepOpen;
        item.action();
        if (keep) refreshMenu();
        else closeContextMenu();
      }
      return true;
    }
    return false;
  }

  function buildMenuHtml(items, flat) {
    let html = '';
    function renderList(list) {
      for (const it of list) {
        if (!it) continue;
        if (it.separator) { html += '<div class="menu-sep"></div>'; continue; }
        if (it.palette) {
          html += `<div class="menu-item menu-palette" role="group" aria-label="${escAttr(it.label)}">`;
          html += `<span class="menu-icon">${it.icon ? icon(it.icon, 15) : ''}</span>`;
          html += `<span class="menu-label">${esc(it.label)}</span>`;
          html += '<span class="menu-palette-row">';
          for (const opt of it.palette) {
            const optIdx = flat.length;
            flat.push(opt);
            const swCls = 'menu-swatch' + (opt.checked ? ' selected' : '') + (opt.disabled ? ' disabled' : '');
            html += `<button type="button" class="${swCls}" data-menu-idx="${optIdx}" title="${escAttr(opt.label)}" aria-label="${escAttr(opt.label)}" style="--sw:${escAttr(opt.swatch)}"></button>`;
          }
          html += '</span></div>';
          continue;
        }
        const idx = flat.length;
        flat.push(it);
        const cls = 'menu-item' + (it.disabled ? ' disabled' : '') + (it.danger ? ' danger' : '') + (it.submenu ? ' has-sub' : '');
        html += `<div class="${cls}" data-menu-idx="${idx}" role="menuitem">`;
        if (it.swatch) html += `<span class="menu-icon"><span class="swatch" style="background:${escAttr(it.swatch)}"></span></span>`;
        else html += `<span class="menu-icon">${it.icon ? icon(it.icon, 15) : ''}</span>`;
        html += `<span class="menu-label">${esc(it.label)}</span>`;
        if (it.checked) html += `<span class="menu-check">${icon('check', 14)}</span>`;
        if (it.hint) html += `<span class="menu-hint">${esc(it.hint)}</span>`;
        if (it.submenu) html += `<span class="menu-arrow">${icon('chevronRight', 13)}</span>`;
        if (it.submenu) {
          html += '<div class="menu-sub">';
          renderList(it.submenu);
          html += '</div>';
        }
        html += '</div>';
      }
    }
    renderList(items);
    return html;
  }

  function positionMenu() {
    if (!menuCtx) return;
    const s = uiScale || 1;
    const rect = contextMenu.getBoundingClientRect();
    const rectW = rect.width / s, rectH = rect.height / s;
    const vw = window.innerWidth / s, vh = window.innerHeight / s;
    let left = menuCtx.x / s, top = menuCtx.y / s;
    if (left + rectW > vw - 8) left = vw - rectW - 8;
    if (top + rectH > vh - 8) top = vh - rectH - 8;
    left = Math.max(8, left);
    top = Math.max(8, top);
    contextMenu.style.left = left + 'px';
    contextMenu.style.top = top + 'px';
    contextMenu.classList.toggle('sub-left', left + rectW + 200 > vw);
  }

  // ---------- theme ----------

  function currentTheme() {
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  }
  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    store.set(STORAGE.theme, t);
    document.querySelectorAll('.theme-toggle').forEach(btn => {
      btn.innerHTML = icon(t === 'dark' ? 'sun' : 'moon', 16);
      btn.title = t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
      btn.setAttribute('aria-label', btn.title);
    });
  }
  function toggleTheme() { applyTheme(currentTheme() === 'dark' ? 'light' : 'dark'); }

  // ---------- whole-interface zoom ----------

  function updateUiScaleButtons() {
    const pct = Math.round(uiScale * 100);
    if (btnUiOut) {
      btnUiOut.title = `Interface zoom out (currently ${pct}%)`;
      btnUiOut.disabled = uiScale <= UI_SCALE_MIN + 1e-9;
    }
    if (btnUiIn) {
      btnUiIn.title = `Interface zoom in (currently ${pct}%)`;
      btnUiIn.disabled = uiScale >= UI_SCALE_MAX - 1e-9;
    }
  }

  function applyUiScale(scale) {
    const snapped = Math.round(scale / UI_SCALE_STEP) * UI_SCALE_STEP;
    const clamped = Math.round(clamp(snapped, UI_SCALE_MIN, UI_SCALE_MAX) * 100) / 100;
    uiScale = clamped;
    document.documentElement.style.setProperty('--ui-scale', String(uiScale));
    store.set(STORAGE.uiScale, String(uiScale));
    updateUiScaleButtons();
  }

  function setUiScale(scale) {
    const prev = uiScale;
    applyUiScale(scale);
    if (uiScale === prev) return;
    closeContextMenu();
    if (project && derived) {
      applyTableWidth();
      renderChart();
      tablePane.scrollTop = chartPane.scrollTop;
    }
  }

  // ---------- templates / phase filter / version history / baseline ----------

  function populateTemplateSelect() {
    const sel = $id('newTemplate');
    if (!sel) return;
    const prev = sel.value;
    const opts = [
      ['sample', 'Sample — Website Redesign'],
      ...Object.keys(BUILTIN_TEMPLATES).map(k => [k, BUILTIN_TEMPLATES[k].label]),
      ['blank', 'Blank project'],
    ];
    const users = loadUserTemplates();
    let html = opts.map(([v, l]) => `<option value="${escAttr(v)}">${esc(l)}</option>`).join('');
    if (users.length) {
      html += '<optgroup label="My templates">' + users.map(u => `<option value="user:${escAttr(u.id)}">${esc(u.name || 'Template')}</option>`).join('') + '</optgroup>';
    }
    sel.innerHTML = html;
    if (prev && Array.from(sel.options).some(o => o.value === prev)) sel.value = prev;
  }

  function populatePhaseFilter() {
    if (!phaseFilterSel) return;
    if (!project) {
      if (lastPhaseSig !== '') {
        lastPhaseSig = '';
        phaseFilterSel.innerHTML = '<option value="">All phases</option>';
      }
      phaseFilterSel.value = '';
      return;
    }
    const a = renderCache ? renderCache.structure : ((derived && derived.structure) || analyzeStructure(project.tasks));
    let list = project.tasks.filter(t => t.level === 0 && a.summaryIds.has(t.id));
    if (!list.length) list = project.tasks.filter(t => t.level === 0);
    const sig = list.map(t => t.id + ':' + t.name).join('|');
    if (sig !== lastPhaseSig) {
      lastPhaseSig = sig;
      phaseFilterSel.innerHTML = '<option value="">All phases</option>' +
        list.map(t => `<option value="${escAttr(t.id)}">${esc(t.name)}</option>`).join('');
    }
    if (taskPhase && !list.some(t => t.id === taskPhase)) taskPhase = '';
    phaseFilterSel.value = taskPhase;
  }

  function saveCurrentAsTemplate(name) {
    if (!project) return false;
    const nm = String(name || '').trim() || project.name || 'Template';
    const data = JSON.parse(JSON.stringify(project));
    delete data.id;
    const list = loadUserTemplates();
    list.unshift({ id: uid('tp'), name: nm.slice(0, 100), createdAt: new Date().toISOString(), data: data });
    saveUserTemplates(list.slice(0, 30));
    populateTemplateSelect();
    return true;
  }

  function pushHistorySnapshot(opts) {
    if (!project) return Promise.resolve(false);
    return ST.pushHistorySnapshot(project, opts);
  }

  function restorePreviousCopy() {
    if (!project || !previousSnapshot) return;
    const prev = normalizeProject(previousSnapshot);
    prev.id = project.id;
    prev.revision = Number(project.revision) || 0;
    const currentName = project.name;
    openConfirmModal({
      title: 'Restore previous copy',
      message: `Replace “${currentName}” with the previous browser copy? You can still press Ctrl+Z after restoring.`,
      confirmLabel: 'Restore previous copy',
      onConfirm: () => {
        change(() => {
          project = prev;
          pruneSelectionExisting();
        });
        toast('Previous copy restored — press Ctrl+Z to undo', 'ok');
      },
    });
  }

  function restoreHistoryItem(index) {
    if (!project) return;
    const list = loadHistory(project.id);
    const item = list[index];
    if (!item) return;
    try {
      const parsed = JSON.parse(item.data);
      parsed.id = project.id;
      const restored = normalizeProject(parsed);
      restored.revision = Number(project.revision) || 0;
      const nextUi = Object.assign({}, project.ui);
      for (const k of UNDO_UI_FIELDS) {
        if (restored.ui && restored.ui[k] !== undefined) nextUi[k] = restored.ui[k];
      }
      restored.ui = nextUi;
      closeModal();
      change(() => {
        project = restored;
        pruneSelectionExisting();
      });
      toast('Version restored from history — press Ctrl+Z to undo', 'ok');
    } catch (e) { toast('Could not restore that version', 'err'); }
  }

  function saveBaseline() {
    if (!project) return;
    const tasks = {};
    for (const t of project.tasks) tasks[t.id] = { start: t.start, finish: t.finish, dur: t.dur };
    change(() => {
      project.baseline = { savedAt: new Date().toISOString(), tasks: tasks };
      project.ui.showBaseline = true;
    });
    toast('Baseline saved', 'ok');
  }
  function clearBaseline() {
    if (!project || !project.baseline) return;
    change(() => { project.baseline = null; });
    toast('Baseline cleared', 'info');
  }

  function openProject(raw, opts) {
    let p;
    try { p = normalizeProject(raw); }
    catch (err) { toast((err && err.message) || 'Invalid project', 'err'); return; }
    const o = opts || {};

    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    project = p;
    previousSnapshot = o.previous ? normalizeProject(o.previous) : null;
    currentBackup = o.backup || null;
    browserDirty = false;
    saveState = 'saved';
    saveError = '';
    editEpoch += 1;
    store.set(STORAGE.lastProject, p.id);
    refreshCalendar();
    selectOnly(null);
    undoStack = [];
    redoStack = [];
    lastRange = null;
    pendingScrollAnchor = null;
    pendingFocus = null;
    drag = null;
    linkDrag = null;
    taskSearch = '';
    taskFilter = 'all';
    taskPhase = '';
    groupBy = 'none';
    lastPhaseSig = '';

    hideWelcome();
    applyTableWidth();
    chartPane.scrollLeft = 0;
    chartPane.scrollTop = 0;
    tablePane.scrollLeft = 0;
    tablePane.scrollTop = 0;
    derived = computeSchedule(project);
    renderAll();
    scrollToScheduleStart();
    updateTitle();
    syncSaveUI();
    requestAnimationFrame(() => { applyTableWidth(); });
  }

  function scrollToScheduleStart() {
    if (!project || !lastRange) return;
    let minDay = dayFromStr(project.startDate);
    for (const t of project.tasks) {
      const d = dayFromStr(t.start);
      if (d !== null && (minDay === null || d < minDay)) minDay = d;
    }
    if (minDay === null) return;
    chartPane.scrollLeft = Math.max(0, (minDay - lastRange.start) * lastRange.px - 24);
  }

  function hideWelcome() { welcomeEl.hidden = true; }

  function clearPlanner() {
    tableHeader.innerHTML = '';
    tableRows.innerHTML = '';
    tableInner.style.minWidth = '';
    hdrTop.innerHTML = '';
    hdrBottom.innerHTML = '';
    chartHeader.style.width = '';
    chartBody.innerHTML = '';
    chartBody.style.width = '';
    chartBody.style.height = '';
    chartBody.style.removeProperty('--px');
    timeline.style.width = '';
    tablePane.style.width = '';
    statusLeft.textContent = 'J-GANTT ready';
    statusMid.textContent = '';
    statusRight.textContent = '';
  }

  function leaveProjectForHome() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    store.del(STORAGE.lastProject);
    project = null;
    derived = null;
    previousSnapshot = null;
    currentBackup = null;
    browserDirty = false;
    saveState = 'saved';
    saveError = '';
    editEpoch += 1;
    refreshCalendar();
    selectOnly(null);
    undoStack = [];
    redoStack = [];
    lastRange = null;
    pendingScrollAnchor = null;
    pendingFocus = null;
    drag = null;
    linkDrag = null;
    taskSearch = '';
    taskFilter = 'all';
    taskPhase = '';
    groupBy = 'none';
    lastPhaseSig = '';
    clearPlanner();
    syncSaveUI();
    showWelcome();
  }

  function showWelcome() {
    closeContextMenu();
    closeModal();
    renderWelcome();
    welcomeEl.hidden = false;
    updateToolbarState();
    requestAnimationFrame(() => {
      if (welcomeEl.hidden) return;
      if (newProjName) { newProjName.focus(); newProjName.select(); }
    });
  }

  // ---------- saving, backup state, and conflict handling ----------

  function warnStorage() {
    if (storageWarned) return;
    storageWarned = true;
    toast('Browser autosave failed — download a JSON copy from the Save button', 'err');
  }

  function renderStorageNotice() {
    if (!storageNotice) return;
    const info = getPersistenceInfo();
    let message = '';
    let action = '';
    if (saveState === 'conflict') {
      message = 'Autosave paused: this project changed in another tab or window.';
      action = 'resolve';
    } else if (saveState === 'error') {
      message = 'Browser autosave failed' + (saveError ? ': ' + saveError : '') + '. Download a JSON copy before closing.';
      action = 'retry';
    } else if (info.mode === 'localstorage') {
      message = 'IndexedDB is unavailable. Autosave is using the limited localStorage fallback, so keep downloading JSON backups.';
    } else if (info.mode === 'memory') {
      message = 'Browser autosave is unavailable. Download a JSON backup before closing this tab.';
    }
    const sig = message + '|' + action;
    if (storageNotice._jgSig === sig) return;
    storageNotice._jgSig = sig;
    storageNotice.hidden = !message;
    storageNotice.innerHTML = message
      ? `<span>${esc(message)}</span>${action ? `<button class="btn small" type="button" data-storage-action="${action}">${action === 'resolve' ? 'Resolve' : 'Retry'}</button>` : ''}`
      : '';
  }

  function syncSaveUI() {
    if (!btnSaveJson) return;
    const hash = project ? contentHash(project) : '';
    const backed = !!project && !!currentBackup && currentBackup.hash === hash;
    btnSaveJson.classList.toggle('has-unsaved', !!project && !backed);
    btnSaveJson.classList.toggle('save-error', saveState === 'error' || saveState === 'conflict');
    btnSaveJson.classList.toggle('saving', saveState === 'pending');
    let title = 'Open a project to save a JSON copy (Ctrl+S)';
    if (project) {
      if (saveState === 'conflict') title = 'Autosave paused — this project changed in another tab. Resolve the conflict before continuing';
      else if (saveState === 'error') title = 'Browser autosave failed — download a JSON backup now (Ctrl+S)';
      else if (saveState === 'pending') title = 'Saving in this browser… Ctrl+S downloads a JSON copy';
      else if (!backed) title = 'Saved in this browser — not backed up since the latest change. Click to download a JSON copy (Ctrl+S)';
      else title = 'A JSON backup was downloaded for this version. Click to download another (Ctrl+S)';
    }
    btnSaveJson.title = title;
    btnSaveJson.setAttribute('aria-label', project ? 'Save project as a JSON file' : 'Save project');
    renderStorageNotice();
  }

  function scheduleSave() {
    if (!project) return;
    editEpoch += 1;
    browserDirty = true;
    if (saveTimer) clearTimeout(saveTimer);
    if (saveState === 'conflict') {
      saveTimer = null;
      syncSaveUI();
      return;
    }
    saveState = 'pending';
    saveTimer = setTimeout(() => { saveTimer = null; saveProjectNow(); }, 300);
    syncSaveUI();
  }

  function saveProjectNow(opts) {
    const o = opts || {};
    if (!project) return Promise.resolve({ ok: false });
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    const queued = saveChain.then(async () => {
      if (!project) return { ok: false };
      if (saveState === 'conflict' && !o.force) return { ok: false, conflict: true };
      if (!browserDirty && !o.force) {
        syncSaveUI();
        return { ok: true, skipped: true };
      }
      const active = project;
      const epoch = editEpoch;
      active.updatedAt = new Date().toISOString();
      saveState = 'pending';
      saveError = '';
      syncSaveUI();
      const expectedRevision = Number.isInteger(active.revision) ? active.revision : 0;
      let res;
      try {
        res = await saveProjectRecord(active, {
          expectedRevision,
          forceHistory: !!o.forceHistory,
          manual: !!o.manual,
        });
      } catch (err) {
        res = { ok: false, error: (err && err.message) || 'Browser save failed' };
      }
      if (res && res.ok) {
        active.revision = res.revision;
        previousSnapshot = res.previous || null;
        if (project === active) {
          if (epoch !== editEpoch) {
            browserDirty = true;
            scheduleSave();
          } else {
            browserDirty = false;
            saveState = 'saved';
            saveError = '';
          }
          syncSaveUI();
        }
      } else if (res && res.conflict) {
        if (project === active) {
          browserDirty = true;
          saveState = 'conflict';
          saveError = 'Another tab or window changed this project';
          syncSaveUI();
          showSaveConflict();
        }
      } else {
        if (project === active) {
          browserDirty = true;
          saveState = 'error';
          saveError = (res && res.error) || 'Browser save failed';
          syncSaveUI();
          warnStorage();
        }
      }
      return res || { ok: false, error: 'Browser save failed' };
    });
    saveChain = queued.catch(() => {});
    return queued.catch(err => ({ ok: false, error: (err && err.message) || String(err) }));
  }

  async function flushProjectSave() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    await saveChain;
    if (project && browserDirty && saveState !== 'conflict') {
      await saveProjectNow();
      await saveChain;
    }
    return { ok: !browserDirty && saveState !== 'error' && saveState !== 'conflict' };
  }

  function guardUnsavedAnd(proceed) {
    if (!project) { proceed(); return; }
    flushProjectSave().then(() => {
      if (!browserDirty && saveState !== 'error' && saveState !== 'conflict') { proceed(); return; }
      const conflict = saveState === 'conflict';
      openConfirmModal({
        title: conflict ? 'This tab has an unresolved save conflict' : 'Latest changes were not saved in this browser',
        message: conflict
          ? 'Another tab or window changed this project. Continuing will discard this tab’s unsaved changes. Use the Save button to download a copy first if you need them.'
          : 'Browser autosave did not accept the latest changes. Use the Save button to download a JSON copy first if you need them. Continue anyway?',
        confirmLabel: 'Continue anyway',
        cancelLabel: 'Stay',
        danger: true,
        onConfirm: () => proceed(),
      });
    });
  }

  function goHome() {
    if (!project) return;
    guardUnsavedAnd(leaveProjectForHome);
  }

  function cloneAsNewProject(source, suffix) {
    const copy = normalizeProject(JSON.parse(JSON.stringify(source)));
    copy.id = uid('p');
    copy.revision = 0;
    copy.createdAt = new Date().toISOString();
    copy.updatedAt = new Date().toISOString();
    if (suffix) copy.name = (copy.name + suffix).slice(0, 120);
    return copy;
  }

  function downloadProjectBlob(jsonStr, filename) {
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Firefox may start reading a blob URL after the click handler has returned.
    // Revoking after 60 seconds avoids cancelling large or slow downloads.
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 60000);
  }

  // Downloading is deliberately the only "save to a file" mechanism. It works in
  // Firefox, Safari, Chrome, and Edge. A browser cannot confirm the user's chosen
  // path, so the UI never says the file itself was overwritten.
  function downloadProjectCopy() {
    if (!project) return false;
    let payload;
    try {
      payload = serializeProjectFile(project, { previous: previousSnapshot });
    } catch (err) {
      toast('Could not prepare the JSON copy: ' + ((err && err.message) || 'serialization failed'), 'err');
      return false;
    }
    const hash = contentHash(project);
    const filename = suggestedProjectFilename(project);
    downloadProjectBlob(payload, filename);
    const backup = { hash, at: new Date().toISOString(), label: 'download' };
    currentBackup = backup;
    setDownloadInfo(project.id, backup).catch(() => {});
    syncSaveUI();
    // A download is not proof that the OS wrote the file. Record only that a
    // download was started, then keep browser autosave doing its own work.
    toast('Download started. Check your Downloads folder — the browser may add “(1)” rather than replace an existing file.', 'info');
    if (browserDirty && saveState !== 'conflict') saveProjectNow();
    return true;
  }

  function openProjectFilePicker() {
    importFile.click();
  }

  function backupFromImportedFile(parsed) {
    return { hash: parsed.checksum, at: new Date().toISOString(), label: 'file' };
  }

  async function replaceBrowserRecordFromFile(parsed) {
    const backup = backupFromImportedFile(parsed);
    const existing = await getProjectRecord(parsed.project.id);
    const res = await adoptProject(parsed.project, {
      overwrite: true,
      previous: existing ? existing.data : parsed.previous,
      backup,
    });
    if (!res.ok) {
      toast('Could not replace the browser copy: ' + (res.error || 'unknown save error'), 'err');
      return;
    }
    previousSnapshot = res.previous || parsed.previous || null;
    currentBackup = backup;
    openProject(parsed.project, { previous: previousSnapshot, backup });
    toast(`Opened the file version of “${parsed.project.name}”. The old browser copy is kept as the previous copy.`, 'ok');
  }

  async function openImportedFileAsCopy(parsed) {
    const copy = cloneAsNewProject(parsed.project, ' (copy)');
    const res = await adoptProject(copy, { previous: null, backup: null });
    if (!res.ok) {
      toast('Could not open the file as a copy: ' + (res.error || 'unknown save error'), 'err');
      return;
    }
    previousSnapshot = null;
    currentBackup = null;
    openProject(copy, { previous: null, backup: null });
    toast(`Opened “${copy.name}” as a separate copy. Your existing browser project was not changed.`, 'ok');
  }

  function showImportConflict(parsed, existing) {
    const trashNote = existing && existing.deletedAt ? 'The browser copy with this identity is currently in Trash. ' : '';
    openModal(card => {
      card.innerHTML = `
        <div class="modal-head">
          <span class="modal-ico">${icon('alert', 20)}</span>
          <h3 class="modal-title">This file matches an existing project</h3>
          <button class="icon-btn" type="button" data-close-modal title="Close" aria-label="Close">${icon('x', 16)}</button>
        </div>
        <p style="margin:6px 0 14px;color:var(--text-2);line-height:1.55">
          The file and the browser copy of “${esc(parsed.project.name)}” have the same project identity but different contents.
          ${trashNote}Choose which copy to keep; the other one will not be silently overwritten.
        </p>
        <div class="modal-actions" style="flex-wrap:wrap">
          <button class="btn" type="button" data-close-modal>Cancel</button>
          <button class="btn danger-ghost" type="button" id="importReplace">Replace browser copy</button>
          <button class="btn primary" type="button" id="importAsCopy">Open file as a copy</button>
        </div>`;
      card.querySelector('#importAsCopy').addEventListener('click', () => {
        closeModal();
        openImportedFileAsCopy(parsed);
      });
      card.querySelector('#importReplace').addEventListener('click', () => {
        closeModal();
        replaceBrowserRecordFromFile(parsed);
      });
      card.querySelector('#importAsCopy').focus();
    });
  }

  async function openImportedProject(parsed, meta) {
    const p = parsed.project;
    const existing = await getProjectRecord(p.id);
    if (existing && !existing.deletedAt && contentHash(existing.data) === contentHash(p)) {
      const backup = backupFromImportedFile(parsed);
      currentBackup = backup;
      setDownloadInfo(existing.id, backup).catch(() => {});
      previousSnapshot = existing.previous || parsed.previous || null;
      openProject(existing.data, { previous: previousSnapshot, backup });
      toast(`Opened “${existing.name}” — it matches the browser copy.`, 'ok');
      return;
    }
    if (existing) {
      showImportConflict(parsed, existing);
      return;
    }
    const backup = backupFromImportedFile(parsed);
    const res = await adoptProject(p, { previous: parsed.previous, backup });
    if (!res.ok) {
      if (res.conflict) {
        const raced = await getProjectRecord(p.id);
        if (raced) { showImportConflict(parsed, raced); return; }
      }
      toast('Could not open the project file: ' + (res.error || 'save failed'), 'err');
      return;
    }
    previousSnapshot = res.previous || parsed.previous || null;
    currentBackup = backup;
    openProject(p, { previous: previousSnapshot, backup });
    const origin = meta && meta.filename ? ` from ${meta.filename}` : '';
    toast(`Opened “${p.name}”${origin}. A browser copy was saved; download a new JSON copy after your next changes.`, 'ok');
  }

  function showSaveConflict() {
    if (!project) return;
    const localName = project.name;
    openModal(card => {
      card.innerHTML = `
        <div class="modal-head">
          <span class="modal-ico">${icon('alert', 20)}</span>
          <h3 class="modal-title">Project changed in another tab or window</h3>
          <button class="icon-btn" type="button" data-close-modal title="Close" aria-label="Close">${icon('x', 16)}</button>
        </div>
        <p style="margin:6px 0 14px;color:var(--text-2);line-height:1.55">
          Autosave from this tab was paused so it cannot overwrite a newer browser copy of “${esc(localName)}”.
          Reload the other copy to discard this tab’s changes, or save this tab as a separate project copy.
        </p>
        <p style="margin:0 0 16px;color:var(--muted);font-size:12px;line-height:1.55">
          You can still download this tab’s current state with the Save button first.
        </p>
        <div class="modal-actions" style="flex-wrap:wrap">
          <button class="btn" type="button" data-close-modal>Decide later</button>
          <button class="btn" type="button" id="conflictReload">Reload other copy</button>
          <button class="btn primary" type="button" id="conflictCopy">Save this tab as a copy</button>
        </div>`;
      card.querySelector('#conflictCopy').addEventListener('click', () => {
        closeModal();
        saveTabAsConflictCopy();
      });
      card.querySelector('#conflictReload').addEventListener('click', () => {
        closeModal();
        loadLatestBrowserCopyForConflict();
      });
      card.querySelector('#conflictCopy').focus();
    });
  }

  async function loadLatestBrowserCopyForConflict() {
    if (!project) return;
    const rec = await getProjectRecord(project.id);
    if (!rec || rec.deletedAt) {
      toast('The other browser copy no longer exists. Choose “Save this tab as a copy” to keep this tab’s work.', 'err');
      showSaveConflict();
      return;
    }
    previousSnapshot = rec.previous || null;
    currentBackup = rec.backup || null;
    openProject(rec.data, { previous: previousSnapshot, backup: currentBackup });
    toast('Reloaded the latest browser copy.', 'ok');
  }

  async function saveTabAsConflictCopy() {
    if (!project) return;
    const copy = cloneAsNewProject(project, ' (copy)');
    const res = await adoptProject(copy, { previous: null, backup: null });
    if (!res.ok) {
      toast('Could not save this tab as a copy: ' + (res.error || 'unknown save error'), 'err');
      return;
    }
    previousSnapshot = null;
    currentBackup = null;
    openProject(copy, { previous: null, backup: null });
    toast('This tab now edits a separate copy. The other browser copy was left unchanged.', 'ok');
  }

  async function restoreLastProject() {
    const id = store.get(STORAGE.lastProject);
    if (!id) return false;
    const rec = await getProjectRecord(id);
    if (!rec || rec.deletedAt) { store.del(STORAGE.lastProject); return false; }
    try {
      previousSnapshot = rec.previous || null;
      currentBackup = rec.backup || null;
      openProject(rec.data, { previous: previousSnapshot, backup: currentBackup });
      return true;
    } catch (err) {
      console.error('Could not restore last project', err);
      store.del(STORAGE.lastProject);
      return false;
    }
  }

  async function loadProjectById(id) {
    const rec = await getProjectRecord(id);
    if (!rec || rec.deletedAt) {
      toast('Project data was not found in browser storage', 'err');
      renderWelcome();
      return;
    }
    try {
      previousSnapshot = rec.previous || null;
      currentBackup = rec.backup || null;
      openProject(rec.data, { previous: previousSnapshot, backup: currentBackup });
      toast('Project reopened', 'ok');
    } catch (err) {
      console.error(err);
      toast('Could not open project — the stored data is corrupted', 'err');
    }
  }

  function deleteRecent(id) {
    const idx = loadIndex();
    const entry = idx.find(e => e.id === id);
    const label = entry ? entry.name : 'this project';
    const backupNote = entry && !(entry.hasBackup && entry.backupHash && entry.backupHash === entry.contentHash)
      ? ' No current downloaded backup is recorded for this project.'
      : '';
    openConfirmModal({
      title: 'Move project to Trash',
      message: `Move “${label}” from this browser to Trash?${backupNote} You can restore it for ${Math.round(ST.TRASH_RETENTION_MS / 86400000)} days. Downloaded JSON files are not affected.`,
      confirmLabel: 'Move to Trash',
      danger: true,
      onConfirm: async () => {
        const ok = await trashProject(id);
        if (!ok) { toast('Could not move the project to Trash', 'err'); return; }
        if (store.get(STORAGE.lastProject) === id) store.del(STORAGE.lastProject);
        renderWelcome();
        toast('Project moved to Trash. You can restore it from the home screen.', 'info');
      },
    });
  }

  async function restoreRecent(id) {
    const ok = await restoreProjectFromTrash(id);
    if (!ok) { toast('Could not restore that project', 'err'); return; }
    renderWelcome();
    toast('Project restored to Reopen a project', 'ok');
  }

  function purgeRecent(id) {
    const entry = loadTrashIndex().find(e => e.id === id);
    const label = entry ? entry.name : 'this project';
    openConfirmModal({
      title: 'Delete permanently',
      message: `Permanently delete “${label}” and its version history? This cannot be undone. Downloaded JSON files are not affected.`,
      confirmLabel: 'Delete permanently',
      danger: true,
      onConfirm: async () => {
        await deleteProjectFromStorage(id);
        renderWelcome();
        toast('Project permanently deleted from this browser', 'info');
      },
    });
  }

  function retryBrowserSave() {
    if (!project || saveState === 'conflict') return;
    browserDirty = true;
    saveState = 'pending';
    saveError = '';
    syncSaveUI();
    saveProjectNow({ force: true });
  }

  // ---------- history ----------

  const UNDO_UI_FIELDS = ['dateFormat', 'weekStart', 'hoursPerDay', 'durationUnit', 'showBaseline'];

  function snapshot() {
    if (!project) return '{}';
    const copy = Object.assign({}, project);
    const settingsUi = {};
    if (project.ui) {
      for (const k of UNDO_UI_FIELDS) settingsUi[k] = project.ui[k];
    }
    copy._settingsUi = settingsUi;
    delete copy.ui;
    return JSON.stringify(copy);
  }

  function restoreSnapshotJson(s) {
    const ui = Object.assign({}, project.ui);
    const data = JSON.parse(s);
    if (data._settingsUi && typeof data._settingsUi === 'object') {
      for (const k of UNDO_UI_FIELDS) {
        if (data._settingsUi[k] !== undefined) ui[k] = data._settingsUi[k];
      }
      delete data._settingsUi;
    }
    data.ui = ui;
    const currentRevision = Number(project.revision) || 0;
    project = normalizeProject(data);
    project.revision = currentRevision;
    refreshCalendar();
  }

  function pushUndo() {
    if (!project) return;
    undoStack.push(snapshot());
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
    updateToolbarState();
  }

  function undo() {
    if (!project || !undoStack.length) return;
    redoStack.push(snapshot());
    const s = undoStack.pop();
    try {
      restoreSnapshotJson(s);
    } catch (err) { toast('Undo failed', 'err'); return; }
    pruneSelectionExisting();
    refresh();
  }

  function redo() {
    if (!project || !redoStack.length) return;
    undoStack.push(snapshot());
    const s = redoStack.pop();
    try {
      restoreSnapshotJson(s);
    } catch (err) { toast('Redo failed', 'err'); return; }
    pruneSelectionExisting();
    refresh();
  }

  function change(fn, opts) {
    if (!project) return;
    if (!opts || opts.history !== false) pushUndo();
    fn();
    refresh();
  }

  // ---------- baseline / actual / variance helpers ----------

  function taskBaseline(t) {
    if (!project || !project.baseline || !project.baseline.tasks) return null;
    return project.baseline.tasks[t.id] || null;
  }
  function remainingDuration(t) {
    const pct = clamp(Number(t.percent) || 0, 0, 100);
    if (pct >= 100 || (t.milestone || t.dur === 0)) return 0;
    return Math.max(0, Math.round((Number(t.dur) || 0) * (100 - pct) / 100));
  }
  function fmtSignedDays(n) {
    if (n === null || n === undefined) return '—';
    if (n === 0) return '0 d';
    return (n > 0 ? '+' : '') + n + ' d';
  }
  function varianceInfo(t) {
    const bl = taskBaseline(t);
    if (!bl) return { bl: null, start: null, finish: null, dur: null };
    const startVar = (bl.start && t.start) ? workdayVariance(bl.start, t.start) : null;
    const finishVar = (bl.finish && t.finish) ? workdayVariance(bl.finish, t.finish) : null;
    const durVar = (bl.dur !== null && bl.dur !== undefined && Number.isFinite(Number(t.dur))) ? Math.round(Number(t.dur) - Number(bl.dur)) : null;
    return { bl: bl, start: startVar, finish: finishVar, dur: durVar };
  }
  function statusDayNumber() {
    if (!project || !project.statusDate) return null;
    return dayFromStr(project.statusDate);
  }
  function isTaskOverdue(t, isSum) {
    if (isSum) return false;
    const sd = statusDayNumber();
    if (sd === null) return false;
    const pct = Number(t.percent) || 0;
    if (pct >= 100) return false;
    const fd = dayFromStr(t.finish);
    return fd !== null && fd < sd;
  }
  function varClass(n) {
    if (n === null || n === undefined || n === 0) return '';
    return n > 0 ? ' var-late' : ' var-early';
  }

  // ---------- selection & structure helpers ----------

  function findTask(id) {
    if (!project || !id) return null;
    if (renderCache && renderCache.byId) return renderCache.byId.get(id) || null;
    return project.tasks.find(t => t.id === id) || null;
  }
  function selectedTask() { return selectedId ? findTask(selectedId) : null; }
  function selectedTaskIds() {
    if (!project) return [];
    const out = [];
    for (const t of project.tasks) if (selectedIds.has(t.id)) out.push(t.id);
    return out;
  }
  function selectOnly(id) {
    selectedId = id || null;
    selectedIds = new Set(selectedId ? [selectedId] : []);
    selectionAnchorId = selectedId;
  }
  function pruneSelectionExisting() {
    if (!project) { selectOnly(null); return; }
    const valid = renderCache ? renderCache.byId : new Set(project.tasks.map(t => t.id));
    const next = new Set();
    for (const id of selectedIds) if (valid.has(id)) next.add(id);
    selectedIds = next;
    if (selectedId && !selectedIds.has(selectedId)) selectedId = null;
    if (!selectedId) {
      for (const t of project.tasks) if (selectedIds.has(t.id)) { selectedId = t.id; break; }
    }
    if (selectedId) selectedIds.add(selectedId);
    if (selectionAnchorId && !selectedIds.has(selectionAnchorId)) selectionAnchorId = selectedId;
    if (!selectedId) selectionAnchorId = null;
  }
  function pruneSelection() {
    if (!project) { selectOnly(null); return; }
    pruneSelectionExisting();
    const vis = new Set(visibleTasks().map(t => t.id));
    const next = new Set();
    for (const id of selectedIds) if (vis.has(id)) next.add(id);
    selectedIds = next;
    if (selectedId && !selectedIds.has(selectedId)) selectedId = null;
    if (!selectedId) {
      for (const t of project.tasks) if (selectedIds.has(t.id)) { selectedId = t.id; break; }
    }
    if (selectedId) selectedIds.add(selectedId);
    if (selectionAnchorId && !selectedIds.has(selectionAnchorId)) selectionAnchorId = selectedId;
    if (!selectedId) selectionAnchorId = null;
  }
  function applySelectionUI() {
    tableRows.querySelectorAll('.trow').forEach(el => el.classList.toggle('selected', selectedIds.has(el.dataset.id)));
    chartBody.querySelectorAll('.chart-row').forEach(el => el.classList.toggle('selected', selectedIds.has(el.dataset.id)));
    updateToolbarState();
  }
  function moveSelectionByKeyboard(dir) {
    if (!project) return;
    const vis = visibleTasks().map(t => t.id);
    if (!vis.length) return;
    let idx = selectedId ? vis.indexOf(selectedId) : -1;
    if (idx < 0) {
      idx = dir > 0 ? 0 : vis.length - 1;
    } else {
      idx += dir;
      if (idx < 0 || idx >= vis.length) return;
    }
    const id = vis[idx];
    selectOnly(id);
    applySelectionUI();
    scrollToTask(id);
  }

  function extendSelectionByKeyboard(dir) {
    if (!project) return;
    const vis = visibleTasks().map(t => t.id);
    if (!vis.length) return;
    let focus = selectedId && vis.includes(selectedId) ? selectedId : null;
    let anchor = selectionAnchorId && vis.includes(selectionAnchorId) ? selectionAnchorId : null;
    if (!focus && !anchor) {
      const id = dir > 0 ? vis[0] : vis[vis.length - 1];
      selectOnly(id);
      applySelectionUI();
      scrollToTask(id);
      return;
    }
    if (!focus) focus = anchor;
    if (!anchor) { anchor = focus; selectionAnchorId = focus; }
    const idx = vis.indexOf(focus);
    if (idx < 0) return;
    const next = idx + dir;
    if (next < 0 || next >= vis.length) return;
    setSelected(vis[next], { range: true });
    scrollToTask(vis[next]);
  }

  function setSelected(id, opts) {
    if (!project) return;
    const o = opts || {};
    if (!id || !findTask(id)) {
      selectOnly(null);
      applySelectionUI();
      return;
    }
    if (o.range && selectionAnchorId && findTask(selectionAnchorId)) {
      const vis = visibleTasks().map(t => t.id);
      const a = vis.indexOf(selectionAnchorId);
      const b = vis.indexOf(id);
      if (a >= 0 && b >= 0) {
        const lo = Math.min(a, b), hi = Math.max(a, b);
        selectedIds = new Set(vis.slice(lo, hi + 1));
        selectedId = id;
        applySelectionUI();
        return;
      }
    }
    if (o.toggle) {
      if (selectedIds.has(id)) {
        selectedIds.delete(id);
        if (selectedId === id || !selectedIds.has(selectedId)) {
          selectedId = null;
          const rest = selectedTaskIds();
          if (rest.length) selectedId = rest[0];
        }
        if (selectionAnchorId && !selectedIds.has(selectionAnchorId)) selectionAnchorId = selectedId;
      } else {
        selectedIds.add(id);
        selectedId = id;
        selectionAnchorId = id;
      }
      if (selectedId) selectedIds.add(selectedId);
      applySelectionUI();
      return;
    }
    if (selectedId === id && selectedIds.size === 1 && selectedIds.has(id)) { updateToolbarState(); return; }
    selectOnly(id);
    applySelectionUI();
  }

  function isAncestor(ancId, id, a) {
    let cur = a.parentOf.get(id);
    while (cur) {
      if (cur === ancId) return true;
      cur = a.parentOf.get(cur);
    }
    return false;
  }

  function subtreeRange(tasks, i) {
    if (i < 0 || i >= tasks.length) return [i, i];
    const lvl = tasks[i].level;
    let j = i + 1;
    while (j < tasks.length && tasks[j].level > lvl) j++;
    return [i, j];
  }

  function countDesc(node) {
    let n = 0;
    for (const c of node.children) n += 1 + countDesc(c);
    return n;
  }

  function createsCycle(predId, taskId) {
    if (predId === taskId) return true;
    if (!project) return false;
    return JG.wouldCreateCycle(project.tasks, predId, taskId);
  }

  function previousLinkCandidate(t, a) {
    if (!project || !t) return null;
    const tasks = project.tasks;
    const i = tasks.indexOf(t);
    if (i <= 0) return null;
    const cand = tasks[i - 1];
    if (isAncestor(cand.id, t.id, a)) return null;
    return cand;
  }

  function cleanupSummaries() {
    if (!project) return 0;
    const a = analyzeStructure(project.tasks);
    let cleared = 0;
    for (const t of project.tasks) {
      if (!a.summaryIds.has(t.id)) continue;
      if (t.preds && t.preds.length) { cleared += t.preds.length; t.preds = []; }
      t.manual = false;
      t.milestone = false;
      t.constraint = null;
    }
    return cleared;
  }

  function filterActive() {
    return !!(taskSearch || taskFilter !== 'all' || taskPhase);
  }

  function matchesTaskFilter(t, info, isSum) {
    if (taskFilter === 'critical' && !info.critical) return false;
    if (taskFilter === 'incomplete' && (Number(t.percent) || 0) >= 100) return false;
    if (taskFilter === 'complete' && (Number(t.percent) || 0) < 100) return false;
    if (taskFilter === 'milestones' && !(t.milestone || (!isSum && t.dur === 0))) return false;
    if (taskFilter === 'notes' && !(t.notes && t.notes.trim())) return false;
    if (taskFilter === 'overdue' && !isTaskOverdue(t, isSum)) return false;
    if (taskSearch) {
      const q = taskSearch.toLowerCase();
      if (!((t.name || '') + ' ' + (t.notes || '') + ' ' + (t.assignee || '')).toLowerCase().includes(q)) return false;
    }
    return true;
  }

  function phaseTaskSet() {
    if (!taskPhase || !project) return null;
    const root = findTask(taskPhase);
    if (!root) return null;
    const i = project.tasks.indexOf(root);
    if (i < 0) return null;
    const [s, e] = subtreeRange(project.tasks, i);
    return new Set(project.tasks.slice(s, e).map(t => t.id));
  }

  function visibleTasks() {
    if (!project || !derived) return [];
    if (renderCache && renderCache.vtasks) return renderCache.vtasks;
    const phaseSet = phaseTaskSet();
    const base = phaseSet ? project.tasks.filter(t => phaseSet.has(t.id)) : project.tasks;
    let res;
    if (taskSearch || taskFilter !== 'all') {
      const structure = renderCache ? renderCache.structure : ((derived && derived.structure) || analyzeStructure(project.tasks));
      const baseIds = new Set(base.map(t => t.id));
      const matched = new Set();
      for (const t of base) {
        const isSum = derived.summaryIds.has(t.id);
        const info = derived.info.get(t.id) || {};
        if (matchesTaskFilter(t, info, isSum)) matched.add(t.id);
      }
      for (const id of Array.from(matched)) {
        let cur = structure.parentOf.get(id);
        while (cur) { if (baseIds.has(cur)) matched.add(cur); cur = structure.parentOf.get(cur); }
      }
      res = base.filter(t => matched.has(t.id));
    } else {
      const out = [];
      const hideAbove = [];
      for (const t of base) {
        while (hideAbove.length && t.level <= hideAbove[hideAbove.length - 1]) hideAbove.pop();
        if (hideAbove.length) continue;
        out.push(t);
        if (derived.summaryIds.has(t.id) && t.collapsed) hideAbove.push(t.level);
      }
      res = out;
    }
    if (renderCache) renderCache.vtasks = res;
    return res;
  }

  function displayRows() {
    if (renderCache && renderCache.drows) return renderCache.drows;
    const vt = visibleTasks();
    if (groupBy === 'none') {
      const flat = vt.map(t => ({ type: 'task', task: t }));
      if (renderCache) renderCache.drows = flat;
      return flat;
    }
    const a = renderCache ? renderCache.structure : ((derived && derived.structure) || analyzeStructure(project.tasks));
    const groups = new Map();
    const keyOf = t => {
      if (groupBy === 'summary') {
        let cur = t;
        let p = a.parentOf.get(t.id);
        while (p) { const pt = findTask(p); if (pt) cur = pt; p = a.parentOf.get(p); }
        return { key: cur.id, label: cur.name || 'Tasks' };
      }
      if (groupBy === 'color') {
        if (!t.color) return { key: 'default', label: 'Default color' };
        const pal = COLOR_PALETTE.find(c => c.key === t.color);
        return { key: t.color, label: pal ? pal.label : t.color };
      }
      if (groupBy === 'assignee') {
        const who = (t.assignee || '').trim();
        return who ? { key: 'asg:' + who.toLowerCase(), label: who } : { key: 'asg:__unassigned__', label: 'Unassigned' };
      }
      const isSum = derived.summaryIds.has(t.id);
      if (isTaskOverdue(t, isSum)) return { key: 'overdue', label: 'Overdue' };
      if ((Number(t.percent) || 0) >= 100) return { key: 'complete', label: 'Complete' };
      if ((Number(t.percent) || 0) > 0) return { key: 'progress', label: 'In progress' };
      return { key: 'notstarted', label: 'Not started' };
    };
    for (const t of vt) {
      const g = keyOf(t);
      let bucket = groups.get(g.key);
      if (!bucket) { bucket = { label: g.label, tasks: [] }; groups.set(g.key, bucket); }
      bucket.tasks.push(t);
    }
    const rows = [];
    for (const [key, bucket] of groups) {
      rows.push({ type: 'group', key: key, label: bucket.label, count: bucket.tasks.length });
      for (const t of bucket.tasks) rows.push({ type: 'task', task: t });
    }
    if (renderCache) renderCache.drows = rows;
    return rows;
  }

  function displayIndexOfTask(id) {
    const rows = displayRows();
    for (let i = 0; i < rows.length; i++) if (rows[i].type === 'task' && rows[i].task.id === id) return i;
    return -1;
  }

  // ---------- task operations ----------

  function defaultNewTask(o) {
    const start = o.start || project.startDate;
    const ms = !!o.milestone;
    return {
      id: uid('t'),
      name: o.name || 'New Task',
      dur: ms ? 0 : Math.max(1, Math.round(o.dur || 1)),
      start,
      finish: start,
      percent: clamp(o.percent || 0, 0, 100),
      preds: (o.preds || []).map(p => ({ id: p.id, type: p.type || 'FS', lag: p.lag || 0 })),
      manual: false,
      milestone: ms,
      level: o.level || 0,
      constraint: null,
      actualStart: null,
      actualFinish: null,
      assignee: o.assignee || '',
      notes: '',
      collapsed: false,
      color: null,
    };
  }

  function scrollToTask(id) {
    if (!project) return;
    const idx = displayIndexOfTask(id);
    if (idx < 0) return;
    const top = HEADER_H + idx * ROW_H;
    const bottom = top + ROW_H;
    for (const pane of [tablePane, chartPane]) {
      const viewTop = pane.scrollTop + HEADER_H + 2;
      const viewBottom = pane.scrollTop + pane.clientHeight - 12;
      if (top < viewTop) pane.scrollTop = Math.max(0, top - HEADER_H - 2);
      else if (bottom > viewBottom) pane.scrollTop = bottom - pane.clientHeight + 12;
    }
    tablePane.scrollTop = chartPane.scrollTop;
  }

  function focusField(id, field, select) {
    if (!tableRows) return;
    const row = Array.from(tableRows.querySelectorAll('.trow')).find(r => r.dataset.id === id);
    const inp = row && row.querySelector(`[data-field="${field}"]`);
    if (!inp) return;
    try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); }
    if (select) { try { inp.select(); } catch (e) { /* ignore */ } }
  }

  function focusName(id, select) {
    const row = Array.from(tableRows.querySelectorAll('.trow')).find(r => r.dataset.id === id);
    const inp = row && row.querySelector('input[data-field="name"]');
    if (!inp) return;
    try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); }
    if (select) inp.select();
  }

  function applyPendingFocus() {
    if (!pendingFocus) return;
    const pf = pendingFocus;
    pendingFocus = null;
    focusField(pf.id, pf.field, pf.field === 'dur');
  }

  function postAdd(id, focus) {
    scrollToTask(id);
    if (focus !== false) requestAnimationFrame(() => focusName(id, true));
  }

  function addTaskBelow(selectedIdArg, kind) {
    if (!project) return;
    const tasks = project.tasks;
    const isMs = kind === 'milestone';
    const sel = selectedIdArg ? findTask(selectedIdArg) : null;
    let insertAt, level, startStr;
    if (sel) {
      const i = tasks.indexOf(sel);
      const [, e] = subtreeRange(tasks, i);
      insertAt = e;
      level = sel.level;
      startStr = sel.start;
    } else {
      insertAt = tasks.length;
      level = 0;
      startStr = project.startDate;
    }
    const name = isMs ? 'New Milestone' : 'New Task';
    const nt = defaultNewTask({ name, dur: isMs ? 0 : 1, milestone: isMs, level, start: startStr });
    change(() => {
      if (sel && derived && derived.summaryIds.has(sel.id)) sel.collapsed = false;
      tasks.splice(insertAt, 0, nt);
      selectOnly(nt.id);
    });
    postAdd(nt.id, true);
  }

  function addTaskAbove(selectedIdArg, kind) {
    if (!project) return;
    const tasks = project.tasks;
    const isMs = kind === 'milestone';
    const sel = selectedIdArg ? findTask(selectedIdArg) : null;
    let insertAt, level, startStr;
    if (sel) {
      insertAt = tasks.indexOf(sel);
      level = sel.level;
      startStr = sel.start;
    } else {
      insertAt = 0;
      level = 0;
      startStr = project.startDate;
    }
    const name = isMs ? 'New Milestone' : 'New Task';
    const nt = defaultNewTask({ name, dur: isMs ? 0 : 1, milestone: isMs, level, start: startStr });
    change(() => {
      tasks.splice(insertAt, 0, nt);
      selectOnly(nt.id);
    });
    postAdd(nt.id, true);
  }

  function addSubtask(selectedIdArg) {
    if (!project) return;
    const tasks = project.tasks;
    const sel = findTask(selectedIdArg);
    if (!sel) return;
    const a = analyzeStructure(tasks);
    const isSum = a.summaryIds.has(sel.id);
    const i = tasks.indexOf(sel);
    let insertAt, nt;

    if (isSum) {
      const [, e] = subtreeRange(tasks, i);
      insertAt = e;
      nt = defaultNewTask({ name: 'New Subtask', dur: 1, level: sel.level + 1, start: sel.start });
    } else {
      insertAt = i + 1;
      nt = defaultNewTask({
        name: 'New Subtask',
        dur: Math.max(1, sel.dur || 1),
        level: sel.level + 1,
        start: sel.start,
        percent: sel.percent || 0,
        preds: sel.preds || [],
      });
    }

    change(() => {
      tasks.splice(insertAt, 0, nt);
      if (isSum) {
        sel.collapsed = false;
      } else {
        sel.preds = [];
        sel.constraint = null;
        sel.manual = false;
        sel.milestone = false;
        sel.collapsed = false;
      }
      normalizeLevels(tasks);
      cleanupSummaries();
      selectOnly(nt.id);
    });

    if (!isSum) toast('Task became a summary with a new subtask', 'info');
    postAdd(nt.id, true);
  }

  function duplicateTask(id) {
    if (!project) return;
    const tasks = project.tasks;
    const t = findTask(id);
    if (!t) return;
    const i = tasks.indexOf(t);
    const [, e] = subtreeRange(tasks, i);
    const block = tasks.slice(i, e);
    const idMap = new Map(block.map(x => [x.id, uid('t')]));
    const copies = block.map(x => Object.assign({}, x, {
      id: idMap.get(x.id),
      preds: (x.preds || []).map(p => ({ id: idMap.get(p.id) || p.id, type: p.type, lag: p.lag })),
      collapsed: false,
    }));
    change(() => {
      tasks.splice(e, 0, ...copies);
      selectOnly(copies[0].id);
    });
    toast('Task duplicated', 'ok');
    postAdd(copies[0].id, false);
  }

  function selectedRootTasks(ids) {
    if (!project) return [];
    const sel = new Set(ids || []);
    const a = analyzeStructure(project.tasks);
    const out = [];
    for (const t of project.tasks) {
      if (!sel.has(t.id)) continue;
      let cur = a.parentOf.get(t.id), under = false;
      while (cur) { if (sel.has(cur)) { under = true; break; } cur = a.parentOf.get(cur); }
      if (!under) out.push(t);
    }
    return out;
  }

  function copySelectedRows() {
    if (!project) return;
    const ids = selectedTaskIds();
    if (!ids.length) return;
    const roots = selectedRootTasks(ids);
    const out = [];
    for (const t of roots) {
      const i = project.tasks.indexOf(t);
      const [s, e] = subtreeRange(project.tasks, i);
      for (let k = s; k < e; k++) out.push(JSON.parse(JSON.stringify(project.tasks[k])));
    }
    rowClipboard = out;
    toast(`${out.length} task${out.length === 1 ? '' : 's'} copied`, 'ok');
  }

  function pasteRowsAfter(afterId) {
    if (!project || !rowClipboard.length) return;
    const tasks = project.tasks;
    let insertAt = tasks.length;
    const sel = afterId ? findTask(afterId) : selectedTask();
    if (sel) {
      const i = tasks.indexOf(sel);
      const [, e] = subtreeRange(tasks, i);
      insertAt = e;
    }
    const idMap = new Map();
    const copies = rowClipboard.map(src => {
      const nid = uid('t');
      idMap.set(src.id, nid);
      return Object.assign({}, JSON.parse(JSON.stringify(src)), { id: nid });
    });
    for (const c of copies) {
      c.preds = (c.preds || []).map(p => ({ id: idMap.get(p.id) || p.id, type: p.type || 'FS', lag: Number(p.lag) || 0 }));
    }
    change(() => {
      tasks.splice(insertAt, 0, ...copies);
      normalizeLevels(tasks);
      selectOnly(copies[0].id);
    });
    toast(`Pasted ${copies.length} task${copies.length === 1 ? '' : 's'}`, 'ok');
    postAdd(copies[0].id, false);
  }

  function deleteTasks(ids) {
    if (!project) return;
    const targets = selectedRootTasks(ids);
    if (!targets.length) return;
    if (targets.length === 1) { deleteTask(targets[0].id); return; }
    let descCount = 0;
    for (const t of targets) {
      const i = project.tasks.indexOf(t);
      const [s, e] = subtreeRange(project.tasks, i);
      descCount += Math.max(0, e - s - 1);
    }
    const targetIds = targets.map(t => t.id);
    openConfirmModal({
      title: 'Delete tasks',
      message: `Delete ${targets.length} tasks${descCount ? ` and ${descCount} subtask${descCount === 1 ? '' : 's'}` : ''}?`,
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: () => {
        if (!project) return;
        change(() => {
          const remove = new Set();
          for (const tid of targetIds) {
            const i = project.tasks.findIndex(x => x.id === tid);
            if (i < 0) continue;
            const [s, e] = subtreeRange(project.tasks, i);
            for (let k = s; k < e; k++) remove.add(project.tasks[k].id);
          }
          project.tasks = project.tasks.filter(t => !remove.has(t.id));
          for (const x of project.tasks) {
            if (x.preds && x.preds.length) x.preds = x.preds.filter(p => !remove.has(p.id));
          }
          normalizeLevels(project.tasks);
          pruneSelectionExisting();
        });
        toast(`Deleted ${targetIds.length} tasks — press Ctrl+Z to undo`, 'info');
      },
    });
  }

  function duplicateTasks(ids) {
    if (!project) return;
    const roots = selectedRootTasks(ids);
    if (!roots.length) return;
    if (roots.length === 1) { duplicateTask(roots[0].id); return; }
    const tasks = project.tasks;
    const blocks = roots.map(t => {
      const i = tasks.indexOf(t);
      const [s, e] = subtreeRange(tasks, i);
      return { s: s, e: e, block: tasks.slice(s, e) };
    }).sort((a, b) => b.e - a.e);
    let firstCopy = null;
    change(() => {
      for (const b of blocks) {
        const idMap = new Map(b.block.map(x => [x.id, uid('t')]));
        const copies = b.block.map(x => Object.assign({}, x, {
          id: idMap.get(x.id),
          preds: (x.preds || []).map(p => ({ id: idMap.get(p.id) || p.id, type: p.type, lag: p.lag })),
          collapsed: false,
        }));
        if (!firstCopy) firstCopy = copies[0];
        tasks.splice(b.e, 0, ...copies);
      }
      if (firstCopy) selectOnly(firstCopy.id);
    });
    toast(`${roots.length} tasks duplicated`, 'ok');
    if (firstCopy) postAdd(firstCopy.id, false);
  }

  function deleteTask(id, opts) {
    if (!project) return;
    const tasks = project.tasks;
    const t = findTask(id);
    if (!t) return;
    const a = analyzeStructure(tasks);
    const node = a.nodeOf.get(id);
    const descCount = node ? countDesc(node) : 0;
    const runDelete = () => {
      if (!project) return;
      const curTasks = project.tasks;
      const curIdx = curTasks.findIndex(x => x.id === id);
      if (curIdx < 0) return;
      change(() => {
        const [s, e] = subtreeRange(curTasks, curIdx);
        const removed = new Set(curTasks.slice(s, e).map(x => x.id));
        curTasks.splice(s, e - s);
        for (const x of curTasks) {
          if (x.preds && x.preds.length) x.preds = x.preds.filter(p => !removed.has(p.id));
        }
        normalizeLevels(curTasks);
        if (selectedId && removed.has(selectedId)) selectedId = null;
      });
      toast('Task deleted — press Ctrl+Z to undo', 'info');
    };
    if (descCount > 0 && !(opts && opts.skipConfirm)) {
      openConfirmModal({
        title: 'Delete summary task',
        message: `Delete “${t.name}” and its ${descCount} subtask${descCount === 1 ? '' : 's'}?`,
        confirmLabel: 'Delete',
        danger: true,
        onConfirm: runDelete,
      });
      return;
    }
    runDelete();
  }

  function planIndent(tasks, ids, delta) {
    if (!project || !Array.isArray(ids) || !ids.length) return null;
    const sel = new Set(ids);
    const a = analyzeStructure(tasks);
    const roots = [];
    for (const t of tasks) {
      if (!sel.has(t.id)) continue;
      let cur = a.parentOf.get(t.id);
      let under = false;
      while (cur) {
        if (sel.has(cur)) { under = true; break; }
        cur = a.parentOf.get(cur);
      }
      if (!under) roots.push(t);
    }
    if (!roots.length) return null;
    const levels = tasks.map(t => t.level);
    const changes = [];
    for (const t of roots) {
      const i = tasks.indexOf(t);
      if (delta > 0) {
        const prevLvl = i > 0 ? levels[i - 1] : -1;
        if (i <= 0 || prevLvl < levels[i]) return null;
      } else if (levels[i] <= 0) {
        continue;
      }
      const [, e] = subtreeRange(tasks, i);
      for (let k = i; k < e; k++) levels[k] = Math.max(0, levels[k] + delta);
      changes.push(t.id);
    }
    if (!changes.length) return null;
    return { levels: levels, changes: changes };
  }

  function indentTasks(ids) {
    if (!project) return;
    const list = Array.isArray(ids) ? ids : (ids ? [ids] : selectedTaskIds());
    if (!list.length) return;
    const plan = planIndent(project.tasks, list, 1);
    if (!plan) {
      toast(list.length > 1 ? 'Cannot indent the selected tasks' : 'Indent needs a task directly above at the same or deeper level', 'info');
      return;
    }
    change(() => {
      for (let k = 0; k < project.tasks.length; k++) project.tasks[k].level = plan.levels[k];
      normalizeLevels(project.tasks);
      const cleared = cleanupSummaries();
      if (cleared) toast('Predecessors were removed because summary tasks roll up their subtasks', 'info');
    });
  }

  function outdentTasks(ids) {
    if (!project) return;
    const list = Array.isArray(ids) ? ids : (ids ? [ids] : selectedTaskIds());
    if (!list.length) return;
    const plan = planIndent(project.tasks, list, -1);
    if (!plan) return;
    change(() => {
      for (let k = 0; k < project.tasks.length; k++) project.tasks[k].level = plan.levels[k];
      normalizeLevels(project.tasks);
      cleanupSummaries();
    });
  }

  function indentTask(id) { indentTasks(id ? [id] : selectedTaskIds()); }
  function outdentTask(id) { outdentTasks(id ? [id] : selectedTaskIds()); }

  function moveTaskRaw(tasks, t, dir) {
    if (!t) return false;
    const a = analyzeStructure(tasks);
    const node = a.nodeOf.get(t.id);
    if (!node) return false;
    const siblings = node.parent ? node.parent.children : a.roots;
    const si = siblings.indexOf(node);
    const target = siblings[si + dir];
    if (!target) return false;
    const [cs, ce] = subtreeRange(tasks, tasks.indexOf(t));
    const ts = tasks.indexOf(target.task);
    if (dir < 0) {
      const [ps, pe] = subtreeRange(tasks, ts);
      const cur = tasks.slice(cs, ce);
      const prev = tasks.slice(ps, pe);
      tasks.splice(ps, ce - ps, ...cur, ...prev);
    } else {
      const [ns, ne] = subtreeRange(tasks, ts);
      const cur = tasks.slice(cs, ce);
      const next = tasks.slice(ns, ne);
      tasks.splice(cs, ne - cs, ...next, ...cur);
    }
    return true;
  }

  function moveTask(id, dir) {
    if (!project) return;
    const t = findTask(id);
    if (!t) return;
    let moved = false;
    change(() => { moved = moveTaskRaw(project.tasks, t, dir); });
    if (moved) scrollToTask(id);
  }

  function moveTasks(ids, dir) {
    if (!project) return;
    const roots = selectedRootTasks(ids);
    if (!roots.length) return;
    if (roots.length === 1) { moveTask(roots[0].id, dir); return; }
    const ordered = roots.slice().sort((a, b) => project.tasks.indexOf(a) - project.tasks.indexOf(b));
    if (dir > 0) ordered.reverse();
    let moves = 0;
    change(() => {
      for (const t of ordered) {
        if (moveTaskRaw(project.tasks, t, dir)) moves += 1;
      }
    });
    if (!moves) toast('No room to move the selected tasks', 'info');
  }

  function toggleCollapse(id) {
    if (!project || !derived || !derived.summaryIds.has(id)) return;
    const t = findTask(id);
    if (!t) return;
    const hiding = !t.collapsed;
    t.collapsed = hiding;
    if (hiding) {
      const a = analyzeStructure(project.tasks);
      let primaryHidden = !!(selectedId && selectedId !== id && isAncestor(id, selectedId, a));
      const next = new Set();
      for (const sid of selectedIds) {
        if (isAncestor(id, sid, a)) {
          if (sid === selectedId) primaryHidden = true;
        } else next.add(sid);
      }
      selectedIds = next;
      if (primaryHidden) { selectedId = id; selectedIds.add(id); }
      if (selectedId && !selectedIds.has(selectedId)) selectedId = null;
      if (!selectedId && selectedIds.size) {
        for (const t of project.tasks) if (selectedIds.has(t.id)) { selectedId = t.id; break; }
      }
      if (selectedId) selectedIds.add(selectedId);
      if (selectionAnchorId && !selectedIds.has(selectionAnchorId)) selectionAnchorId = selectedId;
    }
    refresh();
  }

  function setPercentTasks(ids, v) {
    if (!project) return;
    const val = clamp(Math.round(v), 0, 100);
    const targets = (ids || []).map(findTask).filter(t => t && !derived.summaryIds.has(t.id) && (Number(t.percent) || 0) !== val);
    if (!targets.length) return;
    change(() => { for (const t of targets) t.percent = val; });
    toast(`Set progress to ${val}% on ${targets.length} task${targets.length === 1 ? '' : 's'}`, 'ok');
  }

  function setTasksColor(ids, key) {
    if (!project) return;
    const list = Array.isArray(ids) ? ids : (ids ? [ids] : selectedTaskIds());
    const val = (key && COLOR_KEYS.has(key)) ? key : null;
    const targets = [];
    for (const id of list) {
      const t = findTask(id);
      if (t && (t.color || null) !== val) targets.push(t);
    }
    if (!targets.length) return;
    change(() => { for (const t of targets) t.color = val; });
  }

  function setMilestoneTasks(ids, makeMilestone) {
    if (!project) return;
    const ms = !!makeMilestone;
    const targets = (ids || []).map(findTask).filter(t => t && !derived.summaryIds.has(t.id) && (!!t.milestone !== ms || (ms ? t.dur !== 0 : t.dur < 1)));
    if (!targets.length) return;
    change(() => {
      for (const t of targets) {
        if (ms) { t.milestone = true; t.dur = 0; }
        else { t.milestone = false; if (!t.dur || t.dur < 1) t.dur = 1; }
      }
    });
    toast(ms ? `Marked ${targets.length} task${targets.length === 1 ? '' : 's'} as milestone` : `Converted ${targets.length} milestone${targets.length === 1 ? '' : 's'} to task`, 'ok');
  }

  function setManualTasks(ids, manual) {
    if (!project) return;
    const man = !!manual;
    const targets = (ids || []).map(findTask).filter(t => t && !derived.summaryIds.has(t.id) && !!t.manual !== man);
    if (!targets.length) return;
    change(() => {
      for (const t of targets) {
        t.manual = man;
        if (t.manual) t.constraint = null;
      }
    });
    toast(man ? 'Selected tasks are manually scheduled' : 'Selected tasks are auto scheduled', 'info');
  }

  function clearConstraint(id) {
    if (!project) return;
    const t = findTask(id);
    if (!t) return;
    change(() => { t.constraint = null; });
  }

  function unlinkAll(id) {
    if (!project) return;
    const t = findTask(id);
    if (!t || !t.preds.length) return;
    const n = t.preds.length;
    change(() => { t.preds = []; });
    toast(`Removed ${n} predecessor${n === 1 ? '' : 's'}`, 'info');
  }

  function linkToPrevious(id) {
    if (!project) return;
    const t = findTask(id);
    if (!t) return;
    const a = analyzeStructure(project.tasks);
    if (a.summaryIds.has(t.id)) { toast('Summary tasks roll up subtasks and cannot have predecessors', 'info'); return; }
    const cand = previousLinkCandidate(t, a);
    if (!cand) { toast('No valid task above to link to', 'info'); return; }
    if (t.preds.some(p => p.id === cand.id)) { toast('Already linked to the task above', 'info'); return; }
    if (createsCycle(cand.id, t.id)) { toast('That link would create a dependency cycle', 'err'); return; }
    change(() => { t.preds.push({ id: cand.id, type: 'FS', lag: 0 }); });
    toast(`Linked ${cand.name} → ${t.name} (FS)`, 'ok');
  }

  // ---------- predecessors text (table cell) ----------

  function formatPreds(t, rowNoMap) {
    if (!project) return '';
    const map = rowNoMap || (renderCache && renderCache.rowNoMap) || null;
    const out = [];
    for (const p of (t.preds || [])) {
      const rowNum = map ? map.get(p.id) : (project.tasks.findIndex(x => x.id === p.id) + 1);
      if (!rowNum || rowNum < 1) continue;
      let s = String(rowNum);
      const type = p.type || 'FS';
      if (type !== 'FS' || (p.lag || 0) !== 0) {
        s += type;
        if (p.lag) s += (p.lag > 0 ? '+' : '') + p.lag;
      }
      out.push(s);
    }
    return out.join(', ');
  }

  function parsePreds(text, task) {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) return { ok: true, preds: [] };
    const tokens = raw.split(/[;,\n]+/).map(s => s.trim()).filter(Boolean);
    const out = [];
    const seen = new Set();
    const a = analyzeStructure(project.tasks);
    for (const tok of tokens) {
      const m = /^(\d+)\s*(FS|SS|FF|SF)?\s*([+-]\s*\d+)?$/i.exec(tok);
      if (!m) {
        return { ok: false, error: `Invalid predecessor “${tok}” — use row # with optional type and lag, e.g. 2, 3SS+1, 4FF-1` };
      }
      const num = parseInt(m[1], 10);
      const target = project.tasks[num - 1];
      if (!target) return { ok: false, error: `No task with row #${num}` };
      if (target.id === task.id) return { ok: false, error: 'A task cannot be its own predecessor' };
      if (isAncestor(target.id, task.id, a)) return { ok: false, error: `“${target.name}” is a parent of this task` };
      const type = (m[2] || 'FS').toUpperCase();
      let lag = 0;
      if (m[3]) lag = parseInt(m[3].replace(/\s+/g, ''), 10) || 0;
      lag = clamp(lag, -365, 365);
      if (seen.has(target.id)) continue;
      if (createsCycle(target.id, task.id)) {
        return { ok: false, error: `Linking “${target.name}” → “${task.name}” would create a dependency cycle` };
      }
      seen.add(target.id);
      out.push({ id: target.id, type, lag });
    }
    return { ok: true, preds: out };
  }

  function applyFieldEdit(t, field, rawValue) {
    if (!project || !t) return;
    const isSum = derived.summaryIds.has(t.id);

    if (field === 'name') {
      const v = String(rawValue).trim();
      if (!v) { refresh(); return; }
      if (v === t.name) return;
      change(() => { t.name = v.slice(0, 300); });
      return;
    }

    if (field === 'assignee') {
      const v = String(rawValue == null ? '' : rawValue).trim().slice(0, 120);
      if (v === (t.assignee || '')) return;
      change(() => { t.assignee = v; });
      return;
    }

    if (field === 'notes') {
      const v = String(rawValue).slice(0, 5000);
      if (v === (t.notes || '')) return;
      change(() => { t.notes = v; });
      return;
    }

    if (field === 'dur') {
      if (isSum) { refresh(); return; }
      const numeric = /^\s*[0-9]+(?:[.,][0-9]+)?\s*$/.test(String(rawValue));
      let n = numeric ? parseDurationInput(rawValue, project.ui.durationUnit) : null;
      if (n === null) {
        toast('Invalid duration — enter a number', 'err');
        refresh();
        return;
      }
      n = clamp(n, 0, 3650);
      if (n === t.dur && (n !== 0 || t.milestone)) { refresh(); return; }
      change(() => { t.dur = n; t.milestone = n === 0; });
      return;
    }

    if (field === 'start') {
      if (isSum) { refresh(); return; }
      const d = dayFromStr(rawValue);
      if (d === null) { refresh(); return; }
      const targetStr = strFromDay(snapFwd(d));
      const predsExist = t.preds.some(p => project.tasks.some(x => x.id === p.id));
      const needConstraint = !t.manual && predsExist;
      if (t.start === targetStr && (!needConstraint || t.constraint === targetStr)) { refresh(); return; }
      change(() => {
        if (t.manual || !predsExist) { t.start = targetStr; t.constraint = null; }
        else { t.constraint = targetStr; t.start = targetStr; }
      });
      if (!t.manual && predsExist && t.start !== targetStr) {
        toast(`Start is constrained by predecessors — scheduled for ${t.start}`, 'info');
      }
      return;
    }

    if (field === 'finish') {
      if (isSum) { refresh(); return; }
      const fd = dayFromStr(rawValue);
      const sd = dayFromStr(t.start);
      if (fd === null || sd === null) { refresh(); return; }
      const sSnap = snapFwd(sd);
      if (fd < sSnap) {
        toast('Finish date cannot be before start date', 'err');
        refresh();
        return;
      }
      const newDur = clamp(Math.max(1, workdaysInclusive(sSnap, fd)), 1, 3650);
      if (newDur === t.dur && !t.milestone) { refresh(); return; }
      change(() => { t.dur = newDur; t.milestone = false; });
      return;
    }

    if (field === 'preds') {
      if (isSum) { refresh(); return; }
      const res = parsePreds(rawValue, t);
      if (!res.ok) { toast(res.error, 'err'); refresh(); return; }
      change(() => { t.preds = res.preds; });
      return;
    }

    if (field === 'prog') {
      if (isSum) { refresh(); return; }
      let n = Math.round(Number(rawValue));
      if (!Number.isFinite(n)) { refresh(); return; }
      n = clamp(n, 0, 100);
      if (n === t.percent) return;
      change(() => { t.percent = n; });
      return;
    }

    if (field === 'actualStart' || field === 'actualFinish') {
      if (isSum) { refresh(); return; }
      const raw = String(rawValue == null ? '' : rawValue).trim();
      if (!raw) {
        if (t[field]) change(() => { t[field] = null; });
        else refresh();
        return;
      }
      const d = dayFromStr(raw);
      if (d === null) { refresh(); return; }
      const str = strFromDay(d);
      if (t[field] === str) return;
      change(() => { t[field] = str; });
      return;
    }
  }

  // ---------- task context menu ----------

  function openTaskMenu(taskId, x, y) {
    if (!findTask(taskId)) return;
    if (!selectedIds.has(taskId)) setSelected(taskId);
    const build = () => {
      const t = findTask(taskId);
      if (!t) return [];
      const a = analyzeStructure(project.tasks);
      const isSum = a.summaryIds.has(t.id);
      const i = project.tasks.indexOf(t);
      const node = a.nodeOf.get(t.id);
      const siblings = node.parent ? node.parent.children : a.roots;
      const si = siblings.indexOf(node);
      const cand = !isSum ? previousLinkCandidate(t, a) : null;
      const canLink = !!cand && !t.preds.some(p => p.id === cand.id) && !createsCycle(cand.id, t.id);
      const targetIds = selectedIds.has(t.id) ? selectedTaskIds() : [t.id];
      const rootTasks = selectedRootTasks(targetIds);
      const canMoveUp = rootTasks.some(x => { const n = a.nodeOf.get(x.id); const sib = n.parent ? n.parent.children : a.roots; return sib.indexOf(n) > 0; });
      const canMoveDown = rootTasks.some(x => { const n = a.nodeOf.get(x.id); const sib = n.parent ? n.parent.children : a.roots; return sib.indexOf(n) >= 0 && sib.indexOf(n) < sib.length - 1; });
      const canIndent = !!planIndent(project.tasks, targetIds, 1);
      const canOutdent = !!planIndent(project.tasks, targetIds, -1);
      let commonColor = (t.color || null);
      for (const id of targetIds) {
        const x = findTask(id);
        if (!x || (x.color || null) !== commonColor) { commonColor = undefined; break; }
      }

      const items = [
        { label: 'Task Details…', icon: 'info', hint: 'Double-click', action: () => openDetailsModal(t.id) },
        { label: 'Rename', icon: 'pencil', hint: 'F2', action: () => { scrollToTask(t.id); focusName(t.id, true); } },
        { label: 'Add Task Above', icon: 'plus', action: () => addTaskAbove(t.id, 'task') },
        { label: 'Add Task Below', icon: 'plus', hint: 'Insert', action: () => addTaskBelow(t.id, 'task') },
        { label: 'Add Subtask', icon: 'subtask', action: () => addSubtask(t.id) },
        { label: 'Add Milestone Below', icon: 'diamond', action: () => addTaskBelow(t.id, 'milestone') },
        { label: 'Duplicate', icon: 'copy', action: () => duplicateTasks(targetIds) },
        { label: 'Copy Task(s)', icon: 'copy', hint: 'Ctrl+C', action: () => copySelectedRows() },
        { label: 'Paste Task(s)', icon: 'plus', hint: 'Ctrl+V', disabled: !rowClipboard.length, action: () => pasteRowsAfter(t.id) },
        { label: 'Delete Task', icon: 'trash', danger: true, hint: 'Del', action: () => deleteTasks(targetIds) },
        { separator: true },
        { label: 'Indent', icon: 'indent', hint: 'Alt+→', disabled: !canIndent, action: () => indentTasks(targetIds) },
        { label: 'Outdent', icon: 'outdent', hint: 'Alt+←', disabled: !canOutdent, action: () => outdentTasks(targetIds) },
        { label: 'Move Up', icon: 'arrowUp', hint: 'Alt+↑', disabled: !canMoveUp, action: () => moveTasks(targetIds, -1) },
        { label: 'Move Down', icon: 'arrowDown', hint: 'Alt+↓', disabled: !canMoveDown, action: () => moveTasks(targetIds, 1) },
        { separator: true },
        {
          label: 'Bar Color', icon: 'droplet',
          palette: [
            { label: 'Default', swatch: 'linear-gradient(90deg, #6366f1, #22d3ee)', checked: commonColor === null, action: () => setTasksColor(targetIds, null) },
            ...COLOR_PALETTE.map(c => ({
              label: c.label, swatch: c.swatch, checked: commonColor === c.key,
              action: () => setTasksColor(targetIds, c.key),
            })),
          ],
        },
        { label: 'Clear Start Constraint', icon: 'pin', disabled: isSum || !t.constraint, action: () => clearConstraint(t.id) },
        { separator: true },
        { label: 'Link to Task Above', icon: 'link', disabled: !canLink, action: () => linkToPrevious(t.id) },
        { label: 'Add Predecessor…', icon: 'plus', disabled: isSum, action: () => openDetailsModal(t.id, { focusPreds: true }) },
        { label: 'Unlink All Predecessors', icon: 'unlink', disabled: isSum || !t.preds.length, action: () => unlinkAll(t.id) },
      ];
      const leafTargetIds = targetIds.filter(id => !a.summaryIds.has(id));
      if (targetIds.length > 1) {
        items.push({ separator: true });
        items.push({
          label: `Batch Edit (${targetIds.length})`,
          icon: 'settings',
          disabled: !leafTargetIds.length,
          submenu: [
            { label: 'Set Progress: 0%', icon: 'check', action: () => setPercentTasks(leafTargetIds, 0) },
            { label: 'Set Progress: 25%', icon: 'check', action: () => setPercentTasks(leafTargetIds, 25) },
            { label: 'Set Progress: 50%', icon: 'check', action: () => setPercentTasks(leafTargetIds, 50) },
            { label: 'Set Progress: 75%', icon: 'check', action: () => setPercentTasks(leafTargetIds, 75) },
            { label: 'Set Progress: 100%', icon: 'check', action: () => setPercentTasks(leafTargetIds, 100) },
            { separator: true },
            { label: 'Mark as Milestone', icon: 'diamond', action: () => setMilestoneTasks(leafTargetIds, true) },
            { label: 'Convert to Regular Task', icon: 'layout', action: () => setMilestoneTasks(leafTargetIds, false) },
            { separator: true },
            { label: 'Manual Schedule', icon: 'lock', action: () => setManualTasks(leafTargetIds, true) },
            { label: 'Auto Schedule', icon: 'unlock', action: () => setManualTasks(leafTargetIds, false) },
          ],
        });
      }
      if (isSum) {
        items.push({ separator: true });
        items.push({
          label: t.collapsed ? 'Expand Subtasks' : 'Collapse Subtasks',
          icon: t.collapsed ? 'chevronRight' : 'chevronDown',
          action: () => toggleCollapse(t.id),
        });
      }
      return items;
    };
    openContextMenu(x, y, build);
  }

  // ---------- columns context menu ----------

  function colWidth(col) {
    if (project && project.ui && project.ui.colWidths && Number.isFinite(Number(project.ui.colWidths[col]))) {
      return clamp(Math.round(Number(project.ui.colWidths[col])), COL_MIN_RESIZE[col] || 30, 900);
    }
    return COL_DEFAULT_W[col] || 80;
  }

  function applyColWidths() {
    if (!project) return;
    for (const c of COLUMN_ORDER) {
      tableInner.style.setProperty('--cw-' + c, colWidth(c) + 'px');
    }
    let total = 0;
    for (const c of project.ui.columns) total += colWidth(c);
    tableInner.style.minWidth = total + 'px';
  }

  function openColumnsMenu(x, y) {
    if (!project) return;
    const build = () => {
      const cols = project.ui.columns;
      const items = COLUMN_ORDER.map(c => ({
        label: COLUMN_LABELS[c],
        icon: cols.includes(c) ? 'check' : 'square',
        keepOpen: true,
        action: () => toggleColumn(c),
      }));
      items.push({ separator: true });
      items.push({
        label: 'Reset columns (order, widths, visibility)',
        icon: 'rotate',
        keepOpen: true,
        action: () => {
          project.ui.columns = [...DEFAULT_COLUMNS];
          project.ui.colWidths = {};
          renderAll();
          scheduleSave();
        },
      });
      return items;
    };
    openContextMenu(x, y, build);
  }

  function toggleColumn(col) {
    if (!project) return;
    const cols = project.ui.columns.slice();
    const at = cols.indexOf(col);
    if (at >= 0) {
      if (cols.length <= 1) { toast('At least one column must stay visible', 'info'); return; }
      cols.splice(at, 1);
    } else {
      cols.push(col);
    }
    project.ui.columns = cols;
    renderAll();
    scheduleSave();
  }

  // ---------- optimal column width (double-click a column border) ----------

  let _measureCtx = null;
  function textWidth(text, font) {
    if (!_measureCtx) {
      const c = document.createElement('canvas');
      _measureCtx = c.getContext('2d');
    }
    _measureCtx.font = font;
    return _measureCtx.measureText(String(text == null ? '' : text)).width;
  }

  function autoFitColumn(col) {
    if (!project || !derived) return;
    if (!COLUMN_ORDER.includes(col)) return;
    const fam = EXP.cssVar('--font', 'system-ui, sans-serif');
    const vtasks = visibleTasks();
    const cpOn = !!project.ui.criticalPath;
    const unit = project.ui.durationUnit || 'd';
    const headText = (COLUMN_HEAD[col] || COLUMN_LABELS[col] || '').toUpperCase();
    const headerW = textWidth(headText, `700 10.5px ${fam}`) * 1.08 + 22;
    const rowNo = new Map(project.tasks.map((t, i) => [t.id, i + 1]));
    let contentW = 0;

    for (const t of vtasks) {
      const info = derived.info.get(t.id) || {};
      const isSum = derived.summaryIds.has(t.id);
      let w = 0;
      switch (col) {
        case 'id':
          w = 14 + 4 + textWidth(String(rowNo.get(t.id)), `500 11.5px ${fam}`) + 14;
          break;
        case 'wbs':
          w = textWidth((derived.wbs && derived.wbs.get(t.id)) || '', `500 12px ${fam}`) + 22;
          break;
        case 'ind': {
          let marks = 0;
          if (!isSum && (t.milestone || t.dur === 0)) marks++;
          if (!isSum && t.manual) marks++;
          if (!isSum && t.constraint) marks++;
          if (cpOn && info.critical) marks++;
          if (info.cyclic) marks++;
          if (t.notes && t.notes.trim()) marks++;
          w = marks * 13 + 16;
          break;
        }
        case 'name': {
          const pad = 6 + t.level * 18;
          const tw = textWidth(t.name, `${isSum ? '700' : '500'} 13px ${fam}`);
          w = pad + 18 + 2 + tw + 12 + 2 + 4 + 4;
          break;
        }
        case 'dur': {
          const parts = durationParts(t.dur, unit);
          w = textWidth(parts.num, `500 13px ${fam}`)
            + textWidth(parts.unit, `700 10.5px ${fam}`)
            + 8 + 2 + 14 + 4 + 4;
          break;
        }
        case 'start':
          w = textWidth(fmtDateStr(t.start), `500 11.5px ${fam}`) + 62;
          break;
        case 'finish':
          w = textWidth(fmtDateStr(t.finish), `500 11.5px ${fam}`) + 62;
          break;
        case 'preds':
          w = textWidth(isSum ? '—' : (formatPreds(t, rowNo) || '—'), `500 13px ${fam}`) + 24;
          break;
        case 'prog':
          w = textWidth(String(t.percent), `500 13px ${fam}`) + textWidth('%', `500 10.5px ${fam}`) + 34;
          break;
        case 'assignee':
          w = textWidth(t.assignee || '—', `500 13px ${fam}`) + 24;
          break;
        case 'actualStart':
          w = textWidth(t.actualStart ? fmtDateStr(t.actualStart) : '—', `500 12px ${fam}`) + 24;
          break;
        case 'actualFinish':
          w = textWidth(t.actualFinish ? fmtDateStr(t.actualFinish) : '—', `500 12px ${fam}`) + 24;
          break;
        case 'remaining':
          w = textWidth(formatDuration(remainingDuration(t), unit), `500 12px ${fam}`) + 24;
          break;
        case 'blStart': {
          const bl = taskBaseline(t);
          w = textWidth(bl && bl.start ? fmtDateStr(bl.start) : '—', `500 12px ${fam}`) + 24;
          break;
        }
        case 'blFinish': {
          const bl = taskBaseline(t);
          w = textWidth(bl && bl.finish ? fmtDateStr(bl.finish) : '—', `500 12px ${fam}`) + 24;
          break;
        }
        case 'blDur': {
          const bl = taskBaseline(t);
          w = textWidth(bl && bl.dur != null ? formatDuration(bl.dur, unit) : '—', `500 12px ${fam}`) + 24;
          break;
        }
        case 'varStart':
          w = textWidth(fmtSignedDays(varianceInfo(t).start), `500 12px ${fam}`) + 24;
          break;
        case 'varFinish':
          w = textWidth(fmtSignedDays(varianceInfo(t).finish), `500 12px ${fam}`) + 24;
          break;
        case 'varDur':
          w = textWidth(fmtSignedDays(varianceInfo(t).dur), `500 12px ${fam}`) + 24;
          break;
        case 'slack':
          w = textWidth(info.float != null ? `${info.float} d` : '—', `500 12px ${fam}`) + 24;
          break;
        case 'notes':
          w = textWidth(String(t.notes || '').replace(/\s+/g, ' '), `500 13px ${fam}`) + 24;
          break;
        default:
          w = 80;
      }
      if (w > contentW) contentW = w;
    }

    const minW = COL_MIN_RESIZE[col] || 34;
    const cap = col === 'name' ? 620 : col === 'notes' ? 520 : 460;
    const optimal = clamp(Math.round(Math.max(minW, headerW, contentW + 4)), minW, cap);
    if (!project.ui.colWidths) project.ui.colWidths = {};
    project.ui.colWidths[col] = optimal;
    applyColWidths();
    scheduleSave();
  }

  // ---------- details modal ----------

  function openDetailsModal(taskId, opts) {
    const task0 = findTask(taskId);
    if (!task0) return;
    const isSum = derived.summaryIds.has(taskId);
    const draft = {
      preds: (task0.preds || []).map(p => ({ id: p.id, type: p.type || 'FS', lag: p.lag || 0 })),
      percent: clamp(task0.percent || 0, 0, 100),
      color: task0.color || null,
    };
    const focusPreds = !!(opts && opts.focusPreds);

    openModal(card => {
      const t = findTask(taskId);
      if (!t) return;
      const manual0 = !!t.manual;
      const hasPreds0 = draft.preds.length > 0;
      const isMs0 = !!t.milestone || t.dur === 0;

      card.innerHTML = `
        <div class="modal-head">
          <span class="modal-ico">${icon('info', 20)}</span>
          <h3 class="modal-title">Task Details</h3>
          <button class="icon-btn" type="button" data-close-modal title="Close" aria-label="Close">${icon('x', 16)}</button>
        </div>
        <div class="modal-grid">
          <label class="field"><span>Description</span>
            <input id="dName" maxlength="300" value="${escAttr(t.name)}" autocomplete="off" spellcheck="false">
          </label>
          <label class="field"><span>Assignee</span>
            <input id="dAssignee" maxlength="120" value="${escAttr(t.assignee || '')}" placeholder="Unassigned" autocomplete="off" spellcheck="false">
          </label>
          <label class="field"><span id="dStartLabel">Start date</span>
            <input id="dStart" type="date" value="${escAttr(t.start)}" ${isSum ? 'disabled' : ''}>
          </label>
          <label class="field"><span>Finish date</span>
            <input id="dFinish" type="date" value="${escAttr(t.finish)}" ${isSum ? 'disabled' : ''}>
          </label>
          <label class="field"><span>Duration</span>
            <div class="duration-field-row">
              <input id="dDur" type="number" min="0" step="any" value="${escAttr(durationParts(t.dur, project.ui.durationUnit || 'd').num)}" ${isSum || isMs0 ? 'disabled' : ''} autocomplete="off">
              <span class="unit-pill" id="dDurUnit">${esc(project.ui.durationUnit || 'd')}</span>
            </div>
            <span class="inline-note">${isSum ? 'Rolled up from subtasks.' : (() => { const f = durationFactors(); return 'Number is in the selected unit (' + (project.ui.durationUnit === 'w' ? `weeks: 1w = ${f.w} working days` : project.ui.durationUnit === 'm' ? `months: 1m = ${f.m} working days` : 'working days') + '). 0 = milestone.'; })()}</span>
          </label>
          <div class="field"><span>% Complete</span>
            <div class="slider-row">
              <input id="dPercent" type="range" min="0" max="100" step="5" value="${draft.percent}" ${isSum ? 'disabled' : ''}>
              <output id="dPercentOut">${draft.percent}%</output>
            </div>
            ${isSum ? '<span class="inline-note">Weighted roll-up of subtasks.</span>' : ''}
          </div>
          <label class="field"><span>Start no earlier than</span>
            <input id="dConstraint" type="date" value="${escAttr(t.constraint || '')}" ${isSum || manual0 || !hasPreds0 ? 'disabled' : ''}>
            <button type="button" class="link-btn" id="dClearConstraint" ${isSum || manual0 || !t.constraint ? 'disabled' : ''}>Clear constraint</button>
          </label>
          <label class="field"><span>Actual start</span>
            <input id="dActualStart" type="date" value="${escAttr(t.actualStart || '')}" ${isSum ? 'disabled' : ''}>
          </label>
          <label class="field"><span>Actual finish</span>
            <input id="dActualFinish" type="date" value="${escAttr(t.actualFinish || '')}" ${isSum ? 'disabled' : ''}>
          </label>
        </div>
        <div class="checks">
          <label title="A zero-duration marker"><input type="checkbox" id="dMilestone" ${isMs0 ? 'checked' : ''} ${isSum ? 'disabled' : ''}> Milestone</label>
          <label title="Dependencies will not move a manually scheduled task"><input type="checkbox" id="dManual" ${t.manual ? 'checked' : ''} ${isSum ? 'disabled' : ''}> Manually scheduled</label>
        </div>
        <div class="field"><span>Bar color</span>
          <div class="swatch-row" id="dColors">
            <button type="button" class="swatch-btn${!draft.color ? ' selected' : ''}" data-color="" title="Default" aria-label="Default color" style="--sw:linear-gradient(90deg, #6366f1, #22d3ee)"></button>
            ${COLOR_PALETTE.map(c => `<button type="button" class="swatch-btn${draft.color === c.key ? ' selected' : ''}" data-color="${c.key}" title="${escAttr(c.label)}" aria-label="${escAttr(c.label)}" style="--sw:${escAttr(c.swatch)}"></button>`).join('')}
          </div>
        </div>
        <label class="field"><span>Notes</span>
          <textarea id="dNotes" rows="2" placeholder="Optional notes…">${esc(t.notes || '')}</textarea>
        </label>
        <div class="pred-section">
          <div class="pred-head"><span>Predecessors</span><span class="pred-hint">FS / SS / FF / SF · lag in working days (negative = lead)</span></div>
          <div id="dPredList"></div>
          <div id="dPredAdd"></div>
        </div>
        <div class="modal-actions">
          <button class="btn danger-ghost" type="button" id="dDelete">${icon('trash', 15)} Delete</button>
          <span class="spacer"></span>
          <button class="btn" type="button" data-close-modal>Cancel</button>
          <button class="btn primary" type="button" id="dApply">${icon('check', 15)} Apply</button>
        </div>`;

      const nameInp = card.querySelector('#dName');
      const assigneeInp = card.querySelector('#dAssignee');
      const startInp = card.querySelector('#dStart');
      const finishInp = card.querySelector('#dFinish');
      const durInp = card.querySelector('#dDur');
      const pctInp = card.querySelector('#dPercent');
      const pctOut = card.querySelector('#dPercentOut');
      const conInp = card.querySelector('#dConstraint');
      const clearConBtn = card.querySelector('#dClearConstraint');
      const actualStartInp = card.querySelector('#dActualStart');
      const actualFinishInp = card.querySelector('#dActualFinish');
      const msChk = card.querySelector('#dMilestone');
      const manChk = card.querySelector('#dManual');
      const notesInp = card.querySelector('#dNotes');
      const predListEl = card.querySelector('#dPredList');
      const predAddEl = card.querySelector('#dPredAdd');
      const colorsEl = card.querySelector('#dColors');

      colorsEl.addEventListener('click', ev => {
        const btn = ev.target.closest('[data-color]');
        if (!btn) return;
        draft.color = btn.dataset.color || null;
        colorsEl.querySelectorAll('.swatch-btn').forEach(el => el.classList.toggle('selected', el === btn));
      });

      function syncConstraint() {
        const manualNow = !isSum && manChk.checked;
        const hasPreds = draft.preds.length > 0;
        conInp.disabled = isSum || manualNow || !hasPreds;
        clearConBtn.disabled = isSum || manualNow || !hasPreds || !conInp.value;
        const lbl = card.querySelector('#dStartLabel');
        if (lbl) lbl.textContent = (!isSum && !manualNow && hasPreds) ? 'Start date (sets start-no-earlier-than)' : 'Start date';
      }

      function syncFinishFromStartDur() {
        if (isSum || !finishInp) return;
        const sd = dayFromStr(startInp.value);
        if (sd === null) return;
        const sSnap = snapFwd(sd);
        if (msChk.checked) {
          finishInp.value = strFromDay(sSnap);
          return;
        }
        const d = parseDurationInput(durInp.value, project.ui.durationUnit);
        const days = d !== null && d > 0 ? d : 1;
        finishInp.value = strFromDay(shiftWorkdays(sSnap, days - 1));
      }

      function predCandidates() {
        const a = analyzeStructure(project.tasks);
        const excluded = new Set([taskId]);
        const node = a.nodeOf.get(taskId);
        (function walk(n) {
          if (!n) return;
          for (const c of n.children) { excluded.add(c.task.id); walk(c); }
        })(node);
        let p = node && node.parent;
        while (p) { excluded.add(p.task.id); p = p.parent; }
        return project.tasks.filter(x => !excluded.has(x.id) && !draft.preds.some(pr => pr.id === x.id));
      }

      function renderDetailPreds() {
        if (isSum) {
          predListEl.innerHTML = '<div class="pred-empty">Summary tasks roll up their subtasks and can’t have predecessors.</div>';
          return;
        }
        if (!draft.preds.length) {
          predListEl.innerHTML = '<div class="pred-empty">No predecessors — this task starts from its own start date (unless manually scheduled).</div>';
          return;
        }
        predListEl.innerHTML = draft.preds.map((p, idx) => {
          const pt = findTask(p.id);
          const nm = pt ? pt.name : 'Missing task';
          const rowNo = pt ? project.tasks.indexOf(pt) + 1 : '?';
          return `<div class="pred-row" data-idx="${idx}">
            <span class="pred-name" title="${escAttr(nm)}"><b>${rowNo}.</b> ${esc(nm)}</span>
            <select class="mini-select" data-pred-field="type" title="Dependency type: FS, SS, FF, SF">
              ${['FS', 'SS', 'FF', 'SF'].map(tp => `<option value="${tp}"${p.type === tp ? ' selected' : ''}>${tp}</option>`).join('')}
            </select>
            <input class="mini-input" type="number" data-pred-field="lag" value="${Number(p.lag) || 0}" min="-365" max="365" step="1" title="Lag in working days (negative = lead)">
            <span class="pred-lag-unit">d</span>
            <button class="icon-btn tiny" type="button" data-pred-remove title="Remove predecessor" aria-label="Remove predecessor">${icon('x', 13)}</button>
          </div>`;
        }).join('');
      }

      function renderDetailAdd() {
        if (isSum) { predAddEl.innerHTML = ''; return; }
        const cands = predCandidates();
        if (!cands.length) {
          predAddEl.innerHTML = '<div class="pred-empty">No tasks available to add as a predecessor.</div>';
          return;
        }
        predAddEl.innerHTML = `<div class="pred-add-row">
          <select class="mini-select grow" id="dPredTask" title="Task to add as predecessor">
            ${cands.map(x => `<option value="${escAttr(x.id)}">${project.tasks.indexOf(x) + 1}. ${esc(x.name)}</option>`).join('')}
          </select>
          <select class="mini-select" id="dPredType" title="Dependency type">
            ${['FS', 'SS', 'FF', 'SF'].map(tp => `<option value="${tp}">${tp}</option>`).join('')}
          </select>
          <input class="mini-input" id="dPredLag" type="number" value="0" min="-365" max="365" step="1" title="Lag in working days">
          <button class="btn small" id="dPredAddBtn" type="button">${icon('plus', 14)} Add</button>
        </div>`;
        predAddEl.querySelector('#dPredAddBtn').addEventListener('click', () => {
          const sel = predAddEl.querySelector('#dPredTask');
          const pid = sel ? sel.value : null;
          if (!pid || !findTask(pid)) return;
          if (draft.preds.some(pr => pr.id === pid)) { toast('That task is already a predecessor', 'info'); return; }
          if (createsCycle(pid, taskId)) { toast('That dependency would create a cycle', 'err'); return; }
          const type = predAddEl.querySelector('#dPredType').value;
          const lag = clamp(Math.trunc(Number(predAddEl.querySelector('#dPredLag').value) || 0), -365, 365);
          draft.preds.push({ id: pid, type, lag });
          renderDetailPreds();
          renderDetailAdd();
          syncConstraint();
        });
      }

      predListEl.addEventListener('change', ev => {
        const f = ev.target.closest('[data-pred-field]');
        if (!f) return;
        const row = f.closest('.pred-row');
        if (!row) return;
        const idx = Number(row.dataset.idx);
        const p = draft.preds[idx];
        if (!p) return;
        if (f.dataset.predField === 'type') p.type = f.value;
        else p.lag = clamp(Math.trunc(Number(f.value) || 0), -365, 365);
      });
      predListEl.addEventListener('click', ev => {
        const btn = ev.target.closest('[data-pred-remove]');
        if (!btn) return;
        const row = btn.closest('.pred-row');
        if (!row) return;
        const idx = Number(row.dataset.idx);
        draft.preds.splice(idx, 1);
        renderDetailPreds();
        renderDetailAdd();
        syncConstraint();
      });

      pctInp.addEventListener('input', () => {
        draft.percent = clamp(Number(pctInp.value) || 0, 0, 100);
        pctOut.textContent = draft.percent + '%';
      });

      startInp.addEventListener('change', () => {
        if (isSum) return;
        const manualNow = manChk.checked;
        if (!manualNow && draft.preds.length && startInp.value) conInp.value = startInp.value;
        syncConstraint();
        syncFinishFromStartDur();
      });
      if (finishInp) {
        finishInp.addEventListener('change', () => {
          if (isSum) return;
          const sd = dayFromStr(startInp.value);
          const fd = dayFromStr(finishInp.value);
          if (sd === null || fd === null) return;
          const sSnap = snapFwd(sd);
          if (fd < sSnap) {
            toast('Finish date cannot be before start date', 'err');
            syncFinishFromStartDur();
            return;
          }
          const newDur = clamp(Math.max(1, workdaysInclusive(sSnap, fd)), 1, 3650);
          msChk.checked = false;
          durInp.disabled = false;
          durInp.value = durationParts(newDur, project.ui.durationUnit).num;
          finishInp.value = strFromDay(shiftWorkdays(sSnap, newDur - 1));
        });
      }
      conInp.addEventListener('change', syncConstraint);
      conInp.addEventListener('input', syncConstraint);
      clearConBtn.addEventListener('click', () => { conInp.value = ''; syncConstraint(); });
      manChk.addEventListener('change', () => {
        if (manChk.checked) conInp.value = '';
        syncConstraint();
      });
      msChk.addEventListener('change', () => {
        if (isSum) return;
        if (msChk.checked) {
          durInp.value = '0';
          durInp.disabled = true;
        } else {
          durInp.disabled = false;
          const cur = parseDurationInput(durInp.value, project.ui.durationUnit);
          if (cur === null || cur === 0) durInp.value = durationParts(1, project.ui.durationUnit).num;
        }
        syncFinishFromStartDur();
      });
      durInp.addEventListener('change', () => {
        if (isSum) return;
        const parsed = parseDurationInput(durInp.value, project.ui.durationUnit);
        if (parsed === 0) {
          msChk.checked = true;
          durInp.value = '0';
          durInp.disabled = true;
        } else if (parsed !== null) {
          durInp.value = durationParts(Math.max(1, parsed), project.ui.durationUnit).num;
        }
        syncFinishFromStartDur();
      });

      card.querySelector('#dApply').addEventListener('click', () => {
        const task = findTask(taskId);
        if (!task) { closeModal(); return; }
        const nm = nameInp.value.trim();
        const assigneeVal = assigneeInp ? assigneeInp.value.trim().slice(0, 120) : '';
        if (isSum) {
          pushUndo();
          if (nm) task.name = nm.slice(0, 300);
          task.assignee = assigneeVal;
          task.notes = notesInp.value.slice(0, 5000);
          task.color = (draft.color && COLOR_KEYS.has(draft.color)) ? draft.color : null;
          closeModal();
          refresh();
          return;
        }
        const manual = manChk.checked;
        let milestone = msChk.checked;
        let dur = parseDurationInput(durInp.value, project.ui.durationUnit);
        if (dur === null) dur = task.dur;
        dur = clamp(dur, 0, 3650);
        if (dur === 0) milestone = true;
        if (!milestone && dur < 1) dur = 1;

        const startD = dayFromStr(startInp.value);
        const conD = dayFromStr(conInp.value);
        const actualStartD = actualStartInp ? dayFromStr(actualStartInp.value) : null;
        const actualFinishD = actualFinishInp ? dayFromStr(actualFinishInp.value) : null;
        const validIds = new Set(project.tasks.map(x => x.id));
        const preds = [];
        const seen = new Set();
        let skippedCycle = 0;
        for (const p of draft.preds) {
          if (!validIds.has(p.id) || p.id === task.id || seen.has(p.id)) continue;
          if (createsCycle(p.id, task.id)) { skippedCycle += 1; continue; }
          seen.add(p.id);
          preds.push({
            id: p.id,
            type: ['FS', 'SS', 'FF', 'SF'].includes(p.type) ? p.type : 'FS',
            lag: clamp(Math.trunc(Number(p.lag) || 0), -365, 365),
          });
        }
        if (skippedCycle) toast('Skipped cyclic predecessor(s)', 'err');

        pushUndo();
        if (nm) task.name = nm.slice(0, 300);
        task.assignee = assigneeVal;
        task.notes = notesInp.value.slice(0, 5000);
        task.manual = manual;
        task.milestone = milestone;
        task.dur = milestone ? 0 : Math.max(1, dur);
        task.percent = clamp(Math.round(draft.percent), 0, 100);
        task.color = (draft.color && COLOR_KEYS.has(draft.color)) ? draft.color : null;
        if (startD !== null) task.start = strFromDay(snapFwd(startD));
        task.actualStart = actualStartD !== null ? strFromDay(actualStartD) : null;
        task.actualFinish = actualFinishD !== null ? strFromDay(actualFinishD) : null;
        task.preds = preds;
        task.constraint = (!manual && preds.length && conD !== null) ? strFromDay(snapFwd(conD)) : null;
        closeModal();
        refresh();
      });

      card.querySelector('#dDelete').addEventListener('click', () => {
        closeModal();
        deleteTask(taskId);
      });

      renderDetailPreds();
      renderDetailAdd();
      syncConstraint();

      if (focusPreds) {
        setTimeout(() => {
          const el = predAddEl.querySelector('#dPredTask') || predAddEl;
          if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
          if (el && el.focus) el.focus();
        }, 40);
      } else {
        nameInp.focus();
        nameInp.select();
      }
    }, 'wide');
  }

  // ---------- settings modal (calendar, localization, baseline, templates, history) ----------

  function openSettingsModal() {
    if (!project || !derived) return;
    openModal(card => {
      card.classList.add('settings-modal');
      const cal = sanitizeCalendar(project.calendar);
      const wdLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const wsLabels = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const u = project.ui;
      const users = loadUserTemplates();
      const renderHistoryItems = () => {
        const list = loadHistory(project.id);
        return list.length
          ? list.map((h, i) => `<div class="history-item"><span class="h-meta">${esc(formatUpdated(h.at))}${h.manual ? ' · Manual' : ''}<span>${esc(h.name || 'Project')} · ${Number(h.taskCount) || 0} task(s)</span></span><button class="btn small" type="button" data-restore-history="${i}">Restore</button></div>`).join('')
          : '<div class="inline-note">No saved snapshots yet — snapshots are created automatically every few minutes or on demand.</div>';
      };
      card.innerHTML = `
        <div class="modal-head">
          <span class="modal-ico">${icon('settings', 20)}</span>
          <h3 class="modal-title">Project Settings</h3>
          <button class="icon-btn" type="button" data-close-modal title="Close" aria-label="Close">${icon('x', 16)}</button>
        </div>
        <div class="settings-grid">
          <section class="settings-section">
            <h4>Working Calendar</h4>
            <div class="weekday-checks">
              ${wdLabels.map((d, i) => `<label title="Working day"><input type="checkbox" data-wd="${i}"${cal.workdays[i] ? ' checked' : ''}>${d}</label>`).join('')}
            </div>
            <label class="field"><span>Holidays / non-working dates (YYYY-MM-DD, one per line)</span>
              <textarea id="setHolidays" rows="3" placeholder="2027-01-01\n2027-07-04">${esc(cal.holidays.join('\n'))}</textarea>
            </label>
          </section>
          <section class="settings-section">
            <h4>Localization</h4>
            <label class="field"><span>Date format</span>
              <select id="setDateFormat">
                <option value="locale"${u.dateFormat === 'locale' ? ' selected' : ''}>Locale default</option>
                <option value="iso"${u.dateFormat === 'iso' ? ' selected' : ''}>ISO — YYYY-MM-DD</option>
                <option value="us"${u.dateFormat === 'us' ? ' selected' : ''}>US — MM/DD/YYYY</option>
                <option value="eu"${u.dateFormat === 'eu' ? ' selected' : ''}>EU — DD/MM/YYYY</option>
              </select>
            </label>
            <label class="field"><span>Week starts on</span>
              <select id="setWeekStart">
                ${wsLabels.map((d, i) => `<option value="${i}"${u.weekStart === i ? ' selected' : ''}>${d}</option>`).join('')}
              </select>
            </label>
            <label class="field"><span>Working hours per day</span>
              <input id="setHoursPerDay" type="number" min="1" max="24" step="1" value="${escAttr(u.hoursPerDay || 8)}">
            </label>
            <label class="field"><span>Duration display unit</span>
              <select id="setDurationUnit">
                <option value="d"${u.durationUnit === 'd' ? ' selected' : ''}>d · days</option>
                <option value="w"${u.durationUnit === 'w' ? ' selected' : ''}>w · weeks</option>
                <option value="m"${u.durationUnit === 'm' ? ' selected' : ''}>m · months</option>
              </select>
            </label>
          </section>
          <section class="settings-section">
            <h4>Status & Baseline</h4>
            <label class="field"><span>Status date (for overdue highlighting)</span>
              <input id="setStatusDate" type="date" value="${escAttr(project.statusDate || '')}">
            </label>
            <label class="checks" style="margin:4px 0 8px"><input type="checkbox" id="setShowBaseline"${u.showBaseline !== false ? ' checked' : ''}> Show baseline bars</label>
            <div class="inline-note" id="setBaselineInfo">${project.baseline ? 'Baseline saved ' + esc(formatUpdated(project.baseline.savedAt)) : 'No baseline saved yet.'}</div>
            <div class="settings-row" style="margin-top:8px">
              <button class="btn small primary" type="button" id="setSaveBaseline">${icon('baseline', 13)} ${project.baseline ? 'Update Baseline' : 'Save Baseline'}</button>
              <button class="btn small danger-ghost" type="button" id="setClearBaseline"${project.baseline ? '' : ' disabled'}>Clear Baseline</button>
            </div>
          </section>
          <section class="settings-section">
            <h4>Templates</h4>
            <label class="field"><span>Save current project as template</span>
              <div class="settings-row">
                <input id="setTemplateName" maxlength="100" value="${escAttr(project.name)}" style="flex:1 1 150px">
                <button class="btn small" type="button" id="setSaveTemplate">${icon('copy', 13)} Save</button>
              </div>
            </label>
            <div id="setUserTemplates" class="history-list">
              ${users.length ? users.map(tp => `<div class="history-item"><span class="h-meta">${esc(tp.name || 'Template')}</span><button class="btn small danger-ghost" type="button" data-del-template="${escAttr(tp.id)}">Delete</button></div>`).join('') : '<div class="inline-note">No custom templates yet — save this project to reuse its structure for new projects.</div>'}
            </div>
          </section>
          <section class="settings-section" style="grid-column:1 / -1">
            <div class="settings-row" style="justify-content:space-between;align-items:center;margin-bottom:6px">
              <h4 style="margin:0">Version History</h4>
              <div class="settings-row">
                ${previousSnapshot ? `<button class="btn small" type="button" id="setRestorePrevious">${icon('rotate', 13)} Restore previous copy</button>` : ''}
                <button class="btn small" type="button" id="setSaveSnapshot">${icon('history', 13)} Save Snapshot Now</button>
              </div>
            </div>
            <div id="setHistoryList" class="history-list">
              ${renderHistoryItems()}
            </div>
          </section>
        </div>
        <div class="modal-actions">
          <span class="spacer"></span>
          <button class="btn" type="button" data-close-modal>Cancel</button>
          <button class="btn primary" type="button" id="setApply">${icon('check', 15)} Apply</button>
        </div>`;

      card.querySelector('#setSaveBaseline').addEventListener('click', () => {
        saveBaseline();
        const info = card.querySelector('#setBaselineInfo');
        if (info) info.textContent = 'Baseline saved ' + formatUpdated(project.baseline && project.baseline.savedAt);
        const clr = card.querySelector('#setClearBaseline');
        if (clr) clr.disabled = false;
      });
      card.querySelector('#setClearBaseline').addEventListener('click', () => {
        clearBaseline();
        const info = card.querySelector('#setBaselineInfo');
        if (info) info.textContent = 'No baseline saved yet.';
        const clr = card.querySelector('#setClearBaseline');
        if (clr) clr.disabled = true;
      });
      const restorePrevBtn = card.querySelector('#setRestorePrevious');
      if (restorePrevBtn) restorePrevBtn.addEventListener('click', restorePreviousCopy);
      card.querySelector('#setSaveSnapshot').addEventListener('click', async () => {
        const saved = await pushHistorySnapshot({ force: true, manual: true });
        const listEl = card.querySelector('#setHistoryList');
        if (listEl) listEl.innerHTML = renderHistoryItems();
        toast(saved ? 'Snapshot saved to version history' : 'Current state already matches the latest snapshot', saved ? 'ok' : 'info');
      });
      card.querySelector('#setSaveTemplate').addEventListener('click', () => {
        const nm = card.querySelector('#setTemplateName').value.trim();
        if (!saveCurrentAsTemplate(nm)) return;
        toast('Template saved', 'ok');
        const list = card.querySelector('#setUserTemplates');
        const usersNow = loadUserTemplates();
        if (list) list.innerHTML = usersNow.map(tp => `<div class="history-item"><span class="h-meta">${esc(tp.name || 'Template')}</span><button class="btn small danger-ghost" type="button" data-del-template="${escAttr(tp.id)}">Delete</button></div>`).join('');
      });
      card.querySelector('.settings-grid').addEventListener('click', ev => {
        const del = ev.target.closest('[data-del-template]');
        if (del) {
          const id = del.dataset.delTemplate;
          saveUserTemplates(loadUserTemplates().filter(t => t.id !== id));
          populateTemplateSelect();
          del.closest('.history-item').remove();
          return;
        }
        const histBtn = ev.target.closest('[data-restore-history]');
        if (histBtn) restoreHistoryItem(Number(histBtn.dataset.restoreHistory));
      });
      card.querySelector('#setApply').addEventListener('click', () => {
        const wds = Array.from(card.querySelectorAll('[data-wd]')).map(cb => cb.checked);
        if (!wds.some(Boolean)) { toast('Select at least one working day', 'err'); return; }
        const holSeen = new Set();
        const holidays = [];
        let badHolidays = 0;
        for (const piece of card.querySelector('#setHolidays').value.split(/[\n,;]+/)) {
          const s = piece.trim();
          if (!s) continue;
          const d = dayFromStr(s);
          if (d === null) { badHolidays += 1; continue; }
          const norm = strFromDay(d);
          if (!holSeen.has(norm)) { holSeen.add(norm); holidays.push(norm); }
        }
        const dateFormat = card.querySelector('#setDateFormat').value;
        const weekStart = Number(card.querySelector('#setWeekStart').value);
        const hoursPerDay = clamp(Math.round(Number(card.querySelector('#setHoursPerDay').value) || 8), 1, 24);
        const durationUnit = card.querySelector('#setDurationUnit').value;
        const showBaseline = card.querySelector('#setShowBaseline').checked;
        const statusVal = card.querySelector('#setStatusDate').value;
        const statusDay = dayFromStr(statusVal);
        store.set(STORAGE.defaults, JSON.stringify({ dateFormat: dateFormat, weekStart: weekStart, hoursPerDay: hoursPerDay, durationUnit: durationUnit }));
        change(() => {
          project.calendar = { workdays: wds, holidays: holidays };
          project.ui.dateFormat = dateFormat;
          project.ui.weekStart = weekStart;
          project.ui.hoursPerDay = hoursPerDay;
          project.ui.durationUnit = durationUnit;
          project.ui.showBaseline = showBaseline;
          project.statusDate = statusDay !== null ? strFromDay(statusDay) : null;
        });
        closeModal();
        toast(badHolidays ? `Settings applied (ignored ${badHolidays} invalid holiday date(s))` : 'Settings applied', badHolidays ? 'info' : 'ok');
      });
    }, 'wide');
  }

  // ---------- dependency editor modal ----------

  function openDependencyModal(fromId, toId) {
    if (!project) return;
    const source = findTask(fromId), target = findTask(toId);
    if (!source || !target) return;
    const pred = (target.preds || []).find(p => p.id === fromId);
    if (!pred) return;
    openModal(card => {
      card.innerHTML = `
        <div class="modal-head">
          <span class="modal-ico">${icon('link', 20)}</span>
          <h3 class="modal-title">Dependency</h3>
          <button class="icon-btn" type="button" data-close-modal title="Close" aria-label="Close">${icon('x', 16)}</button>
        </div>
        <div class="inline-note" style="margin-bottom:12px"><b>${esc(source.name)}</b> → <b>${esc(target.name)}</b></div>
        <div class="modal-grid">
          <label class="field"><span>Type</span>
            <select id="depType">
              ${['FS', 'SS', 'FF', 'SF'].map(tp => `<option value="${tp}"${(pred.type || 'FS') === tp ? ' selected' : ''}>${tp}</option>`).join('')}
            </select>
          </label>
          <label class="field"><span>Lag (working days, negative = lead)</span>
            <input id="depLag" type="number" step="1" value="${Number(pred.lag) || 0}">
          </label>
        </div>
        <div class="modal-actions">
          <button class="btn danger-ghost" type="button" id="depDelete">${icon('trash', 15)} Delete Link</button>
          <span class="spacer"></span>
          <button class="btn" type="button" data-close-modal>Cancel</button>
          <button class="btn primary" type="button" id="depSave">${icon('check', 15)} Save</button>
        </div>`;
      card.querySelector('#depSave').addEventListener('click', () => {
        const type = card.querySelector('#depType').value;
        const lag = clamp(Math.trunc(Number(card.querySelector('#depLag').value) || 0), -365, 365);
        const t = findTask(toId);
        if (t) {
          const p = (t.preds || []).find(x => x.id === fromId);
          if (p && (p.type !== type || p.lag !== lag)) {
            change(() => { p.type = ['FS', 'SS', 'FF', 'SF'].includes(type) ? type : 'FS'; p.lag = lag; });
            toast('Dependency updated', 'ok');
          }
        }
        closeModal();
      });
      card.querySelector('#depDelete').addEventListener('click', () => {
        const t = findTask(toId);
        if (t) {
          change(() => { t.preds = (t.preds || []).filter(p => p.id !== fromId); });
          toast('Dependency removed', 'ok');
        }
        closeModal();
      });
    });
  }

  // ---------- CSV / TSV data helpers & modal (csv.js) ----------

  function csvValueForTask(t, col, rowNo, rowNoMap) {
    const unit = project.ui.durationUnit || 'd';
    switch (col) {
      case 'id': return String(rowNo);
      case 'wbs': return (derived.wbs && derived.wbs.get(t.id)) || '';
      case 'ind': {
        const info = derived.info.get(t.id) || {};
        const marks = [];
        if (!derived.summaryIds.has(t.id) && (t.milestone || t.dur === 0)) marks.push('milestone');
        if (t.manual) marks.push('manual');
        if (info.critical) marks.push('critical');
        if (isTaskOverdue(t, derived.summaryIds.has(t.id))) marks.push('overdue');
        if (t.notes && t.notes.trim()) marks.push('notes');
        return marks.join('; ');
      }
      case 'name': return t.name || '';
      case 'dur': return formatDuration(t.dur, unit);
      case 'start': return t.start || '';
      case 'finish': return t.finish || '';
      case 'preds': return formatPreds(t, rowNoMap);
      case 'prog': return String(t.percent || 0);
      case 'assignee': return t.assignee || '';
      case 'actualStart': return t.actualStart || '';
      case 'actualFinish': return t.actualFinish || '';
      case 'remaining': return formatDuration(remainingDuration(t), unit);
      case 'blStart': { const b = taskBaseline(t); return b && b.start ? b.start : ''; }
      case 'blFinish': { const b = taskBaseline(t); return b && b.finish ? b.finish : ''; }
      case 'blDur': { const b = taskBaseline(t); return b && b.dur != null ? formatDuration(b.dur, unit) : ''; }
      case 'varStart': return fmtSignedDays(varianceInfo(t).start);
      case 'varFinish': return fmtSignedDays(varianceInfo(t).finish);
      case 'varDur': return fmtSignedDays(varianceInfo(t).dur);
      case 'slack': { const info = derived.info.get(t.id) || {}; return info.float != null ? info.float + ' d' : ''; }
      case 'notes': return t.notes || '';
      default: return '';
    }
  }
  function exportDelimited(delimiter) {
    if (!project || !derived) return;
    const cols = (project.ui.columns || []).filter(c => COLUMN_ORDER.includes(c));
    const useCols = cols.length ? cols : ['name'];
    const header = useCols.map(c => COLUMN_LABELS[c] || c);
    const vt = visibleTasks();
    const rowNo = new Map(project.tasks.map((t, i) => [t.id, i + 1]));
    const rows = vt.map(t => useCols.map(c => csvValueForTask(t, c, rowNo.get(t.id) || '', rowNo)));
    const all = [header].concat(rows);
    const text = all.map(r => r.map(CSV.csvEscape).join(delimiter)).join('\r\n');
    const isTsv = delimiter === '\t';
    const blob = new Blob([text], { type: isTsv ? 'text/tab-separated-values;charset=utf-8' : 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safe = (project.name || 'project').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'project';
    a.href = url;
    a.download = safe + (isTsv ? '.tsv' : '.csv');
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
    toast(`Exported ${rows.length} task(s) as ${isTsv ? 'TSV' : 'CSV'}`, 'ok');
  }
  function parseImportTasks(text) {
    return CSV.parseImportTasks(text, {
      calendar: project ? project.calendar : null,
      dateFormat: project && project.ui ? project.ui.dateFormat : 'locale',
      projectStartDate: project ? project.startDate : undefined,
    });
  }
  function applyImportedTasks(tasks, mode) {
    if (!project || !Array.isArray(tasks) || !tasks.length) return;
    change(() => {
      if (mode === 'replace') {
        project.tasks = tasks;
        project.baseline = null;
      } else {
        project.tasks = project.tasks.concat(tasks);
      }
      normalizeLevels(project.tasks);
      cleanupSummaries();
      selectOnly(tasks[0] ? tasks[0].id : null);
    });
    closeModal();
    toast(`Imported ${tasks.length} task(s)`, 'ok');
  }
  function openDataModal(initialText) {
    if (!project) return;
    openModal(card => {
      card.innerHTML = `
        <div class="modal-head">
          <span class="modal-ico">${icon('table', 20)}</span>
          <h3 class="modal-title">CSV / TSV Data</h3>
          <button class="icon-btn" type="button" data-close-modal title="Close" aria-label="Close">${icon('x', 16)}</button>
        </div>
        <div class="settings-section" style="margin-bottom:12px">
          <h4>Export</h4>
          <div class="inline-note" style="margin-bottom:8px">Exports the current table columns for the visible tasks, ready for Excel or a spreadsheet.</div>
          <div class="settings-row">
            <button class="btn" type="button" id="dataExportCsv">${icon('download', 15)} Export CSV</button>
            <button class="btn" type="button" id="dataExportTsv">${icon('download', 15)} Export TSV</button>
            <button class="btn" type="button" id="dataCopyRows">${icon('copy', 15)} Copy selected rows</button>
            <button class="btn" type="button" id="dataPasteRows">${icon('plus', 15)} Paste rows after selection</button>
          </div>
        </div>
        <div class="settings-section">
          <h4>Import CSV / TSV</h4>
          <div class="inline-note" style="margin-bottom:8px">Paste tab-separated or comma-separated rows with a header row. Recognized columns: Description, Duration, Start, Predecessors, % Complete, Assignee, WBS / Level, Milestone, Manual, Notes, Actual Start, Actual Finish, Color.</div>
          <div class="settings-row" style="margin-bottom:8px">
            <button class="btn small" type="button" id="dataChooseFile">${icon('upload', 13)} Choose CSV / TSV file…</button>
          </div>
          <textarea id="dataPaste" class="csv-area" placeholder="Description\tDuration\tStart\tPredecessors\tAssignee\nTask A\t5\t2027-01-04\t\tAlice\nTask B\t3\t\t1FS\tBob">${esc(initialText || '')}</textarea>
          <div id="dataPreview" class="import-preview"></div>
          <div class="modal-actions" style="margin-top:12px">
            <button class="btn" type="button" id="dataImportAppend">Append tasks</button>
            <button class="btn primary" type="button" id="dataImportReplace">Replace project tasks</button>
          </div>
        </div>`;
      const txt = card.querySelector('#dataPaste');
      const prev = card.querySelector('#dataPreview');
      const refreshPrev = () => {
        const raw = txt.value;
        if (!raw.trim()) { prev.textContent = 'Paste rows above to preview the import.'; return; }
        const res = parseImportTasks(raw);
        if (res.error) { prev.textContent = res.error; return; }
        const cols = res.fieldMap.filter(Boolean);
        prev.innerHTML = `<b>${res.tasks.length}</b> task(s) parsed · columns: ${esc(cols.join(', '))}<br>${res.tasks.slice(0, 4).map(t => esc(t.name)).join(' · ')}${res.tasks.length > 4 ? ' …' : ''}`;
      };
      txt.addEventListener('input', refreshPrev);
      refreshPrev();
      card.querySelector('#dataExportCsv').addEventListener('click', () => exportDelimited(','));
      card.querySelector('#dataExportTsv').addEventListener('click', () => exportDelimited('\t'));
      card.querySelector('#dataCopyRows').addEventListener('click', () => { copySelectedRows(); });
      card.querySelector('#dataPasteRows').addEventListener('click', () => { closeModal(); pasteRowsAfter(null); });
      card.querySelector('#dataChooseFile').addEventListener('click', () => { csvFileInput.value = ''; csvFileInput.click(); });
      card.querySelector('#dataImportReplace').addEventListener('click', () => {
        const res = parseImportTasks(txt.value);
        if (res.error) { toast(res.error, 'err'); return; }
        applyImportedTasks(res.tasks, 'replace');
      });
      card.querySelector('#dataImportAppend').addEventListener('click', () => {
        const res = parseImportTasks(txt.value);
        if (res.error) { toast(res.error, 'err'); return; }
        applyImportedTasks(res.tasks, 'append');
      });
    }, 'wide');
  }

  // ---------- help modal ----------

  function openHelp() {
    openModal(card => {
      card.innerHTML = `
        <div class="modal-head">
          <span class="modal-ico">${icon('help', 20)}</span>
          <h3 class="modal-title">Help & Shortcuts</h3>
          <button class="icon-btn" type="button" data-close-modal title="Close" aria-label="Close">${icon('x', 16)}</button>
        </div>
        <div class="help-body">
          <div class="help-grid">
            <div>
              <h4>Tasks & structure</h4>
              <ul class="help-list">
                <li><b>Add task</b> — <kbd>Insert</kbd> (below) or right-click → <b>Add Task Above</b> / <b>Add Task Below</b></li>
                <li><b>Multi-select</b> — <kbd>Ctrl</kbd>+click toggles rows, <kbd>Shift</kbd>+click selects a range, or use <kbd>Shift</kbd>+<kbd>↑</kbd> / <kbd>Shift</kbd>+<kbd>↓</kbd>; click outside the rows to clear the selection; Indent/Outdent and Bar Color apply to all selected rows</li>
                <li><b>Select up / down</b> — <kbd>↑</kbd> / <kbd>↓</kbd> moves the selection between rows</li>
                <li><b>Indent / Outdent</b> — <kbd>Alt</kbd>+<kbd>→</kbd> / <kbd>Alt</kbd>+<kbd>←</kbd></li>
                <li><b>Move up / down</b> — <kbd>Alt</kbd>+<kbd>↑</kbd> / <kbd>Alt</kbd>+<kbd>↓</kbd></li>
                <li><b>Rename</b> — <kbd>F2</kbd></li>
                <li><b>Delete</b> — <kbd>Delete</kbd> (works on all selected rows)</li>
                <li><b>Copy / paste rows</b> — <kbd>Ctrl</kbd>+<kbd>C</kbd> / <kbd>Ctrl</kbd>+<kbd>V</kbd>, or use the Task menu / CSV Data dialog</li>
                <li><b>Task details</b> — double-click a task row or bar (actual start/finish dates are here too)</li>
                <li><b>Reorder rows</b> — drag the grip handle in the ID column</li>
                <li><b>Undo / Redo</b> — <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd></li>
                <li><b>Filter &amp; group</b> — use the toolbar search box, filter, phase and grouping selectors; expand/collapse all buttons are beside them</li>
              </ul>
              <h4>Columns & context menus</h4>
              <ul class="help-list">
                <li><b>Reorder columns</b> — drag a column header left / right</li>
                <li><b>Resize columns</b> — drag the right edge of a column header</li>
                <li><b>Add / remove columns</b> — right-click the header row (or use the columns icon)</li>
                <li><b>Task list</b> — right-click a task for all task actions, including <b>Bar Color</b></li>
              </ul>
            </div>
            <div>
              <h4>Gantt chart</h4>
              <ul class="help-list">
                <li><b>Reschedule</b> — drag a bar left / right</li>
                <li><b>Change duration</b> — drag the right edge of a bar</li>
                <li><b>Timeline zoom</b> — <kbd>Ctrl</kbd>+scroll, <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>-</kbd>, or the timeline zoom selector</li>
                <li><b>Whole-interface zoom</b> — the monitor <b>−</b> / <b>+</b> buttons in the top bar</li>
                <li><b>Critical path</b> — toggle with the lightning button</li>
                <li><b>Bar labels</b> — toggle with the tag button</li>
                <li><b>Bar color</b> — right-click a task → <b>Bar Color</b>, or use Task Details</li>
                <li><b>Predecessors</b> — edit in the table (e.g. <code>2FS+1, 3SS</code>) or in Task Details; click a dependency link to edit its type/lag or delete it; drag the circle at the end of a bar onto another task to link them</li>
                <li><b>Baseline &amp; variance</b> — save/clear a baseline in Project Settings (gear icon); baseline bars appear under tasks, and Baseline/Variance columns are available from the Columns menu</li>
                <li><b>Status date</b> — set it in Project Settings to highlight overdue tasks (before the status date and not complete)</li>
                <li><b>Durations</b> — click a duration to select its number, then type a value in the unit shown beside the cell; pick the unit (d / w / m) in the toolbar (${(() => { const f = durationFactors(); return `1w = ${f.w}d, 1m = ${f.m}d`; })()})</li>
                <li><b>Clean dependency links</b> — links route around task bars with rounded corners and modern dot endpoints</li>
              </ul>
              <h4>Files, export & projects</h4>
              <ul class="help-list">
                <li><b>Save project file</b> — <kbd>Ctrl</kbd>+<kbd>S</kbd> downloads a complete <code>.jgantt.json</code> copy (including the previous copy for recovery). Browsers cannot confirm where the download went, so keep backups in a folder you control</li>
                <li><b>Open project file</b> — <kbd>Ctrl</kbd>+<kbd>O</kbd> opens a <code>.jgantt.json</code> file; if it differs from a browser copy with the same identity, J-GANTT asks whether to open a separate copy or replace the browser copy</li>
                <li><b>Export</b> — image button opens a <b>preview</b> with format, page/picture size, zoom, date range, columns (auto-fit to all text, or narrow to content only with shortened titles), theme, colors and resolution (the calendar grid runs to the edge); then you choose where to save the JPG or PDF</li>
                <li><b>Projects</b> — projects autosave in browser IndexedDB and appear on the home screen. Removed projects stay in Trash for 30 days</li>
                <li><b>CSV / TSV</b> — the table button opens export/copy and paste/file import with predecessor and actual-date columns</li>
                <li><b>Templates</b> — pick a built-in template on the home screen or save the current project as a custom template in Project Settings</li>
                <li><b>Localization &amp; calendar</b> — Project Settings lets you choose the working week, holidays, date format, week start, hours/day and duration unit defaults</li>
                <li><b>Version history</b> — Project Settings lists automatic snapshots you can restore</li>
                <li><b>Multi-page PDF</b> — enable the multi-page option in the PDF export dialog to split tall charts across pages</li>
              </ul>
            </div>
          </div>
          <div class="help-note">
            Dependencies: <b>FS</b> Finish→Start · <b>SS</b> Start→Start · <b>FF</b> Finish→Finish · <b>SF</b> Start→Finish.
            Lag is in working days and may be negative (lead). Non-working days come from the project working calendar (default Mon–Fri + no holidays; customise in Project Settings); milestones have 0 duration.
            Setting a start date on an auto-scheduled task with predecessors adds a “start no earlier than” constraint; use <b>Clear Start Constraint</b> to release it.
          </div>
        </div>`;
    });
  }

  // ---------- rendering: table ----------

  function beginRenderCache() {
    if (!project) { renderCache = null; return null; }
    const byId = new Map();
    const rowNoMap = new Map();
    for (let i = 0; i < project.tasks.length; i++) {
      const t = project.tasks[i];
      byId.set(t.id, t);
      rowNoMap.set(t.id, i + 1);
    }
    renderCache = {
      byId,
      rowNoMap,
      structure: (derived && derived.structure) ? derived.structure : analyzeStructure(project.tasks),
      vtasks: null,
      drows: null,
      chainIds: null,
    };
    return renderCache;
  }

  function dependencyChainIds(seedIds) {
    const chain = new Set();
    if (!project || !seedIds || !seedIds.length) return chain;
    const byId = renderCache ? renderCache.byId : new Map(project.tasks.map(t => [t.id, t]));
    const succMap = new Map();
    for (const t of project.tasks) {
      for (const p of (t.preds || [])) {
        let arr = succMap.get(p.id);
        if (!arr) { arr = []; succMap.set(p.id, arr); }
        arr.push(t.id);
      }
    }
    const up = [], down = [];
    for (const id of seedIds) { up.push(id); down.push(id); chain.add(id); }
    while (up.length) {
      const id = up.pop();
      const t = byId.get(id);
      if (!t) continue;
      for (const p of (t.preds || [])) {
        if (!chain.has(p.id) && byId.has(p.id)) { chain.add(p.id); up.push(p.id); }
      }
    }
    while (down.length) {
      const id = down.pop();
      const succs = succMap.get(id);
      if (!succs) continue;
      for (const sid of succs) {
        if (!chain.has(sid)) { chain.add(sid); down.push(sid); }
      }
    }
    return chain;
  }
  function selectionChainIds() {
    if (!project) return new Set();
    if (renderCache && renderCache.chainIds) return renderCache.chainIds;
    const seeds = selectedTaskIds();
    const res = seeds.length ? dependencyChainIds(seeds) : new Set();
    if (renderCache) renderCache.chainIds = res;
    return res;
  }

  function indicatorHtml(t, info, isSum, cpOn) {
    const out = [];
    if (isTaskOverdue(t, isSum)) out.push(`<span class="ind crit" title="Overdue (finish is before status date)">${icon('alert', 12)}</span>`);
    if (!isSum && (t.milestone || t.dur === 0)) out.push(`<span class="ind" title="Milestone">${icon('diamond', 12)}</span>`);
    if (!isSum && t.manual) out.push(`<span class="ind" title="Manually scheduled">${icon('lock', 12)}</span>`);
    if (!isSum && t.constraint) out.push(`<span class="ind" title="Start no earlier than ${escAttr(t.constraint)}">${icon('pin', 12)}</span>`);
    if (cpOn && info.critical) out.push(`<span class="ind crit" title="Critical task">${icon('zap', 12)}</span>`);
    if (info.cyclic) out.push(`<span class="ind crit" title="Dependency cycle — check predecessors">${icon('alert', 12)}</span>`);
    if (t.notes && t.notes.trim()) out.push(`<span class="ind" title="${escAttr(t.notes.slice(0, 140))}">${icon('note', 12)}</span>`);
    return out.join('');
  }

  function renderTable() {
    if (!project || !derived) return;
    let cols = project.ui.columns.filter(c => COLUMN_ORDER.includes(c));
    if (!cols.length) cols = ['name'];

    const drows = displayRows();
    tableHeader.innerHTML = cols.map(c =>
      `<div class="th c-${c}" data-col="${c}" title="${escAttr(COLUMN_LABELS[c])} — drag to reorder · drag edge to resize · right-click for columns">
        <span class="th-label">${esc(COLUMN_HEAD[c] || COLUMN_LABELS[c])}</span>
        <span class="th-resize" data-col="${c}" title="Drag to resize column · double-click to auto-fit"></span>
      </div>`
    ).join('') + '<div class="th-filler"></div>';

    applyColWidths();

    if (!drows.length) {
      if (filterActive()) {
        tableRows.innerHTML = `<div class="table-empty">
          ${icon('filter', 30)}
          <div>No tasks match the current search or filter.</div>
          <div class="table-empty-sub">Adjust your search or filter selections to see tasks again.</div>
          <button type="button" class="btn small" data-action="clear-filters" style="margin-top:6px">Clear filters</button>
        </div>`;
      } else {
        tableRows.innerHTML = `<div class="table-empty">
          ${icon('layout', 30)}
          <div>No tasks yet.</div>
          <div class="table-empty-sub">Click <b>Add Task</b> in the toolbar (or press <kbd>Insert</kbd>) to start your schedule. Right-click any task for all task actions.</div>
          <div class="table-empty-sub">Set predecessors like <code>2FS+1</code> or right-click the header row to add columns.</div>
        </div>`;
      }
      return;
    }

    const cpOn = !!project.ui.criticalPath;
    const rowNo = renderCache ? renderCache.rowNoMap : new Map(project.tasks.map((t, i) => [t.id, i + 1]));
    const chainIds = selectionChainIds();
    const factors = durationFactors();
    const rowDragDisabled = filterActive() || groupBy !== 'none';

    tableRows.innerHTML = drows.map(item => {
      if (item.type === 'group') {
        return `<div class="trow group-row" style="height:${ROW_H}px" data-group="${escAttr(item.key)}"><span>${esc(item.label)}</span><span class="group-count">${item.count} task${item.count === 1 ? '' : 's'}</span></div>`;
      }
      const t = item.task;
      const isSum = derived.summaryIds.has(t.id);
      const info = derived.info.get(t.id) || {};
      const crit = cpOn && info.critical;
      const overdue = isTaskOverdue(t, isSum);
      const unit = project.ui.durationUnit || 'd';

      const cells = cols.map(col => {
        switch (col) {
          case 'id':
            return `<div class="cell c-id"><span class="row-grip${rowDragDisabled ? ' disabled' : ''}" title="${rowDragDisabled ? 'Clear filters and grouping to reorder rows' : 'Drag to reorder row'}">${icon('grip', 13)}</span><span class="row-num">${rowNo.get(t.id)}</span></div>`;
          case 'wbs':
            return `<div class="cell c-wbs"><span class="ro" title="WBS outline code">${esc((derived.wbs && derived.wbs.get(t.id)) || '')}</span></div>`;
          case 'ind':
            return `<div class="cell c-ind">${indicatorHtml(t, info, isSum, cpOn)}</div>`;
          case 'name': {
            const pad = 6 + t.level * 18;
            const caret = isSum
              ? `<button class="caret${t.collapsed ? ' collapsed' : ''}" type="button" data-action="toggle-collapse" title="${t.collapsed ? 'Expand subtasks' : 'Collapse subtasks'}" aria-label="${t.collapsed ? 'Expand subtasks' : 'Collapse subtasks'}" tabindex="-1">${icon('chevronRight', 14)}</button>`
              : `<span class="caret-spacer"></span>`;
            return `<div class="cell c-name" style="padding-left:${pad}px">${caret}<input class="cell-input name-input${isSum ? ' summary-name' : ''}" data-field="name" value="${escAttr(t.name)}" spellcheck="false" autocomplete="off"></div>`;
          }
          case 'dur': {
            const unit = project.ui.durationUnit || 'd';
            const dp = durationParts(t.dur, unit);
            const unitTitle = unit === 'd' ? 'working days' : unit === 'w' ? `weeks (1w = ${factors.w} working days)` : `months (1m = ${factors.m} working days)`;
            return isSum
              ? `<div class="cell c-dur"><span class="ro" title="Rolled up from subtasks">${esc(dp.num)}</span><span class="unit dur-unit" title="Unit: ${escAttr(unitTitle)}">${esc(dp.unit)}</span></div>`
              : `<div class="cell c-dur"><input class="cell-input num dur-input" type="text" inputmode="decimal" data-field="dur" value="${escAttr(dp.num)}" title="Duration in ${escAttr(unitTitle)} — the unit is shown next to the field" autocomplete="off" spellcheck="false"><span class="unit dur-unit" title="Unit: ${escAttr(unitTitle)}">${esc(dp.unit)}</span></div>`;
          }
          case 'start':
            return isSum
              ? `<div class="cell c-start"><span class="ro" title="Rolled up from subtasks">${esc(fmtDateStr(t.start))}</span></div>`
              : dateCellHtml('c-start', 'start', t.start, `Change start date${t.preds.length ? ' — sets a start-no-earlier-than constraint' : ''}`);
          case 'finish':
            return isSum
              ? `<div class="cell c-finish"><span class="ro" title="Rolled up from subtasks">${esc(fmtDateStr(t.finish))}</span></div>`
              : dateCellHtml('c-finish', 'finish', t.finish, 'Change finish date — recalculates duration');
          case 'preds':
            return isSum
              ? `<div class="cell c-preds"><span class="ro dim" title="Summary tasks roll up subtasks">—</span></div>`
              : `<div class="cell c-preds"><input class="cell-input" data-field="preds" value="${escAttr(formatPreds(t, rowNo))}" placeholder="e.g. 2FS+1" title="Predecessors by row #: 2, 3SS+1, 4FF-1" autocomplete="off" spellcheck="false"></div>`;
          case 'prog':
            return isSum
              ? `<div class="cell c-prog"><span class="ro" title="Weighted roll-up of subtasks">${t.percent}%</span></div>`
              : `<div class="cell c-prog"><input class="cell-input num" type="number" data-field="prog" min="0" max="100" step="5" value="${t.percent}"><span class="unit">%</span></div>`;
          case 'assignee':
            return `<div class="cell c-assignee"><input class="cell-input" data-field="assignee" value="${escAttr(t.assignee || '')}" placeholder="—" title="Assignee / owner" autocomplete="off" spellcheck="false"></div>`;
          case 'actualStart':
            return isSum
              ? `<div class="cell c-actualStart"><span class="ro">${esc(t.actualStart ? fmtDateStr(t.actualStart) : '—')}</span></div>`
              : dateCellHtml('c-actualStart', 'actualStart', t.actualStart || '', 'Actual start date');
          case 'actualFinish':
            return isSum
              ? `<div class="cell c-actualFinish"><span class="ro">${esc(t.actualFinish ? fmtDateStr(t.actualFinish) : '—')}</span></div>`
              : dateCellHtml('c-actualFinish', 'actualFinish', t.actualFinish || '', 'Actual finish date');
          case 'remaining':
            return `<div class="cell c-remaining"><span class="ro">${esc(formatDuration(remainingDuration(t), unit))}</span></div>`;
          case 'blStart': {
            const bl = taskBaseline(t);
            return `<div class="cell c-blStart"><span class="ro">${esc(bl && bl.start ? fmtDateStr(bl.start) : '—')}</span></div>`;
          }
          case 'blFinish': {
            const bl = taskBaseline(t);
            return `<div class="cell c-blFinish"><span class="ro">${esc(bl && bl.finish ? fmtDateStr(bl.finish) : '—')}</span></div>`;
          }
          case 'blDur': {
            const bl = taskBaseline(t);
            return `<div class="cell c-blDur"><span class="ro">${esc(bl && bl.dur !== null && bl.dur !== undefined ? formatDuration(bl.dur, unit) : '—')}</span></div>`;
          }
          case 'varStart': {
            const v = varianceInfo(t).start;
            return `<div class="cell c-varStart"><span class="ro${varClass(v)}">${esc(fmtSignedDays(v))}</span></div>`;
          }
          case 'varFinish': {
            const v = varianceInfo(t).finish;
            return `<div class="cell c-varFinish"><span class="ro${varClass(v)}">${esc(fmtSignedDays(v))}</span></div>`;
          }
          case 'varDur': {
            const v = varianceInfo(t).dur;
            return `<div class="cell c-varDur"><span class="ro${varClass(v)}">${esc(fmtSignedDays(v))}</span></div>`;
          }
          case 'slack':
            return `<div class="cell c-slack"><span class="ro${info.critical ? ' crit-text' : ''}">${info.float != null ? info.float + ' d' : '—'}</span></div>`;
          case 'notes':
            return `<div class="cell c-notes"><input class="cell-input" data-field="notes" value="${escAttr(t.notes || '')}" placeholder="—" autocomplete="off"></div>`;
          default:
            return '';
        }
      }).join('');

      return `<div class="trow${selectedIds.has(t.id) ? ' selected' : ''}${isSum ? ' summary' : ''}${crit ? ' critical' : ''}${overdue ? ' overdue' : ''}${chainIds.has(t.id) && !selectedIds.has(t.id) ? ' chain-task' : ''}" data-id="${escAttr(t.id)}" style="height:${ROW_H}px">${cells}<div class="cell-filler"></div></div>`;
    }).join('');
  }

  // ---------- rendering: chart ----------

  function renderChart() {
    if (!project || !derived) return;
    const z = ZOOM_LEVELS[project.ui.zoom] || ZOOM_LEVELS[DEFAULT_ZOOM_IDX];
    const px = z.pxPerDay;
    const zScale = z.scale;
    const vtasks = visibleTasks();
    const today = todayDay();

    // scroll anchoring across range / zoom changes
    const prevRange = lastRange;
    let anchorDay = null;
    if (pendingScrollAnchor) anchorDay = pendingScrollAnchor.day;
    else if (prevRange) anchorDay = prevRange.start + chartPane.scrollLeft / prevRange.px;

    // range
    let minDay = dayFromStr(project.startDate);
    if (minDay === null) minDay = today;
    let maxDay = minDay;
    for (const t of project.tasks) {
      const s = dayFromStr(t.start), f = dayFromStr(t.finish);
      if (s !== null) { if (s < minDay) minDay = s; if (s > maxDay) maxDay = s; }
      if (f !== null) { if (f < minDay) minDay = f; if (f > maxDay) maxDay = f; }
    }

    const padMap = { quarters: 40, months: 20, weeks: 8, days: 3, hours: 2 };
    const pad = padMap[zScale] || 8;
    let rangeStart = startOfWeekMonday(minDay - pad);
    let rangeEnd = startOfWeekMonday(maxDay + pad) + 6;
    const paneW = chartPane.clientWidth || 800;
    const minDays = Math.max(28, Math.ceil(paneW / px) + 1);
    if (rangeEnd - rangeStart + 1 < minDays) rangeEnd = rangeStart + minDays - 1;
    const totalDays = rangeEnd - rangeStart + 1;
    const contentWidth = Math.ceil(totalDays * px);

    // ----- header cells -----
    const topCells = [], botCells = [];
    function addCell(arr, a, b, label, cls) {
      const ca = Math.max(a, rangeStart), cb = Math.min(b, rangeEnd + 1);
      if (cb <= ca) return;
      const left = (ca - rangeStart) * px;
      const width = (cb - ca) * px;
      if (width < 0.8) return;
      const text = typeof label === 'function' ? label(width) : label;
      if (text == null || text === '') return;
      arr.push(`<div class="tcell ${cls || ''}" style="left:${left.toFixed(2)}px;width:${width.toFixed(2)}px">${esc(text)}</div>`);
    }
    function addYearCells(arr) {
      const y0 = dateParts(rangeStart).y, y1 = dateParts(rangeEnd).y;
      for (let y = y0; y <= y1; y++) {
        addCell(arr, Math.floor(Date.UTC(y, 0, 1) / DAY_MS), Math.floor(Date.UTC(y + 1, 0, 1) / DAY_MS), String(y), 'top');
      }
    }
    function addMonthCells(arr, mode, cls) {
      for (let m = monthStart(rangeStart); m <= rangeEnd; m = addMonths(m, 1)) {
        const next = addMonths(m, 1);
        const p = dateParts(m);
        let label;
        if (mode === 'month-year') {
          label = w => w >= 150 ? `${MONTHS_LONG[p.m]} ${p.y}` : `${MONTHS_SHORT[p.m]} ${p.y}`;
        } else {
          label = w => w >= 90 ? MONTHS_LONG[p.m] : MONTHS_SHORT[p.m];
        }
        addCell(arr, m, next, label, cls || 'top');
      }
    }

    if (zScale === 'quarters') {
      addYearCells(topCells);
      for (let m = monthStart(rangeStart); m <= rangeEnd;) {
        const p = dateParts(m);
        const q = Math.floor(p.m / 3);
        const qStart = Math.floor(Date.UTC(p.y, q * 3, 1) / DAY_MS);
        const qNext = Math.floor(Date.UTC(p.y, q * 3 + 3, 1) / DAY_MS);
        addCell(botCells, qStart, qNext, `Q${q + 1}`, 'bottom');
        m = qNext;
      }
    } else if (zScale === 'months') {
      addYearCells(topCells);
      addMonthCells(botCells, 'month', 'bottom');
    } else if (zScale === 'weeks') {
      addMonthCells(topCells, 'month-year', 'top');
      for (let d = rangeStart; d <= rangeEnd; d += 7) {
        addCell(botCells, d, d + 7, fmtShort(d), 'bottom');
      }
    } else if (zScale === 'days') {
      addMonthCells(topCells, 'month-year', 'top');
      for (let d = rangeStart; d <= rangeEnd; d++) {
        const p = dateParts(d);
        const wknd = !isWorkdayDay(d);
        const label = px >= 34 ? `${WDAYS[p.w]} ${p.d}` : String(p.d);
        addCell(botCells, d, d + 1, label, 'bottom day' + (wknd ? ' wknd' : ''));
      }
    } else { // hours (collapse 4 sub-ticks into 1 cell per day on spans > 120d to keep DOM light)
      const hrLabels = hoursTickLabels();
      const denseSubTicks = totalDays <= 120;
      for (let d = rangeStart; d <= rangeEnd; d++) {
        const p = dateParts(d);
        const wknd = !isWorkdayDay(d);
        addCell(topCells, d, d + 1, `${WDAYS[p.w]}, ${MONTHS_SHORT[p.m]} ${p.d}`, 'top' + (wknd ? ' wknd' : ''));
        if (denseSubTicks) {
          for (let k = 0; k < 4; k++) {
            addCell(botCells, d + k / 4, d + (k + 1) / 4, hrLabels[k], 'bottom center' + (wknd ? ' wknd' : ''));
          }
        } else {
          addCell(botCells, d, d + 1, `${hrLabels[0]}–${hrLabels[3]}`, 'bottom center' + (wknd ? ' wknd' : ''));
        }
      }
    }

    hdrTop.innerHTML = topCells.join('');
    hdrBottom.innerHTML = botCells.join('');
    chartHeader.style.width = contentWidth + 'px';
    timeline.style.width = contentWidth + 'px';

    // ----- rows / bars -----
    const drows = displayRows();
    const bodyH = drows.length ? drows.length * ROW_H : 120;
    chartBody.style.width = contentWidth + 'px';
    chartBody.style.height = bodyH + 'px';
    chartBody.style.setProperty('--px', px + 'px');

    const cpOn = !!project.ui.criticalPath;
    const showLabels = project.ui.showLabels !== false;
    const showBaseline = project.ui.showBaseline !== false && !!project.baseline;
    const chainIds = selectionChainIds();
    const rowsHtml = [];
    const pos = new Map();

    for (let r = 0; r < drows.length; r++) {
      const item = drows[r];
      if (item.type === 'group') {
        rowsHtml.push(`<div class="chart-row group-row" style="height:${ROW_H}px"></div>`);
        continue;
      }
      const t = item.task;
      const info = derived.info.get(t.id) || {};
      const isSum = derived.summaryIds.has(t.id);
      const isMs = !isSum && (t.milestone || t.dur === 0);
      const sd = dayFromStr(t.start);
      const fd = dayFromStr(t.finish);
      const s = sd === null ? minDay : sd;
      const f = fd === null ? s : fd;
      const pct = clamp(t.percent || 0, 0, 100);
      const crit = cpOn && !!info.critical;
      const overdue = isTaskOverdue(t, isSum);
      const colorCls = (t.color && COLOR_KEYS.has(t.color)) ? ' col-' + t.color : '';
      const complete = pct >= 100 && !colorCls;

      let barHtml = '';
      let left, right, labelLeft;
      const critCls = crit ? ' critical' : '';

      if (isSum) {
        left = (s - rangeStart) * px;
        right = (f - rangeStart + 1) * px;
        const width = Math.max(right - left, 2);
        barHtml = `<div class="bar summary${critCls}${colorCls}" data-id="${escAttr(t.id)}" style="left:${left.toFixed(2)}px;width:${width.toFixed(2)}px"></div>`;
        labelLeft = left + width + 8;
      } else if (isMs) {
        const cx = (s - rangeStart) * px + px / 2;
        left = cx - 8.5; right = cx + 8.5;
        barHtml = `<div class="milestone${critCls}${complete ? ' complete' : ''}${colorCls}" data-id="${escAttr(t.id)}" style="left:${(cx - 7).toFixed(2)}px"><span class="diamond"></span></div>`;
        labelLeft = cx + 12;
      } else {
        left = (s - rangeStart) * px;
        right = (f - rangeStart + 1) * px;
        const width = Math.max(right - left, 3);
        barHtml = `<div class="bar${critCls}${complete ? ' complete' : ''}${colorCls}" data-id="${escAttr(t.id)}" style="left:${left.toFixed(2)}px;width:${width.toFixed(2)}px">
            <div class="bar-progress" style="width:${pct}%"></div>
            <span class="bar-handle"></span>
          </div>`;
        labelLeft = left + width + 8;
      }

      let baselineHtml = '';
      if (showBaseline) {
        const bl = taskBaseline(t);
        if (bl && bl.start && bl.finish) {
          const bs = dayFromStr(bl.start), bf = dayFromStr(bl.finish);
          if (bs !== null && bf !== null) {
            const blLeft = (bs - rangeStart) * px;
            const blRight = (bf - rangeStart + 1) * px;
            baselineHtml = `<div class="bar-baseline" style="left:${blLeft.toFixed(2)}px;width:${Math.max(blRight - blLeft, 3).toFixed(2)}px" title="Baseline: ${escAttr(fmtDateStr(bl.start))} → ${escAttr(fmtDateStr(bl.finish))}"></div>`;
          }
        }
      }

      let connectorHtml = '';
      if (!isSum) {
        connectorHtml = `<span class="bar-connector" data-link-from="${escAttr(t.id)}" style="left:${(right - 5).toFixed(2)}px" title="Drag to link this task to another task"></span>`;
      }

      pos.set(t.id, { row: r, y: r * ROW_H + ROW_H / 2, left, right });

      const labelCls = 'bar-label' + (isSum ? ' summary-label' : '');
      const labelHtml = showLabels ? `<span class="${labelCls}" style="left:${labelLeft.toFixed(2)}px">${esc(t.name)}</span>` : '';
      rowsHtml.push(`<div class="chart-row${selectedIds.has(t.id) ? ' selected' : ''}${crit ? ' critical' : ''}${overdue ? ' overdue' : ''}${chainIds.has(t.id) && !selectedIds.has(t.id) ? ' chain-task' : ''}" data-id="${escAttr(t.id)}">${barHtml}${baselineHtml}${connectorHtml}${labelHtml}</div>`);
    }

    // ----- dependency links -----
    const linkParts = [];
    const hitParts = [];
    const byId = renderCache ? renderCache.byId : new Map(project.tasks.map(t => [t.id, t]));
    const nameOf = id => { const x = byId.get(id); return x ? x.name : 'Task'; };
    const linkOpts = { rowH: ROW_H, obstacles: pos };
    for (const t of vtasks) {
      for (const p of (t.preds || [])) {
        const a = pos.get(p.id), b = pos.get(t.id);
        if (!a || !b) continue;
        const geo = EXP.linkGeometry(a, b, p.type, linkOpts);
        const d = EXP.linkPathD(geo);
        const critLink = cpOn && !!(derived.info.get(p.id) || {}).critical && !!(derived.info.get(t.id) || {}).critical;
        const inChain = chainIds.has(p.id) && chainIds.has(t.id);
        const dotR = (critLink || inChain) ? 3.5 : 3.2;
        const lagLabel = (p.type !== 'FS' || p.lag) ? `${p.type}${p.lag ? (p.lag > 0 ? '+' : '') + p.lag : ''}` : '';
        const lagHtml = lagLabel ? `<text class="link-lag" x="${geo.labelX.toFixed(1)}" y="${geo.labelY.toFixed(1)}" text-anchor="middle">${esc(lagLabel)}</text>` : '';
        linkParts.push(`<g class="link${critLink ? ' crit' : ''}${(cpOn && !critLink) ? ' dim' : ''}${inChain ? ' chain' : ''}" data-from="${escAttr(p.id)}" data-to="${escAttr(t.id)}" data-type="${escAttr(p.type)}" data-lag="${p.lag || 0}"><path class="line" d="${d}"/><circle class="dot" cx="${geo.dotX.toFixed(1)}" cy="${geo.dotY.toFixed(1)}" r="${dotR.toFixed(1)}"/>${lagHtml}</g>`);
        const tip = `${nameOf(p.id)} → ${nameOf(t.id)} (${p.type}${p.lag ? (p.lag > 0 ? '+' : '') + p.lag : ''}) — click to edit`;
        hitParts.push(`<path class="link-hit" d="${d}" data-from="${escAttr(p.id)}" data-to="${escAttr(t.id)}"><title>${esc(tip)}</title></path>`);
      }
    }
    const svg = `<svg class="links-layer" width="${contentWidth}" height="${bodyH}" viewBox="0 0 ${contentWidth} ${bodyH}">${linkParts.join('')}</svg>`;
    const hitSvg = `<svg class="links-hit-layer" width="${contentWidth}" height="${bodyH}" viewBox="0 0 ${contentWidth} ${bodyH}">${hitParts.join('')}</svg>`;

    let todayHtml = '';
    if (today >= rangeStart && today <= rangeEnd) {
      todayHtml = `<div class="today-line" style="left:${((today - rangeStart) * px).toFixed(2)}px" title="Today"></div>`;
    }
    const statusDay = statusDayNumber();
    let statusHtml = '';
    if (statusDay !== null && statusDay >= rangeStart && statusDay <= rangeEnd) {
      statusHtml = `<div class="status-line" style="left:${((statusDay - rangeStart) * px).toFixed(2)}px" title="Status date: ${escAttr(fmtDateStr(project.statusDate))}"></div>`;
    }

    const holidaySet = new Set((project.calendar && project.calendar.holidays) || []);
    const stripeParts = [];
    let stripeStart = null;
    for (let d = rangeStart; d <= rangeEnd + 1; d++) {
      const nonWork = d <= rangeEnd && !isWorkdayDay(d);
      if (nonWork && stripeStart === null) stripeStart = d;
      if (!nonWork && stripeStart !== null) {
        const left = (stripeStart - rangeStart) * px;
        const width = (d - stripeStart) * px;
        const holiday = holidaySet.has(strFromDay(stripeStart));
        stripeParts.push(`<div class="weekend-stripe${holiday ? ' holiday' : ''}" style="left:${left.toFixed(2)}px;width:${width.toFixed(2)}px"></div>`);
        stripeStart = null;
      }
    }
    const weekendHtml = `<div class="weekend-layer">${stripeParts.join('')}</div>`;

    const emptyHtml = vtasks.length
      ? ''
      : `<div class="chart-empty">${filterActive() ? 'No tasks match the current search / filter.' : 'No tasks to display. Add a task to start building your schedule.'}</div>`;

    chartBody.innerHTML = `<div class="grid-layer"></div>${weekendHtml}${todayHtml}${statusHtml}<div class="chart-rows">${rowsHtml.join('')}</div>${svg}${hitSvg}${emptyHtml}`;

    // restore scroll (anchor date at left edge, or zoom pointer anchor)
    if (pendingScrollAnchor) {
      chartPane.scrollLeft = Math.max(0, (pendingScrollAnchor.day - rangeStart) * px - pendingScrollAnchor.offsetX);
      pendingScrollAnchor = null;
    } else if (anchorDay != null) {
      chartPane.scrollLeft = Math.max(0, (anchorDay - rangeStart) * px);
    } else {
      chartPane.scrollLeft = 0;
    }
    lastRange = { start: rangeStart, end: rangeEnd, px };
  }

  // ---------- rendering: status / welcome / toolbar ----------

  function renderStatus() {
    if (!project || !derived) return;
    const tasks = project.tasks;
    let ms = 0, crit = 0, cyc = 0, overdue = 0;
    for (const t of tasks) {
      const info = derived.info.get(t.id) || {};
      if (info.cyclic) cyc += 1;
      if (derived.summaryIds.has(t.id)) continue;
      if (t.milestone || t.dur === 0) ms += 1;
      if (info.critical) crit += 1;
      if (isTaskOverdue(t, false)) overdue += 1;
    }
    const sum = derived.summaryIds.size;
    statusLeft.textContent = `${tasks.length} task${tasks.length === 1 ? '' : 's'} · ${ms} milestone${ms === 1 ? '' : 's'} · ${sum} summar${sum === 1 ? 'y' : 'ies'}`;

    let mid = '';
    if (tasks.length) {
      let s = Infinity, f = -Infinity;
      for (const t of tasks) {
        const sd = dayFromStr(t.start), fd = dayFromStr(t.finish);
        if (sd !== null && sd < s) s = sd;
        if (fd !== null && fd > f) f = fd;
      }
      if (s !== Infinity) mid = `Schedule: ${fmtDay(s)} → ${fmtDay(f)} · ${workdaysInclusive(s, f)} working days`;
      if (project.ui.criticalPath) mid += ` · Critical tasks: ${crit}`;
      if (project.statusDate) mid += ` · Status date: ${fmtDateStr(project.statusDate)}`;
      if (overdue) mid += ` · ⚠ ${overdue} overdue`;
      if (project.baseline) mid += ' · Baseline saved';
      if (cyc) mid += ` · ⚠ ${cyc} task${cyc === 1 ? '' : 's'} in a dependency cycle`;
    }
    statusMid.textContent = mid;
    statusRight.textContent = `Timeline zoom: ${ZOOM_LEVELS[project.ui.zoom].label} · Ctrl + Scroll to zoom`;
  }

  function renderWelcome() {
    populateTemplateSelect();
    const idx = loadIndex();
    if (!idx.length) {
      recentList.innerHTML = `<div class="recent-empty">No saved projects yet.<br>Create a new project or open a local JSON file. Projects you open or create are saved automatically in this browser and listed here so you can reopen them.</div>`;
    } else {
      recentList.innerHTML = idx.map(e => {
        const cnt = Number.isFinite(Number(e.taskCount)) ? Number(e.taskCount) : 0;
        const backupCurrent = !!(e.hasBackup && e.backupHash && e.backupHash === e.contentHash);
        const backupHtml = backupCurrent
          ? `<span class="recent-file recent-backup" title="A JSON copy was downloaded; the browser cannot verify where it was saved">${icon('check', 11)}<span>Backup downloaded ${esc(formatUpdated(e.backupAt))}</span></span>`
          : e.hasBackup
            ? `<span class="recent-file recent-backup no-backup" title="The last download is older than the latest changes">${icon('alert', 11)}<span>Backup is older than the latest changes</span></span>`
            : `<span class="recent-file recent-backup no-backup" title="This project exists only in this browser — download a JSON copy">${icon('alert', 11)}<span>Not downloaded — browser copy only</span></span>`;
        return `<div class="recent-item">
          <button class="recent-open" type="button" data-open="${escAttr(e.id)}" title="Open project">
            <span class="recent-ico">${icon('layout', 16)}</span>
            <span class="recent-text">
              <span class="recent-name">${esc(e.name || 'Untitled Project')}</span>
              <span class="recent-meta">${cnt} task${cnt === 1 ? '' : 's'} · Updated ${esc(formatUpdated(e.updatedAt))}</span>
              ${backupHtml}
            </span>
          </button>
          <button class="recent-del" type="button" data-del="${escAttr(e.id)}" title="Move to Trash" aria-label="Move project to Trash">${icon('trash', 15)}</button>
        </div>`;
      }).join('');
    }
    const trashBox = $id('trashBox');
    const trashListEl = $id('trashList');
    if (trashBox && trashListEl) {
      const trash = loadTrashIndex();
      trashBox.hidden = !trash.length;
      trashListEl.innerHTML = trash.map(e => `
        <div class="trash-item">
          <span class="trash-text">
            <span class="recent-name">${esc(e.name || 'Untitled Project')}</span>
            <span class="recent-meta">Deleted ${esc(formatUpdated(e.deletedAt))}</span>
          </span>
          <button class="btn small" type="button" data-restore-trash="${escAttr(e.id)}">${icon('rotate', 12)} Restore</button>
          <button class="btn small danger-ghost" type="button" data-purge-trash="${escAttr(e.id)}">Delete permanently</button>
        </div>`).join('');
    }
  }

  function updateTitle() {
    document.title = project ? `J-GANTT — ${project.name}` : 'J-GANTT — Gantt Planner';
  }

  function updateToolbarState() {
    const has = !!project && !!derived;
    populatePhaseFilter();
    const t = has ? selectedTask() : null;
    const a = has ? (renderCache ? renderCache.structure : ((derived && derived.structure) || analyzeStructure(project.tasks))) : null;
    const isSum = !!(t && a.summaryIds.has(t.id));
    const selIds = (has && selectedIds.size) ? selectedTaskIds() : [];
    const canIndentSel = has && selIds.length > 0 && !!planIndent(project.tasks, selIds, 1);
    const canOutdentSel = has && selIds.length > 0 && !!planIndent(project.tasks, selIds, -1);
    const cand = (t && !isSum) ? previousLinkCandidate(t, a) : null;
    const canLink = !!cand && !t.preds.some(p => p.id === cand.id) && !createsCycle(cand.id, t.id);

    btnUndo.disabled = !has || undoStack.length === 0;
    btnRedo.disabled = !has || redoStack.length === 0;
    btnSaveJson.disabled = !has;
    btnLoadJson.disabled = false;
    btnExport.disabled = !has;
    syncSaveUI();
    if (btnData) btnData.disabled = !has;
    if (btnSettings) btnSettings.disabled = !has;
    btnHome.disabled = !has;
    btnAddTask.disabled = !has;
    btnIndent.disabled = !canIndentSel;
    btnOutdent.disabled = !canOutdentSel;
    btnIndent.title = selIds.length > 1 ? `Indent ${selIds.length} selected tasks (Alt+Right)` : 'Indent — make subtask (Alt+Right)';
    btnOutdent.title = selIds.length > 1 ? `Outdent ${selIds.length} selected tasks (Alt+Left)` : 'Outdent (Alt+Left)';
    btnLinkPrev.disabled = !canLink;
    btnUnlink.disabled = !t || isSum || !t.preds.length;
    btnDelete.disabled = !(has && selIds.length);
    btnDelete.title = selIds.length > 1 ? `Delete ${selIds.length} selected tasks (Delete)` : 'Delete selected task (Delete)';
    btnCritical.disabled = !has;
    const cp = has && !!project.ui.criticalPath;
    btnCritical.classList.toggle('active', cp);
    btnCritical.setAttribute('aria-pressed', cp ? 'true' : 'false');
    const labelsOn = has && project.ui.showLabels !== false;
    btnLabels.disabled = !has;
    btnLabels.classList.toggle('active', labelsOn);
    btnLabels.setAttribute('aria-pressed', labelsOn ? 'true' : 'false');
    btnLabels.title = labelsOn ? 'Hide labels on the timeline' : 'Show labels on the timeline';
    btnLabels.setAttribute('aria-label', btnLabels.title);

    const zIdx = has ? project.ui.zoom : 3;
    btnZoomIn.disabled = !has || zIdx >= ZOOM_LEVELS.length - 1;
    btnZoomOut.disabled = !has || zIdx <= 0;
    zoomSelect.disabled = !has;
    if (has) zoomSelect.value = ZOOM_LEVELS[zIdx].id;
    if (btnZoomFit) btnZoomFit.disabled = !has;
    btnToday.disabled = !has;
    btnColumns.disabled = !has;
    durFormat.disabled = !has;
    if (has) durFormat.value = project.ui.durationUnit || 'd';
    if (taskSearchInput) { taskSearchInput.disabled = !has; if (document.activeElement !== taskSearchInput) taskSearchInput.value = taskSearch; }
    if (taskFilterSel) { taskFilterSel.disabled = !has; taskFilterSel.value = taskFilter; }
    if (phaseFilterSel) { phaseFilterSel.disabled = !has; phaseFilterSel.value = taskPhase; }
    if (groupTasksSel) { groupTasksSel.disabled = !has; groupTasksSel.value = groupBy; }
    if (btnExpandAll) btnExpandAll.disabled = !has;
    if (btnCollapseAll) btnCollapseAll.disabled = !has;

    if (document.activeElement !== projectNameInput) {
      projectNameInput.value = has ? project.name : '';
    }
    updateTitle();
  }

  function renderAll() {
    if (!project || !derived) return;
    beginRenderCache();
    try {
      pruneSelection();
      updateToolbarState();
      renderTable();
      renderChart();
      renderStatus();
      tablePane.scrollTop = chartPane.scrollTop;
      applyPendingFocus();
    } finally {
      renderCache = null;
    }
  }

  function refresh() {
    if (!project) return;
    refreshCalendar();
    derived = computeSchedule(project);
    renderAll();
    scheduleSave();
  }

  // ---------- layout helpers ----------

  function applyTableWidth() {
    if (!project) return;
    const wsW = workspace.clientWidth || window.innerWidth;
    const frac = project.ui.tableWidth || 0.5;
    let w = Math.round(wsW * frac);
    w = Math.max(240, Math.min(wsW - 220 - 5, w));
    if (!Number.isFinite(w) || w < 100) w = Math.max(240, Math.round(wsW * 0.5));
    tablePane.style.width = w + 'px';
  }

  // ---------- zoom / scroll ----------

  function setZoom(newIdx, opts) {
    if (!project || !derived) return;
    newIdx = clamp(Math.round(newIdx), 0, ZOOM_LEVELS.length - 1);
    if (newIdx === project.ui.zoom) return;
    const oldRange = lastRange;
    const paneRect = chartPane.getBoundingClientRect();
    const s = uiScale || 1;
    const screenX = (opts && typeof opts.clientX === 'number') ? opts.clientX : paneRect.left + paneRect.width / 2;
    const offsetX = (screenX - paneRect.left) / s;
    let anchorDay = null;
    if (oldRange) anchorDay = oldRange.start + (chartPane.scrollLeft + offsetX) / oldRange.px;
    project.ui.zoom = newIdx;
    pendingScrollAnchor = anchorDay != null ? { day: anchorDay, offsetX } : null;
    renderAll();
    scheduleSave();
  }

  function zoomToFit() {
    if (!project || !derived) return;
    let minDay = null, maxDay = null;
    for (const t of project.tasks) {
      const s = dayFromStr(t.start), f = dayFromStr(t.finish);
      if (s !== null) { if (minDay === null || s < minDay) minDay = s; if (maxDay === null || s > maxDay) maxDay = s; }
      if (f !== null) { if (minDay === null || f < minDay) minDay = f; if (maxDay === null || f > maxDay) maxDay = f; }
    }
    if (minDay === null) {
      minDay = dayFromStr(project.startDate);
      if (minDay === null) minDay = todayDay();
      maxDay = minDay + 20;
    }
    const spanDays = Math.max(1, maxDay - minDay + 1);
    const availW = Math.max(200, (chartPane.clientWidth || 700) - 140);
    // Pick the finest zoom level whose full project span fits inside availW
    let bestIdx = 0;
    for (let i = ZOOM_LEVELS.length - 1; i >= 0; i--) {
      if (spanDays * ZOOM_LEVELS[i].pxPerDay <= availW) { bestIdx = i; break; }
    }
    project.ui.zoom = bestIdx;
    pendingScrollAnchor = null;
    renderAll();
    scrollToScheduleStart();
    scheduleSave();
  }

  function scrollToToday() {
    if (!project || !lastRange) return;
    const today = todayDay();
    if (today < lastRange.start || today > lastRange.end) {
      toast('Today is outside the current timeline range', 'info');
      return;
    }
    const x = (today - lastRange.start) * lastRange.px;
    chartPane.scrollLeft = Math.max(0, x - chartPane.clientWidth / 2);
  }

  // ---------- bar dragging (lightweight transform preview + commit on drop) ----------

  function startDrag(ev, task, mode, barEl) {
    const z = ZOOM_LEVELS[project.ui.zoom] || ZOOM_LEVELS[DEFAULT_ZOOM_IDX];
    const origStart = dayFromStr(task.start);
    const origFinish = dayFromStr(task.finish);
    const isMs = !!(task.milestone || task.dur === 0);
    const origW = barEl ? parseFloat(barEl.style.width) || z.pxPerDay : z.pxPerDay;
    drag = {
      taskId: task.id,
      mode,
      barEl: barEl || null,
      isMs,
      startX: ev.clientX,
      origScrollLeft: chartPane.scrollLeft,
      px: z.pxPerDay,
      scale: uiScale || 1,
      origStart,
      origFinish,
      origDur: task.dur,
      origW,
      started: false,
      targetStartStr: task.start,
      targetFinishStr: task.finish,
      targetDur: task.dur,
      cleanup: null,
    };
    document.body.classList.add('dragging');
    if (mode === 'resize') document.body.classList.add('ew');
    drag.cleanup = bindDragListeners(ev, onDragMove, onDragEnd);
  }

  function onDragMove(ev) {
    if (!drag) return;
    const scrollDelta = (chartPane.scrollLeft - drag.origScrollLeft) * (drag.scale || 1);
    const dx = (ev.clientX - drag.startX) + scrollDelta;
    if (!drag.started) {
      if (Math.abs(ev.clientX - drag.startX) < 3) return;
      drag.started = true;
      closeContextMenu();
    }
    autoScrollEdge(chartPane, ev.clientX, ev.clientY, { x: true });
    const t = findTask(drag.taskId);
    if (!t) return;
    const deltaDays = Math.round(dx / (drag.px * (drag.scale || 1)));

    if (drag.mode === 'move') {
      const targetDay = snapFwd(drag.origStart + deltaDays);
      const s = strFromDay(targetDay);
      const f = drag.origDur > 0 ? strFromDay(shiftWorkdays(targetDay, drag.origDur - 1)) : s;
      drag.targetStartStr = s;
      drag.targetFinishStr = f;
      if (drag.barEl) {
        const shiftPx = (targetDay - drag.origStart) * drag.px;
        drag.barEl.style.transform = drag.isMs ? `translateX(${shiftPx.toFixed(1)}px)` : `translate(${shiftPx.toFixed(1)}px, -50%)`;
      }
      showBarTooltip(drag.taskId, ev.clientX, ev.clientY, { start: s, finish: f, dur: drag.origDur });
    } else {
      const baseFinish = drag.origFinish !== null ? drag.origFinish : drag.origStart + (drag.origDur || 1) - 1;
      const targetFinish = Math.max(drag.origStart, baseFinish + deltaDays);
      const newDur = Math.max(1, workdaysInclusive(drag.origStart, targetFinish));
      const snappedFinish = shiftWorkdays(drag.origStart, newDur - 1);
      drag.targetDur = newDur;
      drag.targetFinishStr = strFromDay(snappedFinish);
      if (drag.barEl) {
        const previewW = Math.max(3, (snappedFinish - drag.origStart + 1) * drag.px);
        drag.barEl.style.width = previewW.toFixed(2) + 'px';
      }
      showBarTooltip(drag.taskId, ev.clientX, ev.clientY, { start: t.start, finish: drag.targetFinishStr, dur: newDur });
    }
  }

  function onDragEnd() {
    if (!drag) return;
    if (drag.cleanup) drag.cleanup();
    document.body.classList.remove('dragging', 'ew');
    hideBarTooltip();
    const d = drag;
    drag = null;
    if (!d.started) return;
    const t = findTask(d.taskId);
    if (!t) return;
    if (d.mode === 'move') {
      const hasPreds = !t.manual && t.preds.some(p => project.tasks.some(x => x.id === p.id));
      const changed = t.start !== d.targetStartStr || (hasPreds && t.constraint !== d.targetStartStr);
      if (!changed) { renderChart(); return; }
      change(() => {
        t.start = d.targetStartStr;
        t.constraint = hasPreds ? d.targetStartStr : null;
      });
      saveProjectNow();
    } else {
      if (t.dur === d.targetDur && !t.milestone) { renderChart(); return; }
      change(() => {
        t.dur = d.targetDur;
        t.milestone = false;
      });
      saveProjectNow();
    }
  }

  // ---------- dependency drag-to-link ----------

  function startLinkDrag(ev, sourceId) {
    if (!project || !derived) return;
    const source = findTask(sourceId);
    if (!source) return;
    if (derived.summaryIds.has(sourceId)) { toast('Summary tasks cannot be the source of a dependency', 'info'); return; }
    hideBarTooltip();
    const scale = uiScale || 1;
    const bodyRect = chartBody.getBoundingClientRect();
    const connEl = ev.target.closest && ev.target.closest('.bar-connector');
    const cr = connEl ? connEl.getBoundingClientRect() : null;
    const startX = cr ? (cr.left + cr.width / 2 - bodyRect.left) / scale : 0;
    const startY = cr ? (cr.top + cr.height / 2 - bodyRect.top) / scale : 0;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'link-drag-layer');
    svg.setAttribute('width', String(chartBody.scrollWidth || chartBody.clientWidth || 1));
    svg.setAttribute('height', String(chartBody.scrollHeight || chartBody.clientHeight || 1));
    const path = document.createElementNS(ns, 'path');
    svg.appendChild(path);
    chartBody.appendChild(svg);
    linkDrag = { sourceId, svg, path, startX, startY, targetId: null };
    document.body.classList.add('link-dragging');

    const move = m => {
      if (!linkDrag) return;
      autoScrollEdge(chartPane, m.clientX, m.clientY, { x: true, y: true });
      const br = chartBody.getBoundingClientRect();
      const x = (m.clientX - br.left) / scale;
      const y = (m.clientY - br.top) / scale;
      const bend = clamp(Math.max(Math.abs(x - linkDrag.startX) * 0.5, Math.abs(y - linkDrag.startY) * 0.16 + 8), 14, 56);
      linkDrag.path.setAttribute('d', `M ${linkDrag.startX.toFixed(1)} ${linkDrag.startY.toFixed(1)} C ${(linkDrag.startX + bend).toFixed(1)} ${linkDrag.startY.toFixed(1)} ${(x - bend).toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`);
      let targetId = null;
      chartBody.querySelectorAll('.chart-row[data-id]').forEach(el => {
        const r = el.getBoundingClientRect();
        const hit = m.clientY >= r.top && m.clientY <= r.bottom;
        const ok = hit && el.dataset.id !== linkDrag.sourceId;
        el.classList.toggle('link-target', ok);
        if (ok) targetId = el.dataset.id;
      });
      linkDrag.targetId = targetId;
    };

    const up = () => {
      document.body.classList.remove('link-dragging');
      chartBody.querySelectorAll('.chart-row.link-target').forEach(el => el.classList.remove('link-target'));
      const ld = linkDrag;
      linkDrag = null;
      if (ld && ld.svg && ld.svg.parentNode) ld.svg.parentNode.removeChild(ld.svg);
      if (!ld || !project || !ld.targetId || ld.targetId === ld.sourceId) return;
      const target = findTask(ld.targetId);
      if (!target) return;
      if (derived.summaryIds.has(ld.targetId)) { toast('Summary tasks roll up their subtasks and cannot have predecessors', 'info'); return; }
      if ((target.preds || []).some(p => p.id === ld.sourceId)) { toast('These tasks are already linked', 'info'); return; }
      if (createsCycle(ld.sourceId, ld.targetId)) { toast('That dependency would create a cycle', 'err'); return; }
      change(() => {
        if (!target.preds) target.preds = [];
        target.preds.push({ id: ld.sourceId, type: 'FS', lag: 0 });
      });
      toast('Dependency added', 'ok');
    };
    bindDragListeners(ev, move, up);
  }

  // ---------- export delegation (export.js) ----------

  function exportHost() {
    return {
      project, derived,
      currentTheme, displayRows, startOfWeekMonday, isWorkdayDay, hoursTickLabels,
      textWidth, colWidth, formatDuration, fmtDateStr, fmtDay, formatPreds,
      remainingDuration, taskBaseline, varianceInfo, fmtSignedDays, isTaskOverdue,
      icon, toast, openModal, closeModal,
    };
  }

  function openExportModal() {
    if (!project || !derived) return;
    EXP.openExportModal(exportHost());
  }


  // ---------- pointer / mouse drag helpers & edge auto-scroll ----------

  function bindDragListeners(startEv, onMove, onEnd) {
    const isPtr = typeof PointerEvent !== 'undefined' && startEv instanceof PointerEvent;
    const pid = isPtr ? startEv.pointerId : null;
    const handleMove = ev => {
      if (isPtr && ev.pointerId !== pid) return;
      onMove(ev);
    };
    const handleEnd = ev => {
      if (isPtr && ev.pointerId !== pid) return;
      cleanup();
      onEnd(ev);
    };
    function cleanup() {
      if (isPtr) {
        document.removeEventListener('pointermove', handleMove);
        document.removeEventListener('pointerup', handleEnd);
        document.removeEventListener('pointercancel', handleEnd);
      } else {
        document.removeEventListener('mousemove', handleMove);
        document.removeEventListener('mouseup', handleEnd);
      }
    }
    if (isPtr) {
      document.addEventListener('pointermove', handleMove);
      document.addEventListener('pointerup', handleEnd);
      document.addEventListener('pointercancel', handleEnd);
    } else {
      document.addEventListener('mousemove', handleMove);
      document.addEventListener('mouseup', handleEnd);
    }
    return cleanup;
  }

  function autoScrollEdge(pane, clientX, clientY, axes) {
    if (!pane) return;
    const r = pane.getBoundingClientRect();
    const edge = 36, step = 18;
    if (!axes || axes.x) {
      if (clientX < r.left + edge) pane.scrollLeft = Math.max(0, pane.scrollLeft - step);
      else if (clientX > r.right - edge) pane.scrollLeft += step;
    }
    if (!axes || axes.y) {
      if (clientY < r.top + edge) pane.scrollTop = Math.max(0, pane.scrollTop - step);
      else if (clientY > r.bottom - edge) pane.scrollTop += step;
    }
  }

  // ---------- bar hover & live drag tooltip ----------

  function hideBarTooltip() {
    if (barTooltip) barTooltip.hidden = true;
  }

  function positionBarTooltip(clientX, clientY) {
    if (!barTooltip || barTooltip.hidden) return;
    const s = uiScale || 1;
    const r = barTooltip.getBoundingClientRect();
    const w = r.width / s, h = r.height / s;
    const vw = window.innerWidth / s, vh = window.innerHeight / s;
    let left = clientX / s + 14;
    let top = clientY / s + 14;
    if (left + w > vw - 10) left = clientX / s - w - 14;
    if (top + h > vh - 10) top = clientY / s - h - 14;
    barTooltip.style.left = Math.max(8, left) + 'px';
    barTooltip.style.top = Math.max(8, top) + 'px';
  }

  function showBarTooltip(taskId, clientX, clientY, override) {
    if (!barTooltip || !project || !derived) return;
    const t = findTask(taskId);
    if (!t) { hideBarTooltip(); return; }
    const isSum = derived.summaryIds.has(t.id);
    const info = derived.info.get(t.id) || {};
    const unit = project.ui.durationUnit || 'd';
    const startStr = (override && override.start) ? override.start : t.start;
    const finishStr = (override && override.finish) ? override.finish : t.finish;
    const durVal = (override && override.dur !== undefined) ? override.dur : t.dur;
    const rows = [
      ['Dates', `${fmtDateStr(startStr)} → ${fmtDateStr(finishStr)}`],
      ['Duration', durVal === 0 ? 'Milestone (0d)' : formatDuration(durVal, unit)],
      ['Progress', `${t.percent}%`],
    ];
    if (t.assignee) rows.push(['Assignee', t.assignee]);
    if (info.float != null) {
      rows.push(['Slack', `${info.float} d`, info.critical ? 'crit' : '']);
    }
    const vi = varianceInfo(t);
    if (vi.finish !== null) {
      rows.push(['Finish Var', fmtSignedDays(vi.finish), vi.finish > 0 ? 'crit' : vi.finish < 0 ? 'ok' : '']);
    }
    if (isTaskOverdue(t, isSum)) rows.push(['Status', 'Overdue', 'crit']);
    barTooltip.innerHTML = `<div class="bt-title">${esc(t.name)}</div><div class="bt-grid">${rows.map(([k, v, cls]) => `<span class="bt-k">${esc(k)}</span><span class="bt-v${cls ? ' ' + cls : ''}">${esc(v)}</span>`).join('')}</div>`;
    barTooltip.hidden = false;
    positionBarTooltip(clientX, clientY);
  }

  // ---------- row reordering (drag the grip in the ID column) ----------

  function clearRowDropMarks() {
    tableRows.querySelectorAll('.drop-before, .drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
  }

  function startRowDrag(ev, taskId) {
    if (!project) return;
    if (filterActive() || groupBy !== 'none') {
      toast('Clear search, filters and grouping to reorder rows', 'info');
      return;
    }
    rowDrag = {
      id: taskId,
      startX: ev.clientX,
      startY: ev.clientY,
      active: false,
      targetId: null,
      before: true,
      scale: uiScale || 1,
      cleanup: null,
    };
    rowDrag.cleanup = bindDragListeners(ev, onRowDragMove, onRowDragEnd);
  }

  function onRowDragMove(ev) {
    if (!rowDrag || !project) return;
    if (!rowDrag.active) {
      const dist = Math.hypot(ev.clientX - rowDrag.startX, ev.clientY - rowDrag.startY);
      if (dist < 4 * rowDrag.scale) return;
      rowDrag.active = true;
      closeContextMenu();
      hideBarTooltip();
      document.body.classList.add('row-dragging');
    }
    autoScrollEdge(tablePane, ev.clientX, ev.clientY, { y: true });
    clearRowDropMarks();
    rowDrag.targetId = null;
    const tasks = project.tasks;
    const mi = tasks.findIndex(t => t.id === rowDrag.id);
    if (mi < 0) return;
    const [, me] = subtreeRange(tasks, mi);
    const movedIds = new Set(tasks.slice(mi, me).map(t => t.id));
    const rowEls = Array.from(tableRows.querySelectorAll('.trow'));
    for (const el of rowEls) {
      if (!el.dataset.id) continue;
      const r = el.getBoundingClientRect();
      if (ev.clientY >= r.top && ev.clientY <= r.bottom) {
        if (movedIds.has(el.dataset.id)) return;
        rowDrag.targetId = el.dataset.id;
        rowDrag.before = ev.clientY < r.top + r.height / 2;
        el.classList.add(rowDrag.before ? 'drop-before' : 'drop-after');
        return;
      }
    }
  }

  function onRowDragEnd() {
    if (!rowDrag) return;
    if (rowDrag.cleanup) rowDrag.cleanup();
    document.body.classList.remove('row-dragging');
    clearRowDropMarks();
    const rd = rowDrag;
    rowDrag = null;
    if (!rd.active || !rd.targetId) return;
    moveTaskBlock(rd.id, rd.targetId, rd.before);
  }

  function moveTaskBlock(movedId, targetId, before) {
    if (!project || movedId === targetId) return;
    const tasks = project.tasks;
    const mi = tasks.findIndex(t => t.id === movedId);
    const ti = tasks.findIndex(t => t.id === targetId);
    if (mi < 0 || ti < 0) return;
    const [ms, me] = subtreeRange(tasks, mi);
    const [ts, te] = subtreeRange(tasks, ti);
    if (ti >= ms && ti < me) return; // target is inside the moved subtree
    const movedRootLevel = tasks[ms].level;
    const targetLevel = tasks[ts].level;
    let insertAt = before ? ts : te;
    if (ms < insertAt) insertAt -= (me - ms);

    const remaining = tasks.slice(0, ms).concat(tasks.slice(me));
    const prevTask = insertAt > 0 ? remaining[insertAt - 1] : null;
    const maxLevel = prevTask ? prevTask.level + 1 : 0;
    const newLevel = Math.max(0, Math.min(targetLevel, maxLevel));
    const delta = newLevel - movedRootLevel;

    change(() => {
      const moved = tasks.splice(ms, me - ms);
      for (const t of moved) t.level = Math.max(0, t.level + delta);
      tasks.splice(insertAt, 0, ...moved);
      normalizeLevels(tasks);
      cleanupSummaries();
    });
    scrollToTask(movedId);
  }

  // ---------- column reorder / resize ----------

  function clearColDropMarks() {
    tableHeader.querySelectorAll('.drop-left, .drop-right').forEach(el => el.classList.remove('drop-left', 'drop-right'));
  }

  function startColDrag(ev, col) {
    if (!project) return;
    colDrag = {
      col,
      startX: ev.clientX,
      startY: ev.clientY,
      active: false,
      targetCol: null,
      before: true,
      scale: uiScale || 1,
      cleanup: null,
    };
    colDrag.cleanup = bindDragListeners(ev, onColDragMove, onColDragEnd);
  }

  function onColDragMove(ev) {
    if (!colDrag || !project) return;
    if (!colDrag.active) {
      const dist = Math.hypot(ev.clientX - colDrag.startX, ev.clientY - colDrag.startY);
      if (dist < 4 * colDrag.scale) return;
      colDrag.active = true;
      closeContextMenu();
      document.body.classList.add('col-ordering');
    }
    clearColDropMarks();
    colDrag.targetCol = null;
    const ths = Array.from(tableHeader.querySelectorAll('.th')).filter(el => el.dataset.col !== colDrag.col);
    for (const el of ths) {
      const r = el.getBoundingClientRect();
      if (ev.clientX < r.left + r.width / 2) {
        colDrag.targetCol = el.dataset.col;
        colDrag.before = true;
        el.classList.add('drop-left');
        return;
      }
    }
    const last = ths.length ? ths[ths.length - 1] : null;
    if (last) {
      colDrag.targetCol = last.dataset.col;
      colDrag.before = false;
      last.classList.add('drop-right');
    }
  }

  function onColDragEnd() {
    if (!colDrag) return;
    if (colDrag.cleanup) colDrag.cleanup();
    document.body.classList.remove('col-ordering');
    clearColDropMarks();
    const cd = colDrag;
    colDrag = null;
    if (!cd.active || !cd.targetCol || cd.targetCol === cd.col || !project) return;
    const cols = project.ui.columns.slice();
    const from = cols.indexOf(cd.col);
    if (from < 0) return;
    cols.splice(from, 1);
    const at = cols.indexOf(cd.targetCol);
    if (at < 0) return;
    cols.splice(cd.before ? at : at + 1, 0, cd.col);
    project.ui.columns = cols;
    renderAll();
    scheduleSave();
  }

  function startColResize(ev, col) {
    if (!project) return;
    ev.preventDefault();
    const startX = ev.clientX;
    const startW = colWidth(col);
    const scale = uiScale || 1;
    let moved = false;
    const move = m => {
      const dx = (m.clientX - startX) / scale;
      if (Math.abs(dx) < 1) return;
      moved = true;
      const w = clamp(Math.round(startW + dx), COL_MIN_RESIZE[col] || 34, 900);
      if (!project.ui.colWidths) project.ui.colWidths = {};
      project.ui.colWidths[col] = w;
      applyColWidths();
    };
    const up = () => {
      document.body.classList.remove('col-resizing');
      if (moved) scheduleSave();
    };
    document.body.classList.add('col-resizing');
    bindDragListeners(ev, move, up);
  }

  // ---------- welcome handlers ----------

  async function openNewProject(p, successMessage) {
    let res;
    try { res = await adoptProject(p, { previous: null, backup: null }); }
    catch (err) { res = { ok: false, error: (err && err.message) || 'Browser storage failed' }; }
    if (res.ok) {
      previousSnapshot = res.previous || null;
      currentBackup = null;
      openProject(p, { previous: null, backup: null });
      toast(successMessage, 'ok');
      return;
    }
    // Still let the user work: an in-memory project can always be downloaded
    // with Save. The persistent autosave error remains visible until resolved.
    openProject(p, { previous: null, backup: null });
    browserDirty = true;
    saveState = 'error';
    saveError = res.error || 'Browser storage is unavailable';
    syncSaveUI();
    toast('Project opened, but browser autosave failed. Download a JSON copy before closing.', 'err');
  }

  async function createBlankProject() {
    const name = (newProjName.value || '').trim() || 'Untitled Project';
    let d = dayFromStr(newProjStart.value);
    if (d === null) d = todayDay();
    d = snapFwd(d);
    const p = {
      id: uid('p'),
      name: name.slice(0, 120),
      startDate: strFromDay(d),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: 3,
      revision: 0,
      calendar: sanitizeCalendar(null),
      statusDate: null,
      baseline: null,
      ui: defaultProjectUi({ zoom: DEFAULT_ZOOM_IDX }),
      tasks: [],
    };
    await openNewProject(p, `Project “${p.name}” created — autosaved in this browser`);
  }

  async function createSampleProject() {
    const typed = (newProjName.value || '').trim();
    const name = typed || 'Website Redesign (Sample)';
    let d = dayFromStr(newProjStart.value);
    if (d === null) d = todayDay();
    d = snapFwd(d);
    const p = makeSampleProject(name.slice(0, 120), strFromDay(d));
    p.revision = 0;
    await openNewProject(p, 'Sample project loaded — autosaved in this browser. Right-click tasks or the column header to explore');
  }

  async function createFromTemplate() {
    if (!newTemplateSel) return;
    if (!newTemplateSel.options.length) populateTemplateSelect();
    const val = newTemplateSel.value || 'blank';
    const typed = (newProjName.value || '').trim();
    let d = dayFromStr(newProjStart.value);
    if (d === null) d = todayDay();
    d = snapFwd(d);
    const startStr = strFromDay(d);
    let p = null, label = '';
    if (val === 'blank') { await createBlankProject(); return; }
    if (val === 'sample') {
      label = 'Sample';
      p = makeSampleProject((typed || 'Website Redesign (Sample)').slice(0, 120), startStr);
    } else if (val.startsWith('user:')) {
      const rec = loadUserTemplates().find(tp => tp.id === val.slice(5));
      if (!rec) { toast('Template not found', 'err'); populateTemplateSelect(); return; }
      label = rec.name || 'Custom';
      p = instantiateUserTemplate(rec, (typed || label).slice(0, 120), startStr);
    } else {
      const tpl = BUILTIN_TEMPLATES[val];
      if (!tpl) { toast('Template not found', 'err'); return; }
      label = tpl.label;
      p = makeTemplateProject(val, (typed || tpl.label).slice(0, 120), startStr);
    }
    p.revision = 0;
    await openNewProject(p, `Created “${p.name}” from ${label} template — autosaved in this browser`);
  }

  // ---------- event wiring ----------

  function bindEvents() {
    // ----- project name -----
    projectNameInput.addEventListener('change', () => {
      if (!project) return;
      const v = projectNameInput.value.trim() || 'Untitled Project';
      if (v === project.name) { projectNameInput.value = project.name; return; }
      change(() => { project.name = v.slice(0, 120); });
      updateTitle();
    });
    projectNameInput.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); projectNameInput.blur(); }
    });

    // ----- topbar -----
    brandHome.addEventListener('click', goHome);
    btnHome.addEventListener('click', goHome);
    btnUndo.addEventListener('click', undo);
    btnRedo.addEventListener('click', redo);
    btnSaveJson.addEventListener('click', downloadProjectCopy);
    btnLoadJson.addEventListener('click', openProjectFilePicker);
    welcomeImportBtn.addEventListener('click', openProjectFilePicker);
    if (storageNotice) storageNotice.addEventListener('click', ev => {
      const btn = ev.target.closest('[data-storage-action]');
      if (!btn) return;
      if (btn.dataset.storageAction === 'retry') retryBrowserSave();
      else if (btn.dataset.storageAction === 'resolve') showSaveConflict();
    });
    btnExport.addEventListener('click', () => {
      if (!project || !derived) return;
      openExportModal();
    });
    if (btnData) btnData.addEventListener('click', () => { if (project) openDataModal(); });
    if (btnSettings) btnSettings.addEventListener('click', () => { if (project) openSettingsModal(); });
    if (csvFileInput) csvFileInput.addEventListener('change', async () => {
      const file = csvFileInput.files && csvFileInput.files[0];
      csvFileInput.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        if (isModalOpen()) closeModal();
        openDataModal(text);
      } catch (err) {
        console.error(err);
        toast('Could not read that file', 'err');
      }
    });
    btnUiOut.addEventListener('click', () => setUiScale(uiScale - UI_SCALE_STEP));
    btnUiIn.addEventListener('click', () => setUiScale(uiScale + UI_SCALE_STEP));
    btnTheme.addEventListener('click', toggleTheme);
    welcomeTheme.addEventListener('click', toggleTheme);
    btnHelp.addEventListener('click', openHelp);

    // ----- toolbar -----
    btnAddTask.addEventListener('click', () => { if (project) addTaskBelow(selectedId, 'task'); });
    btnIndent.addEventListener('click', () => { if (project) indentTasks(selectedTaskIds()); });
    btnOutdent.addEventListener('click', () => { if (project) outdentTasks(selectedTaskIds()); });
    btnLinkPrev.addEventListener('click', () => { if (project && selectedId) linkToPrevious(selectedId); });
    btnUnlink.addEventListener('click', () => { if (project && selectedId) unlinkAll(selectedId); });
    btnDelete.addEventListener('click', () => {
      if (!project) return;
      const ids = selectedTaskIds();
      if (ids.length) deleteTasks(ids);
    });
    btnCritical.addEventListener('click', () => {
      if (!project) return;
      project.ui.criticalPath = !project.ui.criticalPath;
      renderAll();
      scheduleSave();
    });
    btnLabels.addEventListener('click', () => {
      if (!project) return;
      project.ui.showLabels = project.ui.showLabels === false;
      renderAll();
      scheduleSave();
    });
    btnZoomIn.addEventListener('click', () => { if (project) setZoom(project.ui.zoom + 1); });
    btnZoomOut.addEventListener('click', () => { if (project) setZoom(project.ui.zoom - 1); });
    if (btnZoomFit) btnZoomFit.addEventListener('click', zoomToFit);
    zoomSelect.addEventListener('change', () => {
      if (!project) return;
      const idx = ZOOM_LEVELS.findIndex(z => z.id === zoomSelect.value);
      if (idx >= 0) setZoom(idx);
    });
    btnToday.addEventListener('click', scrollToToday);
    btnColumns.addEventListener('click', () => {
      if (!project) return;
      const r = btnColumns.getBoundingClientRect();
      openColumnsMenu(r.left, r.bottom + 4);
    });
    durFormat.addEventListener('change', () => {
      if (!project) return;
      const v = durFormat.value;
      project.ui.durationUnit = (v === 'w' || v === 'm') ? v : 'd';
      renderAll();
      scheduleSave();
    });
    let searchTimer = null;
    if (taskSearchInput) taskSearchInput.addEventListener('input', () => {
      if (!project) return;
      const val = taskSearchInput.value.trim();
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        searchTimer = null;
        if (!project || taskSearch === val) return;
        taskSearch = val;
        renderAll();
      }, 25);
    });
    if (taskFilterSel) taskFilterSel.addEventListener('change', () => {
      if (!project) return;
      taskFilter = taskFilterSel.value || 'all';
      renderAll();
    });
    if (phaseFilterSel) phaseFilterSel.addEventListener('change', () => {
      if (!project) return;
      taskPhase = phaseFilterSel.value || '';
      renderAll();
    });
    if (groupTasksSel) groupTasksSel.addEventListener('change', () => {
      if (!project) return;
      groupBy = groupTasksSel.value || 'none';
      renderAll();
    });
    function setAllCollapsed(collapsed) {
      if (!project || !derived) return;
      change(() => {
        for (const t of project.tasks) {
          if (derived.summaryIds.has(t.id)) t.collapsed = collapsed;
        }
      });
    }
    if (btnExpandAll) btnExpandAll.addEventListener('click', () => setAllCollapsed(false));
    if (btnCollapseAll) btnCollapseAll.addEventListener('click', () => setAllCollapsed(true));

    // ----- import -----
    importFile.addEventListener('change', async () => {
      const file = importFile.files && importFile.files[0];
      importFile.value = '';
      if (!file) return;
      let parsed;
      try {
        const text = await file.text();
        parsed = parseProjectFile(text);
      } catch (err) {
        console.error(err);
        toast('Could not load project file: ' + ((err && err.message) ? err.message : 'invalid file'), 'err');
        return;
      }
      guardUnsavedAnd(() => { void openImportedProject(parsed, { filename: file.name || '' }); });
    });

    // ----- welcome -----
    newBlankBtn.addEventListener('click', createBlankProject);
    newSampleBtn.addEventListener('click', createSampleProject);
    if (newTemplateBtn) newTemplateBtn.addEventListener('click', createFromTemplate);
    [newProjName, newProjStart].forEach(inp => {
      inp.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') { ev.preventDefault(); createBlankProject(); }
      });
    });
    recentList.addEventListener('click', ev => {
      const openBtn = ev.target.closest('[data-open]');
      if (openBtn) { loadProjectById(openBtn.dataset.open); return; }
      const delBtn = ev.target.closest('[data-del]');
      if (delBtn) deleteRecent(delBtn.dataset.del);
    });
    const trashListEl = $id('trashList');
    if (trashListEl) trashListEl.addEventListener('click', ev => {
      const restoreBtn = ev.target.closest('[data-restore-trash]');
      if (restoreBtn) { restoreRecent(restoreBtn.dataset.restoreTrash); return; }
      const purgeBtn = ev.target.closest('[data-purge-trash]');
      if (purgeBtn) purgeRecent(purgeBtn.dataset.purgeTrash);
    });

    // ----- table (mouse + touch/pen pointer) -----
    function onTableHeaderStart(ev) {
      if (ev.type === 'pointerdown' && ev.pointerType === 'mouse') return;
      if (ev.button !== 0 || !project) return;
      const resizer = ev.target.closest('.th-resize');
      if (resizer) {
        ev.preventDefault();
        ev.stopPropagation();
        startColResize(ev, resizer.dataset.col);
        return;
      }
      const th = ev.target.closest('.th');
      if (th && th.dataset.col) {
        ev.preventDefault();
        startColDrag(ev, th.dataset.col);
      }
    }
    tableHeader.addEventListener('mousedown', onTableHeaderStart);
    tableHeader.addEventListener('pointerdown', onTableHeaderStart);
    tableHeader.addEventListener('dblclick', ev => {
      const resizer = ev.target.closest('.th-resize');
      if (!resizer || !project) return;
      ev.preventDefault();
      ev.stopPropagation();
      autoFitColumn(resizer.dataset.col);
    });
    tableHeader.addEventListener('contextmenu', ev => {
      if (!project) return;
      ev.preventDefault();
      openColumnsMenu(ev.clientX, ev.clientY);
    });
    function onTableRowStart(ev) {
      if (ev.type === 'pointerdown' && ev.pointerType === 'mouse') return;
      if (ev.button !== 0) return;
      const row = ev.target.closest('.trow');
      if (!row || !row.dataset.id) return;
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
        ev.preventDefault();
        if (ev.shiftKey) setSelected(row.dataset.id, { range: true });
        else setSelected(row.dataset.id, { toggle: true });
        return;
      }
      setSelected(row.dataset.id);
      const grip = ev.target.closest('.row-grip');
      if (grip) {
        ev.preventDefault();
        startRowDrag(ev, row.dataset.id);
        return;
      }
      const fieldEl = ev.target.closest('[data-field]');
      const active = document.activeElement;
      const activeEditable = !!(active && active.matches && active.matches('#tableRows [data-field]'));
      if (fieldEl && activeEditable && active !== fieldEl) {
        pendingFocus = { id: row.dataset.id, field: fieldEl.dataset.field };
      }
      if (fieldEl && fieldEl.matches('input[data-field="dur"]')) {
        if (active !== fieldEl) {
          ev.preventDefault();
          try { fieldEl.focus({ preventScroll: true }); } catch (e) { fieldEl.focus(); }
          try { fieldEl.select(); } catch (e) { /* ignore */ }
        } else {
          try {
            if (fieldEl.selectionStart !== fieldEl.selectionEnd) fieldEl.setSelectionRange(fieldEl.value.length, fieldEl.value.length);
          } catch (e) { /* ignore */ }
        }
      }
    }
    tableRows.addEventListener('mousedown', onTableRowStart);
    tableRows.addEventListener('pointerdown', onTableRowStart);
    tableRows.addEventListener('focusin', ev => {
      const row = ev.target.closest('.trow');
      if (row && row.dataset.id && !selectedIds.has(row.dataset.id)) setSelected(row.dataset.id);
    });
    tableRows.addEventListener('click', ev => {
      const clearBtn = ev.target.closest('[data-action="clear-filters"]');
      if (clearBtn) {
        taskSearch = '';
        taskFilter = 'all';
        taskPhase = '';
        if (taskSearchInput) taskSearchInput.value = '';
        renderAll();
        return;
      }
      const caret = ev.target.closest('[data-action="toggle-collapse"]');
      if (!caret) return;
      const row = caret.closest('.trow');
      if (row && row.dataset.id) toggleCollapse(row.dataset.id);
    });
    tableRows.addEventListener('change', ev => {
      const inp = ev.target.closest('[data-field]');
      if (!inp) return;
      const row = inp.closest('.trow');
      if (!row) return;
      const t = findTask(row.dataset.id);
      if (!t) return;
      applyFieldEdit(t, inp.dataset.field, inp.value);
    });
    tableRows.addEventListener('keydown', ev => {
      if (!ev.target || !ev.target.matches || !ev.target.matches('input')) return;
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.target.blur();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        const row = ev.target.closest('.trow');
        const t = row ? findTask(row.dataset.id) : null;
        if (t) {
          const f = ev.target.dataset.field;
          const orig = f === 'name' ? t.name
            : f === 'dur' ? durationParts(t.dur, project.ui.durationUnit || 'd').num
            : f === 'start' ? t.start
            : f === 'finish' ? t.finish
            : f === 'preds' ? formatPreds(t)
            : f === 'prog' ? String(t.percent)
            : f === 'assignee' ? (t.assignee || '')
            : f === 'actualStart' ? (t.actualStart || '')
            : f === 'actualFinish' ? (t.actualFinish || '')
            : f === 'notes' ? (t.notes || '')
            : ev.target.value;
          ev.target.value = orig;
        }
        pendingFocus = null;
        ev.target.blur();
      }
    });
    tableRows.addEventListener('dblclick', ev => {
      if (ev.target.closest('input, button')) return;
      const row = ev.target.closest('.trow');
      if (row && row.dataset.id) openDetailsModal(row.dataset.id);
    });
    tableRows.addEventListener('contextmenu', ev => {
      const row = ev.target.closest('.trow');
      if (!row || !row.dataset.id) return;
      ev.preventDefault();
      openTaskMenu(row.dataset.id, ev.clientX, ev.clientY);
    });

    // ----- chart (mouse + touch/pen pointer + hover tooltip) -----
    function onChartStart(ev) {
      if (ev.type === 'pointerdown' && ev.pointerType === 'mouse') return;
      if (ev.button !== 0 || !project || !derived) return;
      const row = ev.target.closest('.chart-row');
      if (!row || !row.dataset.id) return;
      const id = row.dataset.id;
      const conn = ev.target.closest('.bar-connector');
      if (conn) {
        if (!selectedIds.has(id)) setSelected(id);
        ev.preventDefault();
        startLinkDrag(ev, conn.dataset.linkFrom || id);
        return;
      }
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey) {
        ev.preventDefault();
        if (ev.shiftKey) setSelected(id, { range: true });
        else setSelected(id, { toggle: true });
        return;
      }
      setSelected(id);
      const bar = ev.target.closest('.bar, .milestone');
      if (!bar) return;
      const t = findTask(id);
      if (!t) return;
      if (derived.summaryIds.has(id)) return;
      const isMilestone = bar.classList.contains('milestone');
      const isHandle = !!ev.target.closest('.bar-handle');
      const mode = (isHandle && !isMilestone) ? 'resize' : 'move';
      startDrag(ev, t, mode, bar);
      ev.preventDefault();
    }
    chartBody.addEventListener('mousedown', onChartStart);
    chartBody.addEventListener('pointerdown', onChartStart);
    chartBody.addEventListener('mousemove', ev => {
      if (drag || linkDrag || rowDrag || colDrag || menuCtx || isModalOpen()) { hideBarTooltip(); return; }
      const bar = ev.target.closest('.bar, .milestone');
      if (!bar || !bar.dataset.id) { hideBarTooltip(); return; }
      showBarTooltip(bar.dataset.id, ev.clientX, ev.clientY);
    });
    chartBody.addEventListener('mouseleave', hideBarTooltip);
    chartBody.addEventListener('contextmenu', ev => {
      const row = ev.target.closest('.chart-row');
      if (!row || !row.dataset.id || !project) return;
      ev.preventDefault();
      hideBarTooltip();
      openTaskMenu(row.dataset.id, ev.clientX, ev.clientY);
    });
    chartBody.addEventListener('dblclick', ev => {
      const row = ev.target.closest('.chart-row');
      if (row && row.dataset.id) openDetailsModal(row.dataset.id);
    });
    chartBody.addEventListener('click', ev => {
      if (!project) return;
      const hit = ev.target.closest('.link-hit');
      if (!hit) return;
      ev.preventDefault();
      openDependencyModal(hit.dataset.from, hit.dataset.to);
    });

    // ----- wheel zoom (ctrl + scroll) -----
    chartPane.addEventListener('wheel', ev => {
      if (!project || !(ev.ctrlKey || ev.metaKey)) return;
      ev.preventDefault();
      const dir = ev.deltaY < 0 ? 1 : -1;
      setZoom(project.ui.zoom + dir, { clientX: ev.clientX });
    }, { passive: false });

    // ----- scroll sync (vertical) -----
    let syncing = false;
    chartPane.addEventListener('scroll', () => {
      hideBarTooltip();
      if (syncing) return;
      syncing = true;
      tablePane.scrollTop = chartPane.scrollTop;
      syncing = false;
    });
    tablePane.addEventListener('scroll', () => {
      if (syncing) return;
      syncing = true;
      chartPane.scrollTop = tablePane.scrollTop;
      syncing = false;
    });

    // ----- splitter (mouse + touch/pen pointer) -----
    function onSplitterStart(ev) {
      if (ev.type === 'pointerdown' && ev.pointerType === 'mouse') return;
      if (!project || ev.button !== 0) return;
      ev.preventDefault();
      const ws = workspace.getBoundingClientRect();
      splitter.classList.add('dragging');
      document.body.classList.add('col-resizing');
      const move = m => {
        const frac = clamp((m.clientX - ws.left) / Math.max(1, ws.width), 0.22, 0.75);
        project.ui.tableWidth = frac;
        applyTableWidth();
      };
      const up = () => {
        splitter.classList.remove('dragging');
        document.body.classList.remove('col-resizing');
        if (project) { renderChart(); tablePane.scrollTop = chartPane.scrollTop; }
        scheduleSave();
      };
      bindDragListeners(ev, move, up);
    }
    splitter.addEventListener('mousedown', onSplitterStart);
    splitter.addEventListener('pointerdown', onSplitterStart);

    // ----- context menu -----
    contextMenu.addEventListener('click', ev => {
      if (!menuCtx) return;
      const itemEl = ev.target.closest('.menu-swatch') || ev.target.closest('.menu-item');
      if (!itemEl || itemEl.classList.contains('disabled')) return;
      if (!itemEl.dataset.menuIdx) return;
      const idx = Number(itemEl.dataset.menuIdx);
      const item = menuCtx.flat[idx];
      if (!item) return;
      ev.stopPropagation();
      if (item.submenu) {
        itemEl.classList.toggle('open');
        return;
      }
      const keepOpen = !!item.keepOpen;
      const ctx = menuCtx;
      if (!keepOpen) closeContextMenu();
      try { if (item.action) item.action(); }
      catch (err) { console.error(err); toast('Something went wrong', 'err'); }
      if (keepOpen && menuCtx === ctx) refreshMenu();
    });
    document.addEventListener('mousedown', ev => {
      if (menuCtx && !contextMenu.contains(ev.target)) closeContextMenu();
      const inTable = !!(ev.target && ev.target.closest && ev.target.closest('#tableRows'));
      if (!inTable) pendingFocus = null;
      const tgt = ev.target;
      const keep = !!(tgt && tgt.closest && tgt.closest('.trow, .chart-row, #contextMenu, #modalRoot, #toasts, button, input, select, textarea, a, label, .th, .splitter'));
      if (project && !keep && selectedIds.size) {
        selectOnly(null);
        applySelectionUI();
      }
    }, true);
    contextMenu.addEventListener('contextmenu', ev => ev.preventDefault());

    // ----- modal -----
    modalRoot.addEventListener('click', ev => {
      if (ev.target.closest('[data-close-modal]')) closeModal();
    });

    // ----- keyboard (modal focus trap, context menu nav, planner shortcuts) -----
    document.addEventListener('keydown', ev => {
      const key = ev.key;
      if (key === 'Escape') {
        if (menuCtx) { closeContextMenu(); return; }
        if (isModalOpen()) { closeModal(); return; }
        return;
      }
      if (isModalOpen() && key === 'Tab') {
        trapModalFocus(ev);
        return;
      }
      if (menuCtx && handleContextMenuKey(ev)) return;

      const mod = ev.ctrlKey || ev.metaKey;
      if (mod && key.toLowerCase() === 's') {
        ev.preventDefault();
        if (project) downloadProjectCopy();
        return;
      }
      if (mod && key.toLowerCase() === 'o' && !isModalOpen()) {
        ev.preventDefault();
        openProjectFilePicker();
        return;
      }
      if (!project || isModalOpen()) return;
      const tgt = ev.target;
      const editing = !!(tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT' || tgt.isContentEditable));

      if (mod && key.toLowerCase() === 'z') {
        if (editing) return;
        ev.preventDefault();
        if (ev.shiftKey) redo(); else undo();
        return;
      }
      if (mod && key.toLowerCase() === 'y') {
        if (editing) return;
        ev.preventDefault();
        redo();
        return;
      }
      if (mod && (key === '=' || key === '+')) {
        ev.preventDefault();
        setZoom(project.ui.zoom + 1);
        return;
      }
      if (mod && (key === '-' || key === '_')) {
        ev.preventDefault();
        setZoom(project.ui.zoom - 1);
        return;
      }
      if (mod && key === '0') {
        ev.preventDefault();
        setZoom(DEFAULT_ZOOM_IDX);
        return;
      }
      if (editing) return;

      if (mod && key.toLowerCase() === 'c') {
        if (selectedIds.size) { ev.preventDefault(); copySelectedRows(); }
        return;
      }
      if (mod && key.toLowerCase() === 'v') {
        if (rowClipboard.length) { ev.preventDefault(); pasteRowsAfter(null); }
        return;
      }
      if (key === 'Delete' || key === 'Backspace') {
        const delIds = selectedTaskIds();
        if (delIds.length) { ev.preventDefault(); deleteTasks(delIds); }
        return;
      }
      if (key === 'Insert') {
        ev.preventDefault();
        addTaskBelow(selectedId, 'task');
        return;
      }
      if (key === 'F2') {
        if (selectedId) { ev.preventDefault(); scrollToTask(selectedId); focusName(selectedId, true); }
        return;
      }
      if (key === '?') {
        ev.preventDefault();
        openHelp();
        return;
      }
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        const dir = key === 'ArrowUp' ? -1 : 1;
        if (ev.shiftKey && !ev.altKey && !mod) {
          ev.preventDefault();
          extendSelectionByKeyboard(dir);
          return;
        }
        if (!ev.shiftKey && !ev.altKey && !mod) {
          ev.preventDefault();
          moveSelectionByKeyboard(dir);
          return;
        }
      }
      if (ev.altKey && selectedId) {
        if (key === 'ArrowRight') { ev.preventDefault(); indentTasks(selectedTaskIds()); }
        else if (key === 'ArrowLeft') { ev.preventDefault(); outdentTasks(selectedTaskIds()); }
        else if (key === 'ArrowUp') { ev.preventDefault(); moveTasks(selectedTaskIds(), -1); }
        else if (key === 'ArrowDown') { ev.preventDefault(); moveTasks(selectedTaskIds(), 1); }
      }
    });

    // ----- window -----
    let resizeRaf = 0;
    window.addEventListener('resize', () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        if (!project) return;
        applyTableWidth();
        renderChart();
        tablePane.scrollTop = chartPane.scrollTop;
      });
    });
    window.addEventListener('beforeunload', ev => {
      if (!project) return;
      if (saveState === 'conflict') {
        ev.preventDefault();
        ev.returnValue = '';
        return;
      }
      if (browserDirty || saveState === 'pending' || saveState === 'error') {
        saveProjectNow();
        ev.preventDefault();
        ev.returnValue = '';
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && project && browserDirty && saveState !== 'conflict') {
        saveProjectNow();
      }
    });
    window.addEventListener('pagehide', () => {
      if (project && browserDirty && saveState !== 'conflict') saveProjectNow();
    });
  }

  // ---------- init ----------

  async function init() {
    hydrateIcons();

    const storedTheme = store.get(STORAGE.theme);
    const prefersLight = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
    applyTheme(storedTheme === 'light' || storedTheme === 'dark' ? storedTheme : (prefersLight ? 'light' : 'dark'));

    const storedScale = parseFloat(store.get(STORAGE.uiScale));
    applyUiScale(Number.isFinite(storedScale) ? storedScale : 1);

    if (newProjStart && !newProjStart.value) newProjStart.value = strFromDay(snapFwd(todayDay()));

    bindEvents();
    await initPersistence();
    renderWelcome();
    if (!(await restoreLastProject())) showWelcome();
    document.documentElement.dataset.jgReady = '1';
    window.__JG_READY__ = true;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
