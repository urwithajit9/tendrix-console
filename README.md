# Tendrix Console

The Tendrix web console: site overview, history explorer, zone and profile editing, members.

Part of **Tendrix**. The specification, development plan and decisions are in
the main repository: [https://github.com/urwithajit9/tendrix](https://github.com/urwithajit9/tendrix) (private).

## Status

Not started. Phase 4 — `docs/plan/phase-4-apps.md` **P4-T10** (and the WASM half of P4-T01).

## Layout (planned)

```
tendrix-console/
├── src/         React + TypeScript (Vite, TanStack Query, charts)
├── wasm/        thin wasm-bindgen crate over tendrix-seed (validation, rule preview)
└── tests/       Playwright
```

## Stack

React + TypeScript (Vite), TanStack Query, ECharts (or similar), `wasm-bindgen`. Spec: `docs/spec/08-apps.md` §8.2.

## Shared code

`wasm/` depends on `tendrix-seed` from the main repository by tag (`core-vX.Y.Z`). TypeScript API types are generated from Canopy's OpenAPI; Genome types from `genome/` at the same tag.
