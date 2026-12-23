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
    expect((await read(city)).weather).toEqual({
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
    expect((await read("Mumbai")).weather?.condition).toBe(condition);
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
  expect((await read("Delhi")).weather).toBeNull();
});
test("rate limits back off for a full cache interval", async () => {
  vi.useFakeTimers();
  try {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response(null, { status: 429 }),
    );
    const read = weatherReader(weatherFromEnv("true", fetcher));
    expect(await read("Pune")).toEqual({
      weather: null,
      status: "rate-limited",
    });
    vi.advanceTimersByTime(899999);
    expect(await read("Pune")).toEqual({
      weather: null,
      status: "rate-limited",
    });
    expect(fetcher).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1);
    await read("Pune");
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

test("a slow valid reading succeeds and a timeout recovers on the next five-minute window", async () => {
  vi.useFakeTimers();
  try {
    const request = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return Response.json(sample);
      });
    const read = weatherReader(weatherFromEnv("true", request));
    const pending = read("Delhi");
    await vi.advanceTimersByTimeAsync(2500);
    expect(await pending).toEqual({ weather: null, status: "timeout" });
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
    vi.advanceTimersByTime(297499);
    expect((await read("Delhi")).status).toBe("timeout");
    expect(request).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1);
    const retry = Promise.all([read("Delhi"), read("Delhi")]);
    await vi.advanceTimersByTimeAsync(1500);
    expect((await retry).map((r) => r.status)).toEqual(["fresh", "fresh"]);
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

test("error categories omit provider bodies and transport details", async () => {
  for (const [status, request] of [
    [
      "network",
      async () => {
        throw Error("sensitive details");
      },
    ],
    ["invalid", async () => new Response("invalid JSON")],
    [
      "provider-error",
      async () => new Response("provider detail", { status: 503 }),
    ],
  ] as const) {
    const read = weatherReader(weatherFromEnv("true", request));
    expect(await read("Bengaluru")).toEqual({ weather: null, status });
  }
});
