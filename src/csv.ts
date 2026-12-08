// APP-042: CSV export (RFC 4180).
import type { Event, Point } from "./api/types";

type Cell = string | number | null | undefined;

function cell(v: Cell): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  // A spreadsheet runs text starting with these as a formula; event kinds and
  // bodies are data from devices, so they must not become one.
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function toCsv(header: string[], rows: Cell[][]): string {
  return [header, ...rows].map((r) => r.map(cell).join(",") + "\r\n").join("");
}

const iso = (unix: number) => new Date(unix * 1000).toISOString();

export const pointsCsv = (points: Point[]) =>
  toCsv(
    ["time", "value", "min", "max", "count"],
    points.map((p) => [iso(p.at), p.value, p.min, p.max, p.count]),
  );

function decode(b64: string): string {
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  } catch {
    return b64;
  }
}

export const eventsCsv = (events: Event[]) =>
  toCsv(
    ["time", "source", "kind", "body"],
    events.map((e) => [iso(e.at), e.source, e.kind, decode(e.body_b64)]),
  );

/** Hand a file to the browser's download. */
export function saveFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}
