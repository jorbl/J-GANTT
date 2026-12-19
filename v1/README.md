# J-GANTT

A modern, neon-styled Gantt chart planner with MS Project–style basics: auto scheduling with working days, WBS summaries, dependency types with lag, milestones, progress tracking, critical path, drag-to-reschedule, JSON save/load, browser auto-save, and JPG/PDF export.

**Zero build step, no terminal needed:** just double-click **`index.html`** in this folder. It opens in your default browser.

## Features

### Scheduling
- **Automatic scheduling** over working days (Monday–Friday; weekends are skipped)
- **Task hierarchy**: indent / outdent to create summary tasks; summaries roll up start, finish, duration and weighted % complete
- **Dependency types**: FS (Finish→Start), SS (Start→Start), FF (Finish→Finish), SF (Start→Finish) with **lag / lead** in working days
- **Milestones** (0 duration, diamond marker) — add via task context menu or Task Details
- **Manual scheduling** (ignores predecessor constraints) and **start-no-earlier-than constraints**
- **Critical path** toggle (highlights critical bars, links and summary bars; adds an optional Slack column)
- **Cycle detection** (flags tasks in dependency cycles instead of hanging)

### Table & planning UI
- Task table + synchronized Gantt chart with a resizable splitter
- **Multi-row selection**: `Ctrl`/`Cmd`+click toggles rows and `Shift`+click selects a contiguous range (table and chart stay in sync); **Indent**, **Outdent** and **Bar Color** apply to all selected rows
- **Reorder rows**: drag the grip handle in the ID column (moves the task with its subtasks; undoable)
- **Reorder columns**: drag any column header left/right
- **Resize columns**: drag the right edge of any column header; **double-click the right edge to auto-fit the column** to its optimal width; widths persist with the project
- **Add / remove columns**: right-click the column header row or use the Columns button (Row #, Indicators, Description, Duration, Start, Finish, Predecessors, % Complete, Slack, Notes) plus reset
- **Task context menu** (right-click a row or bar): details, rename, **Add Task Above**, add task below/subtask/milestone, duplicate, delete, indent/outdent, move, progress submenu, **Bar Color** palette, milestone/manual toggles, constraints, notes, linking — all with icons
- **Bar colors**: 8 neon palette colors (plus default) via the task menu or Task Details; critical-path highlighting still takes priority
- Drag a bar to reschedule; drag its right edge to change duration
- Collapsible summary tasks
- **Timeline zoom** with a 10-step granularity ladder: Quarters (compact/standard) · Months · Weeks (compact/standard) · Days (compact/standard/wide) · Hours (standard/wide) via **Ctrl + scroll** (anchored at the mouse), `Ctrl +` / `Ctrl -`, or the selector
- **Whole-interface zoom**: compact − / + buttons in the top bar (75%–135%), remembered in this browser
- **Show/hide timeline bar labels** with the tag button
- **Modern dependency arrows**: thin smooth curved lines with minimal chevron arrowheads, painted behind bars/labels
- **Duration formats**: display durations in days (`d`), weeks (`w`) or months (`m`) with the toolbar selector. The unit is shown beside the cell and the cell holds only the number; the first click selects the number, while a second click or any keystroke clears the selection. Conversion: 1w = 5 working days, 1m = 4w = 20 working days
- **Export preview dialog**: JPG or PDF with live preview and options for timeline zoom, page/picture format, start/end dates, **which columns to include**, light/dark theme, color mode (theme / blueprint / grayscale) and image resolution. Export column widths auto-fit so every cell value and title is displayed in full, with an optional **Narrow columns to content** mode that sizes columns to their content only (titles may be shortened with an ellipsis). The exported title emphasizes the project name (with a small J-GANTT alien-head mark), the preview/export always shows every task label in full, and the calendar grid/header extends to the right edge of the exported image. In Chrome/Edge it then opens the system **Save As** dialog so you pick the location; other browsers fall back to a normal download.
- **Dark / light theme** with neon accents
- Compact, icon-only top bars with tooltips
- Undo / redo, toasts, keyboard shortcuts

### Projects & files
- On launch: **create a new blank project**, **try the sample project**, **load a JSON file**, or **reopen a recent project**
- Every project auto-saves in browser `localStorage` and appears on the Projects home screen
- **Save JSON** (download icon) downloads `<project>.jgantt.json`; **Load JSON** (upload icon) imports it
- **Projects** (folder icon) returns to the welcome screen

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Add task below selected | `Insert` |
| Indent / Outdent | `Alt + →` / `Alt + ←` |
| Move task up / down | `Alt + ↑` / `Alt + ↓` |
| Rename selected task | `F2` |
| Delete selected task | `Delete` / `Backspace` |
| Task details | double-click row or bar |
| Undo / Redo | `Ctrl + Z` / `Ctrl + Y` |
| Timeline zoom in / out | `Ctrl + scroll`, `Ctrl + +` / `Ctrl + -`, `Ctrl + 0` |
| Save project as JSON | `Ctrl + S` |
| Help | `?` |

Predecessor cell format: row number with optional type and lag, e.g. `2`, `3SS+1`, `4FF-1` (negative lag = lead). In Task Details you can also pick predecessors from dropdowns.

Duration cells show the number only, with the current unit (`d`, `w` or `m`) displayed outside the cell; enter a number in the selected display unit (`3` = 3 days, `2` = 2 weeks = 10 working days in weeks mode, etc.; `0` = milestone). The display unit selector (`d · days`, `w · weeks`, `m · months`) only changes presentation and numeric entry — stored schedule values stay in working days.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | App shell — **open this file** |
| `styles.css` | Themes, layout, neon styling, palette classes |
| `app.js` | UI, rendering, interactions, storage, export, JSON import/export |
| `scheduler.js` | Pure scheduling engine (dates, working days, dependencies, summaries, critical path) |
| `logo.svg` | Neon alien-head app logo and browser tab favicon |
| `tests/scheduler.test.js` | Node unit tests for the scheduling engine |
| `tests/smoke.html` | End-to-end UI smoke test (headless Chrome/Edge with a fresh profile) |

## Running the tests (optional)

```powershell
node tests/scheduler.test.js
```

Browser smoke test (fresh profile):

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --no-sandbox --disable-gpu --allow-file-access-from-files --user-data-dir="E:\ZED\J-GANTT\.tmp-smoke" --virtual-time-budget=20000 --dump-dom "file:///E:/ZED/J-GANTT/tests/smoke.html"
```

## Notes

- Working calendar is Monday–Friday; public holidays are not modelled.
- Browser auto-save data is local to the browser/profile used to open the file; use **Save JSON** for portable backups.
- The JPG/PDF export renders the columns selected in the export preview, visible tasks (respecting collapsed summaries), colors, critical-path highlighting and all bar labels, using the theme chosen in the preview.
- Dates are stored as `YYYY-MM-DD`; all scheduling uses UTC-based day numbers so time zones and daylight saving don't shift results.
