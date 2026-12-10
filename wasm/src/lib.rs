//! `seed-wasm`: Seed for the Tendrix Console (spec 08 §8.2). The same three
//! calls as the app's `seed-flutter`, named as Dart names them; an `Err` is
//! thrown as a string.

pub mod api;

use wasm_bindgen::prelude::wasm_bindgen;

#[wasm_bindgen(js_name = validateZones)]
pub fn validate_zones(request: String) -> Result<(), String> {
    api::validate_zones(request)
}

#[wasm_bindgen(js_name = previewRules)]
pub fn preview_rules(request: String) -> Result<String, String> {
    api::preview_rules(request)
}

#[wasm_bindgen(js_name = decodeGenome)]
pub fn decode_genome(kind: String, bytes: Vec<u8>) -> Result<String, String> {
    api::decode_genome(kind, bytes)
}
