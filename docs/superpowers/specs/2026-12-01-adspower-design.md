# Export profiles to AdsPower

Implement the requested local TXT export in the existing Python/aiohttp and WebView UI. Reuse AccountManager snapshots, browser_workspace.read_tabs, proxy_service.parse_proxy, JobManager, the existing folder picker and job reports. Preserve all source profiles and existing .xanty transfers.

## Approaches
Use the documented bulk TXT template: key=value lines and exactly 36 asterisks between profiles. An AdsPower API integration would require a running destination and additional configuration; a custom archive would not satisfy the requested import format. TXT is the selected implementation based on the user's explicit specification.

## Format and scope
Reference: https://help.adspower.com/docs/Bulk-Create (checked 2026-12-01). Supported output keys: name, remark, tab, proxytype, proxy, proxyurl, ua, resolution. proxytype is always required; omitted proxy settings produce noproxy. Names have a 100-character limit; tab permits at most 10 comma-separated URLs. No invented escaping or fields. Reject ambiguous control characters, normalize multiline notes with a reported warning, and encode commas in URLs. Invalid required proxy data fails the affected row instead of silently exporting direct access.

Language, timezone, groups, tags, browser policies, extensions, session restoration behavior and X login are unsupported by this TXT template and are disclosed. Source window dimensions map to resolution with an explicit explanation that window size and fingerprint screen size differ. Use stored UA for explicit/legacy settings and the existing offline XAnty generator for automatic or missing UA. Read binary version resources once, without launching Chromium; report an unavailable UA.

No cookie databases, portable_session export, passwords, authentication tokens or browser files are read or copied. No authorization migration is available through this settings exporter: users sign in again in AdsPower or use official supported migration separately. Notes, URLs and proxy credentials are user-selected data and may be sensitive; explain this in the dialog. No network export requests or payload logging.

## UI and operation
Provide bulk, row-context and always-available actions. A themed translated dialog offers selected/all/folder scopes, editable profile checklist, selected count, parameter checkboxes and destination folder. Run file work in a thread through JobManager. Publish a unique UTF-8 TXT atomically without overwrite; cancellation before publication removes temporary output and reports zero exported profiles. Completed jobs show success/error counts, warnings, path, download and open-containing-folder action. A job cancellation accepted after publication cannot relabel an existing file as cancelled.

## Validation and delivery
Regression tests cover single/150/selected/folder profiles, missing notes/proxy, closed profiles, Cyrillic, malformed input and line injection, IPv6 and proxy schemes, cancellation and no partial files, UTF-8 and exact official keys/separator. Run existing Python and JavaScript suites. Update docs, changelog and source version; publish through the existing main-branch GitHub Actions release workflow and verify release assets and checksums. Work on current origin/main in isolation; preserve unrelated local edits.
