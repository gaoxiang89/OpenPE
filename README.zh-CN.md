<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/openpe-lockup-dark.png">
    <img src="public/brand/openpe-lockup.png" alt="OpenPE" width="300">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/Open-Power-Electronics/OpenPE/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Open-Power-Electronics/OpenPE/ci.yml?branch=main&style=flat-square&label=CI" alt="CI status"></a>
  <a href="https://github.com/Open-Power-Electronics/OpenPE/releases"><img src="https://img.shields.io/github/v/release/Open-Power-Electronics/OpenPE?include_prereleases&style=flat-square&label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" alt="Apache-2.0 license"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20x64%20%7C%20macOS%20arm64%20%7C%20Linux%20x64-lightgrey?style=flat-square" alt="Windows x64、macOS arm64 和 Linux x64 安装包">
</p>

<p align="center">
  <a href="https://open-power-electronics.github.io/">官网</a> ·
  <a href="https://github.com/Open-Power-Electronics/OpenPE/releases">下载</a> ·
  <a href="docs/README.md">文档</a> ·
  <a href="CONTRIBUTING.md">参与贡献</a>
</p>

<p align="center">
  <a href="README.md">English</a> · <b>简体中文</b>
</p>

> 本文是 [README.md](README.md) 的简体中文翻译，两者内容保持一致。链接指向的项目文档为英文。

OpenPE 是面向电力电子工程师的开源 AI 原生桌面工作台，基于 [KiCad 10 原生工程文件](docs/FORMAT.md)。你可以与 Agent 对话，同时使用 Schematic（原理图）、Layout（PCB 布局）、Assembly（整板装配）和 Source（原生文件）编辑器。各编辑器共用同一个本地工程和撤销历史。

![OpenPE 左侧展开 Agent 对话，右侧在 EMC Flyback 布局中选中变压器 T1](assets/readme/workspace.webp)

## 与 Agent 协作

OpenPE 会自动检测本机的 Codex、Claude Code、DeepSeek Harness、Pi 和 Antigravity CLI，也支持部分桌面应用自带的 CLI。在 **Settings → Agents** 中，你可以查看检测到的路径，点击文件夹按钮选择可信的 CLI，或恢复自动检测。OpenPE 会在本机分别保存每个 Agent 的选择。请在对应的服务商应用或 CLI 中登录。

兼容的运行时可以通过限定范围的工具查看当前工程、提出原理图、PCB 和 Assembly 编辑建议，或运行受支持的仿真。在 Review（审阅）模式下，由你决定应用哪些编辑。详见 [Agent tools](docs/API.md#agent-tools)。

点击标题栏左上角的 **Toggle sidebar**（切换侧边栏）可收起或展开对话，未发送的草稿会保留。

在工作台对话中输入 `@` 可引用原理图元件、网络或图纸。点击已发送的引用可在图纸上定位该对象。在行首输入 `/` 可新建会话或停止生成。

点击 **Attach files**（添加文件）、将文件拖入输入框，或直接粘贴截图。发送前可预览图片、从 PDF 提取的文字和受支持的 UTF-8 文本文件。详见[附件限制](docs/API.md#chat-attachments)。

[Raw KiCad 模式](DESIGN.md#settings-and-appearance)在纯对话视图中发送选定的原生文件。你选择的服务商会收到你发送的提示词和上下文。

未连接 Agent 时也可以手动编辑和运行受支持的仿真。OpenPE 内置 Open CASCADE、ngspice、Pulsim、Gmsh 和 Elmer。详见[支持范围](docs/README.md#coverage-and-limits)。

## 亮点

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="assets/readme/primary-loop-schematic.webp" alt="OpenPE 原理图中高亮的原边回路，包括 C5、C6、T1、Q1 和 R4">
      <p><b>原理图与仿真。</b>编辑电路、绘制自定义符号，运行 ngspice 瞬态仿真或 Pulsim 数字控制闭环仿真。</p>
    </td>
    <td width="33%" valign="top">
      <img src="assets/readme/primary-loop-layout.webp" alt="OpenPE PCB 布局中高亮的同一组元件、走线和铺铜">
      <p><b>PCB 布局。</b>手动布局布线。在编辑器中绘制自定义封装及其三维 STEP 模型，也可以交给 Agent 绘制。</p>
    </td>
    <td width="33%" valign="top">
      <img src="assets/readme/model-cad.jpg" alt="OpenPE Assembly 渲染的整板装配，带通风槽的透明盖板下方是电路板和安装件">
      <p><b>Assembly（整板装配）。</b>查看装好元器件的三维电路板，将实体关联到 PCB 封装，手动或借助 Agent <a href="docs/EMC-FLYBACK.md#rebuild-in-assembly">设计外壳</a>。</p>
    </td>
  </tr>
</table>

## 功能

- **KiCad 10 原生文件。** 在 Source 中编辑 `.kicad_pro`、`.kicad_sch` 和 `.kicad_pcb`，保存包含配套资源的可移植工程。保存会逐字节保留未修改的原生文件。
- **本地检查和制造文件。** 无需安装 KiCad，即可运行只读 ERC、DRC 和装配规则检查（ARC），或导出受支持的 Gerber X2、Excellon 和板框 DXF。详见[设计规则](docs/DESIGN-RULES.md)和[导出范围](docs/FORMAT.md#manufacturing-export)。
- **层级原理图。** 同一张子图可多次使用，每个实例有独立的元件位号。通过图页路径或层级树切换页面，用 ERC 检查图页引脚和端口是否匹配，并将各页的封装和网络同步到 Layout。[原生层级支持范围](docs/FORMAT.md#schematic-hierarchy)
- **绘制元器件。** 在 Draw component 中，用 Symbol 绘制原理图符号，用 Footprint 绘制焊盘和封装图形，用 Model 绘制元器件的 STEP 模型。Model 与 Assembly 共用[二维草图、三维拉伸、切削与边角处理](docs/LAYOUT.md#model-cad)工具。在 Assembly 中查看整板装配。
- **元件标签与网络。** 在 **Properties → Setup** 中分配标签，再到 **Visualization → Tags** 选择标签，即可在三个编辑器中追踪导线、[PCB 走线和铺铜](docs/LAYOUT.md#tag-connections)。在 **Visualization → Nets** 中选择网络，可查看该网络的所有分支。[高亮操作说明](DESIGN.md#properties-visualization-and-selection)
- **装配文件。** 将同名的 `.FCStd` 与 KiCad 工程放在一起，也可将几何模型导出为 STEP。在 OpenPE、KiCad 和 [FreeCAD](docs/EMC-FLYBACK.md#edit-in-freecad-and-return-to-assembly) 之间切换前，请先保存并关闭当前工程。
- **装配检查。** 查看[焊盘与连接](docs/LAYOUT.md#assembly-tag-inspection)，调整高亮透明度，或在[爆炸视图](docs/LAYOUT.md#exploded-presentation)中分开查看各层和元件。设计中的位置保持不变。
- **[装配渲染](docs/LAYOUT.md#assembly-rendering-and-lifetime)。** 在 Views 中开启 Render，可直接调整采样次数、分辨率倍率和灯光角度。Settings → Render 还可设置背景和地面颜色、灯光颜色及强度。渲染完成后可导出 PNG。
- **默认本地。** 管理相互独立的工程与对话，恢复设计草稿，比较本地 Git 历史。

## 内置插件

<!-- prettier-ignore -->
| 插件                                                  | 作用                                                                             | 边界                                     |
| ----------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------- |
| [SPICE](docs/SIMULATION.md)                | 对在 Properties → Setup 中勾选 #SPICE 标签的元件运行受支持的瞬态仿真                                                   | 内置 ngspice 47；不作为生产验证          |
| [Pulsim](docs/PULSIM.md) | 为标有 #Pulsim 的元件配置激励源、采样控制模块、移相或互补 PWM，进行闭环仿真 | 支持限定范围的 RLC、二极管和理想化开关模型，不执行 MCU 固件 |
| [Layout Thermal](docs/THERMAL.md)                     | 用 Gmsh 和 Elmer 估算 PCB 稳态温度                                               | 是板温而非结温；不含气流模型             |
| [Layout Parasitics](docs/LAYOUT.md#layout-parasitics) | 查看铜网络，测量两端参数或按[元件标签批量提取路径参数](docs/LAYOUT.md#measuring-tagged-routes)，生成 SPICE 子电路或在原理图中添加可编辑的 R/L 区块 | 焊盘视为理想导体，单条路径的部分电感不等于回路电感 |
| [EMC Analysis](docs/EMC.md)                           | 检查 PCB 几何中的 EMC 风险并记录报告                                             | 属于设计评审，不给出辐射或合规结论       |
| [Power Integrity](docs/LAYOUT.md#power-integrity)     | 计算电源和回流路径的直流压降，显示负载电压、铜损以及各层的电压和电流密度分布图   | 一个理想电源和最多 16 个恒流负载         |
| [RF Layout Review](docs/PLUGINS.md#rf-ddr-and-matching-review-plugins) | 通过 `rf.reviewLayout` 检查天线净空圆、射频与干扰走线间距及参考地过孔距离 | 仅几何评审，覆盖范围有限；不给出射频性能或合规结论 |
| [DDR Layout Review](docs/PLUGINS.md#rf-ddr-and-matching-review-plugins) | 通过 `ddr.reviewLayout` 评审网络组内走线长度差、差分对偏斜/线宽及已保存参考铺铜覆盖 | 仅几何评审，不给出时序收敛或 JEDEC 合规结论 |
| [RF Matching](docs/PLUGINS.md#rf-ddr-and-matching-review-plugins) | 解析 `.s1p` S11 数据并通过 `rf.analyzeMatching` 评估集总 L/C 匹配网络 | 准静态集总模型，不含元件寄生或电磁耦合 |
| PE Layout Skill                                       | 为 Agent 提供电力电子 PCB 设计指导                                               | 仅为指导；不是自动布线器                 |

你也可以安装本地 JavaScript 插件，插件需声明输入，并可选择申请工程读取权限。详见 [plugin SDK](docs/PLUGINS.md#plugin-packages-and-sdk)。

## 安装

请从 [GitHub Releases](https://github.com/Open-Power-Electronics/OpenPE/releases) 下载 Windows x64、macOS arm64 或 Linux x64 安装包。安装包格式、系统要求和首次启动步骤见[安装指南](docs/DEVELOPMENT.md#install-the-app)。

### 从源码运行

按[源码配置指南](docs/DEVELOPMENT.md#run-from-source)安装 Node.js 和 Rust 的 WebAssembly 编译目标，准备平台资源并启动开发环境。安装包已包含编译好的 PCB 几何计算模块。

## 文档

[文档索引](docs/README.md)涵盖编辑流程、[示例工程](docs/EXAMPLES.md#catalog)、分析、原生格式和架构。

首页的 Recent 默认依次置顶 EMC Flyback 和 PFC Boost STM32，两个工程都直接位于 `examples/` 下。[PFC Boost STM32 示例](docs/PFC-BOOST-STM32.md)包含五页原理图、已布线的 PCB、倒装 Blue Pill 装配参考模型和可编辑外壳。硬件源文件按 CERN-OHL-S-2.0 许可证分发。

## 参与贡献

参阅[贡献指南](CONTRIBUTING.md)，了解如何报告问题以及 OpenPE 核心团队的代码变更流程。

## 团队

OpenPE 由来自全球多所知名高校的贡献者共同开发。

**作者：** Xiao Yang · Yukang Zhu · Wenhao Deng · Tian Xia · Chengmin Li · Dongsheng Yang · Tailin Wu

**院校：** 加州大学伯克利分校 · 加州大学洛杉矶分校 · 麻省理工学院 · 格拉斯哥大学 · 埃因霍温理工大学 · 西湖大学

## 致谢

OpenPE 基于 KiCad 文件格式、ngspice、Pulsim、Eigen、Open CASCADE、Gmsh 和 Elmer 构建，它们的许可声明位于 [`public/licenses/`](public/licenses/)。

## 许可证

[Apache-2.0](LICENSE)。第三方资源保留各自的许可证和署名。
