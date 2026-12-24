import { useState } from "react";
import { ShieldCheck, ShieldAlert, ShieldX } from "lucide-react";
import { FilterChips } from "./ui/filter-chips";
import { StatusIcon } from "./ui/status-icon";
import { PriorityIcon } from "./ui/priority-icon";
import { DateChip } from "./ui/date-chip";
import { EmptyState } from "./ui/empty-state";
import type { ApprovalRecord } from "../types";

const STATUS_MAP: Record<ApprovalRecord["status"], { label: string; status: "done" | "blocked" | "in-review"; icon: React.ReactNode }> = {
  once: { label: "允许一次", status: "done", icon: <ShieldCheck size={14} /> },
  always: { label: "始终允许", status: "done", icon: <ShieldCheck size={14} /> },
  denied: { label: "已拒绝", status: "blocked", icon: <ShieldX size={14} /> },
  pending: { label: "待确认", status: "in-review", icon: <ShieldAlert size={14} /> },
};

export function AuditPanel({ approvals }: { approvals: ApprovalRecord[] }) {
  const [filter, setFilter] = useState<string[]>([]);
  const rows = approvals.filter((a) => filter.length === 0 || filter.includes(a.status));
  const allowed = approvals.filter((a) => a.status === "once" || a.status === "always").length;
  const denied = approvals.filter((a) => a.status === "denied").length;
  const pending = approvals.filter((a) => a.status === "pending").length;
  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center justify-between text-[12px] text-fg-muted">
        <span>审批审计</span>
        <span className="font-mono text-[11px] text-fg-subtle">{approvals.length} 条</span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-fg-muted">
        <span className="rounded-full bg-success/10 px-2 py-0.5 font-mono text-[11px] text-success-text">✓ {allowed} 允许</span>
        <span className="rounded-full bg-danger/10 px-2 py-0.5 font-mono text-[11px] text-danger-text">✕ {denied} 拒绝</span>
        {pending > 0 && <span className="rounded-full bg-warning/10 px-2 py-0.5 font-mono text-[11px] text-warning-text">⏳ {pending} 待确认</span>}
      </div>
      <FilterChips size="sm" options={[
        { value: "once", label: "允许一次" }, { value: "always", label: "始终允许" }, { value: "denied", label: "已拒绝" },
      ]} value={filter} onValueChange={setFilter} />
      {rows.length === 0 ? (
        <EmptyState variant="no-results" title="暂无审批记录" description="高风险工具执行前会在这里留下决定" />
      ) : (
        <div className="divide-y divide-border/70 border-t border-border">
          {rows.map((a) => {
            const s = STATUS_MAP[a.status];
            return (
              <div key={a.id} className="py-3">
                <div className="flex items-center gap-2">
                  <StatusIcon status={s.status} size={14} label={null} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">{a.title}</span>
                  <PriorityIcon priority={a.risk === "high" ? "high" : "none"} size={14} label={null} />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-fg-muted">
                  <span className="inline-flex items-center gap-1">{s.icon}{s.label}</span>
                  <code className="font-mono text-[11px] text-fg-subtle">{a.tool}</code>
                  <DateChip date={new Date(a.createdAt)} variant="plain" size="sm" icon={false} className="ml-auto" />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
