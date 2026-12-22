import type { Profile, Cart, Order } from "../../packages/contracts/index.ts";
export type Snapshot = { profile: Profile; cart: Cart; orders: Order[] };
export const token = () => sessionStorage.getItem("twiggy") || "";
export function remember(value: string) {
  sessionStorage.setItem("twiggy", value);
}
async function request(
  path: string,
  data?: unknown,
  method?: string,
  signal?: AbortSignal,
) {
  const response = await fetch("/api/" + path, {
    method: method ?? (data ? "POST" : "GET"),
    body: data ? JSON.stringify(data) : undefined,
    headers: {
      "content-type": "application/json",
      Authorization: "Bearer " + token(),
    },
    signal,
  });
  if (!response.ok) {
    if (response.status === 401) {
      remember("");
      sessionStorage.removeItem("email");
      throw new Error("Session expired. Refresh to start again.");
    }
    throw new Error((await response.json()).error ?? "Try again shortly.");
  }
  return response;
}
export async function api(path: string, data?: unknown, method?: string) {
  const r = await request(path, data, method);
  return r.status === 204 ? {} : r.json();
}
export async function events(
  path: string,
  body: object | undefined,
  receive: (name: string, data: any) => void,
  signal?: AbortSignal,
) {
  const stream = (
    await request(path, body, undefined, signal)
  ).body!.pipeThrough(new TextDecoderStream());
  const reader = stream.getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop()!;
    for (const block of chunks) {
      const [name, value] = block.split("\n");
      const data = JSON.parse(value.slice(6));
      if (name === "event: failure") throw new Error(data);
      receive(name.slice(7), data);
    }
  }
}
