# PoGO Daily Focus — Even Realities G2 Dashboard Widget

An Even Hub 2.5 (`Even App 2.5.0+`, `min_sdk_version 0.0.16+`) Dashboard Widget + Plugin Settings companion for **Even Realities G2** smart glasses. It fuses live **LeekDuck (ScrapedDuck)** events/raids/research and **PvPoke** GL/UL/ML rankings with the CP engine and meta evaluation models from **PokemonGoDexSearchTool** and **pokemon_go_organizer**.

## Features

- **Card (`352×288`) & Expanded (`576×288`) Dashboard Views**: Built against the official `widget/layout.json` and `widget/manifest.json` spec (`<= 32` UTF-8 bytes in `defaultData`, `<= 512` UTF-8 bytes per live container).
- **Daily Events & Countdowns**: Highlights active & upcoming timed events (Max Battle Days, Community Days, Spotlight Hours, Raid Hours, GBL leagues) in your local IANA timezone.
- **Exact 100% IV Raid / Max Boss CPs**: Shows L20 and L25 Weather-Boosted Hundo CPs ranked by PvE eDPS tier + PvPoke rank.
- **PvPoke Standouts & IV Cues**: Surfaces Top-100 Great/Ultra/Master League candidates from today's raids, spawns, and Field Research (including evolution-line mapping and `LowAtk` / `XL 15s` / `15A` IV cues).
- **Plugin Settings Sync**: Configure Focus Mode (`balanced`, `raids`, `pvp`), League filter, Timezone, and Pinned Bosses in the Even App settings page (`bridge.setLocalStorage`).

## Development & Testing

```bash
# 1. Refresh seed data from PokemonGoDexSearchTool & pokemon_go_organizer
npm run sync:data

# 2. Run unit & Even Hub 2.5 spec compliance tests
npm test

# 3. Start local Vite dev server + /api/widget middleware on LAN (port 5173)
npm run dev
```

## Preview on Even G2 Hardware (Widget Preview)

```bash
# Print your LAN URL and exact QR command
npm run qr

# Point public/widget/manifest.json & app.json to your LAN dev API while testing locally
npm run endpoint -- --url "http://<your-lan-ip>:5173/api/widget"

# Generate QR code and scan in Even App -> Profile -> Developer hub -> Widget preview
npx evenhub qr --url "http://<your-lan-ip>:5173/"
```

## Deploy Worker & Package `.ehpk`

```bash
# 1. Deploy the Cloudflare Worker API
npx wrangler deploy

# 2. Point widget/manifest.json & app.json to your deployed Worker URL
npm run endpoint -- --url "https://<your-worker>.workers.dev/api/widget"

# 3. Build Vite assets and package into dist/pogo-daily-focus.ehpk
npm run pack
```
