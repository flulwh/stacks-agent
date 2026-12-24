# Stacks Agent

基于 [UI Stacks](https://uistacks.dev) 真实组件构建的「工具优先」Agent 工作台：简洁克制的单色界面，底层是本地优先（local-first）的可审计执行引擎。

## 启动

```bash
npm install
npm run dev
# Web  http://127.0.0.1:5173
# API  http://127.0.0.1:4177
```

`npm run build` 执行 `tsc --noEmit && vite build`。

首次启动会自动创建 `data/`（会话、审批、内存、检查点与沙箱工作区），无需任何密钥即可使用本地规划器运行。

## 界面与规范

- 52 个 UI Stacks 真实组件通过 `npx shadcn add https://uistacks.dev/r/<slug>` 安装到 `src/components/ui/`，未手搓替代；组件使用官方 CSS 变量 token，不写死色板（含紫色硬编码的组件已替换为语义 token 并中文化）。
- 关键 Agent 组件：`ApprovalRequest`（高风险人工审批）、`GenerationProgress`（分步执行与流式输出）、`Timeline` + `Pagination`（事件轨迹）、`TreeView` + `CodeBlock`（沙箱文件树与预览）、`MetricStrip` / `GroupedBar` / `Leaderboard` / `RingStats` / `DonutChart`（可观测性）、`StepSlider` / `Switch` / `Popover`（执行策略配置）。
- 交互组件：`CommandPalette` 式 `Combobox`（⌘K 命令面板：操作 / 会话 / 任务模板）、`SplitButton`（运行 / 先审阅计划 ⌘⇧↵）、`ChipInput`（任务上下文标签，规划时注入）、`InlineEdit`（会话重命名）、`Breadcrumbs` + `Pagination`、`BellButton`（待审批提醒）、`FilterChips` + `DateChip` + `Checkbox` / `RadioGroup` / `NumberInput`（计划审阅与筛选）、`Accordion` + `CodeBlock`（逐步参数审阅与勾选跳过）、`CopyField` / `Tooltip` / `Avatar` / `AvatarStack`。
- 功能闭环：计划预演与审阅（勾选步骤 / 跳过 / 重算 / 按计划运行）、长期记忆（增删改查并在规划时注入上下文）、审批中心、审计日志、指标页（7/14 天真实事件统计）、会话重命名与筛选、工作区抽屉 5 个标签（文件 / 策略 / 工具 / 记忆 / 审计）。
- 遵循大厂设计规范：8px 间距基数、M3 断点（<840 单栏会话抽屉 / ≥840 双栏）、编辑式文档流、工作区按需抽屉、细分隔线密度布局、Lucide 图标、44px 触控目标友好、无紫色渐变与卡片套卡片。`npx impeccable detect` 桌面 1440×900 与移动 390×844 均为 0 项反模式。

## 执行引擎

`server/` 为纯 Node 内置模块 ESM 服务，无外部运行时依赖：

- **Planner–Executor 循环**：意图识别生成可审查计划；填入 OpenAI 兼容端点与 API Key 后可切换为 LLM 规划与总结，默认使用本地规划器，零密钥即可完整运行。
- **10 个受控工具**：`fs.list` / `fs.read` / `fs.write` / `data.query` / `code.eval` / `memory.save` / `memory.recall` / `http.fetch` / `shell.exec` / `agent.delegate`。高风险工具（写文件、外网请求、Shell）在 SSE 中发出 `approval.required`，由 `ApprovalRequest` 请求人工批准，支持「一次 / 始终 / 拒绝」与 4 分钟超时。
- **子 Agent 委派**：`agent.delegate` 启动只读嵌套子运行，限制深度与读取源数量，结果作为证据回到主运行。
- **安全边界**：`safeResolve` 阻止路径穿越；`http.fetch` 拦截私网地址；`shell.exec` 严格命令白名单；`code.eval` 使用 `node:vm` 超时 400ms；预算上限与取消信号生效。
- **持久化与流式**：所有事件与会话落盘 `data/`，SSE (`GET /api/runs/:id/stream`) 支持断线重放，指标页由真实事件聚合。

## API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/bootstrap` | 会话、工具清单、设置、文件树、指标 |
| GET | `/api/metrics` | 从真实事件聚合的运行时指标 |
| POST | `/api/sessions` | 新建会话 |
| PATCH | `/api/sessions/:id` | 重命名会话 |
| DELETE | `/api/sessions/:id` | 删除会话 |
| POST | `/api/plan` | 计划预演（不执行，供审阅弹窗） |
| POST | `/api/runs` | 提交任务并启动执行 |
| GET | `/api/runs/:id/stream` | SSE 事件流（自动重放） |
| POST | `/api/runs/:id/approve` | 审批决策 `once \| always \| denied` |
| POST | `/api/runs/:id/cancel` | 取消运行 |
| POST | `/api/settings` | 更新规划器、努力度、风险与预算 |
| GET/POST | `/api/memory` | 长期记忆列表与新增 |
| DELETE | `/api/memory/:id` | 删除记忆 |
| GET | `/api/approvals` | 审批记录 |
| GET | `/api/file?path=...` | 读取沙箱文件 |
| GET | `/api/templates` | 任务模板列表（5 个内置模板） |
| GET | `/api/runs/:id/checkpoints` | 文件写入检查点列表 |
| POST | `/api/runs/:id/checkpoints/:stepId/restore` | 回滚某步骤的文件写入 |
| GET | `/api/runs/:id/diff/:stepId` | 某步骤写入前后的文件对比 |
| POST | `/api/runs/:id/branch` | 从指定步骤分支出新运行 |
| GET | `/api/runs/:id/trace.jsonl` | 导出 JSONL 执行轨迹 |
| GET | `/api/versions?path=` | 文件版本历史 |
| GET | `/api/version?path=&v=` | 读取指定版本内容 |
| GET | `/api/sessions/:id/export` | 导出会话（剔除 apiKey） |
| POST | `/api/import` | 导入会话 JSON |

## 进阶能力（GitHub 调研落地）

- **可审计轨迹**：每个事件带自增 `seq` 并追加写入 `data/traces/<runId>.jsonl`；保留最近 2000 条事件，支持一键导出 JSONL。
- **检查点 / 回滚 / 分支**：`fs.write` 写入前快照到 `data/checkpoints/<runId>__<stepId>.json`，可从任一已完成步骤分支重跑。
- **内联 Diff**：工具结果带 `before/after`，界面提供内联/并排对比与逐行差异。
- **审批策略引擎**：工具 + 路径 glob 规则（放行 / 询问 / 拒绝），在「工作区 → 策略」里可增删改，按顺序匹配；白名单校验仍生效。
- **预算与步数熔断**：执行前/中核算 `budgetUsd` 与 `maxSteps`，超限触发 `system.alert` 并终止运行。
- **任务模板**：从头部模板按钮选择模板、填参数生成最终任务描述（`tpl-sales` / `tpl-incident` / `tpl-audit` / `tpl-fetch` / `tpl-memory`）。
- **子 Agent 执行图**：`agent.delegate` 的 `subrun.start/done` 渲染为执行图，可下钻、可从步骤分支。
- **产物版本化**：每次写入生成不可变版本 blob（`data/versions/`），在「文件」页查看历史并预览旧版本。
- **错误诊断**：工具失败按 路径越界 / JSON 解析 / 白名单拒绝 / 超时 / 文件缺失 分类并在步骤卡片内给出修复建议。
- **会话导入导出**：导出自动剔除 `apiKey`，导入时做 schema 校验。

## 许可

UI Stacks 免费组件为 MIT（Copyright (c) 2026 UI Stacks (Meya Lab)）；Pro 组件未包含在本项目中。