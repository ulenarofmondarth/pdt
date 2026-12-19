import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

/**
 * GitHub Pages names a deployment after its commit. When the first deployment of v0.0.2 stalled
 * and was cancelled, re-running the job could not help: the re-run found the first attempt's
 * `github-pages` artifact as well as its own, and then the deployment for that commit was already
 * cancelled. Publishing again needs a run on a new commit, or a manual run, and re-runs need an
 * artifact of their own.
 */

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, string>;
}

interface Workflow {
  on: Record<string, unknown>;
  jobs: Record<string, { if?: string; steps?: Step[] }>;
}

const workflow = parse(readFileSync('.github/workflows/release.yml', 'utf8')) as Workflow;
// The developer guide's workflow, which create-docs writes, deploys it to GitHub Pages.
const developerDocs = parse(readFileSync('.github/workflows/docs-pdt-developer.yml', 'utf8')) as Workflow;

/** The `with` inputs of the developer guide's steps that use the given action. */
function inputsOf(action: string): Record<string, string>[] {
  const steps = Object.values(developerDocs.jobs).flatMap(job => job.steps ?? []);
  const using = steps.filter(candidate => candidate.uses?.startsWith(`${action}@`));
  if (using.length === 0) throw new Error(`the developer guide's workflow does not use ${action}`);
  return using.map(step => step.with ?? {});
}

describe('release workflow', () => {
  it('can be started by hand', () => {
    expect(workflow.on).toHaveProperty('workflow_dispatch');
  });

  it('runs only on main, whichever way it is started', () => {
    expect(workflow.jobs.ci?.if).toBe("github.ref == 'refs/heads/main'");
  });
});

describe("the developer guide's deployment to GitHub Pages", () => {
  it('gives each attempt its own Pages artifact', () => {
    const [uploaded] = inputsOf('actions/upload-pages-artifact').map(inputs => inputs.name);
    expect(uploaded).toContain('${{ github.run_attempt }}');
    for (const deploy of inputsOf('actions/deploy-pages')) expect(deploy.artifact_name).toBe(uploaded);
  });
});

describe('bringing dev up to date', () => {
  /*
   * When the release could not push to dev, it opened a pull request from main itself. The
   * repository deletes a pull request's branch once it is merged, and the release App may delete
   * main, so merging that pull request deleted main. Its only commit was the release commit,
   * marked `[skip ci]`, so the required check never ran on it either.
   */
  const run = workflow.jobs['sync-dev']?.steps?.find(step => step.name === 'Merge main into dev')?.run ?? '';

  it('still fast-forwards dev when it can', () => {
    expect(run).toContain('git push origin HEAD:dev');
  });

  it('never opens a pull request from main', () => {
    expect(run).not.toMatch(/--head\s+main\b/);
    expect(run).toMatch(/--head\s+"?\$\{?branch/);
  });

  it('opens it from a merge commit, which is not marked to skip CI', () => {
    expect(run).toContain('git merge --no-ff');
    expect(run).toContain('git push origin "HEAD:refs/heads/${branch}"');
  });
});
