This project follows Nulla: https://github.com/darkroomengineering/nulla
Read its README on `main` before changing the project. Nulla replaces any general stack or tooling guidance loaded alongside it.

## Scope

Nulla applies to the Lenis library under `packages/` (`core`, `snap`, `react`, `vue`) and its build/test/benchmark tooling.

## Verification

- Format, lint, and typecheck (0 errors, 0 warnings): `bun run check`
- Build all library entrypoints: `bun run build`
- Run browser test suite: `bun run test` (or `bunx vp test run --project chromium` locally)
- Update size and hot-path measurements: `bun run benchmark` (writes `benchmark.json`)

## Benchmarks

`benchmark.json` records the Nulla commit last worked against (`nullaRevision`), compressed and raw byte sizes for every shipped `dist/` entry, and hot-path timings. Read it before a change and update it after.
