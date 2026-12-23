import { expect, test, vi } from "vitest";
import { weatherFromEnv } from "../../apps/server/weather.ts";
import { weatherReader } from "../../apps/server/suggestions.ts";
import { cities } from "../../packages/contracts/index.ts";

const time = Math.floor(Date.now() / 1000);
const units = { time: "unixtime", temperature_2m: "°C", precipitation: "mm" };
const current = { time, temperature_2m: 32, precipitation: 0 };
const sample = { current_units: units, current };

test("only opt-in city-level weather goes to the fixed provider", async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json(sample));
  expect(weatherFromEnv("false", request)).toBeUndefined();
  const read = weatherReader(weatherFromEnv("true", request));
  for (const city of cities) {
    expect(await read(city)).toEqual({
      observed_at: time * 1000,
      condition: "heat",
    });
  }
  expect(request).toHaveBeenCalledTimes(6);
  expect(new Set(request.mock.calls.map(([url]) => String(url))).size).toBe(6);
  expect(String(request.mock.calls[0][0])).toBe(
    "https://api.open-meteo.com/v1/forecast?latitude=12.9716&longitude=77.5946&current=temperature_2m%2Cprecipitation&timeformat=unixtime",
  );
  expect(request.mock.calls[0][1]).toEqual({
    signal: expect.any(AbortSignal),
    redirect: "error",
  });
});
test.each([
  [0.1, 35, "rain"],
  [0, 31.9, "other"],
] as const)(
  "precipitation %d and temperature %d classify as %s",
  async (precipitation, temperature_2m, condition) => {
    const read = weatherReader(
      weatherFromEnv("true", async () =>
        Response.json({
          ...sample,
          current: { time, temperature_2m, precipitation },
        }),
      ),
    );
    expect((await read("Mumbai"))?.condition).toBe(condition);
  },
);
test.each([
  {},
  { ...sample, current_units: { ...units, temperature_2m: "°F" } },
  { ...sample, current: { ...current, precipitation: null } },
  { ...sample, current: { ...current, time: time - 1900 } },
  { ...sample, current: { ...current, time: time + 3600 } },
])("rejects unusable weather", async (body) => {
  const read = weatherReader(
    weatherFromEnv("true", async () => Response.json(body)),
  );
  expect(await read("Delhi")).toBeNull();
});
test("rate limits back off for a full cache interval", async () => {
  vi.useFakeTimers();
  try {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response(null, { status: 429 }),
    );
    const read = weatherReader(weatherFromEnv("true", fetcher));
    expect(await read("Pune")).toBeNull();
    vi.advanceTimersByTime(899999);
    expect(await read("Pune")).toBeNull();
    expect(fetcher).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1);
    await read("Pune");
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
