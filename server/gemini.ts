import { GoogleGenAI } from '@google/genai';

// Schlüssel nur auf dem Server. VITE_GEMINI_API_KEY bleibt als Fallback, damit die bestehende
// Vercel-Konfiguration ohne Änderung weiterläuft (der Client liest ihn nicht mehr aus).
const apiKey = () => process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '';

const MODELS = () => [process.env.GEMINI_MODEL, 'gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3-flash-preview'].filter(Boolean) as string[];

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

let workingModel: string | null = null;

/** JSON-Antwort von Gemini mit Schema; probiert bei „Modell unbekannt“ das nächste Modell. */
export async function generateJson<T>(opts: {
  system: string;
  prompt: string;
  schema: unknown;
  search?: boolean;
  temperature?: number;
}): Promise<{ data: T; sources: { title?: string; uri?: string }[] }> {
  const candidates = workingModel ? [workingModel] : MODELS();
  let lastError: unknown;
  for (const model of candidates) {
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
      workingModel = model;
      const text = res.text ?? '';
      const data = JSON.parse(text) as T;
      const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      return { data, sources: chunks.map((c) => ({ title: c.web?.title, uri: c.web?.uri })) };
    } catch (e) {
      lastError = e;
      const msg = String((e as Error)?.message ?? e);
      if (!/not found|404|unsupported|not supported|invalid model/i.test(msg)) break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
