# Fire Blow

- **New game**: police or enemy (five characters each), $500/$1000/$2000 to start with, 2/5/10/15 minutes, deathmatch, ranking or capture flag, solo or team, easy to expert,
  up to 12 opponents,
  on one of the maps in `src/maps.ts`.
- **Training ground**: a plain 25 m x 25 m map with one rioter, no timer and unlimited ammo.

    npm install
    npm run dev

Open the address it prints. Esc pauses and frees the mouse.

| Input | Action |
| --- | --- |
| W A S D | move (3.2 m/s, the speed of the `pistol-run` clip) |
| Shift (hold) | walk |
| Control or C (hold) | crouch. Hold C to shoot crouched, because a click with Control held leaves the game |
| Control + left click | pause and free the mouse, and the same again to play on. It never shoots (`src/pause.ts`) |
| Space | jump (separate clips for standing and moving); when killed, the view of a random player still standing, another one each time |
| Mouse / trackpad | aim |
| Left click | shoot; hold for full auto |
| Right click | zoom, one step per click, then off (`zoom` in `src/weapons.ts`). It never shoots |
| 1 to 8 | the guns, in the order of the table below |
| B | burst or full auto / single shots |
| R | reload |
| G | hand grenade: hold to get it ready, let go to throw |
| T | smoke grenade: hold to get it ready, let go to throw |
| F | flash grenade: hold to get it ready, let go to throw |
| Q | use the medical kit |
| E | pick up ammo or a gun |
| H | open or close the shop; while it is open a number chooses a shelf, the next number buys (`SHELVES` in `src/Game.tsx`) |
| Tab | show or hide the ranking |
| Mouse wheel | scroll the event log |
| V | camera: third person / first person, also for the view of someone else |

## Rules

- Everyone has 100 health. What a shot takes depends on the gun (`GUNS` in `src/weapons.ts`; `src/body.ts` finds what was hit):

  | Gun | USD | Head | Body | Arm, leg | Magazine | Fires |
  | --- | --- | --- | --- | --- | --- | --- |
  | 9mm Pistol | | 75 | 25 | 10 | 17 | single |
  | US-556A2 (5.56 mm) | 1500 | 40 | 40 | 15 | 30 | 3-round burst, single; 800 a minute |
  | Type-47 (7.62 mm) | 1700 | 50 | 50 | 20 | 30 | full auto, single; 600 a minute |
  | Scout .308 (sniper rifle) | 3000 | 100 | 100 | 85 | 5 | bolt action, 1.1 s; zooms in two steps |
  | Vektor-91 (5.56 mm) | 2000 | 22 | 22 | 22 | 30 | full auto, single; 700 a minute; one zoom step |
  | Alpen-556 (5.56 mm) | 2200 | 25 | 25 | 25 | 30 | full auto, single; 715 a minute; one zoom step |
  | Volga-30 (sniper rifle) | 2500 | 100 | 50 | 30 | 5 | bolt action, 1.3 s; zooms in two steps, the second twice as near |
  | Tundra-SR (sniper rifle) | 4000 | 100 | 100 | 80 | 5 | bolt action, 1.4 s; zooms in three steps |

- One can carry one of each. Whoever is killed drops all but the pistol, with the ammo for them. Up to 16 guns lie around; the oldest goes first.
- Shots kick the aim up and to the side, and it swings back (`kick`). Empty cartridges and the sparks of a flash grenade are bodies in Rapier (`src/debris.ts`).
- Capture flag: like ranking, always in teams, with nine flags (`src/flags.ts`), 1 - 2 - 3 - 2 - 1 from base to base: one in each base, two halfway to the middle,
  and three across the middle of the map (upper, middle, lower). The three in the middle belong to nobody at the start.
  Stand in the ring for 3 seconds to lower an enemy flag and 3 more to raise yours. With both teams in the ring nothing moves.
  A team that has all nine wins at once; when the time runs out the team with more flags wins, and with as many each the higher score. Respawning takes at least 30 seconds (`FLAG_RESPAWN` in `src/match.ts`).
  The cloth is simulated in `src/cloth.ts`, once for all flags, the red and white one on the clock tower of `wz_simpang-lima1` too.
- Ranking: whoever is killed comes back after 5, 10, 30, 60 or 90 seconds, set under New game. Deathmatch: one life; it ends early once one side is left.
- Team: both teams start and respawn within a few metres of their own `SpawnA` or `SpawnB`. Solo: anywhere on the map.
- In the ranking, Scores counts how many others a fighter killed, Headshots every shot that
  hit a living opponent's head, and Kills how often that fighter was killed.
- A headshot earns 200 USD and a kill 400 USD, so a deadly headshot 600 USD.
- The shop sells the guns, 34 rounds for the pistol (100 USD), 60 for rifles (300 USD), 10 for sniper rifles (400 USD), hand and smoke grenades (250 USD), flash grenades (300 USD) and medical kits (1000 USD) (`AMMO`, `GRENADES`, `MEDKIT` in `src/weapons.ts`). The USD column shows the money left.
- Its pictures are in `public/shop`, rendered from the game's own models. Only the medical kit has no model in the game.
- A medical kit gives back 50 health, up to 100, as soon as Q is pressed. One can carry one, buy another after using it, and keeps it when killed.
  Computer players with 50 health or less buy and use one while no enemy is in sight (`MEDKIT`).
- Nobody carries more than 200 rounds for the pistol, 240 for rifles and 40 for sniper rifles, loaded ones included (`capacity` in `src/weapons.ts`).
- A hand grenade goes off 3.5 seconds after the key is let go, after a jump of 1.8 m. Everyone within 3 m loses 50 health, from there it falls
  to 10 at 8.5 m, and nobody further away is hurt. Whoever has chest or head behind something takes half, both nothing. It hurts its
  thrower but no teammates. One can carry two and they stay with whoever is killed; in training there is no limit. All numbers: `GRENADE`.
- Crates, drums, barriers, benches and generators within 8.5 m fly away (`KICK` in `src/arena.ts`). They stay solid wherever they
  land, and the computer finds its way around them. The physics engine only runs while something moves.
- A smoke grenade opens once it has been lying still for 1.5 s, at the latest 2.5 s after the throw. The smoke grows to 4.5 m in 1.5 s, lasts 18 s and
  fades in the last 3. It hurts nobody. Nobody sees through it, neither computer players nor the minimap nor the crosshair, but bullets pass and
  people within 1.5 m see each other. One can carry two. All numbers: `SMOKE`. `src/smoke.ts` moves 72 puffs per cloud as bodies in Rapier, so walls hold them back.
- A flash grenade goes off 1.5 s after the throw and takes no health. Whoever has it in plain view within 14 m sees nothing for up to 3.5 s, less from
  further away, half when it is to the side and little from behind (`flashSeconds`). Behind a wall one sees all, but within 4 m the ears ring for 0.3 s.
  It blinds friend, foe and thrower. All numbers: `FLASH`.
- Computer players throw flash grenades from more than 9.5 m away, look away from others (`evasive`), and see and shoot nobody while blind.
- They save for a gun or a grenade, use the sniper rifle far away and the others close by (`USE` in `src/bot.ts`), and fetch guns that lie within 20 m.
- Computer players throw smoke between themselves and an enemy when badly hurt or too far away to shoot. They buy all kinds of grenades.
- Computer players buy hand grenades, throw them at enemies 9.5 to 24 m away without teammates near, and run from them (`evasive`).
- A bullet mark is as wide as the bullet (`bullet` in `src/weapons.ts`, 9 mm) and always lies fully on what was hit (`settleMark` in `src/arena.ts`).
- Whoever dies plays the `dying` clip and stays on the spot.
- Whoever comes back is teleported in: a curtain of light in the colour of the side, in which the body builds up from the feet (`src/teleport.ts`). They can move and be hit meanwhile.
- Computer players each go where no teammate is or is heading (`newWay` in `src/bot.ts`). They pick up ammo without a key.
- They sidestep when aimed or shot at, and hide when hit, when out of rounds and now and then to lie in wait.
  `evasive` in `SKILLS` sets how often; easy opponents never do.
- A match starts after a countdown of 3 seconds (`COUNTDOWN` in `src/Game.tsx`); pausing holds it.
- The event log at the bottom right shows kills and with what, headshots, respawns and returns (`say` in `src/Game.tsx`).
  It keeps the last 200 lines; the mouse wheel scrolls it.
- In team mode the name of each team is sprayed on the wall of its base (`graffiti` in `src/scenery.ts`).
- Computer players climb stairs, keep a lookout on roofs and jump off them. `src/nav.ts` links the ground and each roof by stairs, marked `Stairs_1_foot`
  (before the first step) and `Stairs_1_top` (the platform) in the map, and by jumps down. `ROOF` in `src/bot.ts` sets how often they go up.
- Walking stops at the low wall around a roof, a jump gets over it (`LEAP` in `src/arena.ts`). A fall does no harm.
- The last 3 seconds (`ENDING` in `src/Game.tsx`) run in slow motion, then the result is stamped: blue for police, red for the enemy. A second stamp names whoever has the highest score.
- Teammates cannot hurt each other.
- The minimap shows 40 m around you, facing up: police blue, enemies red.
  Enemies only show while you or a teammate can see them. Whoever is further away sits on the rim.
- The 9mm Pistol reaches 25 m (`range` in `src/weapons.ts`); nobody further away is hit. The crosshair turns red on an enemy in range.
- Difficulty changes how fast, how often and how precisely the opponents shoot (`SKILLS` in `src/bot.ts`), never the damage.
  On hard and expert both teams play at that level and fight smarter (`smart` in `SKILLS`): they help a teammate who has
  someone in sight, coming from another side, go for the weakest or most dangerous enemy, keep running in a fight, aim ahead of
  a runner and buy ammo. On easy and medium your teammates play at medium.
- The 9mm Pistol starts with 17 + 34 rounds. Every minute ammo drops at random places: for the pistol first, then for rifles and sniper rifles in turns. Its boxes are olive, blue and red.
- A heavier weapon slows its carrier: 6% per kilogram above 1 kg (`src/weapons.ts`). The 9mm Pistol is below that.

`src/Game.tsx` runs a match, `src/bot.ts` plays for the computer, `src/arena.ts` holds the walls and ground
(Rapier physics), `src/nav.ts` finds ways around walls.

## Memory

- Only colour textures keep their full size, the build script halves the rest and thins out the ground.
- Only the characters that take part in a match are loaded.
- Characters and map are freed when the match ends. While developing (`npm run dev`) some memory stays until you reload the page; the built game (`npm run build`, `npx vite preview`) frees it.
- Characters outside the view are not drawn, and only the three closest within 8 m get full detail.

## Adding a map

Put `name.glb` and `name_top.png` in `maps` of the assets folder, and `name_eye_sky.png` or your own
`public/maps/name_eye.webp`. Add the name to `src/maps.ts`. In the GLB, meshes named `ground...`, `path...`, `floor...`,
`stairs...`, `roof...` or `steppingstone...` are walked on, plants and laundry (`SOFT` in `scripts/build-assets.mjs`) and water (`water_pond...`) stop nobody,
`parapet...` is the low wall around a roof,
all others (walls, containers) block people and bullets,
`crate_1`, `drum_1`, `barrier_1`, `bench_1` and `generator_1` with any number do too, and can be blown away (`LOOSE` in the build script),
and `SpawnA` and `SpawnB` are the team starts.
`deck...` is a floor one can also walk under (the bridges and galleries of `wz_train1`, the upper floors of `wz_simpang-lima1`, the terraces of `wz_italy1`), `railing...` beside it stops a walker but not a jump,
`netting...` stops people but not bullets, and `glass...` and `soft...` stop nobody. On a map with decks `src/nav.ts` keeps a second layer of cells for them, up to `UPPER` in `src/arena.ts`.
Laundry (`laundry_cloth...`, `soft_laundry`) and awnings (`awning_1`, `soft_awnings`) move in the wind: `scripts/cloth.mjs` cuts them finer and notes how far each corner can move,
and the graphics card does the rest (`src/wind.ts`). What hangs must be held at its upper edge. The mesh `soft_flag` is replaced by simulated cloth, red and white.
Every `Stairs_1_foot` needs its `Stairs_1_top`, at the height of the floor it leads to, with the way between them free.

## Where the motion comes from

- **Clips:** dying, idle, crouch idle, run, run backward, both jumps, throwing a grenade (arms; made in code in first person). Strafing uses the two rifle strafe clips for the legs.
- With a rifle: idle, kneeling, running, running backward and both strafe clips.
- **Made in code, because there is no clip for it:** walk, crouch walk, recoil, reload, changing guns, working the bolt.

Sounds are in `public/sfx`. The explosion, the shots of the rifles, the flash grenade and the ringing ears are made in code (`src/audio.ts`). Footsteps are cut from the recordings and played when a foot lands, for you and for the computer players: louder when close, from the left or the right, silent beyond 25 m;
if you replace those files, update the times in `src/audio.ts`. `water-step.mp3` holds seven steps out of `water-step_sspsurvival.mp3`,
which the game does not load itself.

`npm run build` puts the game in `dist`. It packs the models there to about half their size (`scripts/compact.ts`) and leaves those in `public` alone.
Maps that would be 25 MB or more (`wz_train1`, `wz_simpang-lima1`, `wz_italy1`) are packed in `public/maps` already, by `npm run assets` (`scripts/small-map.ts`); the build copies them unchanged.
Besides what follows, their shade at the corners is rounded to 1/255.
Triangles, motions and pictures stay the same; corners are rounded to at most 1 mm on a map and about 0.01 mm on a character.
`dist` works at the root of a server or in any folder of it, as long as the address of a folder ends in `/`. Use `asset()` from `src/assets.ts` for the address of any file in `public`.

`npm run assets -- /path/to/Released` rebuilds `public/models` and `public/maps` from the original files, which it only reads.
It needs the ten rigged and repainted characters (`police-animated.glb`, `rioter-animated.glb` and `<name>-animated.glb` for each name in `RIGGED`) in `characters/painted`,
and the map files in `maps`.
Those ten are not in `Released`: their faces and clothes were painted from the reference pictures onto the models there, which stay as they are.
It also replaces the hands of all characters, whose fingers cannot move, with the hands and bare arms of MakeHuman's human model (`scripts/hands`, CC0) that grip the pistol, and each rifle and grenade as another shape. `scripts/grenade.mjs` repaints the grenades; the can of the smoke grenade gets a new side because its text was pressed in. `scripts/guns.mjs` paints the rifles by position, which also takes away all markings, and cuts out magazines and bolts. `scripts/hands.mjs` checks the hands against the
shape of the weapon and stops if a finger goes more than 3 mm into it; `src/grip.ts` sets where the hands go. Two extra bones per forearm (`twistArms`) spread the turn of the hand from wrist to elbow.
`scripts/desert.mjs` gives the desert maps their depth: uneven plaster, stains, window frames and shutters, roof beams, bare bricks,
relief from the pictures, and shade in the corners. `scripts/tank.mjs` builds the water tanks. Trucks are left out of the maps until there is a proper car model. It also moves each staircase so that its platform does not hang over the steps.

To add a character: rig it with the motions, put it in `characters/painted`, add it to `RIGGED` in `scripts/build-assets.mjs`, to `LOOKS` and `NAMES` in `src/match.ts`, its size to `BUILDS` in
`src/CharacterRig.ts` and a picture to `public/menu`. Computer players get a random character of their side.

To add a motion, put its FBX in `characters/fps/motion` and its name in `CLIPS` in `scripts/build-assets.mjs`.

When you add a library or an asset, add it to `src/credits.ts` too.
