/** 支持的语言：本项目只做中英互译。 */
export type Lang = 'zh' | 'en';

export type ProviderId = 'kimi' | 'gemini' | 'deepseek';

export interface ModelOption {
  /** 传给 Provider API 的模型名。 */
  id: string;
  /** 界面展示名。 */
  label: string;
  /** 一句话说明，帮助用户在速度与质量之间选择。 */
  hint: string;
}

/** 一次翻译请求的业务输入，与具体 Provider 无关。 */
export interface TranslationInput {
  text: string;
  source: Lang;
  target: Lang;
  model: string;
  stream: boolean;
}

/** Provider 适配器产出的 HTTP 请求描述。鉴权头由原生层注入，此处不含任何密钥。 */
export interface ProviderHttpRequest {
  url: string;
  body: unknown;
  stream: boolean;
}

/**
 * 所有 Provider 适配器实现的统一接口。
 *
 * 适配器只负责「构造请求」与「解析响应」两件事：
 * 网络传输、鉴权和错误归一化都在原生层完成，因此适配器是纯函数、可直接单测。
 */
export interface TranslationProvider {
  id: ProviderId;
  label: string;
  /** 申请 / 管理 API Key 的官方地址，展示在设置页。 */
  consoleUrl: string;
  models: ModelOption[];
  defaultModel: string;
  buildRequest(input: TranslationInput): ProviderHttpRequest;
  /**
   * 解析一条 SSE `data:` 负载，返回本次增量文本。
   * 非文本事件（心跳、用量统计等）返回空字符串。
   */
  parseStreamPayload(payload: string): string;
  /** 解析非流式响应的完整 JSON，返回译文全文。 */
  parseCompletePayload(payload: string): string;
}

/** 单次请求的字符上限，超出即在本地拦截，避免浪费额度。 */
export const MAX_INPUT_CHARS = 5000;
