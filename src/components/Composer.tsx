import { motion } from "motion/react";
import {
  CalendarClock, ListTree, Square, Brain, Rocket, Gauge, Zap,
  Cpu, Check, ShieldCheck, Sparkles, ChevronDown,
} from "lucide-react";
import { Textarea } from "./ui/textarea";
import { Button } from "./ui/button";
import { SplitButton } from "./ui/split-button";
import { Kbd } from "./ui/kbd";
import { Badge } from "./ui/badge";
import { ChipInput } from "./ui/chip-input";
import { TimeInput } from "./ui/time-input";
import { Popover } from "./ui/popover";
import type { Settings } from "../types";
import { SUGGESTIONS } from "../lib/suggestions";

interface ComposerProps {
  draft: string;
  onDraft: (v: string) => void;
  onSubmit: () => void;
  onReview: () => void;
  sending: boolean;
  failed: boolean;
  onCancel: () => void;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  context: string[];
  onContext: (v: string[]) => void;
  scheduleAt: string;
  onScheduleAt: (v: string) => void;
  onSchedule: () => void;
  scheduledFor: string | null;
  onCancelScheduled: () => void;
}

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]";
const PILL_EASE = { type: "spring", stiffness: 420, damping: 34 } as const;

const EFFORTS = [
  { value: "fast", label: "快速", icon: Zap },
  { value: "balanced", label: "均衡", icon: Gauge },
  { value: "deep", label: "深入", icon: Brain },
  { value: "max", label: "极致", icon: Rocket },
] as const;

/** Approximate context windows per model; 0 means no model window (local planner). */
const MODEL_WINDOWS: Record<string, number> = {
  "deepseek-chat": 64_000,
  "deepseek-reasoner": 64_000,
  "gpt-5": 256_000,
  "gpt-4.1": 128_000,
  "o4-mini": 128_000,
  "claude-sonnet-4-5": 200_000,
  "claude-haiku-4-5": 200_000,
  "gemini-2.5-pro": 1_000_000,
  "gemini-2.5-flash": 1_000_000,
};
const DEFAULT_WINDOW = 128_000;

function windowFor(settings: Settings): number {
  if (settings.provider === "local") return 0;
  return MODEL_WINDOWS[settings.model] ?? DEFAULT_WINDOW;
}

function estimatePlan(prompt: string, tags: string[]) {
  const len = prompt.trim().length;
  if (!len) return null;
  // Mirrors server/planner.ts: input ≈ 380 base + 2 per char + 110 per step/tag
  const estIn = 380 + len * 2 + tags.length * 110;
  const estOut = 260 + Math.min(1600, Math.round(len * 3.4));
  const toks = estIn + estOut;
  const cost = (estIn * 0.00014 + estOut * 0.00028) / 1000;
  return { estIn, estOut, toks, cost };
}

function formatK(n: number) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1) + "M";
  if (n >= 1000) return (n / 1000).toFixed(n % 1000 === 0 ? 0 : 1) + "k";
  return String(n);
}

export function Composer({
  draft, onDraft, onSubmit, onReview, sending, failed, onCancel,
  settings, onSettings, context, onContext,
  scheduleAt, onScheduleAt, onSchedule, scheduledFor, onCancelScheduled,
}: ComposerProps) {
  const estimate = estimatePlan(draft, context);
  const window = windowFor(settings);
  const isLocal = settings.provider === "local";
  const effort = settings.reasoningEffort || settings.effort;
  const providers = settings.providers || [];
  const provider = providers.find((p) => p.id === settings.provider);
  const occPct = estimate && window > 0 ? Math.min(100, Math.round((estimate.estIn / window) * 100)) : null;
  const thinkingOn = settings.enableThinking !== false;

  return (
    <div className="mx-auto w-full max-w-[860px]">
      <div className={"composer-box" + (sending ? " is-live" : "")}>
        {/* Controls row */}
        <div className="flex flex-wrap items-center gap-1.5 px-2 pb-1.5 pt-2">
          <Popover
            placement="top"
            width={330}
            portal
            trigger={(
              <button type="button" title="选择服务商与模型" aria-haspopup="listbox"
                className={"inline-flex h-8 max-w-[210px] items-center gap-1.5 rounded-[10px] bg-surface px-2.5 text-[12px] font-medium text-fg-muted shadow-[var(--shadow-control)] transition-[background-color,color] duration-150 hover:text-fg " + FOCUS}>
                <Cpu size={13} className="shrink-0 text-fg-subtle" />
                <span className="truncate font-mono">{isLocal ? "local-planner" : settings.model}</span>
                <ChevronDown size={12} className="shrink-0 text-fg-subtle" />
              </button>
            )}>
            {(api) => (
              <div className="space-y-2.5">
                <button type="button" aria-current={isLocal ? "true" : undefined} onClick={() => { onSettings({ provider: "local" }); api.close(); }}
                  className={"flex w-full items-start gap-2 rounded-[12px] border px-2.5 py-2 text-left transition-colors " + (isLocal ? "border-select bg-surface" : "border-transparent hover:bg-subtle") + " " + FOCUS}>
                  <ShieldCheck size={15} className="mt-0.5 shrink-0 text-success" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-fg">本地确定性规划</span>
                    <span className="block truncate text-[11px] text-fg-subtle">离线 · 无需 API Key · 模板驱动</span>
                  </span>
                  {isLocal && <Check size={14} className="mt-0.5 shrink-0 text-select" />}
                </button>
                {providers.map((p) => (
                  <div key={p.id}>
                    <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">
                      <Sparkles size={11} className="text-fg-subtle" />{p.name}
                    </div>
                    <div className="mt-1 space-y-0.5" role="listbox" aria-label={p.name + " 模型"}>
                      {(p.models && p.models.length ? p.models : [p.model]).map((m) => {
                        const on = settings.provider === p.id && settings.model === m;
                        return (
                          <button key={m} type="button" role="option" aria-selected={on}
                            onClick={() => { onSettings({ provider: p.id, model: m }); api.close(); }}
                            className={"flex w-full items-center gap-2 rounded-[10px] border px-2.5 py-1.5 text-left transition-colors " + (on ? "border-select bg-surface" : "border-transparent hover:bg-subtle") + " " + FOCUS}>
                            <span className={"min-w-0 flex-1 truncate font-mono text-[12px] " + (on ? "text-fg" : "text-fg-muted")}>{m}</span>
                            <span className="shrink-0 rounded bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-fg-subtle">{p.apiFormat}</span>
                            {on && <Check size={14} className="shrink-0 text-select" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {providers.length === 0 && (
                  <p className="px-1 text-[11px] leading-5 text-fg-subtle">未配置其他服务商 — 在「模型服务商与推理」中添加。</p>
                )}
                {!isLocal && !provider?.apiKey && (
                  <p className="px-1 text-[11px] leading-5 text-warning-text">当前服务商缺少 API Key，规划将回退到本地模式。</p>
                )}
              </div>
            )}
          </Popover>

          <div className="inline-flex h-8 items-center gap-0.5 rounded-[10px] bg-[color-mix(in_srgb,var(--fg)_6%,transparent)] p-0.5" role="group" aria-label="推理强度">
            {EFFORTS.map((e) => {
              const on = effort === e.value;
              return (
                <button key={e.value} type="button" aria-pressed={on} title={e.label + "推理"}
                  onClick={() => onSettings({ reasoningEffort: e.value as Settings["reasoningEffort"] })}
                  className={"relative inline-flex h-full items-center gap-1 rounded-[8px] px-2 text-[11px] font-medium transition-colors " + (on ? "text-fg" : "text-fg-subtle hover:text-fg") + " " + FOCUS}>
                  {on && (
                    <motion.span layoutId="effort-pill" aria-hidden className="absolute inset-0 rounded-[8px] bg-surface shadow-[var(--shadow-btn-secondary)]" transition={PILL_EASE} />
                  )}
                  <e.icon size={12} className={"relative shrink-0 " + (on ? "text-select" : "")} />
                  <span className="relative hidden lg:inline">{e.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={thinkingOn}
            aria-label="思考模式"
            disabled={isLocal}
            title={isLocal ? "本地模式不需要思考模式" : "开启思考模式：为 DeepSeek/Qwen 等模型附加 thinking 参数"}
            onClick={() => onSettings({ enableThinking: !thinkingOn })}
            className={"group inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[10px] border px-2 text-[12px] font-medium transition-colors " + (
              isLocal
                ? "cursor-not-allowed border-transparent text-fg-subtle opacity-50"
                : thinkingOn
                  ? "border-accent-soft bg-accent-soft text-accent-text"
                  : "border-border bg-surface text-fg-muted hover:text-fg "
            ) + " " + FOCUS}>
            <span className={"relative inline-flex h-[14px] w-[24px] shrink-0 items-center rounded-full transition-colors duration-150 " + (thinkingOn && !isLocal ? "bg-accent" : "bg-[var(--track-strong)]")}>
              <motion.span
                aria-hidden
                className="absolute left-[2px] inline-block size-[10px] rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.3)]"
                initial={false}
                animate={{ x: thinkingOn && !isLocal ? 10 : 0 }}
                transition={PILL_EASE}
              />
            </span>
            <Brain size={12} className="shrink-0" />
            思考
          </button>

          <div className="ml-auto flex items-center gap-2">
            {sending ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-fg-muted">
                <span className="pulse-dot inline-block size-1.5 rounded-full bg-accent" aria-hidden />
                正在执行
              </span>
            ) : estimate ? (
              <span
                className="hidden items-center gap-1.5 sm:inline-flex"
                title={"输入≈" + estimate.estIn.toLocaleString() + " · 输出≈" + estimate.estOut.toLocaleString() + " · 成本≈$" + estimate.cost.toFixed(4) + (window > 0 ? " · 窗口" + formatK(window) : "")}>
                {window > 0 && (
                  <span className="relative h-[4px] w-10 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--fg)_10%,transparent)] lg:w-12" aria-hidden>
                    <motion.span
                      className={"absolute inset-y-0 left-0 rounded-full " + (occPct === null ? "bg-track" : occPct >= 90 ? "bg-danger" : occPct >= 70 ? "bg-warning" : "bg-select")}
                      initial={false}
                      animate={{ width: (occPct ?? 0) + "%" }}
                      transition={PILL_EASE}
                    />
                  </span>
                )}
                <span className="font-mono text-[11px] tabular-nums text-fg-subtle">
                  ≈{estimate.toks.toLocaleString()} tok{window > 0 ? " · " + occPct + "%" : ""}
                </span>
              </span>
            ) : (
              <span className="hidden font-mono text-[11px] text-fg-subtle sm:inline">等待输入</span>
            )}
            <Kbd>⌘↵</Kbd>
          </div>
        </div>

        {/* Context chips */}
        <div className="flex items-center gap-2 border-t border-border/40 px-2.5 py-1.5">
          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-fg-subtle">上下文</span>
          <ChipInput size="sm" value={context} onValueChange={onContext} validate={() => true}
            suggestions={SUGGESTIONS.map((s) => ({ value: s.label }))}
            placeholder="添加上下文标签，回车确认…" className="min-w-0 flex-1" aria-label="任务上下文标签" />
          {context.length > 0 && (
            <button onClick={() => onContext([])} title="清空所有上下文标签"
              className={"shrink-0 rounded-[6px] px-1 text-[11px] text-fg-subtle underline-offset-2 transition-colors hover:text-fg hover:underline " + FOCUS}>
              清空
            </button>
          )}
        </div>

        {/* Input */}
        <div className="border-t border-border/40 px-2.5 pt-1.5">
          <Textarea
            value={draft}
            onValueChange={onDraft}
            variant="filled"
            minRows={1}
            maxRows={5}
            maxLength={2000}
            counter={false}
            className="[&>div]:rounded-none [&>div]:bg-transparent [&>div]:p-0 [&>div]:shadow-none [&>div]:hover:not-focus-within:bg-transparent [&>div]:focus-within:shadow-none"
            placeholder="描述需要多步工具调用的任务…"
          />
        </div>

        {/* Footer: schedule | actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-2.5 pb-2 pt-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <TimeInput size="sm" hourCycle={24} value={scheduleAt} onValueChange={onScheduleAt} aria-label="定时运行时间" />
            <Button size="sm" variant="ghost" shape="rounded" leadingIcon={<CalendarClock size={13} />}
              disabled={!scheduleAt || !draft.trim() || sending} onClick={onSchedule}>排定</Button>
            {scheduledFor && (
              <Badge tone="accent" size="sm">
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <CalendarClock size={11} />
                  已排定 {new Date(scheduledFor).toLocaleTimeString("zh-CN", { hour12: false, hour: "2-digit", minute: "2-digit" })}
                  <button className={"ml-1 rounded-[4px] font-medium underline underline-offset-2 " + FOCUS} onClick={onCancelScheduled}>取消</button>
                </span>
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-2">
            {sending && (
              <Button size="sm" variant="outline" shape="rounded" leadingIcon={<Square size={12} />} onClick={onCancel}>停止</Button>
            )}
            <SplitButton size="sm" variant="primary" disabled={!draft.trim() || sending}
              onClick={onSubmit}
              actions={[{ id: "review", label: "先审阅计划", description: "预览步骤并勾选要执行的工具", shortcut: "⌘⇧↵", icon: <ListTree size={16} />, onSelect: onReview }]}>
              {failed ? "重试" : "运行"}
            </SplitButton>
          </div>
        </div>
      </div>
    </div>
  );
}
