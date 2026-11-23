# Global graph routing refinement - 2026-11-23

## Assessment and decision

The overview previously arranged nodes in fixed type blocks. Its cubic edge paths
used one gutter per source column, did not consider intervening cards, and shared
the same central attachment point. Parallel and reciprocal records could have
identical paths. Type grouping alone therefore obscured the actual connections.
Relationship labels also required selection, and arrow markers shrank with Fit.

The implementation keeps the existing DOM/SVG renderer and dependencies. A force
simulation would add movement and would not itself solve obstacle avoidance or
port ambiguity. A general external graph engine would introduce a new dependency
and configuration surface. The selected approach is deterministic directed
layering, cycle-aware positioning, component packing and orthogonal corridor
routing, implemented as a pure overview layout. The focused layout is retained.

## Geometry and reading direction

- Iterative strongly connected component detection handles cycles without
  recursion limits. The condensed DAG uses left-to-right ranks. Four bounded
  barycentric ordering sweeps reduce opposing connections. Wide citation/source
  layers are packed into balanced bands instead of one tall column. Cyclic blocks
  use compact grids; their return links preserve the original source and target.
- Disconnected components are packed separately. Isolated records remain visible
  and receive an explicit group heading. A self relationship is not classified as
  an unconnected record. These headings describe persisted connectivity only.
- Connections use distinct attachment ports ordered by destination. Vertical
  tracks stay in column gutters and long horizontal spans stay in row corridors,
  outside all node cards. Interval coloring reuses a track only for disjoint
  spans. Parallel, reciprocal and self links remain separate records and paths.
  Each route has at most six points; all geometry is included in Fit bounds.
- Hollow source circles and filled target arrowheads identify direction before
  selection. The last segment always approaches the target from the correct
  side. Shared SVG markers compensate for zoom down to a bounded distant scale;
  line strokes do not scale away. No edge is reversed to simplify the drawing.
- Normal zoom shows a collision-checked subset of relationship labels. Labels
  never determine whether a path is drawn. Selected labels displace conflicting
  default labels. At distant zoom labels and secondary card details are reduced;
  every matching persisted path remains drawn and keyboard accessible.
- Hovering or focusing a link presents its full source, target, relationship kind,
  provenance and verification status without selecting a node or opening the
  inspector. Native SVG titles provide the same endpoint information. Keyboard
  focus reveals readable detail and remains on the same accessible control when
  semantic zoom changes label visibility.

## Preserved semantics and workflows

Observed syntax/citation attachments and explicit human events remain solid;
semantic hypotheses remain dashed and LLM proposals dotted. Green authorization
styling applies only to a persisted AUTHORIZED_BY edge with human_confirmed
verification. A controlled-experiment correspondence remains a hypothesis. Source
and target refer to the stored relationship, not inferred causation. Crossings are
not graph junctions, approval or evidence of behavioral correctness.

Search, display filters, scope boundaries, query policy, inspector, source
inspection, mode switching, pan/zoom, Fit/Reset/Focus and remembered cameras and
selections retain their existing contracts. Filtered views reuse snapshot geometry
instead of rearranging nodes or changing scope. Focus on an overview relationship
now frames its route and endpoint cards. No backend implementation or persisted
data changes are required.

## Efficiency and tradeoffs

Layout is cached per graph response and runs independently of pan, zoom, hover,
selection, panel toggles and display filtering. SCC analysis and graph indexing
are linear; bounded ordering and interval sorts add O(N log N + E log E) work.
Label collision checks use a spatial hash. There is no force simulation, path
search per pointer movement, new graph library, or extra rendered path per edge.
Markers are shared, and the preview is one lightweight overlay.

The algorithm minimizes avoidable ambiguity rather than claiming a crossing-free
embedding for every graph. Dense non-planar graphs can still have perpendicular
crossings. Extra corridor width/height buys distinct tracks, and very long chains
or high-degree histories still require zoom, search and focused exploration.
Whole-graph Fit necessarily makes long text small; readable labels are progressively
disclosed without hiding connections. The DOM/SVG renderer remains unvirtualized.

## Verification and rendered QA

Final checks: `npm.cmd test` passed **132 tests across 13 files**;
`.venv/Scripts/python.exe -m pytest backend/tests -q` passed **153 tests**;
`npm.cmd run build` and `git diff --check` passed. The existing Starlette/httpx
test-client deprecation warning remains. No dependencies were added.

Regression coverage includes source/target attachment direction, axis-aligned
routes outside every node card, distinct parallel/reciprocal/self paths, no
overlapping collinear segments in a cyclic fixture, collision-free default labels,
directed ordering, balanced fan-in, input-order determinism, unchanged input data,
1,200 nodes/3,600 edges and an iterative 1,600-node chain. Component tests cover
default labels before selection, endpoint preview without selection/camera change,
semantic styles, zoom-aware markers and retained keyboard focus. Existing workflow,
scope, camera, inspector, filtering and accessibility tests are retained.

Rendered screenshots were inspected through native Chrome on the local preview
(the browser connector host itself remained unavailable). Checks used the saved
demo with 42 nodes and 34 relationships, including an existing human approval:

- Maximized desktop window, approximately 1536 x 864 pixels, at Fit and readable
  detail zoom. Routes, source circles, arrowheads, return links, default labels,
  connected/unconnected grouping and keyboard endpoint preview were inspected.
- Actual Chrome 200% zoom. The toolbar switched to its responsive layout, and the
  graph-controls dialog retained readable fields and a visible close action.
  Keyboard Tab reached Done and scrolled it into view.
- A restored approximately 831-pixel-wide window at 200% zoom exercised a mobile
  width of roughly 415 CSS pixels. Search, mode buttons, counters, zoom/Fit and
  inspector/filter controls remained separated. The short window required page
  scrolling to retain the workspace's minimum canvas height.

Browser zoom was restored to 100% after QA. No review
decisions or backend records were changed for QA. Real-device touch gestures,
mobile browser rendering, exhaustive repository datasets and browser frame-rate
benchmarks were not tested. Large-graph tests measure geometry/contracts rather
than claiming browser performance at unrestricted scale. No commit or push was made.
