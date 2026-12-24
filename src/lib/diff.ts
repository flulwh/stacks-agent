export type DiffLine = { kind: "same" | "add" | "del"; text: string; a?: number; b?: number };

export function lineDiff(before: string | null, after: string): DiffLine[] {
  const a = (before ?? "").split(/\r?\n/);
  const b = after.split(/\r?\n/);
  if (a.length * b.length > 250000) {
    return [
      ...(before === null ? [] : a.map((t) => ({ kind: "del" as const, text: t }))),
      ...b.map((t) => ({ kind: "add" as const, text: t })),
    ];
  }
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push({ kind: "same", text: a[i], a: i + 1, b: j + 1 }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ kind: "del", text: a[i], a: i + 1 }); i++; }
    else { out.push({ kind: "add", text: b[j], b: j + 1 }); j++; }
  }
  while (i < a.length) { out.push({ kind: "del", text: a[i], a: i + 1 }); i++; }
  while (j < b.length) { out.push({ kind: "add", text: b[j], b: j + 1 }); j++; }
  return out;
}
