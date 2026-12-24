import { useState } from "react";
import { LayoutTemplate } from "lucide-react";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { CopyPromptBox } from "./ui/copy-prompt-box";
import { DialogShell } from "./ui/dialog-shell";
import type { TaskTemplate } from "../types";

interface Props {
  templates: TaskTemplate[];
  onClose: () => void;
  onPick: (prompt: string) => void;
}

export function TemplatesDialog({ templates, onClose, onPick }: Props) {
  const [activeId, setActiveId] = useState(templates[0]?.id || "");
  const active = templates.find((t) => t.id === activeId) || templates[0];
  const [params, setParams] = useState<Record<string, string>>(() => Object.fromEntries((templates[0]?.params || []).map((p) => [p.key, p.defaultValue])));

  const resolved = active
    ? (active.params || []).reduce((text, p) => text.split("{{" + p.key + "}}").join(params[p.key] ?? p.defaultValue), active.prompt)
    : "";

  return (
    <DialogShell
      title="任务模板"
      icon={<LayoutTemplate size={16} />}
      description="从参数化模板开始，填入任务前可预览解析结果"
      size="lg"
      bodyClassName="p-0"
      onClose={onClose}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          <Button variant="ghost" size="md" className="min-h-11 sm:min-h-0" onClick={onClose}>取消</Button>
          <Button variant="primary" size="md" className="min-h-11 sm:min-h-0" disabled={!active}
            onClick={() => { if (!active) return; onPick(resolved); onClose(); }}>填入任务</Button>
        </div>
      }
    >
      <div className="grid min-h-0 grid-cols-1 sm:grid-cols-[224px_minmax(0,1fr)]">
        <nav aria-label="模板列表" className="flex gap-1 overflow-x-auto border-b border-border p-2 sm:flex-col sm:overflow-y-auto sm:border-b-0 sm:border-r sm:p-3">
          {templates.map((t) => {
            const on = active?.id === t.id;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setActiveId(t.id);
                  setParams(Object.fromEntries((t.params || []).map((p) => [p.key, p.defaultValue])));
                }}
                aria-current={on ? "true" : undefined}
                className={"flex min-h-11 shrink-0 flex-col items-start justify-center gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors sm:w-full " +
                  (on ? "border-select bg-surface" : "border-transparent hover:bg-surface/60") + " focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"}
              >
                <span className="whitespace-nowrap text-[13px] font-medium text-fg sm:whitespace-normal">{t.name}</span>
                <span className="hidden line-clamp-2 text-[12px] leading-4 text-fg-subtle sm:block">{t.description}</span>
              </button>
            );
          })}
        </nav>
        <div className="min-h-0 space-y-6 overflow-y-auto p-4 sm:p-6">
          {!active ? <p className="text-[13px] text-fg-subtle">暂无模板</p> : (
            <>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[17px] font-semibold leading-6 tracking-[-0.01em] text-fg">{active.name}</h3>
                  {active.tags.map((tag) => <Badge key={tag} size="sm" variant="outline">{tag}</Badge>)}
                </div>
                <p className="max-w-[60ch] text-[13px] leading-5 text-fg-muted">{active.description}</p>
              </div>
              {(active.params || []).length > 0 && (
                <fieldset className="space-y-4">
                  <legend className="text-[12px] font-medium uppercase tracking-wide text-fg-subtle">参数</legend>
                  {(active.params || []).map((p) => (
                    <Input key={p.key} label={p.label} size="md" value={params[p.key] ?? ""} onValueChange={(v: string) => setParams((prev) => ({ ...prev, [p.key]: v }))} />
                  ))}
                </fieldset>
              )}
              <div className="space-y-2">
                <div className="text-[12px] font-medium text-fg-muted">最终任务描述</div>
                <CopyPromptBox prompt={resolved} label="Resolved prompt" copyLabel="复制任务" copiedLabel="已复制" />
              </div>
            </>
          )}
        </div>
      </div>
    </DialogShell>
  );
}
