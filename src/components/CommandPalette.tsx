import { useMemo } from "react";
import { Command, Plus, SlidersHorizontal, FolderOpen, BarChart3, Activity, SunMoon, MessageSquare, Sparkles, History, Cpu } from "lucide-react";
import { Combobox, type ComboboxGroup } from "./ui/combobox";
import { Kbd } from "./ui/kbd";
import { DialogShell } from "./ui/dialog-shell";
import type { SessionRecord } from "../types";

export interface Suggestion { label: string; note: string; prompt: string; }

interface Props {
  open: boolean;
  onClose: () => void;
  sessions: SessionRecord[];
  suggestions: Suggestion[];
  onSelectSession: (id: string) => void;
  onQuick: (prompt: string) => void;
  onAction: (action: string) => void;
}

export function CommandPalette({ open, onClose, sessions, suggestions, onSelectSession, onQuick, onAction }: Props) {
  const groups: ComboboxGroup[] = useMemo(() => [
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
  ], [sessions, suggestions]);

  if (!open) return null;

  return (
    <DialogShell
      title="命令面板"
      icon={<Command size={16} />}
      size="md"
      placement="top"
      bodyClassName="p-3 sm:p-4"
      onClose={onClose}
      headerActions={<Kbd>Esc</Kbd>}
    >
      <Combobox
        options={groups}
        open
        aria-label="命令、会话或任务模板"
        placeholder="搜索命令、会话或任务模板…"
        onValueChange={(v) => {
          onClose();
          if (v.startsWith("session:")) onSelectSession(v.slice(8));
          else if (v.startsWith("prompt:")) onQuick(suggestions[Number(v.slice(7))]?.prompt || "");
          else if (v.startsWith("action:")) onAction(v);
        }}
        onOpenChange={(v) => { if (!v) onClose(); }}
        listMaxHeight={360}
      />
    </DialogShell>
  );
}
