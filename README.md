# machin-carto-bauges

A 3D map of the **Cœur des Bauges** (14 communes, Savoie) in the browser: the terrain from IGN's LiDAR HD, the
aerial photos, IGN's LiDAR point clouds, hiking trails, slope and aspect, the sun and the mountains' shadows at any day and hour. The interface is in French.

The geography and maths are written in [machin](https://github.com/javimosch/machin) (MFL) and compiled to
WebAssembly (`src/core.src`); `web/app.js` and `web/lidar.js` do WebGL, input and DOM. The LiDAR files are decompressed by
[laz-perf](https://github.com/hobuinc/laz-perf) (Apache-2.0, in `web/vendor`). No framework, no server of our own,
no API key.

> **Heads-up:** the jumper's ragdoll and the walking mode use **vacille**, a private physics library, so `web/pilot.wasm` is not in
> this repo. Without it the map, flight, clouds, houses and trees all work, but the jumper is a marker and there is no walking on land.
> The built models (`game/models/jumper.skin`) are included, so you only need `tools/assets.sh` to change them.

Inspired by [FatCarto](https://fatcarto.com) by Edouard Bozon, which does far more for the Mont-Blanc massif.
This is an independent implementation written from scratch: it uses none of its code, data or assets.

## Run

    ./run.sh          # then open the printed address

The built `web/core.wasm` and the data are in the repository, so this needs only Python and a browser with WebGL2.
The first load is about 9 MB; 5 m terrain tiles (11 MB in all) follow as you zoom in.

## The jump (parapente)

"📍 Se poser ici" (or a double-click on the map) skips the plane, the jump and the landing: click anywhere and he stands there, facing the way the map camera looked.

"🪂 Saut en parapente" in the panel. A light plane circles the massif on autopilot; jump, fly the freefall,
open the paraglider and land by the flag in one of the villages.

| phase | keys |
|---|---|
| plane | ← → turn, ↑ ↓ climb and descend, **J** jump (the plane flies on without you) |
| freefall | ← → turn, ↑ track (forward, slower fall), ↓ head down, **Space** open |
| paraglider | ← → one brake, ↓ both (slow, then flare), ↑ speed bar |
| on foot | ↑ ↓ walk, ← → turn, Shift run, **C** sit and meditate (any step stands up), **V** first person, **T** next piece of music |

Also: drag to look around, R recentre, M mute the variometer, Enter replay, Esc leave.

**On land** the camera can go first person (`V`: his eyes, the body hidden; dragging looks around) and he can sit cross-legged (`C`,
an elan pose, `game/poses/sit.pose`, blended in over a second). Both only exist on his feet, and fall back on their own when he is not.

**Time** (top right, in the game too): hour and day sliders from midnight to midnight, presets Dawn, Noon, Evening, Sunset and
Night worked out from where the sun really is on the chosen day, and a time lapse (×120, ×600, ×3000). The sky (`web/sky.js`) follows the
sun: a warm band at dusk and dawn, the sun's disc, then stars and a moon. Trees, houses and grass go dark with it.

**Music** (`web/music.js`), heard only on land: four synthesised pieces (singing bowls, morning breeze, frozen lake, starry night), made of
Web Audio oscillators, filters, a hall reverb and a random pick of notes, so no recording is involved and no two plays are alike. `T` moves to the
next one with a crossfade; `M` silences it with the variometer. It starts when he stands, stops when he is no longer on his feet.

Land on your feet by flaring near 2–3 m, into the wind, on ground that is not too steep — flaring
too early balloons, then stalls and drops in. Held deep, the brakes mush and then stall the wing
(hands up to recover, in a dive); one brake pulled deep while slow spins it, and a deep turn held
tightens into a spiral. A hard arrival hands the jumper to a ragdoll: on a slope he tumbles, and
he gets up only once still and if he has enough health left.

- Flight (plane, freefall, wing, thermals over sunny slopes, wind on the ridges) is machin: `src/flight.src`.
  The wing flies a polar (min sink about 1.0 m/s at 36 km/h with a touch of brake, trim 39 km/h at
  about 10:1, full bar 55 km/h sinking 2.6 m/s) with energy trades (flare and surge), pendulum pitch,
  stall, spin and spiral, thermals that lean downwind and sink at their edges, lee-side rotor sink,
  turbulence in lift, and wind easing near the ground. Still a game model tuned around real figures
  (52 m/s falling flat), not a flight simulator.
- The body is [elan](https://github.com/javimosch/elan) poses (`game/poses/`) on a mesh modelled with forma and
  rigged with ossature (`tools/assets.sh`), and, when it hits, the **vacille** ragdoll on Jolt compiled to wasm
  (`game/pilot/`, `build-pilot.sh`).
- vacille is private: `web/pilot.wasm` is built only where its sources exist and is **not committed**. Without
  it the game still flies, with a marker in place of the jumper and no ragdoll or walking.
- The plane is an original generic design.
- Trees are drawn from the LiDAR vegetation points (highest point per 4 m cell, instanced crowns) below 700 m above ground; the valleys fill with volumetric clouds (a ray-marched density volume after machin-clouds, depth-aware, at a resolution that follows the frame time).
- **Houses**: 19,088 buildings from IGN's BD TOPO (`tools/bake_houses.py`: footprint fitted to a rectangle, height, use) stand on their
  footprints in the game. 19 variants written as text for [pignon](https://github.com/javimosch/pignon)
  (`tools/gen_houses.py` writes `game/houses/*.pig`): six village houses (gable, hip, low, a 3-storey row, a 4-storey block), four chalets
  (small to three storeys), five farms (a long 30 m farm, a board barn, a hipped farm, an alpine hut) and four sheds (a flat-roofed garage,
  a hangar). Their materials are written for [machin-texgen](https://github.com/javimosch/machin-texgen). `tools/bake_archetypes.py`
  bakes them into one mesh and a texture atlas. A building takes the variant closest to its footprint and storey count (BD TOPO), the family
  from its use, size and altitude (chalets mostly above 900 m), and is stretched to its footprint. Sizes follow the data (houses about
  13 x 9 m, farms about 29 x 14 m, annexes about 8 x 6 m). Roof pitches follow the Cœur des Bauges PLUi règlement (modification n°4,
  2024): at least two pans, 60 to 70 % minimum on main buildings (so 50 to 75 % here), grey roofs. Within 800 m you get the textured
  model, beyond that a plain box with a gable roof. The look follows photographs of Savoie
  farms and chalets seen on Wikimedia Commons (cream render and shutters, boards and balconies, pale grey roofs); the photos themselves
  are not in this repository.
- **Grass** (`web/grass.js`): a WebGL2 port of [OpenGrass](https://github.com/javimosch/opengrass) (MIT), the Godot grass add-on: blades follow
  the camera in 8 m tiles thinned with distance, tussocks, wind with gusts (the game's wind), arching blades, seed heads, the sun shining
  through thin blades, and blades that part round the jumper and stay laid along the path he walked. It is only drawn within 40 m of
  the ground, up to 38 m round the camera (about 100,000 blades), the OpenGrass "meadow" look (a "fescue tussock" look above 1,500 m).
  The ground height is a window of the terrain, and the sharp photo decides where grass grows (green rather than grey or red,
  not the dark of a forest) and tints it a little, so there is none on roofs, roads or rock. Without the sharp photo (offline) there
  is no grass. Ported without OpenGrass's trails texture, density mask, horizon culling or presets other than two.
- Close to the ground, the map fetches sharper IGN photos (2 m and 0.5 m a pixel) as you go, from
  `data.geopf.fr`. Offline you get the baked 4 m map.

## What it does
- **Vue**: aerial photo, shaded relief, or LiDAR points. Photo and relief: Closer than about 9 km, the terrain around the centre of the view
  is redrawn at **5 m** from 1.3 km tiles.
- **LiDAR**: the raw points of IGN's LiDAR HD (trees, roofs, rock), streamed from IGN for what you look at, up to
  2.5 million at a time, coloured from the aerial photo or by class (ground, vegetation, building, water). Choosing
  it flies in close; beyond 4 km you are asked to zoom. Depth shading (eye-dome lighting) gives the shapes.
- **Sentiers**: the paths mapped in OpenStreetMap (unmarked ones appear as you come closer), the marked routes,
  and a list of named routes that highlights one and flies to it.
- **Analyse**: slope (30° / 35° / 40° / 45°), aspect, flat ground (under 7° / 12°).
- **Sun**: day and hour in French time, with cast shadows from the surrounding mountains.
- **Names**: villages, summits, huts and passes; names hidden by a ridge are not drawn.
- **Communes**: outlines, a list that flies to each one, and the commune under the pointer with altitude and slope.

Drag to move, right-drag (or Shift / Ctrl) to turn and tilt, wheel to zoom, double-click to fly in.
Keys: arrows, `q` `e`, `+` `-`, `n` (north). Two fingers on a touch screen.

The address takes a view: `?x=&z=&dist=&yaw=&pitch=&day=&hour=&view=&analysis=&trails=0&route=` (metres from the centre, radians).

## Limits
- The terrain is sampled every **5 m** close up and 20 m from afar: cliffs are smoothed, so **slope is
  indicative and not a safety tool**. Do not plan a winter route or a flight from it.
- The photos are about **9 m per pixel**: close up they are blurry, much coarser than the terrain under them.
- Trails are what OpenStreetMap holds: they may be missing, closed or wrongly placed. No difficulty grades,
  elevation profiles or route planning.
- 5 m tiles need a browser with `DecompressionStream` (any recent one).
- LiDAR needs a connection to IGN (the rest works from this repository alone) and **downloads a lot**: about
  35 MB and 15 s for a first close view on the machine it was tried on. The slope and aspect analysis does not
  colour the points.
- No weather, ski lifts, takeoffs or airspace.
- The music was only measured (level, peaks, stereo, no gaps), not listened to by anyone yet: it is a taste call. Houses have no lit windows at night, and the stars are a pattern, not the real sky.
- Grass is a look, not a survey: every grassy patch gets the same meadow, whatever grows there, and a path walked is remembered
  for the last 15 steps only. Measured 30 to 45 frames a second in a village on one integrated GPU.
- Houses are a guess from 19 models (the wall and roof material codes of BD TOPO are not used): the real roof shape, colour, storeys and details are not in BD TOPO, so a village looks right
  and an individual house does not match its real one. Houses cast no shadow on the ground.
- Shadows are on a 40 m grid and ignore trees, buildings and mountains outside the map.
- Summer time is taken as day 87 to 299 of the year.
- Controls were tried with a mouse in desktop Chrome; touch and other browsers have not been.

## Close-up ground and trees

`game/terrain/{rock,turf,needles}.mat` are machin-texgen materials, baked by `tools/bake_ground.sh` into `web/data/detail.png` (three layers of one
texture array). Within a few hundred metres the terrain takes turf grain on the grass, scree and rock on slopes over 33 degrees (three projections, no
stretching), and pale colourless flat ground is pulled toward turf instead of reading as snow. Spruces are four overlapping ragged skirts, broadleaves
are lumpy, and both get needle and bark grain near the eye. The clouds fade into the haze at the far end instead of ending on a line, and are
softened slightly when composed, so the per-pixel jitter does not crawl while moving (judged on screenshots, not measured).

## Compact layout (phones)

A `compact` class is set on touch screens, windows under 760 px wide and landscape phones. The panel becomes a bottom sheet (☰), the time panel opens
from a 🕐 button, the game gauges shrink to one line, buttons are at least 38 px, safe-area insets are respected and browser zoom is off. A phone
gets a one-time notice that close views download up to 35 MB. Pressing "Se poser ici" or "Saut" closes the sheet.

## Touch controls

On a touch screen (or `?touch=1`) the game shows a stick at the bottom left that holds the arrow keys, buttons at the bottom right that change with
the phase (Sauter; Ouvrir; none on the wing, where the stick's down is both brakes; Méditer, Vue, Musique, Courir and Rejouer on foot), ✕ to leave,
♪ to mute and 🕐 to open the time panel. Dragging anywhere else looks around. Everything goes through `Game.key`, so a finger and a keyboard
do the same thing. The stick is four-way on/off, not analogue. Tested only with emulated touch in desktop Chrome, never on a phone.

## Quality: light mode for phones

Panel, "Qualité": Auto, Léger, Normal (remembered; a change reloads the page). Auto picks Léger on a touch screen, a small screen, 4 GB of
memory or less, or a mobile user agent. Léger drops the volumetric clouds, the grass and the cast shadows, keeps trees to 650 m and houses to
2.2 km, renders at 0.75 of the screen resolution (pixel ratio capped at 1.5) and creates the canvas without MSAA. In Normal or Auto, if the game
stays under about 18 fps for 5 s it switches to Léger by itself and says so. Measured only in desktop Chrome emulating a phone, never on a phone.

## Build and test

    ./build.sh        # src/core.src -> web/core.wasm (needs machin and zig)
    ./test.sh         # native checks of the core, then the built wasm under node
    python3 tools/bake.py        # fetch the 20 m terrain, photos, communes and places again
    python3 tools/bake_fine.py   # then the 5 m tiles and the trails
    python3 tools/bake_houses.py # the buildings (IGN BD TOPO)
    TEXGEN=.../texgen PIGNON=.../pignon python3 tools/bake_archetypes.py   # the house models

## Data
- Elevation (LiDAR HD) and photos (BD ORTHO): © IGN, Géoplateforme, [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/).
- LiDAR point clouds: © IGN, LiDAR HD, Licence Ouverte 2.0, fetched live from `data.geopf.fr`.
- Commune outlines: [geo.api.gouv.fr](https://geo.api.gouv.fr), Licence Ouverte.
- Trails (`web/data/trails.json`) and place names (`web/data/meta.json`): © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright).

The code is MIT (`LICENSE`); the data keeps the licences above.

## Deploying

`tools/deploy.sh` copies `web/` to a server you own over ssh (`DEPLOY_HOST`, `DEPLOY_PATH`, optional `DEPLOY_URL`, from the environment or an untracked `.deployrc`). `tools/deploy.sh --install-hook` makes every commit deploy in the background (the hook is local, not versioned).
