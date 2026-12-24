import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Kbd } from "./ui/kbd";
import { ArrowDown } from "lucide-react";
import {
  Play, ListTree, CircleDot, ShieldAlert, Check, X, Terminal, CheckCircle2,
  AlertCircle, Menu, PanelRight, ArrowUp, RotateCw, Square, FileText,
  GitBranch, Activity, LayoutPanelLeft, ArrowRight, Download, Copy, Settings2, AlertTriangle, FileDown,
} from "lucide-react";
import { Composer } from "./Composer";
import { GenerationProgress } from "./ui/generation-progress";
import { ApprovalRequest } from "./ui/approval-request";
import { Timeline, type TimelineEvent } from "./ui/timeline";
import { ContentResolve } from "./ui/content-resolve";
import { CodeBlock } from "./ui/code-block";
import { Tabs } from "./ui/tabs";
import { Button } from "./ui/button";
import { IconButton } from "./ui/icon-button";
import { Badge } from "./ui/badge";
import { StatusIcon } from "./ui/status-icon";
import { PriorityIcon } from "./ui/priority-icon";
import { FilterChips } from "./ui/filter-chips";
import { EmptyState } from "./ui/empty-state";
import { CopyButton } from "./ui/copy-button";
import { Tooltip } from "./ui/tooltip";
import { BellButton } from "./ui/bell-button";
import { Pagination } from "./ui/pagination";
import { StatusPill } from "./orbui/status-pill";
import { AgentStateOrb, type AgentAction } from "./orbui/agent-state-orb";
import { ThinkingSphere } from "./orbui/thinking-sphere";
import { RollingNumber } from "./ui/rolling-number";
import { Markdown } from "../lib/markdown";
import { SUGGESTIONS } from "../lib/suggestions";
import { MetricsView } from "./MetricsView";
import { DiffView } from "./DiffView";
import { ExecutionGraph } from "./ExecutionGraph";
import type { ApprovalRecord, Diagnostic, FileDiff, Metrics, RunPlan, RunStats, SessionRecord, Settings, TraceEvent } from "../types";


type Derived = {
  status: "queued" | "generating" | "done" | "failed" | "canceled";
  plan?: RunPlan;
  approval?: ApprovalRecord;
  answer: string;
  tokens: number;
  latencyMs: number;
  error?: string;
  startedAt: number;
  stepsDone: number;
  stepsTotal: number;
  artifacts: string[];
  prompt: string;
  toolCalls: number;
  failedSteps?: number;
};

function derive(events: TraceEvent[]): Derived {
  const d: Derived = { status: "queued", answer: "", tokens: 0, latencyMs: 0, startedAt: 0, stepsDone: 0, stepsTotal: 0, artifacts: [], prompt: "", toolCalls: 0 };
  let pendingApproval: ApprovalRecord | undefined;
  for (const e of events) {
    if (e.type === "run.start") { d.startedAt = e.ts; d.prompt = e.message || ""; d.status = "generating"; }
    if (e.type === "plan.ready" && e.data) { d.plan = e.data as RunPlan; d.stepsTotal = d.plan.steps.length; }
    if (e.type === "approval.required" && e.data) pendingApproval = e.data as ApprovalRecord;
    if (e.type === "approval.decided") pendingApproval = undefined;
    if (e.type === "message.delta") d.answer += e.message || "";
    if (e.type === "message.done" && e.data) d.answer = (e.data as { answer?: string }).answer || d.answer;
    if (e.type === "tool.result") {
      d.toolCalls++;
      d.tokens += e.tokens || 0;
      const art = (e.data as { artifactPath?: string })?.artifactPath;
      if (art) d.artifacts.push(art);
    }
    if (e.type === "step.done") d.stepsDone++;
    if (e.type === "tool.result") { const ok = (e.data as { ok?: boolean; diff?: FileDiff })?.ok; if (ok === false) d.failedSteps = (d.failedSteps || 0) + 1; }
    if (e.type === "run.done") {
      const stats = e.data as RunStats | undefined;
      d.status = "done";
      d.latencyMs = stats?.elapsedMs || (e.ts - d.startedAt);
      d.tokens = (stats?.tokensIn || 0) + (stats?.tokensOut || 0) || d.tokens;
    }
    if (e.type === "run.failed") { d.status = "failed"; d.error = e.message; }
    if (e.type === "run.canceled") d.status = "canceled";
  }
  d.approval = d.status === "generating" ? pendingApproval : undefined;
  if (d.approval) d.status = "generating";
  return d;
}

function shortTime(ts: number) {
  return new Date(ts).toLocaleTimeString("zh-CN", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function toTimeline(events: TraceEvent[], onOpenFile: (path: string) => void, onRestore?: (stepId: string) => void, onBranch?: (stepId: string) => void): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  for (const e of events) {
    if (e.type === "message.delta" || e.type === "message.done") continue;
    const time = shortTime(e.ts);
    const base = { id: e.id, time, dateTime: new Date(e.ts).toISOString() };
    let icon: ReactNode = <CircleDot size={14} />;
    let tone: TimelineEvent["tone"] = "neutral";
    let body: ReactNode;
    const title = e.title || e.type;

    switch (e.type) {
      case "run.start":
        icon = <Play size={14} />; break;
      case "plan.ready": {
        icon = <ListTree size={14} />; tone = "select";
        const plan = e.data as RunPlan | undefined;
        body = plan ? (
          <div className="space-y-1">
            {plan.steps.map((s, i) => (
              <div key={s.id} className="flex items-center gap-2 text-[12px] text-fg-muted">
                <span className="w-4 font-mono text-[11px] text-fg-subtle">{i + 1}</span>
                <PriorityIcon priority={s.risk === "high" ? "high" : "none"} size={14} label={null} />
                <span className="truncate">{s.title}</span>
                <code className="ml-auto font-mono text-[11px] text-fg-subtle">{s.tool}</code>
                <Badge tone={s.risk === "high" ? "warning" : "neutral"} variant="soft" size="sm">{s.risk === "high" ? "审批" : "自动"}</Badge>
              </div>
            ))}
            <div className="pt-1 font-mono text-[11px] text-fg-subtle">预估 {plan.estimatedSeconds}s · {plan.estimatedTokens} tokens · {"$" + plan.estimatedCost.toFixed(4)}</div>
          </div>
        ) : undefined;
        break;
      }
      case "step.start":
        icon = <CircleDot size={14} />;
        body = <span className="text-[12px] text-fg-subtle">{(e.data as { rationale?: string })?.rationale} · <code className="font-mono">{e.tool}</code></span>;
        break;
      case "tool.call":
        icon = <Terminal size={14} />;
        body = <CodeBlock code={JSON.stringify(e.data, null, 2)} language="json" title="arguments" maxHeight={200} />;
        break;
      case "approval.required": {
        icon = <ShieldAlert size={14} />; tone = "warning";
        const a = e.data as ApprovalRecord | undefined;
        body = a ? <div className="space-y-1 text-[12px]">
          <div className="text-fg-muted">{a.warning}</div>
          {a.details.slice(0, 4).map((row, i) => <div key={i} className="flex gap-2"><span className="w-16 shrink-0 text-fg-subtle">{row.label}</span><span className={"truncate " + (row.mono ? "font-mono" : "")}>{row.value}</span></div>)}
        </div> : undefined;
        break;
      }
      case "approval.decided":
        icon = e.message === "denied" ? <X size={14} /> : <Check size={14} />;
        tone = e.message === "denied" ? "danger" : "success"; break;
      case "tool.result": {
        const ok = Boolean((e.data as { ok?: boolean })?.ok);
        const artifact = (e.data as { artifactPath?: string })?.artifactPath;
        const child = (e.data as { childRun?: { summary?: string; steps?: number } })?.childRun;
        const diff = (e.data as { diff?: FileDiff })?.diff;
        const diag = (e.data as { diagnostic?: Diagnostic })?.diagnostic;
        icon = ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />;
        tone = ok ? "success" : "danger";
        body = (
          <div className="space-y-2">
            <CodeBlock code={e.message || ""} language="text" title={e.tool + (e.latencyMs ? " · " + e.latencyMs + "ms" : "")} maxHeight={240} wrap />
            {artifact && <Button size="xs" variant="secondary" leadingIcon={<FileText size={13} />} onClick={() => onOpenFile(artifact)}>在检查器中打开 {artifact}</Button>}
            {diff && <DiffView path={diff.path} before={diff.before} after={diff.after} onOpen={artifact ? () => onOpenFile(artifact) : undefined} onRestore={onRestore ? () => onRestore(e.stepId || "") : undefined} onBranch={onBranch ? () => onBranch(e.stepId || "") : undefined} />}
            {diag && <div className="rounded-md border border-warning/40 bg-warning/5 p-2 text-[12px] leading-5"><div className="font-medium text-warning-text">{diag.summary}</div><div className="text-fg-muted">{diag.suggestion}</div></div>}
            {child && <div className="flex items-center gap-2 text-[11px] text-fg-subtle"><GitBranch size={13} /> 子任务完成 {child.steps} 步 · {child.summary}</div>}
            {((e.type as string) === "subrun.done" || (e.data as { subRunId?: string })?.subRunId) && null}
          </div>
        );
        break;
      }
      case "step.done":
        icon = <Check size={14} />; tone = e.message === "denied" ? "warning" : "success"; break;
      case "step.error":
        icon = <AlertCircle size={14} />; tone = "danger"; break;
      case "run.done":
        icon = <CheckCircle2 size={14} />; tone = "success"; break;
      case "run.failed":
        icon = <AlertCircle size={14} />; tone = "danger"; break;
      case "run.canceled":
        icon = <Square size={14} />; tone = "warning"; break;
      case "system.alert":
        icon = <AlertCircle size={14} />; tone = "warning"; break;
      case "subrun.start":
        icon = <GitBranch size={14} />; tone = "select";
        body = <span className="text-[12px] text-fg-subtle">{e.message}</span>; break;
      case "subrun.done": {
        icon = <GitBranch size={14} />; tone = "success";
        const findings = (e.data as { findings?: string[] })?.findings || [];
        body = <div className="space-y-1 text-[12px] text-fg-muted"><div>{e.message}</div>{findings.slice(0, 3).map((f, i) => <div key={i} className="truncate text-fg-subtle">· {f}</div>)}</div>;
        break;
      }
      case "checkpoint.created":
        icon = <CheckCircle2 size={14} />; tone = "neutral"; break;
      case "checkpoint.restored":
        icon = <RotateCw size={14} />; tone = "warning"; break;
    }
    out.push({ ...base, title, icon, tone, body });
  }
  return out;
}

function BudgetBar({ events, settings }: { events: TraceEvent[]; settings: Settings }) {
  const done = events.filter((e) => e.type === "step.done" || e.type === "step.error").length;
  const cost = events.reduce((a, e) => a + (e.type === "tool.result" ? Math.ceil((e.tokens || 0) / 4) * 0.00028 / 1000 : 0), 0);
  const budget = settings.budgetUsd > 0 ? settings.budgetUsd : 0.5;
  const pct = Math.min(100, Math.round((cost / budget) * 100));
  const stepPct = Math.min(100, Math.round((done / Math.max(1, settings.maxSteps)) * 100));
  const money = "$" + cost.toFixed(4) + " / $" + budget.toFixed(2);
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-y border-border py-2.5 text-[11px] text-fg-subtle">
      <span className="flex items-center gap-2">
        <span>步骤</span>
        <span className="h-1 w-20 overflow-hidden rounded-full bg-track"><span className="block h-full bg-fg/60" style={{ width: stepPct + "%" }} /></span>
        <span className="font-mono text-fg-muted">{done}/{settings.maxSteps}</span>
      </span>
      <span className="flex items-center gap-2">
        <span>预算</span>
        <span className="h-1 w-20 overflow-hidden rounded-full bg-track"><span className={"block h-full " + (pct >= 90 ? "bg-danger" : "bg-success")} style={{ width: pct + "%" }} /></span>
        <span className="font-mono text-fg-muted">{money}</span>
      </span>
      <span className="ml-auto font-mono">本轮 {(settings.reasoningEffort || settings.effort)} · {settings.provider === "local" ? "local" : (settings.providers?.find((x) => x.id === settings.provider)?.name || settings.provider)} · {settings.apiFormat} · 上限 {settings.maxSteps} 步</span>
    </div>
  );
}

interface Props {
  session?: SessionRecord;
  events: TraceEvent[];
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  metrics: Metrics;
  draft: string;
  sending: boolean;
  onDraft: (v: string) => void;
  onSubmit: (prompt?: string) => void;
  onCancel: () => void;
  onApprove: (scope: "once" | "always") => void;
  onDeny: () => void;
  approvals: ApprovalRecord[];
  context: string[];
  onContext: (v: string[]) => void;
  onReview: () => void;
  onOpenFile: (path: string) => void;
  onRestoreCheckpoint?: (stepId: string) => void;
  onBranch?: (stepId: string) => void;
  onExportTrace?: () => void;
  onRetryRun?: () => void;
  onDuplicateSession?: () => void;
  onExportMetrics?: () => void;
  onOpenSettings?: () => void;
  onOpenApprovals?: () => void;
  onOpenTemplates?: () => void;
  sessionCount?: number;
  onToggleSidebar: () => void;
  onToggleDrawer: () => void;
  drawerOpen: boolean;
  tab: string;
  onTab: (v: string) => void;
}

const NAV = [
  { value: "run", label: "运行", icon: null },
  { value: "trace", label: "轨迹", icon: Activity },
  { value: "metrics", label: "指标", icon: LayoutPanelLeft },
];

export function RunCanvas({ session, events, settings, onSettings, metrics, draft, sending, onDraft, onSubmit, onCancel, onApprove, onDeny, approvals, context, onContext, onReview, onOpenFile, onRestoreCheckpoint, onBranch, onExportTrace, onRetryRun, onDuplicateSession, onExportMetrics, onOpenSettings, onOpenApprovals, onOpenTemplates, sessionCount = 0, onToggleSidebar, onToggleDrawer, drawerOpen, tab, onTab: setTab }: Props) {
  const [traceFilter, setTraceFilter] = useState<string[]>([]);
  const [tracePage, setTracePage] = useState(1);
  const [scheduleAt, setScheduleAt] = useState("");
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);
  const d = useMemo(() => derive(events), [events]);
  const timeline = useMemo(() => toTimeline(events, onOpenFile, onRestoreCheckpoint, onBranch), [events, onOpenFile, onRestoreCheckpoint, onBranch]);
  const isLive = d.status === "generating" && events.length > 0;
  const elapsed = d.startedAt ? Math.round((d.latencyMs || Date.now() - d.startedAt) / 1000) : 0;
  const progress = d.stepsTotal > 0 ? Math.min(1, d.stepsDone / d.stepsTotal) : 0;
  const stage = d.plan ? Math.min(d.stepsTotal, d.stepsDone + (isLive ? 1 : 0)) : 0;
  const stages = d.plan ? d.plan.steps.map((s) => s.title) : ["理解任务", "规划步骤", "执行工具", "生成结论"];
  const ledger = useMemo(() => events.filter((e) => e.type === "step.done" || e.type === "step.error"), [events]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const approvalRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [approvalRemaining, setApprovalRemaining] = useState<number | null>(null);
  const filtered = timeline.filter((t) => {
    if (!traceFilter.length) return true;
    const e = events.find((x) => x.id === t.id);
    if (!e) return true;
    if (traceFilter.includes("tool")) return e.type.includes("tool") || e.type === "step.start" || e.type === "step.done" || e.type === "step.error";
    if (traceFilter.includes("approval")) return e.type.startsWith("approval");
    if (traceFilter.includes("plan")) return e.type === "plan.ready" || e.type === "run.start" || e.type.startsWith("run.") || e.type === "system.alert";
    return false;
  });

  useEffect(() => {
    if (!scheduledFor || !draft.trim() || sending) return;
    const ms = new Date(scheduledFor).getTime() - Date.now();
    if (ms <= 0) { setScheduledFor(null); onSubmit(); return; }
    const t = window.setTimeout(() => { setScheduledFor(null); onSubmit(); }, Math.min(ms, 2_147_483_000));
    return () => window.clearTimeout(t);
  }, [scheduledFor, draft, sending, onSubmit]);

  const schedule = () => {
    if (!scheduleAt || !draft.trim()) return;
    const [h, m] = scheduleAt.split(":").map(Number);
    const at = new Date();
    at.setHours(h, m, 0, 0);
    if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
    setScheduledFor(at.toISOString());
  };

  const statusLabel = d.status === "done" ? "已完成" : d.status === "failed" ? "失败" : d.status === "canceled" ? "已取消" : d.approval ? "等待审批" : "执行中";
  const statusIcon = d.status === "done" ? "done" : d.status === "failed" ? "blocked" : d.status === "canceled" ? "canceled" : "in-progress";
  const lastEvent = events[events.length - 1];

  // Track whether the canvas is near the bottom; the panel auto-follows during live runs.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 48);
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (!isLive || !atBottom) return;
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [events, isLive, atBottom]);

  // Live approval countdown (runner cancels after 4 minutes of silence).
  useEffect(() => {
    if (!d.approval) { setApprovalRemaining(null); return; }
    const tick = () => setApprovalRemaining(Math.max(0, Math.round((240 - (Date.now() - d.approval!.createdAt) / 1000))));
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [d.approval?.id, d.approval?.createdAt]); // eslint-disable-line react-hooks/exhaustive-deps

  // When an approval appears, jump to it and focus the banner.
  const approvalId = d.approval?.id;
  useEffect(() => {
    if (!approvalId) return;
    const el = approvalRef.current;
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => el.querySelector("button")?.focus(), 250);
    }
  }, [approvalId]);
  const orbAction: AgentAction = !d.plan ? "planning" : lastEvent?.type === "approval.required" ? "listening"
    : lastEvent?.type === "tool.call" || lastEvent?.type === "tool.result" ? "working"
    : lastEvent?.type === "plan.ready" ? "analyzing"
    : lastEvent?.type === "subrun.start" || lastEvent?.type === "subrun.done" ? "searching"
    : d.stepsDone >= d.stepsTotal && d.stepsTotal > 0 ? "speaking" : "thinking";
  const orbLabel = orbAction === "planning" ? "规划步骤" : orbAction === "listening" ? "等待你的确认"
    : orbAction === "working" ? "调用工具执行" : orbAction === "analyzing" ? "分析计划"
    : orbAction === "searching" ? "委派子任务" : orbAction === "speaking" ? "汇总产出" : "处理任务";

  return (
    <main className="flex h-full min-w-0 flex-1 flex-col bg-transparent">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border/70 px-3 sm:px-5">
        <Tooltip content="会话列表" placement="bottom">
          <IconButton aria-label="打开会话列表" variant="ghost" size="sm" shape="square" onClick={onToggleSidebar}><Menu size={17} /></IconButton>
        </Tooltip>
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="max-sm:hidden truncate text-[14px] font-semibold tracking-[-0.02em] text-fg">{session?.title || "Stacks Agent"}</span>
          {isLive ? (
            <StatusPill size="sm" active label={orbLabel + (d.stepsTotal > 0 ? " · " + Math.min(d.stepsTotal, d.stepsDone + 1) + "/" + d.stepsTotal : "")} icon={<AgentStateOrb action={orbAction} size={24} />} />
          ) : events.length > 0 ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-subtle px-2 py-0.5 text-[12px] text-fg-muted">
              <StatusIcon status={statusIcon} size={14} label={null} />{statusLabel}
            </span>
          ) : null}
        </div>

        <nav aria-label="主视图" className="flex h-9 shrink-0 items-center gap-0.5 rounded-[10px] bg-subtle/80 p-0.5">
          {NAV.map((n) => {
            const on = tab === n.value;
            return (
              <button key={n.value} onClick={() => setTab(n.value)} aria-current={on ? "page" : undefined}
                className={"relative flex h-8 items-center gap-1.5 rounded-[8px] px-2.5 text-[13px] transition-colors " + (on ? "text-fg" : "text-fg-muted hover:text-fg") + " focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"}>
                {on && <motion.span layoutId="nav-pill" aria-hidden className="absolute inset-0 rounded-[8px] bg-surface shadow-[var(--shadow-hairline)]" transition={{ type: "spring", stiffness: 480, damping: 36 }} />}
                <span className="relative z-10 flex items-center gap-1.5">{n.icon && <n.icon size={14} />}<span className="hidden min-[480px]:inline">{n.label}</span></span>
              </button>
            );
          })}
        </nav>

        {onOpenTemplates && (
          <Tooltip content="任务模板" placement="bottom">
            <IconButton aria-label="打开任务模板" variant="ghost" size="sm" shape="square" onClick={onOpenTemplates}>
              <ListTree size={17} />
            </IconButton>
          </Tooltip>
        )}
        {onExportTrace && events.length > 0 && (
          <Tooltip content="导出轨迹 JSONL" placement="bottom">
            <IconButton aria-label="导出轨迹 JSONL" variant="ghost" size="sm" shape="square" className="hidden sm:inline-grid" onClick={onExportTrace}>
              <Download size={17} />
            </IconButton>
          </Tooltip>
        )}
        <Tooltip content="工作区" placement="bottom">
          <IconButton aria-label="打开工作区" aria-expanded={drawerOpen} variant="ghost" size="sm" shape="square" onClick={onToggleDrawer}>
            <PanelRight size={17} />
          </IconButton>
        </Tooltip>
        {onExportMetrics && (
          <Tooltip content="导出指标 CSV" placement="bottom">
            <IconButton aria-label="导出指标 CSV" variant="ghost" size="sm" shape="square" className="hidden sm:inline-grid" onClick={onExportMetrics}>
              <FileDown size={17} />
            </IconButton>
          </Tooltip>
        )}
        {onDuplicateSession && session && (
          <Tooltip content="复制会话" placement="bottom">
            <IconButton aria-label="复制会话" variant="ghost" size="sm" shape="square" className="hidden sm:inline-grid" onClick={onDuplicateSession}>
              <Copy size={17} />
            </IconButton>
          </Tooltip>
        )}
        {onRetryRun && events.length > 0 && (d.status === "failed" || d.status === "canceled" || d.status === "done") && (
          <Tooltip content="重试该运行" placement="bottom">
            <IconButton aria-label="重试该运行" variant="ghost" size="sm" shape="square" className="hidden sm:inline-grid" onClick={onRetryRun}>
              <RotateCw size={17} />
            </IconButton>
          </Tooltip>
        )}
        {onOpenApprovals && approvals.some((a) => a.status === "pending") && (
          <Tooltip content={approvals.filter((a) => a.status === "pending").length + " 个待审批"} placement="bottom">
            <IconButton aria-label="审批中心" variant="ghost" size="sm" shape="square" onClick={onOpenApprovals}>
              <AlertTriangle size={17} className="text-warning" />
            </IconButton>
          </Tooltip>
        )}
        {onOpenSettings && (
          <Tooltip content="运行时设置" placement="bottom">
            <IconButton aria-label="运行时设置" variant="ghost" size="sm" shape="square" onClick={onOpenSettings}>
              <Settings2 size={17} />
            </IconButton>
          </Tooltip>
        )}
        <BellButton count={approvals.length} badge="count" size="sm" label="审批通知" panelLabel="最近审批"
          panel={(api) => (
            <div className="w-[300px] p-3">
              <div className="mb-2 flex items-center justify-between text-[12px] text-fg-muted">
                <span>审批记录</span><span className="font-mono text-[11px]">{approvals.length}</span>
              </div>
              {approvals.length === 0 ? <p className="py-3 text-[12px] text-fg-subtle">暂无审批决定</p> : (
                <div className="divide-y divide-border/70">
                  {approvals.slice(0, 6).map((a) => (
                    <div key={a.id} className="py-2">
                      <div className="flex items-center gap-2 text-[12px]">
                        <span className="min-w-0 flex-1 truncate font-medium text-fg">{a.title}</span>
                        <Badge tone={a.status === "denied" ? "danger" : a.status === "pending" ? "warning" : "success"} size="sm">
                          {a.status === "once" ? "允许一次" : a.status === "always" ? "始终允许" : a.status === "denied" ? "已拒绝" : "待确认"}
                        </Badge>
                      </div>
                      <code className="font-mono text-[11px] text-fg-subtle">{a.tool}</code>
                    </div>
                  ))}
                </div>
              )}
              {d.approval && (
                <div className="mt-3 flex gap-2 border-t border-border pt-3">
                  <Button size="sm" variant="secondary" onClick={() => { onApprove("once"); api.close(); }}>允许一次</Button>
                  <Button size="sm" variant="outline" onClick={() => { onDeny(); api.close(); }}>拒绝</Button>
                </div>
              )}
            </div>
          )} />
      </header>

      <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-y-auto">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="min-h-full">
        {tab === "metrics" ? (
          <div className="mx-auto w-full max-w-[980px] px-6 py-8 sm:px-10"><MetricsView metrics={metrics} sessionCount={sessionCount} /></div>
        ) : tab === "trace" ? (
          <div className="mx-auto w-full max-w-[980px] space-y-5 px-6 py-8 sm:px-10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
              <h1 className="text-[20px] font-semibold tracking-[-0.01em]">执行轨迹 <span className="ml-1 font-mono text-[13px] font-normal text-fg-subtle">{events.length}</span></h1>
              <FilterChips multiple options={[
                { value: "tool", label: "工具" }, { value: "approval", label: "审批" }, { value: "plan", label: "计划与状态" },
              ]} value={traceFilter} onValueChange={setTraceFilter} />
            </div>
            {filtered.length ? (
              <div className="space-y-4">
                <Timeline events={filtered.slice((tracePage - 1) * 20, tracePage * 20)} aria-label="执行轨迹" />
                <Pagination total={filtered.length} page={tracePage} onPageChange={setTracePage} pageSize={20} aria-label="轨迹分页" />
              </div>
            ) :
              <EmptyState variant="no-results" title="暂无匹配事件" description="调整筛选条件或运行一次任务" />}
          </div>
        ) : (
          <div className="mx-auto w-full max-w-[860px] px-6 py-8 sm:px-10 sm:py-12">
            {events.length === 0 ? (
              <section className="space-y-10">
                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    <ThinkingSphere size={40} dots={140} />
                    <span className="inline-flex items-center gap-2 rounded-md bg-accent-soft px-2 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-accent-text">
                      本地运行
                    </span>
                  </div>
                  <h1 className="max-w-[16ch] text-[34px] font-semibold leading-[1.15] tracking-[-0.035em] sm:text-[40px]">
                    Stacks Agent
                  </h1>
                  <p className="max-w-[48ch] text-[15px] leading-6 text-fg-muted">
                    先审计划，再跑工具；高风险写入会停下来等你确认。结论与产物都留在本地工作区。
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-fg-subtle">
                    <span className="inline-flex items-center gap-1.5"><Kbd>⌘↵</Kbd> 运行</span>
                    <span className="inline-flex items-center gap-1.5"><Kbd>⌘⇧↵</Kbd> 审阅计划</span>
                    <span className="inline-flex items-center gap-1.5"><Kbd>⌘K</Kbd> 命令面板</span>
                  </div>
                </div>
                <div className="overflow-hidden rounded-[14px] border border-border/80 bg-surface/70 shadow-[var(--shadow-card)]">
                  {SUGGESTIONS.map((s, i) => (
                    <button key={s.label} onClick={() => onSubmit(s.prompt)}
                      className="group flex min-h-14 w-full items-center gap-4 border-b border-border/70 px-4 py-3.5 text-left transition-colors last:border-b-0 hover:bg-subtle/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-subtle font-mono text-[11px] text-fg-subtle transition-colors group-hover:bg-accent group-hover:text-[#12161e]">0{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-medium text-fg">{s.label}</span>
                        <span className="block truncate text-[12px] text-fg-subtle">{s.note}</span>
                      </span>
                      <ArrowRight size={15} className="shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-fg" />
                    </button>
                  ))}
                </div>
              </section>
            ) : (
              <div className="space-y-8">
                {isLive && (
                  <GenerationProgress
                    title={d.plan ? d.plan.intent + " · " + d.plan.steps.length + " 步" : "解析任务意图"}
                    doneTitle="运行完成"
                    status={d.status}
                    stages={stages}
                    stage={stage}
                    progress={progress}
                    output={d.answer || d.prompt}
                    tokens={d.tokens || undefined}
                    eta={isLive && d.plan ? Math.max(1, Math.round(d.plan.estimatedSeconds * (1 - progress))) : undefined}
                    elapsed={elapsed}
                    error={d.error}
                    defaultOutputOpen={false}
                    onCancel={onCancel}
                    onRetry={d.status === "failed" || d.status === "canceled" ? () => onSubmit(d.prompt || draft) : undefined}
                  />
                )}

                {d.approval && (
                  <div ref={approvalRef} tabIndex={-1} role="alert" aria-live="assertive" className="outline-none" aria-label="高风险操作审批">
                  <ApprovalRequest
                    overline="高风险操作"
                    title={d.approval.title}
                    description="该步骤需要人工确认后才会继续执行，拒绝则跳过当前步骤。"
                    warning={d.approval.warning}
                    risk="high"
                    expiry={approvalRemaining === null ? "4 分钟内有效" : approvalRemaining >= 60 ? "还有 " + Math.floor(approvalRemaining / 60) + " 分 " + String(approvalRemaining % 60).padStart(2, "0") + " 秒后自动拒绝" : "还有 " + approvalRemaining + " 秒后自动拒绝"}
                    details={d.approval.details}
                    allowAlways
                    onApprove={onApprove}
                    onDeny={onDeny}
                  />
                  </div>
                )}

                {d.status === "failed" && !isLive && (
                  <div className="flex items-start gap-2 border-l-2 border-danger pl-3 text-[13px] text-danger-text">
                    <AlertCircle size={15} className="mt-0.5 shrink-0" />
                    <div><span className="font-medium">运行失败</span>{d.error && <span className="ml-2">{d.error}</span>}</div>
                  </div>
                )}

                <article className="space-y-5">
                  <h1 className="text-balance text-[24px] font-semibold leading-[1.3] tracking-[-0.02em] sm:text-[28px]">{d.prompt || session?.title}</h1>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border pb-3 font-mono text-[11px] text-fg-subtle">
                    <span>{d.stepsDone}/{d.stepsTotal || "?"} 步</span>
                    <span>·</span><span>{d.toolCalls} 次工具</span>
                    <span>·</span><span>{(d.latencyMs / 1000).toFixed(1)}s</span>
                    <span>·</span>
                    <span className="inline-flex items-baseline gap-1 align-baseline"><RollingNumber value={d.tokens} size="md" delta={false} announce={false}
                      className="text-[11px]! [&>span>span]:text-[11px]! [&>span>span]:leading-4! [&>span>span]:font-mono" /> tok</span>
                    {d.answer && <span className="ml-auto flex items-center gap-1 font-sans text-[12px]">
                      <CopyButton value={d.answer} label="复制" size="sm" />
                    </span>}
                  </div>
                  {d.answer ? (
                    <div className="answer-prose max-w-[68ch]">
                      <ContentResolve loading={d.answer.length === 0 && isLive} order="flow" speed={2}>
                        <Markdown text={d.answer} />
                      </ContentResolve>
                    </div>
                  ) : isLive ? (
                    <p className="text-[14px] text-fg-subtle">正在执行工具并汇总结论…</p>
                  ) : null}
                </article>

                {d.artifacts.length > 0 && (
                  <section className="border-t border-border pt-4">
                    <h2 className="mb-2 text-[12px] font-medium text-fg-muted">产物</h2>
                    <div className="flex flex-wrap gap-x-5 gap-y-1">
                      {d.artifacts.map((a) => (
                        <button key={a} onClick={() => onOpenFile(a)}
                          className="inline-flex min-h-8 items-center gap-1.5 font-mono text-[12px] text-fg-muted underline-offset-4 hover:text-fg hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]">
                          <FileText size={13} />{a}
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                <ExecutionGraph events={events} onBranch={onBranch} />

                {ledger.length > 0 && (
                  <section className="border-t border-border pt-4">
                    <div className="mb-2 flex items-center justify-between">
                      <h2 className="text-[12px] font-medium text-fg-muted">步骤记录</h2>
                      <button className="inline-flex items-center gap-1 text-[12px] text-fg-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]" onClick={() => setTab("trace")}>
                        完整轨迹 <ArrowRight size={12} />
                      </button>
                    </div>
                    <div>
                      {ledger.map((e, i) => (
                        <div key={e.id} className="flex min-h-9 items-center gap-3 border-b border-border/60 text-[13px]">
                          <span className="w-5 shrink-0 font-mono text-[11px] text-fg-subtle">{String(i + 1).padStart(2, "0")}</span>
                          <span className="min-w-0 flex-1 truncate text-fg-muted">{e.title}</span>
                          <code className="hidden shrink-0 font-mono text-[11px] text-fg-subtle sm:inline">{e.tool}</code>
                          {e.message === "denied" ? <Badge tone="warning" size="sm">跳过</Badge> :
                            e.type === "step.error" ? <X size={14} className="text-danger" /> : <Check size={14} className="text-success" />}
                          <span className="w-14 shrink-0 text-right font-mono text-[11px] text-fg-subtle">{e.latencyMs ? e.latencyMs + "ms" : "—"}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        )}
          </motion.div>
        </AnimatePresence>
        {!atBottom && (
          <button
            onClick={() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })}
            aria-label="回到最新"
            className="sticky bottom-3 left-1/2 z-10 ml-[calc(50%-28px)] inline-flex h-8 w-[120px] -translate-x-1/2 items-center justify-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-[12px] font-medium text-fg shadow-[var(--shadow-card)] transition-opacity hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)]">
            <ArrowDown size={13} /> 回到底部
          </button>
        )}
      </div>

      <footer className="composer-dock shrink-0 border-t border-border/70 px-4 pb-3 pt-2 sm:px-6">
        <Composer
          draft={draft}
          onDraft={onDraft}
          onSubmit={() => onSubmit()}
          onReview={onReview}
          sending={sending || isLive}
          failed={d.status === "failed"}
          onCancel={onCancel}
          settings={settings}
          onSettings={onSettings}
          context={context}
          onContext={onContext}
          scheduleAt={scheduleAt}
          onScheduleAt={setScheduleAt}
          onSchedule={schedule}
          scheduledFor={scheduledFor}
          onCancelScheduled={() => setScheduledFor(null)}
        />
      </footer>
    </main>
  );
}