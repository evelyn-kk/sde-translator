import { buildSystemPrompt, buildUserPrompt, maxOutputTokens, TRANSLATION_TEMPERATURE } from '../prompts/sde';
import type { ProviderHttpRequest, TranslationInput } from '../types';

/**
 * Kimi 与 DeepSeek 都提供 OpenAI 兼容的 `/chat/completions`，
 * 请求构造与流式解析完全一致，因此抽到这里共用，避免两份适配器各自漂移。
 */

export function buildChatRequest(endpoint: string, input: TranslationInput): ProviderHttpRequest {
  return {
    url: endpoint,
    stream: input.stream,
    body: {
      model: input.model,
      stream: input.stream,
      temperature: TRANSLATION_TEMPERATURE,
      max_tokens: maxOutputTokens(input.text),
      messages: [
        { role: 'system', content: buildSystemPrompt(input.source, input.target) },
        { role: 'user', content: buildUserPrompt(input) },
      ],
    },
  };
}

interface ChatChunk {
  choices?: Array<{
    delta?: { content?: string | null };
    message?: { content?: string | null };
    text?: string;
  }>;
}

function parse(payload: string): ChatChunk | null {
  try {
    return JSON.parse(payload) as ChatChunk;
  } catch {
    // 心跳、`[DONE]` 之外的非 JSON 噪声：忽略而不是中断整次翻译。
    return null;
  }
}

/**
 * 取流式增量中的 `content`。
 *
 * DeepSeek 推理模型会额外推送 `reasoning_content`，那是思考过程而非译文，
 * 这里只读 `content`，因此推理模型也能直接使用。
 */
export function parseChatDelta(payload: string): string {
  const chunk = parse(payload);
  return chunk?.choices?.[0]?.delta?.content ?? '';
}

export function parseChatCompletion(payload: string): string {
  const chunk = parse(payload);
  return chunk?.choices?.[0]?.message?.content ?? '';
}
