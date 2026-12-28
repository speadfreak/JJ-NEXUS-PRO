import { Router, type Request } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { logger } from "../../lib/logger";
import { ALCHEMIST_SYSTEM_PROMPT, generateTrainingDataset } from "../../lib/generateTrainingDataset";

const router = Router();
type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
const startedAt = Date.now();
type DatasetJob = { status: "generating" | "complete" | "error"; estimatedExamples: number; progress: number; startedAt: string; completedAt?: string; error?: string };
let datasetJob: DatasetJob = { status: "complete", estimatedExamples: 2500, progress: 100, startedAt: new Date().toISOString() };

function validMessages(value: unknown): value is ChatMessage[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 40 && value.every(item => {
    if (!item || typeof item !== "object") return false;
    const message = item as Record<string, unknown>;
    return ["system", "user", "assistant"].includes(String(message.role)) && typeof message.content === "string" && message.content.length <= 20_000;
  });
}

async function callAlchemist(messages: ChatMessage[], temperature: number, maxTokens: number, timeoutMs = 30_000): Promise<string> {
  const baseUrl = process.env.ALCHEMIST_API_URL;
  if (!baseUrl) throw new Error("ALCHEMIST_API_URL is not configured");
  const endpoint = baseUrl.endsWith("/generate") ? baseUrl : `${baseUrl.replace(/\/$/, "")}/generate`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(process.env.ALCHEMIST_API_KEY ? { Authorization: `Bearer ${process.env.ALCHEMIST_API_KEY}` } : {}) },
    body: JSON.stringify({ messages, temperature, max_tokens: maxTokens }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`Alchemist endpoint returned ${response.status}`);
  const payload = await response.json() as { response?: string; generated_text?: string; text?: string };
  const text = payload.response ?? payload.generated_text ?? payload.text;
  if (!text) throw new Error("Alchemist endpoint returned no text");
  return text;
}

async function callClaude(messages: ChatMessage[], temperature: number, maxTokens: number, userKey?: string): Promise<string> {
  const apiKey = userKey || process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY;
  const baseURL = process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL;
  if (!apiKey) throw new Error("Claude fallback is not configured");
  const client = new Anthropic({ apiKey, ...(baseURL ? { baseURL } : {}) });
  const systemMessage = messages.find(message => message.role === "system")?.content ?? ALCHEMIST_SYSTEM_PROMPT;
  const history = messages.filter(message => message.role !== "system").map(message => ({ role: message.role as "user" | "assistant", content: message.content }));
  const result = await client.messages.create({ model: "claude-sonnet-4-6", max_tokens: maxTokens, temperature, system: systemMessage, messages: history });
  return result.content.filter(block => block.type === "text").map(block => block.text).join("");
}

type CompatProvider = { name: string; baseUrl: string; apiKey: string; models: string[]; extraHeaders?: Record<string, string> };
function compatProviders(req: Request): CompatProvider[] {
  const bodyKeys = ((req.body as any)?.aiKeys ?? {}) as Record<string, string>;
  const header = (name: string) => ((req.headers[name] as string) || "").trim();
  const bodyKey = (name: string) => String(bodyKeys[name] || "").trim();
  const providers: CompatProvider[] = [];
  const groqKey = header("x-groq-key") || bodyKey("groq") || process.env.GROQ_API_KEY || "";
  if (groqKey) providers.push({ name: "groq", baseUrl: "https://api.groq.com/openai/v1", apiKey: groqKey, models: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"] });
  const grokKey = header("x-grok-key") || bodyKey("grok") || process.env.XAI_API_KEY || "";
  if (grokKey) providers.push({ name: "grok", baseUrl: "https://api.x.ai/v1", apiKey: grokKey, models: ["grok-3-mini"] });
  const openrouterKey = header("x-openrouter-key") || bodyKey("openrouter") || process.env.OPENROUTER_API_KEY || "";
  if (openrouterKey) providers.push({ name: "openrouter", baseUrl: "https://openrouter.ai/api/v1", apiKey: openrouterKey, models: ["meta-llama/llama-3.3-70b-instruct:free"], extraHeaders: { "HTTP-Referer": "https://jjnexuspro.app", "X-Title": "JJ NEXUS PRO" } });
  const githubToken = header("x-github-token") || bodyKey("github") || "";
  if (githubToken) providers.push({ name: "github", baseUrl: "https://models.inference.ai.azure.com", apiKey: githubToken, models: ["meta-llama/Llama-3.3-70B-Instruct"] });
  return providers;
}
async function callCompat(provider: CompatProvider, messages: ChatMessage[], temperature: number, maxTokens: number): Promise<string> {
  let lastError: Error | null = null;
  for (const model of provider.models) {
    try {
      const response = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${provider.apiKey}`, "Content-Type": "application/json", ...(provider.extraHeaders || {}) },
        body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens }),
        signal: AbortSignal.timeout(45_000),
      });
      const payload = await response.json().catch(() => ({})) as any;
      if (!response.ok) throw new Error(payload?.error?.message || `${provider.name} returned ${response.status}`);
      const text = payload?.choices?.[0]?.message?.content;
      if (!text) throw new Error(`${provider.name} returned no text`);
      return text;
    } catch (error) { lastError = error instanceof Error ? error : new Error(String(error)); }
  }
  throw lastError ?? new Error(`${provider.name} unavailable`);
}
function anyProviderConfigured(req?: Request): boolean {
  if (process.env.ALCHEMIST_API_URL || process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.GROQ_API_KEY || process.env.XAI_API_KEY || process.env.OPENROUTER_API_KEY) return true;
  if (!req) return false;
  return ["x-groq-key", "x-grok-key", "x-openrouter-key", "x-github-token", "x-anthropic-key"].some(name => Boolean(req.headers[name]));
}

function responseMeta(started: number, model: string, fallback = false) {
  const latencyMs = Math.round(performance.now() - started);
  return { model, fallback, latency_ms: latencyMs, latency: latencyMs };
}

router.post("/chat", async (req, res) => {
  const started = performance.now();
  const body = req.body as { messages?: unknown; model?: unknown; temperature?: unknown; maxTokens?: unknown };
  if (!validMessages(body.messages)) {
    res.status(400).json({ error: "messages must be a non-empty array of role/content objects" });
    return;
  }
  const requestedModel = body.model === "claude" ? "claude" : "alchemist";
  const temperature = typeof body.temperature === "number" ? Math.min(1, Math.max(0, body.temperature)) : 0.35;
  const maxTokens = typeof body.maxTokens === "number" ? Math.min(4096, Math.max(128, Math.floor(body.maxTokens))) : 1200;
  const failures: string[] = [];
  const userAnthropicKey = ((req.headers["x-anthropic-key"] as string) || String(((req.body as any)?.aiKeys ?? {}).anthropic || "")).trim() || undefined;
  const attempts: Array<{ name: string; run: () => Promise<string> }> = requestedModel === "claude"
    ? [
        { name: "claude", run: () => callClaude(body.messages as ChatMessage[], temperature, maxTokens, userAnthropicKey) },
        ...compatProviders(req).map(provider => ({ name: provider.name, run: () => callCompat(provider, body.messages as ChatMessage[], temperature, maxTokens) })),
      ]
    : [
        { name: "alchemist", run: () => callAlchemist(body.messages as ChatMessage[], temperature, maxTokens) },
        { name: "claude", run: () => callClaude(body.messages as ChatMessage[], temperature, maxTokens, userAnthropicKey) },
        ...compatProviders(req).map(provider => ({ name: provider.name, run: () => callCompat(provider, body.messages as ChatMessage[], temperature, maxTokens) })),
      ];
  for (const attempt of attempts) {
    try {
      const response = await attempt.run();
      res.json({ response, ...responseMeta(started, attempt.name, attempt.name !== requestedModel) });
      return;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      failures.push(`${attempt.name}: ${reason}`);
      logger.warn({ provider: attempt.name, err: error }, "Alchemist chat provider failed; trying next");
    }
  }
  logger.error({ failures }, "All Alchemist chat providers failed");
  res.status(502).json({
    error: failures.length
      ? `AI provider unavailable — ${failures.join(" · ")}. Add a Groq/Anthropic key in Settings or set GROQ_API_KEY on the server.`
      : "AI provider unavailable — no provider configured. Add a Groq/Anthropic key in Settings or set GROQ_API_KEY on the server.",
    ...responseMeta(started, requestedModel, true),
  });
});

router.get("/status", async (_req, res) => {
  const started = performance.now();
  const baseUrl = process.env.ALCHEMIST_API_URL;
  const modelVersion = process.env.ALCHEMIST_MODEL_VERSION ?? "alchemist-ai-v1";
  if (!baseUrl) {
    const fallbackReady = anyProviderConfigured();
    const alchemist = { status: fallbackReady ? "online" : "offline", model_version: modelVersion, modelVersion, model_name: fallbackReady ? "alchemist-fallback" : "alchemist", queue_depth: 0, uptime: `${Math.floor((Date.now() - startedAt) / 1000)}s`, last_error: fallbackReady ? undefined : "ALCHEMIST_API_URL is not configured" };
    res.json({ alchemist, ...alchemist, ...responseMeta(started, "alchemist") });
    return;
  }
  try {
    const normalizedBaseUrl = baseUrl.replace(/\/$/, "");
    const healthUrl = normalizedBaseUrl.endsWith("/health")
      ? normalizedBaseUrl
      : `${normalizedBaseUrl.replace(/\/generate\/?$/, "")}/health`;
    const response = await fetch(healthUrl, { signal: AbortSignal.timeout(5_000) });
    const payload = await response.json().catch(() => ({})) as { status?: string; model_loaded?: boolean; model_name?: string; model_version?: string; modelVersion?: string; queue_depth?: number };
    const status = response.ok && (payload.status === "ok" || payload.status === "online") ? "online" : "degraded";
    const alchemist = {
      status,
      model_loaded: payload.model_loaded ?? false,
      model_name: payload.model_name ?? "alchemist",
      model_version: payload.model_version ?? payload.modelVersion ?? modelVersion,
      modelVersion: payload.modelVersion ?? payload.model_version ?? modelVersion,
      queue_depth: payload.queue_depth ?? 0,
      uptime: `${Math.floor((Date.now() - startedAt) / 1000)}s`,
      last_health_check: new Date().toISOString(),
    };
    res.json({ alchemist, ...alchemist, ...responseMeta(started, "alchemist") });
  } catch (error) {
    const alchemist = { status: "offline", model_loaded: false, model_name: "alchemist", model_version: modelVersion, modelVersion, queue_depth: 0, uptime: `${Math.floor((Date.now() - startedAt) / 1000)}s`, last_error: "Health check failed" };
    res.json({ alchemist, ...alchemist, ...responseMeta(started, "alchemist") });
  }
});

router.get("/dataset/status", (_req, res) => {
  res.json(datasetJob);
});

router.post("/dataset/generate", (_req, res) => {
  if (datasetJob.status === "generating") {
    res.status(202).json(datasetJob);
    return;
  }
  datasetJob = { status: "generating", estimatedExamples: 2500, progress: 0, startedAt: new Date().toISOString() };
  void generateTrainingDataset()
    .then(result => {
      datasetJob = { ...datasetJob, status: "complete", progress: 100, estimatedExamples: result.examples, completedAt: new Date().toISOString() };
      logger.info({ examples: result.examples }, "Alchemist training dataset generated");
    })
    .catch(error => {
      datasetJob = { ...datasetJob, status: "error", error: error instanceof Error ? error.message : "Dataset generation failed", completedAt: new Date().toISOString() };
      logger.error({ err: error }, "Alchemist training dataset generation failed");
    });
  res.status(202).json(datasetJob);
});

export default router;