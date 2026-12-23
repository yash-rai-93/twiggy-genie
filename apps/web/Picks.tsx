import { useEffect, useState } from "react";
import {
  CloudRain,
  Clock3,
  Plus,
  RefreshCcw,
  Sparkles,
  Sun,
} from "lucide-react";
import {
  suggestions,
  type Suggestions,
} from "../../packages/contracts/groups.ts";
import type { Offer } from "../../packages/contracts/index.ts";
import { request } from "./api.ts";
import { menuFor } from "./picks.ts";
import "./picks.css";

export async function loadSuggestions(signal: AbortSignal, group_id?: string) {
  const response = await request("suggestions", { group_id }, "POST", signal);
  return suggestions.parse(await response.json());
}

export function WeatherCredit() {
  return (
    <small>
      Weather adapted from{" "}
      <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
        Open-Meteo
      </a>{" "}
      (
      <a
        href="https://creativecommons.org/licenses/by/4.0/"
        target="_blank"
        rel="noreferrer"
      >
        CC BY 4.0
      </a>
      )
    </small>
  );
}

export function Picks({
  tastes,
  imageFor,
  add,
  busy,
  city,
}: {
  tastes?: Parameters<typeof menuFor>[2];
  imageFor: (d: Offer) => string;
  add: (d: Offer, button: HTMLButtonElement) => void;
  busy: boolean;
  city: string;
}) {
  const [data, setData] = useState<Suggestions>(),
    [failed, setFailed] = useState(false),
    [page, setPage] = useState(0),
    [now, stamp] = useState(Date.now);
  useEffect(() => {
    const ctl = new AbortController();
    const deadline = window.setTimeout(() => {
      ctl.abort();
      setFailed(true);
    }, 5000);
    loadSuggestions(ctl.signal)
      .then((result) => {
        if (ctl.signal.aborted) return;
        if (result.city !== city) throw Error("City changed");
        setData(result);
        stamp(Date.now());
      })
      .catch(() => {
        if (!ctl.signal.aborted) setFailed(true);
      })
      .finally(() => window.clearTimeout(deadline));
    return () => {
      ctl.abort();
      window.clearTimeout(deadline);
    };
  }, [city]);
  useEffect(() => {
    if (!data?.weather) return;
    const until = data.weather.observed_at + 1800000 - Date.now();
    if (until <= 0) return;
    const timer = window.setTimeout(
      () => stamp(Date.now()),
      Math.min(until, 60000),
    );
    return () => window.clearTimeout(timer);
  }, [data, now]);
  useEffect(() => setPage(0), [tastes?.favourite_cuisines, tastes?.spice]);
  if (failed)
    return (
      <small className="pickFallback">
        Local picks are unavailable. You can still search the menu.
      </small>
    );
  if (!data)
    return (
      <small className="pickFallback" role="status">
        Checking the menu in {city}…
      </small>
    );
  const { picks, meal, weather, age } = menuFor(data, now, tastes);
  if (!picks.length)
    return (
      <p className="pickFallback">
        No picks fit the current cart and preferences. Try a different search.
      </p>
    );
  const index = page % picks.length;
  const { dish, reason } = picks[index];
  const Icon =
    weather === "rain" ? CloudRain : weather === "heat" ? Sun : Clock3;
  return (
    <section
      className="localPicks"
      aria-label="Local suggestions"
      data-weather={weather}
    >
      <div className="pickTop">
        <div>
          <span>
            <Icon size={18} /> {data.city} ·{" "}
            {weather === "rain" || weather === "heat"
              ? (weather === "rain" ? "Rain" : "Heat") +
                " · " +
                Math.floor(age / 60000) +
                " min ago"
              : weather === "other"
                ? "Dry · " + Math.floor(age / 60000) + " min ago"
                : "Local time"}
          </span>
          {weather && <WeatherCredit />}
          <h2>
            {weather === "rain"
              ? "Rainy day picks"
              : weather === "heat"
                ? "Beat the heat"
                : {
                    breakfast: "Breakfast near you",
                    lunch: "Lunch near you",
                    snack: "Evening bites",
                    dinner: "Dinner near you",
                    "late night": "Late-night picks",
                  }[meal]}
          </h2>
        </div>
        {picks.length > 1 && (
          <button disabled={busy} onClick={() => setPage(index + 1)}>
            <RefreshCcw size={16} />
            Show others
          </button>
        )}
      </div>
      <div className="pickTicket" aria-live="polite">
        <img
          key={dish.id}
          src={imageFor(dish)}
          alt=""
          width="180"
          height="160"
        />
        <div>
          <div className="row">
            <h3>{dish.name}</h3>
            <b>₹{dish.price}</b>
          </div>
          <p>
            {dish.restaurant_name} · {dish.eta_minutes} min
          </p>
          <small>
            {dish.allergens.length
              ? "Contains " + dish.allergens.join(", ").replaceAll("_", " ")
              : "No allergens listed. Check with the restaurant."}
          </small>
          <div className="pickActions">
            <details key={dish.id}>
              <summary>
                <Sparkles size={16} />
                Why this dish?
              </summary>
              <p>
                {reason} ₹{dish.price} fits the remaining ₹{data.remaining}.
                Rated {dish.rating} out of 5.
              </p>
            </details>
            <button
              className="primary"
              aria-label={"Add " + dish.name + " to cart"}
              disabled={busy}
              onClick={(e) => add(dish, e.currentTarget)}
            >
              <Plus size={18} />
              Add
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
