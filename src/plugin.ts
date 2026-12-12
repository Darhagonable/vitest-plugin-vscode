import * as path from 'node:path';
import type { Plugin } from 'vitest/config';
import { downloadAndUnzipVSCode, type TestOptions } from '@vscode/test-electron';
import { VSCodePoolWorker } from './pool';

export interface VSCodeOptions extends Partial<Omit<TestOptions, 'extensionTestsPath'>> {
  /**
   * Allow Vitest to reuse the extension-host worker across test files.
   * Effective with vitest's `isolate: false`.
   *
   * Defaults to `true`.
   */
  reuseWorker?: boolean;
}

export function vscodePlugin(options: VSCodeOptions = {}): Plugin {
  return {
    name: 'vitest-plugin-vscode',
    config: (config) => {
      if (config.test?.pool !== undefined)
        throw new Error('[vitest-plugin-vscode] test.pool is managed by vscodePlugin().');

      config.test ??= {};
      // isolate: false shares one host; vitest batches files only when maxWorkers is 1
      if (config.test.isolate === false)
        config.test.maxWorkers ??= 1;
      config.test.pool = {
        name: 'vscodePool',
        createPoolWorker: (poolOptions) => new VSCodePoolWorker(poolOptions, options)
      };
    },
    configResolved: async (resolved) => {
      options.vscodeExecutablePath ??= await downloadAndUnzipVSCode({
        ...options,
        cachePath: path.resolve(resolved.root, options.cachePath ?? '.vscode-test'),
        version: process.env.VSCODE_VERSION ?? options.version,
      });
    },
    resolveId: (id) => {
      // inline shim exposing the vscode API to test files
      if (id === 'vscode')
        return `data:text/javascript,${encodeURIComponent('export * from "vscode";')}`;
    }
  };
}
