import { useMemo, useState } from "react";
import { Check, Cpu, Plus, Trash2 } from "lucide-react";
import { Tabs } from "./ui/tabs";
import { Input } from "./ui/input";
import { PasswordInput } from "./ui/password-input";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { RadioGroup } from "./ui/radio-group";
import { Switch } from "./ui/switch";
import { StepSlider } from "./ui/step-slider";
import { AlertBanner } from "./ui/alert-banner";
import { DialogShell } from "./ui/dialog-shell";
import type { ApiFormat, ProviderConfig, ReasoningEffort, Settings, VendorKind } from "../types";

const KINDS: { value: VendorKind; label: string }[] = [
  { value: "deepseek", label: "DeepSeek" }, { value: "openai", label: "OpenAI" },
  { value: "anthropic", label: "Anthropic" }, { value: "openrouter", label: "OpenRouter" },
  { value: "custom", label: "自定义" },
];

const FORMATS: { value: ApiFormat; label: string; hint: string }[] = [
  { value: "chat", label: "Chat Completions", hint: "OpenAI 兼容 /chat/completions" },
  { value: "responses", label: "Responses", hint: "OpenAI /responses，支持 reasoning.effort" },
  { value: "messages", label: "Messages", hint: "Anthropic /messages，支持 thinking.budget_tokens" },
  { value: "gemini", label: "Gemini", hint: "Google generateContent / streamGenerateContent" },
];

const EFFORT_LEVELS: { value: ReasoningEffort; label: string }[] = [
  { value: "fast", label: "快速" }, { value: "balanced", label: "均衡" }, { value: "deep", label: "深入" }, { value: "max", label: "极致" },
];

function endpointFor(p: ProviderConfig) {
  const base = (p.baseUrl || "").replace(/\/+$/, "");
  if (p.apiFormat === "responses") return base + "/responses";
  if (p.apiFormat === "messages") return base + "/messages";
  if (p.apiFormat === "gemini") return base + "/models/" + (p.model || "model") + ":generateContent";
  return base + "/chat/completions";
}

interface Props { settings: Settings; onSettings: (patch: Partial<Settings>) => Promise<void> | void; onClose: () => void; }

export function ModelSettingsDialog({ settings, onSettings, onClose }: Props) {
  const [tab, setTab] = useState("providers");
  const [providers, setProviders] = useState<ProviderConfig[]>(settings.providers || []);
  const [activeId, setActiveId] = useState(settings.provider === "local" ? (settings.providers || [])[0]?.id || "" : settings.provider);
  const [reasoning, setReasoning] = useState<ReasoningEffort>(settings.reasoningEffort || "balanced");
  const [thinking, setThinking] = useState(settings.enableThinking !== false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const active = useMemo(() => providers.find((p) => p.id === activeId) || providers[0], [providers, activeId]);
  const patchActive = (patch: Partial<ProviderConfig>) => {
    if (!active) return;
    setProviders((list) => list.map((p) => p.id === active.id ? { ...p, ...patch } : p));
    setSaved(false);
  };

  const addProvider = () => {
    const id = "custom-" + Date.now().toString(36);
    const next: ProviderConfig = { id, name: "自定义服务商", kind: "custom", baseUrl: "https://api.example.com/v1", apiKey: "", model: "model-name", apiFormat: "chat", models: ["model-name"] };
    setProviders((list) => [...list, next]);
    setActiveId(id);
    setSaved(false);
  };

  const removeProvider = (id: string) => {
    const rest = providers.filter((p) => p.id !== id);
    setProviders(rest);
    if (activeId === id) setActiveId(rest[0]?.id || "");
  };

  const save = async () => {
    setBusy(true); setError("");
    try {
      const selected = providers.find((p) => p.id === activeId) || providers[0];
      await onSettings({
        provider: selected ? selected.id : "local",
        providers,
        reasoningEffort: reasoning,
        effort: reasoning === "max" ? "deep" : reasoning,
        enableThinking: thinking,
        baseUrl: selected?.baseUrl || settings.baseUrl,
        model: selected?.model || settings.model,
        apiKey: selected?.apiKey || "",
        apiFormat: selected?.apiFormat || "chat",
      });
      setSaved(true);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <DialogShell
      title="模型与推理"
      icon={<Cpu size={16} />}
      description="多服务商、请求协议与推理强度，统一保存在本地设置"
      size="lg"
      bodyClassName="p-0"
      onClose={onClose}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-[12px] text-fg-subtle" aria-live="polite">{saved ? "已保存，下一次运行生效" : "修改后点击保存生效"}</span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="md" className="min-h-11 flex-1 sm:min-h-0 sm:flex-none" onClick={onClose}>关闭</Button>
            <Button variant="primary" size="md" className="min-h-11 flex-1 sm:min-h-0 sm:flex-none" loading={busy} onClick={() => void save()}>保存配置</Button>
          </div>
        </div>
      }
    >
      <div className="sticky top-0 z-10 border-b border-border bg-bg px-4 py-3 sm:px-6">
        <Tabs variant="pill" size="sm" layout="stretch" label="模型配置视图" value={tab} onValueChange={setTab}
          items={[{ value: "providers", label: "服务商" }, { value: "reasoning", label: "推理与请求" }]} />
      </div>
      <div className="px-4 py-4 sm:px-6 sm:py-6">
        {error && <AlertBanner variant="danger" title="保存失败">{error}</AlertBanner>}
        {tab === "providers" && (
          <div className="grid gap-6 md:grid-cols-[216px_minmax(0,1fr)]">
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1 text-[12px] text-fg-subtle"><span>服务商</span><span className="font-mono">{providers.length}</span></div>
              <div className="flex gap-2 overflow-x-auto pb-1 md:flex-col md:overflow-visible">
                {providers.map((p) => {
                  const on = p.id === activeId;
                  return (
                    <div key={p.id} className={"flex shrink-0 items-center gap-1 rounded-lg border pl-1 pr-1 md:w-full " + (on ? "border-select bg-surface" : "border-transparent hover:bg-surface/60")}>
                      <button onClick={() => { setActiveId(p.id); }} aria-current={on ? "true" : undefined} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]">
                        <span className="min-w-0 flex-1">
                          <span className="block max-w-[140px] truncate font-medium text-fg md:max-w-none">{p.name}</span>
                          <span className="block max-w-[140px] truncate font-mono text-[11px] text-fg-subtle md:max-w-none">{p.model}</span>
                        </span>
                        {p.apiKey && <Check size={13} className="shrink-0 text-success" aria-label="已配置密钥" />}
                      </button>
                      {providers.length > 1 && (
                        <button aria-label={"删除 " + p.name} onClick={() => removeProvider(p.id)} className="grid size-11 shrink-0 place-items-center rounded-lg text-fg-subtle hover:text-danger md:size-9 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]">
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <Button size="md" variant="outline" className="min-h-11 w-full sm:min-h-0" leadingIcon={<Plus size={15} />} onClick={addProvider}>添加服务商</Button>
              <p className="hidden px-1 pt-1 text-[12px] leading-5 text-fg-subtle md:block">每个服务商独立保存地址、密钥与协议；当前选中的服务商会被持久化。</p>
            </div>

            {active && (
              <div className="space-y-6">
                <section className="space-y-4">
                  <h3 className="text-[12px] font-medium uppercase tracking-wide text-fg-subtle">连接</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input label="名称" value={active.name} onValueChange={(v) => patchActive({ name: v })} size="md" />
                    <div className="space-y-1.5">
                      <label className="block text-[13px] font-medium text-fg" htmlFor="provider-kind">厂商类型</label>
                      <select id="provider-kind" value={active.kind} onChange={(e) => patchActive({ kind: e.target.value as VendorKind })}
                        className="h-10 w-full rounded-[14px] border border-border bg-surface px-3 text-[14px] text-fg outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)]">
                        {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                      </select>
                    </div>
                  </div>
                  <Input label="Base URL" value={active.baseUrl} onValueChange={(v) => patchActive({ baseUrl: v })} size="md" />
                  <PasswordInput label="API Key" value={active.apiKey} onValueChange={(v) => patchActive({ apiKey: v })} meter={false}
                    hint={active.apiKey ? "已配置，仅保存在本地设置文件" : "未配置时该服务商不会被路由"} />
                </section>
                <section className="space-y-4">
                  <h3 className="text-[12px] font-medium uppercase tracking-wide text-fg-subtle">模型与协议</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input label="模型" value={active.model} onValueChange={(v) => patchActive({ model: v })} size="md" />
                    <div className="space-y-1.5">
                      <label className="block text-[13px] font-medium text-fg" htmlFor="provider-format">请求格式</label>
                      <select id="provider-format" value={active.apiFormat} onChange={(e) => patchActive({ apiFormat: e.target.value as ApiFormat })}
                        className="h-10 w-full rounded-[14px] border border-border bg-surface px-3 text-[14px] text-fg outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)]">
                        {FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                      </select>
                      <p className="text-[12px] leading-4 text-fg-subtle">{FORMATS.find((f) => f.value === active.apiFormat)?.hint}</p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="block text-[13px] font-medium text-fg" htmlFor="provider-models">模型列表（逗号分隔）</label>
                    <Input id="provider-models" value={active.models.join(", ")} onValueChange={(v) => patchActive({ models: v.split(",").map((s) => s.trim()).filter(Boolean) })} size="md" />
                    <div className="flex flex-wrap gap-2 pt-1">
                      {active.models.map((m) => (
                        <button key={m} onClick={() => patchActive({ model: m })} aria-pressed={m === active.model} className="min-h-8 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]">
                          <Badge tone={m === active.model ? "accent" : "neutral"} size="sm">{m}</Badge>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-subtle px-3 py-2.5 text-[12px]">
                    <div className="text-fg-subtle">实际请求端点</div>
                    <code className="mt-0.5 block break-all font-mono text-[12px] text-fg-muted">{endpointFor(active)}</code>
                  </div>
                </section>
              </div>
            )}
          </div>
        )}
        {tab === "reasoning" && (
          <div className="max-w-[560px] space-y-6">
            <section className="space-y-4">
              <h3 className="text-[12px] font-medium uppercase tracking-wide text-fg-subtle">推理</h3>
              <StepSlider levels={EFFORT_LEVELS} value={reasoning} onValueChange={(v) => { setReasoning(v as ReasoningEffort); setSaved(false); }}
                label="推理强度" help="各协议会映射为 reasoning.effort / thinking.budget_tokens" recommended="balanced" recommendedLabel="推荐" />
              <Switch checked={thinking} onCheckedChange={(v) => { setThinking(v); setSaved(false); }}
                label="思考模式" description="对 DeepSeek / Qwen 等模型附加 thinking 参数" side="left" />
            </section>
            <section className="space-y-3">
              <h3 className="text-[12px] font-medium uppercase tracking-wide text-fg-subtle">协议映射</h3>
              <dl className="grid gap-2 rounded-lg border border-border bg-subtle p-3 text-[12px] leading-5">
                {[["Chat Completions", "reasoning_effort · thinking"], ["Responses", "reasoning.effort"], ["Messages", "thinking.budget_tokens"], ["Gemini", "generationConfig"]].map(([k, v]) => (
                  <div key={k} className="flex items-baseline justify-between gap-4">
                    <dt className="font-mono text-fg-muted">{k}</dt>
                    <dd className="font-mono text-fg-subtle">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <section className="space-y-3">
              <h3 className="text-[12px] font-medium uppercase tracking-wide text-fg-subtle">当前使用的服务商</h3>
              <RadioGroup size="sm" layout="list" label="当前使用的服务商" value={activeId}
                onValueChange={(v) => { setActiveId(v); setSaved(false); }}
                options={providers.map((p) => ({ value: p.id, label: p.name, description: p.model + " · " + p.apiFormat + (p.apiKey ? "" : " · 未配置 Key") }))} />
            </section>
          </div>
        )}
      </div>
    </DialogShell>
  );
}
