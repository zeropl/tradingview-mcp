> 🌏 [English](CONTRIBUTING.en.md) ｜ **中文**

# Contributing

感谢你对 tradingview-mcp-cn 项目感兴趣并愿意贡献代码。

## 范围

本工具是 Claude Code 与运行在你本机上的 TradingView Desktop 应用之间的**本地桥接**。所有贡献都必须保持在这个范围内。

### 属于范围内

- 提升现有工具的可靠性(更好的选择器、错误处理、超时机制)
- 添加与现有 MCP 工具能力对应的 CLI 命令
- 缺陷修复与测试覆盖
- 文档改进
- Pine Script 开发工作流增强
- 针对本地运行的 Desktop 应用的 UI 自动化

### 不属于范围

贡献**不得**添加以下类型的功能:

- **直接连接 TradingView 的服务器** —— 所有数据访问都必须通过本地运行的 Desktop 应用经由 CDP 完成
- **绕过身份验证或订阅限制** —— 本工具要求使用有效的 TradingView 账号和订阅
- **抓取、缓存或再分发行情数据** —— 不做数据存储,不建数据库,不将价格数据导出为 CSV
- **实现自动化交易或订单执行** —— 这是一个图表阅读/开发工具,不是交易机器人框架
- **逆向工程或再分发 TradingView 的专有代码** —— 不捆绑 TradingView 源代码,不包含图表库代码
- **访问其他用户的数据** —— 他人的私有脚本、自选列表或账户信息

以下内容同样不属于本仓库范围,请保留在你自己的 fork 或仓库中:

- **个人交易配置** —— `rules.json` 因此被加入 gitignore;自选列表/扫描器配置、布局以及个人的 `.mcp.json` 文件应留在你本机,而不是提交到仓库
- **Pine Script 策略/指标** —— 除非是测试所需的最小化 fixture
- **构建在本桥接之上的交易机器人、信号仪表盘或策略层** —— 本桥接对你如何交易保持中立,如果希望你的项目从 README 中被链接,请开一个 Discussion

如果你不确定某个功能是否属于范围内,请先开一个 issue 讨论,再提交 PR。

## 开发

```bash
npm install
npm run lint      # eslint —— no-undef 检查能捕获未完成的重构
npm run test:unit # 离线单元测试(无需 TradingView)
npm run test:e2e  # 需要 TradingView 在 9222 端口开启 CDP 并运行中
tv status         # 验证 CDP 连接(TradingView 必须正在运行)
```

核心函数接受一个可选的 `_deps` 参数,通过 `_resolve(_deps)` 解析,以便进行单元测试 —— 具体模式参见 `src/core/replay.js` 或 `src/core/health.js`。

## Pull Requests

- 保持改动聚焦 —— 每个 PR 只做一个功能或修复;打包提交(修复 + 配置 + 文档)的 PR 通常会被关闭,转而采用最小化的等价拆分版本
- **写代码前先搜索已开启的 PR** —— 这里的一些常见 bug 已经吸引了 20 多个重复修复;如果已有 PR 覆盖了该问题,请在那条 PR 下评论,而不是另开一个
- 尽可能为新功能添加测试
- 确保 `npm run lint` 与 `npm run test:unit` 通过
- 提交前请在真实运行的 TradingView Desktop 实例上测试,并在 PR 正文中准确描述你运行了什么、观察到了什么 —— 带有真实验证记录的 PR 会更快被合并

## Bug 报告

请包含:操作系统、TradingView Desktop 版本及安装方式(安装包 vs Microsoft Store/MSIX)、精确的工具调用及其完整 JSON 结果,以及 `tv_health_check` 的输出。没有复现细节的一行式问题将被关闭。
