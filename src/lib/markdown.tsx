import type { ReactNode } from "react";

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[0].startsWith("**")) out.push(<strong key={k++} className="font-semibold text-fg">{m[0].slice(2, -2)}</strong>);
    else out.push(<code key={k++} className="rounded bg-subtle px-1 py-0.5 font-mono text-[12px] text-fg">{m[0].slice(1, -1)}</code>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith("```")) {
      const lang = line.slice(3).trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;
      blocks.push(<pre key={key++} className="overflow-x-auto rounded-lg border border-border bg-canvas p-3 font-mono text-[12px] leading-relaxed text-fg"><code>{buf.join("\n")}</code></pre>);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    if (line.startsWith("### ")) {
      blocks.push(<h3 key={key++} className="mb-1.5 mt-5 text-[14px] font-semibold text-fg">{inline(line.slice(4))}</h3>);
    } else if (line.startsWith("## ")) {
      blocks.push(<h2 key={key++} className="mb-2 mt-6 text-[16px] font-semibold tracking-tight text-fg">{inline(line.slice(3))}</h2>);
    } else if (line.startsWith("# ")) {
      blocks.push(<h2 key={key++} className="mb-3 mt-2 text-[18px] font-semibold tracking-tight text-fg">{inline(line.slice(2))}</h2>);
    } else if (line.startsWith("> ")) {
      blocks.push(<blockquote key={key++} className="my-3 border-l-2 border-border pl-3 text-[14px] leading-7 text-fg-muted">{inline(line.slice(2))}</blockquote>);
    } else if (/^\s*[-*] /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*] /.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*] /, ""));
      blocks.push(<ul key={key++} className="my-3 space-y-1.5 pl-5 text-[14px] text-fg" style={{ listStyle: "disc" }}>
        {items.map((t, idx) => <li key={idx} className="pl-1 leading-7">{inline(t)}</li>)}
      </ul>);
      continue;
    } else if (/^\d+\. /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\. /.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+\. /, ""));
      blocks.push(<ol key={key++} className="my-3 space-y-1.5 pl-5 text-[14px] text-fg" style={{ listStyle: "decimal" }}>
        {items.map((t, idx) => <li key={idx} className="pl-1 leading-7">{inline(t)}</li>)}
      </ol>);
      continue;
    } else {
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^(\s*[-*] |\s*\d+\.\s|#{1,3} |> |```)/.test(lines[i])) para.push(lines[i++]);
      // 未被任何分支消费的行（如缩进列表）直接按段落输出，避免 i 原地不动导致死循环
      if (para.length === 0) { para.push(lines[i++]); }
      blocks.push(<p key={key++} className="my-3 text-[14px] leading-7 text-fg">{inline(para.join(" "))}</p>);
      continue;
    }
    i++;
  }
  return <div className="min-w-0">{blocks}</div>;
}
