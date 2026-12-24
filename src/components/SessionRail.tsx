import { useState } from "react";
import { Plus, Settings2, Trash2, PanelLeftClose, Search } from "lucide-react";
import { Button } from "./ui/button";
import { IconButton } from "./ui/icon-button";
import { ThemeToggle } from "./ui/theme-toggle";
import { Badge } from "./ui/badge";
import { Tooltip } from "./ui/tooltip";
import { Popover } from "./ui/popover";
import { Input } from "./ui/input";
import { Kbd } from "./ui/kbd";
import { CopyField } from "./ui/copy-field";
import { InlineEdit } from "./ui/inline-edit";
import { FilterChips } from "./ui/filter-chips";
import { ExpandingSearch } from "./ui/expanding-search";
import { PasswordInput } from "./ui/password-input";
import { DateChip } from "./ui/date-chip";
import { StatusIcon } from "./ui/status-icon";
import { Avatar } from "./ui/avatar";
import type { SessionRecord, Settings } from "../types";

interface Props {
  sessions: SessionRecord[];
  activeId: string;
  settings: Settings;
  dark: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onQuick: (prompt: string) => void;
  onPalette: () => void;
  onTheme: (dark: boolean) => void;
  onSettings: (patch: Partial<Settings>) => void;
  onOpenModels?: () => void;
  onClose?: () => void;
}

export function SessionRail({ sessions, activeId, settings, dark, onSelect, onCreate, onDelete, onRename, onQuick, onPalette, onTheme, onSettings, onOpenModels, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string[]>([]);
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [model, setModel] = useState(settings.model);

  const filtered = sessions.filter((s) => {
    if (!s.title.toLowerCase().includes(query.toLowerCase())) return false;
    const last = s.runs[s.runs.length - 1];
    if (filter.includes("pending")) return last?.status === "awaiting_approval";
    if (filter.includes("active")) return last?.status === "running" || last?.status === "awaiting_approval";
    if (filter.includes("done")) return last?.status === "done";
    return true;
  });
  const active = sessions.find((s) => s.id === activeId);

  return (
    <aside className="flex h-full w-[248px] shrink-0 flex-col border-r border-border/80 bg-canvas/80 backdrop-blur-sm">
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 px-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="brand-spark grid size-8 shrink-0 place-items-center rounded-[10px]">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
              <path d="M3 5.5L8 2.5l5 3-5 3-5-3Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
              <path d="M3 8.5l5 3 5-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M3 11.5l5 3 5-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </span>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold tracking-[-0.02em] text-fg">Stacks</div>
            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-fg-subtle">Agent</div>
          </div>
        </div>
        <Tooltip content="收起会话栏" placement="right">
          <IconButton aria-label="收起会话栏" variant="ghost" size="sm" shape="square" onClick={onClose}><PanelLeftClose size={16} /></IconButton>
        </Tooltip>
      </div>

      <div className="space-y-2 border-b border-border/80 px-3 pb-3">
        <button onClick={onCreate}
          className="flex min-h-10 w-full items-center gap-2 rounded-[10px] bg-fg px-3 text-left text-[13px] font-medium text-inverse-fg transition-opacity hover:opacity-90">
          <Plus size={15} /> 新建会话
        </button>
        <button onClick={onPalette}
          className="flex min-h-9 w-full items-center gap-2 rounded-[10px] border border-border bg-surface/70 px-2.5 text-left text-[12px] text-fg-subtle transition-colors hover:border-fg/20 hover:text-fg">
          <Search size={14} /><span className="flex-1">命令面板</span><Kbd>⌘K</Kbd>
        </button>
        <div className="flex items-center pt-0.5">
          <ExpandingSearch width={216} size="sm" variant="field" shortcut={false}
            value={query} onValueChange={setQuery} placeholder="搜索会话…" aria-label="搜索会话"
            results={query.trim() ? filtered.length : undefined}
            resultsLabel={(c) => (c === 0 ? "没有匹配" : `${c} 个会话`)} />
        </div>
        <div className="pt-1">
          <FilterChips size="sm" options={[
            { value: "active", label: "进行中" }, { value: "pending", label: "待审批" }, { value: "done", label: "已完成" },
          ]} value={filter} onValueChange={setFilter} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
        <div className="flex items-center justify-between px-2 pb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-fg-subtle">
          <span>会话</span>
          <span className="font-mono normal-case tracking-normal text-fg-subtle">{filtered.length}</span>
        </div>
        {active && (
          <div className="mb-2 rounded-[10px] border border-border/70 bg-surface/50 px-2.5 py-2">
            <div className="mb-1 text-[11px] text-fg-subtle">当前会话</div>
            <InlineEdit key={active.id} value={active.title} variant="field" maxLength={60}
              validate={(v) => v.trim() ? null : "名称不能为空"}
              onSave={(v) => onRename(active.id, v.trim())} />
          </div>
        )}
        {filtered.length === 0 ? (
          <p className="px-2 py-4 text-[12px] text-fg-subtle">没有匹配的会话</p>
        ) : (
          <div className="space-y-1">
            {filtered.map((s) => {
              const isActive = s.id === activeId;
              const last = s.runs[s.runs.length - 1];
              const status: "done" | "in-progress" | "in-review" | "blocked" | "canceled" =
                last?.status === "done" ? "done" : last?.status === "awaiting_approval" ? "in-review" :
                last?.status === "running" ? "in-progress" : last?.status === "failed" ? "blocked" : "canceled";
              return (
                <div key={s.id} className={"group flex items-center gap-1 rounded-[10px] transition-colors " + (isActive ? "session-active text-fg" : "text-fg-muted hover:bg-surface/55")}>
                  <button className="flex min-h-11 min-w-0 flex-1 items-start gap-2 px-2.5 py-1.5 text-left" onClick={() => onSelect(s.id)}>
                    <span className="mt-1 shrink-0"><StatusIcon status={status} size={14} label={null} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium leading-5">{s.title}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-fg-subtle">
                        <DateChip date={new Date(s.updatedAt)} variant="plain" size="sm" icon={false} />
                        {s.runs.length > 0 && <span>· {s.runs.length} 次</span>}
                        {last?.status === "awaiting_approval" && <Badge tone="warning" size="sm">待审批</Badge>}
                      </span>
                    </span>
                  </button>
                  <button aria-label="删除会话" className="mr-1 hidden shrink-0 rounded-md p-1.5 text-fg-subtle hover:bg-danger-soft hover:text-danger group-hover:block" onClick={() => onDelete(s.id)}>
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex h-12 shrink-0 items-center justify-between border-t border-border/80 px-3">
        <div className="flex items-center gap-1">
          <Avatar name="Local Runtime" size="xs" status="online" />
          <Tooltip content="外观" placement="top"><ThemeToggle value={dark ? "dark" : "light"} onValueChange={(v) => onTheme(v === "dark")} content="icons" /></Tooltip>
          <Popover title="快速设置" description="切换推理引擎与 API Key；完整配置请打开模型服务商面板" placement="top" align="start" width={300}
            trigger={<IconButton aria-label="运行时设置" variant="ghost" size="sm" shape="square"><Settings2 size={16} /></IconButton>}>
            {(api) => (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <button className={"flex-1 rounded-lg border px-2 py-1.5 text-[12px] " + (settings.provider === "local" ? "border-select bg-surface text-fg" : "border-border text-fg-muted")} onClick={() => onSettings({ provider: "local" })}>Local planner</button>
                  <button className={"flex-1 rounded-lg border px-2 py-1.5 text-[12px] " + (settings.provider !== "local" ? "border-select bg-surface text-fg" : "border-border text-fg-muted")} onClick={() => onSettings({ provider: settings.provider === "local" ? (settings.providers?.find((p) => p.apiKey)?.id || "deepseek") : settings.provider })}>LLM 规划</button>
                </div>
                <div className="text-[11px] text-fg-subtle">当前引擎：<span className="font-mono text-fg-muted">{settings.provider === "local" ? "local" : (settings.providers?.find((p) => p.id === settings.provider)?.name || settings.provider) + " · " + settings.model}</span></div>
                <Input label="Base URL" value={baseUrl} onValueChange={setBaseUrl} size="sm" />
                <Input label="Model" value={model} onValueChange={setModel} size="sm" />
                <PasswordInput label="API Key" value={apiKey} onValueChange={setApiKey} meter={false}
                  hint={settings.provider === "local" ? "仅切换到 LLM 规划时需要" : "保存在本地设置中"} />
                <div className="flex items-center justify-between gap-2">
                  <CopyField value={settings.baseUrl + "/chat/completions"} label="Endpoint" size="sm" />
                  <Button size="sm" variant="secondary" onClick={() => { onSettings({ provider: settings.provider === "local" ? settings.provider : "openai-compatible", baseUrl, model, apiKey }); api.close(); }}>保存</Button>
                </div>
                <Button size="sm" variant="outline" onClick={() => { api.close(); onOpenModels?.(); }}>模型服务商与推理…</Button>
                <div className="flex items-center gap-1.5 border-t border-border pt-2 text-[11px] text-fg-subtle">
                  <Kbd>⌘K</Kbd> 命令面板 · <Kbd>⌘↵</Kbd> 运行 · <Kbd>⌘⇧↵</Kbd> 审阅计划
                </div>
              </div>
            )}
          </Popover>
        </div>
        <span className="rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-accent-text">Local</span>
      </div>
    </aside>
  );
}
