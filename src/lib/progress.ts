// Fortschritt mit Restzeit für alles, was länger lädt.
// Jeder Ablauf besteht aus Schritten mit erwarteter Dauer; die echte Dauer wird gemerkt,
// damit die Schätzung beim nächsten Mal genauer ist. Schritte mit Zähler (z. B. 12 von 30 Songs)
// rechnen die Restzeit aus dem bisherigen Tempo.

export interface ProgressInfo {
  label: string;
  /** 0 … 1 */
  pct: number;
  /** Sekunden bis fertig, null = gleich fertig / unbekannt */
  etaSec: number | null;
}
export type OnProgress = (p: ProgressInfo) => void;

export interface StageDef {
  id: string;
  label: string;
  /** erwartete Dauer in ms, solange noch nichts gelernt ist */
  ms: number;
}

export interface Steps {
  step(id: string, label?: string): void;
  count(done: number, total: number, label?: string): void;
  done(): void;
  stop(): void;
}

const KEY = 'vibeify.durations';
function learned(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}
function learn(id: string, ms: number) {
  try {
    const d = learned();
    d[id] = d[id] ? d[id] * 0.6 + ms * 0.4 : ms;
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* privates Fenster o. Ä. */
  }
}

/** Zeitbasierter Anteil eines Schritts: linear bis 90 %, danach langsam gegen 99 %. */
export function timeFraction(elapsed: number, expected: number): number {
  if (elapsed <= expected) return 0.9 * (elapsed / expected);
  return 0.9 + 0.09 * (1 - Math.exp(-(elapsed - expected) / expected));
}

/** Restzeit aus Fortschritt und bisherigem Tempo (null, wenn noch nichts gezählt ist). */
export function rateEta(elapsed: number, done: number, total: number): number | null {
  if (done <= 0 || total <= 0) return null;
  return Math.max(0, (elapsed / done) * (total - done));
}

export function tracker(name: string, stages: StageDef[], onProgress?: OnProgress): Steps {
  const memory = learned();
  const expect = stages.map((s) => Math.max(500, memory[`${name}.${s.id}`] ?? s.ms));
  const totalMs = expect.reduce((a, b) => a + b, 0);
  let i = -1;
  let started = 0;
  let counts: { done: number; total: number } | null = null;
  let label = '';
  let lastPct = 0;
  let stopped = false;

  const emit = () => {
    if (!onProgress || i < 0 || stopped) return;
    const elapsed = Date.now() - started;
    const before = expect.slice(0, i).reduce((a, b) => a + b, 0);
    const after = expect.slice(i + 1).reduce((a, b) => a + b, 0);
    let frac: number;
    let stageLeft: number | null;
    if (counts && counts.total > 0) {
      frac = Math.min(1, counts.done / counts.total);
      stageLeft = rateEta(elapsed, counts.done, counts.total) ?? Math.max(0, expect[i] - elapsed);
    } else {
      frac = timeFraction(elapsed, expect[i]);
      stageLeft = elapsed < expect[i] ? expect[i] - elapsed : null;
    }
    // Nie rückwärts laufen, auch wenn ein Zähler die Zeitschätzung korrigiert.
    const pct = Math.max(lastPct, Math.min(0.99, (before + frac * expect[i]) / totalMs));
    lastPct = pct;
    const etaMs = stageLeft === null ? (after ? after : null) : stageLeft + after;
    onProgress({ label, pct, etaSec: etaMs === null ? null : Math.round(etaMs / 1000) });
  };

  const finishStage = () => {
    if (i < 0) return;
    const ms = Date.now() - started;
    if (ms > 800) learn(`${name}.${stages[i].id}`, ms); // Cache-Treffer verfälschen die Schätzung nicht
  };

  const timer = setInterval(emit, 400);
  return {
    step(id, l) {
      const next = stages.findIndex((s) => s.id === id);
      if (next < 0 || next < i) return;
      finishStage();
      i = next;
      started = Date.now();
      counts = null;
      label = l ?? stages[i].label;
      emit();
    },
    count(done, total, l) {
      counts = { done, total };
      if (l) label = l;
      emit();
    },
    done() {
      finishStage();
      stopped = true;
      clearInterval(timer);
      onProgress?.({ label: 'Fertig', pct: 1, etaSec: 0 });
    },
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}

/** Kein Fortschritt gewünscht: Schritte laufen ins Leere. */
export const noSteps: Steps = { step() {}, count() {}, done() {}, stop() {} };

export function etaText(p: ProgressInfo | null): string {
  if (!p) return '';
  if (p.pct >= 1) return 'fertig';
  if (p.etaSec === null || p.etaSec < 4) return 'gleich fertig';
  if (p.etaSec < 60) return `noch ca. ${Math.max(5, Math.ceil(p.etaSec / 5) * 5)} s`;
  const min = Math.round(p.etaSec / 60);
  return `noch ca. ${min} min`;
}
