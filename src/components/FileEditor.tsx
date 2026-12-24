import { useEffect, useRef, useState } from "react";
import { Pencil, X, Save, Trash2, TriangleAlert } from "lucide-react";
import { CodeBlock } from "./ui/code-block";
import { Textarea } from "./ui/textarea";
import { Button } from "./ui/button";
import { IconButton } from "./ui/icon-button";
import { useToast } from "./Toast";
import { api } from "../api";

interface Props {
  path: string;
  content: string;
  loading: boolean;
  onChanged: (path: string, content: string) => void;
  onDeleted: (path: string) => void;
}

export function FileEditor({ path, content, loading, onChanged, onDeleted }: Props) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(content);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const savedRef = useRef<string>("");

  useEffect(() => { setDraft(content); setEditing(false); setConfirmDelete(false); }, [path, content]);

  const ext = path.split(".").pop() || "text";
  const lang = ext === "ts" || ext === "tsx" || ext === "js" || ext === "jsx" ? "ts" : ext === "json" ? "json" : "text";
  const dirty = draft !== content;

  const save = async () => {
    if (!dirty || saving) return;
    setSaving(true);
    try {
      const r = await api.writeFile(path, draft);
      savedRef.current = r.path;
      onChanged(r.path, draft);
      toast.success("文件已保存", r.path + " · v" + r.version);
      setEditing(false);
    } catch (e) {
      toast.error("保存失败", (e as Error).message);
    } finally { setSaving(false); }
  };

  const remove = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await api.deleteFile(path);
      toast.success("已删除文件", path);
      onDeleted(path);
    } catch (e) {
      toast.error("删除失败", (e as Error).message);
      setDeleting(false);
    }
  };

  if (loading && !editing) {
    return <div className="space-y-2 py-2"><div className="h-4 animate-pulse rounded bg-muted/70" /><div className="h-4 w-4/5 animate-pulse rounded bg-muted/70" /></div>;
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="truncate font-mono text-[12px] text-fg">{path}</span>
        <div className="flex shrink-0 items-center gap-1">
          {!editing ? (
            <>
              <IconButton aria-label="编辑文件" variant="ghost" size="sm" shape="square" onClick={() => { setDraft(content); setEditing(true); }}>
                <Pencil size={14} />
              </IconButton>
              <IconButton aria-label="删除文件" variant="ghost" size="sm" shape="square" onClick={() => setConfirmDelete((v) => !v)}>
                <Trash2 size={14} />
              </IconButton>
            </>
          ) : (
            <>
              <IconButton aria-label="取消编辑" variant="ghost" size="sm" shape="square" onClick={() => { setDraft(content); setEditing(false); }}>
                <X size={14} />
              </IconButton>
              <Button size="sm" variant="primary" leadingIcon={<Save size={12} />} disabled={!dirty || saving} onClick={save}>保存</Button>
            </>
          )}
        </div>
      </div>

      {editing ? (
        <Textarea
          value={draft}
          onValueChange={setDraft}
          aria-label="文件编辑器"
          minRows={10}
          maxRows={28}
          className="font-mono text-[12px] leading-5"
          hint={dirty ? "有未保存的更改" : "无更改"}
        />
      ) : (
        <CodeBlock code={content} language={lang} title={path} lineNumbers maxHeight={400} wrap />
      )}

      {confirmDelete && !editing && (
        <div className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2">
          <TriangleAlert size={15} className="mt-0.5 shrink-0 text-danger" />
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-medium text-fg">删除 {path}？</p>
            <p className="mt-0.5 text-[11px] text-fg-muted">此操作不可撤销；文件的旧版本可在版本历史中查看。</p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="destructive" disabled={deleting} onClick={remove}>删除</Button>
              <Button size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>取消</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
