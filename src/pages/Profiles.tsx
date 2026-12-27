// APP-043: this site's own version of a plant profile. The hub decides with it
// in place of the built-in one, for every zone that grows the plant.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ApiError, type Api } from "../api/client";
import type { Profile, Zone } from "../api/types";

type Limit = Exclude<keyof Profile, "key" | "name">;
const LIMITS: [Limit, Limit, string][] = [
  ["moisture_low", "moisture_high", "soil moisture (%)"],
  ["temp_min_c", "temp_max_c", "air temperature (°C)"],
  ["humidity_min", "humidity_max", "air humidity (%)"],
];

type Props = { api: Api; siteId: string };

export function Profiles({ api, siteId }: Props) {
  const site = useQuery({ queryKey: ["site", siteId], queryFn: () => api.site(siteId) });
  const almanac = useQuery({ queryKey: ["almanac"], queryFn: () => api.almanac() });
  const profiles = useQuery({ queryKey: ["profiles", siteId], queryFn: () => api.profiles(siteId) });
  const [picked, setPicked] = useState<string | null>(null);

  const error = site.error ?? almanac.error ?? profiles.error;
  if (error) return <p role="alert">{problem(error)}</p>;
  if (!site.data || !almanac.data || !profiles.data) return <p>Loading plants…</p>;
  // A plant that grows here is the likely one to edit.
  const profile =
    profiles.data.find((p) => p.key === (picked ?? site.data.zones[0]?.profile_key)) ?? profiles.data[0];
  if (!profile) return <p>Canopy lists no plants.</p>;
  const builtin = (key: string) => almanac.data.find((p) => p.key === key);

  return (
    <section>
      <h2>Plants</h2>
      <label>
        Plant{" "}
        <select value={profile.key} onChange={(e) => setPicked(e.target.value)}>
          {profiles.data.map((p) => (
            <option key={p.key} value={p.key}>{p.name}{!same(p, builtin(p.key)) && " (changed for this site)"}</option>
          ))}
        </select>
      </label>
      <Editor
        key={profile.key}
        {...{ api, siteId, profile }}
        builtin={builtin(profile.key)}
        zones={site.data.zones.filter((z) => z.profile_key === profile.key)}
      />
    </section>
  );
}

type EditorProps = { api: Api; siteId: string; profile: Profile; builtin?: Profile; zones: Zone[] };

function Editor({ api, siteId, profile, builtin, zones }: EditorProps) {
  const [draft, setDraft] = useState(profile);
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () => api.saveProfile(siteId, draft),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profiles", siteId] }),
  });

  function edit(next: Profile) {
    setDraft(next);
    save.reset();
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }
  const number = (label: string, key: Limit, attrs: { min?: number; max?: number }) => (
    <label>
      {label}{" "}
      <input
        type="number"
        required
        step="any"
        {...attrs}
        value={Number.isNaN(draft[key]) ? "" : draft[key]}
        onChange={(e) => edit({ ...draft, [key]: e.target.valueAsNumber })}
      />
    </label>
  );
  const upsideDown = LIMITS.find(([low, high]) => draft[low] >= draft[high]);

  return (
    <form onSubmit={submit}>
      <label>
        Name <input required maxLength={100} value={draft.name} onChange={(e) => edit({ ...draft, name: e.target.value })} />
      </label>
      {LIMITS.map(([low, high, what]) => {
        const percent = low === "temp_min_c" ? {} : { min: 0, max: 100 };
        return (
          <div key={low}>
            {number(`Lowest ${what}`, low, percent)}
            {number(`Highest ${what}`, high, percent)}
          </div>
        );
      })}
      <p>
        {zones.length > 0
          ? `This changes when these zones are watered: ${zones.map((z) => z.name).join(", ")}.`
          : "No zone here grows this plant."}
      </p>
      {upsideDown && <p role="alert">The lowest {upsideDown[2]} has to be below the highest.</p>}
      <button type="submit" disabled={save.isPending || !!upsideDown}>Save for this site</button>
      {builtin && !same(draft, builtin) && (
        <button type="button" onClick={() => edit(builtin)}>Fill in the Almanac's values</button>
      )}
      {save.error && <p role="alert">{problem(save.error)}</p>}
      {save.isSuccess && <p role="status">Saved and sent to the hub. If the hub is offline now, it gets this when it is back.</p>}
    </form>
  );
}

function same(a: Profile, b?: Profile): boolean {
  return !!b && (Object.keys(a) as (keyof Profile)[]).every((k) => a[k] === b[k]);
}

function problem(e: unknown): string {
  if (e instanceof ApiError && e.status === 403) return "Only the site's owner can change plants.";
  if (e instanceof ApiError) return e.detail ?? e.message;
  return e instanceof Error ? e.message : String(e);
}
