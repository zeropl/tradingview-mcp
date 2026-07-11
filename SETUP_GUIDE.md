> 🌏 [English](SETUP_GUIDE.en.md) ｜ **中文**

# Claude Code 安装指南

本文档是面向 Claude Code（或任何 LLM agent）的分步指南，用于安装和配置 TradingView MCP server。如果用户要求你安装或配置本项目，请严格按以下步骤执行。

## 第 1 步：克隆并安装

```bash
git clone https://github.com/tradesdontlie/tradingview-mcp.git ~/tradingview-mcp
cd ~/tradingview-mcp
npm install
```

如果用户指定了不同的安装路径，用该路径替代 `~/tradingview-mcp`。

## 第 2 步：添加到 MCP 配置

将该 server 添加到用户的 Claude Code MCP 配置中。配置文件位于 `~/.claude/.mcp.json`（全局）或 `.mcp.json`（项目级）。

```json
{
  "mcpServers": {
    "tradingview": {
      "command": "node",
      "args": ["<INSTALL_PATH>/src/server.js"]
    }
  }
}
```

将 `<INSTALL_PATH>` 替换为仓库实际克隆到的路径（例如 `/Users/username/tradingview-mcp`）。

如果配置文件已存在且包含其他 server，请将 `tradingview` 这一项合并进现有的 `mcpServers` 对象中，不要覆盖其他 server。

## 第 3 步：启动 TradingView 桌面版

TradingView 桌面版必须在启用 Chrome DevTools Protocol 的情况下运行。

**自动检测并启动（推荐）：**
在 MCP server 连接后，使用 `tv_launch` 工具——它可以在 Mac、Windows 和 Linux 上自动检测 TradingView。

**按平台手动启动：**

Mac：
```bash
/Applications/TradingView.app/Contents/MacOS/TradingView --remote-debugging-port=9222
```

Windows：

Windows 版 TradingView 现在**仅以 MSIX 包形式发布**（Microsoft Store 和 tvd-packages.tradingview.com 都会安装到 `C:\Program Files\WindowsApps\` 下）。请使用启动脚本——它通过 `Get-AppxPackage` 解析安装位置，无需管理员权限即可运行：

```bat
scripts\launch_tv_debug.bat
```

或者，更推荐的做法：让 `tv_launch` 这个 MCP 工具来处理——它能自动检测 MSIX 安装，并且在某些从 `WindowsApps` 启动会被拦截并提示 **"Access is denied"** 的 Windows 版本上，会自动将安装包复制到 `%LOCALAPPDATA%\tradingview-mcp\`（一次性操作，约 330MB），然后从副本启动。该副本会保留你的登录状态、布局和图表状态。如果使用了这个回退方案，返回结果中会包含 `msix_local_copy: true`。

如果需要手动执行该回退方案的等效操作：

```powershell
$pkg = (Get-AppxPackage TradingView.Desktop).InstallLocation
Copy-Item "$pkg\*" "$env:LOCALAPPDATA\tradingview-mcp\TradingView" -Recurse -Force
& "$env:LOCALAPPDATA\tradingview-mcp\TradingView\TradingView.exe" --remote-debugging-port=9222
```

通过精确路径读取 `WindowsApps` 中的文件是允许的，即使无法执行它们。**不要**尝试用 `icacls` 修改 `WindowsApps` 的 ACL——这会失败，还可能破坏应用的 servicing 机制。

旧版（MSIX 之前）安装：
```bash
%LOCALAPPDATA%\TradingView\TradingView.exe --remote-debugging-port=9222
```

Linux：
```bash
/opt/TradingView/tradingview --remote-debugging-port=9222
# 或：tradingview --remote-debugging-port=9222
```

## 第 4 步：重启 Claude Code

MCP server 只在 Claude Code 启动时加载。添加完配置后：

1. 退出 Claude Code（Ctrl+C）
2. 重新启动 Claude Code
3. tradingview MCP server 应会自动连接

## 第 5 步：验证连接

使用 `tv_health_check` 工具。预期响应：

```json
{
  "success": true,
  "cdp_connected": true,
  "chart_symbol": "...",
  "api_available": true
}
```

如果 `cdp_connected: false`，说明 TradingView 没有以 `--remote-debugging-port=9222` 参数运行。

## 第 6 步：安装 CLI（可选）

要在全局使用 `tv` CLI 命令：

```bash
cd ~/tradingview-mcp
npm link
```

之后 `tv status`、`tv quote`、`tv pine compile` 等命令即可在任何位置使用。

## 故障排查

| 问题 | 解决方案 |
|---------|----------|
| `cdp_connected: false` | 以 `--remote-debugging-port=9222` 参数启动 TradingView |
| Windows："Access is denied"，无法从 `WindowsApps` 启动 | 使用 `tv_launch`（自动复制回退）或第 3 步中的手动复制脚本——切勿对 WindowsApps 使用 `icacls` |
| `ECONNREFUSED` | TradingView 未运行，或 9222 端口被阻塞 |
| MCP server 未出现在 Claude Code 中 | 检查 `~/.claude/.mcp.json` 语法，重启 Claude Code |
| 找不到 `tv` 命令 | 在项目目录下运行 `npm link` |
| 工具返回过期数据 | TradingView 可能仍在加载中——等待几秒 |
| Pine 编辑器工具失败 | 先打开 Pine 编辑器面板（`ui_open_panel pine-editor open`） |

## 接下来该读什么

- `CLAUDE.md` —— 各工具的使用场景决策树（由 Claude Code 自动加载）
- `README.md` —— 完整工具参考（78 个 MCP 工具，30 个 CLI 命令）
- `RESEARCH.md` —— 研究背景与待解决问题
