# J-GANTT

A modern, neon-styled Gantt chart planner with MS Project–style basics: auto scheduling with custom working calendars, WBS summaries, dependency types with lag, milestones, progress tracking, critical path, baselines & variance, actual dates, CSV/TSV import-export, templates, localization, version history, drag-to-reschedule, checksummed JSON save/load, browser auto-save, and JPG/PDF export.

**Zero build step, no terminal needed:** just double-click **`index.html`** in this folder. It opens in your default browser, including Firefox. For the most predictable browser recovery, you can also serve the folder from a fixed local address (for example `python3 -m http.server 8000` and open `http://localhost:8000/`); the app still has no server, login, or external database.

## Features

### Scheduling
- **Automatic scheduling** over working days from the project calendar — customisable working week (e.g. Sun–Thu) plus holiday/non-working dates in Project Settings
- **Task hierarchy**: indent / outdent to create summary tasks; summaries roll up start, finish, duration and weighted % complete
- **Baselines & variance**: save/clear a baseline in Project Settings; baseline bars render under tasks and Baseline Start/Finish/Duration + Start/Finish/Duration Variance columns are available from the Columns menu
- **Actual dates & status date**: Actual Start/Actual Finish fields and columns, a status date for overdue highlighting (overdue rows, chart indicator, status bar count and status line)
- **Dependency types**: FS (Finish→Start), SS (Start→Start), FF (Finish→Finish), SF (Start→Finish) with **lag / lead** in working days
- **Milestones** (0 duration, diamond marker) — add via task context menu or Task Details
- **Manual scheduling** (ignores predecessor constraints) and **start-no-earlier-than constraints**
- **Critical path** toggle (highlights critical bars, links and summary bars; adds an optional Slack column)
- **Cycle detection** (flags tasks in dependency cycles instead of hanging)

### Table & planning UI
- Task table + synchronized Gantt chart with a resizable splitter
- **Multi-row selection**: `Ctrl`/`Cmd`+click toggles rows, `Shift`+click or `Shift + ↑/↓` selects a contiguous range, and `↑`/`↓` moves the selection between rows; clicking outside the rows clears the selection (table and chart stay in sync); **Indent**, **Outdent** and **Bar Color** apply to all selected rows
- **Reorder rows**: drag the grip handle in the ID column (moves the task with its subtasks; undoable)
- **Reorder columns**: drag any column header left/right
- **Resize columns**: drag the right edge of any column header; **double-click the right edge to auto-fit the column** to its optimal width; widths persist with the project
- **Add / remove columns**: right-click the column header row or use the Columns button (Row #, Indicators, Description, Duration, Start, Finish, Predecessors, % Complete, Slack, Notes) plus reset
- **Task context menu** (right-click a row or bar): details, rename, **Add Task Above**, add task below/subtask/milestone, duplicate, copy/paste, delete, indent/outdent, move, inline **Bar Color** swatches, clear start constraint, linking — all with icons
- **Bar colors**: 8 neon palette colors (plus default) shown inline in the task menu or in Task Details; critical-path highlighting still takes priority
- Drag a bar to reschedule; drag its right edge to change duration
- Collapsible summary tasks
- **Timeline zoom** with a 10-step granularity ladder: Quarters (compact/standard) · Months · Weeks (compact/standard) · Days (compact/standard/wide) · Hours (standard/wide) via **Ctrl + scroll** (anchored at the mouse), `Ctrl +` / `Ctrl -`, or the selector
- **Whole-interface zoom**: compact − / + buttons in the top bar (75%–135%), remembered in this browser
- **Show/hide timeline bar labels** with the tag button
- **Modern dependency arrows**: thin smooth curved lines with minimal chevron arrowheads, painted behind bars/labels
- **Duration formats**: display durations in days (`d`), weeks (`w`) or months (`m`) with the toolbar selector. The unit is shown beside the cell and the cell holds only the number; the first click selects the number, while a second click or any keystroke clears the selection. Conversion: 1w = 5 working days, 1m = 4w = 20 working days
- **Export preview dialog**: JPG or PDF with live preview and options for timeline zoom, page/picture format, start/end dates, **which columns to include**, light/dark theme, color mode (theme / blueprint / grayscale) and image resolution. Export column widths auto-fit so every cell value and title is displayed in full, with an optional **Narrow columns to content** mode that sizes columns to their content only (titles may be shortened with an ellipsis). The exported title emphasizes the project name (with a small J-GANTT alien-head mark), the preview/export always shows every task label in full, and the calendar grid/header extends to the right edge of the exported image. For PDF, a **Multi-page PDF** option splits tall charts across multiple pages. In Chrome/Edge it then opens the system **Save As** dialog so you pick the location; other browsers fall back to a normal download.
- **Interactive dependencies**: click any dependency arrow to edit its type/lag or delete it; drag the connector circle at the end of a bar onto another task to create an FS link (cycle/summary/duplicate guarded)
- **Filters, search & grouping**: toolbar search (name/notes), task filter (critical, incomplete, complete, milestones, has notes, overdue), phase filter, grouping by phase/color/status and expand/collapse all
- **Multi-select actions**: batch delete, duplicate, move, progress, milestone/manual, bar color, indent/outdent and copy/paste rows (`Ctrl+C` / `Ctrl+V`)
- **CSV / TSV data dialog**: export/copy visible tasks, choose a CSV/TSV file, or paste rows with headers; append or replace tasks, including predecessors, levels, notes, actual dates and colors
- **Dark / light theme** with neon accents
- Compact, icon-only top bars with tooltips
- Undo / redo, toasts, keyboard shortcuts

### Projects, templates, localization & history
- On launch: the **last open project is reopened automatically**; otherwise the welcome screen offers **create a new blank project**, **create from template**, **try the sample project**, **load a JSON file**, or **reopen a recent project**
- **Templates**: built-in Product Launch, Home Renovation, Event Planning and Marketing Campaign templates, plus save the current project as a custom template in Project Settings (custom templates reuse its structure at a new start date)
- **Localization settings** (Project Settings): date format (locale / ISO / US / EU), week start day, working hours per day (hourly timeline ticks) and default duration display unit; new projects inherit the saved defaults
- **Version history**: automatic project snapshots stored in IndexedDB, listed in Project Settings with one-click restore, plus **Restore previous copy** for the immediately preceding browser save
- Every project autosaves in browser **IndexedDB** and appears on the Projects home screen; legacy `localStorage` projects are migrated automatically. If IndexedDB is unavailable, the app visibly falls back to limited `localStorage` storage (or memory), and a notice tells you to download a JSON backup
- **Save project** (standard floppy-disk icon, `Ctrl + S`) downloads a self-contained `<project>.jgantt.json` backup. It works the same way in Firefox, Chromium, and WebKit browsers; it never claims to overwrite a previously chosen file
- **Open project file** (open-folder icon, `Ctrl + O`) imports a `.jgantt.json` file or a legacy raw project JSON file. If the file and an existing browser project share an identity but differ, you choose **Open as a copy** or **Replace browser copy**; nothing is overwritten silently
- **Save format safety**: downloads include a format version, document identity, revision, checksum, and the previous copy for recovery. Files from a newer format are refused instead of being silently rewritten
- **Concurrent-tab protection**: saves compare revisions, so a stale tab pauses autosave and lets you reload the newer browser copy or save this tab as a separate copy
- **Trash instead of immediate deletion**: removed browser projects are kept in Trash for 30 days and can be restored; downloaded JSON files are never touched
- **Projects** (folder icon) returns to the welcome screen; going home means a reload shows the welcome screen (no project open)

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Add task below selected | `Insert` |
| Indent / Outdent | `Alt + →` / `Alt + ←` |
| Select row up / down | `↑` / `↓` |
| Extend selection up / down | `Shift + ↑` / `Shift + ↓` |
| Move task up / down | `Alt + ↑` / `Alt + ↓` |
| Rename selected task | `F2` |
| Delete selected task(s) | `Delete` / `Backspace` |
| Copy / paste rows | `Ctrl + C` / `Ctrl + V` |
| Task details | double-click row or bar |
| Undo / Redo | `Ctrl + Z` / `Ctrl + Y` |
| Timeline zoom in / out | `Ctrl + scroll`, `Ctrl + +` / `Ctrl + -`, `Ctrl + 0` |
| Save project as a JSON copy | `Ctrl + S` |
| Open project file | `Ctrl + O` |
| Help | `?` |

Predecessor cell format: row number with optional type and lag, e.g. `2`, `3SS+1`, `4FF-1` (negative lag = lead). In Task Details you can also pick predecessors from dropdowns.

Duration cells show the number only, with the current unit (`d`, `w` or `m`) displayed outside the cell; enter a number in the selected display unit (`3` = 3 days, `2` = 2 weeks = 10 working days in weeks mode, etc.; `0` = milestone). The display unit selector (`d · days`, `w · weeks`, `m · months`) only changes presentation and numeric entry — stored schedule values stay in working days.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | App shell — **open this file** |
| `styles.css` | Themes, layout, neon styling, palette classes |
| `app.js` | UI, rendering, interactions, save/recovery state, export, JSON import/export |
| `storage.js` | Schema normalization, IndexedDB persistence/migration, save-file format, history and Trash |
| `scheduler.js` | Pure scheduling engine (dates, working days, dependencies, summaries, critical path) |
| `csv.js` | CSV/TSV parsing, mapping, and export helpers |
| `export.js` | JPG, PDF, and SVG rendering and the export preview |
| `logo.svg` | Neon alien-head app logo and browser tab favicon |

## Notes

- Default working calendar is Monday–Friday with no holidays; customise working week and holidays in Project Settings.
- Browser autosave data is local to the browser profile and origin. Clearing site data or using private browsing can remove it. Use **Save project** for portable backups; a browser download only confirms that a download was started, not where the file went or whether the user replaced an older copy. Firefox may save a second file named `project (1).jgantt.json`.
- Opening another browser copy, importing a conflicting file, or finding work changed in another tab pauses autosave and asks before replacing anything.
- Browser autosave uses IndexedDB (with an explicit limited fallback if needed); `localStorage` is only used for small settings and templates. Existing projects from older versions are migrated into IndexedDB on first launch.
- Project JSON files are plaintext. They protect against accidental overwrite through revision/checksum checks, but they are not encrypted; use OS account/file permissions for confidential plans.
- The JPG/PDF export renders the columns selected in the export preview, visible tasks (respecting collapsed summaries), colors, critical-path highlighting and all bar labels, using the theme chosen in the preview.
- Dates are stored as `YYYY-MM-DD`; all scheduling uses UTC-based day numbers so time zones and daylight saving don't shift results.
