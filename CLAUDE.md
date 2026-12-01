# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A generator, not a library: `src/index.ts` introspects the installed `@yarnpkg/cli` and writes a bash completion script for Yarn (Berry) to `dist/completions-for-yarn.bash`. That `.bash` file is the only build artifact. The `main`/`module`/`types` fields in `package.json` point at `dist/index.*` files that are never emitted.

## Commands

Yarn 4 via Corepack (`yarnPath` points at the committed `.yarn/releases/*.cjs`). Run everything from the repo root: `lint`, `format`, `format-check` and `typecheck` resolve their target from `$INIT_CWD` (the directory Yarn was invoked from).

```bash
yarn install
yarn build          # node src/index.ts: deletes dist/ and regenerates the .bash file
yarn typecheck      # tsc --noEmit
yarn lint           # ESLint (typescript-eslint, type-checked)
yarn format-check   # Prettier
yarn dedupe --check --strategy highest
```

CI (`.github/workflows/tests.yml`) runs all five, on Node.js 26. There is no test suite: `vitest` is installed but there are no tests and no `test` script. To check a change, run `yarn build` and inspect or `source` the generated script.

`yarn build` runs TypeScript directly through Node's type stripping, so source must stay erasable-only (`erasableSyntaxOnly`: no `enum`, `namespace`, or parameter properties). The build also prints large `console.dir` debug dumps of the CLI; that output is expected.

## TypeScript constraints

- CI typechecks against TypeScript 5.8, 5.9 and 6.0 (`yarn up typescript@<v>` in a matrix), so code must compile on 5.8.
- `typescript` is held below 7 (see `.github/renovate.json5`): `typescript-eslint` does not support TS 7 and `yarn lint` crashes with it.
- Relative imports use the `.ts` extension (`./utils/index.ts`); `verbatimModuleSyntax` requires `import type` for type-only imports; `noUncheckedIndexedAccess` is on.
- Prettier: no semicolons, single quotes (from `@aryaemami59/prettier-config`).

## Architecture

All logic runs at module top level in `src/index.ts` (top-level `await`); `src/utils/` holds small string builders re-exported from `src/utils/index.ts`.

1. **Load the CLI.** `Configuration.findRcFiles` finds `.yarnrc.yml` files; `getCli` is created with the cwd of the one in the current directory, and `cli.definitions()` yields every command, sorted by path.
2. **Build the command tree.** `commandMap` is keyed by the command path without the leading `yarn` (`"config get"`). Each definition adds its flags to its own node and registers each path segment as a subcommand of its parent, so intermediate nodes like `config` know their children even when they also have their own definition.
3. **Emit bash.** `createLines()` writes one function per `commandMap` node, named by `toFuncName` (`"config get"` → `_yarn_config_get`). It completes subcommands by default and flags when the current word starts with `-`.
4. **Dispatch.** `_yarn_completion` walks `words`, skipping flag words, to build the target function name and calls it if `declare -f` finds it, else falls back to the top-level `_yarn`. It is registered for both `yarn` and `y`, and relies on `bash-completion`'s `_get_comp_words_by_ref`.

Hand-written special cases live inside `createLines()`:

- `workspace` nodes are skipped and replaced by a dynamic `_yarn_workspace` that runs `yarn workspaces list --json` piped into the `json` CLI (`json -ga`) at completion time. The dispatcher skips `words[2]`, the workspace name, when routing `yarn workspace <name> <cmd...>`.
- `yarn set version` gets extra subcommands (`latest`, `berry`, `stable`, `canary`, `classic`, `self`) that the CLI does not define.

## Repository conventions

- Community health files (Code of Conduct, security, support, issue and PR templates, funding) are inherited from the account-level `aryaemami59/.github` repo. Only `.github/CONTRIBUTING.md` is local. Do not add local copies: a local `ISSUE_TEMPLATE/` folder disables all the default templates.
- Renovate (`.github/renovate.json5`) keeps npm deps and GitHub Actions current. Actions are pinned to commit SHAs with a `# vX.Y.Z` comment.
- Commit subjects follow Conventional Commits (`chore:`, `ci:`, `docs:`, `refactor:`), with code references in backticks.
