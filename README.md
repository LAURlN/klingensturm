<img src="assets/icon.svg" width="64" height="64" alt="">

# Klingensturm — Horden des Zwielichts

**▶ Direkt im Browser spielen: https://philippgoldmann12-web.github.io/klingensturm/**

Ein 3D-Horden-Survivor im Browser (Three.js + Vite + TypeScript), komplett mit prozeduraler Grafik ohne externe Assets.

## Starten

```bash
npm install
npm run dev
```

Dann die angezeigte URL (standardmäßig `http://localhost:5173`) im Browser öffnen und auf **Spiel starten** klicken.

Produktions-Build: `npm run build`, Vorschau davon: `npm run preview`.

## Steuerung

| Eingabe | Aktion |
| --- | --- |
| `W` `A` `S` `D` / Pfeiltasten | Bewegen (relativ zur Kamera) |
| Maus | Umsehen & Zielen (Pointer Lock) |
| Linke Maustaste | Aktive **Nahkampfwaffe** – Klick = Kombo, **gedrückt halten** = Spezialangriff der Waffe |
| Rechte Maustaste | Aktive **Fernkampfwaffe** – **gedrückt halten** lädt auf (Dauerfeuerwaffen schießen solange gehalten). Beim Zielen Schulterblick, Fadenkreuz frei nach oben/unten |
| `1` … `9`, `0` | Waffe aus Slot 1–10 ausrüsten (Nahkampf → Linksklick, Fernkampf → Rechtsklick) |
| Mausrad | Kameraabstand ändern |
| `Shift` / `Leertaste` | Sprint-Ausweichen mit kurzer Unverwundbarkeit |
| `1` `2` `3` / Klick | Upgrade-Karte bei Stufenaufstieg wählen |
| `Esc` / `P` | Pause (Klick auf den Pause-Bildschirm setzt fort) |
| `M` | Ton stumm schalten |

## Spielprinzip

- Endlose Wellen: Gegner erscheinen über Portale rund um den Spieler, jede geschaffte Welle bringt eine kurze Verschnaufpause und etwas Heilung.
- Alle 5 Wellen erscheint ein Boss mit eigener Lebensleiste, Flächenangriff, Projektilsalve und beschworenen Dienern.
- Gegnertypen: Grunts, schnelle Runner, zähe Brutes, schießende Kultisten und Bosse.
- Besiegte Gegner lassen Erfahrungskristalle (und gelegentlich Heilung) fallen – einsammeln, um aufzusteigen.
- Bei jedem Stufenaufstieg gibt es 3 zufällige Verbesserungen (18 Upgrades in drei Seltenheitsstufen: Schaden, Reichweite, Tempo, Krit, Lebensraub, Mehrfachschuss, Durchschlag, Magnet usw.).
- Große, frei begehbare Karte (ca. 168 m Radius) mit Steinkreis-Arena, Ruinen, Wäldern, Felsen und Bergkulisse unter Dämmerlicht.
- **Waffen:** Nach jeder 3. Welle wählst du aus 3 neuen Waffen (bei vollem Inventar ersetzt du eine). 22 Waffen insgesamt – 12 Nahkampf (Schwert, Zwillingsdolche, Kriegshammer, Sturmspeer, Sense, Katana, Berserkeraxt, Glutklinge, Eisfang, Sturmbringer, Kettenmorgenstern, Rapier) und 10 Fernkampf (Bogen, Armbrust, Wurfbeile, Glutstab, Frostzepter, Sturmzepter, Sonnenspeer, Chakram, Totenkopfstab, Splitterstab). Jede hat eigenes Modell, Angriffsstil und Spezialangriff; Effekte wie Brennen, Frost, Betäubung, Kettenblitz, Explosionen, Zielsuche und Abpraller.
- Prozedurale Audio-Synthese (WebAudio) für Kampf, Treffer, Aufstieg und Ambiente.

## Technik

- `src/game.ts` – Renderer, Kamera, Zustandsautomat, Wellen, Boss-Logik, Pointer-Lock-Handhabung
- `src/player.ts` – Spieler, Steuerung, Waffeninventar, Kombos & Spezialangriffe, Posen-Animation
- `src/weapons.ts` – Waffenkatalog (Werte, Spezialangriffe, Modelle)
- `src/trail.ts` – leuchtende Schwungspur der Waffen
- `src/enemies.ts` – Gegnertypen, KI, Boss-Angriffe
- `src/models.ts` – Modell-Baukasten: verschmolzene Körperteil-Geometrien, Figuren-Material mit Rauheit/Metall/Leuchten pro Vertex und Randlicht
- `src/enemyModels.ts` – Gegnermodelle (Ghul, Imp, Stein-Oger, Kultist, Dämonenfürst), geteilt zwischen allen Gegnern
- `src/projectiles.ts` / `src/pickups.ts` – Pfeile, Gegnerprojektile, XP- & Heil-Orbs
- `src/world.ts` – Terrain-Shader, Himmel mit Wolken/Sternen, Bäume, Felsen, Gebirgsring, Kollisionen
- `src/grass.ts` – GPU-Gras (~78 000 Halme) mit Wind und Spieler-Verdrängung
- `src/ambient.ts` – Staub, Pollen und Glühwürmchen
- `src/fog.ts` – Höhennebel mit Sonnen-Streulicht (ersetzt den Standardnebel)
- `src/postfx.ts` – Bloom, Farbkorrektur, Vignette, Filmkorn, Treffer-Aberration
- `src/effects.ts` – Partikel, Ringe, Schnittbögen, Telegraphen
- `src/upgrades.ts` – Upgrade-Katalog und Auswahl
- `src/ui.ts` / `src/style.css` – HUD, Bildschirme, Schadenszahlen
- `src/audio.ts` – Sound-Synthese
