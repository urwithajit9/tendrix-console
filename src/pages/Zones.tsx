// APP-041: edit a zone, and see what the new settings would have done with
// the last week's readings before saving them.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ApiError, type Api } from "../api/client";
import { READING_KINDS, type Profile, type Site, type Zone, type ZoneMode, type ZonePatch } from "../api/types";
import { summarise, type Seed } from "../seed";

const PREVIEW_DAYS = 7;

type Props = { api: Api; siteId: string; loadSeed: () => Promise<Seed>; now?: () => number };

export function Zones({ api, siteId, loadSeed, now = () => Math.floor(Date.now() / 1000) }: Props) {
  const site = useQuery({ queryKey: ["site", siteId], queryFn: () => api.site(siteId) });
  // The site's own ranges, not the plain Almanac: the hub decides with these.
  const profiles = useQuery({ queryKey: ["profiles", siteId], queryFn: () => api.profiles(siteId) });
  const seed = useQuery({ queryKey: ["seed"], queryFn: loadSeed, staleTime: Infinity });
  const [picked, setPicked] = useState<number | null>(null);

  const error = site.error ?? profiles.error ?? seed.error;
  if (error) return <p role="alert">{problem(error)}</p>;
  if (!site.data || !profiles.data || !seed.data) return <p>Loading zones…</p>;
  const zone = site.data.zones.find((z) => z.id === picked) ?? site.data.zones[0];
  if (!zone) return <p>This site has no zones yet.</p>;

  return (
    <section>
      <h2>Zones</h2>
      <label>
        Zone{" "}
        <select value={zone.id} onChange={(e) => setPicked(Number(e.target.value))}>
          {site.data.zones.map((z) => (
            <option key={z.id} value={z.id}>{z.name}</option>
          ))}
        </select>
      </label>
      <Editor key={zone.id} {...{ api, zone, now }} site={site.data} profiles={profiles.data} seed={seed.data} />
    </section>
  );
}

type EditorProps = { api: Api; site: Site; zone: Zone; profiles: Profile[]; seed: Seed; now: () => number };

function Editor({ api, site, zone, profiles, seed, now }: EditorProps) {
  // Only what was touched, so saving never writes back a value that somebody
  // else changed in the meantime.
  const [patch, setPatch] = useState<ZonePatch>({});
  const draft: Zone = { ...zone, ...patch };
  const qc = useQueryClient();

  const preview = useMutation({
    mutationFn: async () => {
      seed.validate(draft, profiles);
      const to = now();
      const history = await api.readings(site.id, {
        // Without `sensor_ids` (an older Canopy) the hub's own rule: sensor N for zone N.
        sensor: zone.sensor_ids?.[0] ?? zone.id,
        kind: READING_KINDS.moisture,
        from: to - PREVIEW_DAYS * 86_400,
        to,
        res: "raw",
      });
      const run = (z: Zone) => summarise(seed.preview(z, profiles, history, site));
      return { readings: history.length, before: run(zone), after: run(draft) };
    },
  });
  const save = useMutation({
    mutationFn: async () => {
      seed.validate(draft, profiles);
      await api.updateZone(site.id, zone.id, patch);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["site", site.id] });
      setPatch({});
    },
  });

  function edit(change: ZonePatch) {
    setPatch({ ...patch, ...change });
    // Both describe the settings as they were before this edit.
    preview.reset();
    save.reset();
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }
  type Numeric = "pulse_s" | "soak_s" | "max_daily_s" | "rain_skip_mm" | "heat_boost_at_c" | "heat_boost_pct";
  const number = (label: string, key: Numeric, min: number, max?: number, step: number | "any" = 1) => (
    <label>
      {label}{" "}
      <input
        type="number"
        required
        min={min}
        max={max}
        step={step}
        value={Number.isNaN(draft[key]) ? "" : draft[key]}
        onChange={(e) => edit({ [key]: e.target.valueAsNumber })}
      />
    </label>
  );
  const error = save.error ?? preview.error;

  return (
    <form onSubmit={submit}>
      <label>
        Name <input required value={draft.name} onChange={(e) => edit({ name: e.target.value })} />
      </label>
      <label>
        Plant{" "}
        <select value={draft.profile_key} onChange={(e) => edit({ profile_key: e.target.value })}>
          {!profiles.some((p) => p.key === draft.profile_key) && (
            <option value={draft.profile_key}>{draft.profile_key} (not in the Almanac)</option>
          )}
          {profiles.map((p) => (
            <option key={p.key} value={p.key}>{p.name}: {p.moisture_low}–{p.moisture_high} %</option>
          ))}
        </select>
      </label>
      <label>
        Mode{" "}
        <select value={draft.mode} onChange={(e) => edit({ mode: e.target.value as ZoneMode })}>
          <option value="watch">Watch: only tell me</option>
          <option value="ask">Ask: propose, water when approved</option>
          <option value="auto">Auto: water within the limits</option>
        </select>
      </label>
      {number("Watering pulse (s)", "pulse_s", 1)}
      {number("Soak between pulses (s)", "soak_s", 0)}
      {number("Most per day (s)", "max_daily_s", 1)}
      <Windows windows={draft.windows} onChange={(windows) => edit({ windows })} />
      <label>
        <input type="checkbox" checked={draft.outdoor} onChange={(e) => edit({ outdoor: e.target.checked })} /> Outdoors, where
        rain reaches it
      </label>
      {/* Seed ignores the forecast for an indoor zone. */}
      {draft.outdoor && number("Do not water if this much rain is forecast (mm)", "rain_skip_mm", 0, 500, "any")}
      {number("Water earlier on days that reach (°C)", "heat_boost_at_c", -20, 60, "any")}
      {number("How much earlier (points of moisture)", "heat_boost_pct", 0, 30, "any")}

      <button
        type="button"
        disabled={preview.isPending}
        onClick={(e) => e.currentTarget.form!.reportValidity() && preview.mutate()}
      >
        Preview on the last {PREVIEW_DAYS} days
      </button>
      <button type="submit" disabled={save.isPending}>Save</button>
      {error && <p role="alert">{problem(error)}</p>}
      {save.isSuccess && <p role="status">Saved and sent to the hub. If the hub is offline now, it gets this when it is back.</p>}

      {preview.data && preview.data.readings === 0 && (
        <p>No moisture readings in the last {PREVIEW_DAYS} days, so there is nothing to preview.</p>
      )}
      {preview.data && preview.data.readings > 0 && (
        <>
          <table aria-label="Preview">
            <thead>
              <tr><th></th><th>Waterings</th><th>Water in total</th><th>Times it would ask</th><th>Dry notices</th></tr>
            </thead>
            <tbody>
              {([["Saved settings", preview.data.before], ["These settings", preview.data.after]] as const).map(([name, s]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{s.waterings.length}</td><td>{s.total_s} s</td><td>{s.asks}</td><td>{s.notices}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {preview.data.after.waterings.length > 0 && (
            <ul aria-label="When these settings would have watered">
              {preview.data.after.waterings.map((w) => (
                <li key={w.at}>
                  {new Date(w.at * 1000).toLocaleString()}: {w.duration_s} s{w.emergency && " (critically dry)"}
                </li>
              ))}
            </ul>
          )}
          <p>
            Based on {preview.data.readings} recorded readings. They show the soil as it was really watered, so more or less
            water would have changed later readings. Rain forecasts are not included. A day starts at midnight{" "}
            {utc(site.utc_offset_s)}.
          </p>
        </>
      )}
    </form>
  );
}

type WindowsProps = { windows: Zone["windows"]; onChange: (w: Zone["windows"]) => void };

/** The hours in which watering may start. None means any hour. */
function Windows({ windows, onChange }: WindowsProps) {
  const hour = (w: Zone["windows"][number], i: number, key: "start_hour" | "end_hour", first: number) => (
    <select
      aria-label={`Window ${i + 1} ${key === "start_hour" ? "from" : "to"}`}
      value={w[key]}
      onChange={(e) => onChange(windows.map((old, n) => (n === i ? { ...old, [key]: Number(e.target.value) } : old)))}
    >
      {Array.from({ length: 24 }, (_, n) => n + first).map((h) => (
        // A window that ends when it starts would hold no hour at all.
        <option key={h} value={h} disabled={h === w[key === "start_hour" ? "end_hour" : "start_hour"]}>
          {String(h).padStart(2, "0")}:00
        </option>
      ))}
    </select>
  );
  return (
    <fieldset>
      <legend>Watering may start</legend>
      {windows.length === 0 && <p>At any time.</p>}
      {windows.map((w, i) => (
        <p key={i}>
          {hour(w, i, "start_hour", 0)} to {hour(w, i, "end_hour", 1)}{" "}
          <button type="button" aria-label={`Remove window ${i + 1}`} onClick={() => onChange(windows.filter((_, n) => n !== i))}>
            Remove
          </button>
        </p>
      ))}
      <button type="button" onClick={() => onChange([...windows, { start_hour: 5, end_hour: 9 }])}>Add a time window</button>
    </fieldset>
  );
}

function utc(offset_s: number): string {
  if (offset_s === 0) return "UTC";
  const m = Math.abs(offset_s) / 60;
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return `UTC${offset_s < 0 ? "−" : "+"}${two(m / 60)}:${two(m % 60)}`;
}

/** The WASM module throws its messages as plain strings. */
function problem(e: unknown): string {
  if (e instanceof ApiError && e.status === 403) return "Only the site's owner can change zones.";
  if (e instanceof ApiError) return e.detail ?? e.message;
  return e instanceof Error ? e.message : String(e);
}
