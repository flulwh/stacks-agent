export type Risk = "low" | "high";
export type RunStatus = "running" | "awaiting_approval" | "done" | "failed" | "canceled";
export type PolicyAction = "allow" | "ask" | "deny";
export type EventType =
  | "run.start" | "plan.ready" | "step.start" | "tool.call"
  | "approval.required" | "approval.decided" | "tool.result"
  | "step.done" | "step.error" | "message.delta" | "message.done"
  | "run.done" | "run.failed" | "run.canceled" | "system.alert"
  | "subrun.start" | "subrun.done" | "checkpoint.created" | "checkpoint.restored";

export interface PlanStep {
  id: string; title: string; tool: string; args: Record<string, unknown>;
  rationale: string; risk: Risk; optional?: boolean;
}
export interface RunPlan {
  summary: string; intent: string; steps: PlanStep[];
  estimatedTokens: number; estimatedCost: number; estimatedSeconds: number;
}
export interface RunStats {
  tokensIn: number; tokensOut: number; costUsd: number; elapsedMs: number;
  toolCalls: number; toolErrors: number; approvals: number;
  stepsDone: number; stepsTotal: number; subRuns: number;
}
export interface TraceEvent {
  id: string; runId: string; sessionId: string; type: EventType; ts: number;
  seq?: number;
  stepId?: string; tool?: string; title?: string; message?: string;
  data?: unknown; tokens?: number; latencyMs?: number; risk?: Risk;
}
export interface RunRecord {
  id: string; sessionId: string; prompt: string; status: RunStatus;
  createdAt: number; finishedAt?: number; plan?: RunPlan; answer: string;
  stats: RunStats; events: TraceEvent[]; artifacts: string[]; approvalId?: string;
  checkpoints?: Checkpoint[];
}
export interface SessionRecord {
  id: string; title: string; createdAt: number; updatedAt: number; runs: RunRecord[];
}
export interface ApprovalPolicyRule {
  id: string; tool: string; pathGlob?: string; action: PolicyAction; note?: string;
}
export type ApiFormat = "chat" | "responses" | "messages" | "gemini";
export type VendorKind = "local" | "deepseek" | "openai" | "anthropic" | "openrouter" | "custom";
export type ReasoningEffort = "fast" | "balanced" | "deep" | "max";

export interface ProviderConfig {
  id: string; name: string; kind: VendorKind; baseUrl: string; apiKey: string;
  model: string; apiFormat: ApiFormat; models: string[];
  /** Optional override per provider; empty inherits the global effort. */
  reasoningEffort?: ReasoningEffort;
}

export interface Settings {
  /** "local" keeps the deterministic offline planner; any provider id routes to LLM providers. */
  provider: string;
  baseUrl: string; model: string; apiKey: string;
  apiFormat: ApiFormat;
  reasoningEffort: ReasoningEffort;
  /** qwen-style toggle for chat/completions thinking mode. */
  enableThinking: boolean;
  maxTokens: number;
  /** Legacy field kept in sync for older persisted runs. */
  effort: "fast" | "balanced" | "deep";
  providers: ProviderConfig[];
  maxSteps: number;
  autoApproveLowRisk: boolean; budgetUsd: number; currency: string;
  approvalPolicy: ApprovalPolicyRule[];
}

export interface ModelService {
  id: string; name: string; kind: VendorKind; label: string;
  defaultBaseUrl: string; apiFormat: ApiFormat; models: string[]; [key: string]: unknown;
}

export interface ReasoningLevel {
  id: ReasoningEffort; label: string; description: string; temperature: number;
  maxTokens: number; reasoningBudget?: number;
}
export interface ApprovalRecord {
  id: string; runId: string; stepId: string; tool: string; title: string; risk: Risk;
  warning?: string; details: { label: string; value: string; mono?: boolean }[];
  status: "pending" | "once" | "always" | "denied"; createdAt: number;
}
export interface ToolSpec {
  name: string; category: string; title: string; description: string;
  risk: Risk; params: Record<string, string>;
}
export interface WorkspaceNode {
  id: string; label: string; path: string; type: "file" | "dir";
  size?: number; children?: WorkspaceNode[];
}
export interface Diagnostic {
  category: "path_escape" | "json_parse" | "allowlist" | "timeout" | "missing_file" | "unknown";
  summary: string; suggestion: string; retryable: boolean;
}
export interface FileDiff {
  path: string; before: string | null; after: string;
  added: number; removed: number; existed: boolean;
}
export interface Checkpoint {
  id: string; runId: string; stepId: string; path: string;
  before: string | null; after: string; createdAt: number; restored?: boolean;
}
export interface ChildRun {
  steps: number; summary: string; findings: string[];
  parentRunId?: string; subRunId?: string;
}
export interface TaskTemplate {
  id: string; name: string; description: string; prompt: string;
  params?: { key: string; label: string; defaultValue: string }[];
  tags: string[];
}
export interface Metrics {
  totalRuns: number; totalTokens: number; totalCost: number; avgLatency: number;
  successRate: number; approvals: number; subRuns: number; artifacts: number;
  memoryCount: number;
  byTool: { name: string; ok: number; fail: number; avgMs: number }[];
  daily: { labels: string[]; values: number[]; costs: number[]; tokens: number[] };
}
export interface Bootstrap {
  sessions: SessionRecord[]; tools: ToolSpec[]; settings: Settings;
  workspace: WorkspaceNode[]; metrics: Metrics;
  memory: MemoryEntry[]; approvals: ApprovalRecord[]; templates: TaskTemplate[];
}
export interface MemoryEntry {
  id: string; key: string; value: string; tags: string[]; createdAt: number;
}
