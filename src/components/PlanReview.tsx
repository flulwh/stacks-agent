import { useMemo, useState } from "react";
import { ArrowRight, RotateCw, X, ShieldAlert, ListTree } from "lucide-react";
import { Accordion, type AccordionItem } from "./ui/accordion";
import { Checkbox } from "./ui/checkbox";
import { FilterChips } from "./ui/filter-chips";
import { MetricStrip } from "./ui/metric-strip";
import { PriorityIcon } from "./ui/priority-icon";
import { Badge } from "./ui/badge";
import { CodeBlock } from "./ui/code-block";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { SortableList, type SortableListItem } from "./ui/sortable-list";
import { Tooltip } from "./ui/tooltip";
import { DialogShell } from "./ui/dialog-shell";
import type { RunPlan } from "../types";

/** Mark steps as irreversible vs. reversible so the user can see the blast radius before approving. */
function irreversibleTool(tool: string) {
  return tool === "shell.exec" || tool === "fs.write";
}

interface Props {
  prompt: string;
  plan: RunPlan;
  loading?: boolean;
  onConfirm: (skipSteps: string[], plan: RunPlan) => void;
  onCancel: () => void;
  onRegenerate: () => void;
}

export function PlanReview({ prompt, plan: initialPlan, loading, onConfirm, onCancel, onRegenerate }: Props) {
  const [plan, setPlan] = useState<RunPlan>(() => initialPlan);
  const [enabled, setEnabled] = useState<string[]>(() => initialPlan.steps.map((s) => s.id));
  const [editing, setEditing] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftArgs, setDraftArgs] = useState("");
  const [draftError, setDraftError] = useState("");
  const [filter, setFilter] = useState<string[]>([]);
  const visible = useMemo(() => plan.steps.filter((s) => {
    const high = filter.includes("high") ? s.risk === "high" : true;
    const low = filter.includes("low") ? s.risk === "low" : true;
    const irreversible = filter.includes("irreversible") ? irreversibleTool(s.tool) : true;
    return high && low && irreversible;
  }), [plan.steps, filter]);

  const items: AccordionItem[] = visible.map((s) => ({
    value: s.id,
    title: s.title,
    icon: <PriorityIcon priority={s.risk === "high" ? "high" : "none"} size={14} label={null} />,
    content: (
      <div className="space-y-3 pl-1">
        <div className="flex flex-wrap items-center gap-2">
          <code className="font-mono text-[12px] text-fg">{s.tool}</code>
          <Badge tone={s.risk === "high" ? "warning" : "neutral"} size="sm">{s.risk === "high" ? "需人工审批" : "自动放行"}</Badge>
          <Badge tone={irreversibleTool(s.tool) ? "danger" : "neutral"} variant={irreversibleTool(s.tool) ? "solid" : "outline"} size="sm">{irreversibleTool(s.tool) ? "不可逆" : "可逆"}</Badge>
          {s.optional && <Badge variant="outline" size="sm">可选</Badge>}
          <span className="ml-auto font-mono text-[11px] text-fg-subtle">{s.id}</span>
        </div>
        <p className="max-w-[68ch] text-[13px] leading-6 text-fg-muted">{s.rationale}</p>
        <CodeBlock code={JSON.stringify(s.args, null, 2)} language="json" title="参数" lineNumbers={false} wrap maxHeight={180} />
        <Checkbox size="md" checked={enabled.includes(s.id)} label="包含此步骤"
          description="取消勾选后该步骤不会进入执行计划"
          onCheckedChange={(v) => setEnabled((prev) => v ? [...prev, s.id] : prev.filter((x) => x !== s.id))} />
      </div>
    ),
  }));

  const skipSteps = plan.steps.filter((s) => !enabled.includes(s.id)).map((s) => s.id);
  const highCount = plan.steps.filter((s) => s.risk === "high" && enabled.includes(s.id)).length;
  const irreversibleCount = plan.steps.filter((s) => irreversibleTool(s.tool) && enabled.includes(s.id)).length;

  return (
    <DialogShell
      title="审阅执行计划"
      icon={<ListTree size={16} />}
      description={prompt || "正在生成计划…"}
      size="xl"
      bodyClassName="px-4 py-4 sm:px-6 sm:py-5"
      onClose={onCancel}
      headerActions={
        <>
          <Tooltip content="重新生成计划" shortcut={["⌘", "⇧", "R"]}>
            <Button size="sm" variant="ghost" className="min-h-11 sm:min-h-0" leadingIcon={<RotateCw size={14} />} onClick={onRegenerate} disabled={loading} loading={loading}>重算</Button>
          </Tooltip>
          <Button size="sm" variant="ghost" className="min-h-11 sm:min-h-0" leadingIcon={<X size={14} />} onClick={onCancel}>取消</Button>
        </>
      }
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-[12px] leading-5 text-fg-muted">
            已选 <span className="font-mono text-fg">{enabled.length}</span> 步
            {skipSteps.length > 0 && <> · 跳过 <span className="font-mono text-fg">{skipSteps.join(", ")}</span></>}
            {highCount > 0 && <span className="ml-2 inline-flex items-center gap-1 text-warning-text"><ShieldAlert size={13} /> {highCount} 步将在执行前请求确认</span>}
            {irreversibleCount > 0 && (
              <span className="ml-2 inline-flex items-center gap-1 text-danger-text" role="alert">
                <ShieldAlert size={13} /> {irreversibleCount} 步不可回滚（将被直接执行，请仔细核对）
              </span>
            )}
          </span>
          <div className="flex items-center gap-2">
            <Button size="md" variant="outline" className="min-h-11 flex-1 sm:min-h-0 sm:flex-none" onClick={onCancel}>返回修改</Button>
            <Button size="md" variant="primary" className="min-h-11 flex-1 sm:min-h-0 sm:flex-none" trailingIcon={<ArrowRight size={14} />}
              disabled={enabled.length === 0 || loading} onClick={() => onConfirm(skipSteps, plan)}>按计划运行</Button>
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        <MetricStrip className="rounded-none! shadow-none! [&>dl]:rounded-none! [&>dl]:border-y [&>dl]:border-border [&>dl]:bg-transparent! [&>dl>div]:py-3.5"
          metrics={[
          { value: enabled.length, label: "已选步骤", suffix: " / " + plan.steps.length },
          { value: highCount, label: "需审批" },
          { value: plan.estimatedSeconds, label: "预估耗时", suffix: "s" },
          { value: plan.estimatedCost, decimals: 4, label: "预估成本", prefix: "$" },
          { value: irreversibleCount, label: "不可逆步骤" },
        ]} />

        <section className="space-y-3" aria-label="计划步骤">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <span className="font-mono text-[12px] text-fg-muted">{plan.intent}</span>
            <FilterChips size="sm" options={[
              { value: "high", label: "需审批", count: plan.steps.filter((s) => s.risk === "high").length },
              { value: "low", label: "自动", count: plan.steps.filter((s) => s.risk === "low").length },
              { value: "irreversible", label: "不可逆", count: plan.steps.filter((s) => irreversibleTool(s.tool)).length },
            ]} value={filter} onValueChange={setFilter} />
          </div>
          {visible.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-fg-subtle">没有符合筛选条件的步骤</p>
          ) : (
            <Accordion items={items} variant="plain" size="sm" type="multiple" defaultValue={plan.steps.map((s) => s.id)} headingLevel={3} />
          )}
        </section>

        <section className="space-y-3 border-t border-border pt-6" aria-label="调整执行顺序">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-fg-muted">调整执行顺序（拖动或键盘移动）</span>
            <span className="font-mono text-[11px] text-fg-subtle">{plan.steps.length} 步</span>
          </div>
          <SortableList
            size="sm"
            numbered
            items={plan.steps.map<SortableListItem>((s) => ({
              id: s.id,
              label: s.title,
              description: <span className="font-mono text-[11px] text-fg-subtle">{s.tool} · {s.id}</span>,
              trailing: (
                <button
                  onClick={() => { setEditing(editing === s.id ? null : s.id); setDraftTitle(s.title); setDraftArgs(JSON.stringify(s.args, null, 2)); setDraftError(""); }}
                  className="inline-flex min-h-11 items-center rounded-lg px-2 text-[12px] text-fg-muted hover:text-fg sm:min-h-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"
                >{editing === s.id ? "收起" : "编辑"}</button>
              ),
            }))}
            onItemsChange={(ordered) => {
              setPlan((p) => ({ ...p, steps: [...p.steps].sort((a, b) => (ordered.findIndex((i) => i.id === a.id) - ordered.findIndex((i) => i.id === b.id))), summary: ordered.map((i) => { const s = p.steps.find((x) => x.id === i.id); return s ? s.title : String(i.label); }).join(" → ") }));
            }}
          />
          {editing && (() => {
            const step = plan.steps.find((s) => s.id === editing);
            if (!step) return null;
            return (
              <div className="space-y-4 rounded-lg border border-border bg-surface/50 p-4">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-fg-subtle">{step.id} · {step.tool}</span>
                </div>
                <Input label="步骤标题" value={draftTitle} onValueChange={setDraftTitle} size="md" />
                <Textarea label="步骤参数 JSON" value={draftArgs} onValueChange={setDraftArgs} size="md" error={draftError || undefined}
                  autoGrow={false} minRows={6} maxRows={12} spellCheck={false} className="[&_textarea]:font-mono" />
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="primary" className="min-h-11 sm:min-h-0" onClick={() => {
                    try {
                      const parsed = JSON.parse(draftArgs) as Record<string, unknown>;
                      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("参数必须是 JSON 对象");
                      const title = draftTitle.trim() || step.title;
                      setPlan((p) => ({ ...p, steps: p.steps.map((s) => s.id === editing ? { ...s, title, args: parsed } : s) }));
                      setEditing(null);
                    } catch (e) { setDraftError((e as Error).message); }
                  }}>保存步骤</Button>
                  <Button size="sm" variant="ghost" className="min-h-11 sm:min-h-0" onClick={() => setEditing(null)}>取消</Button>
                </div>
              </div>
            );
          })()}
        </section>
      </div>
    </DialogShell>
  );
}
