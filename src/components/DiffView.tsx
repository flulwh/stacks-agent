import { useMemo, useState } from "react";
import { Check, Plus, Minus, Equal, RotateCcw, GitBranch } from "lucide-react";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { CopyButton } from "./ui/copy-button";
import { lineDiff } from "../lib/diff";

interface Props {
  path: string;
  before: string | null;
  after: string;
  onRestore?: () => void;
  onBranch?: () => void;
  onOpen?: () => void;
}

export function DiffView({ path, before, after, onRestore, onBranch, onOpen }: Props) {
  const [mode, setMode] = useState<"inline" | "split">("inline");
  const lines = useMemo(() => lineDiff(before, after), [before, after]);
  const added = lines.filter((l) => l.kind === "add").length;
  const removed = lines.filter((l) => l.kind === "del").length;
  const ctx = 3;
  const visible = useMemo(() => {
    if (mode === "split") return lines;
    const keep = new Array<boolean>(lines.length).fill(false);
    lines.forEach((l, i) => { if (l.kind !== "same") for (let j = Math.max(0, i - ctx); j <= Math.min(lines.length - 1, i + ctx); j++) keep[j] = true; });
    return lines.filter((_, i) => keep[i]);
  }, [lines, mode]);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
        <span className="flex items-center gap-1.5 font-mono text-[12px] text-fg"><GitBranch size={13} />{path}</span>
        <Badge tone="success" size="sm"><Plus size={11} /> {added}</Badge>
        <Badge tone="danger" size="sm"><Minus size={11} /> {removed}</Badge>
        {before === null && <Badge tone="neutral" size="sm">新建文件</Badge>}
        <div className="ml-auto flex items-center gap-1">
          <button onClick={() => setMode("inline")} className={"inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-[12px] " + (mode === "inline" ? "bg-surface text-fg" : "text-fg-subtle hover:text-fg") + " focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"}><Equal size={12} />内联</button>
          <button onClick={() => setMode("split")} className={"inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-[12px] " + (mode === "split" ? "bg-surface text-fg" : "text-fg-subtle hover:text-fg") + " focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"}><GitBranch size={12} />并排</button>
          <CopyButton value={after} label="复制" size="sm" />
        </div>
      </div>

      {mode === "inline" ? (
        <div className="max-h-[420px] overflow-auto rounded-md border border-border bg-bg font-mono text-[12px] leading-5">
          {visible.map((l, i) => (
            <div key={i} className={
              l.kind === "add" ? "flex bg-success/10 text-success-text" :
              l.kind === "del" ? "flex bg-danger/10 text-danger-text" : "flex text-fg-muted"
            }>
              <span className="w-8 shrink-0 select-none border-r border-border/60 px-1.5 text-right text-[11px] text-fg-subtle">{l.a ?? ""}</span>
              <span className="w-8 shrink-0 select-none border-r border-border/60 px-1.5 text-right text-[11px] text-fg-subtle">{l.b ?? ""}</span>
              <span className="w-5 shrink-0 select-none text-center">{l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}</span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-words pr-2">{l.text || " "}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="max-h-[420px] overflow-auto rounded-md border border-border bg-bg font-mono text-[12px] leading-5">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-2 gap-0">
              <div className={"min-w-0 break-words whitespace-pre-wrap border-r border-border/60 px-2 " + (l.kind === "del" ? "bg-danger/10 text-danger-text" : "text-fg-muted")}>{l.kind === "del" ? l.text || " " : l.kind === "same" ? l.text || " " : ""}</div>
              <div className={"min-w-0 break-words whitespace-pre-wrap px-2 " + (l.kind === "add" ? "bg-success/10 text-success-text" : "text-fg-muted")}>{l.kind === "add" ? l.text || " " : l.kind === "same" ? l.text || " " : ""}</div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] text-fg-subtle">逐行审阅改动，可回滚到写入前或从该步骤之后分支重跑。</span>
        <div className="flex items-center gap-1.5">
          {onOpen && <Button size="xs" variant="ghost" onClick={onOpen}>打开文件</Button>}
          {onBranch && <Button size="xs" variant="secondary" leadingIcon={<GitBranch size={12} />} onClick={onBranch}>从此分支</Button>}
          {onRestore && <Button size="xs" variant="outline" leadingIcon={<RotateCcw size={12} />} onClick={onRestore}>回滚此写入</Button>}
        </div>
      </div>
    </section>
  );
}
