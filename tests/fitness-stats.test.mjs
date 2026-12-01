import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspace } from "../src/workspace/model.ts";
import { computeFitnessOverview } from "../src/workspace/fitness-stats.ts";

test("computeFitnessOverview calculates worked out vs missed days, streaks, weekly hits, volume, and top exercises", () => {
  const w = createWorkspace();
  w.fitness.target = 3;
  // Today = 2026-12-01 (Tuesday)
  // Worked out on: 2026-11-29, 2026-11-30, 2026-12-01 (3-day current streak)
  // Plus an earlier 4-day streak: 2026-11-10..2026-11-13
  w.fitness.completed = [
    "2026-11-10",
    "2026-11-11",
    "2026-11-12",
    "2026-11-13",
    "2026-11-29",
  ];
  w.workoutSets = [
    {
      id: "s1",
      date: "2026-11-30",
      exerciseId: "ex-bench",
      exercise: "Bench Press",
      type: "strength",
      setNumber: 1,
      weight: 60,
      unit: "kg",
      reps: 10,
      durationMinutes: 0,
      distanceKm: 0,
      notes: "",
    },
    {
      id: "s2",
      date: "2026-11-30",
      exerciseId: "ex-bench",
      exercise: "Bench Press",
      type: "strength",
      setNumber: 2,
      weight: 65,
      unit: "kg",
      reps: 8,
      durationMinutes: 0,
      distanceKm: 0,
      notes: "",
    },
    {
      id: "s3",
      date: "2026-12-01",
      exerciseId: "ex-bench-2",
      exercise: "Bench Press",
      type: "strength",
      setNumber: 1,
      weight: 70,
      unit: "kg",
      reps: 6,
      durationMinutes: 0,
      distanceKm: 0,
      notes: "",
    },
    {
      id: "s4",
      date: "2026-12-01",
      exerciseId: "ex-run",
      exercise: "Treadmill",
      type: "cardio",
      setNumber: 1,
      weight: 0,
      unit: "kg",
      reps: 0,
      durationMinutes: 25,
      distanceKm: 3.5,
      notes: "",
    },
  ];

  const stats30 = computeFitnessOverview(w, "2026-12-01", "30d");
  assert.equal(stats30.totalDays, 30);
  assert.equal(stats30.workedOutDays, 7);
  assert.equal(stats30.missedDays, 23);
  assert.equal(stats30.consistencyPct, 23);
  assert.equal(stats30.currentStreak, 3);
  assert.equal(stats30.longestStreak, 4);
  assert.equal(stats30.totalAllTimeDays, 7);
  assert.equal(stats30.strengthSets, 3);
  assert.equal(stats30.strengthVolumeKg, 60 * 10 + 65 * 8 + 70 * 6);
  assert.equal(stats30.cardioMinutes, 25);
  assert.equal(stats30.cardioDistanceKm, 3.5);
  assert.equal(stats30.weeklySeries.length, 8);
  assert.equal(stats30.heatmapWeeks.length, 5);
  assert.equal(stats30.topExercises[0].name, "Bench Press");
  assert.equal(stats30.topExercises[0].sessions, 2);
  assert.equal(stats30.topExercises[0].bestWeight, 70);

  const statsMonth = computeFitnessOverview(w, "2026-12-01", "month");
  assert.equal(statsMonth.totalDays, 1);
  assert.equal(statsMonth.workedOutDays, 1);
  assert.equal(statsMonth.missedDays, 0);
  assert.equal(statsMonth.consistencyPct, 100);

  const statsAll = computeFitnessOverview(w, "2026-12-01", "all");
  // 2026-11-10 through 2026-12-01 inclusive = 22 days
  assert.equal(statsAll.totalDays, 22);
  assert.equal(statsAll.workedOutDays, 7);
  assert.equal(statsAll.missedDays, 15);
});

test("computeFitnessOverview handles an empty workspace without NaN or negative counts", () => {
  const w = createWorkspace();
  const emptyAll = computeFitnessOverview(w, "2026-12-01", "all");
  assert.equal(emptyAll.totalDays, 0);
  assert.equal(emptyAll.workedOutDays, 0);
  assert.equal(emptyAll.missedDays, 0);
  assert.equal(emptyAll.consistencyPct, 0);
  assert.equal(emptyAll.currentStreak, 0);
  assert.equal(emptyAll.longestStreak, 0);
  assert.deepEqual(emptyAll.topExercises, []);
});
