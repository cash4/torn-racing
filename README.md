# Torn Racing — A-Class Upgrade Guide

Interactive A-Class racing guide for Torn, built from `Torn Racing - A Class Upgrade Guide.xlsx`.

## Features
- **Best Car by Track:** All 16 tracks with Best of "The Five" and Best Overall builds, tarmac/dirt filtering, and per-car upgrade progress.
- **Builds:** Full 45-upgrade checklists for "The Five" and all 6 Single-Track Cars, with local progress tracking.
- **Torn API v2 Integration:** Connect a **Limited Access** API key on the Garage page to read your enlisted cars, auto-detect each car's 3-letter build code (`TS3`, `TS2`, `TL3`, `DL3`, `DS3`, etc.), assign cars 1-to-1 to builds, and auto-check fitted upgrades. Your API key is stored only in your browser's `localStorage` and is only sent to `api.torn.com`.

## Usage
Open `index.html` directly in any browser, or host it as a static site (e.g., GitHub Pages).

To regenerate `data.js` after editing the spreadsheet:
```bash
python extract.py
```
