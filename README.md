<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/openpe-lockup-dark.png">
    <img src="public/brand/openpe-lockup.png" alt="OpenPE" width="260">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/Open-Power-Electronics/OpenPE/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Open-Power-Electronics/OpenPE/ci.yml?branch=main&style=flat-square&label=CI" alt="CI status"></a>
  <a href="https://github.com/Open-Power-Electronics/OpenPE/releases"><img src="https://img.shields.io/github/v/release/Open-Power-Electronics/OpenPE?include_prereleases&style=flat-square&label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" alt="Apache-2.0 license"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20x64%20%7C%20macOS%20arm64%20%7C%20Linux%20x64-lightgrey?style=flat-square" alt="Windows x64, macOS arm64 and Linux x64 installers">
</p>

<p align="center">
  <a href="https://open-power-electronics.github.io/">Website</a> ·
  <a href="https://github.com/Open-Power-Electronics/OpenPE/releases">Download</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <b>English</b> · <a href="README.zh-CN.md">简体中文</a>
</p>

OpenPE is an open-source, AI-native desktop workbench for power electronics engineers, built on [native KiCad 10 project files](docs/FORMAT.md). Work with an Agent alongside the Schematic, Layout, Assembly and Source editors. The editors share one local project and undo history.

![OpenPE with the Agent sidebar open on the left and transformer T1 selected in the EMC Flyback layout](assets/readme/workspace.webp)

## Work with an Agent

OpenPE detects local CLIs for Codex, Claude Code, DeepSeek Harness, Pi and Antigravity, including selected desktop installations. In **Settings → Agents**, check the detected path, choose a trusted CLI with the folder button or restore automatic detection. OpenPE remembers each selection on this computer. Sign in through the provider.

Compatible runtimes use scoped tools to inspect the open project and propose schematic, PCB and Assembly edits or run supported simulations. In Review mode you decide which proposed edits to apply. See [Agent tools](docs/API.md#agent-tools).

Use **Toggle sidebar** in the top-left corner of the title bar to hide or show the conversation without losing your draft.

In Workbench chat, type `@` to reference a schematic component, net or sheet. Click a sent reference to locate it on the drawing. Type `/` at the start of a line to start a new session or stop generation.

Select **Attach files**, drop files into the composer or paste a screenshot. Preview images, extracted PDF text and supported UTF-8 files before sending. [Attachment limits](docs/API.md#chat-attachments) apply.

[Raw KiCad mode](DESIGN.md#settings-and-appearance) sends selected native files from a chat-only view. The provider you choose receives the prompts and context you send.

Manual editing and supported simulation also work without an Agent. OpenPE bundles Open CASCADE, ngspice, Pulsim, Gmsh and Elmer. See the [supported scope](docs/README.md#coverage-and-limits).

## Highlights

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="assets/readme/primary-loop-schematic.webp" alt="OpenPE schematic with C5, C6, T1, Q1 and R4 highlighted in the primary loop">
      <p><b>Schematic and simulation.</b> Edit circuits, draw custom symbols and run ngspice transients or sampled control loops with Pulsim.</p>
    </td>
    <td width="33%" valign="top">
      <img src="assets/readme/primary-loop-layout.webp" alt="OpenPE PCB layout with the same five components, traces and copper pours highlighted">
      <p><b>PCB layout.</b> Place and route the board manually. Draw custom footprints and their 3D STEP models in the editor or with an Agent.</p>
    </td>
    <td width="33%" valign="top">
      <img src="assets/readme/model-cad.jpg" alt="OpenPE Assembly render of the populated board and mounting hardware under a transparent vented cover">
      <p><b>Assembly.</b> Inspect the populated board in 3D, link solids to footprints and <a href="docs/EMC-FLYBACK.md#rebuild-in-assembly">design an enclosure</a> manually or with an Agent.</p>
    </td>
  </tr>
</table>

## Features

- **Native KiCad 10 files.** Edit `.kicad_pro`, `.kicad_sch` and `.kicad_pcb` in Source and save a portable project with its supporting assets. Save retains the bytes of unchanged native files.
- **Local checks and fabrication files.** Run read-only ERC, DRC and Assembly Rule Check (ARC) and export supported Gerber X2, Excellon and board-outline DXF files without installing KiCad. See the [design rules](docs/DESIGN-RULES.md) and [export coverage](docs/FORMAT.md#manufacturing-export).
- **Hierarchical schematics.** Reuse a child sheet with separate component references for each instance. Navigate by path or tree, check pin and port mismatches in ERC, and synchronize packages and nets across sheets into Layout. [Native hierarchy limits](docs/FORMAT.md#schematic-hierarchy)
- **Draw component.** Use Symbol for the schematic symbol, Footprint for pads and artwork, and Model for the component’s STEP geometry. Model and Assembly share [2D sketching, 3D extrusion, cuts and edge treatments](docs/LAYOUT.md#model-cad). Inspect the populated board in Assembly.
- **Tags and nets.** Assign tags in **Properties → Setup**, then select a tag in **Visualization → Tags** to follow wires, [PCB traces and pours](docs/LAYOUT.md#tag-connections) across all three editors. Select a net in **Visualization → Nets** to inspect all its branches. [Highlight controls](DESIGN.md#properties-visualization-and-selection)
- **Assembly files.** Keep the matching `.FCStd` beside the KiCad project, or export geometry as STEP. Save and close the project before switching between OpenPE, KiCad and [FreeCAD](docs/EMC-FLYBACK.md#edit-in-freecad-and-return-to-assembly).
- **Assembly inspection.** Inspect [pads and connections](docs/LAYOUT.md#assembly-tag-inspection), adjust highlight transparency or [separate the layers and components](docs/LAYOUT.md#exploded-presentation) without moving the design.
- **[Assembly rendering](docs/LAYOUT.md#assembly-rendering-and-lifetime).** Turn on Render in Views to adjust samples, resolution scale and light rotation. Settings → Render also controls studio colours and light intensity. Export the finished view as a PNG.
- **Local by default.** Manage independent projects and conversations, recover design drafts and compare local Git history.

## Built-in plugins

<!-- prettier-ignore -->
| Plugin                                                | What it does                                                                                                                               | Limits                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| [SPICE](docs/SIMULATION.md)                | Runs supported transients for components tagged #SPICE in Properties → Setup                                                                                              | Bundled ngspice 47; not production validation                 |
| [Pulsim](docs/PULSIM.md) | Simulates components tagged #Pulsim with programmable sources, sampled control blocks and phased or complementary PWM | Bounded RLC, diode and idealized switch models. No MCU firmware execution |
| [Layout Thermal](docs/THERMAL.md)                     | Estimates steady PCB temperature with Gmsh and Elmer                                                                                       | Board temperature, not junction temperature; no airflow model |
| [Layout Parasitics](docs/LAYOUT.md#layout-parasitics) | Inspects copper networks, measures terminal pairs or [tagged routes](docs/LAYOUT.md#measuring-tagged-routes) and produces SPICE subcircuits or editable schematic R/L blocks | Ideal pads. Pair measurements do not give loop inductance.    |
| [EMC Analysis](docs/EMC.md)                           | Reviews PCB geometry for EMC risks and records reports                                                                                     | A design review, not an emission or compliance verdict        |
| [Power Integrity](docs/LAYOUT.md#power-integrity)     | Solves DC voltage drop on the supply and return paths and shows load voltages, copper loss and per-layer voltage and current density maps  | One ideal source and up to 16 constant-current loads          |
| [RF Layout Review](docs/PLUGINS.md#rf-ddr-and-matching-review-plugins) | Checks antenna keepout circles, RF-to-aggressor track clearance and reference-via distance via `rf.reviewLayout` | Geometric review only; partial coverage; no RF or compliance verdict |
| [DDR Layout Review](docs/PLUGINS.md#rf-ddr-and-matching-review-plugins) | Reviews net-group length spread, pair skew/width and saved reference-plane coverage via `ddr.reviewLayout` | Geometric review only; no timing closure or JEDEC verdict |
| [RF Matching](docs/PLUGINS.md#rf-ddr-and-matching-review-plugins) | Parses `.s1p` S11 data and evaluates lumped L/C matching networks via `rf.analyzeMatching` | Quasi-static lumped models; no component parasitics or EM coupling |
| PE Layout Skill                                       | Gives Agents power-electronics PCB design guidance                                                                                         | Guidance only; not an autorouter                              |

You can also install a local JavaScript plugin with declared inputs and optional project read access. See the [plugin SDK](docs/PLUGINS.md#plugin-packages-and-sdk).

## Install

Download the Windows x64, macOS arm64 or Linux x64 installer from [GitHub Releases](https://github.com/Open-Power-Electronics/OpenPE/releases). See the [installation guide](docs/DEVELOPMENT.md#install-the-app) for package formats, system requirements and first launch.

### Run from source

Follow the [source setup](docs/DEVELOPMENT.md#run-from-source) to install Node.js and the Rust WebAssembly target, prepare platform resources and start development. Installers include the compiled PCB geometry module.

## Documentation

The [documentation index](docs/README.md) covers editing workflows, [example projects](docs/EXAMPLES.md#catalog), analysis, native formats and architecture.

Home pins EMC Flyback and PFC Boost STM32 at the top of Recent by default. Both projects live directly under `examples/`. The [PFC Boost STM32 example](docs/PFC-BOOST-STM32.md) includes five schematic sheets, a routed board, an inverted Blue Pill fit model and an editable enclosure. Its hardware source is distributed under CERN-OHL-S-2.0.

## Contributing

See [Contributing](CONTRIBUTING.md) to report issues or learn how the OpenPE core team handles code changes.

## Team

OpenPE is developed by contributors from leading universities around the world.

**Authors:** Xiao Yang · Yukang Zhu · Wenhao Deng · Tian Xia · Chengmin Li · Dongsheng Yang · Tailin Wu

**Universities:** University of California, Berkeley · University of California, Los Angeles · Massachusetts Institute of Technology · University of Glasgow · Eindhoven University of Technology · Westlake University

## Acknowledgements

OpenPE builds on KiCad file formats, ngspice, Pulsim, Eigen, Open CASCADE, Gmsh and Elmer. Their notices are in [`public/licenses/`](public/licenses/).

## License

[Apache-2.0](LICENSE). Third-party assets retain their licenses and attribution.
