/// <reference lib="webworker" />
import { Searcher } from "./search";
import { bestWays } from "./ways";
import type { LibraryRoute, MapData, Route, Smoke, TeamData, TrapZone } from "./types";

let searcher: Searcher | null = null;
let map: MapData | null = null;
let key = "";

export interface SearchRequest {
  id: number;
  kind?: "improve" | "ways";
  key: string;
  map?: MapData;
  team?: TeamData;
  route: Route;
  others: Route[];
  include: Uint8Array;
  smokes: Smoke[];
  library: LibraryRoute[];
  /** for "ways": every route to try, with its site, and the route you have now */
  routes?: (Route & { site: string })[];
  current?: (Route & { site: string }) | null;
  /** setup areas to avoid (Beat this setup) */
  traps?: TrapZone[];
  seed: number;
}

self.onmessage = (e: MessageEvent<SearchRequest>) => {
  const req = e.data;
  if (req.map && req.team && req.key !== key) {
    searcher = new Searcher(req.map, req.team);
    map = req.map;
    key = req.key;
  }
  if (!searcher || !map) {
    (self as unknown as Worker).postMessage({ id: req.id, error: "no data" });
    return;
  }
  searcher.traps = req.traps ?? [];
  if (req.kind === "ways") {
    const res = bestWays(searcher, map, req.routes ?? [], req.include, req.current ?? null);
    (self as unknown as Worker).postMessage({ id: req.id, ways: res });
    return;
  }
  const res = searcher.run(req.route, req.include, req.smokes, req.library, { seed: req.seed, others: req.others });
  (self as unknown as Worker).postMessage({ id: req.id, result: res });
};
