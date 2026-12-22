# Plugin design specification

OpenPE supports built-in workbench features and locally installed JavaScript
plugins through a shared manifest and capability lifecycle. Codex/Claude Code
provider plugins use separate adapters. [API.md](API.md) defines schemas,
[CORE.md](CORE.md) defines shared execution/review, and
[DESIGN.md](../DESIGN.md) defines the shared editor and control system. This
specification owns plugin presentation, lifecycle and provider integration.

## Plugin packages and SDK

Each built-in plugin has an independent root:

| Directory                    | Feature                                                      |
| ---------------------------- | ------------------------------------------------------------ |
| `plugins/spice-simulation/`  | SPICE compiler, probes, UI and native solver adapters     |
| `plugins/power-simulation/` | Pulsim topology validation, digital control, native adapter and UI |
| `plugins/layout-thermal/`    | Thermal model, field UI, mesh and solver adapters            |
| `plugins/pe-layout-skill/`   | Guidance capability, verified upstream resources and service |
| `plugins/layout-parasitics/` | Pure copper network analysis, SPICE serialization and panel query |
| `plugins/emc-analysis/` | Pure PCB review/check geometry, manual review/report contracts and panel queries |
| `plugins/power-integrity/` | DC nodal solve, renderer Worker, dock, board overlay and saved SPICE input adapter |

Each root owns `manifest.json` and its `domain/`, `renderer/`, `host/`,
`electron/` or `resources/` directories as needed. Core native simulation fields,
shared controls, project grants and result-file persistence remain host/Core
infrastructure. `plugins/runtime/` owns manifest validation, capability scopes,
local packages and sandbox execution. The architecture checker enforces each
subdirectory's original browser/domain/host boundary.

Built-in manifests are explicitly imported by `plugins/catalog.mjs`; custom
artwork is registered in `plugins/renderer.tsx`. Add the feature's bounded host
and renderer ports as needed. `createPluginScope` permits only manifest-declared
capabilities owned by that plugin, retains schema/revision/review checks and
cancels active requests on disable/disposal.

### Project data directories

A plugin's project data belongs beside the `.kicad_pro`, inside the directory
named by its built-in manifest's `projectDirectory`:

| Plugin            | Project files                                                          |
| ----------------- | ---------------------------------------------------------------------- |
| SPICE  | `schematic-spice/<native-stem>.*` for completed results               |
| Pulsim | `power-simulation/<native-stem>.manifest.json` for the latest completed transient |
| Layout Thermal    | `layout-thermal/<native-stem>.*` for completed results                 |
| PE Layout Skill   | `pe-layout-skill/` when project-owned data is needed; currently none   |
| Layout Parasitics | Session-local R/L results and copyable SPICE subcircuits. An explicit import adds an editable R/L block to the project schematic. |
| EMC Analysis | No project data; intent, review, checklist and exceptions stay in the panel session; explicit report downloads are separate artifacts |
| Power Integrity | Session-local setup and DC results |

The shared `plugins/runtime/project-data.mjs` maps plugin identities to these
names. Local plugin identities use `name@publisher` to avoid publisher collisions;
the current JavaScript sandbox adds no filesystem/storage permission. Installation
packages, bundled resources and application-wide plugin enablement remain app
infrastructure. Empty project directories are not created for stateless plugins.
This layout does not make session-only settings persistent.

Shared model assets belong in the project's root `models/` directory, including
simulation `.lib` files and 3D models. They are project resources available across
plugins; manifests cannot reserve the shared `models/`, `footprints/` or
`symbols/` directories for plugin data. Native model sidecars follow normal Source/Save/history preservation.
Solver results and private publication/rollback folders stay inside their owning
plugin directory, outside native design/recovery/undo. Native discovery skips
plugin data directories. Home packaging includes shared models and excludes
generated results. All writes retain their live project-grant, link and integrity
checks. Examples use the same layout and retain original model bytes.

### Install a local plugin

In desktop Plugins, choose **Install plugin from file**, select an
`.openpe-plugin` package and review its author, version and permissions in the
native confirmation. Installation copies the reviewed package into app data at
`plugins/<id>/package.json`. Disable/uninstall cancels active workers. Uninstall
removes that package; reinstall requires the original file. Replacement requires
uninstall and a fresh permission approval. Browser development exposes the six
built-in features; local installation/execution requires desktop.

A version-1 package is UTF-8 JSON with `format: "openpe-plugin"`, `version: 1`,
`manifest` and JavaScript `source`. The manifest contract is
[`api/plugins.ts`](../api/plugins.ts). Runtime is `javascript`, entry is
`main.js`, and command IDs use
`extension.<publisher_with_underscores>.<name_with_underscores>.<command>` for
`name@publisher`. Input schemas use the bounded capability subset, excluding
regular expressions. Unknown fields, API versions and permissions are rejected.

Use the complete [Project Summary package](examples/project-summary.openpe-plugin)
as a working example. Source calls `registerPlugin({ handler(input, context) {
return result; } })`; each declared command names a synchronous handler. Commands
appear in plugin details and the originating project's GUI/Agent capability
catalog as read-only queries. Returned JSON does not apply design edits.

Permissions are explicit: `[]` supplies command inputs only; `['project.read']`
also supplies `{project}` from that project's current `project.get` query at
invocation. No other project, filesystem handle, service token or credential is
passed. Each invocation starts a fresh QuickJS WebAssembly context in a dedicated
worker, without Node, browser, module, filesystem or network APIs. Packages do
not load npm dependencies or custom HTML. JavaScript execution is bounded to
32 MiB/2 seconds, with a 5-second worker deadline, 1 MiB source, 2 MiB result,
12 MiB combined input and four concurrent runs per plugin/eight globally.

The host validates packages/schemas before installation, binds execution to the
installed SHA-256, and preserves invalid files on errors. That hash identifies
installed bytes; it does not authenticate a publisher. Package installation
uses a native picker, never a renderer-supplied path/source or Agent tool.

## Bundled plugin surfaces

| Plugin                                           | Catalog ID                 | Workbench entry                                                | Output                                                                             |
| ------------------------------------------------ | -------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [SPICE](SIMULATION.md)                | `spice-simulation@openpe`  | Schematic Plugins toolbar group and component SPICE Properties | Transient waveforms and probe readouts                                             |
| [Pulsim](PULSIM.md) | `power-simulation@openpe` | Schematic Plugins toolbar group | Network sources, sampled controls, phased PWM and probe measurements |
| [Layout Thermal](THERMAL.md)                     | `pcb-thermal@openpe`       | Layout Plugins toolbar group                                   | Board temperature map, probes and image export                                     |
| [PE Layout Skill](#pe-layout-skill)              | `ai-pcb-layout@openpe`     | Plugin details and scoped Agent guidance                       | Verified bundled workflow and references                                           |
| [Layout Parasitics](LAYOUT.md#layout-parasitics) | `layout-parasitics@openpe` | Layout Plugins toolbar group                                   | Copper R/L extraction, terminal and [tag measurements](LAYOUT.md#measuring-tagged-routes) and native schematic import |
| [EMC Analysis](EMC.md) | `emc-analysis@openpe` | Layout Plugins toolbar group | Explicit intent, geometric findings, locating, manual review/exceptions and HTML/JSON reports |
| [Power Integrity](LAYOUT.md#power-integrity) | `power-integrity@openpe` | Layout Plugins toolbar group | DC load voltage and drop, copper loss shares and per-layer voltage and current density maps |
| [RF Layout Review](#rf-ddr-and-matching-review-plugins) | `rf-review@openpe` | Marketplace card and scoped `rf.reviewLayout` query (no toolbar panel) | Geometric keepout, aggressor clearance and reference-via findings with partial coverage |
| [DDR Layout Review](#rf-ddr-and-matching-review-plugins) | `ddr-review@openpe` | Marketplace card and scoped `ddr.reviewLayout` query (no toolbar panel) | Group length spread, pair skew/width and saved reference-plane sample coverage |
| [RF Matching](#rf-ddr-and-matching-review-plugins) | `rf-match@openpe` | Marketplace card and scoped `rf.analyzeMatching` query (no toolbar panel) | Before/after S11 dB, phase, VSWR and return-loss band summaries |

Toolbar groups appear when an installed and enabled plugin contributes an
action. Use the shared [toolbar order and spacing](../DESIGN.md#toolbars-and-tool-settings).
The shared PluginLogo uses 17 px in toolbars and 64 px in details, with a
4-unit outline on its 64-unit viewBox. Pulsim shows two staggered PWM pulses
without a frame. SPICE shows a waveform across a chip with pins.
Layout Parasitics depicts two plated
pad rings joined by parallel traces, with one trace in signal green.
EMC Analysis depicts two pairs of signal-green wavefronts radiating from a
single point.

## Page and categories

The navigation rail's Plugins action opens search, refresh, details and these
categories without changing the conversation Agent or mounted project state:

| Category            | Entries                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------- |
| All plugins         | Installed plugins grouped by origin                                                            |
| OpenPE              | Workbench plugin catalog, including available packaged plugins, and OpenPE-installed provider plugins |
| Codex / Claude Code | Installed provider plugins without a matching receipt                                           |
| DeepSeek Harness    | Selected bundles recorded as direct dependencies of local profiles                             |
| Pi                  | Packages configured for the local Pi user                                                       |
| Unknown origin      | Entries whose installation records could not be read                                            |

The page opens to All plugins. Search applies to the selected view.
Provider entries identified by the `@builtin` marketplace suffix are
omitted from visible lists and counts. Provider lists load independently.
Failures retain successful categories and native controls. Rows are keyed by
provider, qualified plugin ID and scope.
Enable/disable acts immediately; Uninstall requires confirmation. Keep confirmed
rows and empty states during refresh/mutations, with per-provider loading and
actionable errors. Catalog warnings use Refresh's accessible description.

Use the Blocks icon after Open project in the rail. The Plugins sidebar takes 19% of the page within 148–228 px.
The catalog uses two columns and switches to one when its content is narrower
than 552 px. Show counts beside
category names. Preserve projects, drafts, conversations and the Home brief
through navigation. Keep provider choice in the category list.

Align the search field, local install and refresh on one line beside the title.
Below 552 px of catalog width, move the whole toolbar under the title and let
the search field fill the remaining space. All plugins shows a heading for
each origin with matching entries. A category shows its own list below the
page title. Sort each list alphabetically by display name, ignoring case and comparing embedded numbers numerically. Each softly bordered row shows a 44 px mark,
name and short description. Installed rows expose a detail action and a separate
enabled switch where the provider confirms the state. Details show
publisher, version, source, origin, scope and available actions. Install
actions use transparent resting surfaces. Detail and uninstall confirmation
footers follow the [shared footer treatment](../DESIGN.md#dialogs-and-native-actions).
Successful changes update silently. Use the relevant category or action for
loading, warnings and recoverable errors.

## Analysis docks and footers

The four Layout panels follow the [shared analysis dock](../DESIGN.md#analysis-dock).
SPICE and Pulsim share the Schematic sidebar and waveform viewer. Each owns its
settings and result session. Only one panel is visible at a time, with a fixed
header and footer around a scrolling body.

SPICE, Pulsim and Thermal settings rows use 4 px gaps and 64% value columns with a
112 px minimum. Power Integrity and Layout Thermal place **Import from SPICE**
before the first setting. It uses the outlined secondary button with the
bundled SPICE mark.

## Shared capability interface

Human controls and scoped Workbench Agent tools use the same per-project host.
See [Agent tools](API.md#agent-tools) for provider transports.

| Capability                           | Contract                                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `workbench.plugins.list` / `.change` | Read the confirmed catalog; change a discovered ID using install/uninstall/enable/disable. Local installation uses the native picker |
| `provider.plugins.list` / `.change`  | Read one provider's installed entries; mutate an explicit qualified ID after service policy/scope checks                             |
| `pcbDesign.guide`                    | Read a fixed, verified workflow/reference when enabled                                                                               |
| `parasitics.extractNetwork`          | [Selected-net copper nodes, R/L branches, pad ports and SPICE subcircuits](LAYOUT.md#copper-rl-networks) |
| `parasitics.measure`                 | [Measure equivalent resistance and shortest-route quantities between two copper terminals at the selected frequency](LAYOUT.md#two-terminal-measurement) |
| `parasitics.importSchematic`         | [Import the reduced net or two-terminal route as a child sheet with one undo](LAYOUT.md#importing-a-copper-network-into-schematic) |
| `emc.inspectLayout` | Read-only selected-net routing evidence against a user segment-length budget; no regulatory assessment |
| `emc.reviewLayout` | Read-only intent-driven geometric review with explicit evidence, confidence, remediation and per-check coverage; no regulatory assessment |
| `emc.exportReport` | [Current PCB review with explicit checklist evidence and exceptions, downloaded as HTML or JSON](EMC.md#manual-review-exceptions-and-reports) |
| `powerIntegrity.solveDc` | [DC supply and return solve on the accepted PCB](API.md#power-integrity-capability) |
| `powerIntegrity.spiceInputs` | [Steady-state input values from a matching completed SPICE run](API.md#power-integrity-capability) |
| `simulation.*`                       | [SPICE settings, runs, probes and waveforms](SIMULATION.md#shared-simulation-capabilities)                                           |
| `powerSimulation.*` | [Pulsim settings, switching runs, measurements and waveforms](API.md#pulsim-capabilities) |
| `thermal.*`                          | [Layout Thermal settings, runs, probes and images](THERMAL.md#interface)                                                             |

Discover exact schemas and live availability with `capabilities.list`. Review
queues immutable arguments. Apply/Auto use the same validation and recheck
the current targets and gates. Service-owned CLI and lifecycle checks apply
to every request. Confirmed changes publish `workbench.plugins.changed` or
`provider.plugins.changed`; refresh reconciles uncertain outcomes. Closing a
project aborts its owned work but cannot undo completed external writes. See
[Core](CORE.md) for review, event budgets and cancellation.

## Bundled workbench lifecycle

[Raw KiCad mode](ARCHITECTURE.md#raw-kicad-chat) suspends the workbench and blocks bundled, local and provider plugin operations for the duration of the mode. Plugin installation and enablement settings are retained.

Built-in plugins start installed and enabled. Their Install action activates packaged
resources without downloading code or running provider CLIs. Uninstalled
packaged plugins remain available to install in the OpenPE category.

`plugins/catalog.mjs` validates the built-in manifests. Installed local packages
extend the catalog without rebuilding OpenPE.
In `dev:web`, all bundled plugins start installed and enabled. The
development host keeps plugin changes in process memory and resets them
on restart. Layout Parasitics uses the renderer, PE Layout Skill serves bundled
guidance, and the solver plugins use the bundled runtimes. SPICE, Pulsim and manual
thermal runs keep results in the current renderer session. Codex and Claude
Code plugin management uses the same provider adapters and OpenPE receipts as
desktop. Native project result operations require the desktop host.

`server/workbench-plugins.mjs` atomically persists installation and enabled flags
in application data. `workbench-plugins-v1.json` owns SPICE, Layout
Thermal, PE Layout Skill, Layout Parasitics and EMC Analysis.
`workbench-power-integrity-v1.json` owns Power Integrity.
`workbench-power-simulation-v1.json` owns Pulsim. Each record requires
exactly one explicit row per assigned plugin. Each missing file initializes its
own bundled defaults. A partial, obsolete or malformed file is preserved and
blocks catalog access and capability gates that depend on that record.

| Action              | Effect                                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Install / Enable    | Makes an installed packaged feature available                                                                               |
| Disable / Uninstall | Removes its action/resident registrations, releases UI/probes and cancels owned work; Uninstall also clears installed state |

Uninstall retains native documents, model/footprint files, completed analysis
records, verified caches and bundled runtimes. Component simulation attributes
remain native design data editable through Source. Simulation tags remain available independently of installation. Each enabled plugin exposes its own toolbar action and a Properties tab for its tagged components. These controls appear only in Schematic.
All solver/detection/model/result routes independently check
service-owned lifecycle state; stale responses cannot restore disabled UI.
[SPICE](SIMULATION.md), [Pulsim](PULSIM.md) and [Layout Thermal](THERMAL.md)
manage cancellation, restoration and result retention independently.
Disabling or uninstalling Layout Parasitics removes its Layout action, closes
its dock and cancels scoped extraction, including pending tag measurements. [Copper R/L networks](LAYOUT.md#copper-rl-networks)

Disabling or uninstalling EMC Analysis closes its dock and cancels its scoped
queries. It has no project files or solver resources to remove.
[EMC Analysis](EMC.md) owns measurements, evidence limits and reference licensing.

Disabling or uninstalling Power Integrity closes its dock, discards the session
result and cancels its Worker and SPICE import. Disabling SPICE
cancels the import. [Power Integrity](LAYOUT.md#power-integrity) owns the
electrical model and bounds.

### PE Layout Skill

The [power-pcb-design workflow](https://github.com/ChengminLi/AI-PCB-layout), by
Chengmin Li and Xiao Yang, is bundled unchanged at
`e1b9a64ac9ac306647fa30094932fb792d17e373` under CC BY 4.0.
`plugins/pe-layout-skill/resources/manifest.json` pins it and ten references with SHA-256 hashes.
Packaged notices appear in About OpenPE; runtime performs no download or global
Agent configuration change.

The enabled plugin's details offer an icon-only Read workflow action. It opens
the verified workflow in a read-only dialog through the shared guidance path.

Enabled Workbench Agent turns with live tools receive service-owned instructions
to read `pcbDesign.guide` and relevant references. The service overrides
renderer-supplied instructions and rejects unknown IDs,
extra keys and paths/URLs; each document is verified and limited to 64 KiB.
Missing/corrupt resources require repair. Disable/uninstall revokes reads and
cancels turns carrying this guidance; conversation history remains data.

The workflow's engineering review gates are independent of Review/Auto and may
be waived only by explicit user instruction. Reports stay in the conversation.
Edits use advertised commands and existing Source/revision/undo gates. Guidance
adds no autorouter, arbitrary scripts, format support, standards database,
parasitic extraction, fabrication exporter or certification. OpenPE's KiCad 10
contract governs upstream tool examples; unsupported checks remain missing
evidence.

## RF, DDR and matching review plugins

RF Layout Review, DDR Layout Review and RF Matching are built-in marketplace
plugins registered through independent `bundledPluginSettings` groups with their
own settings files. They register read-only `owner: 'plugin'` queries on the
per-project `CapabilityHost` from their `renderer/capabilities.ts` adapters and
own no project files, solver runs, docks or persisted analysis results.
Disabling or uninstalling a plugin revokes its scope through `createPluginScope`,
which unregisters the capability and aborts in-flight requests and late results;
it never modifies native project files. Workbench registers their adapters in
`components/Workbench.tsx`. Pure domain math for transmission-line impedance
estimation also lives in `lib/pcb-impedance.ts` (Hammerstad-Jensen microstrip Z0
and bisection width inversion, IPC-2141 stripline Z0 and width inversion over
`planeSpacingMm`, and the approximate coupled differential microstrip formula
`2*Z0*(1-0.48*exp(-0.96*s/h))`); `lib/pcb-impedance.ts` is a pure helper module and
is not currently exposed as a standalone UI control or capability ID.

All three return explicit evidence against caller-supplied budgets and mark
coverage partial; none establishes timing closure, signal integrity, RF matching
correctness, EMC emissions or regulatory compliance.

- **RF Layout Review (`rf.reviewLayout`).** Input
  `{rfNetIds,referenceZoneIds,referenceViaNetId,maxReferenceViaDistanceMm,antennaKeepouts?,aggressorNetIds?,minAggressorClearanceMm?}`.
  Antenna keepout circles test track capsules (centreline segment minus half
  width), via circles (`diameter/2`), tessellated copper pad outer lands (drill
  holes not subtracted) and saved fills of enabled non-keepout copper zones
  (zone outlines and unfilled zones are never substituted). Aggressor clearance
  compares track centreline distances minus half widths against the budget with
  a bounded pair budget and exact global minimum reported when computed.
  Reference-via distance compares each RF track centreline segment to the nearest
  `referenceViaNetId` via centre (via radius not subtracted); RF nets with no
  reference vias receive an explicit diagnostic finding. `requireSupportedPCBCopper`
  rejects arc tracks, custom pads and other unsupported copper shapes rather than
  approximating them.
- **DDR Layout Review (`ddr.reviewLayout`).** Input
  `{groups,differentialPairs?,referenceZoneIds?}`. Group lengths sum straight
  `hypot` centreline lengths and exact arc sweep lengths (chord fallback only for
  degenerate collinear arcs) including stubs/branches and excluding vias, pads and
  pours; per-net track, straight-track, arc-track and via counts accompany
  `spreadMm`. Differential pair rows compare P/N lengths, sorted distinct width
  sets and via counts. Reference-plane checks sample each track/arc (3–33 samples
  with endpoints and midpoint included, capped at 200,000 samples and 20M geometry
  operations) against the even-odd union of completed, enabled, non-keepout
  `filledPolygons` on the selected zones with a 1e-7 mm boundary tolerance and
  report sample fractions (not exact length fractions) and first uncovered positions.
  `findings` on all three geometry/matching reviews are bounded (256 findings on
  the PCB reviews with `findingsTruncated`).
- **RF Matching (`rf.analyzeMatching`).** Input
  `{load,systemImpedanceOhm,elements,returnLossThresholdDb?}`. Touchstone subset is
  1.x single-port `S` parameters with `RI`, `MA` or `DB` (default `MA` at `R 50` and
  `Hz`), optional bracket headers `[Version]` (`1.x`), `[Number of Ports] 1`,
  `[Number of Frequencies]` and `[Network Data]` only; multi-port files, non-`S`
  parameters and `[Noise Data]` reject explicitly. Comments and line wrapping are
  supported; frequencies must be strictly increasing after unit conversion for
  reactance analysis, and point count is `1..100,000`. Impedance ladder math walks
  `elements` from last index to `0` (array ordered source→load), adding `jωL` or
  `1/(jωC)` for series elements and `1/(1/Z + 1/Zp)` for shunt elements. S-parameter
  files and constant-gamma loads are referenced to `systemImpedanceOhm` for both
  `before` and `after` points.

## Provider discovery and management

OpenPE detects externally supplied Codex, Claude Code, DeepSeek Harness, Pi and Antigravity CLI runtimes. **Detect agents** refreshes their status in Agent connections.

Antigravity is available in Agents only. OpenPE does not inventory or manage Antigravity plugins.

Provider plugin actions follow discovered CLI support:

| Provider    | Discovery                                                                      | Mutation                                                    |
| ----------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Codex       | `plugin marketplace list --json`, then `plugin list --marketplace NAME --json` | Supported add/remove; narrow app-server enable/disable RPC  |
| Claude Code | `plugin list --json`                                                           | Supported install/uninstall/enable/disable, user scope only |
| DeepSeek Harness | Existing `profiles/<name>/package.json` files under `DSH_HOME` or `~/.dsh` | Read-only |
| Pi | `pi list --no-approve` | Read-only |

DeepSeek Harness reports selected bundles that appear in both
`dsh.profile.bundles` and the profile's direct `dependencies`. Each profile is
a separate scope. This excludes selections supplied solely by the Harness
installation. Discovery reads the profile manifest without booting or
initializing the profile, applying patches, or resolving dependencies. Pi
lists user packages through its native CLI with project approval disabled.
These entries show **Configured** because neither inventory establishes an
active extension in an OpenPE session. Pi resource paths and remote source URLs
stay in the host.

Codex source failures retain successful results with a partial-list warning.
OpenPE does not query online recommendations. UI mutations target installed
entries; the installation API accepts explicit `plugin@marketplace` identities.
Provider-managed/non-user-scope entries stay managed by their provider.

Codex switches write only `plugins."ID".enabled` through `config/value/write`,
rechecking policy and effective state. Renderer-selected keys/paths are rejected.
OpenPE never reads other tools' credential files, edits provider configuration
files directly, or approves interactive CLI requests. Cancellation cannot reverse completed CLI
writes. Installed state proves neither authentication nor restricted-thread
compatibility. Provider plugins do not add tools or permissions to OpenPE's
catalog: Codex receives its dynamic tools, and Claude uses the
application-owned stdio MCP bridge, with unrelated shell/web/tool access restricted.

## Receipts, caches and restart boundaries

`plugin-installations-v1.json` records successful installs by provider,
qualified ID and user scope. Removal deletes the receipt. Failed/cancelled
commands create none; persistence failure after CLI success is explicit.
Transactions serialize across providers and persist atomically. Receipts
identify origin, not authoritative installed state: only listed entries can
match them. Preserve corrupt records and show Unknown origin.

Provider caches last five minutes. Visits reuse them; Refresh and mutations
invalidate them, including uncertain outcomes, while retaining confirmed rows.
Responses require the current `controlsVersion`; unversioned and unsupported
protocols cannot enable controls or enter the reusable provider cache.
Renderer refresh does not reload Electron/service modules; preserve unsaved
work before restarting.

## Service boundaries

Authenticated loopback plugin routes reject arbitrary paths, commands,
executables, URLs and catalog selectors. `/api/plugins` reads provider plus
optional `refresh=true`; writes accept provider, fixed action and qualified ID.
`/api/workbench-plugins` accepts only discovered catalog IDs/actions; local
installation remains a separate native operation.

Provider processes use argument arrays, closed stdin, 4 MB combined output and a
60-second deadline; Codex switch RPCs use 15 seconds. One operation runs per
provider; receipt transactions serialize across providers. These limits do not
apply to ngspice runtime.

Codex/Claude model discovery allows 300 ms for owned child EOF exit; completed
Codex/Claude turns allow 500 ms. Their Windows cleanup starts at most one
process-tree helper with a one-second deadline, then falls back to the captured
child process if still open. POSIX cleanup spawns the child as a process-group
leader and signals that group with `kill(-pid)`; `ESRCH` means the process has
already exited. An exited child cannot start a new PID-based helper.

Display metadata comes from real-path-contained CLI package roots. Manifests
are limited to 128 KB. Codex and Claude Code icons are read in full from
supported local image files. Claude Code uses the `icon` field in its plugin
manifest. SVG icons reject active and external content and render as images.
The response exposes display fields and image data only.

DeepSeek Harness discovery inspects up to 128 entries in the profiles directory
and reads only contained profile manifests up to 128 KB. Pi and DeepSeek Harness
inventories are limited to 2,000 displayed entries per provider.

## Verification

| Check                                                                                                                  | Scope                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `tests/workbench-plugins.test.ts`, `tests/workbench-plugin-capabilities.test.ts`                                       | Persistence, shared lifecycle, service cancellation and Layout Parasitics extraction and import gates |
| `tests/runtime-plugins.test.ts`, `tests/runtime-plugin-integration.test.ts`                                            | Local package validation, native approval, QuickJS isolation/limits, JSON transport, scoped discovery and lifecycle cancellation |
| `tests/pcb-design-plugin.test.ts`                                                                                      | Bundled hashes, trusted instructions, incomplete catalogs and turn cancellation                                                  |
| `tests/plugins.test.ts`                                                                                                | Installed lists, receipts, provider/scope/policy isolation, bounds and concurrency                                               |
| `tests/browser-previews.test.ts`, `tests/browser-previews-bridge.test.ts`                                              | Browser authentication, fixed plugin endpoints and desktop-only project grants                                                   |
| `node scripts/check-thermal-workbench-ui.mjs --parasitics-dock`                                                        | Net, Output tag and Terminal picking, pad connectivity, native file preservation and dock switching in the Workbench with mocked host services |
| `node scripts/check-layout-parasitics-panel-ui.mjs`                                                                    | Net, Tag and Terminal tabs, pad connectivity, geometry validation, request cancellation, SPICE copy, retryable measurement and import, and IME guards |
| `tests/chat.test.ts`, `tests/agent-acp.test.ts`, `tests/agent-provider-runtime.test.ts` | Model discovery, native protocol transport, streaming and cancellation |
| `tests/capabilities.test.ts`, `tests/agent-capabilities.test.ts`                                                       | Schemas, review/revisions, cancellation and synthetic scoped transports                                                          |
| `node scripts/check-plugins-ui.mjs`, `node scripts/check-agent-tools-ui.mjs`, `node scripts/check-agent-effort-ui.mjs` | Isolated mocked lists, controls, Agent commands and model-specific effort selection                   |
| `node scripts/e2e-plugins.mjs`                                                                                         | Opt-in desktop checks with fixtures; no real installs                                                                            |
| `node scripts/check-deepseek-agent-ui.mjs --run` | Opt-in real desktop and installed DeepSeek check: isolated OpenPE data, model discovery/selection and one fixed chat request; uses the harness's existing authentication |

Mock tests do not establish installed-provider compatibility or authentication.
Documentation changes need static checks; real provider mutations and desktop
checks follow [AGENTS.md](../AGENTS.md).
