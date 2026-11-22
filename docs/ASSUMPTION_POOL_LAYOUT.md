# Assumption Pool workspace refinement — 2026-11-22

This follows the frontend QA pass. The current visual identity, review semantics,
API contracts and navigation views are preserved.

## Layout changes

- A shared compact header contains the view title, repository, analysis mode,
  review history and New Review. Scope-warning indicators stay visible. The
  ingestion-only mode explicitly says that analysis has not run.
- Context opens a keyboard-accessible dialog with branch, full revision, scope,
  file count, model/request provenance, demo explanations, snapshot notices and
  extended metrics. Existing metric shortcuts still filter the queue. These
  details are portaled outside the page layout, so opening them does not change
  review-pane allocation or reset the queue/selection.
- One wrapping toolbar replaces the permanent summary, filter and queue bands.
  It retains search, status/impact/category filters, sorting, result counts,
  comparison and reset controls. On mobile, search and comparison remain visible;
  Filters opens the status/impact/category/sort controls in a dialog.
- The review shell uses the available dynamic viewport height. Flex layout
  allocates the space remaining below the header and toolbar; there are no fixed
  header-height subtractions. The list and evidence content scroll independently.
  Navigation and human-decision actions sit outside the evidence scroller on
  desktop and mobile. Comparison uses bounded content scrolling as well.
- The divider supports dragging, Left/Right, Home/End and double-click reset.
  The preferred list width is saved locally. CSS reserves a minimum pane width
  and the mobile view hides the divider and shows one pane at a time.

## Verification

- Frontend: **90 tests passed**, including existing review workflows, long titles,
  extensive evidence, source previews, decisions and AA theme contrast.
- New regressions cover context/selection preservation, header consolidation,
  warning access, metric shortcuts, mobile filter/sort behavior, divider pointer
  capture, keyboard limits, preference restoration and invalid preferences.
- CSSOM checks cover 320, 375, 768, 1024, 1440 and 1920 CSS-pixel widths, plus
  720/512 CSS pixels corresponding to 200% zoom on 1440/1024-wide windows. They
  check viewport allocation, shrink constraints and bounded scrolling.
- TypeScript and Vite production build passed.
- Backend workflow, review-integrity and graph tests: **31 passed**. An existing
  Starlette/httpx deprecation warning remains.
- `git diff --check` passed. No dependencies were added; no commit or push made.

## Limits and tradeoffs

The browser tool again reported **“The browser access host is unavailable.”**
No rendered screenshots or real device/browser-zoom validation were possible.
The responsive checks inspect CSS rules and component behavior, not rendered
geometry; no measured pixel or percentage workspace gain is claimed.

Mobile filters and secondary metadata each require opening their disclosure.
Long repository names use a compact header preview with their full value in
Context. Very short viewports may need page scrolling to retain the sensible
minimum review height; controls are not clipped to force a fit.
