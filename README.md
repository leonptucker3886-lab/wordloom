# Threadglow

v4 (2026-12-11): LeonLink overhaul — night square / parchment / one gold accent, Cinzel+Georgia headings, 5s "LEONLINK presents" intro (tap to skip), game controls fire on pointerdown with bigger targets. Playgama package is built separately (Bridge SDK, no Glow/external links) and is not this deploy.
Threadglow — a calm, ad-free word scramble built with vanilla JS and Tailwind CSS. Part of the LeonLink / Afterglow arcade: https://leonlink.net/lobby/

Modes: Zen (endless, optional word-world packs), Sprint (90 seconds, +6s per solve, banks to 99s), Daily (five seeded words, easy to hard, streaks). 222 words across six worlds (Nature, Cosmos, Kitchen, Music, Tech, Myth). Unlockable aurora themes and ranks by lifetime solves. Progress is saved in localStorage under the original `wordloom.v1` key so existing players keep their stats.

## PWA / install / offline
Installable (`manifest.webmanifest` + 192/512/maskable icons cropped from the card art) with an install card on the home screen: Chrome/Android get the real install prompt, iOS Safari gets Add to Home Screen instructions, dismissal is remembered for 30 days.

`sw.js` caches the app shell so the game plays offline after first load. Update strategy is deliberately anti-stale: versioned cache, network-first for HTML and code (js/css/manifest) with cache fallback, cache-first only for images/icons and Google Fonts. A new worker waits instead of swapping silently — players see "New version — tap to update" and only then reload, never mid-game. **Bump `VERSION` in `sw.js` on every deploy that changes a shell file.**

Daily reminder: there is no backend, so there is no real scheduled push (Web Push needs a VAPID server; Periodic Background Sync is Chrome/Android-only, roughly 12-hourly at the browser's discretion, and absent on iOS). Rather than fake a toggle that never fires, the home screen shows an honest daily/streak nudge ("streak on the line" / "today's daily is waiting" / "done"), refreshed on open, on return to the front, and at midnight, plus an app-icon badge where the platform supports it. No notification permission is requested.

Note: `og.jpg` (the social-share image) and the PWA icons (`icon-192.png`, `icon-512.webp`, `icon-maskable-512.webp`, `apple-touch-icon.png`, cropped from that same card art) are included in Vercel deployments but are not in this repo — the GitHub connector used here only pushes text files. Keep copies with the deployment files or the share image and install icons will 404.
