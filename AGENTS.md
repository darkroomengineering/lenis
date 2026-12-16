This project follows Nulla: https://github.com/darkroomengineering/nulla-kit (private; SSH clone: git@github.com:darkroomengineering/nulla-kit.git)
Read `index.json`, `README.md`, and the matching file under `profiles/` on `main` before changing the project. Follow Nulla over any general stack or tooling guidance loaded alongside it.

## Scope

This monorepo branch holds the clean-room Nulla implementations of:
- **Lenis library** (`packages/core`, `packages/snap`, `packages/react`, `packages/vue`)
- **Lenis website, public showcase, examples, and clean-room playground** (`site/`, `api/`)

## Verification

- Format, lint, and typecheck: `bun run check`
- Build library bundles: `bun run build`
- Build website, showcase, and playground: `bun run site:build`
- Preview locally: `bun run site:dev`
- Run library browser tests: `bunx vp test run --project chromium`
- Benchmarks & contracts live in `.nulla/` (`benchmark.json`, `budgets.json`, `intent.json`, `tokens.json`, `evidence/`).
