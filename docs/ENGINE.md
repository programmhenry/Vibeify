# Vibeify – Vibe-Engine

Ziel: Aus 2.735 Likes Mixe bauen, die überraschen, statt immer dieselben Songs zu spielen.
Spotify liefert seit 2024/2026 keine Audio-Features, Empfehlungen oder „ähnliche Künstler“ mehr
und keine Sammelabfrage für Künstler. Deshalb kommt das Wissen über Songs aus zwei Quellen:

1. **Hörverhalten (Spotify):** Top-Songs 4 Wochen / 6 Monate / Jahre, zuletzt gehört (50),
   Like-Datum. Daraus der **Status** jedes Songs.
2. **Song-DNA (Gemini, einmal pro Song, dauerhaft gespeichert):** Energie 1–5, Stimmung,
   max. 2 Genres aus festem Vokabular, passende Szenen (Gym, Running, Party, Chill, Fokus,
   Auto, Morgen, Abend, Sad), Viral-Stufe (0 = nein, 1 = großer Hit, 2 = TikTok-viral).

## Status

| Status | Regel | Grundgewicht |
|---|---|---|
| Dauerschleife | in Top 4 Wochen oder ≥ 2× in „zuletzt gehört“ | über Quote gesteuert |
| Rotation | in Top 6 Monate oder Top Jahre | 0,7 |
| Vergessen | sonst | 1,0 (+ Bonus, je länger geliked) |

Dauerschleife wird nicht ausgeschlossen: Der Regler „Dauerschleife-Anteil“ (Standard 15 %)
reserviert genau so viele Plätze für die am besten passenden Dauerschleife-Songs.

## Punktzahl eines Songs für einen Mix

`gewicht = passung × frische × feedback × wiederholungs-strafe`

- **Passung:** Szene-Treffer, Genre-Überlappung, Abstand zur Ziel-Energie, Stimmung.
  Songs unter einer Mindestpassung fallen raus.
- **Frische:** Status-Gewicht (oben).
- **Feedback:** Banger-Flamme × 1,6 · „Nicht für mich“ × 0,1.
- **Wiederholungs-Strafe:** Wurde ein Song vor *t* Tagen vorgeschlagen:
  `1 − 0,85 · 0,5^(t/10)`. Frisch Vorgeschlagenes taucht also selten sofort wieder auf.

## Auswahl

Gewichtete Zufallsauswahl ohne Zurücklegen (Efraimidis–Spirakis: `schlüssel = u^(1/gewicht)`).
Jeder Klick auf „Neu mischen“ ergibt einen anderen, aber passenden Mix.
Höchstens 2 Songs pro Künstler. Danach Reihenfolge nach **Energie-Kurve**:
Gym = schnell hoch und oben halten, Running = gleichmäßig steigend, Chill = sanft fallend.

## Freie Beschreibung („Beine-Tag, aggressiv, Phonk“)

Gemini übersetzt den Text in eine Absicht (Energie-Bereich, Genres, Szenen, Stimmungen,
Anteil Neues, Name, Beschreibung). Die Engine wählt daraus. Gemini sieht nie die ganze Library
(kein „erste 1.000 Songs“-Problem mehr).

## Entdecken (neue Musik)

Gemini mit Google-Suche recherchiert wöchentlich: aktuell virale TikTok-Songs,
Neuerscheinungen der letzten Wochen und Künstler, die zu deinem Geschmack passen.
Die Treffer werden über die Spotify-Suche aufgelöst; schon gelikte Songs fliegen raus.

## Automatische Playlists

- **Tägliche Überraschung (30):** aus „Vergessen“, ohne Wiederholung, bis alle einmal dran waren.
- **Monats-Playlist („Dezember ’26“):** 12 Banger aus deinen Top 4 Wochen · 8 vergessene Banger
  passend zum aktuellen Geschmack · 20 neue Songs (TikTok-Trends, Neuerscheinungen, Ähnliches).
- **Auffrischen** (z. B. „Gym“): Banger und Vergessenes bleiben, totgehörte Songs werden durch
  passende ersetzt. Die alte Version wird gesichert und lässt sich zurückholen.
