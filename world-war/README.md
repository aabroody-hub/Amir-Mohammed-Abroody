# WORLD WAR — independent game project

This is an independent game workspace. It does not modify or reuse the legacy WORLD WAR: GLOBAL DOMINION game data or source files.

## Confirmed game rules
- 30 country slots; minimum 5 human commanders before the owner can start the world.
- Every country has one commander. After launch, every unclaimed slot is filled by an active AI commander.
- Each country starts with 500,000 people, $100,000,000 treasury, housing, government headquarters and a basic factory.
- Economy advances in hourly cycles; construction, diplomacy and military movement are intended to operate in real time.
- Global trade uses timed shipments, route disruption and optional cargo insurance.
- Player/AI banks and insurers, reinsurance, a global insurance guarantee fund and national deposit guarantee funds.
- Owner account has full authority. Three specialist admin roles are limited to their own scopes. Players have no admin access.

## Initial 30-country roster
Iran, United States, China, Russia, India, Germany, France, United Kingdom, Japan, Türkiye, Brazil, Canada, Australia, Saudi Arabia, Egypt, South Africa, Nigeria, Indonesia, South Korea, Italy, Spain, Mexico, Argentina, Pakistan, Ukraine, Poland, Sweden, Norway, United Arab Emirates and Kazakhstan.

Each country has one signature resource and a wider natural-resource profile. No resource is globally exclusive; trade allows imports.

## Implementation status (2026-12-15)
- [x] Independent Git branch and mobile-first Persian RTL shell.
- [x] Neon project/database inspected; 30 country slots and 29-resource catalog confirmed.
- [x] Baseline economy, starter buildings, population-health and storage rows initialized for all 30 slots.
- [x] Country roster and natural-resource profiles seeded (30 unique country codes; 870 country/resource profile rows).
- [x] Role-based admin schema, player command queue, game event log and system job idempotency table created.
- [x] Backend API function deployed (health, world status, roster, session-backed player profile, country selection and owner-only world start).
- [x] Hourly economy worker deployed and scheduled on the hour (UTC); it only advances a world whose status is running.
- [x] Client UI connected to API endpoints; commander sign-in/sign-up and country selection screens added.
- [ ] Live HTTP/browser test of the deployed API and Better Auth proxy.
- [ ] Assign the owner's authenticated account to the owner role; this requires the owner to create/sign in to the account first.
- [ ] Specialist admin invitations and scoped permissions.
- [ ] Full construction/workforce/resource simulation and AI commander decision loops.
- [ ] Trade contracts, logistics, diplomacy, intelligence, military training and combat systems.
- [ ] Banking, insurance, reinsurance and guarantee-fund operations.
- [ ] High-fidelity 3D country terrain, cities, buildings, units, camera controls, animation and mobile optimization.
- [ ] End-to-end testing, security review, deployment hardening and Android APK packaging.

## Architecture
- Client: HTML/CSS/JavaScript, Three.js and ThreeGlobe; mobile-first and Persian RTL.
- Database/Auth: Neon Postgres and Managed Better Auth.
- API: Neon Function `wwapi`.
- Scheduled economy: Neon Function `econ`, hourly UTC trigger.
- Source branch: `world-war`.

## Graphics direction
The intended target is a realistic, cinematic 3D strategy/action game: satellite-style Earth globe, atmospheric lighting, detailed terrain, physically scaled cities and military installations, animated units, realistic materials, shadows and mobile-adaptive quality settings. The current globe/HUD is an early visual foundation, not the final 3D game world.

## Build order
Continue implementing secure owner/admin access, then country simulation, AI, logistics and military gameplay. Complete the high-fidelity 3D world and mobile performance pass before producing the Android release. Never label the project a final release until these systems pass tests.
