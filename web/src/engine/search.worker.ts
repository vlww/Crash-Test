/// <reference lib="webworker" />
import { Searcher } from "./search";
import type { LibraryRoute, MapData, Route, Smoke, TeamData } from "./types";

let searcher: Searcher | null = null;
let key = "";

export interface SearchRequest {
  id: number;
  key: string;
  map?: MapData;
  team?: TeamData;
  route: Route;
  others: Route[];
  include: Uint8Array;
  smokes: Smoke[];
  library: LibraryRoute[];
  seed: number;
}

self.onmessage = (e: MessageEvent<SearchRequest>) => {
  const req = e.data;
  if (req.map && req.team && req.key !== key) {
    searcher = new Searcher(req.map, req.team);
    key = req.key;
  }
  if (!searcher) {
    (self as unknown as Worker).postMessage({ id: req.id, error: "no data" });
    return;
  }
  const res = searcher.run(req.route, req.include, req.smokes, req.library, { seed: req.seed, others: req.others });
  (self as unknown as Worker).postMessage({ id: req.id, result: res });
};
