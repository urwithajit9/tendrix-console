// Seed's own rules in the browser (spec 08 §8.2), from wasm/. The Console
// decides nothing about watering itself: it asks the code the hub runs.
import type { Point, Profile, Site, Zone } from "./api/types";

export type Decision =
  | { Hold: { reason: string } }
  | { Water: { duration_s: number; pct: number; emergency: boolean } }
  | { Suggest: { duration_s: number; pct: number } }
  | { Notify: { pct: number } };
export type Step = { at: number; decision: Decision };

export type Seed = {
  /** Throws, in Cambium's words, if the hub would refuse the zone. */
  validate(zone: Zone, profiles: Profile[]): void;
  /** What Cambium would have decided at each reading. */
  preview(zone: Zone, profiles: Profile[], history: Point[], site: Site): Step[];
};

/** Canopy's zone in the shape of `seed::ZoneConfig`: modes are capitalised there. */
function config({ state: _, sensor_ids: __, mode, ...zone }: Zone) {
  return { ...zone, mode: mode[0]!.toUpperCase() + mode.slice(1) };
}

export async function loadSeed(): Promise<Seed> {
  const wasm = await import("../wasm/pkg/web/seed_wasm");
  await wasm.default();
  return {
    validate: (zone, profiles) => wasm.validateZones(JSON.stringify({ zones: [config(zone)], profiles })),
    preview: (zone, profiles, history, site) =>
      JSON.parse(
        wasm.previewRules(
          JSON.stringify({
            zone: config(zone),
            profiles,
            history: history.map((p) => ({ at: p.at, pct: p.value })),
            utc_offset_s: site.utc_offset_s,
          }),
        ),
      ) as Step[],
  };
}

export type Summary = { waterings: { at: number; duration_s: number; emergency: boolean }[]; total_s: number; asks: number; notices: number };

/** A zone that stays dry asks at every reading; people are asked once. */
export function summarise(steps: Step[]): Summary {
  const starts = (kind: "Suggest" | "Notify") =>
    steps.filter((s, i) => kind in s.decision && !(i > 0 && kind in steps[i - 1]!.decision)).length;
  const waterings = steps.flatMap(({ at, decision }) => ("Water" in decision ? [{ at, ...decision.Water }] : []));
  return {
    waterings,
    total_s: waterings.reduce((sum, w) => sum + w.duration_s, 0),
    asks: starts("Suggest"),
    notices: starts("Notify"),
  };
}
