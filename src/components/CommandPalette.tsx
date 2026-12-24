import { useEffect, useMemo, useRef, useState } from "react";
import { Command, Plus, SlidersHorizontal, FolderOpen, BarChart3, Activity, SunMoon, MessageSquare, Sparkles, History, Cpu, FileText, Database, Play, Settings2, Loader2 } from "lucide-react";
import { Combobox, type ComboboxGroup, type ComboboxOption } from "./ui/combobox";
import { Kbd } from "./ui/kbd";
import { DialogShell } from "./ui/dialog-shell";
import { api, type SearchResults } from "../api";
import type { SessionRecord } from "../types";

export type { Suggestion } from "../lib/suggestions";
import type { Suggestion } from "../lib/suggestions";

interface Props {
  open: boolean;
  onClose: () => void;
  sessions: SessionRecord[];
  suggestions: Suggestion[];
  onSelectSession: (id: string) => void;
  onQuick: (prompt: string) => void;
  onAction: (action: string) => void;
  onSelectFile?: (path: string) => void;
  onSelectRun?: (sessionId: string, runId: string) => void;
  onSelectMemory?: (id: string) => void;
}

const KIND_LABEL: Record<string, string> = {
  session: "会话",
  run: "运行",
  memory: "记忆",
  file: "文件",
};

export function CommandPalette({ open, onClose, sessions, suggestions, onSelectSession, onQuick, onAction, onSelectFile, onSelectRun, onSelectMemory }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<number | null>(null);
  const seq = useRef(0);

  // Live cross-cutting search over sessions / runs / memory / files.
  useEffect(() => {
    if (!open) { setQuery(""); setResults(null); setFailed(false); return; }
    const q = query.trim();
    if (q.length < 2) { setResults(null); setLoading(false); return; }
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const my = ++seq.current;
      setLoading(true);
      api.search(q).then((r) => {
        if (seq.current !== my) return;
        setResults(r); setFailed(false); setLoading(false);
      }).catch(() => {
        if (seq.current !== my) return;
        setFailed(true); setLoading(false);
      });
    }, 140);
    return () => { if (timer.current) window.clearTimeout(timer.current); };
  }, [query, open]);

  const searchGroups: ComboboxGroup[] = useMemo(() => {
    if (!results) return [];
    const groups: ComboboxGroup[] = [];
    const sessionOpts: ComboboxOption[] = results.sessions.slice(0, 6).map((s) => ({
      value: "search:session:" + s.id,
      label: s.title,
      description: KIND_LABEL.session + " · " + s.runs + " 次运行",
      meta: new Date(s.updatedAt).toLocaleDateString("zh-CN"),
      icon: <MessageSquare size={15} />,
    }));
    const runOpts: ComboboxOption[] = results.runs.slice(0, 6).map((r) => ({
      value: "search:run:" + r.sessionId + ":" + r.id,
      label: r.prompt.length > 64 ? r.prompt.slice(0, 64) + "…" : r.prompt,
      description: KIND_LABEL.run + " · " + (r.status === "done" ? "已完成" : r.status),
      meta: new Date(r.createdAt).toLocaleDateString("zh-CN"),
      icon: <Play size={15} />,
    }));
    const memOpts: ComboboxOption[] = results.memory.slice(0, 5).map((m) => ({
      value: "search:memory:" + m.id,
      label: m.key,
      description: m.value,
      meta: m.tags.slice(0, 2).join(" · "),
      icon: <Database size={15} />,
    }));
    const fileOpts: ComboboxOption[] = results.files.slice(0, 8).map((f) => ({
      value: "search:file:" + f,
      label: f,
      description: KIND_LABEL.file,
      icon: <FileText size={15} />,
    }));
    if (sessionOpts.length) groups.push({ label: "会话", options: sessionOpts });
    if (runOpts.length) groups.push({ label: "运行", options: runOpts });
    if (memOpts.length) groups.push({ label: "记忆", options: memOpts });
    if (fileOpts.length) groups.push({ label: "文件", options: fileOpts });
    return groups;
  }, [results]);

  const groups: ComboboxGroup[] = useMemo(() => {
    if (query.trim().length >= 2) {
      const statics: ComboboxGroup[] = [
        {
          label: "操作",
          options: [
            { value: "action:new", label: "新建会话", description: "清空当前工作上下文并创建会话", meta: "⌘N", icon: <Plus size={15} /> },
            { value: "action:plan", label: "审阅执行计划", description: "先预览步骤、勾选要执行的工具，再运行", meta: "⌘⇧↵", icon: <SlidersHorizontal size={15} /> },
            { value: "action:workspace", label: "打开工作区", description: "查看沙箱文件、策略、工具与记忆", icon: <FolderOpen size={15} /> },
            { value: "action:metrics", label: "执行指标", description: "真实事件流统计与工具排行", icon: <BarChart3 size={15} /> },
            { value: "action:trace", label: "完整轨迹", description: "按类别筛选每一步工具调用", icon: <Activity size={15} /> },
            { value: "action:theme", label: "切换明暗主题", icon: <SunMoon size={15} /> },
            { value: "action:models", label: "模型服务商与推理", description: "配置多服务商、请求格式与推理强度", icon: <Cpu size={15} /> },
            { value: "action:settings", label: "运行时设置", description: "运行时健康、快捷键与数据导出", icon: <Settings2 size={15} /> },
            { value: "action:changelog", label: "发布说明", description: "查看各版本新增、改进与修复", icon: <History size={15} /> },
          ],
        },
      ];
      return [...searchGroups, ...statics];
    }
    return [
      {
        label: "操作",
        options: [
          { value: "action:new", label: "新建会话", description: "清空当前工作上下文并创建会话", meta: "⌘N", icon: <Plus size={15} /> },
          { value: "action:plan", label: "审阅执行计划", description: "先预览步骤、勾选要执行的工具，再运行", meta: "⌘⇧↵", icon: <SlidersHorizontal size={15} /> },
          { value: "action:workspace", label: "打开工作区", description: "查看沙箱文件、策略、工具与记忆", icon: <FolderOpen size={15} /> },
          { value: "action:metrics", label: "执行指标", description: "真实事件流统计与工具排行", icon: <BarChart3 size={15} /> },
          { value: "action:trace", label: "完整轨迹", description: "按类别筛选每一步工具调用", icon: <Activity size={15} /> },
          { value: "action:theme", label: "切换明暗主题", icon: <SunMoon size={15} /> },
          { value: "action:models", label: "模型服务商与推理", description: "配置多服务商、请求格式与推理强度", icon: <Cpu size={15} /> },
          { value: "action:settings", label: "运行时设置", description: "运行时健康、快捷键与数据导出", icon: <Settings2 size={15} /> },
          { value: "action:changelog", label: "发布说明", description: "查看各版本新增、改进与修复", icon: <History size={15} /> },
        ],
      },
      {
        label: "会话",
        options: sessions.slice(0, 8).map((s) => ({
          value: "session:" + s.id,
          label: s.title,
          description: s.runs.length + " 次运行",
          meta: new Date(s.updatedAt).toLocaleDateString("zh-CN"),
          icon: <MessageSquare size={15} />,
        })),
      },
      {
        label: "任务模板",
        options: suggestions.map((s, i) => ({
          value: "prompt:" + i,
          label: s.label,
          description: s.note,
          icon: <Sparkles size={15} />,
        })),
      },
    ];
  }, [query, searchGroups, sessions, suggestions]);

  if (!open) return null;

  return (
    <DialogShell
      title="命令面板"
      icon={<Command size={16} />}
      size="md"
      placement="top"
      bodyClassName="p-3 sm:p-4"
      onClose={onClose}
      headerActions={loading ? <Loader2 size={15} className="animate-spin text-fg-subtle" /> : <Kbd>Esc</Kbd>}
    >
      <Combobox
        options={groups}
        open
        aria-label="搜索命令、会话、运行、记忆与文件"
        placeholder="搜索命令、会话、运行、记忆与文件…"
        onQueryChange={setQuery}
        onValueChange={(v) => {
          onClose();
          if (v.startsWith("session:")) onSelectSession(v.slice(8));
          else if (v.startsWith("prompt:")) onQuick(suggestions[Number(v.slice(7))]?.prompt || "");
          else if (v.startsWith("action:")) onAction(v);
          else if (v.startsWith("search:")) {
            const [, kind, a, b] = v.split(":");
            if (kind === "session") onSelectSession(a);
            else if (kind === "run" && onSelectRun) onSelectRun(a, b);
            else if (kind === "file" && onSelectFile) onSelectFile(a);
            else if (kind === "memory" && onSelectMemory) onSelectMemory(a);
          }
        }}
        onOpenChange={(v) => { if (!v) onClose(); }}
        onSubmit={(q) => { onClose(); onQuick(q); }}
        listMaxHeight={380}
      />
      {query.trim().length >= 2 && results && !loading && !failed &&
        results.sessions.length + results.runs.length + results.memory.length + results.files.length === 0 && (
          <div className="mt-2 px-1 text-[12px] text-fg-subtle">
            <p>没有匹配“{query.trim()}”的内容</p>
            <p className="mt-1">试试“会话”、“指标”，或直接输入一个任务后回车运行</p>
          </div>
        )}
      {!query.trim() && !loading && (
        <p className="mt-2 px-1 text-[12px] text-fg-subtle">输入文字搜索，或直接回车发送</p>
      )}
      {failed && <p className="mt-2 px-1 text-[12px] text-fg-subtle">搜索暂时不可用</p>}
    </DialogShell>
  );
}
