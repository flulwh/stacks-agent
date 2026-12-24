import { useMemo, useState } from "react";
import { Plus, Trash2, Database, Tag, Pencil, Check, X } from "lucide-react";
import { SearchInput } from "./ui/search-input";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { ChipInput } from "./ui/chip-input";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { DateChip } from "./ui/date-chip";
import { CopyButton } from "./ui/copy-button";
import { Skeleton } from "./ui/skeleton";
import { EmptyState } from "./ui/empty-state";
import type { MemoryEntry } from "../types";

interface Props {
  memory: MemoryEntry[];
  loading?: boolean;
  onAdd: (key: string, value: string, tags: string[]) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onUpdate?: (id: string, patch: { key?: string; value?: string; tags?: string[] }) => Promise<void>;
}

export function MemoryPanel({ memory, loading, onAdd, onDelete, onUpdate }: Props) {
  const [query, setQuery] = useState("");
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editKey, setEditKey] = useState("");
  const [editValue, setEditValue] = useState("");
  const [editTags, setEditTags] = useState<string[]>([]);
  const [editSaving, setEditSaving] = useState(false);

  const startEdit = (m: MemoryEntry) => {
    setEditingId(m.id); setEditKey(m.key); setEditValue(m.value); setEditTags([...m.tags]);
  };
  const cancelEdit = () => { setEditingId(null); };
  const commitEdit = async () => {
    if (!editKey.trim() || !editValue.trim() || editSaving || !onUpdate) return;
    setEditSaving(true);
    try {
      await onUpdate(editingId!, { key: editKey.trim(), value: editValue.trim(), tags: editTags });
      setEditingId(null);
    } catch (e) { setError((e as Error).message); }
    finally { setEditSaving(false); }
  };

  const suggestions = useMemo(() => Array.from(new Set(memory.flatMap((m) => m.tags))).map((t) => ({ value: t })), [memory]);
  const filtered = memory.filter((m) => (m.key + " " + m.value + " " + m.tags.join(" ")).toLowerCase().includes(query.toLowerCase()));

  const save = async () => {
    if (!key.trim() || !value.trim() || saving) return;
    setSaving(true); setError("");
    try {
      await onAdd(key.trim(), value.trim(), tags);
      setKey(""); setValue(""); setTags([]);
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2.5 border-b border-border p-4">
        <div className="flex items-center justify-between text-[12px] text-fg-muted">
          <span className="flex items-center gap-1.5"><Database size={14} /> 长期记忆</span>
          <span className="font-mono text-[11px] text-fg-subtle">{memory.length} 条</span>
        </div>
        <SearchInput value={query} onValueChange={setQuery} size="sm" />
        <div className="space-y-2 border-t border-border pt-2.5">
          <Input label="键" value={key} onValueChange={setKey} size="sm" placeholder="例如：季度重点" />
          <Textarea label="内容" value={value} onValueChange={setValue} minRows={2} maxRows={4} counter={false} placeholder="希望本地记忆保存的事实或偏好" />
          <ChipInput value={tags} onValueChange={setTags} suggestions={suggestions} label="标签" placeholder="添加标签…" />
          {error && <p className="text-[12px] text-danger-text">{error}</p>}
          <Button size="sm" variant="secondary" leadingIcon={<Plus size={14} />} loading={saving}
            disabled={!key.trim() || !value.trim()} onClick={() => void save()}>保存记忆</Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4">
        {loading ? (
          <div className="space-y-3 py-4"><Skeleton width="70%" /><Skeleton width="90%" /><Skeleton width="60%" /></div>
        ) : filtered.length === 0 ? (
          <EmptyState variant="no-results" title={query ? "没有匹配的记忆" : "还没有记忆"} description="写下偏好或项目事实，规划时会读取并注入上下文" />
        ) : (
          <div className="divide-y divide-border/70">
            {filtered.map((m) => (
              <div key={m.id} className="group py-3">
                {editingId === m.id ? (
                  <div className="space-y-2 rounded-lg border border-border bg-surface/60 p-2.5">
                    <Input label="键" value={editKey} onValueChange={setEditKey} size="sm" />
                    <Textarea label="内容" value={editValue} onValueChange={setEditValue} minRows={2} maxRows={4} counter={false} />
                    <ChipInput value={editTags} onValueChange={setEditTags} suggestions={suggestions} aria-label="标签" />
                    <div className="flex gap-2">
                      <Button size="sm" variant="primary" disabled={!editKey.trim() || !editValue.trim()} loading={editSaving} onClick={() => void commitEdit()}>保存</Button>
                      <Button size="sm" variant="ghost" onClick={cancelEdit}>取消</Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-mono text-[12px] font-medium text-fg">{m.key}</span>
                      <DateChip date={new Date(m.createdAt)} variant="plain" size="sm" icon={false} />
                      <CopyButton value={m.value} label="复制" size="sm" />
                      {onUpdate && (
                        <button aria-label={"编辑 " + m.key} onClick={() => startEdit(m)}
                          className="rounded p-1 text-fg-subtle opacity-0 hover:text-fg group-hover:opacity-100 focus:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]">
                          <Pencil size={13} />
                        </button>
                      )}
                      <button aria-label={"删除 " + m.key} onClick={() => void onDelete(m.id)}
                        className="rounded p-1 text-fg-subtle opacity-0 hover:text-danger group-hover:opacity-100 focus:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--select)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]">
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <p className="mt-1 text-[12px] leading-5 text-fg-muted">{m.value}</p>
                    {m.tags.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {m.tags.map((t) => <Badge key={t} size="sm" variant="outline" icon={<Tag size={10} />}>{t}</Badge>)}
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
