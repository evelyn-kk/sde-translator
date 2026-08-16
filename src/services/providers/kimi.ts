import type { TranslationProvider } from '../types';
import { buildChatRequest, parseChatCompletion, parseChatDelta } from './openaiCompatible';

const ENDPOINT = 'https://api.moonshot.cn/v1/chat/completions';

/** Kimi（Moonshot AI，中国大陆）。OpenAI 兼容接口。 */
export const kimiProvider: TranslationProvider = {
  id: 'kimi',
  label: 'Kimi',
  consoleUrl: 'https://platform.moonshot.cn/console/api-keys',
  defaultModel: 'kimi-latest',
  models: [
    { id: 'kimi-latest', label: 'kimi-latest', hint: '自动选择上下文长度，日常翻译首选' },
    { id: 'kimi-k2-0905-preview', label: 'kimi-k2-0905', hint: 'K2 模型，术语理解更强' },
    { id: 'kimi-k2-turbo-preview', label: 'kimi-k2-turbo', hint: 'K2 高速版，响应更快' },
    { id: 'moonshot-v1-8k', label: 'moonshot-v1-8k', hint: '短文本，成本最低' },
    { id: 'moonshot-v1-32k', label: 'moonshot-v1-32k', hint: '中等长度文本' },
  ],
  buildRequest: (input) => buildChatRequest(ENDPOINT, input),
  parseStreamPayload: parseChatDelta,
  parseCompletePayload: parseChatCompletion,
};
