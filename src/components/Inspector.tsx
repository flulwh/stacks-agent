import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../api";
import {
  Folder, FileText, ShieldCheck, Wrench, Database, Cpu, Network, Terminal, Bot, HardDrive, X,
  ChevronRight, FolderOpen,
} from "lucide-react";
import { TreeView } from "./ui/tree-view";
import { CodeBlock } from "./ui/code-block";
import { StepSlider } from "./ui/step-slider";
import { Switch } from "./ui/switch";
import { Badge } from "./ui/badge";
import { Progress } from "./ui/progress";
import { CopyField } from "./ui/copy-field";
import { IconButton } from "./ui/icon-button";
import { Breadcrumbs } from "./ui/breadcrumbs";
import { QuantityStepper } from "./ui/quantity-stepper";
import { CurrencyInput } from "./ui/currency-input";
import { RadioGroup } from "./ui/radio-group";
import { SearchInput } from "./ui/search-input";
import { Accordion } from "./ui/accordion";
import { Tabs } from "./ui/tabs";
import { MemoryPanel } from "./MemoryPanel";
import { AuditPanel } from "./AuditPanel";
import { FileEditor } from "./FileEditor";
import type { ApprovalPolicyRule, ApprovalRecord, MemoryEntry, PolicyAction, Settings, ToolSpec, WorkspaceNode } from "../types";
import { Plus, Trash2 } from "lucide-react";

// 本地固定汇率估算：仅用于预算展示，不发起网络请求
const RATES: Record<string, number> = { USD: 1, EUR: 0.92, GBP: 0.79, CAD: 1.37, AUD: 1.52, JPY: 157, MXN: 17.1 };
function budgetDisplay(settings: Settings) {
  const v = settings.budgetUsd * (RATES[settings.currency] ?? 1);
  return Number(v.toFixed(settings.currency === "JPY" ? 0 : 2));
}
function budgetHint(currency: string, usd: number) {
  return "约 $" + usd.toFixed(4) + " USD · 本地固定汇率（" + currency + "）";
}
function activeEndpoint(settings: Settings) {
  const p = (settings.providers || []).find((x) => x.id === settings.provider);
  if (!p) return settings.baseUrl;
  const base = p.baseUrl.replace(/\/+$/, "");
  if (p.apiFormat === "responses") return base + "/responses";
  if (p.apiFormat === "messages") return base + "/messages";
  if (p.apiFormat === "gemini") return base + "/models/" + p.model + ":generateContent";
  return base + "/chat/completions";
}

function iconFor(name: string) {
  if (name.startsWith("fs.")) return <HardDrive size={14} />;
  if (name.startsWith("data.")) return <Database size={14} />;
  if (name.startsWith("code.")) return <Cpu size={14} />;
  if (name.startsWith("memory.")) return <ShieldCheck size={14} />;
  if (name.startsWith("http.")) return <Network size={14} />;
  if (name.startsWith("shell.")) return <Terminal size={14} />;
  return <Bot size={14} />;
}

function toTree(nodes: WorkspaceNode[]): { id: string; label: string; icon?: ReactNode; children?: ReturnType<typeof toTree> }[] {
  return nodes.map((n) => ({
    id: n.path,
    label: n.label,
    icon: n.type === "dir" ? <Folder size={14} /> : <FileText size={14} />,
    children: n.children ? toTree(n.children) : undefined,
  }));
}

function flattenFiles(nodes: WorkspaceNode[]): string[] {
  return nodes.flatMap((n) => (n.type === "file" ? [n.path] : flattenFiles(n.children || [])));
}

interface Props {
  workspace: WorkspaceNode[];
  selectedFile: string;
  fileContent: string;
  fileLoading?: boolean;
  onSelectFile: (path: string) => void;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  tools: ToolSpec[];
  tokens: number;
  memory: MemoryEntry[];
  memoryLoading?: boolean;
  approvals: ApprovalRecord[];
  onAddMemory: (key: string, value: string, tags: string[]) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onUpdateMemory?: (id: string, patch: { key?: string; value?: string; tags?: string[] }) => Promise<void>;
  onFilesChanged?: () => void;
  onFileDeleted?: (path: string) => void;
  onFileSaved?: (path: string, content: string) => void;
  tab?: string;
  onTab?: (tab: string) => void;
  onClose?: () => void;
}

export function Inspector({ workspace, selectedFile, fileContent, fileLoading, onSelectFile, settings, onSettings, tools, tokens, memory, memoryLoading, approvals, onAddMemory, onDeleteMemory, onUpdateMemory, onFilesChanged, onFileDeleted, onFileSaved, tab: externalTab, onTab, onClose }: Props) {
  const [internalTab, setInternalTab] = useState("files");
  const tab = externalTab ?? internalTab;
  const setTab = (v: string) => { if (onTab) onTab(v); else setInternalTab(v); };
  const [toolQuery, setToolQuery] = useState("");
  const [versions, setVersions] = useState<{ version: number; ts: number; size: number }[]>([]);
  const [preview, setPreview] = useState<{ version: number; content: string } | null>(null);
  useEffect(() => {
    setPreview(null);
    if (!selectedFile) return;
    api.versions(selectedFile).then(setVersions).catch(() => setVersions([]));
  }, [selectedFile, fileContent]);
  const items = toTree(workspace);
  const files = useMemo(() => flattenFiles(workspace), [workspace]);
  const shortcuts = useMemo(() => ["README.md", "data/", "docs/", "src/", "config/"]
    .map((dir) => files.find((f) => f === dir || f.startsWith(dir)))
    .filter((f): f is string => Boolean(f)), [files]);
  const ext = selectedFile.split(".").pop() || "text";
  const lang = ext === "ts" ? "ts" : ext === "json" ? "json" : "text";
  const budgetPct = Math.min(100, Math.round((settings.budgetUsd > 0 ? tokens / 200000 : 0) * 100));
  const filteredTools = tools.filter((t) => (t.name + " " + t.description).toLowerCase().includes(toolQuery.toLowerCase()));

  return (
    <aside aria-label="工作区检查器" className="flex h-full w-full shrink-0 flex-col border-l border-border/80 bg-canvas/90 backdrop-blur-sm sm:w-[380px]">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <span className="flex items-center gap-2 text-[13px] font-medium text-fg"><Wrench size={15} /> 工作区</span>
        <IconButton aria-label="关闭工作区" variant="ghost" size="sm" shape="square" onClick={onClose}><X size={16} /></IconButton>
      </div>

      <div className="shrink-0 border-b border-border px-3 py-2.5">
        <Tabs variant="pill" size="sm" layout="stretch" label="工作区视图" value={tab} onValueChange={setTab}
          className="[&_button]:px-1.5 [&_button]:text-[12px]"
          items={[
            { value: "files", label: "文件" }, { value: "policy", label: "策略" },
            { value: "tools", label: "工具" }, { value: "memory", label: "记忆" },
            { value: "audit", label: "审计", count: approvals.length || undefined },
          ]} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "files" && (
          <div className="space-y-4 p-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[12px] text-fg-muted">
                <span>沙箱文件</span>
                <span className="font-mono text-[11px] text-fg-subtle">data/workspace</span>
              </div>
              <TreeView items={items} value={selectedFile} onValueChange={(id) => onSelectFile(id)}
                defaultExpanded={["src", "docs", "data", "config"]} guides indent={14} aria-label="工作区文件树" />
            </div>

            <div className="space-y-2 border-t border-border pt-4">
              <div className="text-[12px] text-fg-muted">目录快捷方式</div>
              <div className="grid grid-cols-1 gap-1">
                {shortcuts.map((p) => (
                  <button key={p} onClick={() => onSelectFile(p)}
                    className="flex min-h-9 items-center gap-2 rounded-md px-2 text-left font-mono text-[12px] text-fg-muted hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]">
                    <FolderOpen size={13} className="shrink-0 text-fg-subtle" />
                    <span className="truncate">{p}</span>
                    <ChevronRight size={12} className="ml-auto shrink-0 opacity-40" />
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-border pt-4">
              <Breadcrumbs items={selectedFile.split("/").map((label) => ({ label }))} separator="slash" onNavigate={() => {}} />
              {preview ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="truncate font-mono text-[12px] text-fg">{selectedFile} · v{preview.version}</span>
                    <button className="text-[12px] text-fg-muted underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]" onClick={() => setPreview(null)}>回到当前</button>
                  </div>
                  <CodeBlock code={preview.content} language={lang} title={selectedFile + " · v" + preview.version} lineNumbers maxHeight={440} wrap />
                </>
              ) : (
                <FileEditor path={selectedFile} content={fileContent} loading={!!fileLoading}
                  onChanged={(path, content) => { onFileSaved?.(path, content); onFilesChanged?.(); }}
                  onDeleted={(path) => { setPreview(null); onFileDeleted?.(path); onFilesChanged?.(); }} />
              )}
              {versions.length > 0 && (
                <div className="space-y-1 border-t border-border pt-3">
                  <div className="flex items-center justify-between text-[11px] text-fg-subtle">
                    <span>版本历史 · {versions.length}</span>
                    {preview && <button className="text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]" onClick={() => setPreview(null)}>回到当前</button>}
                  </div>
                  {versions.slice(0, 6).map((v) => (
                    <button key={v.version} onClick={async () => { const r = await api.version(selectedFile, v.version); setPreview({ version: r.version, content: r.content }); }}
                      className={"flex min-h-7 w-full items-center gap-2 rounded px-1.5 text-left font-mono text-[11px] " + (preview?.version === v.version ? "bg-surface text-fg" : "text-fg-muted hover:bg-surface/60") + " focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"}>
                      <span className="w-6">v{v.version}</span>
                      <span className="flex-1 truncate">{new Date(v.ts).toLocaleString("zh-CN", { hour12: false })}</span>
                      <span className="text-fg-subtle">{v.size} B</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "policy" && (
          <div className="space-y-5 p-4">
            <StepSlider levels={[{ value: "fast", label: "快速" }, { value: "balanced", label: "均衡" }, { value: "deep", label: "深入" }, { value: "max", label: "极致" }]} value={settings.reasoningEffort || settings.effort}
              onValueChange={(v) => onSettings({ reasoningEffort: v as Settings["reasoningEffort"] })}
              label="推理强度" help="映射为各协议的 reasoning_effort / thinking budget，并控制规划步骤与子任务委派" recommended="balanced" recommendedLabel="推荐" />
            <RadioGroup size="sm" layout="list" label="推理引擎" value={settings.provider}
              onValueChange={(v) => onSettings({ provider: v })}
              options={[
                { value: "local", label: "本地确定性规划", description: "无需 API Key，基于任务模板与沙箱工具" },
                ...(settings.providers || []).map((p) => ({
                  value: p.id,
                  label: p.name + " · " + p.model + (p.apiKey ? "" : " · 未配置 Key"),
                  description: p.apiFormat + " · " + p.baseUrl,
                })),
              ]} />
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-fg">请求格式</div>
                <div className="text-[11px] text-fg-subtle">{"按当前服务商自动适配协议"}</div>
              </div>
              <span className="rounded bg-surface px-2 py-1 font-mono text-[11px] text-fg-muted">{settings.apiFormat}</span>
            </div>
            <Switch checked={settings.enableThinking} onCheckedChange={(v) => onSettings({ enableThinking: v })}
              label="启用思考模式" description="对 DeepSeek / Qwen 等模型附加 thinking 参数" side="left" />
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-fg">最大步骤数</div>
                <div className="text-[11px] text-fg-subtle">单轮计划最多执行 {settings.maxSteps} 步</div>
              </div>
              <QuantityStepper size="sm" value={settings.maxSteps} min={1} max={10} step={1}
                onValueChange={(v) => onSettings({ maxSteps: Math.max(1, Math.min(10, Math.round(v || 1))) })} />
            </div>
            <div className="space-y-2 border-t border-border pt-4">
              <CurrencyInput label="单轮预算上限" hint={budgetHint(settings.currency, settings.budgetUsd)}
                currency={settings.currency} value={budgetDisplay(settings)}
                onValueChange={(v) => onSettings({ budgetUsd: Number((((v ?? 0)) / (RATES[settings.currency] ?? 1)).toFixed(4)) })}
                onCurrencyChange={(c) => onSettings({ currency: c, budgetUsd: Number((budgetDisplay(settings) * (RATES[c] ?? 1)).toFixed(4)) })} />
              <Progress value={budgetPct} tone={budgetPct >= 90 ? "danger" : "default"} size="sm" showValue={false} />
            </div>
            <Switch checked={settings.autoApproveLowRisk} onCheckedChange={(v) => onSettings({ autoApproveLowRisk: v })}
              label="自动放行低风险工具" description="只读文件、数据查询、代码求值无需确认" side="left" />
            <div className="space-y-2 border-t border-border pt-4">
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-fg-muted">本轮上下文占用</span>
                <span className="font-mono text-fg">{tokens.toLocaleString()} tok</span>
              </div>
              <Progress value={budgetPct} tone="default" size="sm" showValue={false} />
            </div>
            <div className="space-y-2 border-t border-border pt-4">
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-fg-muted">审批策略</span>
                <button
                  onClick={() => {
                    const next: ApprovalPolicyRule[] = [...(settings.approvalPolicy || []), { id: "pol-" + Date.now(), tool: "fs.write", pathGlob: "docs/**", action: "allow" as PolicyAction, note: "文档目录写入自动放行" }];
                    onSettings({ approvalPolicy: next });
                  }}
                  className="inline-flex items-center gap-1 text-[12px] text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"
                ><Plus size={12} />添加规则</button>
              </div>
              {(settings.approvalPolicy || []).length === 0 && <p className="text-[11px] text-fg-subtle">尚无规则，默认高风险工具需人工确认。</p>}
              <div className="space-y-1.5">
                {(settings.approvalPolicy || []).map((rule) => (
                  <div key={rule.id} className="flex items-center gap-1.5 rounded-md border border-border bg-surface/40 px-2 py-1.5 text-[11px]">
                    <span className="min-w-0 flex-1 truncate font-mono text-fg">{rule.tool}{rule.pathGlob ? " · " + rule.pathGlob : ""}</span>
                    <button
                      aria-label="切换策略动作"
                      onClick={() => {
                        const order: PolicyAction[] = ["allow", "ask", "deny"];
                        const nextAction = order[(order.indexOf(rule.action) + 1) % order.length];
                        const next = (settings.approvalPolicy || []).map((r) => r.id === rule.id ? { ...r, action: nextAction } : r);
                        onSettings({ approvalPolicy: next });
                      }}
                      className={"rounded px-1.5 py-0.5 font-medium " + (rule.action === "allow" ? "bg-success/15 text-success-text" : rule.action === "deny" ? "bg-danger/15 text-danger-text" : "bg-warning/15 text-warning-text") + " focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"}
                    >{rule.action === "allow" ? "放行" : rule.action === "deny" ? "拒绝" : "询问"}</button>
                    <button aria-label="删除规则" onClick={() => onSettings({ approvalPolicy: (settings.approvalPolicy || []).filter((r) => r.id !== rule.id) })} className="text-fg-subtle hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"><Trash2 size={12} /></button>
                  </div>
                ))}
              </div>
              <p className="text-[11px] leading-4 text-fg-subtle">规则按顺序匹配；危险操作仍会被工具自身校验拦住。</p>
            </div>
            <div className="space-y-2 border-t border-border pt-4">
              <div className="text-[12px] text-fg-muted">快捷复制</div>
              <CopyField value={activeEndpoint(settings)} label="规划端点" size="sm" />
              <CopyField value="data/workspace" label="工作区路径" size="sm" />
            </div>
          </div>
        )}

        {tab === "tools" && (
          <div className="space-y-3 p-4">
            <div className="flex items-center justify-between text-[12px] text-fg-muted">
              <span>受控工具</span>
              <span className="font-mono text-[11px] text-fg-subtle">{filteredTools.length} / {tools.length}</span>
            </div>
            <SearchInput value={toolQuery} onValueChange={setToolQuery} size="sm" />
            <Accordion variant="plain" size="sm" headingLevel={3} items={filteredTools.map((t) => ({
              value: t.name,
              title: t.name,
              icon: iconFor(t.name),
              content: (
                <div className="space-y-2 pb-1 pl-1">
                  <div className="flex items-center gap-2">
                    <Badge tone={t.risk === "high" ? "warning" : "neutral"} size="sm">{t.risk === "high" ? "需审批" : "自动"}</Badge>
                    <Badge variant="outline" size="sm">{t.category}</Badge>
                  </div>
                  <p className="text-[12px] leading-5 text-fg-muted">{t.description}</p>
                  <div className="border-t border-border/60 pt-2">
                    {Object.entries(t.params).map(([k, v]) => (
                      <div key={k} className="flex gap-2 py-0.5 text-[12px]">
                        <code className="w-24 shrink-0 truncate font-mono text-[11px] text-fg">{k}</code>
                        <span className="truncate text-fg-subtle">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ),
            }))} />
          </div>
        )}

        {tab === "memory" && <MemoryPanel memory={memory} loading={memoryLoading} onAdd={onAddMemory} onDelete={onDeleteMemory} onUpdate={onUpdateMemory} />}
        {tab === "audit" && <AuditPanel approvals={approvals} />}
      </div>
    </aside>
  );
}