import { packageRelease } from '../../release.base.js';

/**
 * Releases pdt. It is not published to a registry: the release attaches its user guide's HTML, built
 * as the release's version (DOCS_VERSION), which the release workflow also publishes to docs.mondarth.com.
 */
export default packageRelease({
  prepare: [
    'pnpm build',
    'DOCS_VERSION=${nextRelease.version} pnpm --workspace-root docs:cli:build',
    'mkdir -p releases',
    'out="$(pwd)/releases" && (cd docs/_build/html && zip -qr "$out/pdt-docs-v${nextRelease.version}.zip" .)',
  ],
  output: 'pdt-tag',
  githubAssets: [{ path: 'releases/pdt-docs-v*.zip', label: 'Documentation (HTML)' }],
});
