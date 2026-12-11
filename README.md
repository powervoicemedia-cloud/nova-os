# NOVA OS

NOVA OS is a Windows-first desktop AI companion built with Electron and Grok by Paul Avila. Its animated orb face blinks, reacts to sound, and changes expression as Nova listens, thinks, and speaks.

## Features

- Living orb with animated eye, smile, and circuitry layers, plus a red spice mood.
- Dark holographic HUD with an FX/Eco toggle, a system clock, and an opt-in microphone-reactive ring.
- Renderer watchdog that checks heartbeats and detects crashes, hangs, and blank frames.
- Windows Start menu, window dock, and a Ctrl+K palette for installed apps and companion controls.
- Optional local dictation and hands-free activation using Windows speech recognition.
- Optional text and voice chat through the Grok API.

## Screenshots (coming soon)

- Animated orb and HUD
- Start menu and command palette

## Requirements and setup

Use Windows 11 and Node.js 24 with npm. Optional local voice needs Windows PowerShell, an installed Windows desktop speech recognizer, and a working default microphone. Spoken replies use an available local system voice.

Run these commands from the project root in PowerShell.

```powershell
npm install
Copy-Item config.example.json config.json
Copy-Item .env.example .env
npm start
```

On launch, the companion opens on the primary display. Use the tray icon or Ctrl+Alt+N to show or hide it.

## Configuration

Settings are read at startup. Restart after editing them.

| Setting | Default | Purpose |
| --- | --- | --- |
| `voiceEnabled` | `false` | Enables Windows speech recognition. Click the orb to dictate or turn on the hands-free control to listen for the configured phrase. |
| `wakePhrase` | `Hey Nova` | Example activation phrase. Pick a phrase that matches the language of the installed desktop recognizer. |
| `spicyFaceImage` | Empty | Optional local PNG or JPEG under 12 MiB. Use an absolute path or one relative to the project root. The image is center-cropped to a square. If it is missing or unreadable, spice mode keeps the normal face with red effects. |
| `windowHelper` | `koffi` | Uses native Windows window controls. Set to `electron` for a read-only list. |
| `preview` | `false` | Opens a framed window and disables Windows speech recognition. |
| `hotkeys.toggle` | `Control+Alt+N` | Shows or hides NOVA OS. Set an empty string to disable. |
| `hotkeys.quit` | Empty | Optional Electron accelerator to quit. |
| `XAI_API_KEY` in `.env` | Empty | Optional xAI API key. |
| `XAI_MODEL` in `.env` | Empty | Optional Grok model ID enabled for your xAI account. |

With both xAI settings present, NOVA OS sends typed prompts and speech transcripts to xAI along with recent conversation turns. Chat history stays in memory between requests. Leave those settings blank for local use. The audio ring analyzes microphone input locally when switched on, and hands-free listening turns off when the window is hidden. Put any custom image in `private/` or outside the project.

## Project structure

| Path | Purpose |
| --- | --- |
| `main.cjs`, `preload.cjs` | Electron lifecycle, recovery, and renderer IPC. |
| `renderer/` | Shell, orb, HUD, command palette, Start menu, and face layers. |
| `voice.cjs`, `voice-worker.ps1` | Optional Grok chat and local Windows speech recognition. |
| `windows.cjs`, `startmenu.cjs`, `shell-apps.cjs` | Windows window controls and app discovery. |
| `storage.cjs` | Local drive capacity summary. |
| `demo.cjs` | Demo mode detection and local feed loading. |
| `demo-data/` | Fictional inbox, calendar, smart-home, vehicle, and weather feeds. |

## Demo mode

Demo mode fills the dashboard with fictional sample data from `demo-data/`. All demo data is fictional, and no accounts are contacted in demo mode.

From the project root in PowerShell, run either command below, or set `"demo": true` in `config.json` and start NOVA OS.

```powershell
$env:NOVA_DEMO="1"; npm start
```

```powershell
npx electron . --demo
```

## License

Copyright (c) 2026 Paul Avila. All rights reserved. Source is shared for viewing only; no copying, reuse, or redistribution of the code or the NOVA orb artwork without written permission. See LICENSE.
