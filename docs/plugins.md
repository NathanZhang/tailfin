# Vehicle and rider plugins

The core supplies [Kite and the fighter pilot](../src/riders/catalog.ts). In the hangar, **Pilot** selects a plane’s crew. Press **J** to wave in flight. Vesper and the astronaut are independent packages in this checkout. Open **Hangar → Mounts** and choose a rider and a livery independently. Press **2** for the saddle, **3** for a portrait, **4** to fly alongside the dragon and **V** for fire. With an empty saddle the portrait follows the dragon’s head. Vesper spawns at full power. In level flight it covers about 2.51 km in ten seconds. Hold **−** to glide and **=** to accelerate. The selected power stays set until you change it or respawn. The [sample take](../examples/vesper.json) shows how to direct a flight.

## Choose what to extend

| Change                                      | Where it belongs                                                                                                                                         |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Another wyvern with the same skeleton       | A new vehicle entry in the [wyvern manifest](../src/plugins/builtin/wyverns/manifest.ts). Reuse the motion driver and loader when their contracts match. |
| A serpentine dragon or a sleigh             | Its own vehicle plugin with a different motion driver, joints, animation and audio. A sleigh team can share one root and one driver.                     |
| A new rider                                 | A [rider manifest](../src/plugins/builtin/astronaut/manifest.ts), compatible seat IDs and an independent loader.                                         |
| A different colour on a fixed-wing aircraft | A [livery](../src/config/liveries.catalog.ts).                                                                                                           |

## Bundle built-ins

1. Create a folder under `src/plugins/builtin/`. Default-export a [manifest](../src/plugins/sdk/index.ts) with `apiVersion: 1`, a lowercase ID, `vehicles` and `riders`. Either map can be empty. Use `as const satisfies TailfinPlugin` to preserve literal IDs. Keep them stable across releases for local settings, photos and flight codes.
2. Put the self-contained GLBs and the 1280 × 720 `hangar.webp` and `cockpit.webp` captures under `public/assets/plugins/<id>/`. Paths start at `plugins/<id>/`. List the nodes needed at load time. Supply an English label and translated overrides for every command and rider.
3. Add the manifest to [the catalog](../src/plugins/catalog.ts) once per package. The [registry](../src/plugins/registry.ts) merges entries and rejects invalid or conflicting IDs. The hangar, controls, simulator, recording and sharing read the same collection. More entries in a registered package need no host edits.
4. Keep the manifest and motion code free of renderer work. Use `load: () => import('./vehicle')` or `load: () => import('./rider')`. A plugin imports the SDK, its own files and Three.js. The host supplies the loaded model and a disposal bag for additional resources.

## Build with other repositories

Vesper and the astronaut ship with Tailfin. To add trusted local checkouts, run the [pack builder](../scripts/build-with-plugins.mjs) from a prepared Tailfin checkout. Pass one or more `id=directory` arguments. The sequence determines the order after built-ins.

```sh
node scripts/build-with-plugins.mjs gliders=../gliders crew=../flight-crew
```

Each directory provides a default export satisfying `TailfinPlugin` in `src/manifest.ts`. The ID in that manifest must match the argument. Put the package's TypeScript in `src/` and its self-contained GLBs and WebPs under `assets/`. For example, `../gliders/assets/kite.glb` becomes `plugins/gliders/kite.glb` in the manifest. Use relative imports inside the package. Renderers can import `@/plugins/sdk`, its helpers and Three.js. The SDK supplies the selected ID to both factories. A vehicle can supply optional `covers` keyed by rider ID. A rider can override them with its own `covers` keyed by vehicle ID. Each value is an exterior photo path or a pair of paths with `exterior` and `cockpit`. Omit the WebP suffix. Other pairings use a generated exterior and the vehicle’s default cockpit image.

The builder stages a temporary source tree. It validates the merged IDs, types, import boundaries and shaders. It also decodes the GLBs to check required nodes and verifies the WebP headers before writing a standalone site under `.local/flight-*/dist`. Run the printed preview command. Rebuild with another list to remove or replace packages. Normal dev and release builds still include only the committed catalog.

The builder runs manifest code in Node and packages application code for the browser. Review checkouts before use. There is no isolation or remote script installer. No package manager command runs inside a plugin repository. To move a built-in pack out later, copy its source directory to `src/`, its matching public asset directory to `assets/` and remove its built-in registration and folders once. The import contract stays the same. A shared link selects only entries already present in the recipient's build.

## Animate the flight

Declare a [flight envelope](flight.md) in `motion.envelope`. Heights, clearances and capture distances are in metres. Assisted climb and descent rates are positive magnitudes in m/s. Supply speeds in knots or spread `speedsFromMps(minimum, cruise, maximum)` from the SDK. Existing v1 split drivers without an envelope retain the old selector range. The registry checks the profile before it appears in the hangar.

| Model        | Plugin responsibility                                                                                                                                                                                                              |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fixed-wing` | Declare the speed, propulsion and handling parameters for the shared solver.                                                                                                                                                       |
| `custom`     | Provide a [split driver](../src/plugins/builtin/wyverns/flight.ts). The host moves along the mean track, checks terrain, then calls `advanceHeight`.                                                                               |
| `integrated` | Provide a [3D driver](../tests/fixtures/vector-flight/src/manifest.ts) with `advance(input, pose)`. Write position, velocity and attitude for the whole step. The host preserves lateral and vertical motion independently of yaw. |

A fixed-wing package can import `LIGHT_CRUISE` or `HEAVY_CRUISE` from `@/plugins/sdk` and spread the preset into its own profile. Copy the nested envelope to change its levels. Both presets include `motion.advanced`, which enables the [handling selector](flight.md#advanced-handling). Omit this field for Assisted handling only. Custom and integrated drivers keep their own controls.

Fixed wings enable flaps by default. Set `motion.flaps` to override this. A custom driver with flaps implements `setFlaps`, `flapsTarget` and `flapsActual`. Set `retractableGear: true` on the vehicle for independent gear controls. The menu and shortcuts follow these declarations. Animate the model with `VehiclePose.flapsActual` and `VehiclePose.gearActual` (0 stowed, 1 deployed).

Every `create()` returns a fresh instance. Use metres, seconds and radians with east +X, up +Y and north −Z. Copy any values needed after the call. Initialise local state in `reset` and subtract the origin shift from stored points in `rebase(dx, dz)`. The host skips integration on paused frames, applies ground and height protection and updates the camera and instruments. Return an optional continuous `cycle` for thrust, pose and sound.

Use `guidance: 'tour'` for the standard route and bank requests, `'driver'` to implement navigation inside the driver, or `'manual'` to disable the AP switch. The altitude selector defaults to off for manual guidance. Override it with `altitudeSelector`. Integrated drivers receive the AP state, bank request, altitude hold state, terrain-adjusted target, local ground height and a terrain sampler. The driver enforces its own speed and acceleration laws.

`motion.instruments` selects HUD units for speed (`kt`, `km/h`, `m/s` or `km/s`), altitude (`m`, `ft` or `km`) and vertical speed (`fpm` or `m/s`). The cockpit and stored telemetry retain their native units.

[createVehicle](../src/plugins/builtin/wyverns/vehicle.ts) returns the world root, visible exterior and an animation callback. It can also expose an eye node, a seat, a primary action and sound. Supply an eye for cockpit views. A mounted rider can expose its own `eye` node inside a helmet. The host reads its position after the skeleton moves and leaves the look direction under player control. Set `lookLeanM` for lateral head travel when looking sideways. Portrait camera offsets are relative to the neutral eye. Set `zoomLiftM` to move the portrait target up as the camera approaches. An optional `soloPortrait` tracks another node at a specified distance when no rider is present. An optional `fStop` enables depth of field. Tracking views set `camera.focus` in metres and expose `fStop` only while the shot needs it. A vehicle sound can run without a primary action.

Use [primaryAction](../src/plugins/sdk/primary-action.ts) to bind a command to the existing keyboard, controller and menu inputs. Keep detached effects in the action's world group. Reproject cached positions on an origin shift. Use `prepare` for costly first draws. At zero elapsed step, update transforms and paused views without advancing clocks. Manual input releases the action camera. Changing vehicle or teleporting resets the effect.

The chase camera uses `formationSpanM` to keep its orbit clear of the model and to scale lateral camera movement. Use the largest dimension of the full flight silhouette, including extended wings. Close-ups switch to optical zoom at this clearance. Set the default trailing pose with `camera.exterior.chase`. The player can orbit, pan, zoom and reset that view on every vehicle.

The host sets `rapidPitch` while Shift and one vertical control are held. Keep using the signed `pitchAxis` for direction. Vesper raises or lowers the nose at a higher rate within its existing limits. The [wing rig](../src/plugins/builtin/wyverns/rig.ts) uses measured `pitchRateRadS` and the driver's cycle. It tucks the outer fingers on entry and opens the wrist under load as the nose begins to rise. A tap, a reversal and an automatic recovery can all interrupt a stroke.

## Paint a vehicle

Declare `liveries` in the vehicle manifest. Use a stable ID, localized name and two six-digit sRGB swatches for each entry. The first one is the default. IDs are scoped to one vehicle. Return `bindLivery(exterior, bag, preview)` from the vehicle factory. The host binds once per model and calls the returned function with the selected ID. Isolate preview materials and release them with the supplied bag. [Vesper](../src/plugins/builtin/wyverns/scales.ts) adjusts skin, plates and membrane while preserving the horns, eyes, saddle and crew.

Supply optional `photos` with `exterior` and `cockpit` paths on a preset for unoccupied views. A paired cover can include `liveries` keyed by preset ID with the same two paths. Use 16∶9 WebP files in the owning package. A matched still lets the hangar show a customized vehicle without opening its GLB. No combination is mandatory.

## Fit a rider

A [station](../src/aircraft/stations.ts) binds after assembly for native aircraft and plugins. The seat type controls compatibility. The release flag controls selection, loading, replay and sharing independently of paint and actions. All four planes use [cockpit contacts](../src/aircraft/cockpit-seat.ts) and default to Kite. An enabled seat without contacts fails assembly. [Cockpit tests](../tests/cockpit-seat.test.ts) exercise both core riders on each flight deck.

Plugins declare a seat such as `astride` and can stage it with `ridersEnabled: false`. The rider receives `seatType` when mounted. Kite and the fighter pilot fit both seat types. The astronaut currently fits the saddle only.

The seat origin is on the cushion under the rider. The rider faces −Z with +Y up. The vehicle supplies an anchor and four live contact nodes. The grip's local +Y axis points through the thumb and −Z points towards the knuckles. On Vesper, the hands rest at (±0.182, 0.299, −0.548) m and the stirrups at (±0.411, −0.598, −0.105) m. The [bridle](../src/plugins/builtin/wyverns/reins.ts) draws back the inside rein and yields the outside one in a turn. `setOccupied` stows the reins on dismount.

Update the contacts and optional `seat.motion` before animating the rider. Supply local pitch and right bank in radians, additional normal acceleration in g and an optional brace signal in [0, 1]. The rider can react without knowing the vehicle's gait. A rider declares which seat shapes it fits. Use the optional [human rig](riders.md) for a biped or animate the four contacts yourself. The [astronaut](../src/plugins/builtin/astronaut/rider.ts) configures the human rig with a fixed pressure helmet, increased inertia and its own glove fit.

Use `mount()` for the initial seated pose when the vehicle has no flight sample. For a mid-flight swap the host calls `animate()` with the latest pose and zero delta time. The core [rider catalog](../src/riders/catalog.ts) reserves its IDs, then appends riders from every registered package. Omitting the astronaut package leaves both core riders and the empty saddle available.

Without a saved preference the fleet selects the seat’s `defaultRider`, falling back to the first compatible rider. Explicit `null` keeps the seat empty. A failed rider load or a 15-second timeout leaves the vehicle usable. Closing the chooser cancels the pending switch and keeps the current rider. The [rider slot](../src/aircraft/riders.ts) stages a replacement independently and drops superseded loads. A preview clones the skeleton while sharing the source meshes.

## Verify a package

```sh
pnpm exec vitest run tests/plugin-*.test.* tests/recording.test.mjs tests/flight-envelope.test.ts tests/integrated-flight.test.ts
pnpm check
```

Then run the [WebGPU fleet check and camera plan](recording.md). Inspect the wingbeat at low and high throttle, control takeover, paused tracking, rider replacement and a cold launch with a missing optional asset.
