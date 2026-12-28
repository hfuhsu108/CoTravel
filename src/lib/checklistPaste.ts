// 行首的清單記號：項目符號、勾選框、編號。編號後要有空白才算，「7.5 折」不能變成「5 折」
const MARK = /^\s*(?:[-*]\s+|[•‧・]\s*|\[[ xX]?\]\s*|[☐☑☒✓✔]\s*|\d+(?:[.)]\s+|、\s*))+/

// 貼上的多行文字拆成一行一項：去掉行首記號、略過空行。
// 第一行接在該列原有的字後面，原有的字不是貼上的內容，所以列上已有字時第一行不去記號。
export function splitPastedLines(value: string, rowWasEmpty: boolean): string[] {
  return value
    .split(/\r?\n/)
    .map((line, i) => (i === 0 && !rowWasEmpty ? line : line.replace(MARK, '')).trim())
    .filter(Boolean)
}
