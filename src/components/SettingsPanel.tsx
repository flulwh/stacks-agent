import { useEffect, useState } from "react";
import { Settings2, RefreshCw, Download, CheckCircle2, XCircle, Cpu, HardDrive, Clock, Layers } from "lucide-react";
import { DialogShell } from "./ui/dialog-shell";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Kbd } from "./ui/kbd";
import { useToast } from "./Toast";
import { api, type HealthInfo } from "../api";
import { formatBytes, formatNumber, formatDuration } from "../lib/format";

interface Props {
  open: boolean;
  onClose: () => void;
  onExportMetrics: () => Promise<void>;
  onExportSession?: () => Promise<void>;
  sessionCount: number;
}

const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ["⌘", "K"], label: "打开命令面板" },
  { keys: ["⌘", "↵"], label: "运行当前草稿" },
  { keys: ["⌘", "⇧", "↵"], label: "审阅执行计划" },
  { keys: ["Esc"], label: "关闭面板 / 对话框" },
];

export function SettingsPanel({ open, onClose, onExportMetrics, onExportSession, sessionCount }: Props) {
  const toast = useToast();
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true); setError("");
    try { setHealth(await api.health()); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  };

  useEffect(() => { if (open) void load(); }, [open]);

  if (!open) return null;

  const rows: { icon: React.ReactNode; label: string; value: string }[] = health ? [
    { icon: <Layers size={14} />, label: "版本", value: health.version },
    { icon: <Clock size={14} />, label: "运行时长", value: formatDuration(health.uptimeMs) },
    { icon: <Cpu size={14} />, label: "服务商", value: health.provider },
    { icon: <HardDrive size={14} />, label: "文件", value: formatNumber(health.workspace.files) + " · " + formatBytes(health.workspace.bytes) },
  ] : [];

  return (
    <DialogShell title="运行时设置" icon={<Settings2 size={16} />} size="md" onClose={onClose}>
      <div className="space-y-5">
        <section aria-label="健康状态">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[11px] font-medium uppercase tracking-[0.08em] text-fg-subtle">健康状态</h3>
            <Button size="xs" variant="ghost" leadingIcon={<RefreshCw size={12} className={loading ? "animate-spin" : ""} />} onClick={() => void load()}>刷新</Button>
          </div>
          {error && <p className="flex items-center gap-1.5 text-[12px] text-danger-text"><XCircle size={13} />{error}</p>}
          {!error && !health && loading && <p className="text-[12px] text-fg-subtle">正在连接本地运行时…</p>}
          {health && (
            <div className="overflow-hidden rounded-xl border border-border">
              <div className="grid grid-cols-2 gap-px bg-border">
                {rows.map((r) => (
                  <div key={r.label} className="flex flex-col gap-0.5 bg-surface px-3 py-2.5">
                    <span className="flex items-center gap-1.5 text-[11px] text-fg-subtle">{r.icon}{r.label}</span>
                    <span className="font-mono text-[13px] font-medium text-fg">{r.value}</span>
                  </div>
                ))}
                <div className="flex flex-col gap-0.5 bg-surface px-3 py-2.5">
                  <span className="flex items-center gap-1.5 text-[11px] text-fg-subtle"><Layers size={14} />会话</span>
                  <span className="font-mono text-[13px] font-medium text-fg">{formatNumber(health.sessions)}</span>
                </div>
                <div className="flex flex-col gap-0.5 bg-surface px-3 py-2.5">
                  <span className="flex items-center gap-1.5 text-[11px] text-fg-subtle"><Layers size={14} />运行</span>
                  <span className="font-mono text-[13px] font-medium text-fg">{formatNumber(health.runs)}</span>
                </div>
              </div>
            </div>
          )}
          {health && (
            <p className="mt-2 flex items-center gap-1.5 text-[12px] text-success-text">
              <CheckCircle2 size={13} />本地运行时在线 · <Badge tone="success" size="sm">{health.ok ? "ready" : "unknown"}</Badge>
            </p>
          )}
        </section>

        <section aria-label="快捷键">
          <h3 className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-fg-subtle">快捷键</h3>
          <div className="divide-y divide-border/70 rounded-xl border border-border">
            {SHORTCUTS.map((s) => (
              <div key={s.label} className="flex items-center justify-between px-3 py-2">
                <span className="text-[12px] text-fg-muted">{s.label}</span>
                <span className="flex items-center gap-1">
                  {s.keys.map((k) => <Kbd key={k}>{k}</Kbd>)}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="数据导出">
          <h3 className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-fg-subtle">数据导出</h3>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" leadingIcon={<Download size={13} />} onClick={async () => { try { await onExportMetrics(); toast.success("指标 CSV 已导出"); } catch (e) { toast.error("导出失败", (e as Error).message); } }}>
              导出指标 CSV
            </Button>
            {onExportSession && (
              <Button size="sm" variant="outline" leadingIcon={<Download size={13} />} onClick={async () => { try { await onExportSession(); toast.success("会话已导出"); } catch (e) { toast.error("导出失败", (e as Error).message); } }}>
                导出当前会话
              </Button>
            )}
          </div>
          <p className="mt-2 text-[11px] text-fg-subtle">导出内容仅包含本地会话与指标，不含任何 API Key。</p>
        </section>

        <p className="text-[11px] leading-5 text-fg-subtle">
          当前共 {sessionCount} 个会话。数据保存在本地 <code className="rounded bg-subtle px-1 py-0.5 font-mono text-[11px]">data/</code> 目录下，
          移除 Docker 或应用数据目录即可彻底清除。
        </p>
      </div>
    </DialogShell>
  );
}
