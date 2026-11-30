# Global graph overview assessment and implementation

> **2026-11-29 grouped overview.** The overview now opens **Grouped**: one box per
> source file (stacked card, record count), with assumptions, human decisions and
> verification results always drawn individually. Citation (Evidence) snippets are
> hidden by default and can be shown from graph controls. Containment inside a
> collapsed file is not drawn, and links between the same two boxes are bundled
> into one line labelled with the kind and count. A bundle is drawn with its least
> certain member's style (any LLM proposal makes it dotted, any hypothesis
> dashed), so grouping never makes a link look more certain. Clicking a file or a
> bundle expands the files involved; selecting a record inside a collapsed file
> expands it. **All records** restores the exact, complete view described below,
> citations included, with unchanged layout caching. Grouping is display-only: it
> is computed in `frontend/src/lib/graph-aggregate.ts` and never persisted, sent to
> the backend or used by traversal. On a static review of `pallets/itsdangerous`
> (525 nodes, 248 links, 29 files) grouping draws 29 boxes instead of 525.

The subsequent [2026-11-23 routing refinement](GRAPH_READABILITY.md) replaces the
overview's fixed type grid and single-label rendering with directed layering,
obstacle-free corridor routing and progressive relationship detail. The original
scope and research-semantics assessment below remains applicable.

## Decision and utility

Implement Overview as a second mode of the existing Traceability Graph, with a
Global graph overview shortcut in the navigation rail. There is no separate graph
store, API contract, route or inferred repository graph.

The existing focused view intentionally shows one candidate's provenance paths
and excludes Evidence nodes and SUPPORTS attachments. It is not a complete view of
the saved provenance structure. An offline audit of the current deterministic demo
found 41 persisted nodes and 32 edges, versus 5 nodes and 4 edges for the first
candidate's focused canvas. Overview exposes citation attachments, disconnected
artifacts and structures, candidate relationships, human decision history and
recorded controlled verification together. This supports finding gaps and
discovering records without switching among candidates. It does not replace
candidate review or provide a global causal impact score.

## Data and scope

- `GET /api/analyses/{id}/graph` already returns the complete validated, persisted
  graph for the selected review and revision. Overview uses exactly those records.
  No other reviews, unselected files, external repositories or synthetic edges are
  included. The snapshot's ingested scope is the boundary of this overview.
- All nine node kinds are supported: Requirement, Assumption,
  SpecificationElement, CodeArtifact, TestArtifact, DocumentationArtifact,
  Evidence, HumanDecision and VerificationResult. Isolated nodes are retained.
- Every persisted relationship kind is included by default, including SUPPORTS,
  AUTHORIZED_BY and LLM proposals. Observed/human-event links are solid, semantic
  hypotheses dashed, and LLM proposals dotted. Selection exposes the exact
  provenance, verification status, rule, explanation, confidence and evidence.
- An observed citation attachment is not semantic proof. Controlled execution is
  a recorded experiment on fixed fixtures; its curated correspondence to a
  candidate remains a hypothesis. Neither connectivity nor a verification result
  grants human authorization. Latest explicit approval and append-only decisions
  retain their existing backend meanings.
- Display filters are independent of query policy. Overview includes proposals
  on the canvas by default; the separately labeled query checkbox still defaults
  off. The existing upstream/downstream traversal bounds and rules are unchanged
  (default depth 12, maximum depth 20, maximum 500 nodes; SUPPORTS and AUTHORIZED_BY
  do not become dependency traversal edges). Impact remains candidate-specific.

## Interaction and scaling

- The existing viewport workspace, collapsible/resizable inspector, source
  preview, Details/Impact/Notes tabs, Fit/Reset/Focus, pan, anchored zoom and
  keyboard controls are reused. Focused remains the default for Trace provenance.
- Mode switches retain independent cameras, selections and display filters.
  Panels and filtering do not implicitly reset framing. Direct candidate IDs and
  incident candidate associations offer Focused provenance actions. For indirect
  artifacts, existing upstream/downstream queries let the user select a candidate
  and enter its focused view; mere transitive connectivity is not labeled ownership.
- Type groups use compact grids, sorted by source path and label. The layout is
  deterministic and reused during pan, zoom, filtering, mode changes and inspector
  resizing. Relationship lane allocation replaces repeated scans/sorts with a
  single sorted pass. Overall layout cost is O(N log N + E log E), with linear
  storage, for the fixed set of node kinds.
- Overview uses compact routes and shows only the selected relationship label,
  avoiding one permanent vertical lane and DOM label per relationship. Every real
  edge still renders and is keyboard inspectable. Each node also has an expandable
  incident-relationship list with full-size controls, including relationships
  outside the active display filter. Incident edges are emphasized on selection.
- Below 55% zoom, card text is suppressed; full accessible names and inspector
  content remain available. Search and Fit isolate readable detail without
  pruning records. Zoom supports 0.1%-200%; non-scaling strokes retain legibility.
  Keyboard focus brings compact items to readable scale. Group headings follow
  matching content so Fit after searching does not include an empty group origin.
- Search matches node labels, source paths, types and stored metadata. Type,
  relationship-kind and certainty filters are explicit display filters; an edge
  remains visible only when both endpoints match. Counters distinguish displayed
  from persisted records, and filters have an explicit reset.
- No force simulation, automatic aggregation, new dependency or renderer migration
  is introduced. Default ingestion is bounded (30 files, configurable to 100;
  extracted structures capped at 60 per file and 400 per snapshot), but citation
  nodes, decision history and verification attachments mean total graph size is
  not strictly capped. All nodes and paths are still DOM/SVG objects. Dense or
  much larger histories may require future viewport virtualization or explicitly
  disclosed group collapse; unrestricted scale or frame-rate guarantees are not
  claimed. Parallel paths can still overlap; keyboard and incident-list access
  preserve inspection of each record.

## Validation

Final checks on 2026-11-22: `npm.cmd test` passed 123 tests across 12 files;
`.venv/Scripts/python.exe -m pytest backend/tests -q` passed 153 tests;
`npm.cmd run build` passed TypeScript and Vite production compilation.
The existing Starlette/httpx test-client deprecation warning remains.

Targeted checks cover exact default completeness, isolated nodes, citations,
proposals, decision/verification semantics, display filters, direct candidate
association, API scope isolation, sidebar/mode synchronization, independent camera
and selection restoration, empty filtered views, mobile inspection, nested Escape
handling, source evidence, keyboard edge access and layout/request reuse.

A synthetic layout test covers 1,200 nodes and 3,600 relationships, deterministic
ordering, complete position/route maps and compact height without per-edge label
lanes. This is a layout regression check, not a browser performance benchmark.
CSSOM checks cover desktop/tablet/mobile and 200%-zoom-equivalent widths. Geometry
in interaction tests is mocked; theme contrast checks retain the existing AA
thresholds.

The browser inspection tool reported that the browser access host is unavailable.
No rendered screenshots, actual browser zoom, real-device gestures, pixel-layout
validation or browser frame-rate measurements were possible. These remain manual
QA limitations. No backend implementation, dependency or persisted data change was
required. No commit or push was made.
