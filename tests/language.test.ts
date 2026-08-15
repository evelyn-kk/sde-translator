import { describe, expect, it } from 'vitest';
import { detectLang, otherLang } from '../src/services/language';

describe('detectLang', () => {
  it('识别纯中文与纯英文', () => {
    expect(detectLang('幂等的重试策略')).toBe('zh');
    expect(detectLang('idempotent retry policy')).toBe('en');
  });

  it('空文本回退到英文', () => {
    expect(detectLang('')).toBe('en');
    expect(detectLang('   \n ')).toBe('en');
  });

  it('中文为主、夹杂英文术语时判为中文', () => {
    expect(detectLang('这个 handler 有 race condition')).toBe('zh');
    expect(detectLang('先跑 CI，再 merge 到 main 分支')).toBe('zh');
  });

  it('英文为主、夹杂少量中文术语时判为英文', () => {
    expect(detectLang('Fix the retry policy in the gateway service 网关')).toBe('en');
    expect(detectLang('The 幂等性 requirement is not satisfied here')).toBe('en');
    expect(detectLang('Add 网关 support')).toBe('en');
  });

  it('代码块不参与判断', () => {
    // 英文标识符全在代码里，正文是中文。
    const text = '修复下面这个函数：\n```ts\nfunction resolveRetryBackoffStrategy() {}\n```';
    expect(detectLang(text)).toBe('zh');
  });

  it('行内代码与路径不参与判断', () => {
    expect(detectLang('把 `maxRetryAttempts` 调大')).toBe('zh');
    expect(detectLang('看 src/services/providers/index.ts 里的实现')).toBe('zh');
    expect(detectLang('See the retry logic in src/services/providers/index.ts')).toBe('en');
  });

  it('URL 不参与判断', () => {
    expect(detectLang('文档见 https://example.com/very/long/english/path 这里')).toBe('zh');
  });

  it('中文标点也计入中文', () => {
    expect(detectLang('，。？')).toBe('zh');
  });

  it('otherLang 互换', () => {
    expect(otherLang('zh')).toBe('en');
    expect(otherLang('en')).toBe('zh');
  });
});
