/**
 * Timezone-safe date helpers for YYYY-MM-DD strings.
 * Avoids off-by-one shifts caused by UTC parsing of date-only strings.
 */

import { PREPARATION_TIME_ZONE } from "@/lib/constants/defaults";

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function toDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getTodayString(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: PREPARATION_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const dateParts = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
}

export function addDays(dateStr: string, days: number): string {
  const date = parseLocalDate(dateStr);
  date.setDate(date.getDate() + days);
  return toDateString(date);
}

export function diffDays(startStr: string, endStr: string): number {
  const start = parseLocalDate(startStr);
  const end = parseLocalDate(endStr);
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.round((end.getTime() - start.getTime()) / msPerDay);
}

export function formatDisplayDate(
  dateStr: string,
  options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }
): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  return date.toLocaleDateString("en-IN", {
    ...options,
    timeZone: PREPARATION_TIME_ZONE,
  });
}

export function formatShortDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  return date.toLocaleDateString("en-IN", {
    month: "short",
    day: "numeric",
    timeZone: PREPARATION_TIME_ZONE,
  });
}

export function formatMinutes(totalMinutes: number): string {
  if (totalMinutes <= 0) return "0m";
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function getPreparationPosition(
  roadmapStartDate: string,
  todayStr: string = getTodayString()
): {
  status: "upcoming" | "active";
  weekNumber: number;
  dayNumber: number;
  daysUntilStart: number;
} {
  const delta = diffDays(roadmapStartDate, todayStr);
  if (delta < 0) {
    return {
      status: "upcoming",
      weekNumber: 0,
      dayNumber: 0,
      daysUntilStart: Math.abs(delta),
    };
  }
  return {
    status: "active",
    weekNumber: Math.floor(delta / 7) + 1,
    dayNumber: delta + 1,
    daysUntilStart: 0,
  };
}
