import fs from "node:fs";
import path from "node:path";
import { safeResolve } from "./store.ts";
import { loadSessions, saveSessions, loadApprovals, saveApprovals, loadSettings, saveSettings, loadMemory, saveMemory, uid, appendTrace, readTrace, listVersions, readVersion } from "./store.ts";
import { executeTool, TOOL_SPECS } from "./tools.ts";
import { planLocally, interpolateArgs, synthesizeLocally, llmJsonPlan, llmSynthesize, estimateCost } from "./planner.ts";
import type { ApprovalPolicyRule, ApprovalRecord, Checkpoint, MemoryEntry, PlanStep, PolicyAction, RunPlan, RunRecord, RunStats, SessionRecord, TraceEvent, ToolResult } from "./types.ts";

type Listener = (event: TraceEvent) => void;
type Scope = "once" | "always" | "denied";

interface PendingApproval {
  record: ApprovalRecord;
  resolve: (scope: Scope) => void;
  timer: NodeJS.Timeout;
}

function globToRegExp(glob: string): RegExp {
  const esc = glob.replace(/[.+^$${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, ".*").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]");
  return new RegExp("^" + esc + "$");
}

export function evaluatePolicy(rules: ApprovalPolicyRule[], tool: string, args: Record<string, unknown>): { action: PolicyAction; rule?: ApprovalPolicyRule } {
  const target = String(args.path || args.url || args.command || "");
  for (const rule of rules || []) {
    if (rule.tool !== "*" && rule.tool !== tool) continue;
    if (rule.pathGlob && !globToRegExp(rule.pathGlob).test(target)) continue;
    return { action: rule.action, rule };
  }
  return { action: "ask" };
}

export class RunEngine {
  private sessions: SessionRecord[];
  private listeners = new Map<string, Set<Listener>>();
  private pending = new Map<string, PendingApproval>();
  private canceled = new Set<string>();
  private alwaysAllowed = new Set<string>();
  private seq = new Map<string, number>();

  constructor() {
    this.sessions = loadSessions();
    for (const a of loadApprovals()) if (a.status === "always") this.alwaysAllowed.add(a.tool);
  }

  getSessions() { return this.sessions; }
  getSession(id: string) { return this.sessions.find((s) => s.id === id); }
  settings() { return loadSettings(); }

  persist() { saveSessions(this.sessions); }

  createSession(title = "新会话"): SessionRecord {
    const now = Date.now();
    const s: SessionRecord = { id: uid("ses"), title, createdAt: now, updatedAt: now, runs: [] };
    this.sessions.push(s);
    this.persist();
    return s;
  }

  deleteSession(id: string) {
    this.sessions = this.sessions.filter((s) => s.id !== id);
    this.persist();
  }

  renameSession(id: string, title: string): SessionRecord | null {
    const s = this.getSession(id);
    if (!s) return null;
    const clean = title.trim().slice(0, 80);
    if (clean) { s.title = clean; s.updatedAt = Date.now(); this.persist(); }
    return s;
  }

  getMemory(): MemoryEntry[] { return loadMemory(); }
  addMemory(key: string, value: string, tags: string[] = []): MemoryEntry {
    const entries = loadMemory();
    const entry: MemoryEntry = { id: uid("mem"), key: key.trim().slice(0, 80), value: value.trim().slice(0, 2000), tags: tags.filter(Boolean).slice(0, 8), createdAt: Date.now() };
    entries.push(entry);
    saveMemory(entries);
    return entry;
  }
  removeMemory(id: string) {
    saveMemory(loadMemory().filter((m) => m.id !== id));
  }
  getApprovals(): ApprovalRecord[] { return loadApprovals(); }

  updateSettings(patch: Partial<ReturnType<RunEngine["settings"]>>) {
    const next = { ...this.settings(), ...patch };
    saveSettings(next);
    return next;
  }

  subscribe(sessionId: string, listener: Listener) {
    if (!this.listeners.has(sessionId)) this.listeners.set(sessionId, new Set());
    this.listeners.get(sessionId)!.add(listener);
    return () => { this.listeners.get(sessionId)?.delete(listener); };
  }

  private emit(run: RunRecord, type: TraceEvent["type"], payload: Partial<TraceEvent> = {}) {
    const seq = (this.seq.get(run.id) ?? run.events.length) + 1;
    this.seq.set(run.id, seq);
    const event: TraceEvent = {
      id: uid("evt"),
      runId: run.id,
      sessionId: run.sessionId,
      type,
      ts: Date.now(),
      seq,
      ...payload,
    };
    run.events.push(event);
    appendTrace(run.id, event);
    this.persist();
    for (const fn of this.listeners.get(run.sessionId) || []) {
      try { fn(event); } catch { /* listener disconnected */ }
    }
    return event;
  }

  readTrace(runId: string) { return readTrace(runId); }

  private blankStats(plan?: RunPlan): RunStats {
    return {
      tokensIn: 0, tokensOut: 0, costUsd: 0, elapsedMs: 0,
      toolCalls: 0, toolErrors: 0, approvals: 0,
      stepsDone: 0, stepsTotal: plan?.steps.length || 0, subRuns: 0,
    };
  }

  approve(runId: string, scope: Scope): ApprovalRecord | null {
    const pending = this.pending.get(runId);
    if (!pending) return null;
    clearTimeout(pending.timer);
    this.pending.delete(runId);
    pending.record.status = scope;
    const all = loadApprovals().filter((a) => a.id !== pending.record.id);
    all.push(pending.record);
    saveApprovals(all);
    if (scope === "always") this.alwaysAllowed.add(pending.record.tool);
    const run = this.findRun(runId);
    if (run) {
      this.emit(run, "approval.decided", {
        stepId: pending.record.stepId,
        tool: pending.record.tool,
        title: scope === "denied" ? "已拒绝" : scope === "always" ? "已永久允许该工具" : "已批准本次执行",
        message: scope,
        risk: pending.record.risk,
      });
    }
    pending.resolve(scope);
    return pending.record;
  }

  cancel(runId: string) {
    this.canceled.add(runId);
    const pending = this.pending.get(runId);
    if (pending) this.approve(runId, "denied");
    const run = this.findRun(runId);
    if (run && run.status === "running") {
      run.status = "canceled";
      run.finishedAt = Date.now();
      this.emit(run, "run.canceled", { title: "运行已取消" });
    }
  }

  findRun(runId: string): RunRecord | null {
    for (const s of this.sessions) {
      const r = s.runs.find((x) => x.id === runId);
      if (r) return r;
    }
    return null;
  }

  private waitApproval(run: RunRecord, step: PlanStep, args: Record<string, unknown>, decision: { action: PolicyAction; rule?: ApprovalPolicyRule }): Promise<Scope> {
    if (decision.action === "deny") {
      this.emit(run, "system.alert", { title: "策略已拒绝该操作", message: (decision.rule?.note || "命中本地审批策略") + " · " + step.tool });
      return Promise.resolve("denied");
    }
    if (decision.action === "allow" || this.alwaysAllowed.has(step.tool) || step.risk !== "high") return Promise.resolve("once");
    const details = [
      { label: "工具", value: step.tool, mono: true },
      { label: "步骤", value: step.title },
      ...Object.entries(args).slice(0, 4).map(([k, v]) => ({
        label: k,
        value: k === "content" ? String(v).slice(0, 80) + (String(v).length > 80 ? "…" : "") : String(v).slice(0, 90),
        mono: k === "path" || k === "url" || k === "command",
      })),
    ];
    const record: ApprovalRecord = {
      id: uid("apr"),
      runId: run.id,
      stepId: step.id,
      tool: step.tool,
      title: step.title,
      risk: "high",
      warning: decision.rule?.note || (step.tool === "fs.write" ? "该操作会修改沙箱文件系统，可随时检查点回滚。" : "该操作涉及外部资源或系统命令，请确认目标。"),
      details,
      status: "pending",
      createdAt: Date.now(),
    };
    run.approvalId = record.id;
    run.status = "awaiting_approval";
    this.emit(run, "approval.required", { stepId: step.id, tool: step.tool, title: record.title, risk: "high", data: record });
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.approve(run.id, "denied"), 240000);
      this.pending.set(run.id, { record, resolve, timer });
    });
  }

  private sanitizePlan(plan: RunPlan): RunPlan {
    const valid = new Set(TOOL_SPECS.map((t) => t.name));
    const used = new Set<string>();
    let next = 1;
    const steps = plan.steps.filter((s) => valid.has(s.tool) && typeof s.title === "string" && s.title.trim())
      .map((s) => {
        let id = typeof s.id === "string" && /^s\d+$/.test(s.id) ? s.id : "";
        if (!id || used.has(id)) { while (used.has("s" + next)) next++; id = "s" + next; }
        used.add(id);
        return { ...s, id, risk: s.risk === "high" ? "high" as const : "low" as const };
      });
    const estIn = 380 + steps.length * 110;
    const estOut = 260 + steps.length * 90;
    return {
      summary: steps.map((s) => s.title).join(" → "),
      intent: plan.intent || "已审阅计划",
      steps,
      estimatedTokens: estIn + estOut,
      estimatedCost: estimateCost(estIn, estOut),
      estimatedSeconds: steps.length * 1.0,
    };
  }

  startRun(sessionId: string, prompt: string, options?: { plan?: RunPlan; skipSteps?: string[]; context?: string[]; parentRunId?: string }): RunRecord {
    const session = this.getSession(sessionId) || this.createSession();
    const settings = this.settings();
    const now = Date.now();
    let reviewed: RunPlan | undefined;
    if (options?.plan?.steps?.length) {
      const skip = new Set(options.skipSteps || []);
      const clean = this.sanitizePlan(options.plan);
      const steps = clean.steps.filter((s) => !skip.has(s.id)).slice(0, Math.max(1, settings.maxSteps));
      // Confirm an empty review as an explicit empty plan instead of regenerating one.
      reviewed = { ...clean, steps };
    }
    const run: RunRecord = {
      id: uid("run"),
      sessionId: session.id,
      prompt,
      status: "running",
      createdAt: now,
      answer: "",
      stats: this.blankStats(),
      events: [],
      artifacts: [],
      plan: reviewed,
      checkpoints: [],
    };
    session.runs.push(run);
    if (session.runs.length === 1) session.title = prompt.slice(0, 34);
    session.updatedAt = now;
    this.emit(run, "run.start", { title: "开始执行", message: prompt, data: options?.parentRunId ? { parentRunId: options.parentRunId } : undefined });
    const tags = (options?.context || []).map((t) => String(t).trim()).filter(Boolean);
    const effectivePrompt = tags.length ? prompt + "\n\n任务上下文：" + tags.join("、") : prompt;
    if (tags.length) this.emit(run, "system.alert", { title: "已附带上下文", message: tags.join(" · ") });
    void this.execute(run, effectivePrompt, settings);
    return run;
  }

  private async execute(run: RunRecord, prompt: string, settings: ReturnType<RunEngine["settings"]>) {
    const started = Date.now();
    try {
      let plan = run.plan;
      if (plan && plan.steps.length === 0) {
        this.emit(run, "plan.ready", { title: "空计划 · 0 步", data: plan });
        const answer = "已确认空计划，没有需要执行的步骤。";
        run.answer = answer;
        const outTokens = Math.ceil(answer.length / 4);
        run.stats.tokensOut += outTokens;
        run.stats.elapsedMs = Date.now() - started;
        run.status = "done";
        run.finishedAt = Date.now();
        this.emit(run, "message.delta", { message: answer, title: "回答完成" });
        this.emit(run, "message.done", { title: "回答完成", tokens: outTokens });
        this.emit(run, "run.done", { title: "运行完成", latencyMs: run.stats.elapsedMs, data: run.stats });
        return;
      }
      if (!plan) {
        plan = (await llmJsonPlan(prompt, settings)) ?? undefined;
        if (!plan) {
          plan = planLocally(prompt, settings);
        } else {
          this.emit(run, "system.alert", { title: "模型规划已启用", message: "使用 " + settings.model + " 生成执行计划" });
        }
        run.plan = plan;
        run.stats.stepsTotal = plan.steps.length;
        this.emit(run, "plan.ready", { title: plan.intent + " · " + plan.steps.length + " 步", data: plan });
      } else {
        run.stats.stepsTotal = plan.steps.length;
        this.emit(run, "plan.ready", { title: "已审阅计划 · " + plan.steps.length + " 步", data: plan });
      }

      const collected = new Map<string, ToolResult>();
      const stepArgsMap = new Map<string, Record<string, unknown>>();
      let executed = 0;
      for (const step of plan.steps) {
        if (this.canceled.has(run.id)) return;
        if (executed >= settings.maxSteps) {
          this.emit(run, "system.alert", { title: "最大步骤数已触发", message: "已执行 " + executed + " 步，停止剩余步骤" });
          break;
        }
        if (settings.budgetUsd > 0 && run.stats.costUsd >= settings.budgetUsd) {
          this.emit(run, "system.alert", { title: "预算上限已触发", message: "已停止后续步骤以控制成本" });
          break;
        }
        const args = interpolateArgs(step.args, collected, prompt, stepArgsMap);
        stepArgsMap.set(step.id, args);
        run.status = "running";
        this.emit(run, "step.start", { stepId: step.id, tool: step.tool, title: step.title, data: { rationale: step.rationale, risk: step.risk } });

        const policy = evaluatePolicy(settings.approvalPolicy || [], step.tool, args);
        const decision = await this.waitApproval(run, step, args, policy);
        if (this.canceled.has(run.id)) return;
        if (decision === "denied") {
          this.emit(run, "step.done", { stepId: step.id, tool: step.tool, title: "已跳过 " + step.title, message: "denied", data: { skipped: true, policy: policy.action } });
          continue;
        }
        run.stats.approvals += step.risk === "high" ? 1 : 0;
        executed++;
        this.emit(run, "tool.call", { stepId: step.id, tool: step.tool, title: step.tool, data: args });
        const callEmit = (type: string, payload: Record<string, unknown>) => this.emit(run, type as TraceEvent["type"], payload);
        let result = await executeTool(step.tool, args, { runId: run.id, stepId: step.id, emit: callEmit });
        // One retry for transient failures (missing file, timeout, JSON parse): keeps a
        // flaky step from torpedoing a whole run, and surfaces the retry in the SSE log.
        if (!result.ok && result.diagnostic?.retryable) {
          this.emit(run, "system.alert", { title: "步骤失败，重试中", message: step.tool + " · " + (result.diagnostic?.summary || "可重试错误") });
          const retry = await executeTool(step.tool, args, { runId: run.id, stepId: step.id, emit: callEmit });
          if (retry.ok) result = retry;
          else result = retry; // keep the retry's diagnostic as the authoritative failure
        }
        collected.set(step.id, result);
        run.stats.toolCalls++;
        run.stats.elapsedMs = Date.now() - started;
        if (!result.ok) run.stats.toolErrors++;
        if (result.childRun) run.stats.subRuns++;
        if (result.artifactPath && !run.artifacts.includes(result.artifactPath)) run.artifacts.push(result.artifactPath);
        if (result.diff && result.artifactPath) {
          const checkpoint: Checkpoint = {
            id: step.id, runId: run.id, stepId: step.id, path: result.artifactPath,
            before: result.diff.before, after: result.diff.after, createdAt: Date.now(), restored: false,
          };
          run.checkpoints = [...(run.checkpoints || []).filter((c) => c.stepId !== step.id), checkpoint];
          this.emit(run, "checkpoint.created", { stepId: step.id, title: "已创建检查点", message: result.artifactPath, data: { checkpoint, diff: result.diff } });
        }
        const toolTokens = Math.ceil((String(result.preview || "").length + JSON.stringify(args).length) / 4);
        run.stats.tokensIn += Math.ceil((prompt.length + JSON.stringify(args).length) / 4);
        run.stats.tokensOut += toolTokens;
        run.stats.costUsd = estimateCost(run.stats.tokensIn, run.stats.tokensOut);
        this.emit(run, "tool.result", {
          stepId: step.id, tool: step.tool,
          title: result.ok ? "返回 " + step.tool : step.tool + " 失败",
          message: result.preview,
          data: { ok: result.ok, durationMs: result.durationMs, artifactPath: result.artifactPath, childRun: result.childRun, diff: result.diff, diagnostic: result.diagnostic, version: result.version },
          latencyMs: result.durationMs,
          tokens: toolTokens,
        });
        this.emit(run, result.ok ? "step.done" : "step.error", {
          stepId: step.id, tool: step.tool, title: step.title,
          message: result.error || String(result.preview || "").slice(0, 160),
          latencyMs: result.durationMs,
          data: result.diagnostic ? { diagnostic: result.diagnostic } : undefined,
        });
        if (result.ok) run.stats.stepsDone++;
      }

      if (this.canceled.has(run.id)) return;
      const llmAnswer = await llmSynthesize(prompt, plan, collected, settings, (delta) => {
        run.answer += delta;
        this.emit(run, "message.delta", { message: delta, title: "流式回答" });
      });
      const answer = llmAnswer || synthesizeLocally(prompt, plan, collected);
      if (!llmAnswer) {
        const chunks = answer.match(/[\s\S]{1,48}/g) || [answer];
        for (const chunk of chunks) {
          if (this.canceled.has(run.id)) return;
          run.answer += chunk;
          this.emit(run, "message.delta", { message: chunk, title: "生成回答" });
          await new Promise((r) => setTimeout(r, 10));
        }
      }
      const stepsOk = run.stats.stepsDone;
      const stepsTotal = run.stats.stepsTotal || plan.steps.length;
      const footer =
        "\n\n### 运行摘要\n\n- 步骤：" + stepsOk + "/" + stepsTotal + " 成功，" + (run.stats.toolErrors ? run.stats.toolErrors + " 个失败，" : "") + run.stats.toolCalls + " 次工具调用\n" +
        "- 耗时：" + (run.stats.elapsedMs / 1000).toFixed(1) + "s · Token ≈ " + (run.stats.tokensIn + run.stats.tokensOut) + "（输入 " + run.stats.tokensIn + " · 输出 " + run.stats.tokensOut + "）\n" +
        "- 成本：≈ $" + run.stats.costUsd.toFixed(4) + "（本地估算）\n" +
        (run.stats.subRuns ? "- 子任务：" + run.stats.subRuns + " 个\n" : "");
      run.answer += footer;
      const outTokens = Math.ceil(run.answer.length / 4);
      run.stats.tokensOut += outTokens;
      run.stats.costUsd = estimateCost(run.stats.tokensIn, run.stats.tokensOut);
      run.stats.elapsedMs = Date.now() - started;
      run.status = "done";
      run.finishedAt = Date.now();
      this.emit(run, "message.delta", { message: footer, title: "运行摘要" });
      this.emit(run, "message.done", { title: "回答完成", tokens: outTokens });
      this.emit(run, "run.done", { title: "运行完成", latencyMs: run.stats.elapsedMs, data: run.stats });
    } catch (e) {
      run.status = "failed";
      run.finishedAt = Date.now();
      run.stats.elapsedMs = Date.now() - started;
      this.emit(run, "run.failed", { title: "运行失败", message: (e as Error).message });
    }
  }

  listCheckpoints(runId: string): Checkpoint[] {
    const run = this.findRun(runId);
    return run?.checkpoints || [];
  }

  restoreCheckpoint(runId: string, stepId: string): { ok: boolean; error?: string; checkpoint?: Checkpoint } {
    const run = this.findRun(runId);
    const cp = run?.checkpoints?.find((c) => c.stepId === stepId || c.id === stepId);
    if (!run || !cp) return { ok: false, error: "检查点不存在" };
    try {
      const full = safeResolve(cp.path);
      if (cp.before === null) {
        if (fs.existsSync(full)) fs.rmSync(full);
      } else {
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, cp.before, "utf8");
      }
      cp.restored = true;
      this.emit(run, "checkpoint.restored", { stepId: cp.stepId, title: "已回滚检查点", message: cp.path });
      return { ok: true, checkpoint: cp };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  diffCheckpoints(runId: string, stepId: string) {
    const cp = this.listCheckpoints(runId).find((c) => c.stepId === stepId);
    if (!cp) return null;
    return { path: cp.path, before: cp.before, after: cp.after };
  }

  branchFrom(runId: string, stepId: string): RunRecord | null {
    const run = this.findRun(runId);
    if (!run || !run.plan) return null;
    const idx = run.plan.steps.findIndex((s) => s.id === stepId);
    const rest = idx >= 0 ? run.plan.steps.slice(idx + 1) : run.plan.steps;
    if (!rest.length) return null;
    return this.startRun(run.sessionId, run.prompt + "（从步骤 " + stepId + " 之后分支）", {
      plan: { ...run.plan, steps: rest },
      context: [],
    });
  }

  fileVersions(relPath: string) {
    return listVersions(relPath).map((v) => ({ path: v.path, version: v.version, ts: v.ts, size: v.size, runId: v.runId }));
  }
  versionContent(relPath: string, version: number) {
    return readVersion(relPath, version);
  }

  duplicateSession(id: string): SessionRecord | null {
    const src = this.getSession(id);
    if (!src) return null;
    const copy: SessionRecord = {
      id: uid("ses"),
      title: (src.title + "（副本）").slice(0, 80),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      runs: src.runs.map((r) => ({
        ...r,
        id: uid("run"),
        sessionId: "",
        events: r.events.map((e) => ({ ...e, id: uid("evt"), runId: "", sessionId: "" })),
        checkpoints: (r.checkpoints || []).map((c) => ({ ...c, runId: "" })),
      })),
    };
    copy.runs.forEach((r) => {
      r.sessionId = copy.id;
      r.events.forEach((e) => { e.runId = r.id; e.sessionId = copy.id; });
      (r.checkpoints || []).forEach((c) => { c.runId = r.id; });
    });
    this.sessions.push(copy);
    this.persist();
    return copy;
  }

  retryRun(runId: string): RunRecord | null {
    const run = this.findRun(runId);
    if (!run) return null;
    if (run.status === "running" || run.status === "awaiting_approval") return null;
    return this.startRun(run.sessionId, run.prompt, {
      plan: run.plan,
      context: [],
    });
  }

  updateMemory(id: string, patch: { key?: string; value?: string; tags?: string[] }): MemoryEntry | null {
    const entries = loadMemory();
    const idx = entries.findIndex((m) => m.id === id);
    if (idx < 0) return null;
    const cur = entries[idx];
    const next: MemoryEntry = {
      ...cur,
      key: patch.key !== undefined ? patch.key.trim().slice(0, 80) || cur.key : cur.key,
      value: patch.value !== undefined ? patch.value.trim().slice(0, 2000) || cur.value : cur.value,
      tags: patch.tags !== undefined ? patch.tags.filter(Boolean).slice(0, 8) : cur.tags,
    };
    entries[idx] = next;
    saveMemory(entries);
    return next;
  }

  searchAll(query: string) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return { sessions: [], runs: [], memory: [], files: [] as string[] };
    const sessions = this.sessions
      .filter((s) => s.title.toLowerCase().includes(q))
      .slice(0, 8)
      .map((s) => ({ id: s.id, title: s.title, runs: s.runs.length, updatedAt: s.updatedAt }));
    const runs: { id: string; sessionId: string; prompt: string; status: string; createdAt: number }[] = [];
    for (const s of this.sessions) {
      for (const r of s.runs) {
        if (r.prompt.toLowerCase().includes(q) || (r.answer || "").toLowerCase().includes(q)) {
          runs.push({ id: r.id, sessionId: s.id, prompt: r.prompt, status: r.status, createdAt: r.createdAt });
        }
      }
    }
    runs.sort((a, b) => b.createdAt - a.createdAt);
    const memory = loadMemory()
      .filter((m) => (m.key + " " + m.value + " " + m.tags.join(" ")).toLowerCase().includes(q))
      .slice(0, 8)
      .map((m) => ({ id: m.id, key: m.key, value: m.value.slice(0, 120), tags: m.tags }));
    return { sessions, runs: runs.slice(0, 12), memory, files: [] as string[] };
  }
}