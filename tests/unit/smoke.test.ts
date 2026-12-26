import { describe, expect, it } from 'vitest';

describe('environment smoke check', () => {
  it('supports IEEE-754 Float64Array precision', () => {
    const arr = new Float64Array([0.30000001, 0.3]);
    expect(arr[0]).not.toBe(arr[1]);
  });
});
