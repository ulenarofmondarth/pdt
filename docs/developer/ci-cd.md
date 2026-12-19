(github-workflows)=

# CI/CD

Workflows live in `.github/workflows`. The shared set-up steps (pnpm, Node.js, dependencies) are in the composite action `.github/actions/setup`.

(ci-workflow)=

## Dev CI (`dev.yml`)

Runs on every push to `dev`, on every pull request to `dev` or `main`, and as the first stage of a release. Its jobs run in parallel:

| Job             | Checks                                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Commit messages | commitlint over the pull request's commits (pull requests only)                                                                        |
| Typecheck       | TypeScript 7, then the TypeScript 6 fallback (see {ref}`typescript-compilers`)                                                         |
| Lint            | ESLint (warnings fail) and Prettier                                                                                                    |
| Unit tests      | the coverage gate; writes a coverage summary to the job page, uploads coverage to Codecov and keeps the HTML report as an artifact |
| Build           | builds the bundle and runs the CLI tests against it (`pnpm test:cli`); keeps `dist` as an artifact                                     |
| CI passed       | succeeds only if all of the above passed; use it as the required status check                                                          |

Superseded runs of the same pull request are cancelled.

## Docs (`docs-pdt-cli.yml`, `docs-pdt-developer.yml`)

Each documentation set has its own workflow, written by `@mondarth/create-docs` (see {ref}`building-the-docs`). Each builds its set on every pull request that changes it. The user guide's publishes it to docs.mondarth.com when the release workflow calls it with pdt's release tag, with the secret `MONDARTH_DOCS_KEY_PDT_CLI`; the developer guide's publishes it to GitHub Pages on each push to `main` that changes it. Both can be started by hand (**Actions**, the set's workflow, **Run workflow**): the user guide's for any versions, to correct a version's guide after its release; the developer guide's to publish it again, as when a Pages deployment fails.

(release-workflow)=

## Release (`release.yml`)

Runs on every push to `main`:

1. **CI**: the whole of Dev CI.
2. **Semantic release** (`pnpm release`): runs semantic-release in each package's directory in turn, with the package's `release.config.js`. Each is built by `packageRelease()` in `release.base.js` at the root, so every package is released the same way. For each package it:
   1. works out the next version from the commits since the package's last tag that change files in the package (semantic-release-monorepo filters them), where `fix`, `perf` and a runtime dependency's bump, `build(deps)`, give a patch, `feat` a minor, and `BREAKING CHANGE:` or `!` a major release, and stops if none warrants a release (a development tool's bump, `build(deps-dev)`, releases nothing);
   2. writes the release notes and the package's `CHANGELOG.md`;
   3. sets the version in the package's `package.json` (with `pnpm pkg set`), then builds what the release ships;
   4. commits `chore(release): <tag> [skip ci]` to `main` and tags it `<package name>-v<version>`, such as `@mondarth/pdt-v0.3.0`;
   5. publishes the package to npm, if it is published (see below);
   6. creates the GitHub release.

   pdt is not published to npm. Its release builds the user guide, as the release's version, and attaches it to the GitHub release as a zip.
3. **Bring dev up to date**, if anything was released: fast-forwards `dev` to the release commits. If it cannot, it merges the release into a branch of `dev`, `release/sync-<commit>`, and opens a pull request from that branch, never from `main`: the repository deletes a merged pull request's branch, and the release App may delete `main`.
4. **Publish the user guide**, if pdt was released: calls the user guide's workflow with pdt's release tag, which publishes it to docs.mondarth.com as that version.

It can also be started by hand from the Actions tab (**Release** > **Run workflow**, on `main`; other branches are skipped). That releases only if there are releasable commits.

The jobs that push to the protected branches authenticate as the release App (see {ref}`release-app`).

semantic-release runs in the package's directory, and `@semantic-release/git` commits only the files under it that changed, so everything a release changes must live in the package. That is why each package keeps its own `CHANGELOG.md`, and why the user guide is given pdt's version as it is built (`DOCS_VERSION`) rather than having it written into a file.

(npm-publishing)=

### Publishing to npm

`@mondarth/fvtt-resolver` is published to npm by its release, with `pnpm publish` (`publishCmd` in its `release.config.js`). There is no npm token. The release job has the `id-token: write` permission, and npm's [trusted publishing](https://docs.npmjs.com/trusted-publishers) accepts the workflow's OIDC token in its place. Under trusted publishing, npm records provenance for the package, linking each version to the workflow run and commit that built it. pnpm has published natively, without the npm CLI, since version 11. The trusted publisher is set up on npmjs.com (see {ref}`npm-trusted-publisher`).

`@semantic-release/npm` is not used: it runs `npm version`, which refuses to run in a workspace that requires pnpm.

To publish another package, give it `publishConfig.access: "public"`, a `repository` naming this repository and the package's directory, and a `publishCmd` in its release configuration. Then set up its trusted publisher.

:::{tip}
`pnpm release:dry-run` checks the semantic-release configuration locally without releasing anything.
:::

## Other workflows

- **CodeQL** (`codeql.yml`): code scanning of the TypeScript and of the workflows themselves, on pushes, pull requests and weekly.
- **Dependency review** (`dependency-review.yml`): fails pull requests that add dependencies with known vulnerabilities.
- **Dependabot** (`.github/dependabot.yml`): weekly grouped updates for npm and the GitHub Actions, raised against `dev`. Major updates of `@types/node`, which follows the Node.js baseline, are ignored; the baseline moves by hand.
- **Third-party actions** are pinned to a full commit SHA with the release in a comment (`uses: docker/build-push-action@<sha> # v7.4.0`), because a tag can be moved by whoever controls the action's repository. Dependabot updates the SHA and the comment together. GitHub's own `actions/*` and `github/*` actions use version tags. `tests/config/action-pins.test.ts` enforces this; to add an action, look up the commit of the release (`gh api repos/<owner>/<repo>/commits/<tag> --jq .sha`).

## Configuration tests

`tests/config/` (at the root of the repository) checks the tooling configuration, so mistakes show up in CI rather than at release time: the commitlint rules, the version bump in each package (pnpm, offline, nothing but the version changes), that the release notes render with the configured preset, that every package's release is wired the same way and known to the release workflow, the shape of the release workflow, and the action pins.
