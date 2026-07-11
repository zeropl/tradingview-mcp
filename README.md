> 🌏 [English](README.en.md) ｜ **中文**

# TradingView MCP Bridge（中文优化版）

面向 TradingView Desktop 图表的私人 AI 助手。通过 Chrome DevTools Protocol 将 Claude Code 连接到本地运行的 TradingView 应用，实现 AI 辅助的图表分析、Pine Script 开发和工作流自动化。

## 关于本版本（tradingview-mcp-cn）

本仓库 fork 自 [tradesdontlie/tradingview-mcp](https://github.com/tradesdontlie/tradingview-mcp)，面向**中文界面 + 国内网络环境（cn.tradingview.com）+ macOS** 的用户做了适配与增强：

- **中文界面适配**：集中的双语 UI 文本表（`src/core/locale.js`），按钮/对话框/标签页匹配对 zh-Hans 界面生效；修复中文界面下按钮枚举坍缩等问题
- **更安全的 Pine 编辑器自动化**：`pine_new` 防覆盖已保存脚本、`pine_set_source` 自动备份被覆盖的源码、新增 `pine_deploy`（保存+上图+等待重算一步完成）
- **能力增强**：`alert_create_study`（给自定义指标的告警条件建警报）、`data_get_ohlcv` 翻页、`indicator_set_inputs` 支持自定义脚本、数据工具回报图表上下文（防样本失真）
- 与上游的差异全文见 [CHANGES-CN.md](CHANGES-CN.md)；通用性修复会以 PR 形式回馈上游，国内特化保留在本 fork

适合谁：TradingView 桌面版界面是中文、或使用 cn.tradingview.com 域名的用户。英文界面用户用上游或本版均可（本版的匹配是英文+中文叠加，不影响英文界面）。

> [!WARNING]
> **本工具与 TradingView Inc. 没有任何关联、背书或合作关系。** 它通过 Chrome DevTools Protocol 与你本地运行的 TradingView Desktop 应用交互。使用前请阅读[免责声明](#免责声明)。

> [!IMPORTANT]
> **需要有效的 TradingView 订阅。** 本工具不会绕过或规避任何 TradingView 付费墙或访问控制。它读取并控制的是已经在你机器上运行的 TradingView Desktop 应用。

> [!NOTE]
> **所有数据处理都在你本机进行。** 本工具不会向外部传输、存储或再分发任何 TradingView 数据。

> [!CAUTION]
> 本工具通过 Electron 调试接口访问未公开文档的 TradingView 内部 API。这些接口可能在任何 TradingView 更新中发生变化或失效，且不会事先通知。如果稳定性对你很重要，请锁定 TradingView Desktop 的版本。

## 工作原理（以及为什么运行它是安全的）

本工具不会连接 TradingView 的服务器、修改任何 TradingView 文件，也不会拦截任何网络流量。它只通过 Chrome DevTools Protocol (CDP) 与你本地运行的 TradingView Desktop 实例通信——这是 Google 为所有基于 Chromium/Electron 的应用内置的标准调试接口，VS Code、Slack、Discord 等应用同样具备。

调试端口默认是关闭的，必须由你通过标准 Chromium 参数（`--remote-debugging-port=9222`）显式启用。不做这一步操作，任何事情都不会发生。

## 本工具不会做的事

- 连接 TradingView 的服务器或 API
- 存储、传输或再分发任何市场数据
- 在没有有效 TradingView 订阅和已安装 Desktop 应用的情况下工作
- 绕过任何 TradingView 付费墙或访问限制
- 执行真实交易（仅图表交互）
- 在 TradingView 改变其内部 Electron 结构后继续正常工作

## 研究背景

本项目探索一个开放的研究问题：**基于 LLM 的智能体如何与专业交易界面交互，从而辅助人类决策？**

具体而言，它探讨：

- 结构化工具 API（MCP）如何在 LLM 与有状态的桌面金融应用之间建立桥梁
- 当智能体操作实时图表数据时，会出现哪些延迟、上下文和可靠性方面的约束
- 智能体如何处理模糊的金融 UI 状态（例如解读 Pine Script 输出、读取指标表格）
- 自然语言是否是图表导航和 Pine Script 开发的有效交互方式
- LLM 智能体在实时数据环境中运行时的失效模式

这不是一个交易机器人。它是一个接口层，让交易应用对 LLM 智能体变得可理解，使研究者和开发者能够研究人机协作在金融工作流中的应用。

关于开放问题、发现和相关工作，参见 [RESEARCH.md](RESEARCH.md)。

## 前置条件

- **TradingView Desktop 应用**（实时数据需要付费订阅）
- **Node.js 18+**
- **Claude Code**（支持 MCP 工具）或任意终端（用于 CLI）
- **macOS、Windows 或 Linux**

## 功能一览

让你的 AI 助手能够"看到"并"操作"你自己的图表：

- **Pine Script 开发** — 在 AI 辅助下编写、注入、编译、调试并迭代脚本
- **图表导航** — 切换商品代码、周期，缩放到指定日期，添加/移除指标
- **可视化分析** — 读取图表的指标值、价格水平和标注
- **图表绘图** — 趋势线、水平线、矩形、文本标注
- **管理警报** — 创建、列出、删除价格警报
- **回放练习** — 逐根 K 线步进历史数据，练习进出场
- **截图** — 捕获图表状态供 AI 进行视觉分析
- **多窗格布局** — 设置 2x2、3x1 等网格，每个窗格显示不同商品代码
- **监控图表** — 从本地运行的图表流式输出 JSONL，供本地监控脚本使用
- **CLI 访问** — 每个 MCP 工具同时也是一个 `tv` CLI 命令，输出 JSON，便于管道操作
- **启动 TradingView** — 在任意平台自动检测并以调试模式启动

## 用 Claude Code 安装

把下面这段话粘贴给 Claude Code，它会处理剩下的一切：

> Install the TradingView MCP server. Clone https://github.com/tradesdontlie/tradingview-mcp.git, run npm install, add it to my MCP config at ~/.claude/.mcp.json, and launch TradingView with the debug port. Then verify the connection with tv_health_check.

或者按照下面的手动步骤操作。

## 快速开始

### 1. 安装

```bash
git clone https://github.com/tradesdontlie/tradingview-mcp.git
cd tradingview-mcp
npm install
```

### 2. 以 CDP 模式启动 TradingView

TradingView Desktop 必须在端口 9222 上启用 Chrome DevTools Protocol 的情况下运行。

**Mac：**
```bash
./scripts/launch_tv_debug_mac.sh
```

**Windows：**
```bash
scripts\launch_tv_debug.bat
```

**Linux：**
```bash
./scripts/launch_tv_debug_linux.sh
```

**或在任意平台手动启动：**
```bash
/path/to/TradingView --remote-debugging-port=9222
```

**或使用 MCP 工具**（自动检测你的安装位置）：
> "Use tv_launch to start TradingView in debug mode"

### 3. 添加到 Claude Code

添加到你的 Claude Code MCP 配置中（`~/.claude/.mcp.json` 或项目下的 `.mcp.json`）：

```json
{
  "mcpServers": {
    "tradingview": {
      "command": "node",
      "args": ["/path/to/tradingview-mcp/src/server.js"]
    }
  }
}
```

将 `/path/to/tradingview-mcp` 替换为你的实际路径。

### 4. 验证

问 Claude：*"Use tv_health_check to verify TradingView is connected"*

## CLI

每个 MCP 工具同时也可以作为 `tv` CLI 命令使用。所有输出均为 JSON，便于配合 `jq` 使用管道。

```bash
# 全局安装（可选）
npm link

# 或直接运行
node src/cli/index.js <command>
```

### 快速示例

```bash
tv status                          # 检查连接
tv quote                           # 当前价格
tv symbol AAPL                     # 切换商品代码
tv ohlcv --summary                 # 价格摘要
tv screenshot -r chart             # 截图图表
tv pine compile                    # 编译 Pine Script
tv pane layout 2x2                 # 4 图网格
tv pane symbol 1 ES1!              # 设置窗格的商品代码
tv stream quote | jq '.close'      # 监控价格变化
```

### 全部命令

```
tv status / launch / state / symbol / timeframe / type / info / search
tv quote / ohlcv / values
tv data lines/labels/tables/boxes/strategy/trades/equity/depth/indicator
tv pine get/set/compile/analyze/check/save/new/open/list/errors/console
tv draw shape/list/get/remove/clear
tv alert list/create/delete
tv watchlist get/add
tv indicator add/remove/toggle/set/get
tv layout list/switch
tv pane list/layout/focus/symbol
tv tab list/new/close/switch
tv replay start/step/stop/status/autoplay/trade
tv stream quote/bars/values/lines/labels/tables/all
tv ui click/keyboard/hover/scroll/find/eval/type/panel/fullscreen/mouse
tv screenshot / discover / ui-state / range / scroll
```

## 流式输出

`tv stream` 系列命令通过本机 localhost 上的 Chrome DevTools Protocol，按固定间隔轮询你本地运行的 TradingView Desktop 实例。

不会连接到 TradingView 的服务器。所有数据都保留在你的机器上。

> [!WARNING]
> 无论数据来源如何，以编程方式消费 TradingView 数据都可能与其使用条款相冲突。你需自行承担确保使用行为合规的责任。

```bash
tv stream quote                          # 价格跳动监控
tv stream bars                           # 逐根 K 线更新
tv stream values                         # 指标值监控
tv stream lines --filter "NY Levels"     # 价格水平监控
tv stream tables --filter Profiler       # 表格数据监控
tv stream all                            # 一次监控所有窗格（多商品代码）
```

## Claude 如何知道该用哪个工具

Claude 在此项目中工作时会自动读取 [`CLAUDE.md`](CLAUDE.md)，其中包含完整的决策树：

| 你说... | Claude 使用... |
|------------|---------------|
| "What's on my chart?"（我的图表上有什么？） | `chart_get_state` → `data_get_study_values` → `quote_get` |
| "What levels are showing?"（显示了哪些价位？） | `data_get_pine_lines` → `data_get_pine_labels` |
| "Read the session table"（读取时段表格） | `data_get_pine_tables`（带 `study_filter`） |
| "Give me a full analysis"（给我一份完整分析） | `quote_get` → `data_get_study_values` → `data_get_pine_lines` → `data_get_pine_labels` → `data_get_pine_tables` → `data_get_ohlcv`（摘要）→ `capture_screenshot` |
| "Switch to AAPL daily"（切换到 AAPL 日线） | `chart_set_symbol` → `chart_set_timeframe` |
| "Write a Pine Script for..."（写一段 Pine Script...） | `pine_set_source` → `pine_smart_compile` → `pine_get_errors` |
| "Start replay at March 1st"（从 3 月 1 日开始回放） | `replay_start` → `replay_step` → `replay_trade` |
| "Set up a 4-chart grid"（设置 4 图网格） | `pane_set_layout` → 为每个窗格调用 `pane_set_symbol` |
| "Draw a level at 24500"（在 24500 画一条线） | `draw_shape`（horizontal_line） |
| "Take a screenshot"（截个图） | `capture_screenshot` |

## 工具参考（78 个 MCP 工具）

### 图表读取

| 工具 | 何时使用 | 输出体积 |
|------|------------|-------------|
| `chart_get_state` | 首次调用——获取商品代码、周期、所有指标名称 + ID | ~500B |
| `data_get_study_values` | 读取所有指标当前的 RSI、MACD、BB、EMA 值 | ~500B |
| `quote_get` | 获取最新价格、OHLC、成交量 | ~200B |
| `data_get_ohlcv` | 获取价格 K 线。需要紧凑统计时**使用 `summary: true`** | 500B（摘要）/ 8KB（100 根 K 线） |

### 自定义指标数据（Pine 绘图）

读取任意可见 Pine 指标输出的 `line.new()`、`label.new()`、`table.new()`、`box.new()`。

| 工具 | 何时使用 | 输出体积 |
|------|------------|-------------|
| `data_get_pine_lines` | 读取水平价位（支撑/阻力、时段价位） | ~1-3KB |
| `data_get_pine_labels` | 读取文本标注 + 价格（"PDH 24550"、"Bias Long"） | ~2-5KB |
| `data_get_pine_tables` | 读取数据表格（时段统计、分析仪表盘） | ~1-4KB |
| `data_get_pine_boxes` | 读取价格区域/区间，格式为 {high, low} 对 | ~1-2KB |

**务必使用 `study_filter`** 来锁定特定指标：`study_filter: "Profiler"`。

### 图表控制

| 工具 | 作用 |
|------|-------------|
| `chart_set_symbol` | 更改商品代码（BTCUSD、AAPL、ES1!、NYMEX:CL1!） |
| `chart_set_timeframe` | 更改周期（1、5、15、60、D、W、M） |
| `chart_set_type` | 更改样式（Candles、HeikinAshi、Line、Area、Renko） |
| `chart_manage_indicator` | 添加/移除指标。**使用完整名称**："Relative Strength Index" 而非 "RSI" |
| `chart_scroll_to_date` | 跳转到指定日期（ISO 格式："2025-01-15"） |
| `chart_set_visible_range` | 缩放到精确区间（unix 时间戳） |
| `symbol_info` / `symbol_search` | 商品代码元数据与搜索 |
| `indicator_set_inputs` / `indicator_toggle_visibility` | 更改指标设置，显示/隐藏 |

### 多窗格布局

| 工具 | 作用 |
|------|-------------|
| `pane_list` | 列出所有窗格及其商品代码和活动状态 |
| `pane_set_layout` | 更改网格：`s`、`2h`、`2v`、`2x2`、`4`、`6`、`8` |
| `pane_focus` | 按索引聚焦特定窗格 |
| `pane_set_symbol` | 为任意窗格设置商品代码 |

### 标签页管理

| 工具 | 作用 |
|------|-------------|
| `tab_list` | 列出已打开的图表标签页 |
| `tab_new` / `tab_close` | 打开/关闭标签页 |
| `tab_switch` | 按索引切换标签页 |

### Pine Script 开发

| 工具 | 步骤 |
|------|------|
| `pine_set_source` | 1. 将代码注入编辑器 |
| `pine_smart_compile` | 2. 自动检测并编译，同时检查错误 |
| `pine_get_errors` | 3. 读取编译错误（如有） |
| `pine_get_console` | 4. 读取 log.info() 输出 |
| `pine_save` | 5. 保存到 TradingView 云端 |
| `pine_get_source` | 读取当前脚本（**警告：复杂脚本可能超过 200KB**） |
| `pine_new` | 创建空白指标/策略/库 |
| `pine_open` / `pine_list_scripts` | 打开或列出已保存的脚本 |
| `pine_analyze` | 离线静态分析（无需图表） |
| `pine_check` | 服务端编译检查（无需图表） |

### 回放模式

| 工具 | 步骤 |
|------|------|
| `replay_start` | 从某个日期进入回放 |
| `replay_step` | 前进一根 K 线 |
| `replay_autoplay` | 自动前进（以毫秒为单位设置速度） |
| `replay_trade` | 买入/卖出/平仓 |
| `replay_status` | 查看仓位、盈亏、日期 |
| `replay_stop` | 返回实时行情 |

### 绘图、警报、UI 自动化

| 工具 | 作用 |
|------|-------------|
| `draw_shape` | 绘制 horizontal_line、trend_line、rectangle、text |
| `draw_list` / `draw_remove_one` / `draw_clear` | 管理绘图 |
| `alert_create` / `alert_list` / `alert_delete` | 管理价格警报 |
| `capture_screenshot` | 截图（区域：full、chart、strategy_tester） |
| `batch_run` | 跨多个商品代码/周期运行操作 |
| `watchlist_get` / `watchlist_add` | 读取/修改自选列表 |
| `layout_list` / `layout_switch` | 管理已保存的布局 |
| `ui_open_panel` / `ui_click` / `ui_evaluate` | UI 自动化 |
| `tv_launch` / `tv_health_check` / `tv_discover` | 连接管理 |

## 上下文管理

工具默认返回紧凑输出以最小化上下文占用。对于典型的"分析我的图表"工作流，总上下文约为 5-10KB，而非约 80KB。

| 特性 | 如何节省上下文 |
|---------|---------------------|
| Pine 线 | 仅返回去重后的价位，而非每一个线对象 |
| Pine 标签 | 每个脚本(指标)最多 50 条，仅含文本+价格 |
| Pine 表格 | 预格式化的行字符串，不含单元格元数据 |
| Pine 区域 | 仅返回去重后的 {high, low} 区间 |
| OHLCV 摘要模式 | 统计数据 + 最后 5 根 K 线，而非全部 K 线 |
| 指标输入 | 加密/编码的数据块自动过滤 |
| `verbose: true` | 传给任意 pine 工具，在需要时获取带 ID/颜色的原始数据 |
| `study_filter` | 锁定单个指标，而非扫描全部 |

## 在你的系统中查找 TradingView

启动脚本和 `tv_launch` 会自动检测 TradingView。如果自动检测失败：

| 平台 | 常见位置 |
|----------|-----------------|
| **Mac** | `/Applications/TradingView.app/Contents/MacOS/TradingView` |
| **Windows** | `%LOCALAPPDATA%\TradingView\TradingView.exe`、`%PROGRAMFILES%\WindowsApps\TradingView*\TradingView.exe` |
| **Linux** | `/opt/TradingView/tradingview`、`~/.local/share/TradingView/TradingView`、`/snap/tradingview/current/tradingview` |

关键参数：`--remote-debugging-port=9222`

## 测试

```bash
# 需要 TradingView 在 --remote-debugging-port=9222 下运行
npm test
```

29 个测试，覆盖：Pine Script 静态分析、服务端编译、以及 CLI 路由。

## 架构

```
Claude Code  ←→  MCP Server (stdio)  ←→  CDP (port 9222)  ←→  TradingView Desktop (Electron)
```

- **传输层**：MCP over stdio（78 个工具）+ CLI（`tv` 命令，30 个命令，66 个子命令）
- **连接方式**：localhost:9222 上的 Chrome DevTools Protocol
- **流式输出**：带去重的轮询-差分循环，向 stdout 输出 JSONL
- **无其他依赖**，仅依赖 `@modelcontextprotocol/sdk` 和 `chrome-remote-interface`

## 版权声明

本项目与以下各方没有任何关联、背书或合作关系：
- **TradingView Inc.** — TradingView 是 TradingView Inc. 的商标。
- **Anthropic** — Claude 与 Claude Code 是 Anthropic, PBC 的商标。

本工具是一个独立的 MCP 服务器，通过标准 MCP 协议连接到 Claude Code。它不包含也不修改任何 Anthropic 软件。

## 免责声明

本项目仅供**个人、教育及研究用途**。

**本工具的工作方式：** 本工具使用 Chrome DevTools Protocol (CDP)，这是内置于基于 Chromium 的应用中的标准调试接口。它不会逆向工程任何 TradingView 专有协议，不会连接 TradingView 的服务器，也不会绕过任何访问控制。调试端口必须由用户通过标准 Chromium 命令行参数（`--remote-debugging-port=9222`）显式启用。

使用本软件即表示你确认并同意：

1. **你自行负责**确保你对本工具的使用符合 [TradingView 的使用条款](https://www.tradingview.com/policies/)及所有适用法律。
2. TradingView 的使用条款**限制对其平台和数据进行自动化数据采集、抓取以及非展示性用途**。本工具使用 Chrome DevTools Protocol 以编程方式与 TradingView Desktop 应用交互，这可能与上述条款相冲突。
3. **你承担使用本工具的一切风险。** 作者不对因使用本工具而导致的任何账号封禁、暂停、法律诉讼或其他后果负责。
4. 本工具**不得用于**，包括但不限于：
   - 再分发、转售或商业化利用 TradingView 的市场数据
   - 规避 TradingView 的访问控制或订阅限制
   - 使用提取的数据执行自动化交易或算法决策
   - 侵犯 Pine Script 脚本(指标)作者的知识产权
   - 连接 TradingView 的服务器或基础设施（所有访问均通过本地运行的 Desktop 应用完成）
5. 流式功能仅监控你本地运行的 TradingView Desktop 实例。它不会连接 TradingView 的服务器，也不会从 TradingView 的基础设施中提取数据。
6. 通过本工具获取的市场数据仍受交易所及数据提供方的许可条款约束。**不得再分发、存储或商业化利用通过本工具获取的任何数据。**
7. 本工具访问的是内部的、未公开文档的 TradingView 应用接口，这些接口可能随时发生变化或失效，且不会事先通知。

**使用风险自负。** 如果你不确定你的预期用途是否符合 TradingView 的条款，请不要使用本工具。

## 许可证

MIT — 详见 [LICENSE](LICENSE)。

MIT 许可证仅适用于本项目的源代码。它不授予任何关于 TradingView 软件、数据、商标或知识产权的权利。
