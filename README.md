# Turn Timer

An offline multi-player turn timer for 2–8 players on one shared device — built for board games, debates, classrooms, and round-robin meetings.

Live site (pending publication): `https://peterkuo.github.io/turn-timer/`

Shared directory: `https://peterkuo.github.io/webApps/`

## Features

- **2–8 players / speakers** with customizable short names and calm, distinct color bands.
- **Two modes**:
  - **Time pool**: personal countdown bank per player with optional per-turn increment (`0s`, `+5s`, `+10s`, `+15s`, `+30s`).
  - **Per turn**: resets on every handoff while accumulating each player's total speaking/thinking time.
- **Single-hand tap pad**: oversized active-player card with tabular monospace digits that never jitter on updates.
- **Last 10 seconds alert**: clear color shift and optional gentle Web Audio cues (10s warning, 3–2–1 ticks, warm two-tone bell at zero, plus live overtime counter).
- **Pause, Skip/Done, and Stats**: mark finished players out of rotation, restore them anytime, and review total time, turn counts, and average turn duration.
- **100% offline & local**: zero accounts, zero external CDNs, zero uploads. Preferences and paused session state stay in local browser storage.
- **18 languages** with automatic primary browser language detection (fallback to English) and RTL support for Arabic.

## Keyboard shortcuts

- `Space`: advance to next player (or resume when paused)
- `P`: pause / resume
- `Ctrl+S` / `⌘S`: download standalone offline HTML

## Page views

On the official site, [GoatCounter](https://www.goatcounter.com/help/privacy) counts online page visits under the fixed path `/turn-timer/`. The request uses a fixed title and a random cache buster. It excludes URL parameters, fragments, user input, player names, and timer actions. Local previews, offline launches, and downloaded files skip counting.

## Updates and offline use

Browser tabs check for a new release each time you open or reload the page. An installed app keeps a separate copy. Use **? → Check for updates and install** in the installed app to upgrade it. To keep a fixed version, download its offline HTML file from **? → Download offline HTML** (or `Ctrl+S` / `⌘S`).

For iPhone and iPad, use Safari's Share menu → **Add to Home Screen**. For Android phones and tablets, open Chrome's menu → **Install** or **Add to Home screen**.

## Development

Use Node.js 22.15+ or 24+ and Git. Run from the project root.

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## Author and license

I write under the pen name TaiOne, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they'll bring Taiwan a little closer to your heart.

[MIT License](LICENSE) · [Handoff](docs/HANDOFF.md)
