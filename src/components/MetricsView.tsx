import { useMemo, useState } from "react";
import { Info } from "lucide-react";
import { RingStats } from "./ui/ring-stats";
import { DonutChart } from "./ui/donut-chart";
import { GroupedBar } from "./ui/grouped-bar";
import { Leaderboard } from "./ui/leaderboard";
import { FilterChips } from "./ui/filter-chips";
import { StatsBand } from "./ui/stats-band";
import { StatCard } from "./ui/stat-card";
import { CompareBars } from "./ui/compare-bars";
import type { Metrics } from "../types";

export function MetricsView({ metrics, sessionCount }: { metrics: Metrics; sessionCount: number }) {
  const [win, setWin] = useState("7d");
  const n = win === "14d" ? 14 : 7;
  const allLabels = metrics.daily.labels;
  const labels = allLabels.slice(-n);
  const values = metrics.daily.values.slice(-n);
  const tokens = (metrics.daily.tokens || []).slice(-n);
  const toolSlices = useMemo(() => metrics.byTool
    .map((t) => ({ label: t.name, value: t.ok + t.fail }))
    .filter((s) => s.value > 0)
    .sort((a, b) => b.value - a.value).slice(0, 6), [metrics.byTool]);
  const totalCalls = metrics.byTool.reduce((s, t) => s + t.ok + t.fail, 0);
  const okCalls = metrics.byTool.reduce((s, t) => s + t.ok, 0);
  const rows = useMemo(() => [...metrics.byTool]
    .sort((a, b) => (b.ok + b.fail) - (a.ok + a.fail))
    .map((t) => ({ id: t.name, name: t.name, meta: t.avgMs + " ms · " + t.ok + " 成功", score: t.ok + t.fail, delta: t.ok - t.fail })),
    [metrics.byTool]);

  // 近 7 天与前 7 天的对比（14 天窗口时只展示当前期）
  const tokenAll = metrics.daily.tokens || [];
  const cur7 = tokenAll.slice(-7).reduce((a, b) => a + b, 0);
  const prev7 = tokenAll.slice(-14, -7).reduce((a, b) => a + b, 0);
  const tokenDelta = prev7 > 0 ? Math.round(((cur7 - prev7) / prev7) * 100) : undefined;
  const runCur = metrics.daily.values.slice(-7).reduce((a, b) => a + b, 0);
  const runPrev = metrics.daily.values.slice(-14, -7).reduce((a, b) => a + b, 0);
  const runDelta = runPrev > 0 ? Math.round(((runCur - runPrev) / runPrev) * 100) : undefined;
  const token7 = tokenAll.slice(-7);
  const tokenPrev = tokenAll.slice(-14, -7);

  // CompareBars 的「当前期 / 上一期」
  const prevLabels = allLabels.slice(-14, -7);
  const prevValues = metrics.daily.values.slice(-14, -7);
  const hasPrev = win === "7d" && prevValues.length === 7;
  const periods = hasPrev
    ? [
        { id: "cur", label: "近 7 天", values: metrics.daily.values.slice(-7), days: labels },
        { id: "prev", label: "前 7 天", values: prevValues, days: prevLabels },
      ]
    : [{ id: "all", label: win === "14d" ? "近 14 天" : "近 7 天", values, days: labels }];

  return (
    <div className="mx-auto w-full max-w-[1040px] px-6 py-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.015em] text-fg">执行指标</h1>
          <p className="mt-1 text-[13px] text-fg-muted">来自本地持久化的真实事件流，无模拟数据。</p>
        </div>
        <FilterChips size="sm" all={false} clearLabel={false}
          options={[{ value: "7d", label: "近 7 天" }, { value: "14d", label: "近 14 天" }]}
          value={[win]} onValueChange={(v) => v[0] && setWin(v[0])} />
      </div>

      {metrics.totalRuns === 0 && (
        <div className="mt-4 flex items-start gap-3 rounded-[14px] border border-border/70 bg-surface/60 px-4 py-3 text-[13px] text-fg-muted">
          <Info size={16} className="mt-0.5 shrink-0 text-select" />
          <p>还没有运行记录。运行一次任务后，这里会展示真实统计：成功率、耗时、Token、成本与工具排行。</p>
        </div>
      )}

      <div className="mt-4">
        <StatsBand className="rounded-none! shadow-none!" stats={[
          { value: metrics.totalRuns, label: "总运行次数" },
          { value: metrics.successRate, label: "工具成功率", suffix: "%" },
          { value: metrics.avgLatency / 1000, decimals: 1, label: "平均耗时", suffix: "s" },
          { value: metrics.totalCost, decimals: 4, label: "估算成本", prefix: "$" },
        ]} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Token 消耗"
          value={tokenAll.slice(-n).reduce((a, b) => a + b, 0)}
          data={token7}
          previous={prev7 ? tokenPrev : undefined}
          delta={tokenDelta}
          deltaLabel={tokenDelta === undefined ? "暂无对比" : undefined}
          comparison="较前 7 天"
        />
        <StatCard label="工具调用" value={totalCalls} deltaLabel={okCalls + " 次成功"} goodDirection="up" />
        <StatCard label="子任务委派" value={metrics.subRuns} deltaLabel="只读嵌套执行" />
        <StatCard label="生成产物" value={metrics.artifacts}
          deltaLabel={"记忆 " + metrics.memoryCount + " · 会话 " + sessionCount + " · 审批 " + metrics.approvals} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CompareBars
          title="每日运行"
          labels={periods.length === 1 ? labels : periods[0].days!}
          periods={periods}
          compare={hasPrev}
          statLabels={["最忙的一天", "日均运行"]}
          height={140}
          className="rounded-none! shadow-none!"
        />
        <div className="rounded-[20px] border border-border/60 bg-surface p-5">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-[13px] font-medium text-fg">Token 消耗趋势</h2>
            <span className="text-[11px] text-fg-subtle">Token / 100</span>
          </div>
          <GroupedBar label="每日 Token 消耗（按百计）" categories={labels}
            series={[{ name: "Token / 100", values: tokens.map((t) => Math.round(t / 100)) }]} height={180} />
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-[20px] border border-border/60 bg-surface p-5">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-[13px] font-medium text-fg">工具排行</h2>
            <span className="text-[11px] text-fg-subtle">按调用次数</span>
          </div>
          <Leaderboard title="" description="" scoreLabel="次调用"
            className="rounded-none! bg-transparent! p-0! shadow-none!"
            periods={[{ id: win, label: win === "14d" ? "近 14 天" : "近 7 天", rows }]} />
        </div>
        <div className="rounded-[20px] border border-border/60 bg-surface p-5">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-[13px] font-medium text-fg">工具调用分布</h2>
            <span className="text-[11px] text-fg-subtle">按调用次数</span>
          </div>
          <DonutChart title="" description="" className="rounded-none! bg-transparent! p-0! shadow-none!"
            slices={toolSlices.length ? toolSlices : [{ label: "暂无", value: 1 }]}
            totalLabel="次调用" size={168} />
        </div>
      </div>

      <div className="mt-4 rounded-[20px] border border-border/60 bg-surface p-5">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-[13px] font-medium text-fg">执行健康度</h2>
          <span className="text-[11px] text-fg-subtle">以真实事件统计</span>
        </div>
        <RingStats size={168} className="rounded-none! bg-transparent! p-0! shadow-none!" rings={[
          { label: "运行成功", value: okCalls, goal: Math.max(1, totalCalls) },
          { label: "自动放行", value: Math.max(0, totalCalls - metrics.approvals), goal: Math.max(1, totalCalls) },
          { label: "已审批", value: metrics.approvals, goal: Math.max(1, metrics.totalRuns) },
        ]} />
      </div>
    </div>
  );
}
