/**
 * @file sw.test.ts
 * @description The service worker's rules: what it may keep, and what opens without a connection.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import source from "../../public/sw.js?raw";

const ORIGIN = "https://mac.example";
const INDEX = '<script type="module" src="./assets/index-new1.js"></script>';

function answer(
  body: string,
  { status = 200, type = "text/html; charset=utf-8", redirected = false, kind = "basic" } = {}
): Response {
  const make = (): Response => {
    const response = new Response(body, { status, headers: { "content-type": type } });
    Object.defineProperties(response, {
      type: { value: kind },
      redirected: { value: redirected },
      clone: { value: make },
    });
    return response;
  };
  return make();
}
const js = (body = "js") => answer(body, { type: "text/javascript" });

type Kind = "page" | "asset" | "file" | null;
interface Worker {
  kindOf: (request: unknown) => Kind;
  isKeepable: (response: Response, kind: Kind) => boolean;
  keepShell: (response: Response) => Promise<void>;
}

let store: Map<string, Response>;
let network: ReturnType<typeof vi.fn<(request: unknown) => Promise<Response>>>;
let handlers: Record<string, (event: unknown) => void>;
let worker: Worker;

const urlOf = (r: unknown) => (typeof r === "string" ? r : (r as { url: string }).url);

beforeEach(() => {
  store = new Map();
  handlers = {};
  network = vi.fn(async () => {
    throw new TypeError("offline");
  });
  const cache = {
    match: async (r: unknown) => store.get(urlOf(r))?.clone(),
    put: async (r: unknown, response: Response) => void store.set(urlOf(r), response),
    delete: async (r: unknown) => store.delete(urlOf(r)),
    keys: async () => [...store.keys()].map((url) => ({ url })),
  };
  const self = {
    registration: { scope: `${ORIGIN}/` },
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      handlers[type] = handler;
    },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  worker = new Function(
    "self",
    "caches",
    "fetch",
    `${source}\nreturn { kindOf, isKeepable, keepShell };`
  )(self, { open: async () => cache }, network) as Worker;
});

const request = (path: string, mode = "cors", method = "GET") => ({
  url: ORIGIN + path,
  mode,
  method,
});

/** Runs the fetch handler; null means the browser handles the request itself. */
async function open(path: string): Promise<Response | null> {
  let reply: Promise<Response> | null = null;
  const work: Promise<unknown>[] = [];
  handlers.fetch!({
    request: request(path, "navigate"),
    respondWith: (r: Promise<Response>) => (reply = r),
    waitUntil: (p: Promise<unknown>) => work.push(p),
  });
  const response = await (reply as Promise<Response> | null);
  await Promise.all(work);
  return response;
}

describe("what the service worker handles", () => {
  it.each([
    ["/", "navigate", "page"],
    ["/projects?session=1", "navigate", "page"],
    ["/api/docs", "navigate", null],
    ["/unknown", "navigate", null],
    ["/api/projects/tree", "cors", null],
    ["/ws", "cors", null],
    ["/projects", "cors", null],
    ["/assets/index-a1.js", "cors", "asset"],
    ["/assets/index-a1.js?v=2", "cors", null],
    ["/assets/../api/x", "cors", null],
    ["/icons/icon-192.png", "cors", "file"],
    ["/manifest.json", "cors", "file"],
    ["/sw.js", "cors", null],
  ])("%s (%s) -> %s", (path, mode, kind) => {
    expect(worker.kindOf(request(path, mode))).toBe(kind);
  });

  it("leaves other methods and other sites alone", () => {
    expect(worker.kindOf(request("/projects", "navigate", "POST"))).toBeNull();
    expect(
      worker.kindOf({ url: "https://other.example/assets/a.js", mode: "cors", method: "GET" })
    ).toBeNull();
  });

  it("keeps only plain 200 answers of the right type", () => {
    expect(worker.isKeepable(answer(INDEX), "page")).toBe(true);
    expect(worker.isKeepable(answer(INDEX, { status: 401 }), "page")).toBe(false);
    expect(worker.isKeepable(answer(INDEX, { redirected: true }), "page")).toBe(false);
    expect(worker.isKeepable(answer("x", { kind: "opaque" }), "page")).toBe(false);
    expect(worker.isKeepable(answer("{}", { type: "application/json" }), "page")).toBe(false);
    // The app page sent in place of a missing file.
    expect(worker.isKeepable(answer(INDEX), "asset")).toBe(false);
    expect(worker.isKeepable(js(), "asset")).toBe(true);
  });
});

describe("opening the app", () => {
  const online = () =>
    network.mockImplementation(async (r) => (urlOf(r).includes("/assets/") ? js() : answer(INDEX)));

  it("opens the stored shell for any page without a connection", async () => {
    online();
    await open("/projects");
    network.mockRejectedValue(new TypeError("offline"));
    const page = await open("/projects?session=7");
    expect(await page!.text()).toBe(INDEX);
    expect([...store.keys()].some((url) => url.includes("session="))).toBe(false);
  });

  it("opens the shell when only the proxy answers, but passes the pairing page through", async () => {
    online();
    await open("/projects");
    network.mockResolvedValue(answer("bad gateway", { status: 502 }));
    expect(await (await open("/projects"))!.text()).toBe(INDEX);

    network.mockResolvedValue(answer("enter the code", { status: 401 }));
    const pairing = await open("/projects");
    expect(pairing!.status).toBe(401);
    expect(await pairing!.text()).toBe("enter the code");
    network.mockRejectedValue(new TypeError("offline"));
    expect(await (await open("/projects"))!.text()).toBe(INDEX);
  });

  it("stops waiting for a hanging connection", async () => {
    online();
    await open("/projects");
    vi.useFakeTimers();
    let release = (_: Response) => {};
    network.mockReturnValue(new Promise((resolve) => (release = resolve)));
    let shown: Response | null = null;
    const opening = new Promise<void>((resolve) => {
      handlers.fetch!({
        request: request("/projects", "navigate"),
        respondWith: (r: Promise<Response>) => void r.then((x) => ((shown = x), resolve())),
        waitUntil: () => {},
      });
    });
    await vi.advanceTimersByTimeAsync(3900);
    expect(shown).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    await opening;
    vi.useRealTimers();
    expect(await shown!.text()).toBe(INDEX);
    release(answer(INDEX));
  });

  it("drops the files of an earlier build, and keeps the old shell if a file is missing", async () => {
    online();
    store.set(`${ORIGIN}/assets/index-old9.js`, js());
    await worker.keepShell(answer(INDEX));
    expect(store.has(`${ORIGIN}/assets/index-old9.js`)).toBe(false);
    expect(store.has(`${ORIGIN}/assets/index-new1.js`)).toBe(true);

    network.mockResolvedValue(answer("gone", { status: 404 }));
    await worker.keepShell(answer(INDEX.replace("new1", "newer2")));
    expect(await store.get(`${ORIGIN}/?app-shell`)!.clone().text()).toBe(INDEX);
  });

  it("without a stored shell the browser shows its own error", async () => {
    await expect(open("/projects")).rejects.toThrow("offline");
  });
});
