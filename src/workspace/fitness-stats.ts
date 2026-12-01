import { addDays, weekDates, workoutDates, type Workspace } from "./model.ts";

export type FitnessRange = "30d" | "90d" | "month" | "all";

export interface WeeklyRhythmPoint {
  weekStart: string;
  label: string;
  daysWorkedOut: number;
  hitTarget: boolean;
  setsCount: number;
  cardioMinutes: number;
  isCurrentWeek: boolean;
}

export interface HeatmapCell {
  date: string;
  dayNum: number;
  isToday: boolean;
  isFuture: boolean;
  workedOut: boolean;
  setCount: number;
  cardioMinutes: number;
  intensity: 0 | 1 | 2 | 3;
}

export interface WeekdayStat {
  label: string;
  count: number;
  pct: number;
}

export interface TopExerciseStat {
  name: string;
  type: "strength" | "cardio";
  sessions: number;
  totalSets: number;
  bestWeight: number;
  bestWeightUnit: "kg" | "lb";
  totalCardioMin: number;
  bestCardioMin: number;
  lastDate: string;
}

export interface FitnessOverviewStats {
  range: FitnessRange;
  startDate: string;
  endDate: string;
  totalDays: number;
  workedOutDays: number;
  missedDays: number;
  consistencyPct: number;
  currentStreak: number;
  longestStreak: number;
  totalAllTimeDays: number;
  weeklyTarget: number;
  weeksHitTarget: number;
  weeksTracked: number;
  strengthSets: number;
  strengthSessions: number;
  cardioSessions: number;
  cardioMinutes: number;
  cardioDistanceKm: number;
  strengthVolumeKg: number;
  strengthVolumeLb: number;
  strengthSharePct: number;
  cardioSharePct: number;
  weeklySeries: WeeklyRhythmPoint[];
  heatmapWeeks: HeatmapCell[][];
  weekdayStats: WeekdayStat[];
  topExercises: TopExerciseStat[];
}

function utcDayIndex(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

function daysInclusive(start: string, end: string): number {
  if (end < start) return 0;
  return utcDayIndex(end) - utcDayIndex(start) + 1;
}

function shortDateLabel(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function weekdayIndexMonFirst(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (dow + 6) % 7; // Mon=0 .. Sun=6
}

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function computeFitnessOverview(
  data: Workspace,
  today: string,
  range: FitnessRange,
): FitnessOverviewStats {
  const allSets = (data.workoutSets ?? []).filter((s) => s.date <= today);
  const allDaysSorted = [...new Set(workoutDates(data))]
    .filter((d) => d <= today)
    .sort();
  const workoutDaySet = new Set(allDaysSorted);
  const weeklyTarget = Math.max(1, Number(data.fitness.target) || 4);

  // Determine window startDate..today
  let startDate = today;
  let totalDays = 0;
  if (range === "30d") {
    startDate = addDays(today, -29);
    totalDays = 30;
  } else if (range === "90d") {
    startDate = addDays(today, -89);
    totalDays = 90;
  } else if (range === "month") {
    startDate = `${today.slice(0, 7)}-01`;
    totalDays = daysInclusive(startDate, today);
  } else {
    // "all"
    if (allDaysSorted.length > 0) {
      startDate = allDaysSorted[0];
      totalDays = daysInclusive(startDate, today);
    } else {
      startDate = today;
      totalDays = 0;
    }
  }

  const periodDays = allDaysSorted.filter(
    (d) => d >= startDate && d <= today,
  );
  const workedOutDays = periodDays.length;
  const missedDays = Math.max(0, totalDays - workedOutDays);
  const consistencyPct =
    totalDays > 0 ? Math.round((workedOutDays / totalDays) * 100) : 0;

  // Streaks across all history
  let currentStreak = 0;
  let cursor = workoutDaySet.has(today) ? today : addDays(today, -1);
  while (workoutDaySet.has(cursor)) {
    currentStreak++;
    cursor = addDays(cursor, -1);
  }

  let longestStreak = 0;
  let run = 0;
  let prevIdx = -Infinity;
  for (const d of allDaysSorted) {
    const idx = utcDayIndex(d);
    run = idx === prevIdx + 1 ? run + 1 : 1;
    if (run > longestStreak) longestStreak = run;
    prevIdx = idx;
  }

  // Per-day aggregates for heatmap & weekly chart
  const setsByDate = new Map<string, number>();
  const cardioMinByDate = new Map<string, number>();
  for (const s of allSets) {
    setsByDate.set(s.date, (setsByDate.get(s.date) ?? 0) + 1);
    if (s.type === "cardio") {
      cardioMinByDate.set(
        s.date,
        (cardioMinByDate.get(s.date) ?? 0) + Number(s.durationMinutes || 0),
      );
    }
  }

  // Period-scoped set aggregates
  const periodSets = allSets.filter(
    (s) => s.date >= startDate && s.date <= today,
  );
  let strengthSets = 0;
  let cardioMinutesRaw = 0;
  let cardioDistanceRaw = 0;
  let strengthVolumeKg = 0;
  let strengthVolumeLb = 0;
  const strengthExerciseKeys = new Set<string>();
  const cardioExerciseKeys = new Set<string>();

  type ExAccum = {
    name: string;
    type: "strength" | "cardio";
    dates: Set<string>;
    totalSets: number;
    bestWeight: number;
    bestWeightUnit: "kg" | "lb";
    totalCardioMin: number;
    bestCardioMin: number;
    lastDate: string;
  };
  const exerciseMap = new Map<string, ExAccum>();

  for (const s of periodSets) {
    const key = s.exercise.trim().toLowerCase() || s.exerciseId;
    let acc = exerciseMap.get(key);
    if (!acc) {
      acc = {
        name: s.exercise.trim() || "Exercise",
        type: s.type,
        dates: new Set(),
        totalSets: 0,
        bestWeight: 0,
        bestWeightUnit: s.unit || "kg",
        totalCardioMin: 0,
        bestCardioMin: 0,
        lastDate: s.date,
      };
      exerciseMap.set(key, acc);
    }
    acc.dates.add(s.date);
    if (s.date > acc.lastDate) acc.lastDate = s.date;

    if (s.type === "strength") {
      strengthSets++;
      acc.totalSets++;
      strengthExerciseKeys.add(`${s.date}:${s.exerciseId}`);
      const w = Number(s.weight || 0);
      const r = Number(s.reps || 0);
      if (w > acc.bestWeight) {
        acc.bestWeight = w;
        acc.bestWeightUnit = s.unit || "kg";
      }
      if (w > 0 && r > 0) {
        if (s.unit === "lb") strengthVolumeLb += w * r;
        else strengthVolumeKg += w * r;
      }
    } else {
      cardioExerciseKeys.add(`${s.date}:${s.exerciseId}`);
      const mins = Number(s.durationMinutes || 0);
      const dist = Number(s.distanceKm || 0);
      cardioMinutesRaw += mins;
      cardioDistanceRaw += dist;
      acc.totalSets++;
      acc.totalCardioMin += mins;
      if (mins > acc.bestCardioMin) acc.bestCardioMin = mins;
    }
  }

  const strengthSessions = strengthExerciseKeys.size;
  const cardioSessions = cardioExerciseKeys.size;
  const totalTyped = strengthSessions + cardioSessions;
  const strengthSharePct =
    totalTyped > 0 ? Math.round((strengthSessions / totalTyped) * 100) : 0;
  const cardioSharePct = totalTyped > 0 ? 100 - strengthSharePct : 0;

  // 8-Week Training Rhythm
  const currentWeekDates = weekDates(today);
  const currentWeekMonday = currentWeekDates[0];
  const weeklySeries: WeeklyRhythmPoint[] = [];
  for (let w = 7; w >= 0; w--) {
    const monday = addDays(currentWeekMonday, -w * 7);
    const wDates = weekDates(monday);
    let daysWorked = 0;
    let setsCount = 0;
    let cMins = 0;
    for (const d of wDates) {
      if (d > today) continue;
      if (workoutDaySet.has(d)) daysWorked++;
      setsCount += setsByDate.get(d) ?? 0;
      cMins += cardioMinByDate.get(d) ?? 0;
    }
    weeklySeries.push({
      weekStart: monday,
      label: shortDateLabel(monday),
      daysWorkedOut: daysWorked,
      hitTarget: daysWorked >= weeklyTarget,
      setsCount,
      cardioMinutes: Math.round(cMins),
      isCurrentWeek: w === 0,
    });
  }
  const weeksHitTarget = weeklySeries.filter((w) => w.hitTarget).length;

  // 5-Week Activity Heatmap (Mon-Sun x 5 weeks ending this week)
  const heatmapWeeks: HeatmapCell[][] = [];
  for (let w = 4; w >= 0; w--) {
    const monday = addDays(currentWeekMonday, -w * 7);
    const row: HeatmapCell[] = weekDates(monday).map((d) => {
      const isFuture = d > today;
      const workedOut = !isFuture && workoutDaySet.has(d);
      const setCount = setsByDate.get(d) ?? 0;
      const cMin = Math.round(cardioMinByDate.get(d) ?? 0);
      let intensity: 0 | 1 | 2 | 3 = 0;
      if (workedOut) {
        if (setCount >= 9 || cMin >= 35) intensity = 3;
        else if (setCount >= 3 || cMin >= 15) intensity = 2;
        else intensity = 1;
      }
      return {
        date: d,
        dayNum: Number(d.slice(8)),
        isToday: d === today,
        isFuture,
        workedOut,
        setCount,
        cardioMinutes: cMin,
        intensity,
      };
    });
    heatmapWeeks.push(row);
  }

  // Weekday breakdown in period
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];
  for (const d of periodDays) {
    weekdayCounts[weekdayIndexMonFirst(d)]++;
  }
  const maxWeekday = Math.max(1, ...weekdayCounts);
  const weekdayStats: WeekdayStat[] = WEEKDAY_LABELS.map((label, i) => ({
    label,
    count: weekdayCounts[i],
    pct:
      weekdayCounts[i] > 0
        ? Math.max(12, Math.round((weekdayCounts[i] / maxWeekday) * 100))
        : 0,
  }));

  // Top exercises in period
  const topExercises: TopExerciseStat[] = [...exerciseMap.values()]
    .map((acc) => ({
      name: acc.name,
      type: acc.type,
      sessions: acc.dates.size,
      totalSets: acc.totalSets,
      bestWeight: Math.round(acc.bestWeight * 100) / 100,
      bestWeightUnit: acc.bestWeightUnit,
      totalCardioMin: Math.round(acc.totalCardioMin),
      bestCardioMin: Math.round(acc.bestCardioMin),
      lastDate: acc.lastDate,
    }))
    .sort(
      (a, b) =>
        b.sessions - a.sessions ||
        b.totalSets - a.totalSets ||
        b.lastDate.localeCompare(a.lastDate),
    )
    .slice(0, 6);

  return {
    range,
    startDate,
    endDate: today,
    totalDays,
    workedOutDays,
    missedDays,
    consistencyPct,
    currentStreak,
    longestStreak,
    totalAllTimeDays: allDaysSorted.length,
    weeklyTarget,
    weeksHitTarget,
    weeksTracked: weeklySeries.length,
    strengthSets,
    strengthSessions,
    cardioSessions,
    cardioMinutes: Math.round(cardioMinutesRaw),
    cardioDistanceKm: Math.round(cardioDistanceRaw * 100) / 100,
    strengthVolumeKg: Math.round(strengthVolumeKg),
    strengthVolumeLb: Math.round(strengthVolumeLb),
    strengthSharePct,
    cardioSharePct,
    weeklySeries,
    heatmapWeeks,
    weekdayStats,
    topExercises,
  };
}
