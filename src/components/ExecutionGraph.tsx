import { useMemo } from "react";
import { motion, useReducedMotion, AnimatePresence } from "motion/react";
import { Bot, CircleDot, CheckCircle2, AlertCircle, GitBranch } from "lucide-react";
import { AvatarStack } from "./ui/avatar-stack";
import type { TraceEvent } from "../types";

interface Node {
  id: string;
  title: string;
  tool?: string;
  status: "pending" | "running" | "done" | "error" | "skipped";
  kind: "step" | "subrun";
  depth: number;
}

function build(events: TraceEvent[]): Node[] {
  const nodes: Node[] = [];
  for (const e of events) {
    if (e.type === "step.start" && e.stepId) {
      const existing = nodes.find((n) => n.id === e.stepId);
      if (!existing) nodes.push({ id: e.stepId, title: e.title || e.stepId, tool: e.tool, status: "running", kind: "step", depth: 0 });
      else existing.status = "running";
    }
    if (e.type === "step.done" && e.stepId) {
      const n = nodes.find((x) => x.id === e.stepId);
      if (n) n.status = e.message === "denied" ? "skipped" : "done";
    }
    if (e.type === "step.error" && e.stepId) {
      const n = nodes.find((x) => x.id === e.stepId);
      if (n) n.status = "error";
    }
    if (e.type === "subrun.done") {
      const data = e.data as { subRunId?: string; steps?: number; findings?: string[]; stepId?: string } | undefined;
      if (data?.subRunId) {
        const parent = nodes.find((n) => n.id === data.stepId);
        nodes.push({ id: data.subRunId, title: "子任务 · " + (data.steps || 0) + " 个来源", status: "done", kind: "subrun", depth: parent ? 1 : 0 });
      }
    }
  }
  return nodes;
}

export function ExecutionGraph({ events, onBranch }: { events: TraceEvent[]; onBranch?: (stepId: string) => void }) {
  const nodes = useMemo(() => build(events), [events]);
  const reduce = useReducedMotion();
  if (!nodes.length) return null;
  return (
    <section className="border-t border-border pt-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h2 className="text-[12px] font-medium text-fg-muted">执行图</h2>
          <AvatarStack size={24} max={4} people={[
            { id: "lead", name: "Main", meta: nodes.filter((n) => n.kind === "step").length + " 个步骤" },
            ...nodes.filter((n) => n.kind === "subrun").map((n) => ({ id: n.id, name: "Sub-task " + n.id.slice(-2).toUpperCase(), meta: n.title })),
          ]}
            aria-label="执行参与者" />
        </div>
        <span className="font-mono text-[11px] text-fg-subtle">{nodes.filter((n) => n.kind === "step").length} 步 · {nodes.filter((n) => n.kind === "subrun").length} 子任务</span>
      </div>
      <div className="flex flex-wrap items-stretch gap-0 overflow-x-auto pb-1" role="list">
        <AnimatePresence initial={false}>
        {nodes.map((n, i) => (
          <motion.div
            key={n.id}
            role="listitem"
            layout={!reduce}
            initial={reduce ? false : { opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.92 }}
            transition={{ type: "spring", stiffness: 480, damping: 34 }}
            className="flex items-center"
          >
            {i > 0 && <span className="mx-1 h-px w-4 shrink-0 bg-border" aria-hidden />}
            <div className={
              "flex min-w-[136px] max-w-[200px] flex-col gap-1 rounded-md border px-2.5 py-2 " +
              (n.status === "error" ? "border-danger/40 bg-danger/5" : n.status === "skipped" ? "border-border bg-surface/40 opacity-70" : n.status === "done" ? "border-border bg-surface/60" : "border-select/50 bg-surface")
            }>
              <div className="flex items-center gap-1.5 text-[11px]">
                {n.kind === "subrun" ? <Bot size={13} className="text-fg-muted" /> :
                  n.status === "done" ? <CheckCircle2 size={13} className="text-success" /> :
                  n.status === "error" ? <AlertCircle size={13} className="text-danger" /> :
                  n.status === "skipped" ? <GitBranch size={13} className="text-fg-subtle" /> :
                  <CircleDot size={13} className={"text-select " + (reduce ? "" : "animate-pulse")} />}
                <span className="font-mono text-fg-subtle">{n.kind === "subrun" ? "sub" : n.id}</span>
                {onBranch && n.kind === "step" && n.status === "done" && (
                  <button onClick={() => onBranch(n.id)} className="ml-auto rounded px-1 text-[10px] text-fg-subtle hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]" aria-label={"从 " + n.id + " 分支"}>分支</button>
                )}
              </div>
              <span className="line-clamp-2 text-[12px] leading-4 text-fg">{n.title}</span>
              {n.tool && <code className="truncate font-mono text-[10px] text-fg-subtle">{n.tool}</code>}
            </div>
          </motion.div>
        ))}
        </AnimatePresence>
      </div>
    </section>
  );
}
