# Frontend QA and refinement — 2026-11-22

The recent redesign remains the baseline. This pass fixes layout constraints,
interaction state, focus handling and provenance inspection. No routes, API
payloads, backend implementation, dependencies or research semantics changed.
No commits or pushes were made.

## Audit and fixes

| Surface | Defect or friction found in the source audit | Refinement |
| --- | --- | --- |
| Navigation | Expanded mobile rail covered content, remained open after selecting a view, and lacked outside-click/Escape dismissal. Short viewports could cut off controls. | Added a dismissible scrim, background inertness, focus return, automatic closing after navigation and vertical rail scrolling. |
| Assumption queue and filters | Unbroken titles, branch names, paths and narrow controls could exceed their containers. | Added intrinsic shrink constraints and text wrapping; native controls use readable mobile text sizes. Existing search, sorting, filtering and two-item comparison remain intact. |
| Inspector and review actions | Actions shared the evidence scroller. On mobile, an ancestor with hidden overflow interfered with viewport sticky positioning. Sticky controls could cover focused evidence. | Desktop evidence now scrolls between navigation and a separate action footer. Mobile uses the existing sticky footer without the overflow trap, with safe-area padding. |
| Review context | Returning to the pool discarded the mobile inspector state. Returning from provenance could select an unrelated candidate when the old queue filter excluded the graph selection. Back-to-list removed the focused control. | Preserved inspector state and compatible filters; cleared excluding filters only when necessary. Added inspector focus and selected-row focus return. |
| Source explorer and previews | `scrollIntoView` could move the source pane, dialog and underlying page together. Graph source links dropped the end of a citation range. | Limited automatic scrolling to the source pane and forwarded complete graph citation ranges. Wide code stays in the source scroll region. |
| Shared dialogs | Close controls scrolled out of reach with long form content; closing appeared available during a save. | Separated the persistent header from the scrolling body, retained initial form focus and focus trapping, and visibly disabled closing while saving. Focus restoration avoids scrolling the page. |
| New-review form | Long selected analysis-method labels clipped on narrow screens. Benchmark loading lacked a clear state/retry, and source-specific errors could persist after switching sources. | Used short method labels with complete adjacent explanations; added disabled/loading scenario state and retry; cleared stale errors and invalid scenario selections. |
| Provenance graph | Relationship controls overlapped nodes and other controls. An outstanding node traversal could populate the relationship inspector after selection changed. Empty query results lacked a clear message. | Reserved label gutters and collision-free lanes, invalidated stale queries on edge selection, added an empty message and distinct keyboard focus. |
| Activity and empty/error states | Audited snapshot selection, decision provenance, activity-to-finding navigation, unconfigured analyses, missing sources, backend failure, loading and failed submissions. | Preserved existing recovery and draft retention; added activity and empty-snapshot regressions. There are no separate tab components in this baseline. |

## Verification actually performed

- `npm.cmd test`: **82 tests passed** across eight files, including 29 AA
  theme-contrast checks. Added regressions cover mobile dismissal/focus,
  long unbroken titles, 30 extensive evidence references, expanded metadata,
  dialog keyboard behavior, source-only scrolling, stale graph results,
  scenario retry, activity navigation and empty snapshots.
- CSSOM constraint checks cover widths **320, 375, 768, 1024, 1440 and
  1920 CSS pixels**, plus **720 and 512 CSS pixels** corresponding to
  1440/1024 windows at 200% zoom. These inspect stylesheet reflow rules;
  they do not render boxes or actually zoom a browser.
- Graph geometry tests check label/node separation, parallel and same-column
  relationships, canvas bounds and stable placement when API ordering changes.
- `npm.cmd run build`: TypeScript and Vite production build passed.
- Targeted backend tests for workflow, review integrity and graph behavior:
  **31 passed**. One existing Starlette/httpx deprecation warning remains.
- `git diff --check` passed.

## Verification limits and tradeoffs

The browser tool reported **“The browser access host is unavailable.”** No browser
screenshots were captured and no rendered desktop, tablet, mobile or browser-zoom
validation is claimed. Component tests use jsdom; source-scroll tests use mocked
geometry. Native dropdown popup placement, visual stacking, pixel alignment,
actual horizontal page overflow and mobile keyboard behavior still need a real
browser/device check.

The provenance canvas is wider because relationship controls now have dedicated
space. Horizontal scrolling remains inside that canvas and the source viewer;
the surrounding layouts use wrapping and shrinkable tracks. The neutral palette,
compact rail and split-pane workflow are preserved. Human approval remains
authorization for one snapshot, separate from verified correctness or observation.
