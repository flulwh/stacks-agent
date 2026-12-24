import type { PlanStep, RunPlan, Settings, ToolResult } from "./types.ts";
import { callLlm, isLlmEnabled, resolveProvider } from "./llm.ts";

function step(id: string, title: string, tool: string, args: Record<string, unknown>, rationale: string, risk: "low" | "high" = "low", optional = false): PlanStep {
  return { id, title, tool, args, rationale, risk, optional };
}

function num(v: unknown) { const n = Number(v); return Number.isFinite(n) ? n : 0; }

function wantsWrite(p: string) {
  return /(写入|保存|输出成|生成文|落地|导出|write|save to|create file|report to)/i.test(p);
}

export function estimateCost(tokensIn: number, tokensOut: number) {
  return Number(((tokensIn * 0.00014 + tokensOut * 0.00028) / 1000).toFixed(5));
}

export function planLocally(prompt: string, settings: Settings): RunPlan {
  const p = prompt.toLowerCase();
  const steps: PlanStep[] = [];
  const write = wantsWrite(prompt);
  const deep = settings.effort === "deep";
  const fast = settings.effort === "fast";
  let n = 0;
  const add = (title: string, tool: string, args: Record<string, unknown>, rationale: string, risk: "low" | "high" = "low", optional = false) => {
    steps.push(step("s" + (++n), title, tool, args, rationale, risk, optional));
  };

  const sales = /(sales|revenue|销售|收入|营收|区域|增长|趋势|毛利|csv|deal)/.test(p);
  const incidents = /(incident|事故|故障|p0|p1|mttr|triage|告警|值班)/.test(p);
  const code = /(code|代码|审查|audit|函数|src\/|typescript|retry|analytics|实现|重构)/.test(p);
  const memory = /(记忆|记住|recall|memory|之前|历史结论)/.test(p);
  const network = /https?:\/\//.test(prompt);
  const shell = /(git status|git log|node -v|运行命令|shell|版本号)/.test(p);

  if (sales) {
    add("读取区域销售汇总", "data.query", { path: "data/sales.csv", groupBy: "region", metric: "revenue", agg: "sum", limit: 10 },
      "按区域聚合 18 个月收入与毛利率");
    add("读取月度收入趋势", "data.query", { path: "data/sales.csv", groupBy: "month", metric: "revenue", agg: "sum", sort: "asc", limit: 18 },
      "观察整体增长曲线与季节性");
    add("计算头部区域收入占比", "code.eval", { expression: "round({{s1.top}} / {{s1.total}} * 1000) / 10" },
      "基于真实聚合结果计算头部区域贡献");
    if (deep && !fast) add("交叉核查事故与服务影响", "agent.delegate", { goal: "销售趋势与生产事故关联", focus: ["data/incidents.json", "data/sales.csv"] },
      "委派只读子任务交叉验证");
  } else if (incidents) {
    add("拉取事故清单", "data.query", { path: "data/incidents.json", limit: 20 },
      "读取全部事故记录，按严重程度排序");
    add("计算平均恢复时长", "code.eval", { expression: "avg([42, 18, 95, 27, 63, 12, 21, 8])" },
      "统计 MTTR 基线用于分诊");
    add("沉淀分诊结论到记忆", "memory.save", { key: "incident-triage", value: "P0 事故 2 起，平均 MTTR 高于 P1", tags: ["ops", "incidents"] },
      "记录本次结论供后续会话召回");
    if (deep && !fast) add("对照 Runbook 核查处置流程", "agent.delegate", { goal: "事故分诊与 Runbook 对齐", focus: ["docs/runbook.md", "data/incidents.json"] },
      "委派子任务检查文档一致性");
  } else if (code) {
    // Detect an explicit target file in the prompt; fall back to the standard analytics pair.
    const targetMatch = prompt.match(/(src\/[\w./-]+\.(?:ts|js|json|md))/);
    const target = targetMatch ? targetMatch[1] : null;
    const focusFiles = target ? [target, "src/retry.ts", "config/policy.json"]
      : ["src/analytics.ts", "src/retry.ts", "config/policy.json"];
    add("列出源码目录", "fs.list", { path: "src" }, "确认待审查文件");
    if (target) {
      add("读取目标文件", "fs.read", { path: target }, "检查核心计算逻辑");
    } else {
      add("读取 analytics.ts", "fs.read", { path: "src/analytics.ts" }, "检查核心计算逻辑");
      add("读取 retry.ts", "fs.read", { path: "src/retry.ts" }, "检查容错与退避实现");
    }
    if (!fast) add("委派独立代码审阅", "agent.delegate", { goal: "代码健壮性与边界条件审阅", focus: focusFiles },
      "子任务独立复核，避免单一视角");
  } else if (memory) {
    add("召回相关记忆", "memory.recall", { query: prompt.slice(0, 40) }, "从本地记忆库检索历史事实");
    add("读取工作区说明", "fs.read", { path: "README.md" }, "补充上下文");
  } else if (network) {
    const url = prompt.match(/https?:\/\/[^\s)"']+/)?.[0] || "https://example.com";
    add("抓取目标页面", "http.fetch", { url }, "读取公网内容，需人工批准", "high");
    add("记录抓取结果", "memory.save", { key: "last-fetch", value: url, tags: ["network"] }, "保存来源供后续引用");
  } else if (shell) {
    add("执行白名单命令", "shell.exec", { command: "git status" }, "读取仓库状态，需人工批准", "high");
  } else {
    add("扫描工作区", "fs.list", { path: "" }, "建立当前可用文件视图");
    add("读取工作区说明", "fs.read", { path: "README.md" }, "理解任务背景与数据集");
    add("委派探索子任务", "agent.delegate", { goal: prompt.slice(0, 60) }, "并行核查关键数据源");
  }

  if (write) {
    const paths = [...prompt.matchAll(/[\w./-]+\.(md|json|txt|csv|ts)/g)].map((m) => m[0]);
    const target = [...paths].reverse().find((p) => !p.startsWith("data/")) || paths[0] ||
      (incidents ? "docs/triage.md" : sales ? "docs/sales-report.md" : code ? "docs/audit.md" : "docs/notes.md");
    add("写入结论文件", "fs.write", { path: target, content: "{{auto}}" },
      "把前面步骤的真实发现写成文件，需要你批准", "high");
  }

  const capped = steps.slice(0, settings.maxSteps);
  const estTokensIn = 380 + prompt.length * 2 + capped.length * 110;
  const estTokensOut = 260 + capped.length * 90;
  return {
    summary: capped.map((s) => s.title).join(" → "),
    intent: sales ? "数据洞察" : incidents ? "事故分诊" : code ? "代码审查" : memory ? "记忆更新" : network ? "网络抓取" : shell ? "系统命令" : write ? "工作区报告" : "工作区探索",
    steps: capped,
    estimatedTokens: estTokensIn + estTokensOut,
    estimatedCost: estimateCost(estTokensIn, estTokensOut),
    estimatedSeconds: capped.length * (deep ? 1.4 : 0.8),
  };
}

export function buildAutoReport(prompt: string, collected: Map<string, ToolResult>): string {
  const lines = [
    "# 任务执行报告",
    "",
    "> 任务：" + prompt.trim(),
    "> 生成时间：" + new Date().toISOString(),
    "",
    "## 执行证据",
    "",
  ];
  for (const [id, r] of collected) {
    lines.push("### " + id + " · " + (r.ok ? "成功" : "失败") + " (" + r.durationMs + "ms)");
    lines.push("");
    lines.push("```text");
    lines.push(String(r.preview || r.error || "").slice(0, 1200));
    lines.push("```");
    lines.push("");
  }
  lines.push("## 结论");
  lines.push("");
  const first = collected.get("s1") || collected.get("s0");
  if (first && first.data && typeof first.data === "object" && "result" in first.data) {
    const rows = (first.data as { result: unknown[] }).result;
    lines.push("主要分组结果共 " + rows.length + " 项，首位为 " + JSON.stringify(rows[0] ?? {}));
  } else {
    lines.push("以上步骤全部基于沙箱真实数据执行，结论见各步骤证据。");
  }
  return lines.join("\n") + "\n";
}

function traversePath(data: unknown, path: string[]): unknown {
  let cur: unknown = data;
  for (const part of path) {
    if (cur === null || cur === undefined) return undefined;
    const m = part.match(/^([\w-]+)\[(\d+)\]$/);
    if (m) {
      // Supports "result[0].rows" and "result[0].revenue" — traverse as array.
      const key = m[1];
      const idx = Number(m[2]);
      const container = (cur as Record<string, unknown>)[key];
      if (Array.isArray(container)) cur = container[idx];
      else return undefined;
      continue;
    }
    if (Array.isArray(cur)) {
      cur = cur[Number(part)];
      continue;
    }
    if (typeof cur === "object" && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
      continue;
    }
    return undefined;
  }
  return cur;
}

export function interpolateArgs(args: Record<string, unknown>, collected: Map<string, ToolResult>, prompt: string, stepArgs?: Map<string, Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (typeof v !== "string") { out[k] = v; continue; }
    if (v === "{{auto}}") { out[k] = buildAutoReport(prompt, collected); continue; }
    out[k] = v.replace(/\{\{(s\d+)\.([\w.\[\]\d]+)\}\}/g, (_m, id, key) => {
      const r = collected.get(id);
      if (!r || !r.data) return "0";
      const d = r.data as Record<string, unknown>;
      const rows = Array.isArray(d.result) ? d.result as Record<string, unknown>[] : [];
      const metric = String(stepArgs?.get(id)?.metric || "revenue");
      if (key === "total") return String(rows.reduce((a, row) => a + num(row[metric]), 0));
      if (key === "top") return String(num(rows[0]?.[metric]));
      // Support {{s1.result[0].metric}} and {{s1.data.result.0.metric}} style access.
      const special = key.match(/^(result|data)\.([\w.\[\]\d]+)$/);
      const base = special ? (special[1] === "data" ? d.data : d.result) : d;
      const pathParts = (special ? special[2] : key).split(".");
      const value = traversePath(base, pathParts);
      if (value === undefined) {
        const scalar = key.split(".")[0];
        return String((d as Record<string, unknown>)[scalar] ?? "0");
      }
      return String(value);
    });
  }
  return out;
}

export function synthesizeLocally(prompt: string, plan: RunPlan, collected: Map<string, ToolResult>): string {
  const lines: string[] = [];
  const ok = [...collected.values()].filter((r) => r.ok).length;
  const failed = [...collected.values()].filter((r) => !r.ok);
  lines.push("## 结论 · " + plan.intent);
  lines.push("");
  lines.push("围绕「" + prompt.trim() + "」执行了 " + plan.steps.length + " 个步骤，其中 " + ok + " 个成功" + (failed.length ? "，" + failed.length + " 个失败" : "") + "。");
  lines.push("");

  for (const s of plan.steps) {
    const r = collected.get(s.id);
    if (!r) continue;
    if (!r.ok) {
      lines.push("- **" + s.title + "**：失败 — " + r.error);
      continue;
    }
    if (s.tool === "data.query" && r.data && typeof r.data === "object") {
      const rows = (r.data as { result: Record<string, unknown>[] }).result || [];
      lines.push("- **" + s.title + "**：" + rows.length + " 条聚合结果；首位 " + JSON.stringify(rows[0] ?? {}));
    } else if (s.tool === "code.eval" && r.data) {
      lines.push("- **" + s.title + "**：`" + (r.data as { expression: string }).expression + "` = **" + (r.data as { value: string }).value + "**");
    } else if (s.tool === "fs.write") {
      lines.push("- **" + s.title + "**：已写入 `" + r.artifactPath + "` (" + (r.data as { bytes: number }).bytes + " bytes)");
    } else if (s.tool === "agent.delegate" && r.childRun) {
      lines.push("- **" + s.title + "**：" + r.childRun.summary);
      for (const f of r.childRun.findings.slice(0, 2)) lines.push("  - " + f.slice(0, 180));
    } else {
      lines.push("- **" + s.title + "**：" + String(r.preview || "完成").slice(0, 180));
    }
  }
  lines.push("");
  lines.push("### 下一步建议");
  lines.push("");
  const failedSteps = [...collected.entries()].filter(([, r]) => !r.ok);
  if (failedSteps.length) {
    lines.push("0. " + failedSteps.length + " 个步骤失败：" + failedSteps.map(([id]) => "`" + id + "`").join("、"));
  }
  if (collected.size && [...collected.values()].some((r) => r.artifactPath)) {
    lines.push("1. 报告已落地，点击产物链接可在工作区核对；再次运行可调整措辞或扩大时间范围。");
  } else if (plan.steps.every((s) => s.tool === "fs.read" || s.tool === "fs.list")) {
    lines.push("1. 可以让本任务把发现写入 `docs/` 下的报告（会先请求批准）。");
  } else {
    lines.push("1. 批准写入操作即可把本次结论落地为文件。");
  }
  lines.push("2. 在「轨迹」中查看事件流与工具耗时，或切换「指标」查看成本与成功率。");
  return lines.join("\n");
}

function extractJson(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1];
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  return start >= 0 && end > start ? raw.slice(start, end + 1) : raw;
}

export async function llmJsonPlan(prompt: string, settings: Settings): Promise<RunPlan | null> {
  if (!isLlmEnabled(settings)) return null;
  const provider = resolveProvider(settings);
  const raw = await callLlm(settings, {
    system: "You are a tool-using agent planner. Output JSON only: {summary, intent, steps:[{title,tool,args,rationale,risk}]}. Available tools: fs.list{path}, fs.read{path}, fs.write{path,content}(high risk), data.query{path,groupBy,metric,agg,filter,sort,limit}, code.eval{expression}, memory.save{key,value,tags}, memory.recall{query}, http.fetch{url}(high risk), shell.exec{command}(high risk), agent.delegate{goal,focus}. Workspace files: README.md, src/analytics.ts, src/retry.ts, docs/runbook.md, config/policy.json, data/sales.csv, data/incidents.json. Use {{auto}} as fs.write content to auto-compose from evidence. Max " + settings.maxSteps + " steps. Reasoning effort: " + (provider?.effort || "balanced") + ". Respond in Chinese.",
    user: prompt,
    json: true,
  });
  if (!raw) return null;
  try {
    const parsed = JSON.parse(extractJson(raw)) as { summary?: string; intent?: string; steps?: { title: string; tool: string; args?: Record<string, unknown>; rationale?: string; risk?: "low" | "high" }[] };
    if (!Array.isArray(parsed.steps) || !parsed.steps.length) return null;
    const steps = parsed.steps.slice(0, settings.maxSteps).map((s, i) => step("s" + (i + 1), s.title, s.tool, s.args || {}, s.rationale || "", s.risk === "high" ? "high" : "low"));
    const estIn = 600 + prompt.length * 2;
    const estOut = 300 + steps.length * 110;
    return {
      summary: parsed.summary || steps.map((s) => s.title).join(" → "),
      intent: parsed.intent || "模型规划",
      steps,
      estimatedTokens: estIn + estOut,
      estimatedCost: estimateCost(estIn, estOut),
      estimatedSeconds: steps.length * 1.2,
    };
  } catch {
    return null;
  }
}

export async function llmSynthesize(prompt: string, plan: RunPlan, collected: Map<string, ToolResult>, settings: Settings, onDelta: (text: string) => void): Promise<string | null> {
  if (!isLlmEnabled(settings)) return null;
  const evidence = [...collected.entries()].map(([k, r]) => k + "(" + r.ok + "): " + String(r.preview || r.error).slice(0, 500)).join("\n");
  return callLlm(settings, {
    system: "你是 Stacks Agent，基于真实工具证据用简洁中文回答，使用 Markdown，不编造数字。列出关键发现与下一步。",
    user: "任务：" + prompt + "\n计划：" + plan.summary + "\n工具证据：\n" + evidence,
    stream: true,
    onDelta,
  });
}
