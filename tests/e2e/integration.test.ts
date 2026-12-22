import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { startVitest, type Reporter, type Vitest } from 'vitest/node';
import { afterAll, describe, expect, it, onTestFinished } from 'vitest';

const sampleExtension = resolve(import.meta.dirname, '../_sample-extension');

function* testResults(ctx: Vitest) {
  for (const module of ctx.state.getTestModules())
    yield* module.children.allTests();
}

describe('vscode pool test functionality', async () => {
  // The only watch side channel: resolves when the current run ends.
  let resolveRunEnd: (() => void) | undefined;
  const reporter: Reporter = { onTestRunEnd: () => resolveRunEnd?.() };
  const awaitNextRun = () => new Promise<void>((resolve) => (resolveRunEnd = resolve));

  const ctx = await startVitest([], { root: sampleExtension, watch: true, reporters: [reporter] });
  afterAll(() => ctx.close());

  it('keeps the VS Code download inside the sample extension', () => {
    expect(existsSync(join(sampleExtension, '.vscode-test'))).toBe(true);
    expect(existsSync(join(process.cwd(), '.vscode-test'))).toBe(false);
  });

  it('runs tests inside the extension host', () => {
    const result = testResults(ctx).find((t) => t.name === 'runs inside the extension host');
    expect(result?.ok()).toBe(true);
  });

  it('exposes the vscode APIs to tests', () => {
    const result = testResults(ctx).find((t) => t.name === 'exposes the extension host API');
    expect(result?.ok()).toBe(true);
  });

  it('activates the extension with a real context', () => {
    const result = testResults(ctx).find((t) => t.name === 'is activated by VS Code');
    expect(result?.ok()).toBe(true);
  });

  it('registers and executes commands', () => {
    const result = testResults(ctx).find((t) => t.name === 'registers and executes its command');
    expect(result?.ok()).toBe(true);
  });

  it('reports failing sample tests as failed', () => {
    const result = testResults(ctx).find((t) => t.name === 'fails on purpose');
    expect(result?.ok()).toBe(false);
    expect(result?.result().errors?.[0]?.message).toContain('expected 1 to be 2');
  });

  it('reports thrown errors as failed', () => {
    const result = testResults(ctx).find((t) => t.name === 'throws on purpose');
    expect(result?.ok()).toBe(false);
    expect(result?.result().errors?.[0]?.message).toBe('boom from the extension host');
  });

  it('reports expectedly failing tests as passed', () => {
    const result = testResults(ctx).find((t) => t.name === 'expected failure passes through');
    expect(result?.ok()).toBe(true);
  });

  it('forwards console output from the extension host', () => {
    const result = testResults(ctx).find((t) => t.name === 'forwards console output to vitest');
    expect(result?.logs().map((log) => log.content).join('')).toContain('e2e: console forwarded from the extension host');
  });

  it('supports watch mode test reruns', { timeout: 120_000 }, async () => {
    const source = await readFile(join(sampleExtension, 'src/extension.ts'), 'utf8');

    onTestFinished(async () => {
      await writeFile(join(sampleExtension, 'src/extension.ts'), source);
    });

    const rerunEnded = awaitNextRun();
    // Content change, not just mtime: the watcher reliably schedules a rerun.
    await writeFile(join(sampleExtension, 'src/extension.ts'), `${source}\n// e2e: dependency rerun marker\n`);
    await rerunEnded;

    const result = testResults(ctx).find((t) => t.name === 'registers and executes its command');
    expect(result?.ok()).toBe(true);
  });
});
