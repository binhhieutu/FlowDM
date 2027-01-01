# FlowDM compact light workspace implementation plan

**Status:** Superseded by the user-approved desktop style in docs/DESIGN.md. The first navy-sidebar/side-inspector prototype was rejected. The approved desktop style was implemented as 0.15.0; see 2026-10-27-desktop-ui-implementation.md and docs/VERIFICATION_V15.md.

Current design checklist:

- [x] User approved the desktop window style and colored file-type icons.
- [x] Complete 23 frames covering all existing renderer dialogs and relevant library states.
- [x] Review images and layout; export 23 PNGs, a gallery and a verified 23-page PDF.
- [x] Arrange the approved-style Pen frames in a four-column grid below earlier alternatives.
- [x] Save an independent 23-frame layer recovery snapshot through Pen MCP.
- [x] Resolve and recheck review findings for scheduling, duplicate controls, shared destinations, queue deletion and bulk selection.
- [x] Verify native Pen save to docs/flowdm-redesign.pen: user saved on 2026-10-27; file metadata updated and Pen MCP confirmed all 23 design frames.
- [x] Implement the approved desktop style in the 0.15.0 implementation pass; Windows and WSL2 verified.

The remaining original plan is historical and does not authorize the rejected layout.

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Track completion below.

**Goal:** Apply the user's selected light workspace, navy sidebar and contextual inspector, with an editable Pen source.

**Architecture:** Keep the Electron renderer, download engine and narrow preload API. Group the existing library and inspector into a responsive workspace. Preserve IDs and accessible action labels; add only presentation and clear empty-result feedback.

**Tech Stack:** Existing vanilla HTML/CSS/JS, Electron and Playwright. No dependencies or remote assets.

**Spec:** docs/DESIGN.md, proposed interface redesign; user selected the recommended direction on 2026-10-26.

## Global constraints

- Existing runtime capabilities, security boundaries, session-only credentials and CSP remain authoritative.
- Preserve existing palette and local system fonts; Pen uses Inter/JetBrains Mono as canvas-only stand-ins because its renderer does not accept Segoe UI/Consolas.
- Support the existing 880 × 620 minimum window. Wide windows use a 300 px inspector; narrower windows stack it below the list.
- Keep all existing transfer actions available, including queue movement and browser credential rebinding.

## Review focus

- Long Vietnamese filenames, error messages and destination paths wrap or truncate without hiding actions.
- Active-list updates must not destroy keyboard focus on the selected row.
- Empty library, state-filter-empty and search-empty explain different situations without suggesting all existing tasks disappeared.
- Long media/settings dialogs scroll with keyboard-accessible submit/close controls at minimum height.
- Readability includes muted text, disabled states, sidebar utilities and reduced-motion settings.

### Task 1: Editable reference

- [x] Connect the user's Pen file and create the populated library/inspector and add-media reference.
- [ ] Complete empty-library and settings references; inspect/export the finished canvas.

### Task 2: Renderer layout and styles

Files: src/ui/index.html, src/ui/style.css (or one focused local redesign stylesheet), src/ui/app.js only for necessary semantic state/focus fixes.

- [ ] Add meaningful failing Electron checks for filter-empty feedback, keyboard row selection/focus preservation and responsive inspector placement.
- [ ] Reuse library/details IDs inside a responsive workspace; relocate settings into sidebar utilities; retain real counters and status values.
- [ ] Apply the approved design, keeping uncommon actions reachable and responsive instead of hiding them.
- [ ] Run targeted checks to green, including add dialog/media selection and real download pause/resume/restart.

### Task 3: Verification and handoff

Files: tests/e2e/redesign.test.cjs, docs/DESIGN.md and this checklist; screenshots under docs/evidence/ui-redesign or local test artifacts.

- [ ] Review changes for correctness, focus, security boundaries and action reachability; resolve actionable findings.
- [ ] Capture populated, empty, add-dialog and settings UI at 1440 × 900, 1220 × 820 and 880 × 620 as applicable.
- [ ] Run relevant existing tests and renderer coverage; document exact outcomes and platform limits.
- [ ] Update the design status and hand off the editable Pen plus verified runtime screenshots. Do not publish a new release as part of this visual task.
