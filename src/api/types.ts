// The resource shapes, from Canopy's own OpenAPI document (CLD-030).
// Regenerate with `npm run openapi`; never edit schema.d.ts by hand.
import type { components } from "./schema";

type S = components["schemas"];
export type Site = S["Site"];
export type Zone = S["Zone"];
export type Device = S["Device"];
export type Safety = S["Safety"];
export type AlarmView = S["AlarmView"];
export type Point = S["Point"];
export type Event = S["Event"];
export type Profile = S["Profile"];
export type ZoneMode = S["ZoneMode"];
/** Mirrors `sites::ZonePatch`, which is not in the document: what a PATCH may change. */
export type ZonePatch = Partial<Pick<Zone, "name" | "profile_key" | "mode" | "pulse_s" | "soak_s" | "max_daily_s"
  | "outdoor" | "windows" | "rain_skip_mm" | "heat_boost_at_c" | "heat_boost_pct">>;

// shortcut: Canopy's document has no schemas for /v1/auth/* or per-path
// responses yet, so this mirrors `routes::Session` by hand; generate it once
// canopy-api adds it to openapi.rs.
export type Session = {
  access_token: string;
  expires_in: number;
  refresh_token: string;
  token_type: string;
  email_verified: boolean;
};

// Mirrors the `reading_kind` table (canopy-db migration 0001), which is not
// in the OpenAPI document.
export const READING_KINDS = {
  moisture: 1,
  soil_temp: 2,
  air_temp: 3,
  humidity: 4,
  lux: 5,
  co2: 6,
  flow: 7,
  tank_level: 8,
  battery: 9,
  rssi: 10,
  leak: 11,
} as const;

export type ReadingsQuery = { sensor: number; kind: number; from: number; to: number; res: "raw" | "hour" };
export type EventsQuery = { from: number; to: number; kind?: string };

// shortcut: POST /v1/sites/{id}/members has no request schema in Canopy's
// document; this mirrors `sites::NewMember` by hand until openapi.rs adds it.
export type Role = "owner" | "member" | "guest";
export type Invite = { email: string; role: Role; expires_at?: number };
/** Mirrors `sites::Member`. A past `expires_at` is listed, not hidden. */
export type Member = { account_id: string; email: string; role: Role; expires_at: number | null };
