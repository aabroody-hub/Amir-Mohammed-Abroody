# WORLD WAR: GLOBAL DOMINION

A Persian-first, mobile-friendly browser strategy game (PWA) with a Node.js/Express API and PostgreSQL persistence.

## Current implementation
- Persian RTL responsive game interface and PWA shell
- 30 seeded countries in the Neon database
- Account registration/login with bcrypt password hashing and JWT sessions
- First-account admin bootstrap using a private environment key
- One-country-per-player ownership enforced in PostgreSQL
- Shared world state and admin start/pause controls (world starts after at least 2 countries are claimed)
- Country economy and resource balances; transactional building investments
- Resource marketplace with reserved listings, purchase settlement, and cancellation
- Diplomatic proposals and responses
- Global/diplomacy message API
- Abstract military readiness data
- Database-backed event log

## Backend setup
Run the service from the repository root:
1. `cd server && npm install`
2. Set `DATABASE_URL` to the Neon PostgreSQL connection string.
3. Set `JWT_SECRET` to a strong random secret (at least 32 random bytes).
4. Set `ADMIN_BOOTSTRAP_KEY` to a private one-time registration key.
5. Run `npm start` from the `server/` directory. For a fresh database, apply `server/schema.sql` once before starting the service.

The first registered account must submit the bootstrap key and becomes the initial administrator. Subsequent accounts are regular players. Never commit secrets or send them in chat.

## Main API routes
- `/api/health`, `/api/world`, `/api/countries`
- `/api/auth/register`, `/api/auth/login`, `/api/auth/me`
- `/api/countries/claim`, `/api/me/country`
- `/api/economy/invest`
- `/api/trade/offers` and offer buy/cancel routes
- `/api/diplomacy`, treaty proposal and response routes
- `/api/messages`
- `/api/admin/overview`, `/api/admin/world`

## Not yet complete
This is an active development build, not a finished commercial game. Remaining work includes a full geographic map, additional production chains and price simulation, automatic hourly economic turns, live chat/notifications (chat refreshes while the reports tab is open), avatar upload/storage, phone/email verification, expanded admin tools, complete automated integration tests, security review, and live deployment. Military gameplay is abstract readiness management only. The current frontend uses the API when deployed with the backend; the local browser demo is not a shared multiplayer world.

## Hosting
Render currently requires billing information before it will create a service in the connected workspace. No paid resource has been created and no live game URL is available yet.
