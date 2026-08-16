import type { TranslationProvider } from '../types';
import { buildChatRequest, parseChatCompletion, parseChatDelta } from './openaiCompatible';

const ENDPOINT = 'https://api.deepseek.com/chat/completions';

/** DeepSeek。OpenAI 兼容接口。 */
export const deepseekProvider: TranslationProvider = {
  id: 'deepseek',
  label: 'DeepSeek',
  consoleUrl: 'https://platform.deepseek.com/api_keys',
  defaultModel: 'deepseek-chat',
  models: [
    { id: 'deepseek-chat', label: 'deepseek-chat', hint: '通用对话模型，翻译速度快' },
    { id: 'deepseek-reasoner', label: 'deepseek-reasoner', hint: '推理模型，长难句更稳但更慢' },
  ],
  buildRequest: (input) => buildChatRequest(ENDPOINT, input),
  parseStreamPayload: parseChatDelta,
  parseCompletePayload: parseChatCompletion,
};
