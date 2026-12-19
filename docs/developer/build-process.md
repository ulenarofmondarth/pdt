(build-process)=

# Build Process

(repository-layout)=

## Repository layout

The repository is a [pnpm workspace](https://pnpm.io/workspaces). Each package lives in a directory of its own under `packages/`:

| Directory | What it holds |
| --- | --- |
| `packages/pdt` | The {program}`pdt` command line tool (`@mondarth/pdt`): its source, tests, test data, messages and build configuration |
| `packages/fvtt-resolver` | `@mondarth/fvtt-resolver`, the library that works out which versions of Foundry VTT, systems and modules go together, published to npm on its own (see [](fvtt-resolver/index.md)) |
| the root | What the whole repository shares: the workspace (`package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`), the TypeScript, ESLint, Prettier and Vitest settings, the git hooks, commitlint and semantic-release, the workflows, these docs, and `tests/`, which checks that tooling |

Paths in the developer documentation about {program}`pdt`'s code, such as `src/main.ts` or `tests/unit/`, are relative to `packages/pdt`.

Run the scripts from the root. Most run in every package (`pnpm -r`); `build:watch`, `dev:link` and `dev:unlink` run in `packages/pdt`. To run a script in one package only, use `pnpm --filter @mondarth/pdt <script>`. A package depends on another in the workspace with `"workspace:*"`, so it always uses the copy in the repository.

Running the build is as simple as `pnpm build`. This invokes {program}`vite` and it does all the heavy lifting.

`pnpm build:watch` builds, then rebuilds whenever a source file changes, for running your working copy as `pdt` (see {ref}`running-development-version`). Every build, including each rebuild, makes `dist/index.js` executable, so it also runs as a program of its own through its `#!` line.

## Typescript configuration

`tsconfig.base.json` at the root holds the compiler options every package shares. Each package's `tsconfig.json` extends it and adds its own `paths` (see {ref}`shortform-paths`); the root `tsconfig.json` covers the repository's own tooling (`tests/`, `scripts/` and the configuration files). {command}`pnpm typecheck` checks the root, then each package.

The shared options run the compiler in `strict` mode with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `noImplicitOverride` enabled. It targets `esnext` with `lib: ["esnext"]`; the `dom` library is deliberately left out because {program}`pdt` runs on Node, so accidental use of browser globals fails the type check.

The compiler never emits files (`noEmit`); {program}`vite` produces the build output.

`allowJs` is enabled because the root's tooling tests import `release.config.js`, which semantic-release needs as JavaScript. There is no JavaScript in `src/`.

(typescript-compilers)=

### Compiler versions

Two TypeScript compilers are installed:

- **TypeScript 7** (the native compiler) is installed as `typescript7` and provides the {command}`tsc` binary.
- **TypeScript 6** is installed under the name `typescript` (an alias for `@typescript/typescript6`) and provides the {command}`tsc6` binary. It is a fallback for tools that import the compiler's JavaScript API, which TypeScript 7 does not ship.

| Stage | Compiler |
| --- | --- |
| {command}`pnpm typecheck`, the pre-commit hook, the CI type check | TypeScript 7 ({command}`tsc`) |
| {command}`pnpm typecheck:fallback` (CI only, keeps the fallback honest) | TypeScript 6 ({command}`tsc6`) |
| ESLint (`typescript-eslint`), `typedoc`, the paraglide plugin | TypeScript 6 (via `import 'typescript'`) |
| {command}`pnpm build` and {command}`pnpm test` | Neither; {program}`vite` and {program}`vitest` strip types with Oxc (through Rolldown) |

```{todo}
Remove the TypeScript 6 fallback once `typescript-eslint`, `typedoc` and paraglide support TypeScript 7 natively.
```

(shortform-paths)=

### Short-form Paths

In `tsconfig.json` the entry `"paths"` (see [Paths](https://www.typescriptlang.org/tsconfig/#paths)) provides mappings from a shortened form to a longer form. Besides providing brevity these also account for arbitrary relative paths. So referring to `@/constants` will resolve to `src/constants` regardless of where the enclosing source file is in the `src` structure. This saves a lot of `import constants from '../../../constants'` along with having to maintain these relative paths if refactoring moves the file.

Paths defined in `tsconfig.json` are used by the typescript transpiler (and consequently any language server).

These `paths` are also used during testing (see [](testing.md))

The paths are repeated in `vite.config.ts` for use during the build.

`packages/pdt` uses `@mondarth/fvtt-resolver` from the workspace (`"workspace:*"`), and its `tsconfig.json` maps the package and its `/sources` export to the resolver's source. So the type check, the tests, ESLint and the pre-commit hook read the resolver as it is in the working copy, with no build of it first. The build must not: in `vite.config.ts` the externals plugin comes before the paths plugin, so the bundle imports the published package (`import … from "@mondarth/fvtt-resolver/sources"`) rather than copying its source in. {command}`pnpm build` builds the resolver before {program}`pdt`, as {program}`pdt` depends on it, so the built CLI finds it.

### Version

`pdt --version` reports the version in `packages/pdt/package.json`. `vite.config.ts` reads it when the build (or a test run) starts and writes it into the bundle as `__PDT_VERSION__` (declared in `src/build-constants.d.ts`). Left to itself, yargs would look for a `package.json` above its own installed copy, which finds the right one only by chance of where pnpm puts its packages.

(building-the-docs)=

## Documentation

The documentation is two sets, each set up by `@mondarth/create-docs` ([Mondarth/docs](https://github.com/Mondarth/docs)):

| Set | Folder | Published |
| --- | --- | --- |
| `pdt/cli`, the user guide | `packages/pdt/docs/` | to [docs.mondarth.com](https://docs.mondarth.com/pdt/cli/latest/), at each release of pdt, a guide for each version |
| `pdt/developer`, this guide | `docs/` | to GitHub Pages, at each push to `main` that changes it |

Both are written in [MyST Markdown](https://mystmd.org) and built with mystmd, in Mondarth's toolchain image (`ghcr.io/mondarth/myst`), with its site template, renderer and plugins. Docker is the only requirement: nothing of it is installed on your machine or added to the Node project.

| Command | What it does |
| --- | --- |
| {command}`pnpm docs:cli:build`, {command}`pnpm docs:developer:build` | Builds a set's HTML into its `_build/html`. |
| {command}`pnpm docs:cli:dev`, {command}`pnpm docs:developer:dev` | Serves a live preview on <http://localhost:8000> that reloads on every change. Stop it with {kbd}`Ctrl+C`. |

A build fails on anything mystmd warns of, or that Mondarth's renderer cannot render, so a broken cross-reference fails it locally and in CI. A set's `myst.yml` lists its pages (`project.toc`): a page left out is not built. Its substitutions, such as {{pdt}}, are in its manifest, `mondarth-docs.json`. The two sets link to each other by their published addresses, and each keeps its own copy of the glossary.

The toolchain image is used at its major version: {command}`docker compose -f <folder>/compose.yaml pull` fetches its newest. {command}`pnpm exec create-docs --dir <folder>` brings a set's generated files (its compose file, workflow and scripts) up to date.
