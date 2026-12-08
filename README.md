# Vibeify

Persönlicher Spotify-Kurator: baut aus der ganzen Like-Bibliothek Mixe, die überraschen, statt immer dieselben Dauerschleifen-Songs zu spielen. Dazu TikTok-Trends und Neuerscheinungen entdecken, Playlists auffrischen und die Bibliothek aufräumen.

## Funktionen

- **Start** – täglicher Überraschungs-Mix, Monats-Playlist („Dezember ’26“), Bibliotheks-Puls, Auffrisch-Hinweise für Gym-/Running-Playlists
- **Mixe** – Presets (Gym, Running, Vorglühen, Nachtfahrt, Runterkommen, Fokus, TikTok-Banger, Vergessene Banger) oder freier Prompt; Dauerschleifen-Anteil und Energie regelbar
- **Entdecken** – Song für Song swipen: TikTok, Neu, Ähnlich, Vergessene Likes
- **Aufräumen** – Duplikate, nicht mehr verfügbare Songs, Zeitkapseln (nichts wird ohne Bestätigung entfernt)
- **Playlists** – eigene Playlists auffrischen, mit Sicherung und Rückgängig

Wie die Auswahl funktioniert, steht in [docs/ENGINE.md](docs/ENGINE.md).

## Aufbau

| Ordner | Inhalt |
|---|---|
| `src/engine` | Vibe-Engine (rein, getestet): Status, Scoring, Mix-Bau, Automatik, Aufräumen |
| `src/lib` | Spotify-API, PKCE-Login, Store, IndexedDB, Cover-Generator |
| `src/screens`, `src/components` | Oberfläche (React, Tailwind v4, framer-motion) |
| `server`, `api` | Vercel Functions für Gemini (Key bleibt auf dem Server, Aufrufe nur mit gültigem Spotify-Token) |

## Lokal starten

1. `npm install`
2. `.env.local` mit `GEMINI_API_KEY=…` anlegen (optional `GEMINI_MODEL`, `ALLOWED_SPOTIFY_IDS=deine_spotify_id`)
3. Im Spotify-Developer-Dashboard die Redirect-URI `http://127.0.0.1:3000/` eintragen
4. `npm run dev` → http://127.0.0.1:3000

Tests: `npm test` · Build: `npm run build`

## Deploy (Vercel)

Umgebungsvariablen: `GEMINI_API_KEY` und `ALLOWED_SPOTIFY_IDS` (Pflicht; Komma-getrennte Spotify-User-IDs, nur diese Konten dürfen die KI-Routen nutzen), optional `GEMINI_MODEL`. Die Redirect-URI der Vercel-Domain (`https://<domain>/`) muss im Spotify-Dashboard stehen.
