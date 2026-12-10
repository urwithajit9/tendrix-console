//! The API `seed-wasm` and `seed-flutter` both expose (spec 08 §8.1–8.2).
//!
//! JSON text in, JSON text out, in the shapes Seed's own serde gives, so Rust,
//! Dart and JS see the same bytes for the same input. Every rule is Seed's or
//! Cambium's from the `core-v*` tag: nothing here decides anything itself.
//!
//! shortcut: this file is duplicated in tendrix-console/wasm and
//! tendrix-app/rust and must stay identical; move it into a shared crate in
//! the main repository (released by tag) if it grows past glue.

use core::fmt::Display;

use prost::Message;
use serde::{Deserialize, Serialize};
use tendrix_cambium::{Cambium, SiteConfig};
use tendrix_genome::v1;
use tendrix_seed::{
    Action, Alarm, Almanac, CloseReason, Command, Decision, MoistureReading, PlantProfile, Ts,
    WeatherOutlook, ZoneConfig, ZoneId, ZoneState,
};

#[derive(Deserialize)]
struct ValidateRequest {
    zones: Vec<ZoneConfig>,
    /// The site's own profiles, added to (or replacing) the built-in Almanac.
    #[serde(default)]
    profiles: Vec<PlantProfile>,
}

#[derive(Deserialize)]
struct PreviewRequest {
    zone: ZoneConfig,
    #[serde(default)]
    profiles: Vec<PlantProfile>,
    /// Moisture readings for the zone, in any order.
    history: Vec<MoistureReading>,
    /// One outlook for the whole slice: history does not carry the forecast.
    #[serde(default)]
    weather: WeatherOutlook,
    #[serde(default)]
    utc_offset_s: i32,
}

#[derive(Serialize)]
struct Step {
    at: Ts,
    decision: Decision,
}

/// Checks zones exactly as Cambium does before it will run them.
///
/// `request` is `{"zones": [ZoneConfig…], "profiles": [PlantProfile…]}`.
///
/// # Errors
/// The first problem found, in Cambium's words.
pub fn validate_zones(request: String) -> Result<(), String> {
    let req: ValidateRequest = parse(&request)?;
    engine(req.zones, req.profiles, 0).map(drop)
}

/// "What would have happened with these settings?" (APP-013, APP-041): runs
/// the zone's readings through Cambium, and so `decide_watering`, in time
/// order. Each pulse is taken to have run in full; Ask-mode suggestions are
/// not approved, so they water nothing.
///
/// `request` is `{"zone", "profiles", "history": [{"pct", "at"}…], "weather",
/// "utc_offset_s"}`; the answer is `[{"at", "decision"}…]`, one per reading.
///
/// # Errors
/// A malformed request, or a zone Cambium would refuse.
pub fn preview_rules(request: String) -> Result<String, String> {
    let mut req: PreviewRequest = parse(&request)?;
    req.history.sort_by_key(|r| r.at);
    let (zone, valve) = (req.zone.id, req.zone.valve);
    let mut cambium = engine(vec![req.zone], req.profiles, req.utc_offset_s)?;
    let mut steps = Vec::with_capacity(req.history.len());
    for reading in req.history {
        let now = reading.at;
        cambium.record_moisture(zone, reading.pct, now);
        for (_, decision) in cambium.tick(now, &req.weather).decisions {
            if let Decision::Water { duration_s, .. } = decision {
                let until = now + duration_s;
                cambium.on_action(now, &Action::OpenValve { valve, until });
                let ran = Action::CloseValve {
                    valve,
                    reason: CloseReason::Completed,
                    ran_s: duration_s,
                };
                cambium.on_action(until, &ran);
            }
            steps.push(Step { at: now, decision });
        }
    }
    serde_json::to_string(&steps).map_err(|e| e.to_string())
}

/// Decodes a Genome message into its Seed type, as JSON. `kind` is the
/// message name: Action, Alarm, Command, Decision, PlantProfile,
/// WeatherOutlook, ZoneConfig or ZoneState (`[zone id, state]`).
///
/// # Errors
/// An unsupported kind, bytes that are not that message, or a message Seed
/// refuses (an unknown enum value, a missing field).
pub fn decode_genome(kind: String, bytes: Vec<u8>) -> Result<String, String> {
    match kind.as_str() {
        "Action" => decode::<v1::Action, Action>(&kind, &bytes),
        "Alarm" => decode::<v1::Alarm, Alarm>(&kind, &bytes),
        "Command" => decode::<v1::Command, Command>(&kind, &bytes),
        "Decision" => decode::<v1::Decision, Decision>(&kind, &bytes),
        "PlantProfile" => decode::<v1::PlantProfile, PlantProfile>(&kind, &bytes),
        "WeatherOutlook" => decode::<v1::WeatherOutlook, WeatherOutlook>(&kind, &bytes),
        "ZoneConfig" => decode::<v1::ZoneConfig, ZoneConfig>(&kind, &bytes),
        "ZoneState" => decode::<v1::ZoneState, (ZoneId, ZoneState)>(&kind, &bytes),
        _ => Err(format!("unsupported Genome message '{kind}'")),
    }
}

fn decode<W, S>(kind: &str, bytes: &[u8]) -> Result<String, String>
where
    W: Message + Default,
    S: TryFrom<W> + Serialize,
    S::Error: Display,
{
    let wire = W::decode(bytes).map_err(|e| format!("not a valid {kind}: {e}"))?;
    let seed = S::try_from(wire).map_err(|e| e.to_string())?;
    serde_json::to_string(&seed).map_err(|e| e.to_string())
}

fn parse<'a, T: Deserialize<'a>>(request: &'a str) -> Result<T, String> {
    serde_json::from_str(request).map_err(|e| format!("invalid request: {e}"))
}

fn engine(
    zones: Vec<ZoneConfig>,
    profiles: Vec<PlantProfile>,
    utc_offset_s: i32,
) -> Result<Cambium, String> {
    let mut almanac = Almanac::builtin();
    for profile in profiles {
        almanac.upsert(profile)?;
    }
    let site = SiteConfig {
        utc_offset_s,
        ..SiteConfig::default()
    };
    Cambium::new(site, almanac, zones)
}
