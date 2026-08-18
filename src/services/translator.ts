import { cancelTranslation, translateStream } from './bridge';
import { createError, normalizeError, type AppError } from './errors';
import { resolveModel, resolveProvider } from './providers';
import { MAX_INPUT_CHARS, type Lang } from './types';

/**
 * 翻译控制器：把「Provider 适配器 + 原生流式传输 + 输出清洗」串成一次可取消的翻译。
 *
 * 界面层只与这里交互，不直接接触 Provider 细节或 IPC。
 */

export interface TranslateParams {
  text: string;
  source: Lang;
  target: Lang;
  providerId: string;
  model: string;
  stream: boolean;
}

export interface TranslationHandle {
  requestId: string;
  /** 请求取消；正在进行的流会在下一块数据处停止。 */
  cancel: () => void;
  /** 流结束时 resolve 为清洗后的完整译文；失败时以 `AppError` reject。 */
  result: Promise<string>;
}

function newRequestId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

/** 本地前置校验，避免把必然失败的请求发出去消耗额度。 */
export function validate(text: string): AppError | null {
  if (!text.trim()) return createError('empty_input');
  if (text.length > MAX_INPUT_CHARS) {
    return createError(
      'input_too_long',
      `文本 ${text.length} 字符，超过单次上限 ${MAX_INPUT_CHARS} 字符。`,
    );
  }
  return null;
}

/**
 * 清洗模型输出。
 *
 * 即使提示词已经要求「只输出译文」，模型仍偶尔会加代码围栏或"翻译："前缀。
 * 清洗必须保守：只在**原文没有**对应结构时才剥离，否则会破坏代码块的翻译结果。
 */
export function sanitizeOutput(raw: string, sourceText: string): string {
  let out = raw.replace(/^\s+|\s+$/g, '');
  if (!out) return out;

  // 整体被代码围栏包住，且原文本身不含围栏。
  if (!sourceText.includes('```')) {
    const fenced = /^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n?```$/.exec(out);
    if (fenced?.[1] !== undefined) out = fenced[1].trim();
  }

  // "翻译：" / "Translation:" 之类的标签前缀。
  out = out.replace(/^(翻译|译文|Translation|Translated)\s*[：:]\s*/i, '');

  // 整体被引号包住，且原文首尾没有引号。
  const quoted = /^"([\s\S]*)"$/.exec(out) ?? /^“([\s\S]*)”$/.exec(out);
  if (quoted?.[1] !== undefined && !/^["“]/.test(sourceText.trim())) {
    out = quoted[1];
  }

  return out;
}

export function startTranslation(
  params: TranslateParams,
  onProgress: (partial: string) => void,
): TranslationHandle {
  const requestId = newRequestId();
  const provider = resolveProvider(params.providerId);
  const model = resolveModel(provider, params.model);
  const request = provider.buildRequest({
    text: params.text,
    source: params.source,
    target: params.target,
    model,
    stream: params.stream,
  });

  let canceled = false;
  let accumulated = '';

  const result = (async () => {
    try {
      await translateStream(requestId, provider.id, request, {
        onPayload: (payload) => {
          const delta = params.stream
            ? provider.parseStreamPayload(payload)
            : provider.parseCompletePayload(payload);
          if (!delta) return;
          accumulated += delta;
          onProgress(accumulated);
        },
        onDone: () => {},
      });
    } catch (raw) {
      const error = normalizeError(raw);
      // 用户取消时后端也会抛错，统一归到 canceled，界面据此保持安静。
      throw canceled ? createError('canceled') : error;
    }

    const cleaned = sanitizeOutput(accumulated, params.text);
    if (!cleaned) {
      throw createError('provider_error', '模型没有返回译文，请重试或更换模型。');
    }
    return cleaned;
  })();

  return {
    requestId,
    cancel: () => {
      canceled = true;
      void cancelTranslation(requestId).catch(() => {
        // 取消本身失败无需打扰用户：流最终会因请求结束而终止。
      });
    },
    result,
  };
}
