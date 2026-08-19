/**
 * 真实 Provider 的翻译质量回归（M3-1 / M3-5）。
 *
 * 默认跳过。要运行需在环境变量里提供 Key，例如：
 *
 *   DEEPSEEK_API_KEY=sk-xxx npx vitest run tests/benchmark.live.test.ts
 *   KIMI_API_KEY=sk-xxx GEMINI_API_KEY=xxx npx vitest run tests/benchmark.live.test.ts
 *
 * 这里直接走 HTTP（不经过 Tauri），复用生产环境同一套 Provider 适配器与提示词，
 * 因此校验的就是用户实际会拿到的译文。Key 只从环境变量读取，不会写入仓库。
 */

import { describe, expect, it } from 'vitest';
import { resolveProvider } from '../src/services/providers';
import { sanitizeOutput } from '../src/services/translator';
import type { TranslationProvider } from '../src/services/types';
import { BENCHMARK_CASES, evaluate, type BenchmarkCase } from './fixtures/benchmark';

const ENV_KEYS: Record<string, string> = {
  deepseek: 'DEEPSEEK_API_KEY',
  kimi: 'KIMI_API_KEY',
  gemini: 'GEMINI_API_KEY',
};

function authHeaders(providerId: string, key: string): Record<string, string> {
  return providerId === 'gemini'
    ? { 'x-goog-api-key': key }
    : { Authorization: `Bearer ${key}` };
}

async function translateOnce(
  provider: TranslationProvider,
  key: string,
  testCase: BenchmarkCase,
): Promise<string> {
  // 基准跑非流式：只关心最终译文，少一层 SSE 解析噪声。
  const request = provider.buildRequest({
    text: testCase.text,
    source: testCase.source,
    target: testCase.target,
    model: provider.defaultModel,
    stream: false,
  });

  const response = await fetch(request.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders(provider.id, key) },
    body: JSON.stringify(request.body),
  });

  if (!response.ok) {
    throw new Error(`${provider.id} ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
  const raw = provider.parseCompletePayload(await response.text());
  return sanitizeOutput(raw, testCase.text);
}

for (const [providerId, envKey] of Object.entries(ENV_KEYS)) {
  const key = process.env[envKey];

  describe.skipIf(!key)(`${providerId} 翻译质量基准`, () => {
    const provider = resolveProvider(providerId);

    for (const testCase of BENCHMARK_CASES) {
      it(`${testCase.id}（${testCase.intent}）`, { timeout: 120_000 }, async () => {
          const output = await translateOnce(provider, key!, testCase);
          expect(output.length, '译文不应为空').toBeGreaterThan(0);

          const violations = evaluate(testCase, output);
          expect(
            violations,
            `原文：${testCase.text}\n译文：${output}\n违规：${violations
              .map((v) => `${v.kind}(${v.detail})`)
              .join('、')}`,
          ).toEqual([]);
      });
    }
  });
}
