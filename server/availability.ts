import {
  DEFAULT_TIMEZONE,
  getCurrentMealContext,
  getNextOpeningTime,
  isOpenDuringHours,
  type LocalMealContext,
} from "./meal-time.ts";
import type { Dish, Restaurant } from "./model.ts";

export type AvailabilityCode =
  | "OK"
  | "CLOSED"
  | "OUT_OF_HOURS"
  | "OUT_OF_STOCK"
  | "SYNTHETIC_DISABLED";

export type AvailabilityResult = {
  available: boolean;
  in_stock: boolean;
  code: AvailabilityCode;
  reason?: string;
  mealContext: LocalMealContext;
};

// Optional controlled test clock (NEVER mutates OS clock).
let testClockMs: number | null = null;
export function setTestClock(date: Date | number | string | null): void {
  if (date === null) {
    testClockMs = null;
    return;
  }
  const ms =
    date instanceof Date
      ? date.getTime()
      : typeof date === "number"
        ? date
        : Date.parse(date);
  if (!Number.isFinite(ms)) {
    throw new Error("Invalid test clock value");
  }
  testClockMs = ms;
}

export function getEffectiveNow(explicitNow?: Date): Date {
  if (explicitNow instanceof Date && Number.isFinite(explicitNow.getTime())) {
    return explicitNow;
  }
  if (testClockMs !== null) {
    return new Date(testClockMs);
  }
  const envClock = process.env.TEST_CLOCK_ISO;
  if (envClock) {
    const ms = Date.parse(envClock);
    if (Number.isFinite(ms)) return new Date(ms);
  }
  return new Date();
}

// Runtime operational overrides (stock toggles & manual closures).
const outOfStockDishIds = new Set<string>();
const manuallyClosedRestaurantIds = new Set<string>();

export function setOutOfStock(ids: string[]): void {
  outOfStockDishIds.clear();
  for (const id of ids) outOfStockDishIds.add(id);
}

export function setManuallyClosed(ids: string[]): void {
  manuallyClosedRestaurantIds.clear();
  for (const id of ids) manuallyClosedRestaurantIds.add(id);
}

export function isSyntheticAllowed(): boolean {
  return process.env.ALLOW_SYNTHETIC_RESTAURANTS !== "false";
}

export function isServiceHoursEnforced(): boolean {
  return process.env.ENFORCE_SERVICE_HOURS !== "false";
}

export type AvailabilityOptions = {
  now?: Date;
  timeZone?: string | null;
  enforceServiceHours?: boolean;
  allowSynthetic?: boolean;
};

export function checkRestaurantAvailability(
  r: Restaurant,
  opts: AvailabilityOptions = {},
): AvailabilityResult {
  const now = getEffectiveNow(opts.now);
  const mealContext = getCurrentMealContext(now, opts.timeZone ?? DEFAULT_TIMEZONE);
  const allowSynthetic = opts.allowSynthetic ?? isSyntheticAllowed();
  const enforceHours = opts.enforceServiceHours ?? isServiceHoursEnforced();

  if (r.synthetic && !allowSynthetic) {
    return {
      available: false,
      in_stock: true,
      code: "SYNTHETIC_DISABLED",
      reason: `${r.name} is a synthetic development restaurant and is disabled.`,
      mealContext,
    };
  }
  if (!r.is_open || manuallyClosedRestaurantIds.has(r.id)) {
    return {
      available: false,
      in_stock: true,
      code: "CLOSED",
      reason: `${r.name} is currently closed.`,
      mealContext,
    };
  }
  if (enforceHours && !isOpenDuringHours(r.open_hours, mealContext.minuteOfDay)) {
    return {
      available: false,
      in_stock: true,
      code: "OUT_OF_HOURS",
      reason: `${r.name} is closed right now at ${mealContext.localTime} (${mealContext.timeZone}). Service hours: ${r.open_hours}.`,
      mealContext,
    };
  }
  return { available: true, in_stock: true, code: "OK", mealContext };
}

export function checkAvailability(
  r: Restaurant,
  d?: Dish,
  opts: AvailabilityOptions = {},
): AvailabilityResult {
  const restCheck = checkRestaurantAvailability(r, opts);
  if (!restCheck.available) return restCheck;
  if (d && outOfStockDishIds.has(d.id)) {
    return {
      available: false,
      in_stock: false,
      code: "OUT_OF_STOCK",
      reason: `${d.name} is currently out of stock.`,
      mealContext: restCheck.mealContext,
    };
  }
  return restCheck;
}

export function getNextOpeningTimeForCity(
  allRestaurants: Restaurant[],
  city: string,
  opts: AvailabilityOptions = {},
): { nextOpen: string | null; mealContext: LocalMealContext } {
  const now = getEffectiveNow(opts.now);
  const mealContext = getCurrentMealContext(now, opts.timeZone ?? DEFAULT_TIMEZONE);
  const allowSynthetic = opts.allowSynthetic ?? isSyntheticAllowed();
  const hours = allRestaurants
    .filter(
      (r) =>
        r.city === city &&
        r.is_open &&
        !manuallyClosedRestaurantIds.has(r.id) &&
        (!r.synthetic || allowSynthetic),
    )
    .map((r) => r.open_hours);
  return {
    nextOpen: getNextOpeningTime(hours, mealContext.minuteOfDay),
    mealContext,
  };
}
