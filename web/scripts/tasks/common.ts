import fs from "node:fs";
import path from "node:path";
import { decodeMap, decodeTeam } from "../../src/engine/load";
import type { MapData, MapJson, TeamData } from "../../src/engine/types";

/** Every map the app knows, in the picker's order. */
export const MAPS = ["haven", "lotus", "pearl", "split", "ascent"];

export const BUILD = path.resolve(process.env.CT_DATA_BUILD ?? path.join(__dirname, "..", "..", "..", "data", "build"));

export function loadMapNode(name: string): MapData {
  const j = JSON.parse(fs.readFileSync(path.join(BUILD, name, "map.json"), "utf8")) as MapJson;
  const b = fs.readFileSync(path.join(BUILD, name, "vis.bin"));
  return decodeMap(j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

export function loadTeamNode(map: MapData, id: string): TeamData {
  const meta = JSON.parse(fs.readFileSync(path.join(BUILD, map.map, "teams", `${id}.json`), "utf8"));
  const b = fs.readFileSync(path.join(BUILD, map.map, "teams", `${id}.bin`));
  return decodeTeam(map, meta, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

export function hasBuild(): boolean {
  return fs.existsSync(path.join(BUILD, "haven", "map.json"));
}

export function writeJson(name: string, data: unknown) {
  fs.writeFileSync(path.join(BUILD, name), JSON.stringify(data));
}
