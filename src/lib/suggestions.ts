export interface Suggestion { label: string; note: string; prompt: string; }

export const SUGGESTIONS: Suggestion[] = [
  { label: "销售分析 + 自动报告", note: "读取 CSV · 计算增长与区域占比 · 写入 Markdown", prompt: "分析销售 CSV 的季度增长与区域占比，把报告写入 docs/sales-report.md" },
  { label: "故障排查 + 子任务", note: "解析事件 · 委派子任务 · 汇总根因", prompt: "排查 data/incidents.json 里的高优先级故障，并委派子任务给出根因" },
  { label: "代码审查", note: "扫描源码 · 检查空值与重试 · 给出建议", prompt: "审查 src/analytics.ts 的空值与重试逻辑，给出可执行修改建议" },
  { label: "记忆与策略", note: "写入长期记忆 · 回顾已有上下文", prompt: "记住本季度重点：优先修复高收入区域故障，并回顾已有记忆" },
];
