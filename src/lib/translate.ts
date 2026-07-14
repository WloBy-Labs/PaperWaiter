import { fetch } from "@tauri-apps/plugin-http";
import type { ProviderConfig } from "./settings";

export type TranslateMode = "translate" | "explain";

export interface TranslateParams {
  text: string;
  /** Surrounding text (e.g. the page) to disambiguate terminology. */
  context?: string;
  targetLang: string;
  mode: TranslateMode;
}

function base(cfg: ProviderConfig): string {
  let b = cfg.baseUrl.replace(/\/+$/, "");
  // Ollama binds IPv4 127.0.0.1 only; `localhost` can resolve to IPv6 ::1 in the
  // Rust HTTP client and fail to connect. Force IPv4 for the local Ollama port.
  if (isOllama(b)) b = b.replace("//localhost:", "//127.0.0.1:");
  return b;
}

/** Ollama serves the OpenAI Responses API too, but there thinking can't be
 * disabled — small local models then burn their whole budget reasoning and
 * never emit an answer. We detect Ollama by its port and use its native
 * /api/chat with think:false, which returns clean output instantly. */
function isOllama(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).port === "11434";
  } catch {
    return /:11434(\/|$)/.test(baseUrl);
  }
}
function ollamaOrigin(cfg: ProviderConfig): string {
  return base(cfg).replace(/\/v1$/, "");
}

function systemPrompt(p: TranslateParams): string {
  if (p.mode === "explain") {
    return [
      `You are a scholarly reading assistant helping a reader understand an academic paper.`,
      `Explain the selected text in ${p.targetLang}: give its meaning in context, define any technical term, and clarify tricky grammar or references.`,
      `Be concise and precise. Do not translate the whole thing verbatim — explain it. Answer only in ${p.targetLang}.`,
    ].join("\n");
  }
  return [
    `You are a translation engine. Translate the user's text into ${p.targetLang}.`,
    `Output ONLY the translation — no explanations, notes, alternatives, pinyin, quotes, labels, or the original text.`,
    `If the input is a single word or phrase, output only its translated word or phrase.`,
  ].join("\n");
}

function userPrompt(p: TranslateParams): string {
  const text = p.text.trim();
  if (p.mode === "explain") {
    const ctx = p.context?.trim().slice(0, 2000);
    const parts: string[] = [];
    if (ctx) parts.push(`[Surrounding context, for reference only]\n${ctx}\n`);
    parts.push(`[Selected text]\n${text}`);
    return parts.join("\n");
  }
  // translate: send ONLY the selected text — fastest, and small models won't
  // mistake surrounding context for the thing to translate.
  return text;
}

/** List model ids from an OpenAI-compatible /models endpoint (Ollama supports this too). */
export async function listModels(cfg: ProviderConfig): Promise<string[]> {
  const res = await fetch(`${base(cfg)}/models`, {
    headers: cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {},
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`获取模型列表失败 HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
  const json = (await res.json()) as { data?: { id?: string }[] };
  return (json.data ?? [])
    .map((m) => m.id)
    .filter((id): id is string => typeof id === "string")
    .sort();
}

/** Yield each `data:` payload from an SSE text fragment. */
function* sseData(fragment: string): Generator<string> {
  for (const raw of fragment.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("data:")) yield line.slice(5).trim();
  }
}

export async function* streamTranslate(
  cfg: ProviderConfig,
  params: TranslateParams,
  signal?: AbortSignal,
): AsyncGenerator<string, void, unknown> {
  if (!cfg.apiKey && !isOllama(cfg.baseUrl)) {
    throw new Error("尚未配置 API Key，请在设置中填写。");
  }
  if (!cfg.baseUrl) throw new Error("尚未配置 Base URL，请在设置中填写。");

  if (isOllama(cfg.baseUrl)) {
    yield* streamOllama(cfg, params, signal);
  } else {
    yield* streamResponses(cfg, params, signal);
  }
}

// ---- Ollama native /api/chat (think disabled, no reasoning noise) ----
async function* streamOllama(
  cfg: ProviderConfig,
  params: TranslateParams,
  signal?: AbortSignal,
): AsyncGenerator<string, void, unknown> {
  const res = await fetch(`${ollamaOrigin(cfg)}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: cfg.model,
      think: false, // key: disable Qwen/thinking models' reasoning for speed
      stream: true,
      // num_predict caps output so a chatty small model can't ramble;
      // explain needs more room than a plain translation.
      options: { temperature: 0, num_predict: params.mode === "explain" ? 1024 : 512 },
      messages: [
        { role: "system", content: systemPrompt(params) },
        { role: "user", content: userPrompt(params) },
      ],
    }),
    signal,
  });
  if (!res.ok) throw new Error(await httpError(res));

  const reader = res.body?.getReader();
  if (!reader) throw new Error("Ollama 未返回流式响应。");
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const s = line.trim();
      if (!s) continue;
      let j: { message?: { content?: string }; done?: boolean; error?: string };
      try {
        j = JSON.parse(s);
      } catch {
        continue; // stray non-JSON line
      }
      if (j.error) throw new Error(j.error);
      if (j.message?.content) yield j.message.content;
      if (j.done) return;
    }
  }
}

// ---- OpenAI Responses protocol (/v1/responses) ----
async function* streamResponses(
  cfg: ProviderConfig,
  params: TranslateParams,
  signal?: AbortSignal,
): AsyncGenerator<string, void, unknown> {
  const body: Record<string, unknown> = {
    model: cfg.model,
    instructions: systemPrompt(params),
    input: userPrompt(params),
    stream: true,
    max_output_tokens: 8000,
  };
  if (cfg.reasoningEffort) body.reasoning = { effort: cfg.reasoningEffort };

  const res = await fetch(`${base(cfg)}/responses`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new Error(await httpError(res));

  const reader = res.body?.getReader();
  if (!reader) throw new Error("该接口未返回流式响应。");

  const decoder = new TextDecoder();
  let buffer = "";
  let sawText = false;
  let rateLimited = false;
  const rateLimitMsg =
    "该中转账号额度/限流已达上限（codex rate limit），请稍后再试或更换 provider。";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const payload of sseData(lines.join("\n"))) {
      if (payload === "[DONE]") break;
      let ev: {
        type?: string;
        delta?: string;
        response?: { error?: { message?: string } };
        rate_limits?: { primary?: { allowed?: boolean }; limit_reached?: boolean };
      };
      try {
        ev = JSON.parse(payload);
      } catch {
        continue;
      }
      switch (ev.type) {
        case "response.output_text.delta":
          if (ev.delta) {
            sawText = true;
            yield ev.delta;
          }
          break;
        case "codex.rate_limits":
          if (ev.rate_limits?.limit_reached || ev.rate_limits?.primary?.allowed === false) {
            rateLimited = true;
          }
          break;
        case "response.failed":
        case "error":
          throw new Error(ev.response?.error?.message ?? "响应失败。");
        case "response.completed":
          if (!sawText && rateLimited) throw new Error(rateLimitMsg);
          return;
      }
    }
  }
  if (!sawText && rateLimited) throw new Error(rateLimitMsg);
}

async function httpError(res: Response): Promise<string> {
  const detail = await res.text().catch(() => "");
  return `请求失败 HTTP ${res.status}${detail ? `: ${detail.slice(0, 300)}` : ""}`;
}
