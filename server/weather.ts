// Weather-aware food preference helper backed by Open-Meteo (no API key required).
// Always caches per city, uses a short timeout, and fails gracefully to null (never fabricates weather).
import { centers, type Profile } from "./model.ts";

export type WeatherCondition = "rainy" | "hot" | "cold" | "mild";

export type CityWeather = {
  city: Profile["city"];
  temperatureC: number;
  weatherCode: number;
  isRaining: boolean;
  condition: WeatherCondition;
  label: string;
  observedAt: string;
  cached?: boolean;
};

const CACHE_TTL_MS = 15 * 60_000;
const DEFAULT_TIMEOUT_MS = 2500;

const weatherCache = new Map<string, { value: CityWeather | null; expires: number }>();

export function classifyWeather(temperatureC: number, weatherCode: number): {
  condition: WeatherCondition;
  isRaining: boolean;
  label: string;
} {
  // WMO weather codes: drizzle/rain/showers/thunderstorm
  const isRaining =
    (weatherCode >= 51 && weatherCode <= 67) ||
    (weatherCode >= 80 && weatherCode <= 82) ||
    (weatherCode >= 95 && weatherCode <= 99);
  if (isRaining) {
    return { condition: "rainy", isRaining: true, label: `Rainy (${Math.round(temperatureC)}°C)` };
  }
  if (temperatureC >= 32) {
    return { condition: "hot", isRaining: false, label: `Warm/Hot (${Math.round(temperatureC)}°C)` };
  }
  if (temperatureC <= 18) {
    return { condition: "cold", isRaining: false, label: `Cool (${Math.round(temperatureC)}°C)` };
  }
  return { condition: "mild", isRaining: false, label: `Mild (${Math.round(temperatureC)}°C)` };
}

export function clearWeatherCache() {
  weatherCache.clear();
}

export async function getCityWeather(
  city: Profile["city"],
  opts?: { fetchFn?: typeof fetch; timeoutMs?: number; nowFn?: () => number },
): Promise<CityWeather | null> {
  const now = (opts?.nowFn ?? Date.now)();
  const cached = weatherCache.get(city);
  if (cached && cached.expires > now) {
    return cached.value ? { ...cached.value, cached: true } : null;
  }
  const coords = centers[city];
  if (!coords) return null;
  const [lat, lng] = coords;
  const fetchFn = opts?.fetchFn ?? fetch;
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    `&current=temperature_2m,weather_code&timezone=Asia%2FKolkata`;
  try {
    const res = await fetchFn(url, {
      signal: AbortSignal.timeout(opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok) {
      weatherCache.set(city, { value: null, expires: now + 60_000 });
      return null;
    }
    const data: any = await res.json();
    const temp = data?.current?.temperature_2m;
    const code = data?.current?.weather_code;
    if (typeof temp !== "number" || typeof code !== "number") {
      weatherCache.set(city, { value: null, expires: now + 60_000 });
      return null;
    }
    const classified = classifyWeather(temp, code);
    const value: CityWeather = {
      city,
      temperatureC: temp,
      weatherCode: code,
      isRaining: classified.isRaining,
      condition: classified.condition,
      label: classified.label,
      observedAt: String(data?.current?.time || new Date(now).toISOString()),
    };
    weatherCache.set(city, { value, expires: now + CACHE_TTL_MS });
    return value;
  } catch {
    weatherCache.set(city, { value: null, expires: now + 60_000 });
    return null;
  }
}

export function getWeatherHint(weather: CityWeather | null): string | null {
  if (!weather) return null;
  if (weather.condition === "rainy") {
    return `${weather.label} — prioritizing warm snacks, chai, soups, and comforting hot meals`;
  }
  if (weather.condition === "hot") {
    return `${weather.label} — prioritizing refreshing drinks, salads, and lighter meals`;
  }
  if (weather.condition === "cold") {
    return `${weather.label} — prioritizing warm, hearty meals and hot beverages`;
  }
  return `${weather.label}`;
}
