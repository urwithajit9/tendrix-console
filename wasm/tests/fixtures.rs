//! P4-T01: every case in `fixtures.json` — the set shared with
//! `tendrix-app/rust` — gives exactly the expected result from Rust.
#![allow(clippy::unwrap_used, clippy::panic, clippy::indexing_slicing)]

use seed_wasm::api::{decode_genome, preview_rules, validate_zones};
use serde_json::Value;

fn cases(function: &str) -> Vec<Value> {
    let all: Value = serde_json::from_str(include_str!("fixtures.json")).unwrap();
    let cases = all[function].as_array().unwrap().clone();
    assert!(!cases.is_empty(), "no fixtures for {function}");
    cases
}

/// A request is either JSON to send as text, or text sent as it is.
fn request(case: &Value) -> String {
    match &case["request"] {
        Value::String(raw) => raw.clone(),
        json => json.to_string(),
    }
}

/// `expect` is `{"ok": value}` or `{"err": "start of the message"}`.
fn check(case: &Value, got: Result<Value, String>) {
    let name = &case["name"];
    let expect = &case["expect"];
    match (got, &expect["err"]) {
        (Ok(v), Value::Null) => assert_eq!(v, expect["ok"], "{name}"),
        (Err(e), Value::String(start)) => {
            assert!(e.starts_with(start.as_str()), "{name}: got error {e:?}");
        }
        (got, _) => panic!("{name}: got {got:?}, expected {expect}"),
    }
}

fn hex(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}

#[test]
fn zone_validation_gives_the_shared_results() {
    for case in cases("validate_zones") {
        check(&case, validate_zones(request(&case)).map(|()| Value::Null));
    }
}

#[test]
fn rule_preview_gives_the_shared_results() {
    for case in cases("preview_rules") {
        let got = preview_rules(request(&case)).map(|out| serde_json::from_str(&out).unwrap());
        check(&case, got);
    }
}

#[test]
fn genome_decode_gives_the_shared_results() {
    for case in cases("decode_genome") {
        let kind = case["kind"].as_str().unwrap().to_owned();
        let got = decode_genome(kind, hex(case["hex"].as_str().unwrap()))
            .map(|out| serde_json::from_str(&out).unwrap());
        check(&case, got);
    }
}
