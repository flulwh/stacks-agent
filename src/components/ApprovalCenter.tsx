import { useMemo } from "react";
import { ShieldAlert, Check, X, Clock } from "lucide-react";
import { DialogShell } from "./ui/dialog-shell";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { EmptyState } from "./ui/empty-state";
import type { ApprovalRecord, SessionRecord } from "../types";

interface Props {
  open: boolean;
  onClose: () => void;
  approvals: ApprovalRecord[];
  sessions: SessionRecord[];
  onApprove: (approval: ApprovalRecord, scope: "once" | "always") => void;
  onDeny: (approval: ApprovalRecord) => void;
  onSelectSession?: (id: string) => void;
}

const STATUS_META: Record<ApprovalRecord["status"], { label: string; tone: "warning" | "success" | "danger" | "neutral" }> = {
  pending: { label: "待确认", tone: "warning" },
  once: { label: "允许一次", tone: "success" },
  always: { label: "始终允许", tone: "success" },
  denied: { label: "已拒绝", tone: "danger" },
};

export function ApprovalCenter({ open, onClose, approvals, sessions, onApprove, onDeny, onSelectSession }: Props) {
  const sessionTitle = useMemo(() => {
    const map = new Map(sessions.map((s) => [s.id, s.title]));
    return (id: string) => map.get(id) || "—";
  }, [sessions]);

  const pending = approvals.filter((a) => a.status === "pending");
  const resolved = approvals.filter((a) => a.status !== "pending");

  if (!open) return null;

  const renderRow = (a: ApprovalRecord) => {
    const meta = STATUS_META[a.status] || STATUS_META.pending;
    const sessionId = findSessionOf(a, sessions);
    return (
      <div key={a.id} className="rounded-xl border border-border bg-surface px-3.5 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-medium text-fg">{a.title}</span>
              <Badge tone={meta.tone} size="sm">{meta.label}</Badge>
            </div>
            <div className="mt-1 flex items-center gap-2 font-mono text-[11px] text-fg-subtle">
              <span>{a.tool}</span>
              <span>·</span>
              <span className="truncate" title={sessionId ? sessionTitle(sessionId) : undefined}>
                {sessionId ? sessionTitle(sessionId) : "—"}
              </span>
              {sessionId && (
                <button className="underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]" onClick={() => onSelectSession?.(sessionId)}>
                  打开
                </button>
              )}
            </div>
          </div>
          {a.status === "pending" && (
            <div className="flex shrink-0 gap-1.5">
              <Button size="sm" variant="primary" leadingIcon={<Check size={12} />}
                onClick={() => onApprove(a, "once")}>允许</Button>
              <Button size="sm" variant="ghost" title="之后相同工具也允许"
                onClick={() => onApprove(a, "always")}>始终允许</Button>
              <Button size="sm" variant="outline" leadingIcon={<X size={12} />}
                onClick={() => onDeny(a)}>拒绝</Button>
            </div>
          )}
        </div>
        {a.warning && <p className="mt-2 text-[12px] leading-5 text-warning-text">{a.warning}</p>}
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-fg-subtle">
          <span className="inline-flex items-center gap-1"><Clock size={10} />{new Date(a.createdAt).toLocaleString("zh-CN", { hour12: false })}</span>
          <span>{a.id}</span>
        </div>
      </div>
    );
  };

  return (
    <DialogShell title="审批中心" icon={<ShieldAlert size={15} />} size="lg" onClose={onClose}
      headerActions={pending.length > 0 ? <Badge tone="warning" size="sm">{pending.length} 待处理</Badge> : undefined}>
      {approvals.length === 0 ? (
        <EmptyState variant="no-results" title="没有审批记录" description="高风险操作会在这里停下来等你确认" />
      ) : (
        <div className="space-y-3">
          {pending.length > 0 && (
            <section aria-label="待处理">
              <h3 className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-fg-subtle">待处理 · {pending.length}</h3>
              <div className="space-y-2">{pending.map(renderRow)}</div>
            </section>
          )}
          {resolved.length > 0 && (
            <section aria-label="已处理">
              <h3 className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-fg-subtle">已处理 · {resolved.length}</h3>
              <div className="space-y-2">{resolved.slice(0, 20).map(renderRow)}</div>
            </section>
          )}
        </div>
      )}
    </DialogShell>
  );
}

function findSessionOf(approval: ApprovalRecord, sessions: SessionRecord[]): string | null {
  for (const s of sessions) {
    if (s.runs.some((r) => r.id === approval.runId)) return s.id;
  }
  return null;
}
