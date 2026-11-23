# Traceability graph workspace — 2026-11-22

This applies the Assumption Pool's functionality-first layout to provenance
exploration. The visual palette, routes, graph data, API contracts and research
semantics are preserved. No dependencies were added.

## Workspace and controls

- The graph joins the existing viewport-height workspace shell. A compact
  wrapping toolbar replaces the separate assumption, count and zoom bands.
  The canvas fills the remaining height without the old 550px cap or the impact
  panel beneath it. A compact legend keeps observed/human-event versus
  hypothesized relationships visible.
- The inspector starts collapsed. Selecting a node/relationship opens Details.
  It can be closed and resized by dragging or keyboard; its preferred width is
  saved locally and CSS caps its share of the workspace to protect canvas space.
- Details, Impact and Notes are accessible tabs with arrow/Home/End navigation.
  Impact retains propagation depth/reach, potential promotions and clarification;
  Notes retains warnings, revision, query policy and canvas instructions. Long
  details/evidence scroll inside the inspector while tabs and close stay available.
- Mobile uses an inspector dialog, leaving the canvas mounted underneath.
  Assumption, counts, zoom, Fit and inspector access stay in a compact toolbar;
  More graph controls exposes relationship filters, reset and focus. The dialog
  uses one content scroller and the existing focus trap/return behavior.

## Exploration behavior

- Fit frames visible content; Reset restores a 100% view; Focus brings the
  selection into readable view. Wheel/trackpad or background drag pans. Ctrl+wheel
  zooms around the pointer; buttons and +/− zoom around the viewport center.
  Browser Ctrl/Command keyboard zoom shortcuts are not intercepted.
- Canvas arrow keys pan. Node arrow keys move focus spatially; Enter inspects.
  Off-screen keyboard targets are revealed without scrolling the surrounding page.
- Snapshot positions and relationship-label lanes are computed once per graph
  response. Filtering, pan/zoom and panel toggles reuse them. The existing
  collision-free gutters are retained and labels expose full relationship names.
- Panel resizing/toggling does not automatically refit or reset the camera.
  Assumption switches keep the camera and restore remembered selections. Existing
  selections survive proposed-link policy changes. Hidden selections retain their
  inspector provenance and receive an explicit canvas-filter notice.
- Graph and propagation requests are reused within the current analysis/policy
  context. Failed requests can be retried; stale asynchronous traversals cannot
  overwrite a different selection. Closing the inspector retains valid query
  results.

## Research semantics

The relationship-kind control is a **canvas display filter only**. It does not
change propagation/traversal results. Including LLM-proposed links remains an
explicit policy opt-in, passed through the existing API argument. These links
remain hypotheses, not verified relationships. Candidate confidence stays
uncalibrated, human authorization stays distinct from correctness, and impact
depth/reach remains graph-derived potential. Exact source ranges and relationship
evidence are retained.

## Verification

- Frontend: **106 tests passed** across 11 files, including existing review,
  source, decision, graph and AA theme-contrast regressions.
- New checks cover anchored zoom and fit math, keyboard reveal, background drag,
  camera preservation on resize, explicit reset/focus, panel toggles/resizing,
  inspector tabs/focus, mobile dialogs, display-filter semantics, cached assumption
  switching, selection retention across policy changes and layout reuse.
- CSSOM constraints cover desktop/mobile widths and 200%-zoom-equivalent widths.
  Pointer/viewport tests use mocked geometry, not rendered browser measurements.
- Backend workflow, review integrity, graph and controlled-graph tests:
  **36 passed**. An existing Starlette/httpx deprecation warning remains.
- TypeScript and Vite production build passed; `git diff --check` passed.
- No commit or push was made.

## Limits and tradeoffs

The browser tool reported **“The browser access host is unavailable.”** No
screenshots, rendered pixel/layout inspection, real-device gestures or actual
200% browser-zoom validation are claimed.

Fit is an overview and can make labels small on large graphs; Focus and the
inspector provide readable detail. Zoom is bounded to 0.1–200%. Mobile supports
drag panning and explicit zoom controls rather than a custom pinch gesture.
Opening/resizing the desktop inspector preserves the camera; Focus can be used
if the narrower canvas obscures the selection. Very short viewports may require
page scrolling to retain the minimum useful canvas height.

The subsequent [Global graph overview](GLOBAL_GRAPH_OVERVIEW.md) adds an explicit
Overview mode and scoped completeness checks while retaining this focused workflow.
