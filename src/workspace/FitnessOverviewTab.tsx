import { useMemo, useState } from "react";
import {
  Flame,
  Trophy,
  Dumbbell,
  Activity,
  CalendarDays,
  ArrowUpRight,
} from "lucide-react";
import type { Workspace } from "./model";
import {
  computeFitnessOverview,
  type FitnessRange,
} from "./fitness-stats";
import { Empty } from "./ui";

const RANGES: Array<{ id: FitnessRange; label: string }> = [
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
  { id: "month", label: "This month" },
  { id: "all", label: "All time" },
];

const HEATMAP_STYLES: Record<0 | 1 | 2 | 3, string> = {
  0: "border-[#EDE6DA] bg-[#F5F0E7] text-[#8C8073]",
  1: "border-[#CFE0D7] bg-[#E3F0E9] text-[#2F5B48]",
  2: "border-[#5D9178] bg-[#356651] text-white",
  3: "border-[#C44E2B] bg-[#D95D39] text-white",
};

function formatVolume(kg: number, lb: number, distKm: number): {
  label: string;
  value: string;
} {
  if (kg > 0) {
    return {
      label: "Volume lifted",
      value:
        kg >= 1000
          ? `${(kg / 1000).toFixed(1)}t`
          : `${kg.toLocaleString()} kg`,
    };
  }
  if (lb > 0) {
    return {
      label: "Volume lifted",
      value:
        lb >= 1000
          ? `${(lb / 1000).toFixed(1)}k lb`
          : `${lb.toLocaleString()} lb`,
    };
  }
  return {
    label: "Cardio km",
    value: `${distKm}`,
  };
}

export function FitnessOverviewTab({
  data,
  today,
  onOpenDate,
}: {
  data: Workspace;
  today: string;
  onOpenDate: (date: string) => void;
}) {
  const [range, setRange] = useState<FitnessRange>("30d");

  const stats = useMemo(
    () => computeFitnessOverview(data, today, range),
    [data, today, range],
  );

  const volumeStat = formatVolume(
    stats.strengthVolumeKg,
    stats.strengthVolumeLb,
    stats.cardioDistanceKm,
  );
  const targetLinePct = Math.min(100, Math.round((stats.weeklyTarget / 7) * 100));

  return (
    <div
      role="tabpanel"
      id="fitness-overview"
      aria-labelledby="fitness-tab-overview"
      className="space-y-4"
    >
      {/* Compact Period Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Analytics timeframe"
          className="inline-flex w-full rounded-xl border border-[#E7DDD0] bg-white p-1 shadow-xs sm:w-auto"
        >
          {RANGES.map((r) => {
            const active = range === r.id;
            return (
              <button
                key={r.id}
                type="button"
                aria-pressed={active}
                onClick={() => setRange(r.id)}
                className={`min-h-9 flex-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors sm:flex-initial sm:px-3.5 ${
                  active
                    ? "bg-[#24201D] text-white shadow-xs"
                    : "text-[#6E6358] hover:text-[#24201D]"
                }`}
              >
                {r.label}
              </button>
            );
          })}
        </div>
        <p className="text-xs font-medium tabular-nums text-[#6E6358]">
          {stats.totalDays > 0
            ? `${stats.startDate} → ${stats.endDate} · ${stats.totalDays} days`
            : "Log your first session to unlock trends"}
        </p>
      </div>

      {/* Top Bento Row: Terracotta Consistency Hero + Joined Core KPI Strips */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Terracotta Consistency Hero */}
        <section className="rounded-2xl bg-gradient-to-br from-[#D95D39] to-[#B94626] p-5 text-white shadow-sm lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-white/80">
                Workout consistency
              </p>
              <div className="mt-1.5 flex items-baseline gap-2.5">
                <span className="font-display text-4xl font-extrabold tabular-nums">
                  {stats.consistencyPct}%
                </span>
                <span className="text-xs font-semibold text-white/85">
                  {stats.workedOutDays} of {stats.totalDays} days
                </span>
              </div>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <Flame className="h-5 w-5 text-white" />
            </span>
          </div>

          {/* Worked out vs Rest proportion bar */}
          <div className="mt-4">
            <div className="h-2.5 overflow-hidden rounded-full bg-white/25">
              <div
                className="h-full rounded-full bg-white transition-all duration-300"
                style={{ width: `${stats.consistencyPct}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] font-semibold text-white/85 tabular-nums">
              <span>Worked out: {stats.workedOutDays}d</span>
              <span>Rest / missed: {stats.missedDays}d</span>
            </div>
          </div>

          {/* Streaks strip inside hero */}
          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/20 pt-3.5 text-center">
            <div className="rounded-xl bg-white/12 px-2 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-white/75">
                Current
              </p>
              <p className="mt-0.5 font-display text-base font-bold tabular-nums">
                {stats.currentStreak}d
              </p>
            </div>
            <div className="rounded-xl bg-white/12 px-2 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-white/75">
                Best streak
              </p>
              <p className="mt-0.5 font-display text-base font-bold tabular-nums">
                {stats.longestStreak}d
              </p>
            </div>
            <div className="rounded-xl bg-white/12 px-2 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-white/75">
                All-time
              </p>
              <p className="mt-0.5 font-display text-base font-bold tabular-nums">
                {stats.totalAllTimeDays}d
              </p>
            </div>
          </div>
        </section>

        {/* Right 2 Stacked Joined 3-Column Bento Strips */}
        <div className="flex flex-col justify-between gap-4 lg:col-span-7">
          <div className="clay-card overflow-hidden rounded-2xl">
            <div className="grid grid-cols-3 divide-x divide-[#EFE8DC]">
              <div className="min-w-0 px-3 py-3.5 sm:px-5 sm:py-4">
                <p className="truncate text-[11px] font-semibold text-[#6E6358] sm:text-xs">
                  Worked out
                </p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#2F5B48] sm:text-3xl">
                  {stats.workedOutDays}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-[#6E6358]">
                  active {stats.workedOutDays === 1 ? "day" : "days"}
                </p>
              </div>
              <div className="min-w-0 px-3 py-3.5 sm:px-5 sm:py-4">
                <p className="truncate text-[11px] font-semibold text-[#6E6358] sm:text-xs">
                  Rest / missed
                </p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#5C5248] sm:text-3xl">
                  {stats.missedDays}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-[#6E6358]">
                  no workout logged
                </p>
              </div>
              <div className="min-w-0 px-3 py-3.5 sm:px-5 sm:py-4">
                <p className="truncate text-[11px] font-semibold text-[#6E6358] sm:text-xs">
                  Weekly goal
                </p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#D95D39] sm:text-3xl">
                  {stats.weeksHitTarget}/{stats.weeksTracked}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-[#6E6358]">
                  ≥{stats.weeklyTarget}d target hit
                </p>
              </div>
            </div>
          </div>

          <div className="clay-card overflow-hidden rounded-2xl">
            <div className="grid grid-cols-3 divide-x divide-[#EFE8DC]">
              <div className="min-w-0 px-3 py-3.5 sm:px-5 sm:py-4">
                <p className="truncate text-[11px] font-semibold text-[#6E6358] sm:text-xs">
                  Strength sets
                </p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#24201D] sm:text-3xl">
                  {stats.strengthSets}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-[#6E6358]">
                  {stats.strengthSessions} exercises
                </p>
              </div>
              <div className="min-w-0 px-3 py-3.5 sm:px-5 sm:py-4">
                <p className="truncate text-[11px] font-semibold text-[#6E6358] sm:text-xs">
                  Cardio min
                </p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#24201D] sm:text-3xl">
                  {stats.cardioMinutes}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-[#6E6358]">
                  {stats.cardioDistanceKm > 0
                    ? `${stats.cardioDistanceKm} km total`
                    : `${stats.cardioSessions} sessions`}
                </p>
              </div>
              <div className="min-w-0 px-3 py-3.5 sm:px-5 sm:py-4">
                <p className="truncate text-[11px] font-semibold text-[#6E6358] sm:text-xs">
                  {volumeStat.label}
                </p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#24201D] sm:text-3xl">
                  {volumeStat.value}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-[#6E6358]">
                  selected period
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Charts Row: 8-Week Bar Chart + 5-Week Activity Heatmap */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* 8-Week Training Rhythm Bar Chart */}
        <section className="clay-card rounded-2xl p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[#24201D]">
                Weekly training rhythm
              </h3>
              <p className="mt-0.5 text-xs text-[#6E6358]">
                Days worked out per week over the last 8 weeks vs. your{" "}
                {stats.weeklyTarget}-day target.
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#ECF4F0] px-2.5 py-1 text-[11px] font-semibold text-[#2F5B48]">
              <Trophy className="h-3 w-3" />
              {stats.weeksHitTarget}/8 hit
            </span>
          </div>

          <div className="relative mt-5 h-44 pt-4">
            {/* Dashed weekly target reference line */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[#D95D39]/60"
              style={{ bottom: `calc(${targetLinePct}% * 0.78 + 26px)` }}
            >
              <span className="absolute -top-4 right-0 rounded bg-[#FBECE7] px-1.5 py-0.5 text-[10px] font-semibold text-[#B84727]">
                Target {stats.weeklyTarget}d
              </span>
            </div>

            <div className="grid h-full grid-cols-8 items-end gap-1.5 sm:gap-2">
              {stats.weeklySeries.map((wk) => {
                const heightPct =
                  wk.daysWorkedOut > 0
                    ? Math.max(14, Math.round((wk.daysWorkedOut / 7) * 100))
                    : 6;
                return (
                  <div
                    key={wk.weekStart}
                    className="flex h-full min-w-0 flex-col items-center justify-end"
                    title={`${wk.label}: ${wk.daysWorkedOut} workout days · ${wk.setsCount} sets · ${wk.cardioMinutes} cardio min`}
                  >
                    <div className="flex h-[82%] w-full flex-col items-center justify-end">
                      <span className="mb-1 text-[11px] font-bold tabular-nums text-[#3B342E]">
                        {wk.daysWorkedOut}
                      </span>
                      <div
                        className={`w-full max-w-[30px] rounded-t-lg transition-all duration-300 ${
                          wk.daysWorkedOut === 0
                            ? "bg-[#EFE8DC]"
                            : wk.hitTarget
                              ? "bg-[#356651]"
                              : wk.isCurrentWeek
                                ? "bg-[#D95D39]"
                                : "bg-[#E29379]"
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span
                      className={`mt-1.5 truncate text-[10px] font-semibold tabular-nums ${
                        wk.isCurrentWeek ? "text-[#D95D39]" : "text-[#6E6358]"
                      }`}
                    >
                      {wk.isCurrentWeek ? "Now" : wk.label.split(" ")[1]}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[#EFE8DC] pt-3 text-[11px] font-medium text-[#6E6358]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#356651]" />
              Target met
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#E29379]" />
              Below target
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#D95D39]" />
              This week
            </span>
          </div>
        </section>

        {/* 5-Week Activity Heatmap */}
        <section className="clay-card rounded-2xl p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[#24201D]">
                Activity calendar
              </h3>
              <p className="mt-0.5 text-xs text-[#6E6358]">
                Last 5 weeks — tap any past day to open or log that session.
              </p>
            </div>
            <CalendarDays className="h-4 w-4 shrink-0 text-[#6E6358]" />
          </div>

          <div className="mt-4">
            <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold uppercase tracking-wide text-[#8C8073]">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>
            <div className="space-y-1.5">
              {stats.heatmapWeeks.map((week, idx) => (
                <div key={week[0]?.date ?? idx} className="grid grid-cols-7 gap-1.5">
                  {week.map((cell) => (
                    <button
                      key={cell.date}
                      type="button"
                      disabled={cell.isFuture}
                      onClick={() => onOpenDate(cell.date)}
                      title={
                        cell.isFuture
                          ? cell.date
                          : cell.workedOut
                            ? `${cell.date}: Worked out (${cell.setCount} sets, ${cell.cardioMinutes} min)`
                            : `${cell.date}: Rest day`
                      }
                      className={`flex aspect-square min-h-9 flex-col items-center justify-center rounded-xl border text-xs font-bold tabular-nums transition-transform hover:scale-[1.03] disabled:cursor-default disabled:opacity-35 disabled:hover:scale-100 ${
                        HEATMAP_STYLES[cell.intensity]
                      } ${
                        cell.isToday
                          ? "ring-2 ring-[#24201D] ring-offset-1"
                          : ""
                      }`}
                    >
                      <span>{cell.dayNum}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE8DC] pt-3 text-[11px] font-medium text-[#6E6358]">
            <span>Intensity</span>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm border border-[#EDE6DA] bg-[#F5F0E7]" />
                Rest
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm border border-[#CFE0D7] bg-[#E3F0E9]" />
                Light
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#356651]" />
                Strong
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#D95D39]" />
                Intense
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Bottom Row: Strength/Cardio + Weekday Pattern & Top Exercises */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Training Mix & Weekday Pattern */}
        <section className="clay-card rounded-2xl p-4 sm:p-5">
          <h3 className="font-display text-base font-bold text-[#24201D]">
            Training mix & weekday rhythm
          </h3>
          <p className="mt-0.5 text-xs text-[#6E6358]">
            Strength vs. cardio balance and which days of the week you train
            most.
          </p>

          {/* Strength vs Cardio Split Bar */}
          <div className="mt-4 rounded-xl border border-[#EFE8DC] bg-[#FAF7F2]/80 p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 text-[#2F5B48]">
                <Dumbbell className="h-3.5 w-3.5" />
                Strength {stats.strengthSharePct}%
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#B84727]">
                <Activity className="h-3.5 w-3.5" />
                Cardio {stats.cardioSharePct}%
              </span>
            </div>
            <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-[#EAE2D6]">
              {stats.strengthSharePct > 0 && (
                <div
                  className="h-full bg-[#356651]"
                  style={{ width: `${stats.strengthSharePct}%` }}
                />
              )}
              {stats.cardioSharePct > 0 && (
                <div
                  className="h-full bg-[#D95D39]"
                  style={{ width: `${stats.cardioSharePct}%` }}
                />
              )}
            </div>
            <p className="mt-2 text-[11px] text-[#6E6358] tabular-nums">
              {stats.strengthSessions} strength{" "}
              {stats.strengthSessions === 1 ? "exercise" : "exercises"} ·{" "}
              {stats.cardioSessions} cardio{" "}
              {stats.cardioSessions === 1 ? "session" : "sessions"}
            </p>
          </div>

          {/* Mon–Sun Weekday Bars */}
          <div className="mt-4 space-y-2">
            {stats.weekdayStats.map((w) => (
              <div
                key={w.label}
                className="grid grid-cols-[2.2rem_1fr_2rem] items-center gap-2 text-xs"
              >
                <span className="font-semibold text-[#5C5248]">{w.label}</span>
                <div className="h-2.5 overflow-hidden rounded-full bg-[#F1EAE0]">
                  <div
                    className="h-full rounded-full bg-[#356651] transition-all duration-300"
                    style={{ width: `${w.pct}%` }}
                  />
                </div>
                <span className="text-right font-semibold tabular-nums text-[#24201D]">
                  {w.count}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Top Exercises & Personal Bests */}
        <section className="clay-card rounded-2xl p-4 sm:p-5">
          <h3 className="font-display text-base font-bold text-[#24201D]">
            Top exercises
          </h3>
          <p className="mt-0.5 text-xs text-[#6E6358]">
            Most logged movements in this period with your best recorded load or
            duration.
          </p>

          <div className="mt-4">
            {!stats.topExercises.length ? (
              <Empty compact asset="fitness">
                Log strength or cardio exercises to see your top movements and
                personal bests here.
              </Empty>
            ) : (
              <div className="divide-y divide-[#EFE8DC]">
                {stats.topExercises.map((ex, idx) => (
                  <div
                    key={`${ex.name}-${idx}`}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F3EDE3] text-[11px] font-bold tabular-nums text-[#5C5248]">
                          {idx + 1}
                        </span>
                        <p className="truncate text-sm font-semibold text-[#24201D]">
                          {ex.name}
                        </p>
                      </div>
                      <p className="mt-0.5 pl-7 text-xs text-[#6E6358] tabular-nums">
                        {ex.sessions} {ex.sessions === 1 ? "day" : "days"} ·{" "}
                        {ex.type === "strength"
                          ? `${ex.totalSets} sets${ex.bestWeight > 0 ? ` · Best ${ex.bestWeight} ${ex.bestWeightUnit}` : ""}`
                          : `${ex.totalCardioMin} min total${ex.bestCardioMin > 0 ? ` · Best ${ex.bestCardioMin} min` : ""}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenDate(ex.lastDate)}
                      className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-xl border border-[#DFD5C6] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#3B342E] hover:bg-[#FAF7F2]"
                    >
                      {ex.lastDate.slice(5)}
                      <ArrowUpRight className="h-3.5 w-3.5 text-[#6E6358]" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
