/** The first number in a piece of text ("51.2 V" → 51.2, "5,120 Wh" → 5120), or null. */
export function firstNumber(text: string) {
  const m = text.replace(/(\d),(?=\d{3}\b)/g, "$1").match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

