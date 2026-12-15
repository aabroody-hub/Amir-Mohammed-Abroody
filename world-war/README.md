# WORLD WAR — independent game project

This directory is a separate project from the legacy WORLD WAR: GLOBAL DOMINION app at the repository root. The legacy root files are intentionally untouched.

## Product direction
- 30 country slots; minimum 5 human commanders to launch a world.
- Unfilled slots are controlled by active AI commanders.
- Each country has one human commander or one AI commander.
- Initial country state: 500,000 population and $100,000,000 starting capital; three starter buildings are part of the confirmed design.
- Hourly economic production/consumption cycle; real-time construction, diplomacy and military movement.
- Global trade with time-based shipments, route disruption, optional cargo insurance and reinsurance.
- Player-owned and AI-owned insurers and banks; global insurance guarantee fund and national deposit guarantee funds.
- Mobile-first Persian RTL interface, cinematic military visual language, intended for a later Android package.

## Owner/admin access
The owner console is a privileged control plane, not a player screen. The intended model is one permanent owner account plus three specialist administrator accounts (four-person governance), with narrowly scoped permissions and audit logs. The owner retains final authority. Never expose admin bootstrap secrets in client code.

## Current implementation status
This branch starts the independent project workspace. It is not a playable release yet. The Neon project world-war is the intended database target. Before production, backend authentication, authorization, transactions, world simulation, tests, deployment, 3D assets and Android packaging must be completed and verified.

## Build order
1. Project shell and mobile UI.
2. Backend API and secure owner/admin authentication.
3. World slots, players, AI commanders and world clock.
4. Country simulation: economy, resources, workforce, construction, health and storage.
5. Trade, logistics, diplomacy, intelligence and military systems.
6. Banking, insurance, reinsurance and guarantee funds.
7. 3D globe and country scene, optimization and accessibility.
8. Automated tests, security review, deployment and Android build.
