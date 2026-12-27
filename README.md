# Tendrix Console

The Tendrix web console: site overview, history explorer, zone and profile editing, members.

Part of **Tendrix**. The specification, development plan and decisions are in
the main repository: [https://github.com/urwithajit9/tendrix](https://github.com/urwithajit9/tendrix).

## Status

Phase 4 — `docs/plan/phase-4-apps.md` **P4-T10**: sign-in, site overview
(APP-040), zone editor with a rule preview on the last week's readings
(APP-041), history explorer with CSV export (APP-042), plant profile editor
(APP-043), and members: list, invite (time-limited guests too) and remove
(APP-044).

```
npm install
npm run wasm                # Seed for the browser; needs Rust, wasm32-unknown-unknown and wasm-pack
npm test                    # Vitest + React Testing Library
npx playwright install chromium && npm run test:e2e
npm run dev                 # proxies /v1 to Canopy on localhost:8080
npm run openapi             # regenerate openapi/canopy.json and src/api/schema.d.ts from ../tendrix
```

Tokens are kept in memory only (never web storage or cookies), so reloading
the page signs you out.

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

## License

GNU Affero General Public License 3.0 only, see [LICENSE](LICENSE).
