/**
 * Converts spelled-out numbers to digits in English and Egyptian Arabic, so "ninety over sixty" and "تسعين على ستين"
 * reach the extractor as "90 over 60". Speech services return either form depending on language and engine.
 */
const EN: Record<string, number> = {
  zero: 0, oh: -1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};
delete (EN as any).oh;

const AR: Record<string, number> = {
  صفر: 0, واحد: 1, واحدة: 1, اتنين: 2, اثنين: 2, اثنان: 2, تلاتة: 3, ثلاثة: 3, تلات: 3, ثلاث: 3, اربعة: 4, أربعة: 4, اربع: 4, أربع: 4,
  خمسة: 5, خمس: 5, ستة: 6, ست: 6, سبعة: 7, سبع: 7, تمانية: 8, ثمانية: 8, تمان: 8, ثمان: 8, تسعة: 9, تسع: 9, عشرة: 10, عشر: 10,
  حداشر: 11, احدعشر: 11, اتناشر: 12, اثنعشر: 12, تلتاشر: 13, ثلاثةعشر: 13, اربعتاشر: 14, أربعتاشر: 14, خمستاشر: 15, ستاشر: 16, سبعتاشر: 17,
  تمنتاشر: 18, تسعتاشر: 19, عشرين: 20, عشرون: 20, تلاتين: 30, ثلاثين: 30, اربعين: 40, أربعين: 40, خمسين: 50, ستين: 60, سبعين: 70,
  تمانين: 80, ثمانين: 80, تسعين: 90, مية: 100, ميه: 100, مئة: 100, مائة: 100, ميتين: 200, مئتين: 200, مائتين: 200,
};

function combineEn(vals: number[]): number[] {
  // returns the numbers formed from a run of English number words
  const out: number[] = [];
  let total = 0, has = false;
  const flush = () => { if (has) out.push(total); total = 0; has = false; };
  for (const n of vals) {
    if (!has) { total = n === 100 ? 100 : n; has = true; continue; }
    if (n === 100) { total = total * 100; continue; }
    if (total >= 100 && total % 100 === 0 && n < 100) { total += n; continue; }
    if (total >= 20 && total % 10 === 0 && total < 100 && n < 10 && n > 0) { total += n; continue; }
    if (total >= 100 && total % 100 >= 20 && total % 10 === 0 && n < 10 && n > 0) { total += n; continue; } // "one twenty eight"
    if (total >= 1 && total <= 9 && n >= 10 && n < 100) { total = total * 100 + n; continue; } // "one twenty" -> 120
    flush(); total = n; has = true;
  }
  flush();
  return out;
}

export function wordsToDigits(input: string): string {
  const tokens = input.split(/(\s+|[,.;:!?،؛])/);
  const result: string[] = [];
  let i = 0;
  const lang = (w: string): "en" | "ar" | null => {
    const lw = w.toLowerCase();
    if (lw in EN) return "en";
    const stripped = w.replace(/^و(?=.{2,})/, "");
    if (w in AR || stripped in AR) return "ar";
    return null;
  };
  while (i < tokens.length) {
    const t = tokens[i];
    const l = t && !/^\s+$/.test(t) ? lang(t) : null;
    if (!l) { result.push(t); i++; continue; }
    // collect a run: number words separated only by whitespace (and "and" / "و" glue)
    const vals: number[] = [];
    let j = i;
    let lastEnd = i;
    while (j < tokens.length) {
      const w = tokens[j];
      if (/^\s+$/.test(w)) { j++; continue; }
      if (l === "en" && w.toLowerCase() === "and" && vals.length) {
        // only glue "and" between number words
        let k = j + 1; while (k < tokens.length && /^\s+$/.test(tokens[k])) k++;
        if (k < tokens.length && lang(tokens[k]) === "en") { j = k; continue; } else break;
      }
      if (lang(w) !== l) break;
      const lw = w.toLowerCase();
      const v = l === "en" ? EN[lw] : (AR[w] ?? AR[w.replace(/^و/, "")]);
      vals.push(v);
      lastEnd = j; j++;
    }
    const nums = l === "en" ? combineEn(vals) : [vals.reduce((a, b) => a + b, 0)];
    // Arabic: numbers not joined by "و" stay separate
    if (l === "ar") {
      const sep: number[] = []; let cur = 0, any = false;
      for (let k = i; k <= lastEnd; k++) {
        const w = tokens[k]; if (/^\s+$/.test(w)) continue;
        const joined = w.startsWith("و") && !(w in AR);
        const v = AR[w] ?? AR[w.replace(/^و/, "")];
        if (any && !joined) { sep.push(cur); cur = v; } else { cur += v; any = true; }
      }
      if (any) sep.push(cur);
      result.push(sep.join(" "));
    } else result.push(nums.join(" "));
    i = lastEnd + 1;
  }
  return result.join("");
}
