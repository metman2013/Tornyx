# Custom background photos

With the **Weather** background, Tornyx draws an animated sky that matches
the current conditions. Drop a photo in this folder named after a scene and
it is used instead (rain, snow, lightning and fog still animate on top, and
the photo is darkened so the cards stay readable).

| File name (any of .jpg .jpeg .png .webp .avif) | Shown when |
| --- | --- |
| `clear-day` / `clear-night` | clear skies |
| `partly-day` / `partly-night` | partly cloudy (falls back to `clear-*`) |
| `partly` | partly cloudy, day or night |
| `cloudy` | mostly cloudy or overcast |
| `rain` | raining or drizzle |
| `snow` | snowing |
| `storm` | thunderstorms or lightning in the last hour |
| `fog` | fog |
| `wind` | strong wind with no precipitation |
| `default` | any scene without its own photo |

Where to put them:

- **GitHub Pages:** commit them here (`web/backgrounds/`).
- **Docker:** mount a folder at `/data/backgrounds`
  (see the commented line in `docker-compose.yml`), or put them here before building.
- **Linux install:** `/var/lib/tornyx/backgrounds/` (or here, in `/opt/tornyx/web/backgrounds/`).

New photos are picked up within 5 minutes. Use images you have the rights
to; around 1920×1080 and under 500 KB loads quickly. Preview any scene with
`?scene=rain` (also `storm`, `snow`, `fog`, `wind`, `cloudy`, `partly-day`,
`clear-night`, ...).
