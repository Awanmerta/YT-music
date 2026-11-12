# YT Music for Windows 11

> **🔒 PRIVATE PROJECT — AUTHORIZED ACCESS ONLY**
>
> This repository and application are strictly **private** and intended solely for personal use by the owner.
>
> **If you somehow obtained access to this project, source code, or build:**
> Please **do not use, copy, modify, host, or distribute** any part of it without explicit permission. Contact the owner immediately:
>
> - **Instagram (Primary):** [@wujutaseliawang](https://instagram.com/wujutaseliawang)
> - **Email (Secondary):** `abangfaried3@gmail.com`

---

## Overview

A private Windows 11 Fluent-styled desktop & PWA music client built around YouTube Music, combining Mica-inspired surfaces, an integrated Spotify-style title bar, personalized recommendations, and local audio support.

### Key Features

- **Integrated Desktop & PWA Shell**: Custom window-controls overlay title bar for Electron and Windows 11 PWA installations with light/dark theme synchronization.
- **YouTube Music Integration**: Live search, home feed, mood filters, playlist browsing, and personalized recommendations powered by listening history and taste feedback (**Show more songs like this** / **Not interested**).
- **Playback & Audio Tools**: 5-band graphic equalizer, crossfade, queue management, synced lyrics, mini-player mode, and local audio file playback.
- **Cloud & Account Sync**: Firebase Authentication and Firestore sync for playlists, liked tracks, recent history, and taste preferences, plus YouTube account sync.
- **Discord Rich Presence**: Optional local desktop Discord RPC integration.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS, Vite, `vite-plugin-pwa`
- **Backend**: Express (`server.ts`), `ytmusic-api`
- **Desktop Wrapper**: Electron (`electron/main.cjs`, `electron/preload.cjs`)
- **Cloud**: Firebase Auth & Cloud Firestore

---

## Local Scripts (Owner Use)

```bash
# Install dependencies
npm install

# Run development server (Express + Vite on port 3000)
npm run dev

# Type-check
npm run lint

# Build production client bundle
npm run build

# Start production server
npm run start
```

Configure environment variables based on `.env.example` before running locally.

---

## Ownership & Contact

All rights reserved. This is an unpublished, private project (`"private": true`).  
If you have ended up with a copy of this repository or build by any means, please contact me on Instagram at **[@wujutaseliawang](https://instagram.com/wujutaseliawang)** (or via email at **`abangfaried3@gmail.com`** as a secondary option).
