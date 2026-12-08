// APP-042: readings and events for a site, with CSV export.
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import type { Api } from "../api/client";
import { READING_KINDS } from "../api/types";
import { eventsCsv, pointsCsv, saveFile } from "../csv";

type KindName = keyof typeof READING_KINDS;

// <input type="datetime-local"> speaks local wall-clock minutes.
const toLocal = (unix: number) => {
  const d = new Date(unix * 1000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocal = (s: string) => Math.floor(new Date(s).getTime() / 1000);
const iso = (unix: number) => new Date(unix * 1000).toISOString();

type Props = {
  api: Api;
  siteId: string;
  save?: (name: string, text: string) => void;
  now?: () => number;
};

export function History({ api, siteId, save = saveFile, now = () => Math.floor(Date.now() / 1000) }: Props) {
  const [to, setTo] = useState(() => toLocal(now()));
  const [from, setFrom] = useState(() => toLocal(now() - 86_400));
  const [sensor, setSensor] = useState("1");
  const [kind, setKind] = useState<KindName>("moisture");
  const [res, setRes] = useState<"raw" | "hour">("raw");
  const [eventKind, setEventKind] = useState("");
  const window = () => ({ from: fromLocal(from), to: fromLocal(to) });

  const readings = useMutation({
    mutationFn: () => api.readings(siteId, { sensor: Number(sensor), kind: READING_KINDS[kind], ...window(), res }),
  });
  const events = useMutation({
    mutationFn: () => api.events(siteId, { ...window(), kind: eventKind || undefined }),
  });
  const submit = (m: { mutate: () => void }) => (e: FormEvent) => {
    e.preventDefault();
    m.mutate();
  };

  return (
    <section>
      <h2>History</h2>
      <label>
        From <input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} />
      </label>
      <label>
        To <input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} />
      </label>

      <form onSubmit={submit(readings)}>
        <h3>Readings</h3>
        <label>
          Sensor <input type="number" min={0} required value={sensor} onChange={(e) => setSensor(e.target.value)} />
        </label>
        <label>
          Kind{" "}
          <select value={kind} onChange={(e) => setKind(e.target.value as KindName)}>
            {Object.keys(READING_KINDS).map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Resolution{" "}
          <select value={res} onChange={(e) => setRes(e.target.value as "raw" | "hour")}>
            <option value="raw">raw</option>
            <option value="hour">hour</option>
          </select>
        </label>
        <button type="submit">Load readings</button>
        {readings.isError && <p role="alert">{problem(readings.error)}</p>}
        {readings.data && (
          <>
            <button type="button" onClick={() => save(`readings-${siteId}-sensor${sensor}-${kind}.csv`, pointsCsv(readings.data))}>
              Export readings CSV
            </button>
            <table aria-label="Readings">
              <thead>
                <tr><th>Time</th><th>Value</th><th>Min</th><th>Max</th><th>Count</th></tr>
              </thead>
              <tbody>
                {readings.data.map((p) => (
                  <tr key={p.at}>
                    <td>{iso(p.at)}</td><td>{p.value}</td><td>{p.min ?? ""}</td><td>{p.max ?? ""}</td><td>{p.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </form>

      <form onSubmit={submit(events)}>
        <h3>Events</h3>
        <label>
          Event kind <input value={eventKind} placeholder="all" onChange={(e) => setEventKind(e.target.value)} />
        </label>
        <button type="submit">Load events</button>
        {events.isError && <p role="alert">{problem(events.error)}</p>}
        {events.data && (
          <>
            <button type="button" onClick={() => save(`events-${siteId}.csv`, eventsCsv(events.data))}>
              Export events CSV
            </button>
            <table aria-label="Events">
              <thead>
                <tr><th>Time</th><th>Source</th><th>Kind</th></tr>
              </thead>
              <tbody>
                {events.data.map((e) => (
                  <tr key={e.id}>
                    <td>{iso(e.at)}</td><td>{e.source}</td><td>{e.kind}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </form>
    </section>
  );
}

function problem(e: Error): string {
  return "detail" in e && typeof e.detail === "string" ? `${e.message}: ${e.detail}` : e.message;
}
