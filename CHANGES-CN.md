# 相对上游的改动说明（tradingview-mcp-cn）

> 本项目 fork 自 [tradesdontlie/tradingview-mcp](https://github.com/tradesdontlie/tradingview-mcp)，基线为上游 `main` 分支（合并 PR #335 之后）。
> 本文件列出中文版相对上游的**全部代码改动**，方便你判断升级内容与回溯来源。所有改动均保留上游的 MIT 许可与免责声明。

## 一句话总结

上游在**非英文界面（尤其中文）和 macOS 上**驱动 Pine 编辑器不稳定，且缺少几个自动化必需的安全护栏与工具。本 fork 修复了这些问题，并新增 2 个工具。功能性的 TradingView API 地址一律未改动。

---

## 一、界面与平台适配（分支 `fix/pine-editor-visible-instance-cn-locale`）

面向 `cn.tradingview.com` 与 macOS 桌面端的稳定性修复，全部集中在 `src/core/pine.js`：

1. **优先定位可见的 Monaco 实例。** 编辑器面板在右侧栏与底部面板之间来回停靠时，页面会残留一个隐藏的旧 `.pine-editor-monaco` 实例。上游取第一个匹配，导致读写静默落到隐藏实例上——用户看到的代码没变，实际改的是另一个。现在始终选择**可见**的容器与编辑器。
2. **按钮匹配兼容中文界面。** 上游的 `/^add to chart$/i` 等正则在中文界面永不命中（中文显示"添加到图表 / 更新于图表 / 保存并添加到图表"），导致 `pine_smart_compile` 永远降级为纯保存、`study_added` 恒为 false。现在同时匹配英文与中文文案。
3. **macOS 快捷键使用 Cmd。** CDP 修饰位 `2`（Ctrl）在 Mac 上是空操作，而 TradingView 用 Cmd+Enter / Cmd+S。现在按平台自动选择（macOS 用 Meta）。
4. **键盘回退前先聚焦编辑器。** CDP 合成点击不会移动 DOM 焦点，紧凑的底部编辑器隐藏工具栏时，回退的快捷键落在 `<body>` 上什么也没做。现在先聚焦可见的 Monaco textarea。
5. **自动确认保存对话框。** 未保存脚本"添加到图表"时会弹"保存后再添加"对话框，`compile` / `smartCompile` / `save` 现在自动点击确认（Save/保存），并在结果里返回 `save_dialog_confirmed`。

---

## 二、安全护栏与部署工具（分支 `feat/p0-safety-improvements`）

针对自动化中真实发生过的数据事故：

1. **`pine_new` 拒绝覆盖已保存脚本。** 上游的 `pine_new` 只是把当前编辑器内容替换掉；若当前挂的是已保存脚本，随后的编译会**原地改写云端文件和图上指标**。现在检测到编辑器绑定的是已保存脚本时，走真正的"打开脚本 → 新建"菜单，无法新建则明确报错，绝不静默覆盖。
2. **`pine_set_source` 自动备份。** 覆盖前先读回旧源码，通过返回值里的 `previous_source`（超长时落盘为临时文件路径）交还，误覆盖可随时还原。
3. **新增 `pine_deploy` 工具。** 一步完成"保存 → 添加/更新到图表 → **轮询等待指标重算完成**"，返回 `deploy_status`（ok / compile_error / study_error / timeout）。替代此前"编译 + 盲等若干秒 + 重读标签"的手工流水线。
4. **数据读取回报图表上下文。** `data_get_ohlcv` 与 `data_get_pine_*` 系列在返回中新增 `chart_symbol` / `chart_bar_count` / `chart_first_bar_date`，便于调用方发现图表商品代码被意外切换导致的样本失真。

---

## 三、能力补齐（分支 `feat/p1-capability-gaps`）

1. **`data_get_ohlcv` 支持翻页。** 新增 `offset` 参数（从最新一根 K 线往回跳过的根数），并返回 `bars_before_window`，可越过 500 根上限翻页读取更长历史，无需再用 Pine 标签导出。
2. **`indicator_set_inputs` 支持自定义脚本。** 自定义 Pine 脚本的用户输入是不透明 id（`in_0` / `in_1` …），且混有编译内部字段。上游只按 id 匹配，用人类可读名称寻址时会静默返回空——即"对自定义脚本无效"的表象。现在按 id **或** metaInfo 名称匹配、跳过编译内部字段、无匹配时返回可用输入清单。

---

## 四、新增工具（分支 `feat/study-alerts`）

1. **`alert_create_study`：为 Pine 指标的 `alertcondition()` 创建警报。** 上游的 `alert_create` 只支持价格警报；给自定义指标的告警条件建警报此前只能手动操作对话框。新工具从图表模型枚举指标及其告警条件，直接向 `pricealerts` 接口提交与桌面端一致的 `alert_cond` 载荷。省略 `condition` 参数即列出图上所有带告警条件的指标。

---

## 五、中文界面文本集中化（`cn-release` 直接提交）

1. **新增 `src/core/locale.js`：集中的 UI 文本表。** TradingView 桌面版按账户语言渲染界面，此前散落在各工具里的英文文本匹配（按钮、对话框占位符、标签页标题）在中文界面下会静默失效。文本表为每个 key 提供英文+中文变体，匹配是叠加式的——英文行为不变，中文变体扩展匹配。核心字符串（保存/保存并添加到图表/打开脚本）已在 zh-Hans 桌面版 3.3.0 活体上验证。
2. **`tab.js` 接入**：新标签页标题识别（`New tab`/`新标签页`）、创建布局对话框的输入框占位符（`My layout`/`我的布局`）和创建按钮（`Create`/`创建`）。
3. **`health.js` 接入**：`tv_ui_state` 的关键按钮识别（添加到图表/保存/发布脚本等 8 个）改为双语正则；同时修复按钮去重 key 剥离全部中文字符的 bug——中文界面下所有按钮会坍缩成一条记录，修复后 zh-Hans 活体验证 top_bar 30 个、bottom_bar 48 个按钮全量列出。
4. `pine.js` 保留原有的内联双语匹配（先于文本表存在，其页面注入模板改动风险高）；新代码应使用 `locale.js`。
5. 域名层面无需改动：连接与图表识别按 `tradingview.com` 后缀匹配，天然兼容 `cn.tradingview.com`（已活体验证）。

## 工具数量

上游基础上净增 2 个工具：`pine_deploy`、`alert_create_study`。

## 验证

- `npm run test:unit`：190 项全部通过（含本 fork 新增的 `pine_new` / `pine_set_source` / `pine_deploy` / `data_context` / `locale` 单元测试）。
- `npm run lint`：0 error（4 项为上游既有告警，未触碰）。
- ⚠️ 切勿运行 `npm test` 或 `npm run test:e2e`：其中的 e2e 测试会直接操作正在运行的 TradingView（切换商品、进入回放、增删指标），会破坏你当前的图表状态。开发时只跑 `npm run test:unit`。

## 兼容性

对上游其余工具的行为无破坏性改动。已有工作流可直接迁移；`pine_deploy` 是推荐的新默认部署方式，但 `pine_smart_compile` 仍保留。
