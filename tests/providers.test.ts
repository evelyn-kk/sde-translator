import { describe, expect, it } from 'vitest';
import {
  PROVIDERS,
  getProvider,
  resolveModel,
  resolveProvider,
} from '../src/services/providers';
import type { TranslationInput } from '../src/services/types';

const INPUT: TranslationInput = {
  text: '把 `retryBackoff` 调大一点',
  source: 'zh',
  target: 'en',
  model: '',
  stream: true,
};

describe('Provider 注册表', () => {
  it('注册了计划要求的三家', () => {
    expect(PROVIDERS.map((p) => p.id).sort()).toEqual(['deepseek', 'gemini', 'kimi']);
  });

  it('每家都有默认模型且在自己的模型清单里', () => {
    for (const provider of PROVIDERS) {
      expect(provider.models.length).toBeGreaterThan(0);
      expect(provider.models.some((m) => m.id === provider.defaultModel)).toBe(true);
    }
  });

  it('模型 id 在同一 Provider 内不重复', () => {
    for (const provider of PROVIDERS) {
      const ids = provider.models.map((m) => m.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('未知 Provider 回退到第一个而不是崩溃', () => {
    expect(getProvider('openai')).toBeUndefined();
    expect(resolveProvider('openai').id).toBe(PROVIDERS[0]!.id);
    expect(resolveProvider(undefined).id).toBe(PROVIDERS[0]!.id);
  });

  it('未知模型回退到该 Provider 的默认模型', () => {
    const kimi = resolveProvider('kimi');
    expect(resolveModel(kimi, 'gpt-4')).toBe(kimi.defaultModel);
    expect(resolveModel(kimi, undefined)).toBe(kimi.defaultModel);
    expect(resolveModel(kimi, kimi.models[1]!.id)).toBe(kimi.models[1]!.id);
  });

  it('所有请求都指向 https 且不携带任何鉴权字段', () => {
    for (const provider of PROVIDERS) {
      const request = provider.buildRequest({ ...INPUT, model: provider.defaultModel });
      expect(request.url.startsWith('https://')).toBe(true);
      const serialized = JSON.stringify(request);
      expect(serialized.toLowerCase()).not.toContain('authorization');
      expect(serialized).not.toContain('api_key');
      expect(serialized).not.toContain('apiKey');
    }
  });
});

describe('OpenAI 兼容适配器（Kimi / DeepSeek）', () => {
  for (const id of ['kimi', 'deepseek'] as const) {
    describe(id, () => {
      const provider = resolveProvider(id);

      it('构造 chat/completions 请求，含系统与用户消息', () => {
        const request = provider.buildRequest({ ...INPUT, model: provider.defaultModel });
        expect(request.url).toMatch(/\/chat\/completions$/);
        const body = request.body as {
          model: string;
          stream: boolean;
          messages: Array<{ role: string; content: string }>;
        };
        expect(body.model).toBe(provider.defaultModel);
        expect(body.stream).toBe(true);
        expect(body.messages.map((m) => m.role)).toEqual(['system', 'user']);
        expect(body.messages[1]!.content).toContain(INPUT.text);
      });

      it('stream=false 时请求体同步关闭流式', () => {
        const request = provider.buildRequest({
          ...INPUT,
          model: provider.defaultModel,
          stream: false,
        });
        expect(request.stream).toBe(false);
        expect((request.body as { stream: boolean }).stream).toBe(false);
      });

      it('解析流式增量', () => {
        const payload = JSON.stringify({ choices: [{ delta: { content: 'Bump ' } }] });
        expect(provider.parseStreamPayload(payload)).toBe('Bump ');
      });

      it('忽略推理模型的 reasoning_content', () => {
        const payload = JSON.stringify({
          choices: [{ delta: { reasoning_content: '让我想想…', content: null } }],
        });
        expect(provider.parseStreamPayload(payload)).toBe('');
      });

      it('忽略无 content 的心跳块与非 JSON 噪声', () => {
        expect(provider.parseStreamPayload(JSON.stringify({ choices: [{ delta: {} }] }))).toBe('');
        expect(provider.parseStreamPayload('ping')).toBe('');
        expect(provider.parseStreamPayload('')).toBe('');
      });

      it('解析非流式完整响应', () => {
        const payload = JSON.stringify({ choices: [{ message: { content: 'Increase it.' } }] });
        expect(provider.parseCompletePayload(payload)).toBe('Increase it.');
      });
    });
  }
});

describe('Gemini 适配器', () => {
  const gemini = resolveProvider('gemini');

  it('流式使用 streamGenerateContent 与 alt=sse', () => {
    const request = gemini.buildRequest({ ...INPUT, model: 'gemini-2.5-flash' });
    expect(request.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse',
    );
  });

  it('非流式使用 generateContent', () => {
    const request = gemini.buildRequest({
      ...INPUT,
      model: 'gemini-2.5-pro',
      stream: false,
    });
    expect(request.url).toMatch(/:generateContent$/);
  });

  it('系统提示走 systemInstruction，正文走 contents', () => {
    const body = gemini.buildRequest({ ...INPUT, model: 'gemini-2.5-flash' }).body as {
      systemInstruction: { parts: Array<{ text: string }> };
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
    };
    expect(body.systemInstruction.parts[0]!.text).toContain('保真规则');
    expect(body.contents[0]!.parts[0]!.text).toContain(INPUT.text);
  });

  it('flash 系列关闭思考预算，pro 不设置', () => {
    const flash = gemini.buildRequest({ ...INPUT, model: 'gemini-2.5-flash' }).body as {
      generationConfig: Record<string, unknown>;
    };
    expect(flash.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });

    const pro = gemini.buildRequest({ ...INPUT, model: 'gemini-2.5-pro' }).body as {
      generationConfig: Record<string, unknown>;
    };
    expect(pro.generationConfig.thinkingConfig).toBeUndefined();
  });

  it('解析增量并拼接多个 part', () => {
    const payload = JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'Bump ' }, { text: 'the retry backoff.' }] } }],
    });
    expect(gemini.parseStreamPayload(payload)).toBe('Bump the retry backoff.');
  });

  it('丢弃 thought 分片', () => {
    const payload = JSON.stringify({
      candidates: [
        { content: { parts: [{ text: '思考中…', thought: true }, { text: 'Result' }] } },
      ],
    });
    expect(gemini.parseStreamPayload(payload)).toBe('Result');
  });

  it('无候选结果或非 JSON 时返回空串', () => {
    expect(gemini.parseStreamPayload(JSON.stringify({ candidates: [] }))).toBe('');
    expect(gemini.parseStreamPayload('not json')).toBe('');
  });

  it('模型名会被 URL 编码', () => {
    const request = gemini.buildRequest({ ...INPUT, model: 'a/b' });
    expect(request.url).toContain('a%2Fb');
  });
});
