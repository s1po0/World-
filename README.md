# WORLD — Isolated Island

A realistic 3D open-world hunting, stealth, and exploration game built with **Three.js**, **Vite**, and **TypeScript**.

Venture from a sunlit southern cove across a vast procedural island filled with alpine peaks, pine forests, wild predators, and shifting weather. Track your prey with ballistic sniper physics — and journey deep into the northern valley to discover an isolated village of people who have never seen the outside world.

## Features

- **Realistic Atmosphere & Ocean**: Analytic Rayleigh/Mie sky dome, drifting procedural clouds with silver-lining lighting, stars & moon at night, dynamic PMREM environment reflections, `ACESFilmicToneMapping`, subtle HDR bloom, and a custom **GLSL Gerstner-wave ocean** with Fresnel reflections, Beer-Lambert depth absorption, subsurface crest scattering, and shoreline surf foam.
- **Vast Procedural Island**: Large `1600 × 1600m` multi-biome heightmap terrain (`fBm` + ridged multifractal alpine ridges), procedural micro-normal map, hidden northern village valley, and wind-swaying instanced forests, boulders, and grass (`InstancedMesh`).
- **Muddy Summit Track**: A procedurally textured mud road from the cove to the snowy north-eastern summit, with normal and roughness maps, ragged verges, and puddles that mirror the sky and forest (planar reflection). Feet, hooves and bullets throw water and mud.
- **Cinematic Rendering**: Ray-marched Rayleigh/Mie atmosphere, soft contact shadows, snow with subsurface-scattering glow, volumetric sunbeams, camera motion blur, and a film-style color grade.
- **Realistic Sniper & Ballistics**: 3D bolt-action rifle, high-magnification scope (`RMB`) with breathing sway and hold-breath stabilization (`Shift`), laser rangefinder, dynamic wind drift, gravitational bullet drop, recoil, muzzle flash, impact particles, and binoculars (`B`).
- **AI Wildlife & Tracking**: Deer, boars, wolves, and soaring birds with wandering, grazing, gunshot fleeing, night wolf attacks, blood tracking trails, and distance-based trophy scoring.
- **Isolated Inland Village**: Deep inside the island sits a secluded tribe settlement with thatched timber huts, watchtowers, perimeter torches, a central bonfire with a rising smoke plume visible from the ridges, and patrolling/curious human AI with an intrusion alert meter.
- **Survival & Procedural Audio**: Deployable healing campfires (`F`), Night Vision mode (`N`), crouch stealth (`C`), live Time-of-Day slider, and zero-dependency `Web Audio API` soundscapes (mountain wind, ocean surf, footsteps, echoed rifle crack, hit confirmation, discovery chime).

## Controls

| Key | Action |
| --- | --- |
| `WASD` / Arrows | Move |
| `Mouse` | Look around |
| `Shift` | Sprint / Hold breath (while scoped) |
| `Space` | Jump |
| `C` | Toggle Crouch / Stealth |
| `LMB` | Fire sniper rifle |
| `RMB` | Toggle Sniper Scope |
| `B` | Toggle Binoculars / Rangefinder |
| `N` | Toggle Night Vision |
| `R` | Reload |
| `F` | Place Campfire (restores HP) |

## Run Locally

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm run preview
```

## Development Steps

1. Vite + TypeScript + Three.js foundation, sky dome, clouds, GLSL ocean, day/night cycle
2. Large procedural island terrain, hidden village valley, and wind-swaying instanced foliage
3. First-person controller, stealth/noise system, terrain collision, and full HUD
4. 3D bolt-action sniper rifle, scope zoom, wind & bullet-drop ballistics, and binoculars
5. AI wildlife (deer, wolves, boars, soaring birds), blood trails, and hunting loop
6. Secluded inland village with huts, watchtowers, smoke plume, and isolated human AI
7. Procedural Web Audio, deployable campfires, and night vision optics
8. Final build verification and README documentation
