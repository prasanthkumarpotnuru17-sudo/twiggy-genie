export type MealPeriodId =
  | "breakfast"
  | "lunch"
  | "evening_snacks"
  | "dinner"
  | "late_night";

export type MealWindow = {
  id: MealPeriodId;
  label: string;
  startMinutes: number; // inclusive 0..1439
  endMinutes: number; // inclusive 0..1439 (may wrap past midnight if start > end)
};

export const DEFAULT_TIMEZONE = "Asia/Kolkata";

export const DEFAULT_MEAL_WINDOWS: MealWindow[] = [
  { id: "breakfast", label: "Breakfast", startMinutes: 5 * 60, endMinutes: 10 * 60 + 59 },
  { id: "lunch", label: "Lunch", startMinutes: 11 * 60, endMinutes: 15 * 60 + 29 },
  { id: "evening_snacks", label: "Evening snacks", startMinutes: 15 * 60 + 30, endMinutes: 18 * 60 + 29 },
  { id: "dinner", label: "Dinner", startMinutes: 18 * 60 + 30, endMinutes: 22 * 60 + 59 },
  { id: "late_night", label: "Late-night meals", startMinutes: 23 * 60, endMinutes: 4 * 60 + 59 },
];

export function validateTimezone(tz?: string | null): string {
  if (!tz || typeof tz !== "string") return DEFAULT_TIMEZONE;
  const candidate = tz.trim();
  if (!candidate || candidate.length > 64) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function getMealWindows(): MealWindow[] {
  const raw = process.env.MEAL_PERIOD_CONFIG;
  if (!raw) return DEFAULT_MEAL_WINDOWS;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.length) return DEFAULT_MEAL_WINDOWS;
    const valid = parsed.filter(
      (w) =>
        w &&
        typeof w.id === "string" &&
        typeof w.label === "string" &&
        Number.isInteger(w.startMinutes) &&
        Number.isInteger(w.endMinutes) &&
        w.startMinutes >= 0 &&
        w.startMinutes < 1440 &&
        w.endMinutes >= 0 &&
        w.endMinutes < 1440,
    );
    return valid.length ? valid : DEFAULT_MEAL_WINDOWS;
  } catch {
    return DEFAULT_MEAL_WINDOWS;
  }
}

export function inMinuteRange(minute: number, start: number, end: number): boolean {
  if (start <= end) return minute >= start && minute <= end;
  // Overnight wrap (e.g. 23:00 - 05:59)
  return minute >= start || minute <= end;
}

export type LocalMealContext = {
  iso: string;
  localDate: string;
  localTime: string;
  hour: number;
  minute: number;
  minuteOfDay: number;
  timeZone: string;
  mealPeriod: MealPeriodId;
  mealLabel: string;
};

export function getCurrentMealContext(
  now: Date = new Date(),
  requestedTz?: string | null,
  windows: MealWindow[] = getMealWindows(),
): LocalMealContext {
  const timeZone = validateTimezone(requestedTz);
  const dtf = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    dtf.formatToParts(now).map((p) => [p.type, p.value]),
  );
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute) % 60;
  const minuteOfDay = hour * 60 + minute;
  const localDate = `${parts.year}-${parts.month}-${parts.day}`;
  const localTime = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

  const matched =
    windows.find((w) => inMinuteRange(minuteOfDay, w.startMinutes, w.endMinutes)) ??
    DEFAULT_MEAL_WINDOWS[4];

  return {
    iso: now.toISOString(),
    localDate,
    localTime,
    hour,
    minute,
    minuteOfDay,
    timeZone,
    mealPeriod: matched.id,
    mealLabel: matched.label,
  };
}

export function isOpenDuringHours(
  openHours: string,
  minuteOfDay: number,
): boolean {
  const m = String(openHours || "").match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
  if (!m) return true; // Unknown/demo hours default to restaurant.is_open flag
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  if (start === end) return true;
  return inMinuteRange(minuteOfDay, start, end);
}

export function getNextOpeningTime(
  openHoursList: string[],
  minuteOfDay: number,
): string | null {
  let bestDelta = Infinity;
  let bestLabel: string | null = null;
  for (const h of openHoursList) {
    const m = String(h || "").match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
    if (!m) continue;
    const start = Number(m[1]) * 60 + Number(m[2]);
    const delta = (start - minuteOfDay + 1440) % 1440;
    if (delta > 0 && delta < bestDelta) {
      bestDelta = delta;
      bestLabel = `${String(Number(m[1])).padStart(2, "0")}:${m[2]}`;
    }
  }
  return bestLabel;
}
