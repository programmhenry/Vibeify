import { GoogleGenAI } from '@google/genai';

// Schlüssel nur auf dem Server. VITE_GEMINI_API_KEY bleibt als Fallback, damit die bestehende
// Vercel-Konfiguration ohne Änderung weiterläuft (der Client liest ihn nicht mehr aus).
const apiKey = () => process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '';

// Im kostenlosen Kontingent hat jedes Modell ein eigenes Tageslimit (z. B. 20 Anfragen).
// Deshalb eine lange Kette: ist ein Modell erschöpft oder abgeschaltet, übernimmt das nächste.
const FLASH = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-3-flash-preview'];
const LITE = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite'];
const BEST = 'gemini-4-hydrogen';
/** quality: bestes Modell zuerst (Entdecken, Vibe-Check). bulk: Flash zuerst, damit das beste Kontingent frei bleibt (Song-DNA). */
export type Tier = 'quality' | 'bulk';
const MODELS = (tier: Tier) => {
  const own = process.env.GEMINI_MODEL;
  const chain = tier === 'bulk' ? [...FLASH, ...LITE, BEST, own] : [own, BEST, ...FLASH, ...LITE];
  return [...new Set(chain.filter(Boolean) as string[])];
};

let client: GoogleGenAI | null = null;
function ai() {
  if (!apiKey()) throw new HttpError(500, 'GEMINI_API_KEY fehlt auf dem Server.');
  client ??= new GoogleGenAI({ apiKey: apiKey() });
  return client;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Alle Modelle erschöpft; `detail` nennt, welche woran scheiterten (keine Geheimnisse). */
export class LimitError extends HttpError {
  constructor(public tried: string[], public skipped: number) {
    super(429, 'Das KI-Tageslimit ist erreicht. Morgen früh geht es weiter – alles ohne KI funktioniert weiterhin.');
  }
}

/** Modell → Zeitpunkt, ab dem es wieder versucht wird (pro Funktions-Instanz). */
const blockedUntil = new Map<string, number>();

/** „Please retry in 10h34m58s“ → Millisekunden (mind. 30 s, sonst 1 h). */
export function retryMs(msg: string): number {
  const m = /retry in (?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/i.exec(msg);
  if (!m || !(m[1] || m[2] || m[3])) return 60 * 60_000;
  const ms = ((+(m[1] ?? 0) * 60 + +(m[2] ?? 0)) * 60 + +(m[3] ?? 0)) * 1000;
  return Math.max(30_000, ms);
}

export function classifyError(e: unknown): 'gone' | 'quota' | 'busy' | 'other' {
  const msg = String((e as Error)?.message ?? e);
  if (/INVALID_ARGUMENT|"code":\s*400\b/.test(msg)) return 'other'; // Anfragefehler, nicht das Modell
  if (/RESOURCE_EXHAUSTED|"code":\s*429|\b429\b|quota/i.test(msg)) return 'quota';
  if (/no longer available|NOT_FOUND|"code":\s*404|unsupported|not supported|invalid model/i.test(msg)) return 'gone';
  if (/UNAVAILABLE|overloaded|INTERNAL|DEADLINE|"code":\s*50[034]/i.test(msg)) return 'busy';
  return 'other';
}

/** JSON-Antwort von Gemini mit Schema; wechselt bei Limit, Ausfall oder unbekanntem Modell zum nächsten. */
export async function generateJson<T>(opts: {
  system: string;
  prompt: string;
  schema: unknown;
  search?: boolean;
  temperature?: number;
  tier?: Tier;
}): Promise<{ data: T; sources: { title?: string; uri?: string }[]; model: string }> {
  const now = Date.now();
  const candidates = MODELS(opts.tier ?? 'quality').filter((m) => (blockedUntil.get(m) ?? 0) <= now);
  let quotaHit = !candidates.length;
  let lastError: unknown;
  const deadline = Date.now() + 40_000; // Funktionen laufen max. 60 s
  let badJson = 0;
  const tried: string[] = [];
  for (const model of candidates) {
    if (Date.now() > deadline) break;
    try {
      const res = await ai().models.generateContent({
        model,
        contents: opts.prompt,
        config: {
          systemInstruction: opts.system,
          responseMimeType: 'application/json',
          responseJsonSchema: opts.schema,
          temperature: opts.temperature ?? 0.7,
          ...(opts.search ? { tools: [{ googleSearch: {} }] } : {}),
        },
      });
      const data = JSON.parse(res.text ?? '') as T;
      const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      return { data, sources: chunks.map((c) => ({ title: c.web?.title, uri: c.web?.uri })), model };
    } catch (e) {
      lastError = e;
      if (e instanceof SyntaxError) {
        if (++badJson >= 2) break; // nicht die ganze Kette für kaputte Antworten verbrennen
        continue;
      }
      const kind = classifyError(e);
      const msg = String((e as Error)?.message ?? e);
      // Nur Modell, Art und Kurzgrund ins Log – hilft zu sehen, welches Kontingent leer ist.
      const why = /Quota exceeded for metric: [^,]+, limit: \d+/.exec(msg)?.[0] ?? msg.slice(0, 120);
      console.warn(`[gemini] ${model} ${kind}: ${why}`);
      const metric = /generate_content_free_tier_(\w+)[^\n]*?limit: (\d+)/.exec(msg);
      const wait = /retry in ([\dhms.]+)/i.exec(msg)?.[1];
      tried.push(`${model}: ${kind}${metric ? ` ${metric[1]}≤${metric[2]}` : ''}${wait ? ` warten ${wait}` : ''}`);
      if (kind === 'gone') blockedUntil.set(model, Date.now() + 24 * 60 * 60_000);
      else if (kind === 'quota') {
        quotaHit = true;
        blockedUntil.set(model, Date.now() + retryMs(msg));
      } else if (kind === 'busy') blockedUntil.set(model, Date.now() + 60_000);
      else {
        quotaHit = false; // echter Fehler: den zeigen, nicht „Tageslimit“
        break;
      }
    }
  }
  if (quotaHit) {
    const skipped = MODELS(opts.tier ?? 'quality').length - candidates.length;
    throw new LimitError(tried, skipped);
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
