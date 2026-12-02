# Profile cookie TXT export implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement this task inline. Steps use checkbox syntax for tracking.

**Goal:** Add per-profile TXT downloads and clipboard copying for pasting cookies into AdsPower.

**Architecture:** Reuse the existing all-site cookie API and the clipboard helper. TXT contains the same JSON array as the existing JSON export, which AdsPower supports. Keep bulk profile settings export separate.

**Tech Stack:** Existing Python API and vanilla JavaScript UI; Node test runner.

**Spec:** User request: additional cookie export for each profile, in TXT, suitable for copy/paste into ADS.

## Global constraints

- Start from latest main; preserve unrelated local edits and profile data.
- Export only the requested profile, including all sites and HttpOnly cookies.
- Retain JSON downloads and imports; report empty data and clipboard failures.
- Publish through the existing verified Windows release workflow with release notes.

## Review focus

- Open and closed profiles must use the existing all-site API.
- Unicode values and cookie attributes survive TXT and clipboard export.
- Separate profiles never share cached cookies.
- Imports refresh the data subsequently downloaded or copied.
- Clipboard denial must use the existing desktop fallback or show a cookie-specific error.

### Task 1: Cookie TXT and clipboard actions

**Files:** `xgenius/web/static/profile-tools.js`, `app.js`, `i18n.js`, `tests/cookies_export_ui.test.js`, `.github/workflows/release.yml`, current release notes.

**Interfaces:** `ProfileTools.exportCookies(username)` uses `GET /api/accounts/{username}/tools/cookies`; existing `ProfileTools.cookies(username)` gains TXT and copy buttons.

- [x] Add behavioral tests for downloads, profile isolation, clipboard success/failure, empty data, import refresh and JSON compatibility; verify new feature tests fail.
- [x] Implement the actions and translations; include the new tests in CI.
- [x] Run the Python suite, all Node tests, JS syntax and compile checks; review the complete diff.
- [ ] Publish from latest main and verify the release workflow and asset checksums.

## Execution record

- Created an isolated managed worktree from main at `9150817`.
- Initial system Python lacked dependencies; use the project's existing `.venv` interpreter for the full suite.
- Implementation and publication are authorized by the user request and project instructions.

- Verification: Python 432 tests passed (3 platform/environment skips); Node 111 tests passed; profile UI behavior, JavaScript syntax and Python compile checks passed.
- Source publication audit checked 479 allowlisted source files and excluded private workspace data.
- Review: clarified the cookies export label; rejected restricting exports to settings because that contradicts the explicit cookie transfer request.
- Review fixes: block exports during import, invalidate data after successful POST before refresh, and preserve API errors for unreadable empty snapshots. New tests failed before fixes and passed afterward.
