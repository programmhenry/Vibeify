import { describe, expect, it } from 'vitest';
import { etaText, rateEta, timeFraction } from './progress.js';

describe('Fortschritt', () => {
  it('läuft zeitbasiert bis 90 % und nähert sich danach 99 %', () => {
    expect(timeFraction(5_000, 10_000)).toBeCloseTo(0.45);
    expect(timeFraction(10_000, 10_000)).toBeCloseTo(0.9);
    expect(timeFraction(100_000, 10_000)).toBeLessThan(0.99);
  });

  it('rechnet die Restzeit aus dem Tempo', () => {
    expect(rateEta(10_000, 5, 20)).toBe(30_000);
    expect(rateEta(10_000, 0, 20)).toBeNull();
  });

  it('formuliert die Restzeit verständlich', () => {
    expect(etaText({ label: '', pct: 0.5, etaSec: 23 })).toBe('noch ca. 25 s');
    expect(etaText({ label: '', pct: 0.5, etaSec: 150 })).toBe('noch ca. 3 min');
    expect(etaText({ label: '', pct: 0.9, etaSec: null })).toBe('gleich fertig');
    expect(etaText({ label: '', pct: 1, etaSec: 0 })).toBe('fertig');
  });
});
