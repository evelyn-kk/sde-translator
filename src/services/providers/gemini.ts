import {
  buildSystemPrompt,
  buildUserPrompt,
  maxOutputTokens,
  TRANSLATION_TEMPERATURE,
} from '../prompts/sde';
import type { ProviderHttpRequest, TranslationInput, TranslationProvider } from '../types';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/** 支持关闭思考预算的模型：翻译任务不需要推理，关掉可显著降低首字延迟。 */
const THINKING_DISABLED = new Set(['gemini-2.5-flash', 'gemini-2.5-flash-lite']);

function buildRequest(input: TranslationInput): ProviderHttpRequest {
  const method = input.stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
  const generationConfig: Record<string, unknown> = {
    temperature: TRANSLATION_TEMPERATURE,
    maxOutputTokens: maxOutputTokens(input.text),
  };
  if (THINKING_DISABLED.has(input.model)) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  return {
    url: `${BASE}/${encodeURIComponent(input.model)}:${method}`,
    stream: input.stream,
    body: {
      systemInstruction: {
        parts: [{ text: buildSystemPrompt(input.source, input.target) }],
      },
      contents: [{ role: 'user', parts: [{ text: buildUserPrompt(input) }] }],
      generationConfig,
    },
  };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
  }>;
}

function extractText(payload: string): string {
  let parsed: GeminiResponse;
  try {
    parsed = JSON.parse(payload) as GeminiResponse;
  } catch {
    return '';
  }
  const parts = parsed.candidates?.[0]?.content?.parts;
  if (!parts) return '';
  // `thought: true` 的分片是思考摘要，不属于译文。
  return parts
    .filter((part) => !part.thought)
    .map((part) => part.text ?? '')
    .join('');
}

/** Google Gemini。请求体与 OpenAI 兼容格式差异较大，单独实现。 */
export const geminiProvider: TranslationProvider = {
  id: 'gemini',
  label: 'Gemini',
  consoleUrl: 'https://aistudio.google.com/app/apikey',
  defaultModel: 'gemini-2.5-flash',
  models: [
    { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash', hint: '速度与质量均衡，推荐日常使用' },
    { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro', hint: '质量最高，长难句更准，较慢' },
    { id: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite', hint: '最快最省，适合短术语' },
    { id: 'gemini-2.0-flash', label: 'gemini-2.0-flash', hint: '上一代快速模型' },
  ],
  buildRequest,
  parseStreamPayload: extractText,
  parseCompletePayload: extractText,
};
