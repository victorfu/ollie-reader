import { chooseSquad } from "./autoSquad";
import type { LevelSpec } from "../types";

self.onmessage = ({ data }: MessageEvent<{ level: LevelSpec; candidates: string[][] }>) => {
  const best = chooseSquad(data.level, data.candidates, (done, result) => {
    self.postMessage({ done, result });
  });
  self.postMessage({ finished: true, result: best });
};
