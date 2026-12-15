# WORLD WAR — independent game project

This is an independent game workspace. It does not modify or reuse the legacy WORLD WAR: GLOBAL DOMINION game data or source files.

## Confirmed game rules
- 30 country slots; minimum 5 human commanders before the owner can start the world.
- Every country has one commander. After launch, every unclaimed slot is filled by an active AI commander.
- Each country starts with 500,000 people, $100,000,000 starting capital, housing, government headquarters and a basic factory.
- Economy advances in hourly cycles; construction completion is processed every minute.
- Global trade uses timed shipments, route disruption and optional cargo insurance.
- Player/AI banks and insurers, reinsurance, a global insurance guarantee fund and national deposit guarantee funds.
- Owner account has full authority. Three specialist admin roles are limited to their own scopes. Players have no admin access.

## Initial 30-country roster
Iran, United States, China, Russia, India, Germany, France, United Kingdom, Japan, Türkiye, Brazil, Canada, Australia, Saudi Arabia, Egypt, South Africa, Nigeria, Indonesia, South Korea, Italy, Spain, Mexico, Argentina, Pakistan, Ukraine, Poland, Sweden, Norway, United Arab Emirates and Kazakhstan.

Each country has one signature resource and a wider natural-resource profile. No resource is globally exclusive; trade allows imports.

## Implementation status (2026-12-15)
- [x] Independent Git branch and mobile-first Persian RTL shell.
- [x] Neon database initialized with 30 countries, 29 resources and 870 natural-resource profile rows.
- [x] Baseline population, treasury, starter buildings, initial food stock, health profiles and limited storage initialized for all 30 countries.
- [x] Expanded building catalog (40 types) and 22 building-to-resource production rules, including cold storage, silos and fuel tanks.
- [x] FIFO resource batches, perishable expiry, cold-chain protection and minute-based construction/training completion worker.
- [x] Five military branches, training levels and workforce/treasury-checked recruitment pipeline.
- [x] Five-minute AI commander decision cycle with distinct diplomatic, industrial, defensive and expansionist personalities, plus ten-minute public statements and world-event feed.
- [x] Global resource market, player trade proposals and acceptance, fixed/floating pricing, recurring contract intervals, road/rail/sea/air transport selection, FIFO stock reservation, time-based shipments, delivery settlement and optional standard/full AI-insured cargo.
- [x] Central banks for all 30 countries, AI private bank, player-owned bank creation, country deposit accounts, deposits, withdrawals, credit/loan requests and repayments, hourly interest accrual and economy/fund/depositor-scaled national deposit guarantee coverage.
- [x] Role-based admin schema, one-country-per-player constraint, one-time owner claim token, specialist admin assignment, player command queue, event log and idempotent system-job records.
- [x] Neon API deployed: health, world/roster, Better Auth proxy, player profile, country selection, country overview, building catalog, construction request, owner-only world start and AI slot initialization.
- [x] Hourly economy worker deployed with an hourly UTC trigger; it only advances a world whose status is running.
- [x] Construction completion worker deployed with a minute-based trigger.
- [x] Client UI connected to the API; commander sign-in/sign-up, country roster, country overview, resource inventory, storage status and construction queue added.
- [x] Initial procedural 3D national terrain scene with one-finger orbit, two-finger pan/zoom, keyboard camera movement, roads, trees and starter building models.
- [x] Interactive 3D Earth with borders and click targets for the 30 selected country slots.
- [x] Capacitor Android project configuration points to the hosted same-origin game shell; GitHub Actions builds a debug APK. Web UI updates can ship server-side without reinstalling the Android shell.
- [x] Live GitHub Actions smoke test for API health, world record and 30-country roster.
- [ ] Full browser test of Better Auth sign-up/sign-in and player account flow.
- [ ] Owner must sign up/sign in and claim the one-time owner activation code; this is the only required owner bootstrap action.
- [ ] Specialist admin invitations and scoped permissions.
- [ ] Complete workforce allocation, production chains, power, storage capacity/decay and AI economic decision loops.
- [ ] Trade contracts, logistics, diplomacy, intelligence, military training and combat systems.
- [ ] Banking, insurance, reinsurance and guarantee-fund operations.
- [ ] Replace procedural placeholder geometry with detailed PBR/glTF terrain, city, building and military assets; add animated units, combat effects and full mobile optimization.
- [ ] End-to-end testing, security review, deployment hardening and Android APK packaging.

## Architecture
- Client: HTML/CSS/JavaScript, Three.js and ThreeGlobe; mobile-first and Persian RTL, served from the same Neon origin as the API so web-game updates can be published without reinstalling the Android shell.
- Database/Auth: Neon Postgres and Managed Better Auth.
- API + hosted game shell: Neon Function `wwapi` serves the app assets and API from one HTTPS origin, keeping Better Auth cookies first-party and enabling web-content updates without APK replacement.
- Scheduled economy: Neon Function `econ`, hourly UTC trigger.
- Construction completion: Neon Function `build`, minute UTC trigger.
- Source branch: `world-war`.

## Graphics direction
The intended target is a realistic, cinematic 3D strategy/action game: satellite-style Earth globe, atmospheric lighting, detailed terrain, physically scaled cities and military installations, animated units, realistic materials, shadows and mobile-adaptive quality settings. The current globe/HUD is an early visual foundation, not the final 3D game world.

## Build order
Continue implementing secure owner/admin access, then full country simulation, AI, logistics and military gameplay. Complete the high-fidelity 3D world and mobile performance pass before producing the Android release. Never label the project a final release until these systems pass tests.
