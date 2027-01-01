# FlowDM design

Build a new desktop download manager from the reconstructed feature specification at `../IDM/analysis/RECONSTRUCTION_SPEC.md`. Own source and visual identity; no IDM code or assets copied.

Electron plus a dependency-free Node.js HTTP/HTTPS engine was selected over Rust/Tauri (additional native toolchains and GUI test setup) and Python/Qt (extra runtime/packaging ecosystem). One desktop interface on Windows, Linux and macOS; native verification is reported separately per OS. Initial scope is a dependable daily-use downloader, not full IDM parity.

## Behavior

Add HTTP/HTTPS URLs, choose destination/name, 1–8 connections, queue up to three jobs, pause/resume/cancel/retry, persisted history and restart recovery, schedule at an explicit instant, per-download speed limit, final SHA-256. Never overwrite an existing file. Reject unsafe filenames, credential URLs, invalid input and non-HTTP schemes. Local URLs are intentionally allowed for LAN downloads and fixture tests. Never execute downloaded content automatically. HTTPS redirects may not downgrade to HTTP.

Range responses require exact Content-Range and representation validation. Servers ignoring Range fall back to a fresh single stream. Resume across sessions is allowed only after trustworthy validators; otherwise restart safely. Write temporary segment data, flush before journal checkpoints, then publish a complete file without overwrite. Stored URLs may contain signed queries (needed for resume); explain this in documentation; credentials/headers are session-only. Renderer loads local assets with CSP, sandbox, no Node, narrow validated IPC. No web administration endpoint.

## Modules and interface

`src/core/download-manager.cjs` exports DownloadManager; constructor `{dataDir,downloadDir,maxConcurrent}`; methods `init`, `add(input)`, `list`, `pause(id)`, `resume(id)`, `cancel(id)`, `remove(id)`, `close`; `change` event. Input `{url,filename?,directory?,connections?,headers?,startAt?,speedLimit?}`. Tasks expose `{id,url,filename,path,status,totalBytes,downloadedBytes,speed,error,connections,segments,createdAt}`; statuses queued/downloading/paused/completed/failed/canceled. Asynchronous mutations. Never expose mutable internal task references.

`src/main.cjs` handles OS lifecycle, single instance, directory selection and IPC. `src/preload.cjs` exposes only named operations. `src/ui/` renders Vietnamese interface with no framework or remote resources. `src/bridge/` provides framed Native Messaging and authenticated local socket handoff; optional MV3 context menu extension. Browser interception cancels the original download only after the application acknowledges the handoff. Extension and host installation remains an explicit user action.

## Visual direction

Compact workstation UI: deep blue navigation #16324f, mist workspace #f3f6fa, white rows #ffffff, teal activity #087f8c, slate text #24374b, amber error #aa5a10. Segoe UI/system sans for controls and monospaced transfer numbers. Signature: real per-connection progress strips beneath the selected transfer. Sidebar filters, compact toolbar, file rows, bottom detail panel; empty state explains adding a link. Accessible labels, keyboard focus, responsive layout; no marketing dashboard or fake statistics.

## Validation

Tests before engine/protocol implementation. Fixture server asserts exact bytes/SHA-256 for segmented, ignored Range, interrupted, changed-validator, redirect, retry, missing length and malformed responses. Queue, persistence, scheduler and cancellation invariants tested. Unit/integration coverage threshold >=80%. Electron E2E adds a real local download, pauses/resumes, restarts and verifies file bytes, errors and persistence. Package Windows executable and run packaged smoke; build Linux artifact where supported. Supply CI matrix for native Windows/Linux/macOS checks but do not claim those ran without evidence. No publishing or signing credentials.

Known later scope: FTP, advanced site grabber, DRM-free HLS/DASH assembly, authenticated proxy profiles and automatic browser interception are not advertised as implemented until independently tested.

## Approved desktop style and full-screen design — 2026-10-26

The user approved the desktop window style with file-type icons, then requested every screen in that style. This supersedes the earlier navy-sidebar and spacious inspector proposals below. Implemented locally in 0.15.0 on 2026-10-27. See [runtime gallery](evidence/ui-v15/index.html), [implementation checklist](superpowers/plans/2026-10-27-desktop-ui-implementation.md) and [verification](VERIFICATION_V15.md).

Use a compact desktop window: operating-system title bar, small application menu, a flat command bar, a light navigation tree, a multi-column transfer table and a low tabbed inspector. Primary commands apply to the selected transfer. Keep uncommon transfer actions, queue movement and credential rebinding reachable through contextual actions when implementing. The preview uses a Windows frame; native frame controls should follow the host OS in the actual app.

Design tokens: paper `#ffffff`, chrome `#f4f4f6`, navigation `#f7f7f9`, dividers `#dde1e6`, text `#26313e`, secondary text `#657181`, selected row `#e0eafb`, action blue `#3266c6`. Use local system fonts at implementation time; Pen uses Inter. Rows are about 32 px, control text 12 px and supporting text 11 px. Retain explicit focus, disabled, selected and error states; do not use color as the only status signal.

File types have recognizable symbols as well as colors: video, audio, image, PDF, Word, Excel, PowerPoint, archives, ISO, installers, JSON/code and a generic fallback. Reuse the same type mapping in the table, selection dialogs and batch preview.

Review package: [all screens](evidence/ui-desktop-design/index.html), [23-page PDF](evidence/ui-desktop-design/flowdm-ui-design.pdf), and [screen inventory](evidence/ui-desktop-design/manifest.json). Pen canvas: `docs/flowdm-redesign.pen`. The current canvas has 23 approved-style frames in a four-column grid, below the earlier exploratory concepts. Native Pen save was verified on 2026-10-27 after the user saved: the file grew to 1,743,461 bytes and Pen MCP confirmed all 23 approved-style frames. PNG and PDF exports are independently saved. A complete [layer recovery snapshot](evidence/ui-desktop-design/canvas-recovery.json) was read through Pen MCP and saved separately, so the 23 frames and variables can be restored through the MCP if the editor session or native file needs recovery. This JSON is a recovery source, not a native encrypted `.pen` file.

Screen coverage: component/icon kit; populated library; direct download; HLS/DASH/YouTube format selection; playlist selection; FTP/FTPS addition; queue and recurring schedule; bulk import; bounded Site Grabber; browser setup; four settings sections; source refresh; FTP credential rebinding; manual update; completion action countdown; duplicate warning; empty library; search without results; failed-link recovery; clipboard suggestion.

Interaction and scope constraints:

- A dialog has a clear primary action and cancel/close action. At smaller heights the content scrolls while close and submit remain reachable. Dense tables retain readable file names and essential state columns.
- Browser authentication, clipboard reading, proxy changes and post-download scanning remain explicit choices. Credentials are session-only; signed URL query values are masked in suggestions.
- Video format and subtitle choices reflect the inspected source. Do not invent quality options, DRM support or an automatic signed updater. Preserve existing ACK-before-cancel browser handoff.
- Source refresh and live connection changes preserve committed progress according to the existing engine contracts. A credential rebind does not silently resume a task.
- General, category, scanning and proxy settings are separate views of the existing settings model. Dialogs/tabs/menus now present these existing controls without adding engine capabilities.

Verification: exported 23 PNGs and visually reviewed every screen, with layout bounds checks. The component kit reports only subpixel bounds differences; review uses a 1 px tolerance. A compact PDF was reopened, all 23 pages rendered successfully, page dimensions matched the manifest, and representative rendered PDF pages were inspected. The offline gallery loaded all 23 images with no page errors or horizontal overflow at the checked desktop viewport. A separate read-only reviewer identified missing schedule/duplicate/subtitle-limit controls in the video form, the shared Site Grabber destination, the disabled queue-delete action and multi-selection commands. These were added, re-exported and rechecked with no remaining material findings in that scope. The rejected prototype was replaced by the approved compact layout. Runtime verification is recorded separately in VERIFICATION_V15.md.

## Earlier proposed interface redesign — 2026-10-26 (superseded)

Status: proposal awaiting visual-direction selection and a working Pen canvas. This section does not change the implemented behavior or supersede feature verification reports. The original behavior and later-scope paragraphs above describe the initial design; use the current verification reports for shipped capabilities.

Recommended direction: a compact, light desktop workspace with navy navigation, teal primary actions and a contextual transfer inspector. Alternatives offered for selection are a fully dark workspace or a denser list-first layout. None has been approved yet.

### Layout and hierarchy

- At wide desktop sizes, use three regions: 200 px navigation, a flexible transfer list, and a 300 px inspector for the selected task. Keep a comfortable minimum width for file names and progress. Below 1280 px, place the inspector beneath the list; verify the actual 880 × 620 minimum window without horizontal page scrolling.
- Make “Thêm liên kết” the primary header action. Keep batch import and browser connection as clearly labelled secondary actions. Place settings with the navigation utilities, retaining the existing accessible name and element ID.
- Use one transfer summary strip for real aggregate speed and queue status. Keep queue selection and queue operations together, then search and bulk pause/resume on a separate, quieter list toolbar.
- Rows show filename/source, textual state, progress, transferred/total size and speed. Keep the most relevant action visible, with destructive actions visually separated. Do not hide existing actions behind an unimplemented menu.
- The inspector shows the selected filename/state, real connection progress strips, destination, connection controls and SHA-256. Long paths and hashes wrap. Failures include the existing actionable error, never a status conveyed by color alone.
- Empty, no-search-results, active, paused, completed and needs-attention states must remain distinct. Preview data in Pen is explicitly illustrative; runtime counters and telemetry remain real.

### Visual system

Retain the established semantic palette: navy navigation `#16324f`, mist workspace `#f3f6fa`, white surfaces `#ffffff`, teal activity/action `#087f8c`, slate foreground `#24374b`, and amber attention `#aa5a10`. Validate each actual foreground/background pair, including muted text and sidebar utilities; a palette name alone does not establish contrast.

Use Segoe UI/system sans for Vietnamese labels and headings, and the platform monospace stack for transfer numbers. Body/control text should generally be 13–14 px, secondary information at least 12 px, headings 22–26 px. Use a consistent 4 px spacing rhythm, restrained 8–10 px surface corners, clear dividers and visible keyboard focus. No hosted fonts, remote assets or new dependencies are needed.

### Dialogs and supporting flows

For adding a download, lead with the URL and type/format inspection, followed by destination/name. Group queue, connection count, speed limit and schedule under clearly labelled options; preserve the media/playlist and session credential flows. Keep validation next to the relevant fields and ensure a visible submit action at 620 px window height with scrollable content.

For settings, retain the existing category, scanner, session proxy and clipboard/duplicate sections with clearer headings and spacing. Browser setup and batch preview retain explicit user actions and honest connection/selection states. Do not advertise unsupported capabilities, imply credentials persist, or change interception behavior through a visual redesign.

### UI UX Pro Max evidence

Local query: `desktop download manager`, mode `--design-system --json`, project `FlowDM`. The catalog fell back to General: Minimalism & Swiss Style, SaaS colors, Geometric Modern typography and Hero + Features + CTA. Match confidence is low for product-specific layout; this is not evidence for a download-manager navigation model.

Accepted constraints: clear type hierarchy, low-cost visual effects, keyboard access, visible focus, reduced-motion support and text contrast of at least 4.5:1 for ordinary text. These map to the existing local CSS and semantic controls. Rejected: marketing hero/CTA sections, unrelated blue/orange palette and hosted Outfit/Work Sans font imports, because they conflict with the established workstation design and local-only renderer. Stack implication: implement in existing vanilla HTML/CSS/JS with the current preload/IPC and CSP boundaries.

### Implementation acceptance checks

1. Save an editable Pen artifact covering the populated library/inspector, empty library, add-media flow and representative settings. Inspect the actual canvas for clipped Vietnamese labels, overlap and inconsistent spacing before implementation.
2. Review the selected visual direction before changing renderer layout. Preserve existing element IDs, accessible labels, task actions and IPC contracts unless a specific interaction change is designed and tested.
3. Verify keyboard traversal, focus visibility, dialog Escape/close behavior, long filenames/URLs/paths, error states, and layouts at 1440 × 900, 1220 × 820 and 880 × 620. Reduced motion must not hide state changes.
4. Run relevant Electron end-to-end flows for adding a download, selecting details, changing connections, pausing/resuming and reopening the app, plus dialog/media-selection coverage. Capture screenshots of real runtime states; report platform coverage separately.
5. Pen access is currently blocked: both its skill reader and app-state tool report that a file must be open in the editor. The native window is on Dashboard; remote input/capture could not create a verified canvas. No `.pen` deliverable or redesigned runtime has been created yet.
