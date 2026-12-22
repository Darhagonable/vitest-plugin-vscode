import { describe, expect, it } from 'vitest';

describe('intentional failure', () => {
  it('fails on purpose', () => {
    expect(1).toBe(2);
  });

  it('throws on purpose', () => {
    throw new Error('boom from the extension host');
  });

  it.fails('expected failure passes through', () => {
    expect(1).toBe(2);
  });
});
