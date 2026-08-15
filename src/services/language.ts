import type { Lang } from './types';

/**
 * 中英语言判断。
 *
 * 用于「自动」翻译方向：判断用户当前输入的是哪种语言，另一侧即为目标语言。
 * 混合文本在 SDE 场景中非常常见（"这个 handler 有 race condition"），
 * 因此不能只看「是否含中文」，而要看中文承载的信息占比。
 */

// 中日韩统一表意文字 + 扩展 A + 兼容表意文字 + 中文标点 + 全角字符。
// 表意空格 U+3000 不计入：它是空白，不是语言信号。
const CJK = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3001-\u303F\uFF01-\uFFEF]/g;
const LATIN_LETTER = /[A-Za-z]/g;

/** 代码不参与语言判断：` ``` ` 围栏、行内 `code`、URL 与路径。 */
function stripCode(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[\w.-]+\/[\w./-]+/g, ' ');
}

/**
 * 中文虚词与高频语法字。
 *
 * SDE 场景里中英混写极其常见（"这个 handler 有 race condition"），
 * 单纯比字符数会误判：英文术语的字母数往往远超作为句子骨架的中文。
 * 出现虚词说明句子的语法框架是中文，这比字符占比可靠得多。
 */
const CJK_FUNCTION_WORDS = new Set(
  '的了在是这那有和与把被给让使不也就都还没我你他她它们个中要会能可以对从向为吗呢啊而但如果因为所以需要应该怎么什么哪里现在已经到过着吧才再又很太更最每些'.split(
    '',
  ),
);

function count(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

function hasChineseGrammar(text: string): boolean {
  for (const char of text) {
    if (CJK_FUNCTION_WORDS.has(char)) return true;
  }
  return false;
}

/**
 * 判断文本主体语言。空文本或无法判断时返回 `en`（英文键盘输入更常见）。
 *
 * 判定顺序：
 * 1. 无中文字符 → 英文；无英文字母 → 中文；
 * 2. 含中文虚词且中文不止一个字 → 中文（中文句子夹英文术语）；
 * 3. 其余按字符占比，一个汉字按 3 个字母计（英文句子夹中文术语会落到这里）。
 */
export function detectLang(text: string): Lang {
  const body = stripCode(text);
  const cjk = count(body, CJK);
  if (cjk === 0) return 'en';
  const latin = count(body, LATIN_LETTER);
  if (latin === 0) return 'zh';
  if (cjk >= 2 && hasChineseGrammar(body)) return 'zh';
  return cjk * 3 >= latin ? 'zh' : 'en';
}

export function otherLang(lang: Lang): Lang {
  return lang === 'zh' ? 'en' : 'zh';
}

export const LANG_LABEL: Record<Lang, string> = { zh: '中文', en: 'English' };
