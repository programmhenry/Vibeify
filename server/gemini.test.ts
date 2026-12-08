import { describe, expect, it } from 'vitest';
import { classifyError, retryMs } from './gemini.js';

describe('Gemini-Modellkette', () => {
  it('erkennt Tageslimit, abgeschaltete Modelle und Überlast', () => {
    expect(classifyError(new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}'))).toBe('quota');
    expect(classifyError(new Error('This model models/x is no longer available to new users.'))).toBe('gone');
    expect(classifyError(new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}'))).toBe('busy');
    expect(classifyError(new Error('Invalid JSON payload'))).toBe('other');
    expect(classifyError(new Error('{"error":{"code":400,"message":"Tool use not supported with JSON mode","status":"INVALID_ARGUMENT"}}'))).toBe('other');
  });

  it('liest die Wartezeit aus der Fehlermeldung', () => {
    expect(retryMs('Please retry in 10h34m58.02s.')).toBe((10 * 3600 + 34 * 60 + 58.02) * 1000);
    expect(retryMs('Please retry in 2s')).toBe(30_000);
    expect(retryMs('kein Hinweis')).toBe(3_600_000);
  });
});
