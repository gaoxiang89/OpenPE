# OpenPE architecture and subsystem boundaries

[assets/architecture.drawio](../assets/architecture.drawio) is the architecture source. This document maps its implemented modules to ownership, trust, storage and execution paths.

The separate [architecture vision](../assets/vision.drawio) retains the original Page-2 concept and an adapted future direction. Its dashed goals do not define current capabilities; [assets/README.md](../assets/README.md) explains the two sheets.

OpenPE is an Electron desktop application with a Next.js/React renderer and authenticated loopback Express service. Packaged Express runs in Electron's main process. SPICE, Pulsim, Layout Thermal, PE Layout Skill, Layout Parasitics, EMC Analysis, Power Integrity, RF Layout Review, DDR Layout Review and RF Matching are bundled in the application with independent lifecycle gates. Each feature owns its directory under `plugins/`; installed local JavaScript packages extend the shared catalog through the bounded QuickJS runtime.

[Core](CORE.md) owns transactions; [API](API.md) owns executable schemas/transports; [Format](FORMAT.md) owns native content; [Design](../DESIGN.md) owns visual interaction. [Development](DEVELOPMENT.md) covers setup and [AGENTS](../AGENTS.md) defines engineering/check requirements. The [documentation index](README.md) routes feature workflows to their owning contracts.

## Architecture layers

```mermaid
flowchart TB
    Human[Human] <--> GUI[GUI: app / components]
    GUI --> Context[Context Management: context]
    GUI -->|Explicit attachments| Agent
    GUI <-->|Selected PDF bytes and extracted text| AttachmentWorker[Local PDF text worker]
    GUI --> Drawing["Schematic and Layout · SVG and deferred WebGPU batches"]
    GUI -->|Bundled Home thumbnails| Preview[Native root sheet in lazy catalog data]
    GUI --> Assembly["Deferred WebGPU · Assembly, library and STEP previews"]
    Assembly <-->|Private geometry and material data| StudioWorkers["Board, component mesh and Render workers"]
    Context --> Agent[Agent: restricted provider adapters]
    Agent <--> API[Uniform API: api]
    GUI <--> API
    API --> Core[Core: ProjectCore]
    Core --> Domain[Pure domain models / geometry: lib]
    Domain --> Validation[Editor and snapshot validators · shared PCB records]
    GUI <-->|Board and native rule context| CopperWorker[Saved copper display and preview Workers]
    CopperWorker --> Domain
    GUI -->|Calculation ports| Core
    Core <-->|Checked fill and read-only DRC inputs| PCBWorkers[Dedicated renderer Workers]
    PCBWorkers <-->|One independent numeric clip| ZoneWorker[Optional copper zone Worker]
    ZoneWorker --> Domain
    PCBWorkers --> Domain
    GUI -->|Fixed local asset| Compiler[PCB WebAssembly compiler worker]
    Compiler -->|Compiled module| Geometry[Rust geometry · private instance per realm]
    Domain -->|Contacts, routing clearance and pours| Geometry
    API --> Plugin[Plugin: SPICE / Pulsim / Layout Thermal / PCB guidance]
    API --> Parasitics[Plugin: Layout Parasitics]
    API --> EMC[Plugin: EMC Analysis · intent / geometric review / reports]
    API --> PI[Plugin: Power Integrity · DC solve Worker]
    API --> ReviewPlugins[Plugins: RF / DDR geometric review and RF matching · scoped queries]
    PI -->|Accepted PCB read| Core
    PI -->|Read-only copper graph| Parasitics
    API --> Ports[Host adapters: files / Git / libraries / CAD preparation]
    Plugin --> Ports
    PI -->|Read completed SPICE inputs| Ports
    Parasitics -->|Read PCB / append R/L block| Core
    Ports --> Host[Electron / authenticated service]
    GUI -->|CAD preview HTTP| Host
    GUI -->|Recovery IPC / HTTP| Host
```

Arrows describe calls/responsibility, not processes. Core events and validated reads return through the shared host. Local GUI previews commit through the same transaction owner; the catalog advertises supported automation, not every pointer or camera movement.

Workbench navigates the sheet tree from the accepted native file set. Core
prepares both files for sheet commands through `lib/kicad-project.ts`, which
projects repeated sheets by instance path and writes each drawing once.
`lib/schematic-sheet-extract.ts` partitions the selection and checks connectivity.
`lib/schematic-hierarchy.ts` projects the native interface
geometry used by the canvas and wire tools.
`lib/schematic-connectivity.ts` compiles sheet-local contacts and cross-sheet
links for PCB synchronization, ERC, KiCad XML, hierarchical SPICE and
schematic highlighting. Native PCB paths use the
project-wide symbol index from `lib/kicad-project.ts`.

The mounted Schematic visualization requests [net and tag highlights](../DESIGN.md#schematic-canvas)
from `lib/schematic-net-highlight.ts` on demand. It observes wire contacts
and logical links during that same compilation. It shares name priority and
generated pin names with PCB sync and isolates conflicting references as in ERC.
The inspector splits each wire at contacts and visits physical neighbors before
following labels, shared pins or sheet ports. For each net shared by distinct
tagged components it traces the tree back from tagged pins to the first one.
Only physical spans receive paint. Their fractional positions follow the
displayed wires during movement. Both drawing backends use these spans.
The inspector reports a warning above 150,000 wire contacts or when connectivity
cannot be compiled. Component tags remain visible without wire paths.
Workbench holds hidden schematic connections against the current sheet set.
Drawing, picking and wire targeting use the same excluded object IDs.
Only the base layer preferences reach saved appearance.

| Layer               | Implementation                                                                              | Boundary                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| GUI                 | `app/`, `components/`; DesktopWorkspace/Workbench                                           | Presentation, gestures, Source text history and retained editors and Git window |
| Context Management  | `context/agent-*-context.ts`, `context/agent-presentation.ts`                               | Bounded observed data/capture; no document mutations                            |
| Agent               | Chat, provider catalog, `server/agents.mjs` and restricted adapters                         | Origin-bound process/stream/tool adaptation and reviews                         |
| Uniform API         | `api/capabilities.ts`, `api/capability-schema.ts`, `api/utf8-byte-limit.ts`                 | Schemas, UTF-8 byte accounting, discovery, dispatch, cancellation and events     |
| Core                | `core/project-core.ts`, command registrations, pure `lib/` domain code                      | Immutable accepted document, drafts, revisions and whole-project undo           |
| Plugin              | `plugins/<name>/` manifests, pure domains, renderer contributions and bounded host adapters | Built-in features, isolated local JS extensions, lifecycle and analysis         |
| Host infrastructure | `electron/`, `server/` and named `lib/*-capabilities.ts` ports                              | Grants, persistence, native dialogs, verified resources and process I/O         |

### Core abstraction levels

The API, domain and GUI share UTF-8 sizing. ASCII uses its code-unit count.
Other text uses a reusable 64 KiB buffer and encodes complete code points.
Limit checks can stop as soon as the result is certain. Each caller retains
its own budget and encoding rules, including byte-preserving Latin-1 files.

Capability `owner` distinguishes Core, host, plugin and API; `level` classifies Core design command abstraction independently of review/mutation policy.

| Level     | Implemented use                                                |
| --------- | -------------------------------------------------------------- |
| Object    | Direct component, field, track, zone and CAD-object edits      |
| Operation | Composed connectivity, routing, transforms and project editing |
| Task      | No registered task-level design automation                     |

Queries/infrastructure/view controls need no Core level. Metadata grants no permissions. [API](API.md) defines the exact catalog.

### Supported artifacts

`components/ComponentDrawingEditor.tsx` and `components/useComponentStepDrawing.tsx`
own local symbol, footprint and 3D model drafts. They invoke the same Core commands
as Agents and share `lib/component-model-edit.ts` for draft transformations. Pure
`lib/symbol-drawing.ts` and `lib/footprint-drawing.ts` prepare native embedded
definitions; Core owns assignment changes and the one accepted undo transaction.
The drawing editor gets catalog details from the shared library chooser through
existing capabilities, then converts supported geometry to a local draft.
Linked symbol imports prepare the footprint and model references for the same
Core transaction. The Model view gets exact meshes through the existing library
or project preview route and keeps authored solids in local draft state.
`useModelCadTools` shares drawing, profile and feature operations across
Assembly and Model. `component-cad.ts` maps local drawing IDs to geometry
and poses. `component-cad-view.ts` places the common sketch and prepared
mesh scenes in the STEP frame. `ModelViewControls` and
`model-surface-measurement.ts` share view presets and visible-surface picking.
Assembly commits project CAD commands. Model accepts a prepared feature into
the drawing and submits its bodies only when publishing the model.
Drawings use the existing native design formats. The desktop
component drawing route accepts bounded local solids validated by the generated
`lib/component-step.ts` service bundle, which imports the generated Model CAD
validator. The analytical kernel generates STEP
and the host tessellates and caches the verified bytes. The shared library
capability assigns the prepared resource through Core. Project-level Model CAD
can [represent a footprint](LAYOUT.md#model-resolution-and-alignment) by UUID.
Core validates the link against the PCB. The Assembly viewport and ARC share
the committed links. The renderer gains no file or process authority.

Sketch corner fillet/chamfer and Boolean extrusion use pure `lib/model-cad-sketch.ts` through `modelCad.sketch.extrude`, compiling original corner indices to analytical vertical-edge treatment before the shared prepared-shape gate; analytic operands persist as bounded solid recipes. Dedicated local-hole fields are unsupported. The host reads/writes bounded native KiCad projects and publishes design exchange and manufacturing files through the export adapters. Source edits supporting text and displays local PDFs through grant-bound host adapters. Recovery, Git history and SPICE/thermal records remain private stores; snapshots are internal adapters, never public design formats. PE Layout Skill supplies bundled guidance. Transient SPICE and steady PCB thermal execution remain distinct from whole-assembly 3D simulation.

## Repository management

`lib/kicad-pcb.ts` projects supported native KiCad 10 records for Core admission
and host Save. Both paths share the native parser and preserve unchanged files.
Layout renders the validated layer geometry, saved contours and retained
artwork without changing native project data.
[Native format](FORMAT.md) owns the accepted records and Save behavior.

Core protects imported copper whose native generators or curved connectivity
the editor cannot recompute. Native Source can update the validated records
explicitly. Layout and export use the accepted native arcs and saved contours.
[Imported routing](LAYOUT.md#imported-routing) owns the operation bounds.

| Location                          | Responsibility                                                            | Main contract                                         |
| --------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------- |
| `api/`                            | Framework-independent Uniform API                                         | [API](API.md), [Core](CORE.md)                        |
| `context/`                        | Agent observations and presentation capture                               | [Core](CORE.md)                                       |
| `core/`                           | Immutable document owner/commands                                         | [Core](CORE.md)                                       |
| `app/`, `components/`, `public/`  | Renderer, shared controls and product assets                              | [Design](../DESIGN.md)                                |
| `lib/`                            | Domain/geometry/format and explicitly named host adapters                 | [Format](FORMAT.md), [Layout](LAYOUT.md)              |
| `plugins/`                        | Independent feature packages, shared manifest/scopes and local JS runtime | [Plugins](PLUGINS.md)                                 |
| `server/`, `electron/`            | Service/native/providers/plugins/solvers/persistence                      | [API](API.md) and feature contracts                   |
| `examples/` | Nine Example projects and two default Recent pins                  | [Examples](EXAMPLES.md), [Format](FORMAT.md)          |
| `resources/`                      | Shared catalog, pinned sources/assets and host resources                  | [Examples](EXAMPLES.md), [Libraries](LIBRARIES.md)    |
| `tests/`, `scripts/`              | Regressions, generators and opt-in integrations                           | [Engineering](../AGENTS.md#verification-and-delivery) |
| `rust/pcb-geometry/`              | Import-free WebAssembly for PCB contacts and copper calculations         | [Layout](LAYOUT.md#examples-and-verification)         |
| `assets/`, `docs/`, root Markdown | Architecture source, subsystem/design/setup contracts                     | This map                                              |
| `references/`                     | Research snapshots; never imported runtime styling                        | [Reference boundaries](../references/README.md)       |

`npm run check:architecture` checks imports/re-exports and transitive runtime dependencies, including generated modules. It rejects Node and Electron imports throughout `lib/`, Node/service/native imports in the renderer, UI/I/O reachable from Core, reverse implementation dependencies from API, Context mutations and host imports of live renderer/engine code. Plugin `domain/`, `renderer/`, `host/` and `electron/` sources retain the corresponding domain, GUI, service and native import rules. Hosts may import the shared pure manifest/catalog modules; plugin code never grants host authority. Explicit exceptions document concrete ownership reasons. It runs before typecheck/tests/build.

Changes identify their layer, update the owning contract and regenerate formats from TypeScript. Update the diagram when ownership, execution or artifacts change. Import checks establish module boundaries, not electrical correctness or runtime security.

## Process and trust boundaries

The Workbench starts a fixed compiler worker once per renderer. In production
the service permits WebAssembly compilation only for a worker request to
`/pcb-geometry-worker.js`. It keeps the document CSP unchanged. The worker
fetches only `/pcb-geometry.wasm` from the same origin, rejects redirects and
host imports, and receives no project input. The renderer shares compiled
code with the copper preview and transaction workers through structured
cloning. Each realm owns separate, bounded scratch buffers. The kernel
receives numbers only and has no access to documents, grants, I/O or undo.
The synchronous TypeScript geometry remains available during startup, after
initialization failure and in hosts without a compiler worker. Calculation
errors still reject the affected preview or transaction.

- Electron starts the service and owns native dialogs, resource roots and live opaque project grants. It establishes application data under `OpenPE`, or the explicit `OPENPE_DATA_DIR` override, before applying the native OpenPE name. Former-brand directories and contracts have no migration or fallback.
- The renderer is static-exported in packaged builds, or uses the local Next.js dev server. It imports no Node APIs; Electron keeps context isolation/sandboxing. Layout calculates gesture copper paths in a renderer Worker using pure shared fill geometry; this worker has no host, native file or document authority.
- `window.openpe` is a narrow preload bridge. Native calls verify the originating main frame and resolve grants. Host filesystem destinations and grant IDs never enter projects or recovery; native model paths and portable relative references remain valid design metadata. The library chooser opens its two fixed attribution homepages in the system browser through a trusted main-frame action. [Electron bridge](API.md#electron-bridge) owns the selectors.
- The centered SPICE chooser uses the plugin renderer and authenticated host routes for live TI product-page metadata and selected archive inspection. The SPICE host reuses the pinned model store, bounded in-memory ZIP reading and the shared declaration scanner. Staged library bytes become native sidecars through the existing Save writer. The renderer applies the declaration through ordinary Properties preparation.
- `plugins/spice-simulation/electron/spice-model-picker.cjs` opens a single native SPICE file picker for a live project grant, including an unsaved project. The current library may supply a bounded display-only dialog location. Explicit local selection returns its path and bounded declaration metadata, with frame/grant and regular-file checks; it creates no general renderer file-read or solver authority. The same module automatically inspects project-relative libraries through a private bounded directory observation and the shared declaration scanner. The scanner hides helper dependencies and uses generated exact-hash public-entry metadata from canonical TI/reference records for pinned vendor libraries; absolute external references require native selection. This read returns metadata only and leaves Core, undo and native bytes unchanged. Properties applies the selected binding through Core. External references stay external through Save, recovery and history.
- Workbench Chat reads user-selected browser File objects through `components/readAgentFiles.ts`. The renderer decodes images and text. `server/agent-pdf.mjs` isolates PDF text extraction from catalog and reviewed document selection, using the existing PDF worker with cancellation on disconnect and shutdown. [Chat attachments](API.md#chat-attachments) defines the payloads and limits. No file grants or automatic context reads are involved.
- Express binds loopback and validates hosts/origins/request bounds. Renderer APIs/SSE/tool results require process authentication. The separate Agent bridge uses a scoped turn token; one-time result tokens also bind request/run/session/origin.
- `server/datasheets.mjs` owns read-only pinned PDF page access through `/api/datasheets/page`. It verifies original bundled PDFs or fixed vendor downloads and retains two verified buffers in memory. `server/datasheet-worker.mjs` parses or rasterizes the requested page. Workbench binds live reads to the validated controller and rejects stale results. `context/agent-prompt-context.ts` derives the reference identity or reviewed parameter excerpt from the validated submission. [Datasheets](DATASHEETS.md#submission-and-on-demand-context) owns access and bounds.
- `server/component-models.mjs` owns approved immutable local STEP bytes, bounded online package adoption, project-grant model reads and Save/Save as sidecars. Electron component-model selection grants file access only through its native picker. The preview route resolves a validated PCB instance or downloaded project footprint and model index through a project location or the approved STEP cache. PCB instances also support exact portable assets from `server/example-footprints.mjs`. All share the bounded STEP worker pool. `lib/library-package.ts` shares preparation across GUI/Agent placement. Pure `lib/library-project-assets.ts` prepares the native package files and library table for the same Core transaction as the placement. Shared component Properties commits native PCB model records through Core.
- Provider CLIs and solvers use restricted child-process adapters. Library indexing and STEP conversion use bounded workers. These are implementation mechanisms, not independent plugin processes.
- `server/library-worker.mjs` ranks one KiCad catalog using official entries and pinned example footprints. It derives and retains native count and model metadata for filtering before pagination. `server/example-footprints.mjs` supplies pinned search metadata and verified model bytes on demand.
- The shared STEP worker retains original tessellated geometry and recovers surface colours for four hash-pinned Würth assemblies through `server/step-appearance.mjs`. Library previews, imported component models and the Assembly view consume the same mesh format. [Libraries](LIBRARIES.md#step-access-and-previews) owns the recovery bounds.
- `server/nextpcb-library.mjs` is a read-only host adapter behind the existing authenticated library service. Explicit NextPCB selection searches the HQ Online storefront through `server/hq-catalog.mjs`, resolves manufacturer and order numbers against the NextPCB CAD index, then reads allowlisted native assets; shared validators and generated PCB preparation retain Core document authority. `server/jlcpcb-library.mjs` reads JLCPCB search metadata and resolves exact EasyEDA CAD over fixed HTTPS. The authenticated stream delivers provisional symbol rows as soon as the active filters pass. The NextPCB metadata lookup can overlap the first HQ search for a submitted part number. Verified joins gate native reads. JLCPCB ranks exact codes before drawing checks and keeps storefront searches usable through EasyEDA interruptions. The KiCad worker resolves linked packages and filters ranked native facts. `server/libraries.mjs` combines checked CAD, PDF metadata and requested supplier evidence before releasing filtered rows. Provider cursors remain independent of the number of matches. NextPCB shares pending native reads with previews and caches symbol and footprint details separately. JLCPCB prioritizes waiting previews between serialized CAD reads and overlaps bounded STEP header checks. The host can publish fixed catalog membership and order before optional drawing checks finish. The chooser can then overlap one preceding page of status updates with the current search. Agent results always await completion. Model preview parses meshes on demand. `server/jlcpcb-cad.mjs` converts the supported subset and validates symbol and footprint records independently using the generated project and PCB validators. Both online sources share the authenticated library routes, bounded response reader and Electron system-network adapter on desktop. Provider pages never run in the renderer. [Libraries](LIBRARIES.md#catalog-service-and-chooser) owns access and geometry/model limits.
- The authenticated library service rejects KiCad price requests. `lib/library.ts` defines the permitted sources for online catalogs. The chooser uses JLCPCB assembly prices from `server/jlcpcb-library.mjs` and HQ Online prices for NextPCB. The host resolves bundled symbol identities for explicit datasheet queries. `server/library-prices.mjs` owns LCSC Electronics transport and cross-catalog identity matching. `server/hq-catalog.mjs` checks storefront SKU and tier identities and shares the manufacturer checks in `server/hq-product.mjs` with the separate supply audit. `server/nextpcb-library.mjs` shares the in-memory availability index between checked symbol searches and individual HQ price checks. Desktop requests use the host network adapter. [Libraries](LIBRARIES.md#component-pricing) owns quote matching and retention.
- Chooser and scoped Agent catalog reads use `lib/library-references.ts`. The datasheet reader resolves the bundled KiCad symbol for manufacturer literature and shares the pricing identity resolver for HQ Online and JLCPCB. `server/catalog-pdf-url.mjs` validates PDF references for both search indicators and previews. `server/library-datasheets.mjs` bounds downloads. A shared PDF worker returns raster pages, thumbnails, outline entries and search matches. The chooser also supports explicit original PDF downloads from the same resolver. Agent capability discovery retains the raster-page query. [Libraries](LIBRARIES.md#component-datasheet-preview) owns matching and reader limits.
- All Workbench Agent adapters route scoped tools into the same per-project capability host. The service owns the separate origin-bound user-question bridge in `server/agent-questions.mjs`. Its credentials grant access only to that turn's questions. `server/agent-native-sessions.mjs` owns idle native continuation handles for the service, with adapter-specific runtime proof and fresh per-turn bridges. UI Review and Auto enforce the same provider restrictions and native grants. [Agent tools](API.md#agent-tools) owns the transport and isolation contracts.
- `components/schematic-agent-actions.ts` defines the Schematic canvas menu actions, their bounded inputs and permitted queries. Workbench scopes each request to its sheet and dispatches the chosen command through [Core](CORE.md#agent-transport-and-review).
- `server/plugins.mjs` serves the provider catalogs separately from conversation execution. `server/configured-plugins.mjs` normalizes the read-only Pi list and DeepSeek Harness profile declarations. [Provider discovery and management](PLUGINS.md#provider-discovery-and-management) owns the sources and supported operations.

`server/agent-models.mjs` owns bounded provider model/effort discovery before
inference, including Claude's initialization control exchange and the
DeepSeek, Pi and Antigravity session catalogs. `server/agent-acp.mjs` owns the shared ACP transport. `server/agent-antigravity.mjs` defines the isolated workspace agent and its session MCP server. The ACP and Pi RPC transports retain their live child processes between eligible turns. `server/agent-turn.mjs` binds their helpers to the current turn. The DeepSeek ACP adapter reads the selected
model's native effort choices in an isolated session. The renderer shares those
reads across composers. Native effort values share the generated provider
contract with renderer preferences and chat admission. [API](API.md#chat-requests-and-sse) owns their protocol limits.

Chat owns mounted conversation follow-up queues and `server/agent-input.mjs`
owns the separate run/session/Origin-bound native steering bridge. The Codex
adapter registers same-turn input after initialization; other adapters retain
queued submissions. `components/AgentSettings.tsx` shares behavior settings
across mounted projects; `server/agent-settings.mjs` persists the exact settings
envelope in `agent-settings-v1.json`, separate from workspace recovery, provider
configuration and designs. Its pure validator is generated from
`lib/agent-settings.ts` by the normal atomic format build. Browser development
uses the independent `openpe.agent-settings.v1` local-storage key.

Chat observes question, review and outcome transitions for turns started
in the mounted conversation. DesktopWorkspace coordinates title freshness
and routes notification clicks through existing project/session selection.
`electron/agent-notifications.cjs` owns native delivery and the in-memory
index derived from validated workspace submissions. See the [Electron
bridge](API.md#electron-bridge) for the bounded calls and revocation rules.

`electron/agent-cli-picker.cjs` owns the native CLI picker. The desktop service
keeps per-provider choices in `agent-clis-v1.json` under app data through
`server/agent-cli-settings.mjs`. No project, recovery record, browser preference
or HTTP request supplies a launcher. `server/agent-discovery.mjs` resolves the
same choice for detection, models, both chat modes and provider CLI operations.
[Agent tools](API.md#agent-tools) defines lookup and invalidation.

`tests/agent-follow-ups.test.ts` verifies steering identity/retries/revocation,
native protocol fixtures and settings preservation. The isolated browser check
`node scripts/check-agent-follow-ups-ui.mjs` covers queue order/promotion,
settings, Stop/failure, session isolation, suggestion/action focus, newer focus choices, message editing guards during uncertain steering delivery and IME without a real provider. Queue composition checks exercise trusted pointer Remove/Steer/More/Resume, keyboard events without composition flags, retained draft/caret/reading position and normal actions after composition ends. `node scripts/check-agent-stop-ui.mjs` also checks that keyboard/pointer Stop retains draft text, selection and composer focus. `components/ModelSelect.tsx` owns the window’s in-memory model catalogs and shares one in-flight request and result per Agent. `components/DesktopWorkspace.tsx` starts discovery for the selected available Agent after startup detection and workspace restoration, then invalidates catalogs on successful manual detection. `components/AgentComposer.tsx` uses the same current catalog for the model picker, effort availability and the composer status. `components/DesktopWorkspace.tsx` owns Agent detection for the window. Projects and conversations use its startup result, and Settings can refresh it. The provider browser check switches projects and conversations during delayed detection. The effort browser check covers silent unknown availability, delayed model discovery and retry, blocked submission, saved choices, draft selection and offline Home. `components/AgentComposer.tsx` measures input overflow only while the conversation is visible. Draft expansion changes the CSS cap of the existing textarea. The follow-up browser check verifies selection, session isolation, reading position, narrow and short viewports, and composition and repeated-key guards.

STEP conversion uses bounded reusable OCCT worker threads with fixed tessellation; [STEP access](LIBRARIES.md#step-access-and-previews) owns their reuse, timeout and memory limits. Mesh results are bounded and carry no document authority.

### Browser development previews

In development, `next.config.mjs` rewrites the fixed `/api/browser-preview/*`
routes to one process-local loopback host in `server/browser-previews.mjs`.
The host checks the exact renderer origin and same-origin headers before
issuing a preview token. Token-gated routes provide CAD previews, read-only
library previews and fixed plugin operations. CAD and library previews share
the desktop geometry and STEP parser code through one serial parse queue and
one bounded parser pool. Library IDs and model indices resolve prepared
resources without downloads or cache/project writes. Chooser price checks use
the same host library service and supplier adapters as desktop. Native project grants,
Agent chat and workspace recovery are desktop-only. Packaged builds use the
Electron bridge. [Preview transport](API.md#browser-development-preview-transport)
· [Plugin lifecycle](PLUGINS.md#bundled-workbench-lifecycle)

## Ownership

| State/data                                                                                                     | Owner                                                                                                           |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Accepted native model, Source drafts, revisions, undo and validated simulation design attributes               | ProjectCore                                                                                                     |
| Viewports, selection, CodeMirror history, ordinary-file drafts, local inspector/tool drafts and dirty baseline | Workbench/editor presentation                                                                                   |
| Open-project selection, admission and queued recovery                                                          | DesktopWorkspace                                                                                                |
| Capability discovery/schemas/availability/events                                                               | Per-project capability host                                                                                     |
| Native destinations, grants, Save/export and Git storage                                                       | Electron/service host ports                                                                                     |
| Installed/enabled workbench lifecycle and provider installation receipts                                       | Separate host stores/adapters                                                                                   |
| Solver compilation, private execution derivatives, settings/results/probes                                     | Respective bundled simulation feature                                                                           |
| Reviewed controller datasheets                                                                                 | Host reference adapter; internal resource catalog, outside document state                                       |
| PE Layout Skill workflow/reference loading and turn injection                                                  | Bundled plugin plus host infrastructure                                                                         |
| Layout Parasitics copper R/L extraction and schematic import                                                   | Pure domain prepares the result; the dock and Agent own transient reads and ProjectCore owns accepted imports   |
| EMC geometric checks, intent, manual review and reports                                                        | Pure bundled domain; GUI owns session decisions, downloads and camera/selection, no Core mutation or native I/O |

Simulation participation, model mappings and portable model references remain native data editable through Source/Core commands, undoable and exportable while SPICE is unavailable. Core owns the [simulation tags](CORE.md#component-tags). In Schematic, each enabled plugin exposes a toolbar action and a tab for its tagged components. Pulsim mounts its component settings in Properties and shares a single analysis form with the panel. Plugin removal cannot remove document attributes or portable files. Model selection/execution belongs to SPICE; hash-checked copying/Save portability belongs to host persistence. The native model picker inspects only its explicitly selected bounded file and returns declarations/issues without bodies or include access; pure binding checks validate symbols and model ports. Active model source is Core data, while declaration catalogs remain renderer presentation.

Core owns the Assembly recipes and their read-only `Document.xml` projection.
`lib/assembly-fcstd.ts` and `lib/freecad-features.ts` define the
[native companion](FORMAT.md#model-cad-parameters) and its Part dependencies.
`server/freecad-archive.mjs` and `server/freecad-reader.mjs` bound and decode
a FreeCAD resave. `server/freecad-edges.mjs` resolves local edge numbers in
the saved input topology. `lib/model-cad-boundary.ts` computes the same
geometry constraints as interactive selection. `lib/freecad-model.ts` and
`lib/freecad-placement.ts` map explicit features and placements to the CAD
domain. Only validated numeric recipes reach `server/model-cad-kernel.mjs`.
`server/freecad-shapes-worker.mjs` compares saved and reconstructed BReps
using the packaged WASM reader, with a 45-second worker timeout.

`electron/native-project.cjs` validates the granted companion on Open.
The original archive stays private to the grant or mounted browser
document. The browser development bridge uses the same reader and writer.
The host publishes the placed parts as `.FCStd` with the native set.
`lib/download.ts` groups [supporting files](FORMAT.md) into one ZIP using
the same path validation as the native reader. The browser keeps the main
KiCad files and `.FCStd` accessible as separate downloads.

Assembly and Model share the presentation layer for drawing sketches and previewing local feature and property edits. `components/model-cad-parameters.ts` maps a selected operand to editable local contours, reuses the Sketch extrusion compiler and returns edited geometry through `modelCad.update`. `ModelCadPanel` controls the shared `PropertyTabs` selection to retain the active feature or operand and unaccepted values. The inspector and sketch share local field parsing in `components/model-cad-machining-fields.ts`. Profile edits in Properties rebuild the matching cutters with `updateMachinedSolid` and submit the validated solid through `modelCad.update`. `ModelFeatureWorkspace` keeps the active tool and ruler on the canvas. `SketchDisplayPanel` supplies the 2D Visualization and Selection drawers in Assembly and Model. Reference visibility and snapping belong to the sketch workspace. Grid visibility uses the existing footer preference. `ModelSketchHeader` shows the current tool and workplane. `ModelCadProfileList` binds a drawing contour or a recognized cutter group to one selectable row. `useModelCadTools` presents phase-specific actions and routes direct sketch cuts and batched machining changes through `modelCad.machine`. `ModelCadDraftHistory` scopes the toolbar and keyboard history to the active draft. `useSketchRuler` reads workplane targets and keeps temporary dimensions separate from geometry. The shared workplane in `components/model-cad-sketch-scene.ts` aligns the camera, pointer, grid and `ModelSketchOverlay` with the installed assembly. `ModelExtrusionHandle` adjusts the local depth along the projected axis, using `components/model-cad-extrusion.ts` for section guides and drag math. `components/model-cad-machining-sketch.ts` maps supported sections to and from explicit stock and cutter rows. `lib/model-cad.ts` owns bounded profiles, semantic base-edge catalogues, extrusion/edge-treatment/Boolean recipes, conservative envelopes and canonical geometry keys. `lib/model-cad-selection.ts` owns pure typed selection, geometry eligibility filters and stale-entity pruning; `components/model-cad-boundaries.ts` relates installed surface triangles to their shared curves. `components/model-cad-edges.ts` and `components/model-cad-faces.ts` pick primitive and result topology and dispose temporary highlights. These adapters store no document mutations. Boolean operand roles remain presentation until the existing two-body Core command commits. `core/register-project.ts` wraps human/Agent commands with asynchronous host preflight; `ProjectCore` remains pure and rejects changed advanced geometry without an exact privately retained prepared key. Unchanged geometry permits pose/material edits; Source apply and whole-project replacement use the same gate. Native admission remains structural so imported data is preserved before lazy preview.

`lib/model-cad-machining.ts` compiles dimensions into bounded stock and
cutter Booleans for preview and Core. Drawing dimensions for EMC Flyback
stay in the offline example generator under `scripts/`. The renderer
queues distinct uncached shape requests in `lib/model-cad-preview.ts` to
respect the two concurrent host jobs. Consumers share only the exact shape
key. The last cancellation drops queued work or aborts the active request.

File Export selects an exchange or manufacturing format independently of native Save. `lib/manufacturing-export.ts` dispatches pure exporters for the schematic tree (`lib/schematic-netlist-export.ts`), native PCB outline (`lib/pcb-dxf.ts`), PCB fabrication and assembly, and OpenSCAD (`lib/model-cad-scad.ts`). Full fabrication and standalone stencil/drill archives share layer and drill generation. `server/manufacturing-format.mjs` is the generated host facade and shares the project validator. `electron/native-export.cjs` validates requests, protects open sources and linked destinations, and writes one compiled file after a format-specific picker. Browser downloads use the same compiler. Source application remains a Core transaction. [Design exchange](FORMAT.md#design-exchange) · [Manufacturing export](FORMAT.md#manufacturing-export)

Drawing PNG export uses the mounted renderer's capture callback for both the
canvas menu and the scoped Agent command. `components/useDrawingImageExport.ts`
binds it to the originating project and live drawing, then invokes the existing
Electron picker through the native image port. [Drawing export](LAYOUT.md#annotations-and-png-export)
owns capture and native output bounds.

Authenticated `/api/model-cad/preview` passes one validated object to `server/model-cad-kernel.mjs`. Fixed bundled Gmsh/OpenCASCADE construction produces analytical STEP, then the bundled STEP parser returns bounded local meshes. `server/enclosure-step.mjs` reuses the same construction for native STEP export, preserving independent bodies. Retired enclosure extensions are rejected. Preview cancellation/failure stays retryable. Meshes and preparation receipts stay outside native design and recovery. This host geometry service runs independently of simulation plugins. Treatments resolve base edges or local result-curve bounds and lengths to exactly one current OCC curve. Ambiguous or missing edges fail. [Model CAD limits](LAYOUT.md#model-cad)

ERC/DRC are pure, lazy Core queries. Workbench owns severity overrides, the project Rules draft, reports and locate markers. The project-scoped tag provider and the shared `useNetHighlight` hook coordinate [mutually exclusive highlights](../DESIGN.md#properties-visualization-and-selection). Each mounted editor owns its net choice. The tag color editor keeps a separate project draft and submits the shared [tag command](API.md#component-tags) through an existing member. Layout and interactive Assembly send the displayed board and one selected tag and its members to a dedicated [tag connection](LAYOUT.md#tag-connections) worker. Assembly can instead request a single board net. All three editors share the Nets panel. It requests a [net deletion preview](CORE.md#net-deletion) from ProjectCore and submits the reviewed target against the same revision. Layout and Assembly keep local airwire visibility. Opening Assembly Nets uses prepared PCB connectivity when available. For the exact internally owned board, the mounted Assembly view retains up to six successful, warning-free results keyed by the tag ID, ordered membership and color or by the net ID alone. It skips caching keys over 65,536 characters or results over 8,192 combined nets, gaps, paths, steps and vertices of distinct fill polygons. The worker treats each connected saved pour as one junction for both tag and net inspection. The worker then resolves native trace intervals between the selected contacts within each sheet. Layout and Assembly group the strokes by layer and share one contour per participating sheet. The Layout Parasitics layer key scopes emphasis to its measurement results. Assembly projects hollow plated walls from drill contours at the displayed layer heights. Exploded pin guides follow the footprint offsets. Identical camera, layer and instance transforms skip projection updates. A scene shares background material variants by source material and releases them on disposal. Tinted or selected meshes keep their own copies. The view terminates superseded work and accepts results only for the same board and highlight request. Core owns [component assignments](CORE.md#component-tags) in the native project. Workbench and Agent use the same Core commands for native board minima and placement rules. Properties reads eligible component and pad targets through Core. DRC reads accepted rules from the current native project and checks numerical gaps involving pads through the Pad distance rule. The PCB domain builds the routed-distance graph from accepted native copper when a DRC run needs routed measurements. Send captures bounded pad-owned rules for Agent guidance. Scoped Core queries expose rules from either owner. This path is independent of simulation lifecycle. [Design rules](DESIGN-RULES.md) defines supported coverage and partial-report semantics.

Workbench reads the display palette from `lib/model-board-display.ts` without
loading Three.js. Assembly creates its layer groups and solder mask materials
in `lib/model-board-surfaces.ts` when the viewer loads.
Assembly owns one active drawing surface per mounted scene. The GUI's
`PCBModelPreview` keeps the Three.js scene, camera and orbit controls.
`model-board-preparation.ts` sends the board artwork and resolved captions to
`model-board-geometry.worker.ts` while `model-gpu-viewport.ts` requests a device.
The view releases the worker on completion, failure or replacement. The worker
returns transferable mesh attributes. `model-board-meshes.ts` attaches them
to the scene with its materials and any canvas text. [Component mesh decoding](LIBRARIES.md#assembly-lifetime-and-caches)
shares CPU data across views. Each view shares its device
and canvas across editing, live preview, tracing, reconstruction and display.
`model-gpu-scene.ts` collects supported visible draws. `model-gpu-raster.ts`
uses geometry and texture bindings from `model-gpu-resources.ts`. Selection
and measurements use CPU ray queries in `lib/model-picking.ts`.

During highlighted navigation, `PCBModelPreview` adjusts the WebGPU
backing resolution independently of the CSS viewport used for projection
and picking. The [inspection overlay](LAYOUT.md#assembly-tag-inspection)
reuses the displayed camera and logical size. Within an orthographic frame
equal round drills on the same pair of copper faces share a projected wall
contour. Perspective and slotted holes are projected separately. Offscreen
walls and pin guides retain their path contacts. The Visualization controls
apply distance changes to the scene directly. Crossing zero also updates
the editor's tool availability and the pin overlay.

`model-viewport.ts` owns the WebGPU session for each 3D canvas. Assembly,
the library and footprint previews, and the standalone STEP editor reconfigure
their existing canvas once after device loss. This preserves the scene,
controls and camera. `model-preview-surface.ts` coalesces changes and stops
drawing idle previews. If no device is available, a required feature exceeds
device limits or recovery fails, the preview reports an error with a retry
action. A failure confined to Render leaves the editing viewport usable.

Settings → Workspace and mounted Assembly views share the local
`openpe.model-transparency` record through `components/useModelTransparency.ts`.
`lib/model-transparency.ts` validates the complete record. An invalid or
unreadable record leaves the defaults active without a write on read.

Assembly's optional Render mode belongs to the GUI. Workbench lazy-loads the
Assembly view with its static Render dependency. Retired callbacks cannot
dynamically import a replacement implementation after Fast Refresh.
Views and Settings share the render parameter definitions in
`components/ModelRenderControls.tsx`. Views writes each confirmed choice
directly. The dialog keeps a draft until Apply or Done.
`components/useModelRenderSettings.ts` subscribes mounted views to the local
`openpe.model-render-settings` preference. `lib/model-render-settings.ts`
validates the complete record. An unreadable record keeps the renderer on
defaults and Settings offers an explicit reset without overwriting it on
read. Render preferences stay outside project data, undo and recovery.
`components/model-studio-renderer.ts` owns the camera, preparation, convergence
and release. `components/model-render-scene.ts` copies visible geometry,
material state and texture transforms into a disposable physical scene. It
stages material groups across frames and releases an unfinished partition on
invalidation. Source image bytes remain read-only. WebGPU draws the live
preview and cached shadows during preparation and motion.

Two scene-scoped module Workers prepare the HDR environment and copper relief
(`model-render-images.worker.ts`) and the merged geometry and BVH
(`model-render-geometry.worker.ts`). They receive only the required geometry
and display inputs. `model-render-geometry.ts` packs transformed positions,
normals, paint slots, colours and UVs directly from shared source attributes.
`model-render-tree.ts` builds a threaded hierarchy and `model-render-triangles.ts`
orders triangle edges for traversal. The workers transfer the new buffers back
to the owning view. Without module Worker support the same preparation runs
in the renderer.

`model-render-webgpu.ts` binds the WGSL integrator in `model-render-kernel.ts`
to the viewport device. `model-gpu-filter.ts` reads radiance and ray-derived
surface guides on that device. `model-gpu-present.ts` resolves the filtered
image and the viewport draws selection feedback into the canvas texture.
The GPU retains the image through ordinary display. Only explicit captures
need pixels outside this path. These presentation modules have no document or
host access.

Assembly triangulates silkscreen from the pure `lib/pcb-stroke-text.ts` layout
shared with Gerber. The ink follows the board's visibility, explosion and
Render paths. [Layout](LAYOUT.md) owns convergence, cancellation and appearance
limits. [Libraries](LIBRARIES.md#licenses-and-replaceable-parser) owns dependency notices.

Workbench selects one Schematic analysis dock at a time. SPICE and Pulsim
keep separate lazy sessions. Both use the viewer in `components/SimulationWaveforms.tsx`
and pure waveform helpers in `lib/`. The owner supplies its manifest and
presentation command. Each plugin can be disabled or unloaded independently.

Layout Thermal settings and fields stay in the feature session. Workbench selects the active right analysis panel for Layout and supplies drawing and readout slots for Layout Thermal. Layout displays the selected-surface raster and real-node probes in its existing camera without storing fields as PCB data or introducing another execution path.

Layout Parasitics registers per-project net extraction, two-terminal
measurement and schematic import in
`plugins/layout-parasitics/renderer/capabilities.ts` behind plugin, revision,
Source and close gates. It reads accepted PCB geometry and linked component
references from `ProjectCore`. The pure plugin domain constructs the copper graph
from a bounded planar copper mesh for every layer. Net queries share decoded
saved contours with DRC only for the same internally owned immutable inputs.
`cut-sheet.ts` clips exposed
copper to pad and via boundaries and refines local contacts. The graph retains
routed forks and plated via barrels. Automatic and explicit pitches feed the same
mesh. The pure PEEC kernel uses FFT convolution for translated lattice pairs
and direct integrals for other pairs. It projects the inductance matrix onto port currents
for coupled Net SPICE and solves the full island for Terminal measurements
between two pad or via anchors. Both queries use the pure plugin domain to
prepare SPICE subcircuit text for the completed analysis. Workbench drives the
dock's Net and Terminal picking modes through shared canvas hit testing. The
Tag tab and the retained canvas share a temporary tag selection and worker
result. The dock submits connected pad pairs to the existing measurement
capability in sequence and cancels superseded batches. Query
results stay in the panel or scoped Agent response. A shared domain reduction
retains physical trace junctions and supplies the Net connection rows, Branches
count and native import.
The plugin prepares the
R/L block and its adjacent placement on the project schematic. Workbench passes
the prepared project into one ProjectCore transaction. Browser development uses the renderer capabilities and bundled catalog.
[Layout](LAYOUT.md#copper-rl-networks) owns the model and its limits.

Power Integrity registers read-only DC and SPICE input queries on the same
per-project host.
The renderer adapter validates the current PCB and sends only the board and
typed solve input to an owned Worker. The Worker uses the pure copper graph builder's DC field entry point
without depending on Layout Parasitics being enabled. This preserves
per-trace sampling and loss attribution in the DC overlay. The adapter
checks the originating revision, PCB identity and gates before returning the
result. The SPICE input host adapter uses the SPICE plugin's completed-run
lookup and verifies the saved waveform under the current project grant. Only
catalog labels, opaque identifiers and the requested averages reach the
renderer. Workbench owns the dock session and requests the optional field data
from the DC Worker. Layout colors the returned clipped copper mesh and analytic
trace segments with the current visibility filters.
[Power Integrity](LAYOUT.md#power-integrity)
defines the model and [API](API.md#power-integrity-capability) defines the queries.

EMC Analysis owns accepted-board measurements, intent-driven check geometry and
strict report/manual-review contracts under
`plugins/emc-analysis/domain/`, exposed through its scoped renderer capabilities.
Workbench owns the Layout dock and supplies the active-project gate. A bounded Layout presentation
port selects and centers exact current tracks, vias, footprints and transformed
pads through canonical visibility and selection eligibility. Session decisions
and justified exceptions remain separate from automatic findings and Core data.
The shared GUI/Agent export command serializes current evidence and explicit
manual decisions to a fixed-name renderer download outside project storage.
[EMC Analysis](EMC.md) defines measurements, review contracts and incomplete coverage.

RF Layout Review, DDR Layout Review and RF Matching expose scoped read-only
queries on the per-project CapabilityHost from `plugins/*/renderer/capabilities.ts`,
gated by confirmed Marketplace availability, plugin lifecycle scope, Source/edit
barriers and explicit revisions. Pure domain modules compute bounded partial-coverage
geometry findings or lumped matching traces and never mutate Core documents or
write project files. SPICE's `simulation.compileGeneralAnalog` shares the SPICE
plugin scope and invokes pure netlist compilation without spawning ngspice.
[Plugins](PLUGINS.md#rf-ddr-and-matching-review-plugins) and
[API](API.md#rf-ddr-and-matching-review-capabilities) define their contracts and limits.

EMC Flyback uses the same host-owned portable-model resolution as the other SPICE projects. Its four checked-in `examples/emc-flyback/models/*.lib` files provide model bodies; the pure compiler emits only fixed model IDs/includes. A generated hash lock joins the shared allowlist. Electron supplies the original or packaged example root to the model store; neither renderer requests nor native text select a model resource root.

EMC Flyback’s external electrical testbench is native Core-owned schematic content: V1/R21 feed VBUS, V2 supplies VCC, and R22/I1 load VOUT. The pure compiler stamps those accepted values and source waveforms instead of injecting supplies or loads. Footprint-free bench components have no PCB packages and contribute no PCB heat.

## Shared capability path

```mermaid
flowchart LR
    UI[Human controls] --> Host[Per-project capability host]
    Agent[Workbench Agent adapters] <--> Bridge[Scoped service / Chat bridge]
    Bridge <--> Host
    UI --> Preview[Local gesture preview]
    Preview --> Core[ProjectCore]
    Host --> Core
    Preview --> Drag[Shared PCB drag preparation]
    Core --> Drag
    Host --> Ports[Host / plugin ports]
```

Host calls apply schemas, availability, revision and lifecycle checks before handlers. Core validates domain candidates and commits one transaction. Context reads current accepted state and bounded presentation through browser-safe ports; it cannot mutate design.

Layout's GUI preview and `layout.drag` both prepare geometry through
`lib/pcb-interactive-drag.ts`, including connected footprint leads, track chains
and picked corners. GUI footprint drag selects free placement in that engine.
GUI Move and drag selections containing a footprint use the Core board transaction
that retains saved contours. The `layout.drag` command uses checked placement.
Constrained placement requires explicit consent and reports the accepted
displacement. Assembly Properties deletes CAD bodies through `modelCad.remove` and
physical components through `layout.delete`, sharing the Agent command paths.

Layout pointer geometry stays on the renderer thread while
`components/pcbFill.worker.ts` computes fills and display paths from the shared
pure `lib/pcb-polygons.ts` preparation. `pcbFillWorkerProtocol.ts`,
`pcbFillWorkerClient.ts` and `usePCBFillWorker.ts` define the renderer-only
messages, bounded client and retained view lifecycle. The preview client retains one gesture basis, one in-flight request
and the latest pending candidate. Its basis also carries only the relevant native
board/net-class settings and custom clearance text, extracted by
`lib/pcb-clearance-sources.ts`; rule changes revoke the worker generation.
The shared fill engine uses these same accepted rules for Core commits and
immediate preview masks, without passing unrelated project files or host access to the Worker.
The first submission uses a single idle callback with a 32 ms timeout so new
pointer poses can replace it before the board is cloned. Later submissions may
send tracks alone when every other field is identical to the owned fill-free
basis. The Worker returns display paths and IDs of zones with contours. The
client pairs them with its exact submitted candidate by generation and request
ID. The latest result can advance presentation while newer motion is pending.
`components/pcbFillPreview.ts` prepares temporary conservative masks that adapt the solved fill to immediate pointer
geometry. Source, revision, visibility, cancellation and disposal gates discard
inapplicable results. Airwire analysis stays on the renderer thread using the
fill-free candidate during motion. Neither preview results nor masks enter Core,
capability data or native files. See
[Layout](LAYOUT.md#saved-zone-fills) for geometry limits and preserved rules.

On first explicit Layout entry with saved fills and no pending Source, Workbench
loads the editor and starts `components/pcbDisplay.worker.ts` together. The
Worker reads the accepted board to prepare connectivity, display polygons and
triangles. These read-only results survive a suspended mount under the exact
immutable board key. The first drawing upload consumes the transferred buffers.
Each editor can retain up to 8 MiB and 256 recent zone meshes for Undo. Their
keys reference neither the board nor the original polygons. A masked or changed
fill pass leaves unchanged layers on the GPU.
An active Workbench can keep that display Worker and its initial owned board.
During scheduled footprint placement, `components/pcbDisplayInput.ts` compares
all other board fields with this basis. Only exact matches permit sending
the new ordered footprint and track arrays with markers for unchanged slots.
The Worker reconstructs an owned pose to prepare airwires concurrently with
native serialization. At most one request runs on the channel. A settled
preview can start this work before placement. Only that exact immutable board
can use the result. A click can reuse completed work without posting again.
The transaction never waits for the result. A missing, busy or incompatible
display uses local analysis. Failure, cancellation of a display request,
project deactivation and disposal release the Worker.

Workbench supplies calculation ports through `components/pcbCommitFill.ts`.
Each checked solve runs `components/pcbCommitFill.worker.ts` on an independent
Core plan. For a [qualifying whole-board fill](LAYOUT.md#saved-zone-fills),
it sends one independent clipping job and the available compiled module to
`components/pcbZoneClip.worker.ts`. This single-use child receives numeric
geometry and distances only. It acknowledges receipt before the parent starts
the other clip. Both must succeed before the parent resolves islands across
layers. Terminating the transaction also stops its child.
The Worker transfers only the requested contour coordinates back
to the transaction. Optional connectivity, display polygons and triangles
belong to the GUI and can be reused only for that exact immutable result.
`components/pcbRuleCheck.worker.ts` executes a separate read-only DRC query.
Each solve and DRC Worker terminates on completion, failure or cancellation. Core calls the
same pure functions directly in hosts without module Workers. Neither path
grants file access. [Core](CORE.md#immutable-data-and-bounded-caches) owns
validation, cancellation and publication.

Workbench prepares the accepted project at first use and adds current observations at Send. The service reuses the project parsed during request validation when `context/agent-prompt-context.ts` projects the context for the selected provider. Prompt assembly checks its character bound before starting a provider process. The projection never becomes Core input. [Core](CORE.md#agent-transport-and-review) owns preparation and [API](API.md#chat-requests-and-sse) owns provider context fields and scoped query access.

Workbench owns applied ERC, DRC and ARC severities for GUI and Agent. Core receives the effective ERC or DRC map as rule-query input. The renderer retains Assembly preview observations and applies ARC severities before displaying the report or exposing diagnostic codes through the per-project capability host. [API](API.md#rule-check-queries)

The selected CLI can return bounded conversation-title metadata in the ordinary reply for an unnamed session. Chat filters it from presentation/provider history and ConversationSession adopts it only after successful origin-bound completion without replacing a manual name. The same provider turn and existing recovery name field are reused, without another process or capability.

A live tool call retains its originating project/run/session. Review checks live capability review metadata: reads and presentation/session controls execute directly; file/design changes queue confirmation. Agent navigation rejects pending Source so applying it remains an explicit reviewed edit. Review queues immutable arguments; Auto and manual Apply invoke the same host against current project data without caller revision preconditions. Workbench shares the per-project `lib/chat-stream.ts` Agent adapter across conversations to serialize document mutations; session/external operations and queries remain independent. Internal Core preparation and exact-preview guards retain their own revisions. The host's explicit revision-independent simulation Stop policy retains session/lifecycle gates. Pending cards are neither accepted edits nor proof of validity. [Core](CORE.md#agent-transport-and-review) owns bridge/review limits; [API](API.md) owns transport shapes.

## Renderer and document lifecycle

Up to 12 projects remain mounted with independent Core/undo/Source/sessions; inactive Workbenches live in detached DOM. Only the active editor handles global keys. Closing blocks edits and cancels/suspends capabilities before recovery and grant release; failures resume editing.

Each mounted Workbench owns the shared [canvas mode](../DESIGN.md#annotations) through `useCanvasModes`. Schematic, Layout and editable Assembly show both mode buttons in the status bar before the check indicators, outside the drawing transform and exported artwork. The active editor owns tool handlers and availability checks. Source and read-only previews have no switch.

Workbench retains pending component drawings while switching views. Its project
Save prepares them through the drawing capabilities before native writes. Close
review tracks their revisions until the drafts are applied or discarded.

Retained presentation is separate from document ownership. Pointer/camera readouts, conversations and recovery status avoid unrelated renders. Workspace presentation subscriptions retain immutable navigation snapshots, including project and conversation pin flags. When development refresh replaces the presentation implementation, DesktopWorkspace rebuilds only that cache and republishes current projects/status before paint; project, draft and mounted editor state remain intact. Hidden Layout/Assembly and clean Source defer presentation, then consume current documents/revision guards on reveal. Library selection, version history, Plugins, Settings and About load their modules on first use; deferred modal dialogs keep background input blocked and remain cancellable during loading. Native contexts and Send read current state. Internally owned immutable inputs support bounded caches; caller freezing never grants reuse. [Core](CORE.md#immutable-data-and-bounded-caches) owns cache correctness.

`PanelFindController` routes presentation searches to the active pane, including
Assembly's bounded scene metadata adapter. `components/component-highlight.ts`
resolves cross-mode targets from native associations for the existing camera
and selection adapters. [Panel Find](../DESIGN.md#panel-find) · [Cross-mode highlighting](../DESIGN.md#cross-mode-component-highlighting)

`lib/schematic-wire-target.ts` snapshots visible anchors and wire bounds for the current gesture. Pointer updates reject candidates outside a conservative tolerance box before exact distance/projection checks, preserving native coordinates, inclusive tolerance and anchor tie priority.

Layout's numerical camera belongs to GUI and remains current independently of
paint. One pending animation frame consumes its latest pose; drawing commits
apply synchronously. Pointer mapping accounts for the presented pose.
Schematic and Layout share `components/drawing/compositorViewport.ts` for
bounded CSS transforms. The browser-only `lib/layout-camera-presentation.ts`
registry consumes pending work and rebases the corresponding mounted SVG before
bounds, PNG/annotation capture and explicit Agent presentation observations.
It grants no Core or host authority. Accepted geometry, native bytes and undo
remain in Core.

### Shared 2D drawing

`drawing/batch.ts` packs GPU instances and triangulates display polygons.
Layout groups straight and curved tracks once for SVG targets and GPU ink,
preserving their order on each layer. Fill passes reserve space for all
visible triangles together and keep the original mask slot of each zone.
The WebGPU backend and Layout load it on demand. Copper workers use the same
triangulator through `drawing/copper.ts`. Workbench can retain a prepared
display without importing the tessellator or GPU pipeline at startup.

`components/drawing/` is a browser-only GUI adapter for the main Schematic
and PCB Layout canvases. Each active surface requests one WebGPU device and
pipeline. Missing adapters, initialization failures and GPU errors leave SVG
visible. On device loss the controller restores SVG and tries one fresh
device. Deactivation releases targets, buffers and the device. Reactivation
starts a new session. Pending initialization cannot publish to a retired
surface.

Geometry uses millimetres relative to a local origin. Each WebGPU frame submits all changed
layers together. Short pans can translate the existing image within a bounded
margin at the same scale. During a transient pan beyond that margin, a
geometry pass reuses its image if the previous raster covers the intersection
of the new viewport and its packed bounds including the sampling fringe.
Newly exposed ink and the grid redraw on a coverage miss. If the pixel
budget leaves no pan margin, geometry that needs redrawing can cover an
extra 6% on each side at unchanged pixel count until the pan ends. Reuse
requires matching physical and logical dimensions and both scales of the
original or expanded raster. The grid retains exact spacing. During temporary
Layout zoom a pass can reuse a fully covering image within two 1.12× wheel
steps in either direction.
Zoom-in spreads refreshes over three groups of layers. Padded views start
the groups on the second and fourth camera updates. With no margin the
first two updates start the rotation. When zoom adds passes and reduces
the available density, the first two inward steps can retain denser
crops on the same CSS viewport. The first step reserves a full attachment
for each new draw and keeps the smallest eligible resting crops first.
The second keeps at most half the remaining candidates. Every retained
surface must fit the combined pixel budget and pass the same coverage
and label checks. A reversal
through the exact native width keeps the current zoom attachments while
the observed scale is changing. A layer that loses coverage or exceeds
the scale limit always redraws immediately.
When zooming out, the compositor can draw the next two steps of coverage
around the inferred wheel anchor using the same physical pixel budget.
In either direction the raster adds 1/8192 of the projected extent at each
edge to cover rounding in pointer transforms. A reversal can return to
the pass drawn on the preceding step. Every update checks the entire
visible area and scale, including after a reversal or anchor change.
Grid spacing updates immediately.
Native rebasing redraws the exact final scale. Neither operation
uploads geometry. Edits upload changed ranges. When a vertex buffer outgrows
its initial allocation, the replacement reserves up to 25% extra space,
capped at 64 KiB of headroom and the device buffer limit. Only the current
instance count is drawn. Track previews retain unaffected
pad, artwork and fill preparations. `drawing/fillMask.ts` packs eligible
[track masks](LAYOUT.md) separately from the retained triangles. The fragment
shader clips each zone in its original drawing order. A layer that needs a vector mask
releases its GPU target and retains its pixel allowance until the pass returns.
The other layers keep their resolution and backing stores.
The combined framebuffer budget is 24 million pixels per editor, subject to
device limits. Each geometry pass crops its backing surface to packed primitive
bounds on the shared physical pixel lattice, allowing a sampling fringe.
During navigation, a crop can retain its current allocation or reserve room for
two steps of growth, rounded up to 32 pixels within that pass's budget.
When the margin can spare a device pixel, both its leading edge and the
bitmap span align to whole device pixels. Crops preserve that sampling
lattice with integer pixel offsets and fractional CSS dimensions.
When zoom has no margin and a geometry pass grows to the full viewport,
it can keep a smaller texture if each axis still supplies at least two
thirds of the requested density after the maximum reprojection. This
excludes the grid and passes with labels. Rebasing restores the exact
density and tight crop even when the last transient camera matches the
committed pose.
An unlabelled pass of 2 to 512 primitives also keeps individual bounds
measured from the packed vertices, up to 16 KiB per pass. It can skip an
empty view inside the overall bounds, for example when all board edges
are outside the camera margin. The same two-pixel sampling fringe applies.
A pass outside the camera margin retains its instance buffer and skips drawing. The
grid covers the whole frame. A pass exceeding one million instances or failing tessellation
keeps its SVG paint. The display grid uses the same spacing rules as export.

Layout prepares [zoom-only passes](LAYOUT.md) alongside the ordinary
geometry. Their instance buffers stay ready, with inactive canvases parked
at one pixel and zero display width. The SVG mount keeps its position when
a zoom pass starts, moves out of view or lends its geometry to another
pass. Only the HTML bitmap is hidden. The editor clips the result, so the
mount can keep a constant overflow style. At rest ordinary offscreen
crops release their placement. The canvases share the same total framebuffer
budget during wheel zoom. Where every pass fits at device density, the
editor reserves the same pan margin at rest and during zoom. Otherwise
returning to the native camera gives that budget back to the ordinary
passes and restores their resting density.

When a zoom leaves no margin, a complete group of three adjacent copper
passes can share the track canvas. WebGPU binds the fill, outline and track
buffers in paint order, each with its own local camera. The two lower
canvases stay parked and the track canvas uses one full frame within the
existing budget. Changes to group inputs or a return to separate passes
invalidate all three rasters, including the borrowed ink on the track canvas.

Pad labels and PCB captions share a 2048 × 1024 single-channel texture.
The pipeline binds a single texel until the first label upload. New cells
on one row update just their aligned span at every mip level. A batch that
wraps updates the touched rows together. The two roles use separate font
and string caches. The browser rasterizes each distinct run at 32 px per em.
One caption layer can use up to three
times that scale during motion, then returns as a whole to native text.
The shader samples five coverage levels. Navigation reuses the
texture. Five size bands keep both lines on a pad together. As magnification
exceeds the available texel density in a band, its text returns to SVG.
When the framebuffer budget leaves no margin, a wheel gesture can
temporarily magnify pad lettering up to twice its source scale. The
settled view immediately uses the ordinary density threshold again.
Crossing that threshold in either direction refreshes the pad pass even
when its surface still covers the viewport. Each band has a separate paint
flag on the plane and a matching class on both the group and its text.
Switching one band leaves the other bands' selectors unchanged. The largest
band (over 2 mm) switches opacity to keep SVG text metrics across the first
handoff and its reversal. Covered smaller bands stay out of SVG layout and
can still share one GPU draw. Unsupported strings or a full texture
retain the whole pass's native lettering. A font load invalidates the atlas.
During zoom, the compositor skips native pad text entirely outside the
retained raster area. The envelope for each pad includes both full padded
text cells at their display positions and covers any rotation. This keeps
text at a clipped edge and across reused frames. A settled camera, layer
replacement or device loss releases the temporary exclusions. Off-screen
labels retain their SVG nodes for export.

Transparent canvases sit at their drawing positions inside the SVG layer stack.
An HTML container isolates each canvas's intrinsic size from SVG layout.
During Layout navigation, an active pass retains its SVG placement and
positions the canvas relative to that placement. Each update uses the
current crop's CSS dimensions and absolute board coordinates. A newly
visible pass establishes its own placement. Parking, returning to native
coordinates and releasing a pass clear its temporary transform.
Only successfully submitted passes suppress their corresponding vector paint.
Layout hides covered SVG shapes from painting while retaining painted-area
hit testing, explicit pointer exclusions and native labels. The WebGPU
view keeps transparent body and graphic hit targets out of paint at rest
and during navigation. For eligible captions it switches opacity on the
whole SVG group on enlargement. When the SVG shrinks below its native size,
it also hides the covered glyphs from newly exposed tiles. Export and
annotation capture restore the corresponding vector styles on their copies.
SVG retains all export text, hit geometry, guides, unsupported artwork and transient masks.
It also keeps the drawing visible during initialization or if WebGPU is
unavailable. Picking, snapping, undo, Source, connectivity and native writes
never consult pixel data or GPU buffers. [Drawing export](LAYOUT.md#annotations-and-png-export)
owns capture.

## Runtime call chains

### Startup and plugin lifecycle

The service mounts the built-in adapters and the local QuickJS runtime. Native
installation reviews the exact package and permission set; runtime sources never
enter Node or renderer module loading. Per-project capability scopes bind
contributions to the originating host and cancel them on disable/uninstall.
[Package contract and limits](PLUGINS.md#plugin-packages-and-sdk)

Electron loads service modules while initializing. Readiness awaits them, starts the service and window, and loads the renderer. Home, new projects and ordinary recovery run independently of the [example opening barrier](VERSION-HISTORY.md#opening-barrier-and-concurrency). Bundled plugin state is persisted separately, and disable or uninstall cancels feature work across projects. [Plugin lifecycle](PLUGINS.md#bundled-workbench-lifecycle)

After the packaged window loads, Electron schedules `electron/desktop-update.cjs`
once on a separate event-loop turn. Source and test runs skip the check. The
host requests the first 30 published entries from the fixed public OpenPE GitHub
Releases API over the system network, omitting credentials and rejecting
redirects. The request has an eight-second deadline and a 1 MiB response cap.
The host selects the highest eligible `vN.N.N` version newer than the installed
app with an uploaded, size- and SHA-256-described artifact for its installer.
Public Beta releases with numeric tags qualify. Explicit Update starts the
download over HTTPS from the fixed release route with one permitted redirect to
GitHub's release-asset origin. The host streams to a private temporary file,
bounds the download by the declared size and GitHub's 2 GiB asset limit, and
verifies its SHA-256 against the GitHub asset metadata before publishing restart
intent.

The native update relaunch passes `--updated` to the installed app. A packaged
launch with that flag offers the installed version to Home through trusted IPC.
The notice is scoped to the relaunched process and remains available until
dismissed. Its release-notes action opens the fixed GitHub tag for that version.

Restart runs the existing workspace close review, including for a clean
workspace. Cancellation retains the verified download for this process.
The host rechecks it before installation and preserves the workspace on a
failed handoff. `electron/desktop-update-install.cjs` schedules the verified
NSIS installer after Electron exits or replaces the owner-controlled AppImage
at its existing path. `electron/desktop-update-macos.cjs` mounts the image
read-only, verifies the replacement arm64 bundle and its sealed code signature,
and stages the swap beside the existing app for rollback if relaunch scheduling
fails. macOS publication uses an ad hoc signature, with release trust derived
from the verified GitHub artifact digest.
`electron/desktop-update-debian.cjs` uses desktop PolicyKit authorization for
the fixed root-owned package helper. It streams the verified package over
standard input. The helper verifies the root-private copy and package identity
before a local-only APT upgrade. In-app updates use no project grant and
expose only status and a zero-argument action through the
[Electron bridge](API.md#electron-bridge).
macOS and Debian relaunch through a fixed operating-system process that waits
for the current Electron process to exit, allowing the app bundle or package
to replace Electron itself.

### A live Agent command

Submission validates bounded observed context, then dispatches to the chosen restricted adapter. All Workbench adapters call the same scoped bridge. Chat routes each request to the originating project's host, where Review and Auto use the same checked handler. Cancellation, disconnect and completion revoke scoped tokens and reject late work.

`server/schematic-drafting.mjs` supplies fixed drafting methodology independently
of optional plugins. Explicit `schematic.drafting` queries use pure
`lib/schematic-drafting.ts` and shared physical grouping before named-net union;
they add no automatic capture or mutation. `schematic.wires` applies only
caller-supplied polylines through `lib/wiring.ts`, in order, with one Core commit.
Uniform API discovery supports a compact index and selected schemas; this changes
transport volume without changing the drawing algorithm or command authority.
There is no automatic placement/router or separate Agent document owner.

PE Layout Skill loads only fixed IDs from pinned resources, verifies hashes/lifecycle and injects trusted guidance before user context. Disable/uninstall cancels turns carrying it. The workflow adds no arbitrary file/process access or autorouting implementation.

### Raw KiCad chat

Raw KiCad mode is a desktop window mode and starts off. `DesktopWorkspace` retains the mounted workbenches, blocks Core edits, suspends capability hosts and pauses recovery writes. Chat cancels normal generation and active reviews. Electron switches the authenticated loopback service and gates normal native operations while the mode is active. A transition interrupts in-flight service requests. The mode leaves installed plugins and their settings in place for the next workbench view.

Electron's native picker admits only explicitly selected files. `server/raw-kicad-chat.mjs` reads the bounded original UTF-8 text into one in-memory selection and returns an opaque ID and filenames. On Send, the separate chat route joins the user's message, the raw conversation's completed turns and complete file text. The selected provider receives that text and the same bounded clarification bridge used by Workbench. Raw KiCad renders questions with the shared Agent cards. Workbench capability and steering transports stay blocked, and native design parsers and project context stay outside this path. A frame replacement or mode exit cancels raw chat, revokes the selection and resumes the regular admission rules. Unsaved work still uses normal close review. [API](API.md#raw-kicad-transport) owns limits and request shapes.

### A transient run

The SPICE handler validates source/settings, builds its supported execution model, resolves verified portable models through grants and uses the pinned solver. The host retries an explicit convergence failure once with a higher transient iteration ceiling, preserving circuit/timing/precision. The ordered plan participates in result identity and artifacts retain the successful deck. SSE delivers bounded native-sample previews and clears failed-attempt samples before retry. Explicit Stop retains validated partial results; failure/automatic cancellation discards previews. Only finite completed results persist and may add verified model references through Core.

The [Pulsim](PULSIM.md) host recompiles the schematic network and ordered
control blocks from typed settings. A verified native PWL solver runs with
its own single-run lock. The sampled control graph implements the
[MCU adapter boundary](PULSIM.md#mcu-adapter-boundary) inside that private
process. The renderer and Agent supply no executable input. Only complete,
validated transients can replace a saved result.

Desktop runs require a saved destination. Load-only restoration recompiles current source and matches solver/model/execution identities before exposing saved settings/results; misses never solve/download. Run may reuse a matching completed SPICE record. Layout Thermal performs a new solve on explicit Run; its restoration verifies the recompiled PCB model, archived artifacts and runtime. [Simulation](SIMULATION.md) and [Layout Thermal](THERMAL.md) own those identities/limits.

The optional heat-input path reads matching completed primary-sheet SPICE samples through a read-only host port and integrates compiler-declared dissipative terminal power over the final 20%. Layout Thermal records verified electrical configuration/interval/sample identity; it does not derive heat from reduced curves. Both plugin gates apply to coupling; Manual remains independent.

### Native saving and example preparation

`electron/file-grants.cjs` owns one `ProjectLocks` set per desktop grant.
`electron/project-locks.cjs` holds the [design files](FORMAT.md#native-access-and-writes)
from acceptance through release. `electron/native-project.cjs` reads the
owner's open handles and publishes through `server/atomic-write.mjs`.
`electron/native-save.cjs` reserves destinations before asset preparation
and transfers ownership on a successful Save as. Opening a project after
an external edit uses the normal validated import path.

Desktop and example opens call `serializeNativeProject` in the shared project
bundle. The native packet stays private through validation and serialization.
Only the validated snapshot crosses to the renderer, which checks it again
before Core admission. File grants and destination checks remain with the host.

Save validates the complete project, resolves a grant/native picker, prepares verified model/footprint files, writes the native set by atomic per-file replacement with rollback, then updates grant/baseline. This path is independent of plugin UI.

`electron/project-directory.cjs` owns grant-bound directory listings, ordinary-text reads/writes and local PDF reads. Listing returns actual relative names and opaque file IDs. Reads and writes recheck the originating frame, grant, regular parents and file identity; writes compare the complete expected text before atomic replacement. Native text stays on the validated Core Source path. `components/useProjectDirectory.ts` loads the active Source view, retains eight bounded previews and keeps ordinary-file drafts across selection, navigation and refresh. Save file writes the selected draft; project Save/close also handles pending file drafts, retaining them on failure. These files stay outside Core, document undo, recovery and automatic Agent context. Hidden/private entries and links are excluded; [Format](FORMAT.md#source-transactions) owns the bounds.

`components/ProjectPdfPreview.tsx` requests complete local PDF bytes through the same opaque observation, up to 32 MiB. It validates the byte count and PDF signature, creates an `application/pdf` Blob URL for an iframe, and revokes it on replacement or hiding. PDF display remains outside document state and Agent capture. Other binary files show metadata; large text has a bounded read-only prefix.

`scripts/prepare-default-examples.ts` reads and validates the original native sets and verifies pinned models, packages and notices. LM25017 and EMC custom package libraries and EMC symbols/rules are native project files, owned by Core with Source/undo/recovery/history. The native adapter renames project-bound libraries/rules and their library-table URIs together on Save as. Build asset preparation supplies pinned models without overwriting native library edits or generating project notices.

`server/example-discovery.mjs` scans bounded native entries in the example root using the native filename validator. `server/example-projects.mjs` resolves bundled and opaque discovered keys to original files. Listing reads directory entries without preparing models, creating history or granting file access. Opening reads native files and grants the selected destination. Clean recovery rereads the original files, while dirty example recovery detaches its destination. A Save as copy keeps its workspace ID. Reopening its bundled source uses a distinct workspace ID if necessary and preserves it on recovery. Only a live grant or matching managed example key can reactivate an open example. [Root mapping and packaging](EXAMPLES.md#original-project-directories-and-portable-assets) · [Opening barrier and concurrency](VERSION-HISTORY.md#opening-barrier-and-concurrency)

## Storage and build boundaries

`scripts/build-format.mjs` compiles the editor and recovery schemas into
separate entry points in `lib/project-validator.mjs`. They share common
definitions and identical PCB records. Ordered records remain distinct
from editor records. The compiler works on private copies, leaving the
published snapshot schema and capability definitions unchanged.

`electron/recent-projects.cjs` owns the private Recent index. The main process
records accepted native opens and successful saves, serializes atomic index
writes and returns opaque IDs plus display paths. Listing never reads project
contents or creates grants. Recent opens resolve those IDs in the host and
reuse the native reader/acceptance flow. [API](API.md) defines the protocol and
bounds; [Design](../DESIGN.md#home-projects-and-recovery) owns presentation.
`recent-pins.json` stores pinned native locations and the default shortcut preferences separately from the native-use index. Pin/Unpin and removal write only these private Recent stores. Recent and discovered
Example thumbnails share one bounded IPC read queue and use the native reader
without granting or staging a project. `HomeProjectCard` retains
one schematic thumbnail per mounted card and reuses `CanvasContextMenu` for
keyboard/IME-safe Pin/Unpin and removal from the list.

| Data                                  | Location/lifecycle                                                                                                                                                                                    |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native design and supporting files    | User-selected KiCad directory; grant-bound Save                                                                                                                                                       |
| Verified portable simulation models   | Separate immutable `models/<component>.lib`; available through plugin removal                                                                                                                         |
| Completed desktop results             | Direct `schematic-spice/<native-stem>.*` / `layout-thermal/<native-stem>.*`; project-bound v2 manifest and current success                                                                            |
| Completed Pulsim result | `power-simulation/<native-stem>.manifest.json` with a checksummed configuration, grid and solver identity |
| Workspace recovery                    | App data `openpe-workspace-v2.json`; no host destinations/grants/plugin results                                                                                                                       |
| Recent native locations and pins      | App data `recent-projects.json` and `recent-pins.json`; bounded host-only path indexes, separate from recovery and live grants                                                                        |
| Appearance and Layout preferences     | App data `appearance-v1.json` and `layout-preferences-v1.json`; independent settings                                                                                                                  |
| Workbench lifecycle                   | App data `workbench-plugins-v1.json`, `workbench-power-integrity-v1.json` and `workbench-power-simulation-v1.json`                                                                                                                          |
| Provider origin receipts              | App data `plugin-installations-v1.json`                                                                                                                                                               |
| Original Home projects                | `examples/<stem>/`, packaged as `examples-native/` under the [example asset rules](EXAMPLES.md#original-project-directories-and-portable-assets) |
| Destination-bound project history     | App data `project-history-v1/<normalized-destination-sha256>.git`; outside every project directory                                                                                                    |
| Solver/tools and corresponding source | Versioned `resources/ngspice/`, `resources/pulsim/`, `resources/thermal/`, `resources/third-party-source/`                                                                                                                 |
| Official libraries/models and locks   | `resources/kicad/`, private verified caches and source-controlled locks/notices                                                                                                                       |

`server/flat-analysis-files.mjs` owns the per-directory queue shared by result-store instances and individual-file publication. SPICE and Layout Thermal keep logical artifact identities while writing stem-prefixed physical files and publishing the project-bound manifest last. Private sibling `*-backups` folders hold staged and previous bytes for failure rollback. Unknown sidecars and other projects stay protected; cross-file filesystem crash atomicity is not guaranteed. SPICE and Thermal readers require current v2 records. Pulsim uses the same publication queue for its single v1 record. These host results never enter Core documents.

Generated service bundles/schemas/validators are required artifacts, not redundant source copies. `scripts/build-format.mjs` generates them from canonical TypeScript, writing both validators before the service bundles that embed them and building independent outputs concurrently; `scripts/write-generated-file.mjs` compares complete bytes, retains unchanged output identities/timestamps and atomically replaces changed files with bounded Windows retries. Static validator generation retains only schema branches read by enum errors and property-key checks; unfamiliar generated accesses fail the build. The canonical schema, validation functions, owned-input reuse and complete error values remain unchanged. Service consumers share `server/project-format.mjs` rather than embedding duplicate validators.

DesktopWorkspace sends serialized recovery through the required desktop preload
`writeWorkspaceRecovery` port. `electron/workspace-recovery.cjs` checks the trusted
main frame and forwards the fixed write-only IPC to the service. A native bridge is required to save recovery. IPC errors remain
visible and do not trigger a second write through HTTP. The
`createWorkspaceRecoveryStore` instance in `server/workspace-storage.mjs` orders
HTTP GET/POST/DELETE and IPC writes in one queue. Both write paths validate the
complete workspace and 96 MiB UTF-8/canonical JSON bounds before atomic
persistence; callers await completion, including quit. This changes host
transport, not Core or Uniform API permissions.

Recovery retains optional `pinned: true` on each project and optional `pinned: true` and `archived: true` conversation flags; other flag values and an archived active conversation are rejected. DesktopWorkspace owns project pinning, while ProjectNavigation presents pinned project groups first without reordering mounted editors or selecting another project. Workbench updates preserve that workspace-owned flag. Archive retains conversation content, Delete removes only that conversation, and removing the last visible conversation creates an empty one. These GUI operations remain outside Core/undo/native dirty state.

Recovery validates the full current envelope; a private LRU retains up to 24 successfully validated exact project and save-baseline strings and eight million characters. Envelope, session and draft checks still run on every write. Malformed current recovery is preserved; retired `workspace.json` is deleted without migration. Replacement waits for grant release; quit pauses ordinary writes and removes discarded revisions only after all decisions succeed.

`scripts/example-native-files.ts` publishes the example converters' output to
the Home catalog's explicit root, directories and filenames. [Examples](EXAMPLES.md#regeneration-and-resource-preparation)
owns generation, required KiCad versions and portable assets.
[Test fixtures](../tests/fixtures/README.md) documents the retained regression inputs.

`scripts/dev.mjs` shares format and [Home preparation](EXAMPLES.md#regeneration-and-resource-preparation)
between development and production builds. This includes the [bundled component display
meshes](LIBRARIES.md#assembly-lifetime-and-caches). The library STEP worker checks
the source and display mesh digests before reuse. `npm run build` generates formats before checking architecture
alongside Home preparation, while bundled solver preparation runs in parallel.
All stages must succeed before `next build`. `npm run package` runs
`scripts/package-desktop.mjs` after `libraries:download`. It regenerates the
brand icons, runs the production build, then `electron-builder`.
electron-builder packages npm dependencies and matching optionalDependencies.
The command then runs
`scripts/check-packaged-modules.mjs` with `ELECTRON_RUN_AS_NODE=1` from the app
resources directory. The check resolves every bare import reachable from the
packaged service, including `express`, `occt-import-js`, `pdfjs-dist`, and
`@napi-rs/canvas`, and fails if a module resolves outside the archive.

The supported hosts and package paths are listed in [Packaging](DEVELOPMENT.md#packaging).
The manual release workflow uses `scripts/release-artifacts.mjs` to check the
runner and package versions. It hashes the expected installers in place and
passes their exact paths plus `SHA256SUMS` to the artifact upload step.
See [Release candidates](DEVELOPMENT.md#release-candidates) for review and publication.
Icons derive from the Signal E master. The macOS packager seals the app using an
ad hoc signature and `build/entitlements.mac.plist`, then checks the signature
and the packaged solver hashes. Linux desktop metadata matches
`ai.openpe.desktop`. `build/after-pack.cjs` rejects links and special files
and sets directories and executables to 0755, other files to 0644. Umask 022
keeps later `.desktop` entries readable after root-owned installation.

Shared `extraResources` are native examples, the project group, the
[desktop KiCad library subset](LIBRARIES.md#resources-and-preparation),
`resources/thermal/1`, the [Pulsim](DEVELOPMENT.md#pulsim-build) notice, Eigen source and the
ngspice manifest and source notice. Each target adds only its own Pulsim
executable under `pulsim/3.1.0`. The package check verifies its hash,
embedded build lock and notice. ngspice runtime files are `build.win`, `build.mac` and
`build.linux` `extraResources`, matching the `win32-x64`, `darwin-arm64` and `linux-x64` file
lists in `resources/ngspice-lock.json` exactly. `asarUnpack` extracts
`occt-import-js` and `@napi-rs` outside the archive.
Development checks solver resources alongside the format and Home cache.
Thermal checks run before ngspice checks because the bundles share source
archives on Linux. A cache miss rebuilds formats and waits for the prepared
thermal runtime before generating analytical Home models. Preparation completes
before the renderer and desktop start. After the renderer reports readiness,
an HTTP probe shares the startup deadline so the first page can compile in one request.
The runner releases the response body and cancels outstanding probes when
startup ends. Use `--verbose` for full stage diagnostics. Missing resources
can require network access. A disk build does not reload Electron or service
modules in a running instance.

The development-only cache in `scripts/dev-preparation-cache.mjs` reuses the
format, model and Home stages when inputs and outputs match
`.openpe/dev-preparation-v1.json`. Inputs cover code, dependency manifests,
pinned resources and the curated native projects, including their libraries.
Generated format bundles, portable STEP copies and downloaded reference
circuits are outputs. Solver result trees are excluded. Fingerprints traverse
and hash up to four inputs concurrently, verify file identity and use chunks
of at most 256 KiB.
Only successful preparation with unchanged inputs updates the record. Solver
resource checks run on every development start.

For local output ownership and cleanup, see [Workspace artifacts](DEVELOPMENT.md#workspace-artifacts).
Project-specific ignore rules are scoped to `examples/` and `tests/fixtures/`.
Native designs, lockfiles, notices, pinned inputs, required generated
service/schema files and brand assets remain tracked. Next.js regenerates the
ignored `next-env.d.ts`.

## Verification

[AGENTS](../AGENTS.md#verification-and-delivery) defines checks and authorization by change tier and host. [Development](DEVELOPMENT.md#checks-and-generation) lists the common commands.

`scripts/test.mjs` runs every `tests/*.test.ts` file in Node's process-isolated
runner with bounded concurrency. Complete successful runs update
`.openpe/test-timings-v1.json`, which schedules slower files first on later runs.
The runner executes every selected file on each run.

`npm test -- --test-concurrency=2` lowers the full suite's memory pressure.

`node scripts/check-startup-ui.mjs --bundle-only` checks the split renderer
without opening a browser. It sums minified esbuild output bytes for the
startup imports and compares that set with the deferred editors or response
formatter added, counting shared chunks once. It measures neither Next.js
output nor elapsed desktop startup time.

`tests/gui-agent-parity.test.ts` compares native KiCad bytes and undo for GUI
and Agent edits behind revision, Source and close gates. Host parity checks
include `tests/model-resource-capabilities.test.ts`,
`tests/project-file-capabilities.test.ts` and
`tests/workbench-project-actions.test.ts`. See the [API parity matrix](API.md).

### Agent and editor checks

<!-- prettier-ignore -->
| Agent or renderer concern | Focused checks |
| --- | --- |
| Agent adapters | `tests/agent-acp.test.ts` (DeepSeek), `tests/antigravity.test.ts`, `tests/agent-provider-runtime.test.ts` |
| Context usage by model, Codex rerouting, Claude Code model changes, tool calls, Pi retries, compaction and focus when usage clears | `tests/agent-context-usage.test.ts`, `tests/agent-codex-native.test.ts`, `tests/agent-claude-native.test.ts`, `tests/agent-provider-runtime.test.ts`, `check-agent-usage-ui.mjs`, `check-agent-tools-ui.mjs` |
| Agent CLI discovery and selection | `tests/agent-discovery.test.ts`, `tests/agent-cli-settings.test.ts`, `scripts/check-agent-providers-ui.mjs` (mocked browser) |
| Agent turn notifications and settings | `tests/agent-notifications.test.ts`, `tests/agent-follow-ups.test.ts`, `tests/desktop-identity.test.ts`, `tests/desktop-startup.test.ts`, `scripts/check-agent-notifications-ui.mjs` (design references across `/new` and Retry, queued turns, recovery validation, host delivery, modal drafts and project isolation with simulated streams and native notifications) |
| Questions and answer delivery | `tests/agent-questions.test.ts`, `check-agent-questions-ui.mjs`, `check-agent-reading-ui.mjs` |
| Transcript reading, search, Edit, prompt history and focus | `check-agent-reading-ui.mjs`, `check-agent-follow-ups-ui.mjs`, `check-agent-stop-ui.mjs` |
| Retry after failure or Stop, including context usage and compaction | `tests/agent-retry.test.ts`, `check-agent-retry-ui.mjs`, `check-agent-usage-ui.mjs` |
| Markdown, user messages, code, tables and formulas | `tests/agent-markdown.test.ts`, `check-agent-message-ui.mjs`, `check-agent-code-ui.mjs`, `check-agent-table-ui.mjs`, `check-agent-math-ui.mjs` |
| Streaming Markdown | `node scripts/check-agent-streaming-markdown-ui.mjs` checks parser inputs after appends, corrections and hidden updates. It tracks table and code nodes and wrap choices across split list markers, adjacent quotations, indented code and partial table separators. It checks URL labels against earlier definitions, changing links and footnotes, partial formulas and final reply DOM equality. It feeds 2 KiB at 40 ms intervals through the production reply component in headless Chromium. Each sample includes synchronous rendering and layout. The median for roughly 400 KB must stay within three times the 20 KB median. The script also reports 100 KB and times the final whole-reply render separately. |
| Tool reviews, history and diagnostics | `check-agent-tools-ui.mjs`, `check-agent-history-ui.mjs`, `check-agent-review-navigation-ui.mjs` |
| Applied changes by turn, late approvals, partial batches, bound values, removed fields, footprint assignments, change links and sent references across units and sheets, Layout and Assembly drafts, Layout selection after DRC and conversation changes, pending moves, pad and text selection, rectangle edits, graphic and net framing and history isolation | `tests/agent-command-execution.test.ts`, `tests/agent-design-change.test.ts`, `node scripts/check-agent-tools-ui.mjs --changes` (also runs by default, requires headless WebGPU for Assembly) |
| Queued messages and attachments | `check-agent-queue-preview-ui.mjs`, `check-agent-follow-ups-ui.mjs`, `check-agent-attachments-ui.mjs`, `check-agent-files-ui.mjs`, `check-annotations.mjs` |
| Native continuation after steering and full history replay | `tests/chat-sessions.test.ts`, `tests/agent-native-continuation.test.ts`, `tests/agent-follow-ups.test.ts`, `check-agent-steer-continuation-ui.mjs` |
| Design references and conversation commands | `tests/agent-references.test.ts`, `scripts/check-agent-references-ui.mjs` (mocked browser) |
| Component drawing | `tests/component-drawing-parity.test.ts`, `tests/component-drawing-geometry.test.ts`, `tests/symbol-drawing.test.ts`, `tests/footprint-drawing.test.ts`, `check-component-drawing-ui.mjs` |
| Component STEP | `tests/component-cad.test.ts`, `tests/component-step-scene.test.ts`, `check-component-drawing-ui.mjs --model-cad`, `tests/model-resource-capabilities.test.ts`, `tests/component-model-service.test.ts`, opt-in `tests/model-cad-kernel-native.test.ts` |
| [Panel Find](../DESIGN.md#panel-find) | `tests/panel-find.test.ts`, `check-panel-find-ui.mjs`, `check-model-checks-ui.mjs` |
| Tags and net highlighting | `tests/component-tags.test.ts`, `tests/schematic-net-highlight.test.ts`, `tests/pcb-tag-paths.test.ts`, `check-layout-tag-paths-ui.mjs`, `check-assembly-tags-ui.mjs` |
| [Cross-mode component highlighting](../DESIGN.md#cross-mode-component-highlighting) | `tests/component-highlight.test.ts` |

### Project, runtime and desktop checks

<!-- prettier-ignore -->
| Concern | Representative checks |
| --- | --- |
| Architecture/Core/API | `npm run check:architecture`; Core, capabilities, lifecycle and Agent-capability tests |
| Native Source/save/recovery | Native-save/materialization, workspace-state/storage/recovery-store/recovery-ipc/bridge/close tests; `check-native-source-ui.mjs` |
| Home catalog, discovery and recovery | `tests/reference-home.test.ts`, `tests/example-projects.test.ts`, `tests/prepared-examples.test.ts`, [fixture index](../tests/fixtures/README.md) |
| Recent projects | `tests/recent-projects.test.ts`, `tests/desktop-recent.test.ts`, `check-recent-ui.mjs` |
| Desktop update checks | `tests/desktop-update.test.ts`, `tests/desktop-update-install.test.ts`, `tests/desktop-update-macos.test.ts`, `tests/desktop-update-debian.test.ts`, `tests/desktop-update-relaunch.test.ts`, `tests/desktop-startup.test.ts`, `tests/desktop-identity.test.ts`, `tests/workspace-close.test.ts` |
| Full editing workflows | `check-home-editing-ui.mjs`; `check-emc-editing-workflow-ui.mjs` |
| Board inclusion and canvas modes | `tests/schematic-section.test.ts`, `tests/part-properties-presentation.test.ts`, `check-annotations.mjs` and `check-layout-priority-ui.mjs` |
| Deferred loading/retention | `check-startup-ui.mjs`; `check-render-isolation-ui.mjs`; `check-source-retention-ui.mjs` |
| Presentation work | `check-canvas-render-performance-ui.mjs`; `check-layout-render-performance-ui.mjs`; `check-model-render-performance-ui.mjs`; `check-analysis-sidebar-resize-ui.mjs` (SPICE and Layout Thermal grips, shared widths and camera/native retention) |
| 2D graphics | `tests/drawing-gpu.test.ts`, `tests/drawing-grid.test.ts`, `check-drawing-gpu.mjs` (backend, SVG, reversal, loss and export pixels), `check-desktop-drawing.mjs` (isolated production Electron, WebGPU recovery, SVG, EMC Flyback preview, commit, undo and native files) |
| Annotation presentation | `check-annotation-outlines.mjs` (curved/transformed SVG geometry, zoom, capture/export); `check-annotations.mjs` (Schematic/Layout/Assembly workflows) |
| Domain/runtime measurements | `benchmark-emc-interaction.mjs`; `benchmark-project-runtime.ts`; `benchmark-startup.mjs` |
| Pulsim | `tests/power-simulation.test.ts`, `tests/project-power-files.test.ts`, `check-simulation-ui.mjs --pulsim`, [opt-in numerical checks](DEVELOPMENT.md#pulsim-build) |
| Plugin/solver boundary | Workbench-plugin, participation, runtime and model-adapter tests; isolated simulation/thermal/Agent UI checks; `check-thermal-workbench-ui.mjs --parasitics-dock` (selected-net extraction through the actual Workbench with mocked host services) |
| Desktop file ownership | `tests/project-locks.test.ts`, `tests/native-save.test.ts`, `tests/assembly-fcstd.test.ts` and `scripts/e2e-flyback-assembly.mjs --from-freecad` ([isolated handoff](EMC-FLYBACK.md#edit-in-freecad-and-return-to-assembly)) |
| CAD geometry and admission | `tests/model-cad.test.ts`; `tests/model-cad-sketch.test.ts`, `tests/model-cad-parameters.test.ts`, `tests/model-cad-machining-sketch.test.ts`, `tests/model-cad-sketch-scene.test.ts`, `check-model-cad-ui.mjs --flyback` (offline CAD kernel), `check-model-cad-ui.mjs --profile` (mocked kernel), `tests/model-cad-host.test.ts`; `tests/model-cad-kernel.test.ts`; `tests/model-cad-step.test.ts`; opt-in `OPENPE_TEST_MODEL_CAD=1` native-kernel tests |
| Explicit desktop checks | `check-desktop-startup.mjs`; `benchmark-desktop-startup.mjs`; `benchmark-desktop-interaction.mjs`; `benchmark-editor-experience.mjs` |

Run browser scripts with `node scripts/<script>.mjs`. They use isolated renderer
fixtures and controlled services. Native dialogs, clipboard permissions,
desktop dispatch and GPU presentation, CAD kernel execution and provider
authentication require their own checks. Assembly benchmarks use pinned offline
STEP assets.

`node scripts/check-brand-ui.mjs` covers Home, the reference project views and
About in an isolated renderer. Pass `--about-only` for the About dialog checks
or `--update-notice` to verify the current version's Home highlights and dismissal.

Desktop benchmarks require explicit authorization and their own isolated profiles; use `npm run dev:web` for a dev renderer, since `npm run dev` already opens Electron. Run graphical checks serially, retain bounded input/overload guards and partial evidence, and stop on desktop overload. `OPENPE_EXPERIENCE_OPERATIONS` selects experience cases; `OPENPE_EXPERIENCE_NATIVE_AX=1` enables accessibility only in that benchmark's process (unset/`0` keeps the natural environment; other values fail). Detailed protocol and measurement assumptions are in the scripts; a frame marker is not a GPU fence.

The [Layout verification contract](LAYOUT.md#examples-and-verification) owns the
EMC 50 ms protocol, retained-renderer A/B runs, Node/trace diagnostics and guarded
native-wheel measurements. Browser-free helper checks use `node scripts/<name>.mjs --test`:

- `editor-experience-clock` and `editor-experience-safety`: clock pairing and overload guards.
- `editor-experience-artifact`: snapshot identity, copy races and module paths.
- `editor-experience-node-diagnostics` and `editor-experience-trace`: bounded diagnostic lifecycle and evidence.
- `editor-experience-native-input`: parser and compiled guards without native observation/input calls.

Real-solver/model sweeps are separate opt-in runs with prepared offline resources. Report only completed checks for the reviewed tree; mock tests and command listings are not real-solver or manufacturing evidence.
