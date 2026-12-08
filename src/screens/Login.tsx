import { useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { clientId, redirectUri, setClientId, startLogin } from '../lib/auth';
import { useStore } from '../lib/store';
import { Button, Progress, fmt } from '../components/ui';

export function Login() {
  const error = useStore((s) => s.error);
  const [advanced, setAdvanced] = useState(false);
  const [cid, setCid] = useState(clientId());
  const [busy, setBusy] = useState(false);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <span className="mb-8 text-2xl font-extrabold tracking-[-0.04em]">vibeify</span>
      <h1 className="tight text-[44px] font-extrabold leading-none md:text-[76px]">Hör wieder hin.</h1>
      <p className="mt-4 max-w-[520px] text-[17px] font-medium leading-snug text-muted md:text-[21px]">
        Vibeify holt deine vergessenen Lieblingssongs zurück, baut Mixe für jeden Moment und findet neue Musik, die zu dir passt.
      </p>
      <Button
        variant="dark"
        size="lg"
        className="mt-10"
        busy={busy}
        onClick={() => {
          setBusy(true);
          setClientId(cid);
          void startLogin();
        }}
      >
        Mit Spotify verbinden
      </Button>
      {error && <p className="mt-5 max-w-md rounded-2xl bg-loop-soft px-4 py-3 text-sm font-medium text-loop-ink">{error}</p>}

      <button type="button" onClick={() => setAdvanced(!advanced)} className="mt-10 text-[13px] font-medium text-muted hover:text-ink">
        {advanced ? 'Weniger' : 'Erweitert'}
      </button>
      {advanced && (
        <div className="mt-3 w-full max-w-md rounded-3xl bg-white p-5 text-left shadow-card">
          <label htmlFor="cid" className="text-[13px] font-semibold">
            Spotify Client-ID
          </label>
          <input
            id="cid"
            value={cid}
            onChange={(e) => setCid(e.target.value)}
            className="mt-1.5 h-11 w-full rounded-xl bg-canvas px-3 font-mono text-[13px] outline-none focus:ring-2 focus:ring-accent/40"
          />
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            Im Spotify-Developer-Dashboard muss diese Adresse als Redirect URI eingetragen sein:
            <br />
            <code className="mt-1 inline-block rounded-md bg-canvas px-2 py-1 text-ink">{redirectUri()}</code>
          </p>
        </div>
      )}
    </div>
  );
}

export function Loading() {
  const progress = useStore((s) => s.progress);
  const me = useStore((s) => s.me);
  const stages = ['Lieblingssongs laden', 'Hörverhalten analysieren'];
  const idx = Math.max(0, stages.indexOf(progress.label));
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-6">
      <div className="w-full max-w-[440px]">
        <span className="text-[13px] font-semibold text-accent">{me ? `Hey ${me.name.split(' ')[0]}` : 'Verbunden'}</span>
        <h1 className="tight mt-1 text-[36px] font-extrabold leading-tight md:text-[44px]">Wir lernen deine Musik kennen.</h1>
        <div className="mt-8 rounded-3xl bg-white p-6 shadow-card">
          <div className="flex items-baseline justify-between">
            <span className="font-semibold">{progress.label || 'Verbinde mit Spotify'}</span>
            {progress.total > 0 && (
              <span className="text-sm tabular-nums text-muted">
                {fmt(progress.done)} / {fmt(progress.total)}
              </span>
            )}
          </div>
          <Progress className="mt-3 h-2" value={progress.total ? progress.done / progress.total : 0.03} />
          <ul className="mt-6 space-y-3 text-sm">
            {stages.map((s, i) => (
              <li key={s} className="flex items-center gap-3">
                {i < idx ? <Check className="size-4 text-go" /> : i === idx ? <Loader2 className="size-4 animate-spin text-accent" /> : <span className="size-4 rounded-full border border-faint" />}
                <span className={i <= idx ? 'text-ink' : 'text-muted'}>{s}</span>
              </li>
            ))}
            <li className="flex items-center gap-3 text-muted">
              <span className="size-4 rounded-full border border-faint" />
              Song-DNA (läuft danach im Hintergrund weiter)
            </li>
          </ul>
        </div>
        <p className="mt-4 text-center text-[13px] text-muted">Beim nächsten Öffnen geht es sofort los – Vibeify lädt dann nur noch Neues.</p>
      </div>
    </div>
  );
}
