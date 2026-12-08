# WORLD WAR: GLOBAL DOMINION

A Persian-first, mobile-friendly browser strategy game (PWA) with a Node.js/Express API and PostgreSQL persistence.

## Implemented in this development build

- Persian RTL responsive interface and installable PWA shell
- 30 seeded countries stored in PostgreSQL
- Interactive world map with country borders based on Natural Earth 1:50m data; 30 game countries are highlighted by ownership and selectable on the map
- Registration/login with bcrypt password hashing and 7-day JWT sessions
- Permanent single-owner admin claim stored in PostgreSQL; subsequent users cannot become admin even if they know the bootstrap key
- Phone-based one-time login codes: admin-only dashboard display, 10-minute expiry, five-attempt limit, single-use verification
- First-account administrator bootstrap using a private environment variable
- One country per player, enforced transactionally
- Shared world status: waiting, running, paused; the world can start after at least **2 countries** are claimed
- Country treasury, population, tax rate, food, energy, fuel, raw materials, steel, machinery, electronics, consumer goods, and medicine
- Production chains: mining/oil extraction, farming, power generation, machinery, steel, electronics, consumer goods, and medicine
- Building investments for farms, factories, power plants, mines, and research labs
- Hourly economic tick with a database lock to prevent duplicate turns across server instances
- Resource marketplace with reserved stock, purchase settlement, and cancellation
- Diplomatic proposals and accept/reject responses
- Global chat API and database-backed event history
- Abstract land, air, and naval readiness upgrades
- Player-declared wars with defender response, three-round abstract engagements, readiness-based scoring, and war results
- Profile avatar uploads stored in PostgreSQL (PNG/JPEG/WEBP, up to 1 MB)
- Public leaderboard and event feed
- Editable player display name
- Admin controls for scheduling, starting, pausing, changing turn speed, and manually advancing the world
- Admin moderation for player bans, country ownership/resources, message deletion, and global announcements
- Diplomacy effects: non-aggression/alliance pacts block war declarations, sanctions block trade, and accepted peace proposals end active wars
- World clock pause/resume across graceful server shutdown and restart; downtime is not converted into missed turns

The map geometry is served from the public `world-atlas` CDN and is based on Natural Earth country boundaries. The map falls back to the country list if the external map libraries or data are unavailable.

## Local backend setup

Requirements: Node.js 20+ and PostgreSQL.

1. From the repository root, run `cd server && npm install`.
2. Copy `.env.example` to `.env` and set `DATABASE_URL`, `JWT_SECRET`, and `ADMIN_BOOTSTRAP_KEY`.
3. Run `npm run db:init` once to create/update the schema and seed the 30 countries.
4. Run `npm start` from the `server/` directory. The server loads `.env` automatically.

The first account must provide the private `ADMIN_BOOTSTRAP_KEY` and a phone number; it permanently claims the single administrator slot in PostgreSQL. Later accounts cannot become administrators even if they know that key. Phone login requests create six-digit codes visible only in the administrator dashboard; codes expire after 10 minutes and are invalidated after use or five failed attempts. The admin manually relays the code to the player. This is not SMS delivery. Never commit secrets.

## Phone hosting on Android

A Persian step-by-step guide and Termux scripts are available in [`termux/README.fa.md`](termux/README.fa.md). This runs the API on the phone and uses the existing Neon PostgreSQL database. The optional Cloudflare Quick Tunnel provides a temporary public URL for testing; it is not production hosting.

## Validation

- Browser JavaScript: `node --check app.js`
- Backend JavaScript: `cd server && npm run check`

## Not yet complete

This is an active development build, **not yet a finished or deployed multiplayer game**. Remaining work includes deeper market price simulation, more diplomacy controls, integration tests, and a complete security review. Military gameplay is currently abstract readiness management, not a tactical combat simulator.

## Hosting status

The repository is public, but no production hosting service has been successfully deployed and no live game URL is available yet. The game requires the Express backend and PostgreSQL database to be hosted continuously for independent players to share the same world. Do not treat the GitHub repository page as the playable game.
