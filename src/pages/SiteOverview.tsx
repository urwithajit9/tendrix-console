// APP-040: all zones, devices and the safety state of one site. Every status
// is in words, never colour alone (APP-024).
import { useQuery } from "@tanstack/react-query";
import type { Api } from "../api/client";
import type { AlarmView, Site } from "../api/types";

const time = (unix: number) => new Date(unix * 1000).toLocaleString();

function alarm(a: AlarmView): string {
  const { kind, ...rest } = a;
  const detail = Object.entries(rest).map(([k, v]) => `${k} ${v}`).join(", ");
  return `${kind.replaceAll("_", " ")}${detail ? ` (${detail})` : ""}`;
}

function safety(site: Site): string {
  const s = site.safety;
  // `at: null` means Heartwood has never been heard from: unknown, not safe.
  if (s.at === null || s.at === undefined) return "Safety state unknown: no report from the hub's safety engine.";
  if (s.locked_out) return `Locked out: ${alarm(s.locked_out)}. Watering is blocked until someone checks the site.`;
  return `Watering permitted (as of ${time(s.at)}).`;
}

function hold(until: number | null | undefined): string | null {
  if (until === null || until === undefined) return null;
  return until === 0 ? "On hold until resumed." : `On hold until ${time(until)}.`;
}

export function SiteOverview({ api, siteId }: { api: Api; siteId: string }) {
  const q = useQuery({ queryKey: ["site", siteId], queryFn: () => api.site(siteId) });
  if (q.isPending) return <p>Loading site…</p>;
  if (q.isError) return <p role="alert">{q.error.message}</p>;
  const site = q.data;
  const s = site.safety;

  return (
    <section>
      <h2>{site.name}</h2>
      <p role="status">{safety(site)}</p>
      {hold(site.hold_until) && <p>{hold(site.hold_until)}</p>}
      {site.away && <p>Away mode is on.</p>}
      <p>
        Supply {s.supply_on ? "on" : "off"}. Open valves: {s.open_valves.join(", ") || "none"}. Wet sensors:{" "}
        {s.wet_sensors.join(", ") || "none"}. Faulted valves: {s.faulted_valves.join(", ") || "none"}.
      </p>

      <table aria-label="Zones">
        <thead>
          <tr><th>Zone</th><th>Mode</th><th>Moisture</th><th>Now</th><th>Watered today</th></tr>
        </thead>
        <tbody>
          {site.zones.map((z) => (
            <tr key={z.id}>
              <th scope="row">{z.name}</th>
              <td>{z.mode}</td>
              <td>
                {z.state.moisture_pct == null ? "no reading" : `${z.state.moisture_pct.toFixed(1)} %`}
                {z.state.moisture_stale && " (stale)"}
              </td>
              <td>{z.state.watering_now ? "watering" : z.state.in_cycle ? "soaking" : "idle"}</td>
              <td>{z.state.watered_today_s} s of {z.max_daily_s} s</td>
            </tr>
          ))}
        </tbody>
      </table>

      <table aria-label="Devices">
        <thead>
          <tr><th>Device</th><th>Kind</th><th>Status</th><th>Last seen</th><th>Firmware</th></tr>
        </thead>
        <tbody>
          {site.devices.map((d) => (
            <tr key={d.id}>
              <th scope="row">{d.name}</th>
              <td>{d.kind}</td>
              <td>{d.online ? "online" : "offline"}</td>
              <td>{d.last_seen == null ? "never" : time(d.last_seen)}</td>
              <td>{d.fw_version}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
