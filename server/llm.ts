import type { ApiFormat, ModelService, ProviderConfig, ReasoningEffort, ReasoningLevel, Settings } from "./types.ts";

export const MODEL_SERVICES: ModelService[] = [
  { id: "local", name: "Local", kind: "local", label: "本地规划器", defaultBaseUrl: "", apiFormat: "chat", models: ["local-planner"] },
  { id: "deepseek", name: "DeepSeek", kind: "deepseek", label: "DeepSeek 官方", defaultBaseUrl: "https://api.deepseek.com", apiFormat: "chat", models: ["deepseek-chat", "deepseek-reasoner"] },
  { id: "openai", name: "OpenAI", kind: "openai", label: "OpenAI 官方", defaultBaseUrl: "https://api.openai.com/v1", apiFormat: "responses", models: ["gpt-5", "gpt-4.1", "o4-mini"] },
  { id: "anthropic", name: "Anthropic", kind: "anthropic", label: "Anthropic Claude", defaultBaseUrl: "https://api.anthropic.com/v1", apiFormat: "messages", models: ["claude-sonnet-4-5", "claude-haiku-4-5"] },
  { id: "google", name: "Google", kind: "custom", label: "Google Gemini", defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta", apiFormat: "gemini", models: ["gemini-2.5-pro", "gemini-2.5-flash"] },
  { id: "openrouter", name: "OpenRouter", kind: "openrouter", label: "OpenRouter 聚合", defaultBaseUrl: "https://openrouter.ai/api/v1", apiFormat: "chat", models: ["deepseek/deepseek-chat", "openai/gpt-4.1", "anthropic/claude-sonnet-4-5"] },
];

export const REASONING_LEVELS: ReasoningLevel[] = [
  { id: "fast", label: "快速", description: "低推理深度，少步骤，低延迟", temperature: 0.3, maxTokens: 1024 },
  { id: "balanced", label: "均衡", description: "默认推理深度，兼顾质量与成本", temperature: 0.25, maxTokens: 2048 },
  { id: "deep", label: "深入", description: "高推理深度，允许委派子任务", temperature: 0.2, maxTokens: 4096, reasoningBudget: 4096 },
  { id: "max", label: "极致", description: "最高推理预算，逐步自我复核", temperature: 0.1, maxTokens: 8192, reasoningBudget: 8192 },
];

const EFFORT_TO_API: Record<ReasoningEffort, "low" | "medium" | "high" | "max"> = { fast: "low", balanced: "medium", deep: "high", max: "max" };

export interface ResolvedProvider extends ProviderConfig { effort: ReasoningEffort; level: ReasoningLevel; }

export function resolveProvider(settings: Settings): ResolvedProvider | null {
  if (!settings || settings.provider === "local") return null;
  const list = settings.providers || [];
  const found = list.find((p) => p.id === settings.provider) || {
    id: settings.provider, name: settings.provider, kind: "custom" as const,
    baseUrl: settings.baseUrl, apiKey: settings.apiKey, model: settings.model,
    apiFormat: settings.apiFormat, models: [settings.model],
  };
  const effort: ReasoningEffort = found.reasoningEffort || settings.reasoningEffort || "balanced";
  const level = REASONING_LEVELS.find((l) => l.id === effort) || REASONING_LEVELS[1];
  return { ...found, effort, level };
}

export function isLlmEnabled(settings: Settings): boolean {
  const p = resolveProvider(settings);
  return !!p && !!p.apiKey;
}

export function apiFormatOf(settings: Settings): ApiFormat {
  const p = resolveProvider(settings);
  return p?.apiFormat || "chat";
}

function trimBase(base: string) { return (base || "").replace(/\/+$/, ""); }

function jsonHeaders(provider: ResolvedProvider): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json" };
  if (provider.apiFormat === "messages") {
    h["x-api-key"] = provider.apiKey;
    h["anthropic-version"] = "2023-06-01";
  } else if (provider.apiFormat === "gemini") {
    h["x-goog-api-key"] = provider.apiKey;
  } else {
    h["authorization"] = "Bearer " + provider.apiKey;
  }
  return h;
}

function endpoint(provider: ResolvedProvider, model: string, stream = false): string {
  const base = trimBase(provider.baseUrl);
  switch (provider.apiFormat) {
    case "chat": return base + "/chat/completions";
    case "responses": return base + "/responses";
    case "messages": return base + "/messages";
    case "gemini": return base + "/models/" + encodeURIComponent(model) + ":" + (stream ? "streamGenerateContent?alt=sse" : "generateContent");
  }
}

export interface LlmRequest {
  system: string; user: string; json?: boolean; stream?: boolean;
  onDelta?: (text: string) => void;
  signal?: AbortSignal;
}

export async function callLlm(settings: Settings, req: LlmRequest): Promise<string | null> {
  const provider = resolveProvider(settings);
  if (!provider || !provider.apiKey) return null;
  const model = provider.model || provider.models[0] || "gpt-4.1";
  const level = provider.level;
  const maxTokens = Math.max(256, Math.min(level.maxTokens, settings.maxTokens || level.maxTokens));
  const url = endpoint(provider, model, !!req.stream);
  const headers = jsonHeaders(provider);
  const body = buildBody(provider, model, req, maxTokens, level, settings.enableThinking !== false);
  const timeout = AbortSignal.timeout(30000);
  try {
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.any([timeout, ...(req.signal ? [req.signal] : [])]) });
    if (!res.ok) return null;
    if (req.stream && res.body) {
      return await readStream(provider.apiFormat, res.body, req.onDelta || (() => {}));
    }
    const text = await res.text();
    return parseResponse(provider.apiFormat, text);
  } catch {
    return null;
  }
}

function buildBody(provider: ResolvedProvider, model: string, req: LlmRequest, maxTokens: number, level: ReasoningLevel, enableThinking = true): Record<string, unknown> {
  const fmt = provider.apiFormat;
  if (fmt === "chat") {
    const b: Record<string, unknown> = {
      model,
      temperature: level.temperature,
      max_tokens: maxTokens,
      messages: [ { role: "system", content: req.system }, { role: "user", content: req.user } ],
    };
    if (req.stream) b.stream = true;
    if (req.json) b.response_format = { type: "json_object" };
    if (enableThinking) {
      const reasoning = EFFORT_TO_API[provider.effort];
      if (/^(o\d|gpt-5|deepseek-reasoner)/i.test(model)) b.reasoning_effort = reasoning === "max" ? "high" : reasoning;
      if (/qwen|qwq|deepseek|glm|kimi/i.test(model)) b.thinking = { type: "enabled" };
    }
    return b;
  }
  if (fmt === "responses") {
    const b: Record<string, unknown> = {
      model,
      input: [ { role: "system", content: req.system }, { role: "user", content: req.user } ],
      max_output_tokens: maxTokens,
      temperature: level.temperature,
      reasoning: { effort: EFFORT_TO_API[provider.effort] === "max" ? "high" : EFFORT_TO_API[provider.effort] },
    };
    if (req.stream) b.stream = true;
    if (req.json) b.text = { format: { type: "json_object" } };
    return b;
  }
  if (fmt === "messages") {
    const b: Record<string, unknown> = {
      model,
      system: req.system,
      messages: [ { role: "user", content: req.user } ],
      max_tokens: maxTokens,
      temperature: level.temperature,
    };
    if (req.stream) b.stream = true;
    if (enableThinking && provider.effort !== "fast" && level.reasoningBudget) {
      b.thinking = { type: "enabled", budget_tokens: Math.min(level.reasoningBudget, maxTokens - 1) };
    }
    return b;
  }
  const b: Record<string, unknown> = {
    contents: [ { role: "user", parts: [ { text: req.user } ] } ],
    systemInstruction: { parts: [ { text: req.system } ] },
    generationConfig: { temperature: level.temperature, maxOutputTokens: maxTokens },
  };
  if (req.json) (b.generationConfig as Record<string, unknown>).responseMimeType = "application/json";
  return b;
}

function parseResponse(fmt: ApiFormat, text: string): string | null {
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    if (fmt === "chat") return (j.choices as { message?: { content?: string } }[] | undefined)?.[0]?.message?.content ?? null;
    if (fmt === "responses") {
      if (typeof j.output_text === "string") return j.output_text;
      const out = j.output as { content?: { text?: string }[] }[] | undefined;
      return out?.[0]?.content?.map((c) => c.text || "").join("") || null;
    }
    if (fmt === "messages") {
      const content = j.content as { type?: string; text?: string }[] | undefined;
      return content?.filter((c) => c.type === "text" || typeof c.text === "string").map((c) => c.text || "").join("") || null;
    }
    const cand = (j.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined)?.[0];
    return cand?.content?.parts?.map((p) => p.text || "").join("") || null;
  } catch {
    return null;
  }
}

async function readStream(fmt: ApiFormat, body: ReadableStream<Uint8Array>, onDelta: (t: string) => void): Promise<string | null> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let full = "";
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const j = JSON.parse(data) as Record<string, unknown>;
        let piece = "";
        if (fmt === "chat") piece = (j.choices as { delta?: { content?: string } }[] | undefined)?.[0]?.delta?.content || "";
        else if (fmt === "responses") {
          const t = j.type as string | undefined;
          if (t === "response.output_text.delta") piece = String(j.delta || "");
          else if (t === "response.completed") piece = String((j.response as { output_text?: string } | undefined)?.output_text || "");
        } else if (fmt === "messages") {
          if (j.type === "content_block_delta") piece = String((j.delta as { text?: string } | undefined)?.text || "");
        } else {
          const cand = (j.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined)?.[0];
          piece = cand?.content?.parts?.map((p) => p.text || "").join("") || "";
        }
        if (piece) { full += piece; onDelta(piece); }
      } catch { /* keepalive */ }
    }
  }
  return full || null;
}

export function defaultProviders(): ProviderConfig[] {
  return MODEL_SERVICES.filter((s) => s.kind !== "local").map((s) => ({
    id: s.id, name: s.name, kind: s.kind, baseUrl: s.defaultBaseUrl, apiKey: "",
    model: s.models[0], apiFormat: s.apiFormat, models: [...s.models],
  }));
}