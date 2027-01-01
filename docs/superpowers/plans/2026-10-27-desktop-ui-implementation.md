# Approved desktop UI implementation

**Goal:** Implement all 23 approved design frames and retain existing downloader functionality.
**Spec:** docs/DESIGN.md approved desktop section; docs/evidence/ui-desktop-design/manifest.json; saved docs/flowdm-redesign.pen.
**Architecture:** Native Electron window/menu, local vanilla renderer, static SVG icons, compact transfer table and bottom inspector. Keep the download engine, validated IPC and session credential rules. No dependencies or hosted assets.
**Execution:** superpowers:executing-plans, inline implementation with TDD and one final independent review.

Ruling: continue in the current checkout because it holds the approved saved design and earlier uncommitted renderer prototype. Preserve these files and replace only the superseded presentation; do not reset the checkout.
Ruling: keep uncommon per-task controls in an accessible disclosure menu. Common per-row icon actions remain available alongside selection commands; update regression interactions where a control intentionally moves into that menu.

## Checklist

- [x] RED: native-menu, file-type, desktop layout, settings/tab and action-selection tests fail against the old prototype.
- [x] Implement native menus/shortcuts and the local icon/type system.
- [x] Implement dense transfer rows, selection toolbar, queue tree, bottom inspector and contextual actions.
- [x] Implement all add/media/playlist/FTP, queue, batch/grabber, browser, settings and auxiliary dialog presentation.
- [x] Preserve empty/search/error/clipboard/power states and all async/focus guards.
- [x] GREEN: targeted renderer, real HTTP restart/resume, HLS/DASH, settings, queue and batch workflows.
- [x] Complete relevant full E2E and >=80% coverage checks; record skips and any external limitations.
- [x] Build/run packaged Windows smoke; verify native Linux via existing WSL2 where available. macOS requires its own host and remains untested here.
- [x] Independent review, fix material findings, inspect runtime screenshots at 1440×900, 1220×820 and 880×620.
- [x] Update design/verification documents and checklist with actual results. No release or push in this request.

## File boundaries

- src/desktop/menu.cjs: native menu template and fixed renderer commands.
- src/main.cjs, src/preload.cjs: install menu and deliver commands, retaining sender checks.
- src/ui/file-types.js: shared pure file type classification/static icon metadata.
- src/ui/desktop-ui.js: shell/dialog tabs/selection commands and accessible icon helpers.
- src/ui/index.html, workspace.css, app.js: approved desktop layout and existing task behavior.
- src/ui/queue-ui.js, settings-ui.js, browser-ui.js, batch-ui.js: focused integration only.
- tests/core/desktop-ui.test.cjs, tests/e2e/desktop-shell.test.cjs, existing E2E: behavioral and real-transfer regression proof.

## Review focus

- Never operate on a filtered-out selection; selection commands disable when no visible task is selected.
- Retain focus/menu state during progress refresh without stealing focus from dialogs.
- Native SVG icon clicks must disable the containing button, not event.target.
- Settings tabs retain unsaved values and reveal a hidden invalid field before focusing it.
- All external strings use textContent; CSP/sandbox/credential lifetimes remain unchanged.

## Completion evidence

Completed locally as 0.15.0. See [verification](../../VERIFICATION_V15.md), [runtime gallery](../../evidence/ui-v15/index.html) and [machine-readable results](../../evidence/ui-v15/verification.json). macOS remains untested without a host.
