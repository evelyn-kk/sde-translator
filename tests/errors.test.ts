import { describe, expect, it } from 'vitest';
import { actionFor, createError, isCanceled, normalizeError } from '../src/services/errors';

describe('normalizeError', () => {
  it('保留原生层返回的结构化错误', () => {
    const error = normalizeError({
      code: 'rate_limit',
      message: '触发限流，请稍后重试。',
      detail: 'rpm exceeded',
      status: 429,
    });
    expect(error).toEqual({
      code: 'rate_limit',
      message: '触发限流，请稍后重试。',
      detail: 'rpm exceeded',
      status: 429,
    });
  });

  it('未知错误码归入 internal', () => {
    expect(normalizeError({ code: 'teapot', message: 'x' }).code).toBe('internal');
  });

  it('message 为空时回退到默认文案', () => {
    const error = normalizeError({ code: 'auth', message: '   ' });
    expect(error.message).toBe('鉴权失败。');
  });

  it('Error 实例转成 internal 并保留原始信息', () => {
    const error = normalizeError(new Error('ipc closed'));
    expect(error.code).toBe('internal');
    expect(error.detail).toBe('ipc closed');
  });

  it('字符串与 undefined 都能安全归一化', () => {
    expect(normalizeError('boom').detail).toBe('boom');
    expect(normalizeError(undefined).code).toBe('internal');
    expect(normalizeError(null).message).toBeTruthy();
  });

  it('每个错误码都有可展示文案', () => {
    const error = createError('model_unavailable');
    expect(error.message).toBeTruthy();
  });
});

describe('actionFor', () => {
  it('缺少 Key 时给出配置指引', () => {
    expect(actionFor(createError('missing_key'))).toContain('设置');
  });

  it('用户取消不给建议', () => {
    expect(actionFor(createError('canceled'))).toBeNull();
  });
});

describe('isCanceled', () => {
  it('只对取消返回 true', () => {
    expect(isCanceled(createError('canceled'))).toBe(true);
    expect(isCanceled(createError('network'))).toBe(false);
  });
});
