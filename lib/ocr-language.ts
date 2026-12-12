// Numeric columns in Indic and Hebrew documents benefit from an English
// recognizer alongside the selected script. Load only the required resources.
export function modelFor(code: string, bilingual = false) {
  if (code === 'heb' || code === 'hin') return 'eng+' + code;
  return bilingual && code !== 'eng' ? code + '+eng' : code;
}

// The packaged Italian model asks for an optional external user dictionary.
// Clear its suffix at initialization since the app supplies no custom dictionary.
export function modelConfig(code: string) {
  return code === 'ita' ? 'user_words_suffix ' : '';
}

const compact = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const rtl = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
export function isRTL(text: string) {
  return rtl.test(text);
}

// Input is ordered by physical x coordinate, not linguistic reading order.
// Keep the original column order and reverse RTL runs only inside a cell.
export function joinCell(left: string, right: string, gap = 0, height = 1) {
  if (!left || !right) return left || right;
  if (rtl.test(right) && rtl.test(left)) return right + ' ' + left;
  const tight =
    compact.test(left.slice(-1)) &&
    compact.test(right[0]) &&
    gap < height * (/\p{Script=Thai}/u.test(right[0]) ? 0.65 : 0.42);
  return left + (tight ? '' : ' ') + right;
}

export function lineText(
  words: { text: string; bbox: { x0: number; x1: number; y0: number; y1: number } }[],
) {
  return words.reduce((line, word, index) => {
    const box = word.bbox;
    const gap = index ? box.x0 - words[index - 1].bbox.x1 : 0;
    return joinCell(line, word.text.trim(), gap, box.y1 - box.y0);
  }, '');
}
