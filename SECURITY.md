> 🌏 [English](SECURITY.en.md) ｜ **中文**

# 安全策略

## 报告漏洞

如果你在本项目中发现安全漏洞，请负责任地进行报告。

**邮件：** 通过 [GitHub Security Advisories](https://github.com/tradesdontlie/tradingview-mcp/security/advisories/new) 提交私密安全公告。

**请勿**为安全漏洞创建公开 issue。

## 范围

本项目通过 Chrome DevTools Protocol（`localhost:9222`）连接本地运行的 TradingView Desktop 实例。以下安全问题在报告范围内：

- 通过构造的工具输入进行代码注入
- 工具输出导致的意外数据泄露
- 凭据或会话令牌泄露
- MCP 服务器或 CLI 中可被本地利用的漏洞

## 不在范围内

- TradingView 自身的安全问题（请直接报告给 TradingView）
- Chrome DevTools Protocol 的安全问题（请报告给 Google/Chromium）
- Claude Code 或 MCP SDK 的安全问题（请报告给 Anthropic）

## 用户最佳实践

- 仅在本地（localhost）使用 `--remote-debugging-port=9222` 运行 TradingView
- 不要将端口 9222 暴露给你的网络或互联网
- 在未审查数据的情况下，不要将 `tv stream` 的输出传递给外部服务
- 保持 TradingView Desktop 和 Node.js 安装为最新版本
</content>
