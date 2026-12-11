// 注音開頭工具：願望線索為「每個字的第一個注音符號」，例如 拉拉熊 → ㄌㄌㄒ。
// 與 server/game/validate.ts 的伺服器規則一致。

const SYMBOL = /^[ㄅ-ㄩ]$/u;
const TONES_AND_SPACES = /[\sˉˊˇˋ˙、,，]/gu;
const HAN = /^[㐀-䶿一-鿿豈-﫿]$/u;

export const MAX_ZHUYIN_SYMBOLS = 20;

export interface ParsedZhuyin {
  symbols: string[];
  invalid: string[];
}

/** 接受「ㄌㄌㄒ」「ㄌ ㄌ ㄒ」「ㄌˉㄌㄒˊ」等寫法，拆成每字一個注音符號。 */
export function parseZhuyinInitials(input: string): ParsedZhuyin {
  const symbols: string[] = [];
  const invalid: string[] = [];
  for (const char of input.replace(TONES_AND_SPACES, '')) {
    if (SYMBOL.test(char)) symbols.push(char);
    else invalid.push(char);
  }
  return { symbols, invalid };
}

/** 禮物名稱中的中文字數；名稱全為中文時，注音開頭數量必須相同。 */
export function hanCount(text: string) {
  return [...text.trim()].filter(c => HAN.test(c)).length;
}

export function isAllHan(text: string) {
  const chars = [...text.trim()];
  return chars.length > 0 && chars.every(c => HAN.test(c));
}

export type ZhuyinCheck =
  | { ok: true; message: string }
  | { ok: false; message: string };

export function checkZhuyinClue(answer: string, input: string): ZhuyinCheck | null {
  if (!input.trim()) return null;
  const { symbols, invalid } = parseZhuyinInitials(input);
  if (invalid.length) return { ok: false, message: `只能輸入注音符號，請移除：${[...new Set(invalid)].join(' ')}` };
  if (symbols.length > MAX_ZHUYIN_SYMBOLS) return { ok: false, message: `最多 ${MAX_ZHUYIN_SYMBOLS} 個字。` };
  const count = hanCount(answer);
  if (isAllHan(answer) && count !== symbols.length) return { ok: false, message: `「${answer.trim()}」有 ${count} 個字，注音開頭有 ${symbols.length} 個，請一字一個。` };
  return { ok: true, message: `送禮者會看到：${symbols.join(' ')}（${symbols.length} 個字）` };
}
