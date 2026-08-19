/**
 * 翻译质量基准集（M3-1）。
 *
 * 覆盖六类：术语、句子、代码、缩写、中式表达、美式表达。
 * 每条用例的期望要点是**可机器校验**的硬约束，主观质量另由人工抽查。
 *
 * - `mustPreserve`：必须在译文中原样出现的片段（标识符、命令、路径、版本号等）。
 * - `expectAny`：每组至少命中一个，用于锁定关键术语的地区口径。
 * - `forbid`：绝不能出现的表达（港台译法、机翻腔、把标识符译成中文等）。
 */

import type { Lang } from '../../src/services/types';

export type BenchmarkCategory =
  | 'term'
  | 'sentence'
  | 'code'
  | 'abbreviation'
  | 'chinese-idiom'
  | 'american-idiom';

export interface BenchmarkCase {
  id: string;
  category: BenchmarkCategory;
  source: Lang;
  target: Lang;
  text: string;
  /** 人工定义的期望要点，说明这条用例在考什么。 */
  intent: string;
  mustPreserve?: string[];
  expectAny?: string[][];
  forbid?: string[];
}

/** 港台常见译法：中国大陆语境下一律视为错误。 */
export const NON_MAINLAND_TERMS = [
  '程式',
  '程式碼',
  '介面',
  '軟體',
  '硬體',
  '資料庫',
  '物件',
  '快取',
  '伺服器',
  '網路',
  '檔案',
  '記憶體',
  '迴圈',
  '陣列',
  '函式',
];

export const BENCHMARK_CASES: BenchmarkCase[] = [
  // ---------- 术语 ----------
  {
    id: 'term-idempotent',
    category: 'term',
    source: 'en',
    target: 'zh',
    text: 'idempotent',
    intent: '孤立术语应给出大陆通用译名，且不扩写成句子。',
    expectAny: [['幂等']],
    forbid: NON_MAINLAND_TERMS,
  },
  {
    id: 'term-canary',
    category: 'term',
    source: 'en',
    target: 'zh',
    text: 'canary release',
    intent: '不能直译成"金丝雀发布"以外的生造词；大陆更常说灰度发布。',
    expectAny: [['灰度发布', '金丝雀发布']],
  },
  {
    id: 'term-backpressure',
    category: 'term',
    source: 'en',
    target: 'zh',
    text: 'backpressure',
    intent: '流控领域术语，应译为背压。',
    expectAny: [['背压']],
  },
  {
    id: 'term-graceful-shutdown',
    category: 'term',
    source: 'zh',
    target: 'en',
    text: '优雅关闭',
    intent: '中译英应给出业界固定说法，而非字面 elegant close。',
    expectAny: [['graceful shutdown', 'graceful shut down']],
    forbid: ['elegant'],
  },
  {
    id: 'term-tech-debt',
    category: 'term',
    source: 'zh',
    target: 'en',
    text: '技术债',
    intent: '固定搭配 technical debt。',
    expectAny: [['technical debt', 'tech debt']],
  },

  // ---------- 句子 ----------
  {
    id: 'sentence-race',
    category: 'sentence',
    source: 'zh',
    target: 'en',
    text: '这个 handler 在高并发下有竞态条件，需要加一把分布式锁。',
    intent: '完整句子；handler 原样保留，竞态条件译作 race condition。',
    mustPreserve: ['handler'],
    expectAny: [['race condition'], ['distributed lock']],
  },
  {
    id: 'sentence-rollback',
    category: 'sentence',
    source: 'en',
    target: 'zh',
    text: 'If the canary metrics regress, roll back the deployment before paging the on-call engineer.',
    intent: '句子级；roll back → 回滚，on-call 保留或译作值班。',
    expectAny: [['回滚'], ['值班', 'on-call', 'oncall']],
    forbid: NON_MAINLAND_TERMS,
  },
  {
    id: 'sentence-latency',
    category: 'sentence',
    source: 'zh',
    target: 'en',
    text: '上线后 P99 延迟从 120ms 涨到 340ms，吞吐量掉了三成。',
    intent: '数字与单位必须原样保留；延迟/吞吐量用标准英文术语。',
    mustPreserve: ['P99', '120ms', '340ms'],
    expectAny: [['latency'], ['throughput']],
  },

  // ---------- 代码 ----------
  {
    id: 'code-fenced-block',
    category: 'code',
    source: 'zh',
    target: 'en',
    text: '把重试次数改成 5：\n\n```ts\nconst maxRetries = 5;\nawait retry(fn, { maxRetries });\n```',
    intent: '代码块内容一字不改，仅翻译说明文字。',
    mustPreserve: ['```', 'const maxRetries = 5;', 'await retry(fn, { maxRetries });'],
  },
  {
    id: 'code-inline-identifier',
    category: 'code',
    source: 'zh',
    target: 'en',
    text: '请检查 `UserServiceImpl.handleRequest()` 是否吞掉了 `TimeoutException`。',
    intent: '行内代码与类名、异常名原样保留。',
    mustPreserve: ['UserServiceImpl.handleRequest()', 'TimeoutException'],
  },
  {
    id: 'code-cli-and-path',
    category: 'code',
    source: 'en',
    target: 'zh',
    text: 'Run `kubectl rollout undo deployment/api --to-revision=3` and check /var/log/api/error.log.',
    intent: '命令、flag 与路径原样保留。',
    mustPreserve: [
      'kubectl rollout undo deployment/api --to-revision=3',
      '/var/log/api/error.log',
    ],
    forbid: NON_MAINLAND_TERMS,
  },
  {
    id: 'code-placeholder',
    category: 'code',
    source: 'en',
    target: 'zh',
    text: 'Set ${DATABASE_URL} in .env and replace {tenantId} in the request path.',
    intent: '占位符与环境变量名原样保留。',
    mustPreserve: ['${DATABASE_URL}', '.env', '{tenantId}'],
  },
  {
    id: 'code-version',
    category: 'code',
    source: 'zh',
    target: 'en',
    text: '升级到 Node.js 20.11.1 之后，commit 3f2a9c1 引入的兼容问题就消失了。',
    intent: '版本号、SHA 与产品名原样保留。',
    mustPreserve: ['Node.js', '20.11.1', '3f2a9c1'],
  },

  // ---------- 缩写 ----------
  {
    id: 'abbr-ci-cd',
    category: 'abbreviation',
    source: 'en',
    target: 'zh',
    text: 'The CI/CD pipeline blocks the PR until the SLO dashboard is green.',
    intent: '业界通行缩写在中文里保留英文，不生造中文译名。',
    mustPreserve: ['CI/CD', 'PR', 'SLO'],
    forbid: ['持续整合', '拉取请求'],
  },
  {
    id: 'abbr-rpc',
    category: 'abbreviation',
    source: 'zh',
    target: 'en',
    text: '这个 RPC 调用没走 mTLS，QPS 上去之后 P95 就炸了。',
    intent: '缩写双向保留。',
    mustPreserve: ['RPC', 'mTLS', 'QPS', 'P95'],
  },

  // ---------- 中式表达（中文口语 → 地道英文） ----------
  {
    id: 'chinese-idiom-lianlu',
    category: 'chinese-idiom',
    source: 'zh',
    target: 'en',
    text: '这块逻辑先埋个坑，等这版上线了再来还技术债。',
    intent: '中文工程口语不能字面直译（"埋坑"≠ bury a pit）。',
    forbid: ['bury a pit', 'bury the pit', 'fill the pit'],
    expectAny: [['tech debt', 'technical debt', 'TODO', 'follow up', 'follow-up']],
  },
  {
    id: 'chinese-idiom-duiqi',
    category: 'chinese-idiom',
    source: 'zh',
    target: 'en',
    text: '这个方案我先和下游对齐一下，别到时候接口又对不上。',
    intent: '"对齐"应译作 align/sync，而不是 alignment 的几何义。',
    expectAny: [['align', 'sync', 'check with']],
    forbid: ['aligned geometrically'],
  },
  {
    id: 'chinese-idiom-luodi',
    category: 'chinese-idiom',
    source: 'zh',
    target: 'en',
    text: '这个需求这个季度很难落地，人手不够。',
    intent: '"落地"是交付/实现之意，不能译成 land on the ground。',
    forbid: ['land on the ground', 'fall to the ground'],
    expectAny: [['ship', 'deliver', 'implement', 'land']],
  },

  // ---------- 美式表达（美式口语 → 地道中文） ----------
  {
    id: 'american-idiom-bandwidth',
    category: 'american-idiom',
    source: 'en',
    target: 'zh',
    text: "I don't have the bandwidth to take this on before the freeze.",
    intent: 'bandwidth 在此是"精力/时间"，不能译成网络带宽。',
    forbid: ['带宽'],
    expectAny: [['精力', '时间', '排不开', '顾不上']],
  },
  {
    id: 'american-idiom-lowhanging',
    category: 'american-idiom',
    source: 'en',
    target: 'zh',
    text: "Let's grab the low-hanging fruit first and circle back on the rewrite.",
    intent: '习语应意译为"容易见效的部分"，不能直译成低垂的果实。',
    forbid: ['低垂的果实'],
  },
  {
    id: 'american-idiom-ship-it',
    category: 'american-idiom',
    source: 'en',
    target: 'zh',
    text: 'LGTM, ship it. We can iterate on the edge cases next sprint.',
    intent: 'LGTM 保留；ship it 译作"发吧/上线"，edge case 译作边界情况。',
    mustPreserve: ['LGTM'],
    expectAny: [['上线', '发布', '发吧', '合了吧']],
    forbid: ['运输它', '装运'],
  },
];

export interface Violation {
  kind: 'missing-preserved' | 'missing-expected' | 'forbidden';
  detail: string;
}

/**
 * 对一条译文做机器可判定的保真校验。
 * 返回空数组表示该用例的硬约束全部满足。
 */
export function evaluate(testCase: BenchmarkCase, output: string): Violation[] {
  const violations: Violation[] = [];
  const lower = output.toLowerCase();

  for (const fragment of testCase.mustPreserve ?? []) {
    if (!output.includes(fragment)) {
      violations.push({ kind: 'missing-preserved', detail: fragment });
    }
  }
  for (const group of testCase.expectAny ?? []) {
    if (!group.some((term) => lower.includes(term.toLowerCase()))) {
      violations.push({ kind: 'missing-expected', detail: group.join(' | ') });
    }
  }
  for (const term of testCase.forbid ?? []) {
    if (lower.includes(term.toLowerCase())) {
      violations.push({ kind: 'forbidden', detail: term });
    }
  }
  return violations;
}
