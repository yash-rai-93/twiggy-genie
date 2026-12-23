import { z } from "zod";
import type { Profile } from "../../packages/contracts/index.ts";
import type { WeatherSource } from "./suggestions.ts";

// Only public city centres leave the server. Do not forward request headers.
const centres = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
} satisfies Record<Profile["city"], [number, number]>;

const forecast = z.object({
  current_units: z.object({
    time: z.literal("unixtime"),
    temperature_2m: z.literal("°C"),
    precipitation: z.literal("mm"),
  }),
  current: z.object({
    time: z.int().positive(),
    temperature_2m: z.number().min(-60).max(65),
    precipitation: z.number().min(0).max(500),
  }),
});

export class WeatherError extends Error {
  constructor(readonly reason: "rate-limited" | "provider-error" | "invalid") {
    super(reason);
  }
}

export function weatherFromEnv(
  enabled = process.env.OPEN_METEO_ENABLED,
  request = fetch,
): WeatherSource | undefined {
  if (enabled !== "true") return;
  return async (city, signal) => {
    const [latitude, longitude] = centres[city];
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.search = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      current: "temperature_2m,precipitation",
      timeformat: "unixtime",
    }).toString();
    const response = await request(url, { signal, redirect: "error" });
    if (!response.ok) {
      await response.body?.cancel();
      throw new WeatherError(
        response.status === 429 ? "rate-limited" : "provider-error",
      );
    }
    const result = forecast.safeParse(await response.json());
    if (!result.success) throw new WeatherError("invalid");
    const { current } = result.data;
    return {
      observed_at: current.time * 1000,
      condition:
        current.precipitation > 0
          ? "rain"
          : current.temperature_2m >= 32
            ? "heat"
            : "other",
    };
  };
}
