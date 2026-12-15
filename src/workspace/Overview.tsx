import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ListTodo,
  Plus,
} from "lucide-react";
import type { JournalBridge } from "../App";
import { ClayObject, clayAssetUrl } from "./clayAssets";
import type { Workspace } from "./model";
import {
  countOpenPersonalItems,
  countTodayHabits,
  countUpcomingCalendarItems,
  NAV,
  roomMeta,
  type Tab,
} from "./nav";
import { compactSecondaryClass, SectionHeader } from "./ui";

const BADGE_CLASSES = {
  neutral: "bg-[#F3EDE3] text-[#5C5248]",
  accent: "bg-[#FBECE7] text-[#A83E20]",
  sage: "bg-[#ECF4F0] text-[#2F5B48]",
} as const;

export function Overview({
  data,
  journal,
  today,
  navigate,
}: {
  data: Workspace;
  journal: JournalBridge | null;
  today: string;
  navigate: (tab: Tab) => void;
}) {
  const { done, total } = countTodayHabits(data, journal, today);
  const openTasks = countOpenPersonalItems(data, today);
  const upcomingDates = countUpcomingCalendarItems(data, today);
  const habitPercent = total > 0 ? Math.round((done / total) * 100) : 0;

  const formattedDate = new Date(`${today}T12:00`).toLocaleDateString(
    undefined,
    {
      weekday: "long",
      month: "short",
      day: "numeric",
    },
  );
  const roomCount = NAV.length - 1;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Compact Borderless Header Row */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#6E6358]">{data.name}</p>
          <h1 className="font-display truncate text-xl font-semibold text-[#24201D] sm:text-2xl">
            {formattedDate}
          </h1>
        </div>
        <button
          type="button"
          className={`${compactSecondaryClass} shrink-0`}
          onClick={() => navigate("dump")}
        >
          <Plus className="h-3.5 w-3.5 text-[#C84E2B]" />
          Thought
        </button>
      </div>

      {/* Asymmetric Bento Pulse Hero */}
      <section
        aria-label="Daily summary"
        className="grid grid-cols-12 gap-3 sm:gap-4"
      >
        {/* Terracotta Signature Accent Tile — Today's Habits */}
        <button
          type="button"
          onClick={() => navigate("habits")}
          className="group col-span-7 flex min-w-0 flex-col justify-between rounded-2xl bg-[#C84E2B] p-4 text-left text-white shadow-[0_2px_6px_rgba(36,32,29,0.08)] transition-[background-color,transform] duration-150 hover:bg-[#B84524] active:scale-[0.985] sm:p-5 lg:col-span-5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white/90">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Daily rhythm
            </span>
            <ArrowRight className="h-4 w-4 text-white/80 transition-transform duration-150 group-hover:translate-x-0.5" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-3xl font-semibold leading-none tabular-nums sm:text-4xl">
              {total > 0 ? `${habitPercent}%` : "Ready"}
            </span>
            {total > 0 && (
              <span className="text-xs font-medium tabular-nums text-white/85">
                {done}/{total} done
              </span>
            )}
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/25">
            <div
              className="h-full rounded-full bg-white transition-[width] duration-300 ease-out"
              style={{ width: `${habitPercent}%` }}
            />
          </div>
        </button>

        {/* Stacked Compact White Bento KPIs */}
        <div className="col-span-5 grid gap-3 lg:col-span-4">
          <button
            type="button"
            onClick={() => navigate("personal")}
            className="clay-card clay-card-interactive flex min-w-0 items-center justify-between gap-2 rounded-2xl px-3.5 py-3 text-left sm:px-4"
          >
            <div className="min-w-0">
              <p className="font-display text-xl font-semibold leading-none tabular-nums text-[#24201D] sm:text-2xl">
                {openTasks}
              </p>
              <p className="mt-1 truncate text-xs font-medium text-[#6E6358]">
                Open items
              </p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FBECE7] text-[#C84E2B]">
              <ListTodo className="h-4 w-4" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigate("calendar")}
            className="clay-card clay-card-interactive flex min-w-0 items-center justify-between gap-2 rounded-2xl px-3.5 py-3 text-left sm:px-4"
          >
            <div className="min-w-0">
              <p className="font-display text-xl font-semibold leading-none tabular-nums text-[#24201D] sm:text-2xl">
                {upcomingDates}
              </p>
              <p className="mt-1 truncate text-xs font-medium text-[#6E6358]">
                Upcoming
              </p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#ECF4F0] text-[#356651]">
              <CalendarDays className="h-4 w-4" />
            </span>
          </button>
        </div>

        {/* Desktop-only Clay Shelf Diorama Tile */}
        <div className="clay-card hidden items-center justify-center rounded-2xl bg-[#FAF7F2] p-3 lg:col-span-3 lg:flex">
          <img
            src={clayAssetUrl("hero-shelf-scene")}
            alt="A warm pale-oak wall shelf holding a potted sprout, stacked notebooks, a ceramic coffee mug, and a butter-ochre tabletop clock"
            className="max-h-[126px] w-full select-none object-contain"
          />
        </div>
      </section>

      {/* Rooms Compact Clay Launcher Grid — keeps all room buttons inside nav[aria-label="Open a page"] */}
      <div className="space-y-3">
        <SectionHeader title="On your shelf" count={`${roomCount} rooms`} />
        <nav
          aria-label="Open a page"
          className="grid grid-cols-3 gap-2.5 min-[375px]:grid-cols-4 sm:gap-3 lg:grid-cols-6"
        >
          {NAV.filter((item) => item.id !== "overview").map((item) => {
            const meta = roomMeta(item.id, data, journal, today);
            return (
              <div
                key={item.id}
                className="clay-card clay-card-interactive group relative flex min-w-0 flex-col items-center justify-center rounded-2xl px-2 py-3 text-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#C84E2B] sm:px-3 sm:py-3.5"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#EFE8DC] bg-[#FAF7F2] p-1.5 transition-colors duration-150 group-hover:border-[#E6D9C7] group-hover:bg-[#F5EFE6] sm:h-12 sm:w-12">
                  {item.asset && (
                    <ClayObject
                      name={item.asset}
                      className="h-9 w-9 sm:h-10 sm:w-10"
                    />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => navigate(item.id)}
                  className="font-display mt-2 max-w-full truncate text-[11px] font-medium text-[#24201D] outline-none after:absolute after:inset-0 after:rounded-2xl sm:text-xs"
                >
                  {item.label}
                </button>
                {meta && (
                  <span
                    className={`mt-1 max-w-full truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium tabular-nums sm:px-2 sm:text-[11px] ${BADGE_CLASSES[meta.tone]}`}
                  >
                    {meta.label}
                  </span>
                )}
              </div>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
