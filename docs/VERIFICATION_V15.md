# FlowDM 0.15.0 — approved desktop UI

Date: 2026-10-27 (Asia/Saigon). This is a local implementation/build; no GitHub push or release was made in this task.

## Delivered behavior

Implemented the approved 23-frame desktop design: native OS window/menu and shortcuts, compact transfer table, colored icons for file types, selection toolbar, queue navigation, per-task contextual actions, bottom inspector tabs and local desktop dialogs. Settings have four sections; bulk import and Site Grabber share preview, destination and queue controls.

Retained direct HTTP/HTTPS, HLS/DASH/YouTube and FTP/FTPS flows; quality/audio/subtitle/playlist choices; scheduling and duplicate consent; live connections; restart/resume and source refresh; browser capture and credential rebinding; queues, recurring schedules, completion actions, scanner and session proxy settings. Query values in the inspector are masked. Common row actions remain directly available; uncommon actions and queue movement are under the row's “…” menu.

Renderer permissions, CSP, sandbox, context isolation, validated IPC and fixed manual-update URL remain in place. External strings use textContent; file icons use static local SVG geometry. No dependencies or remote UI resources were added.

## Verification

| Check | Result |
| --- | --- |
| Unit/integration group | 491 total; 485 passed, 0 failed, 6 platform skips on Windows |
| Full source E2E suite | 44 total; 33 passed, 0 failed, 11 conditional skips |
| Latest shell/media selection checks | 8 passed, 0 failed, 3 optional public-source skips |
| Packaged Windows shell, HTTP resume and scan recovery | 9 passed, 0 failed |
| Packaged Windows wider HTTP/HLS/DASH/settings/FTP run | 15 passed, 0 failed, 1 optional YouTube skip; supplemented below |
| Final Windows portable launcher | Actual 2 MiB HTTP pause/close/relaunch/resume, exact bytes/SHA and bundled media tools passed through dedicated CDP smoke |
| Public YouTube, packaged Windows | Actual public 19-second video downloaded with 4 connections; H.264 video/AAC audio; full FFmpeg decode passed |
| Firefox, packaged Windows | Real private-profile authenticated HTTP/HLS capture, pause/restart/rebind/resume, native messaging and host-down fallback passed; registration restored |
| Native Linux source in WSL2 | Shell and actual DASH selection: 8 passed, 0 failed, 3 public-source skips |
| Native Linux package in WSL2 | All 6 native groups passed: integrity, 15 platform checks, sandbox, HTTP restart/resume, HLS/DASH restart/resume and real Chromium capture |
| Visual checks | Actual packaged screenshots at 1440×900, 1220×820 and 880×620, plus dialogs, settings, errors and file types |
| Review | Independent full review and final delta review: no actionable findings remaining |

Final measured coverage: **94.21% lines/statements, 85.39% branches, 89.13% functions**. New desktop shell: 95.83% lines, 80% branches, 100% functions. File-type module: 100% in the measured categories. Coverage includes real Electron renderer execution.

The HTTP pause fixture now gates final completion until the resume phase, retaining exact checkpoint/replay/byte assertions without relying on GUI timing. The public YouTube test accepts an explicitly supplied expected fixture duration; the original 10-minute default expectation remains when no override is provided.

During implementation, regression tests found popup overlap and a missing visible post-scan status; both were corrected. Tests that use source refresh, credential rebind, queue movement and settings sections now open their new contextual menu or tab before acting, rather than bypassing the UI. Footer Cancel/Close uses the original close handlers, including session-password cleanup. Visual review also corrected inherited empty-state icon margins.

## Evidence and limits

- [Actual app screenshots](evidence/ui-v15/index.html) and [capture scope](evidence/ui-v15/screenshots.json).
- [Machine-readable verification](evidence/ui-v15/verification.json).
- [Linux native summary](evidence/ui-v15/linux-native-summary.json).
- [Approved design references](evidence/ui-desktop-design/index.html).

Screenshot captures use actual HTTP transfers, actual DASH inspection and real task models. Playlist presentation uses controlled IPC catalog metadata specifically to exercise its UI; it is not evidence of a public playlist download. Completion-action tests use a fake power adapter and wait past the real countdown deadline; the owner's machine is never shut down. Clipboard tests replace reads inside the isolated test app, not the owner's clipboard contents.

The default full E2E invocation skips opt-in public HTTP/YouTube/playlist cases, Firefox without its configured driver, native-platform checks without their explicit environment, and old-binary upgrade cases without an old executable. Firefox and one real public YouTube download were run separately on the packaged Windows app. Public playlist, public captions and every YouTube resume/source-refresh variant were not rerun in this UI task. Existing native fixture coverage still exercises HLS/DASH live resizing, restart recovery and exact fragment reuse.

**macOS has not been runtime-tested: no Mac host is available.** Linux evidence is real ELF execution and GUI/browser work inside WSL2; it is not a separate physical Linux host or ARM64 test. Native frames follow each OS; the approved reference uses Windows chrome.

## Local artifacts

- `dist/FlowDM 0.15.0.exe` — Windows x64 portable build with the existing bundled media tools.
- `dist/flowdm-0.15.0.tar.gz` — Linux x64 archive; external media tools follow the existing Linux setup.

The final CSS-only empty-state margin fix was rebuilt into both archives; Windows screenshots, dedicated portable smoke, Linux shell 7/7 and all six native Linux groups passed again. Direct Playwright launch cannot instrument the NSIS wrapper because it does not forward the loader; the existing dedicated portable smoke verifies the real wrapper instead.

Exact sizes, hashes and final delivery checks are recorded in `evidence/ui-v15/verification.json`. The existing public-binary distribution/license gate is unchanged; local builds are supplied for this user's use and verification.
