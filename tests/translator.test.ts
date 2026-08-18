import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppError } from '../src/services/errors';
import type { StreamHandlers } from '../src/services/bridge';
import { sanitizeOutput, startTranslation, validate } from '../src/services/translator';
import { MAX_INPUT_CHARS } from '../src/services/types';

// vi.mock 提升到文件顶部，工厂内不能引用普通顶层变量。
const { translateStream, cancelTranslation } = vi.hoisted(() => ({
  translateStream: vi.fn(),
  cancelTranslation: vi.fn(),
}));

vi.mock('../src/services/bridge', () => ({ translateStream, cancelTranslation }));

/** 用给定的 SSE 负载序列驱动一次假的流式响应。 */
function respondWith(payloads: string[], options: { fail?: AppError } = {}) {
  translateStream.mockImplementation(
    async (_id: string, _provider: string, _request: unknown, handlers: StreamHandlers) => {
      for (const payload of payloads) handlers.onPayload(payload);
      handlers.onDone();
      if (options.fail) throw options.fail;
    },
  );
}

function delta(content: string) {
  return JSON.stringify({ choices: [{ delta: { content } }] });
}

const PARAMS = {
  text: '把 `maxRetries` 调大',
  source: 'zh' as const,
  target: 'en' as const,
  providerId: 'deepseek',
  model: 'deepseek-chat',
  stream: true,
};

beforeEach(() => {
  translateStream.mockReset();
  cancelTranslation.mockReset();
  cancelTranslation.mockResolvedValue(undefined);
});

describe('validate', () => {
  it('空文本被拦截', () => {
    expect(validate('')?.code).toBe('empty_input');
    expect(validate('   \n')?.code).toBe('empty_input');
  });

  it('超长文本被拦截并说明实际长度', () => {
    const error = validate('x'.repeat(MAX_INPUT_CHARS + 1));
    expect(error?.code).toBe('input_too_long');
    expect(error?.message).toContain(String(MAX_INPUT_CHARS + 1));
  });

  it('恰好等于上限时放行', () => {
    expect(validate('x'.repeat(MAX_INPUT_CHARS))).toBeNull();
  });
});

describe('sanitizeOutput', () => {
  it('剥离模型自行添加的代码围栏', () => {
    expect(sanitizeOutput('```\nBump the retry count\n```', '把重试次数调大')).toBe(
      'Bump the retry count',
    );
    expect(sanitizeOutput('```text\nHello\n```', '你好')).toBe('Hello');
  });

  it('原文本身含代码块时保留围栏', () => {
    const source = '翻译：\n```ts\nconst a = 1;\n```';
    const output = '```ts\nconst a = 1;\n```';
    expect(sanitizeOutput(output, source)).toBe(output);
  });

  it('剥离"翻译："之类的标签前缀', () => {
    expect(sanitizeOutput('翻译：Bump it', '调大')).toBe('Bump it');
    expect(sanitizeOutput('Translation: Bump it', '调大')).toBe('Bump it');
  });

  it('剥离整体包裹的引号，但原文带引号时保留', () => {
    expect(sanitizeOutput('"Bump it"', '调大')).toBe('Bump it');
    expect(sanitizeOutput('"Bump it"', '“调大”')).toBe('"Bump it"');
  });

  it('不动正常译文中的内部引号与首尾空白之外的内容', () => {
    const text = 'Set the "retry" flag to true';
    expect(sanitizeOutput(`  ${text}  `, '把 retry 标志设为 true')).toBe(text);
  });

  it('空输出保持为空', () => {
    expect(sanitizeOutput('   ', 'x')).toBe('');
  });
});

describe('startTranslation', () => {
  it('聚合流式增量并回调渐进结果', async () => {
    respondWith([delta('Bump '), delta('the '), delta('retry count.')]);
    const partials: string[] = [];
    const handle = startTranslation(PARAMS, (p) => partials.push(p));

    await expect(handle.result).resolves.toBe('Bump the retry count.');
    expect(partials).toEqual(['Bump ', 'Bump the ', 'Bump the retry count.']);
  });

  it('把 Provider 与请求体传给原生层，且请求体不含密钥', async () => {
    respondWith([delta('ok')]);
    await startTranslation(PARAMS, () => {}).result;

    const [requestId, providerId, request] = translateStream.mock.calls[0]!;
    expect(providerId).toBe('deepseek');
    expect(typeof requestId).toBe('string');
    expect((request as { url: string }).url).toContain('api.deepseek.com');
    expect(JSON.stringify(request).toLowerCase()).not.toContain('authorization');
  });

  it('未知 Provider 回退到默认 Provider 而不是抛错', async () => {
    respondWith([delta('ok')]);
    await startTranslation({ ...PARAMS, providerId: 'openai' }, () => {}).result;
    expect(translateStream.mock.calls[0]![1]).toBe('deepseek');
  });

  it('非流式模式按完整响应解析', async () => {
    translateStream.mockImplementation(
      async (_i: string, _p: string, _r: unknown, handlers: StreamHandlers) => {
        handlers.onPayload(JSON.stringify({ choices: [{ message: { content: 'Done.' } }] }));
        handlers.onDone();
      },
    );
    const handle = startTranslation({ ...PARAMS, stream: false }, () => {});
    await expect(handle.result).resolves.toBe('Done.');
  });

  it('模型没吐出任何文本时报可行动错误', async () => {
    respondWith([]);
    await expect(startTranslation(PARAMS, () => {}).result).rejects.toMatchObject({
      code: 'provider_error',
    });
  });

  it('传递原生层的结构化错误', async () => {
    translateStream.mockRejectedValue({ code: 'rate_limit', message: '触发限流。', status: 429 });
    await expect(startTranslation(PARAMS, () => {}).result).rejects.toMatchObject({
      code: 'rate_limit',
      status: 429,
    });
  });

  it('取消后错误统一归为 canceled，并通知原生层', async () => {
    let reject: (reason: unknown) => void = () => {};
    translateStream.mockImplementation(
      () =>
        new Promise((_resolve, rej) => {
          reject = rej;
        }),
    );
    const handle = startTranslation(PARAMS, () => {});
    handle.cancel();
    reject({ code: 'canceled', message: '已取消。' });

    await expect(handle.result).rejects.toMatchObject({ code: 'canceled' });
    expect(cancelTranslation).toHaveBeenCalledWith(handle.requestId);
  });

  it('取消命令本身失败不会淹没原始结果', async () => {
    cancelTranslation.mockRejectedValueOnce(new Error('ipc gone'));
    respondWith([delta('ok')]);
    const handle = startTranslation(PARAMS, () => {});
    handle.cancel();
    await expect(handle.result).resolves.toBe('ok');
  });

  it('每次请求的 requestId 都不同', async () => {
    respondWith([delta('a')]);
    const first = startTranslation(PARAMS, () => {});
    const second = startTranslation(PARAMS, () => {});
    expect(first.requestId).not.toBe(second.requestId);
    await Promise.all([first.result, second.result]);
  });
});
