// Script detection can distinguish writing systems. It cannot distinguish
// Spanish from English or Ukrainian from Russian without a language hint.
const scripts: Record<string, string> = {
  Arabic: 'ara',
  Hebrew: 'heb',
  Devanagari: 'hin',
  Thai: 'tha',
  Greek: 'ell',
  Korean: 'kor',
  Hangul: 'kor',
  Hiragana: 'jpn',
  Katakana: 'jpn',
  Japanese: 'jpn',
};
const nonLatin = new Set([...Object.values(scripts), 'chi_sim', 'chi_tra', 'rus', 'ukr']);
export function chooseModel(script: string | null, hint: string) {
  if (script === 'Han' || script === 'Chinese') return ['jpn', 'chi_tra'].includes(hint) ? hint : 'chi_sim';
  if (script === 'Cyrillic') return hint === 'ukr' ? 'ukr' : 'rus';
  if (script === 'Latin') return nonLatin.has(hint) ? 'eng' : hint;
  return (script && Object.hasOwn(scripts, script) && scripts[script]) || hint;
}

export function correction(degrees: number | null, confidence: number | null, confirmed = false) {
  return degrees && [90, 180, 270].includes(degrees) && (confidence ?? 0) >= (confirmed ? 0.22 : 1.35)
    ? degrees
    : 0;
}

export function turn(canvas: HTMLCanvasElement, degrees: number) {
  const output = document.createElement('canvas');
  output.width = degrees % 180 ? canvas.height : canvas.width;
  output.height = degrees % 180 ? canvas.width : canvas.height;
  const ctx = output.getContext('2d', { willReadFrequently: true })!;
  ctx.translate(output.width / 2, output.height / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return {
    canvas: output,
    raster: {
      width: output.width,
      height: output.height,
      pixels: ctx.getImageData(0, 0, output.width, output.height).data,
    },
  };
}
