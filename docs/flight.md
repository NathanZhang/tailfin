# Flight envelopes and motion

Tailfin starts in the air. Each vehicle supplies a cruise reference, a set of selectable altitudes and an upper limit for hand flying. Press **H** to see actual altitude. Open **Flight** to select a target. Reset returns to the current vehicle’s cruise over the Alps.

## Advanced handling

The SR22T, A350, C-17 and An-225 offer **Flight → Handling → Advanced**. Tailfin defaults to **Assisted** and remembers your choice. Autopilot works the same in both modes. Press **P** or use pitch, roll or yaw to take control. Vesper keeps its own controls.

- **Roll** · Hold **A** or **D** to roll. Release to stop rolling, then use the opposite key to roll out of the turn. **Auto-level** is unavailable. Hold **L** to level the wings without changing your pitch command.
- **Pitch** · **W** increases angle of attack and **S** decreases it. Releasing the keys returns the angle of attack toward trim. A steep climb costs airspeed. Too much angle of attack can stall the wing, reducing lift and roll control. Ease off **W** and add power to regain speed.
- **Throttle** · Hold **=** (**RT**) to increase power or **-** (**LT**) to reduce it. The lever stays where you leave it. Press **H** to see **THR**, from 0% at idle to 100% at full power.
- **Altitude** · While flying by hand, the selector presets a target for autopilot. Press **P** to resume guidance toward that altitude, subject to terrain clearance.

## Reference heights

Flight levels vary with weight, weather and route. Tailfin maps a reference pressure altitude to geometric metres above sea level using 0.3048 metres per foot. The selector uses the upper operating reference below. The four aeroplanes get an additional 15% for manual flight. The extra room, lower stops, assisted rates and terrain margins are gameplay choices.

| Vehicle   |    Cruise reference |     Selector ceiling | Manual ceiling | Basis                                                                                                                                                                                                                                                                                                |
| --------- | ------------------: | -------------------: | -------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SR22T G7  | 18,000 ft · 5,486 m |  25,000 ft · 7,620 m |        8,763 m | [Cirrus performance sheet](https://cirrusaircraft.com/wp-content/uploads/2025/10/International_SR22T_PriceList_2026.pdf#page=4) gives 198 KTAS at 18,000 ft and a maximum operating altitude.                                                                                                        |
| A350-1000 |    FL350 · 10,668 m | 41,450 ft · 12,634 m |       14,529 m | [QR774 at FL350](https://www.aeroinside.com/20138/qatar-a35k-over-atlantic-on-nov-15th-2024-engine-shut-down-in-flight) is one observed example. [EASA A.151, section 2](https://www.easa.europa.eu/sites/default/files/dfu/TCDS_EASA__A_151_Airbus350_Iss33.pdf#page=29) gives the A350-1041 limit. |
| C-17      | 28,000 ft · 8,534 m | 45,000 ft · 13,716 m |       15,773 m | The [US Air Force fact sheet](https://www.af.mil/About-Us/Fact-Sheets/Display/Article/1529726/c-17-globemaster-iii/) gives a loaded initial cruise at 450 kt and a service ceiling.                                                                                                                  |
| An-225    |     FL290 · 8,839 m |              9,000 m |       10,350 m | [Jetspec](https://www.jetspec.io/aircraft/antonov-an-225-mriya) lists FL290. [Antonov](https://www.antonov.com/en/history/an-225-mriya?pubDate=20260404) lists the operational ceiling. The simulator uses the same profile with Buran attached.                                                     |
| Vesper    |             6,000 m |             15,000 m |       20,000 m | The [wyvern plugin](../src/plugins/builtin/wyverns/flight.ts) sets its own fictional limits.                                                                                                                                                                                                         |

## Altitude selection and transfers

- Each selector starts from its exact cruise level. The SR22T uses 500 ft steps, the jets 1,000 ft and Vesper 500 m. The first and last intervals can be shorter.
- The selected level and current height can differ. Terrain guidance raises the effective target to clear nearby peaks and releases it when the route clears. The hard ground floor takes precedence even above a vehicle’s ceiling.
- Switching vehicles preserves position and attitude. A new vehicle picks its own cruise unless the pilot made an explicit selection. It rounds that request within its own range and remembers the original value for a subsequent switch. Selecting cruise, resetting or travelling to a new destination clears the request.
- A saved view restores the camera height independently of the selector. A transfer or an older photo can start above the new limit. The simulation eases back into range as time advances. Pausing preserves the frame.
- `getMetrics().cruiseAltitudeMeters` gives the reference. `getAltitudeState()` exposes `selectedAltM`, `effectiveTargetAltM`, `currentAltM` and `msaFloorM`.

## A motion driver in another repository

A package can use the [SDK](../src/plugins/sdk/index.ts) alone. The [test package](../tests/fixtures/vector-flight/src/manifest.ts) hovers, translates sideways and returns to a remembered point under its own guidance. To exercise the external builder with the same package and an existing test airframe, run these commands in the Tailfin checkout.

```sh
pack=$(mktemp -d)
mkdir -p "$pack/assets/probe"
cp -R tests/fixtures/vector-flight/src "$pack/"
cp public/assets/aircraft/sr22t/cirrus-sr22t.glb "$pack/assets/probe.glb"
cp public/assets/aircraft/sr22t/hangar.webp "$pack/assets/probe/"
node scripts/build-with-plugins.mjs "vector-flight=$pack"
```

Start the printed preview command, select **Vector Probe**, then reset. Press **H** to see 30 km and zero speed. Hold **D** to translate sideways and **P** to return to the hold point. The default build contains no Probe entry.

The [motion adapter](../src/simulation/motion-integrator.ts) handles either a split track and height driver or a full 3D step. In both cases the scene uses local Cartesian coordinates. The atmosphere model uses its 20 km sample above that height. The high-altitude probe tests the motion contract only. Orbital propagation, a curved Earth and re-entry physics are outside this model.
