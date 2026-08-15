import { describe, expect, it } from 'vitest';
import {
  buildSystemPrompt,
  buildUserPrompt,
  maxOutputTokens,
  TRANSLATION_TEMPERATURE,
} from '../src/services/prompts/sde';

describe('buildSystemPrompt', () => {
  it('译入中文时锁定中国大陆用法并排除港台译法', () => {
    const prompt = buildSystemPrompt('en', 'zh');
    expect(prompt).toContain('中国大陆');
    for (const taiwanTerm of ['程式', '介面', '軟體', '資料庫', '快取', '伺服器']) {
      expect(prompt).toContain(taiwanTerm);
    }
  });

  it('译入英文时锁定美式技术表达', () => {
    const prompt = buildSystemPrompt('zh', 'en');
    expect(prompt).toContain('American');
    expect(prompt).toMatch(/U\.S\./);
  });

  it('两个方向都包含完整的保真规则清单', () => {
    for (const prompt of [buildSystemPrompt('zh', 'en'), buildSystemPrompt('en', 'zh')]) {
      expect(prompt).toContain('保真规则');
      expect(prompt).toContain('代码块');
      expect(prompt).toContain('标识符');
      expect(prompt).toContain('文件名');
      expect(prompt).toContain('版本号');
      expect(prompt).toContain('占位符');
      expect(prompt).toContain('Markdown');
    }
  });

  it('明确要求只输出译文', () => {
    const prompt = buildSystemPrompt('zh', 'en');
    expect(prompt).toContain('只输出译文');
    expect(prompt).toContain('禁止');
  });

  it('包含术语对照表以统一口径', () => {
    const prompt = buildSystemPrompt('en', 'zh');
    expect(prompt).toContain('幂等');
    expect(prompt).toContain('灰度发布');
    expect(prompt).toContain('竞态条件');
  });

  it('孤立术语不应被扩写成句子', () => {
    expect(buildSystemPrompt('en', 'zh')).toContain('不要扩写成句子');
  });
});

describe('buildUserPrompt', () => {
  it('原文原样嵌入，不做任何改写', () => {
    const text = '把 `maxRetries` 从 3 调到 5\n\n```ts\nconst x = 1;\n```';
    const prompt = buildUserPrompt({ text, target: 'en' });
    expect(prompt).toContain(text);
  });

  it('声明目标语言', () => {
    expect(buildUserPrompt({ text: 'hi', target: 'zh' })).toContain('中文');
    expect(buildUserPrompt({ text: '你好', target: 'en' })).toContain('英文');
  });
});

describe('生成参数', () => {
  it('温度足够低以保证翻译稳定', () => {
    expect(TRANSLATION_TEMPERATURE).toBeLessThanOrEqual(0.3);
  });

  it('输出上限随文本长度增长且有上下界', () => {
    expect(maxOutputTokens('短')).toBe(512);
    expect(maxOutputTokens('x'.repeat(1000))).toBe(2500);
    expect(maxOutputTokens('x'.repeat(100000))).toBe(8192);
  });
});
