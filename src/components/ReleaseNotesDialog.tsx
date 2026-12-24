import { History } from "lucide-react";
import { ChangelogEntry } from "./ui/changelog-entry";
import { DialogShell } from "./ui/dialog-shell";

interface Props { onClose: () => void }

const RELEASES = [
  {
    version: "v0.4.0",
    date: "2026-12-24",
    dateTime: "2026-12-24",
    title: "预算、指标与发布说明",
    description: "把运行时设置、成本控制与执行指标串成一条可观测链路。",
    changes: [
      { kind: "new" as const, text: "指标页接入 StatsBand、StatCard 与 CompareBars，支持近 7 天 / 14 天对比。" },
      { kind: "new" as const, text: "策略面板加入单轮预算上限（CurrencyInput，本地固定汇率）。" },
      { kind: "improved" as const, text: "会话栏支持 ExpandingSearch 实时过滤与计数。" },
      { kind: "improved" as const, text: "运行时设置改用 PasswordInput，可切换 API Key 可见性。" },
      { kind: "fixed" as const, text: "指标窗口由固定 7 天扩展为 14 天，前 7 天对比不再缺失。" },
    ],
    details: "运行指标、会话过滤与预算设置均来自本地持久化事件流，不依赖外部服务。",
  },
  {
    version: "v0.3.0",
    date: "2026-12-18",
    dateTime: "2026-12-18",
    title: "可审阅的执行计划",
    description: "在运行前预览步骤、勾选要执行的工具，并支持从任意步骤分支。",
    changes: [
      { kind: "new" as const, text: "引入 PlanReview 审阅弹窗与步骤重排。" },
      { kind: "new" as const, text: "执行轨迹支持 checkpoint 恢复与运行分支。" },
      { kind: "improved" as const, text: "命令面板新增工作区、指标与轨迹入口。" },
    ],
  },
];

export function ReleaseNotesDialog({ onClose }: Props) {
  return (
    <DialogShell
      title="发布说明"
      icon={<History size={16} />}
      description="每个版本的新增、改进与修复"
      size="lg"
      onClose={onClose}
    >
      <div className="space-y-6">
        {RELEASES.map((r, i) => (
          <ChangelogEntry
            key={r.version}
            {...r}
            defaultOpen={i === 0}
            kindLabels={{ new: "新增", improved: "改进", fixed: "修复" }}
            readMoreLabel="展开细节"
            readLessLabel="收起"
            author={{ name: "Stacks Agent", role: "本地运行时" }}
          />
        ))}
      </div>
    </DialogShell>
  );
}
