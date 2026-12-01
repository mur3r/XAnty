# AdsPower Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Export XAnty profile settings to the official AdsPower bulk TXT format and deliver an automatic update.

**Architecture:** A pure local serializer and atomic writer feed an aiohttp job endpoint. A small UI module reuses existing dialogs, destination picker and background report components.

**Tech Stack:** Python, aiohttp, unittest, browser JavaScript, Node tests.

**Spec:** docs/superpowers/specs/2026-12-01-adspower-design.md

## Global Constraints
- Never read/export authorization data or launch Chromium for export.
- Preserve source profiles and unrelated local changes. Base release on latest main.
- Only official TXT keys and 36-asterisk separators; UTF-8 output.
- Russian, Ukrainian and English; existing theme variables.

## Review Focus
- Newlines or separator injection in metadata must not create unintended profiles.
- A malformed proxy must never silently become direct access.
- Cancellation and disk failures must leave no published partial output.
- Folder/all scope includes profiles beyond the current table page/filter.
- Large jobs keep the event loop responsive and avoid quadratic report copying.

### Task 1: Local serializer and atomic file writer
Files: xgenius/adspower_export.py, tests/test_adspower_export.py.
Interface: export_profiles(config, accounts, destination, fields=None, progress=None, cancelled=None) -> dict with report, saved_path, exported/errors; validate_fields(fields) -> tuple.
- [x] Write tests for official fields, single and 150 profiles, Cyrillic, optional data, proxy schemes/IPv6, tabs limits, unsupported settings, secret exclusion, cancellation and failures.
- [x] Run failing tests; implement and run passing tests.

### Task 2: Background API
Files: xgenius/web/adspower_api.py, xgenius/web/server.py, xgenius/jobs.py, tests/test_adspower_api.py.
Interface: POST /api/profiles/export/adspower accepts scope selected/all/folder, usernames/folder, fields, export_directory. Existing jobs endpoints expose progress/report/download. POST /api/jobs/{job_id}/open-folder opens only a completed AdsPower job's saved directory.
- [x] Write endpoint tests and observe missing-route failures.
- [x] Implement snapshot selection and threaded work, strict validation, safe errors and cancellation finalization. Test all scopes, missing folder/profile, no browser launch or source mutation and folder opening.

### Task 3: UI and delivery
Files: xgenius/web/static/adspower-export.js, app.js, dialogs.js, index.html, i18n.js, style.css; tests/adspower_export_ui.test.js; README.md, docs/adspower-export.md, docs/release-notes.md, xgenius/web/static/release-notes.md, xgenius/__init__.py, .github/workflows/release.yml.
- [x] Write UI behavior tests for scope selection, checklist/count, fields, cancellation/progress/result, translations and action wiring; observe failures.
- [x] Implement dialog and menu integration using existing shared components; run Node tests.
- [x] Document limitations and import instructions, bump version and release notes. Run complete Python/JS/syntax checks, obtain independent branch review and address material findings.
- [ ] Commit reviewed source-only changes, push main without rewriting history, follow existing release workflow, verify published EXE/installer/checksum assets and report the release link.

## Implementation decisions and review record

- Reused the current main branch's offline UA generator for automatic/missing UA; it reads EXE version resources once without starting Chromium. Explicit auto mode does not reuse stale stored UA.
- Read-only independent review found and regression tests reproduced three important cases: empty/Unfiled folder scope, falsey malformed proxies, and filesystem probes on the event loop. All are fixed. The shared download precheck also runs in a worker, preserving .xanty behavior.
- Closed submitting dialogs no longer reopen on a late response. UI/docs distinguish excluded account credential stores from secrets that may be embedded in explicitly selected free text and URLs.
- Source snapshot audit excludes local data and generated TXT files. No deferred review findings remain. Release publication and remote build verification follow implementation checks.

## Local verification — 2026-12-01

- Python: 432 tests, OK, 3 platform/runtime skips. Final run used a task-specific TEMP/TMP directory on D because C temporarily ran out of space during an earlier run; no user files were removed.
- JavaScript: 101 tests, all passing; legacy profile UI checks, syntax validation and compileall pass.
- Real Chromium with synthetic loopback fixtures: dark/Russian, light/English and dark/Ukrainian; 150/all, 50/folder, checklist/count, cancellation, results, overflow and console checks pass.
- Independent review findings resolved with regression tests; source-only audit: 477 files, private data excluded. Real import inside an installed AdsPower application was not run; format contract follows the official documentation.
