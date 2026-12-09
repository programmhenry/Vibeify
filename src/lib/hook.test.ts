import { describe, expect, it } from 'vitest';
import { hookStart } from './hook';

describe('hookStart', () => {
  it('kurze Songs starten früher, lange gedeckelt', () => {
    expect(hookStart(120_000)).toBe(30_000);
    expect(hookStart(200_000)).toBe(60_000);
    expect(hookStart(400_000)).toBe(70_000);
  });
  it('nie zu früh, nie zu spät, Mini-Songs von vorn', () => {
    expect(hookStart(70_000)).toBe(17_500 > 15_000 ? 17_500 : 15_000);
    expect(hookStart(200_000, 200_000)).toBe(165_000);
    expect(hookStart(45_000)).toBe(0);
  });
  it('gelernte Verschiebung wirkt', () => {
    expect(hookStart(200_000, 15_000)).toBe(75_000);
  });
});
