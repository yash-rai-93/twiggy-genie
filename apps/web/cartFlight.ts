import { useLayoutEffect, useRef } from "react";
import type { Snapshot } from "./api.ts";

// Remember the launch point before the chat scrolls. Require a confirmed
// quantity increase for this dish, including when switching restaurants.
export function useCartFlight(snapshot?: Snapshot) {
  const launch = useRef<{
    id: string;
    before: number;
    box: DOMRect;
    src: string;
  } | null>(null);
  const quantity = (id: string) =>
    snapshot?.cart.items.find((d) => d.id === id)?.quantity ?? 0;
  useLayoutEffect(() => {
    const from = launch.current;
    launch.current = null;
    if (
      !from ||
      quantity(from.id) <= from.before ||
      document.querySelector("dialog[open]")
    )
      return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const target = Array.from(
      document.querySelectorAll<HTMLElement>("aside .badge, .mobileCart svg"),
    ).find((el) => el.getClientRects().length > 0);
    if (!target || motion.matches || !target.animate) return;
    const to = target.getBoundingClientRect();
    const x = from.box.x + from.box.width / 2 - 28,
      y = from.box.y + from.box.height / 2 - 28;
    const dx = to.x + to.width / 2 - 28 - x,
      dy = to.y + to.height / 2 - 28 - y;
    const dish = document.createElement("img");
    dish.className = "flyingDish";
    dish.alt = "";
    dish.src = from.src;
    dish.style.left = x + "px";
    dish.style.top = y + "px";
    document.body.append(dish);
    const flight = dish.animate(
      Array.from({ length: 25 }, (_, i) => {
        const t = i / 24;
        const arc = Math.min(115, Math.max(0, y - 50)) * 4 * t * (1 - t);
        return {
          transform: `translate(${dx * t}px,${dy * t - arc}px) rotate(${t * 135}deg) scale(${1 + 0.25 * Math.sin(Math.PI * t) - 0.8 * t * t})`,
          opacity: Math.min(1, (1 - t) * 8),
        };
      }),
      { duration: 680, easing: "cubic-bezier(.26,.02,.27,1)" },
    );
    const pulse = target.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.4)" },
        { transform: "scale(1)" },
      ],
      { duration: 330, delay: 525 },
    );
    const stop = () => {
      flight.cancel();
      pulse.cancel();
      dish.remove();
      motion.removeEventListener("change", stop);
    };
    motion.addEventListener("change", stop);
    flight.onfinish = () => dish.remove();
    pulse.onfinish = stop;
    return stop;
  }, [snapshot]);
  return (id: string, button: HTMLButtonElement) => {
    const photo = button.closest(".offer,.pickTicket")?.querySelector("img");
    if (photo)
      launch.current = {
        id,
        before: quantity(id),
        box: button.getBoundingClientRect(),
        src: photo.src,
      };
  };
}
