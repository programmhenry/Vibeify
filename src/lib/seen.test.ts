import { beforeEach, describe, expect, it } from 'vitest';
import { markSeen, resetSeenCache, unmarkSeen, wasSeen, SEEN_DAYS } from './seen';
import type { Track } from '../engine/types';

const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
});
const t = (id: string, name: string) => ({ id, uri: `spotify:track:${id}`, name, artists: [{ id: 'a', name: 'Oasis' }], album: { id: 'x', name: 'x' } }) as unknown as Track;

describe('Gesehen-Gedächtnis', () => {
  beforeEach(() => {
    store.clear();
    resetSeenCache();
  });
  it('merkt sich Songs, auch andere Fassungen', () => {
    markSeen(t('1', 'Wonderwall'));
    expect(wasSeen(t('1', 'Wonderwall'))).toBe(true);
    expect(wasSeen(t('2', 'Wonderwall - Remastered'))).toBe(true);
    expect(wasSeen(t('3', 'Champagne Supernova'))).toBe(false);
  });
  it('vergisst nach ein paar Wochen', () => {
    const now = Date.now();
    markSeen(t('1', 'Wonderwall'), now - (SEEN_DAYS + 1) * 86_400_000);
    resetSeenCache();
    expect(wasSeen(t('1', 'Wonderwall'), now)).toBe(false);
  });
  it('Rückgängig vergisst wieder', () => {
    markSeen(t('1', 'Wonderwall'));
    unmarkSeen(t('1', 'Wonderwall'));
    expect(wasSeen(t('1', 'Wonderwall'))).toBe(false);
  });
});
