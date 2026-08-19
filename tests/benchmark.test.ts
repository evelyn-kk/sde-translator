import { describe, expect, it } from 'vitest';
import {
  BENCHMARK_CASES,
  evaluate,
  NON_MAINLAND_TERMS,
  type BenchmarkCategory,
} from './fixtures/benchmark';

const REQUIRED: BenchmarkCategory[] = [
  'term',
  'sentence',
  'code',
  'abbreviation',
  'chinese-idiom',
  'american-idiom',
];

describe('基准集结构', () => {
  it('覆盖计划要求的六类', () => {
    const covered = new Set(BENCHMARK_CASES.map((c) => c.category));
    for (const category of REQUIRED) {
      expect(covered.has(category), `缺少分类 ${category}`).toBe(true);
    }
  });

  it('用例 id 唯一', () => {
    const ids = BENCHMARK_CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('每条用例都写明考点，并至少有一条可判定的硬约束', () => {
    for (const testCase of BENCHMARK_CASES) {
      expect(testCase.intent.length, testCase.id).toBeGreaterThan(0);
      const constraints =
        (testCase.mustPreserve?.length ?? 0) +
        (testCase.expectAny?.length ?? 0) +
        (testCase.forbid?.length ?? 0);
      expect(constraints, `${testCase.id} 没有可校验的期望要点`).toBeGreaterThan(0);
    }
  });

  it('中英两个方向都有用例', () => {
    expect(BENCHMARK_CASES.some((c) => c.source === 'zh')).toBe(true);
    expect(BENCHMARK_CASES.some((c) => c.source === 'en')).toBe(true);
  });

  it('mustPreserve 的片段确实出现在原文里', () => {
    for (const testCase of BENCHMARK_CASES) {
      for (const fragment of testCase.mustPreserve ?? []) {
        expect(testCase.text, `${testCase.id}: ${fragment}`).toContain(fragment);
      }
    }
  });
});

describe('evaluate', () => {
  const codeCase = BENCHMARK_CASES.find((c) => c.id === 'code-inline-identifier')!;

  it('译文保留全部标识符时无违规', () => {
    const output = '请检查 `UserServiceImpl.handleRequest()` 是否吞掉了 `TimeoutException`。';
    expect(evaluate(codeCase, output)).toEqual([]);
  });

  it('标识符被译成中文时报 missing-preserved', () => {
    const output = '请检查用户服务实现的处理请求方法是否吞掉了超时异常。';
    const violations = evaluate(codeCase, output);
    expect(violations.map((v) => v.kind)).toEqual(['missing-preserved', 'missing-preserved']);
  });

  it('缺少期望术语时报 missing-expected', () => {
    const term = BENCHMARK_CASES.find((c) => c.id === 'term-idempotent')!;
    expect(evaluate(term, '等幂').map((v) => v.kind)).toEqual(['missing-expected']);
    expect(evaluate(term, '幂等')).toEqual([]);
  });

  it('出现港台译法时报 forbidden', () => {
    const term = BENCHMARK_CASES.find((c) => c.id === 'term-idempotent')!;
    const violations = evaluate(term, '幂等（適用於資料庫）');
    expect(violations.some((v) => v.kind === 'forbidden' && v.detail === '資料庫')).toBe(true);
  });

  it('禁用词大小写不敏感', () => {
    const bandwidth = BENCHMARK_CASES.find((c) => c.id === 'american-idiom-bandwidth')!;
    expect(evaluate(bandwidth, '我这周没带宽做这个').some((v) => v.kind === 'forbidden')).toBe(
      true,
    );
  });

  it('港台词表覆盖常见误译', () => {
    expect(NON_MAINLAND_TERMS).toContain('程式');
    expect(NON_MAINLAND_TERMS).toContain('資料庫');
  });
});
