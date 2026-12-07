# WORLD WAR: GLOBAL DOMINION

A Persian-first, mobile-friendly browser strategy game (PWA) with a Node.js/Express API and PostgreSQL persistence.

## Implemented in this development build

- Persian RTL responsive interface and installable PWA shell
- 30 seeded countries stored in PostgreSQL
- Registration/login with bcrypt password hashing and 7-day JWT sessions
- First-account administrator bootstrap using a private environment variable
- One country per player, enforced transactionally
- Shared world status: waiting, running, paused; the world can start after at least **2 countries** are claimed
- Country treasury, population, tax rate, food, energy, fuel, and raw materials
- Building investments for farms, factories, power plants, mines, and research labs
- Hourly economic tick with a database lock to prevent duplicate turns across server instances
- Resource marketplace with reserved stock, purchase settlement, and cancellation
- Diplomatic proposals and accept/reject responses
- Global chat API and database-backed event history
- Abstract land, air, and naval readiness upgrades
- Public leaderboard and event feed
- Editable player display name
- Admin controls for scheduling, starting, pausing, and manually advancing the world

## Local backend setup

Requirements: Node.js 20+ and PostgreSQL.

1. From the repository root, run `cd server && npm install`.
2. Configure `DATABASE_URL` with the PostgreSQL connection string.
3. Configure `JWT_SECRET` with at least 32 random bytes.
4. Configure `ADMIN_BOOTSTRAP_KEY` with a long private one-time registration key.
5. Apply `server/schema.sql` once to a fresh database.
6. Run `npm start` from the `server/` directory.

The first registered account must provide the bootstrap key and becomes the administrator. Later accounts are regular players. Never commit real secrets or send them in chat.

## Validation

- Browser JavaScript: `node --check app.js`
- Backend JavaScript: `cd server && npm run check`

## Not yet complete

This is an active development build, **not yet a finished or deployed multiplayer game**. Remaining work includes a full interactive geographic map, deeper production chains and market price simulation, avatar upload/storage, phone/email verification, expanded administration and moderation, integration tests, and a complete security review. Military gameplay is currently abstract readiness management, not a tactical combat simulator.

## Hosting status

The repository is public, but no production hosting service has been successfully deployed and no live game URL is available yet. The game requires the Express backend and PostgreSQL database to be hosted continuously for independent players to share the same world. Do not treat the GitHub repository page as the playable game.
