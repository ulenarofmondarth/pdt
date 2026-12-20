/**
 * Sets the release version in the package's package.json. This replaces @semantic-release/npm,
 * which runs `npm version`: the workspace requires pnpm through devEngines, so npm refuses to run
 * here. Packages are published with `pnpm publish` instead (see `publishCmd`).
 */
export const bumpVersionCmd = 'pnpm pkg set version=${nextRelease.version}';

/**
 * Releases beyond the preset's. A bump of what a package runs with, `build(deps)`, changes what it
 * does, so it is released as a patch, as in Mondarth's other repositories: the resolver taking a
 * newer catalogue contract reaches npm by it. Dependabot's bumps of development tools,
 * `build(deps-dev)`, are not.
 */
export const RELEASE_RULES = [{ type: 'build', scope: 'deps', release: 'patch' }];

/**
 * The sections of the release notes: the preset's, with the build system shown, so that a release
 * cut for a dependency bump says what it was. A type is kept out of the notes by its `effect`
 * (conventionalcommits 10; the `hidden` that 9 read is ignored now).
 */
export const NOTE_TYPES = [
  { type: 'feat', section: 'Features' },
  { type: 'feature', section: 'Features' },
  { type: 'fix', section: 'Bug Fixes' },
  { type: 'perf', section: 'Performance Improvements' },
  { type: 'revert', section: 'Reverts' },
  { type: 'build', section: 'Build System' },
  { type: 'docs', section: 'Documentation', effect: 'hidden' },
  { type: 'style', section: 'Styles', effect: 'hidden' },
  { type: 'chore', section: 'Miscellaneous Chores', effect: 'hidden' },
  { type: 'refactor', section: 'Code Refactoring', effect: 'hidden' },
  { type: 'test', section: 'Tests', effect: 'hidden' },
  { type: 'ci', section: 'Continuous Integration', effect: 'hidden' },
];

/**
 * @typedef {object} PackageRelease
 * @property {string[]} [prepare] Commands that build what the release ships, after the version is set
 * @property {string} [publishCmd] Publishes the package to a registry; packages without one are only tagged
 * @property {string} output The release workflow's output that receives the release's tag
 * @property {{ path: string, label: string }[]} [githubAssets] Files attached to the GitHub release
 */

/**
 * The semantic-release configuration of one workspace package. Each package's release.config.js
 * calls this, and semantic-release runs in the package's directory (`pnpm release`).
 *
 * semantic-release-monorepo counts only the commits that change files in the package, and tags
 * each release `<package name>-v<version>`. Releases are cut from `main` only; day-to-day work
 * lands on `dev`. Version numbers follow strict SemVer derived from Conventional Commits:
 * `fix` -> patch, `feat` -> minor, `BREAKING CHANGE:` / `!` -> major. A runtime dependency bump,
 * `build(deps)`, is a patch too (see {@link RELEASE_RULES}).
 *
 * semantic-release runs in the package's directory, and @semantic-release/git commits only files
 * under it, so everything a release changes must live in the package.
 *
 * @param {PackageRelease} release
 * @returns {import('semantic-release').GlobalConfig}
 */
export function packageRelease({ prepare = [], publishCmd, output, githubAssets = [] }) {
  return {
    extends: 'semantic-release-monorepo',
    branches: ['main'],
    plugins: [
      ['@semantic-release/commit-analyzer', { preset: 'conventionalcommits', releaseRules: RELEASE_RULES }],
      [
        '@semantic-release/release-notes-generator',
        { preset: 'conventionalcommits', presetConfig: { types: NOTE_TYPES } },
      ],
      ['@semantic-release/changelog', { changelogFile: 'CHANGELOG.md' }],
      [
        '@semantic-release/exec',
        {
          // Sets the version first, so what is built carries it.
          prepareCmd: [bumpVersionCmd, ...prepare].join(' && '),
          ...(publishCmd === undefined ? {} : { publishCmd }),
          // Hands the release's tag to the later jobs of the release workflow. Not the version:
          // semantic-release-monorepo gives the whole tag as the version by this step.
          successCmd: `echo "${output}=\${nextRelease.gitTag}" >> "$GITHUB_OUTPUT"`,
        },
      ],
      [
        '@semantic-release/git',
        {
          assets: ['CHANGELOG.md', 'package.json'],
          message: 'chore(release): ${nextRelease.gitTag} [skip ci]\n\n${nextRelease.notes}',
        },
      ],
      ['@semantic-release/github', { assets: githubAssets }],
    ],
  };
}
