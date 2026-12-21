<h1 align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/tailfin-still.webp">
    <source type="image/avif" srcset="docs/media/tailfin.avif">
    <img src="docs/media/tailfin.webp" width="100%" alt="Tailfin · A world flight simulator for the browser">
  </picture>
</h1>

<p align="center">
  <a href="https://github.com/felixpy/tailfin/actions/workflows/ci.yml"><img alt="CI" height="20" src="https://img.shields.io/github/actions/workflow/status/felixpy/tailfin/ci.yml?branch=main&label=CI&logo=githubactions&logoColor=white"></a>
  <a href="docs/architecture.md"><img alt="WebGPU · Three.js" src="https://img.shields.io/badge/WebGPU-Three.js-267494?logo=threedotjs" height="20"></a>
  <a href="tsconfig.json"><img alt="TypeScript · strict" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white" height="20"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/github/license/felixpy/tailfin?label=License&color=536a7c" height="20"></a>
  <a href="https://github.com/felixpy/tailfin/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/felixpy/tailfin?style=flat&label=Stars&logo=github&color=c08532" height="20"></a>
</p>

<p align="center">
  <strong>🇺🇸&nbsp; English</strong>
  &nbsp; · &nbsp;
  <a href="README.zh-CN.md">🇨🇳&nbsp; 简体中文</a>
</p>

**Tailfin is a WebGPU flight simulator for the browser.** Follow a ridge in the Swiss Alps, circle a hot spring in Yellowstone or watch Manhattan light up at dusk. Explore 322 destinations, change the weather and take photographs from seven camera views.

Tailfin is built for sightseeing and aerial photography, with assisted controls that make it easy to get started. It isn't suitable for flight training.

## First flight

### AI agent

Paste this into Codex, Claude Code, or another AI coding agent.

```text
Install any missing prerequisites for https://github.com/felixpy/tailfin, run it locally and open the game in Chrome.
```

### Manual setup

You'll need [Git](https://git-scm.com/install/), [Node.js](https://nodejs.org/en/download) (24 recommended, or 22.22+) and [pnpm](https://pnpm.io/installation). We recommend [fnm](https://github.com/Schniz/fnm) for managing Node.js versions.

Run these commands in Command Prompt on Windows or in a terminal on macOS or Linux.

```sh
git clone https://github.com/felixpy/tailfin.git
cd tailfin
pnpm install
pnpm dev
```

Leave the terminal running. Open the address it prints (usually [localhost:5173](http://localhost:5173/)) in desktop [Chrome](https://www.google.com/chrome/) with WebGPU and hardware acceleration enabled. Aircraft and sounds are included. Maps stream over the internet as you fly.

Autopilot is already flying over the Jungfrau. Press <kbd>2</kbd> to enter the flight deck, drag to look around, then press <kbd>K</kbd> to take your first photograph.

Press <kbd>Esc</kbd> to open the flight menu. The globe switches between 13 interface languages. In **Graphics**, leave quality on automatic or pick a fixed preset.

> **Please don’t host Tailfin publicly with the default settings.** Some map data and place searches rely on free public services. Traffic from multiple players can strain providers’ servers and bandwidth, exceed [usage limits](docs/third-party.md) and disrupt service for others.

## Destinations

With the local server running, select a photograph to fly over **Lofoten**, **Yellowstone** or **Manhattan**.

<p align="center">
  <a href="http://localhost:5173/?flight=tf:version=1;landmark=lofoten-islands"><img src="public/assets/atlas/europe/lofoten-islands.webp" width="32%" alt="Fly the coast of Lofoten, Norway"></a>
  <a href="http://localhost:5173/?flight=tf:version=1;landmark=yellowstone-spring"><img src="public/assets/atlas/north-america/yellowstone-spring.webp" width="32%" alt="Fly over Grand Prismatic Spring, Yellowstone"></a>
  <a href="http://localhost:5173/?flight=tf:version=1;landmark=new-york-manhattan"><img src="public/assets/atlas/north-america/new-york-manhattan.webp" width="32%" alt="Fly over Lower Manhattan, New York"></a>
</p>

Choose **Esc → Flyby → Share** to send a friend your view. They can paste the entire message, including `#Tailfin`, into **Flyby → Import**, check the preview and select **Fly here**. [See what travels with a flight](docs/sharing.md).

## Controls

**Flight model** · You start in the air. Terrain protection keeps aircraft above the ground unless you're landing the F-35B. Extending the flaps lowers maximum speed. Tailfin doesn't simulate crashes, stalls or spins.

**F-35B weapons** · Press <kbd>I</kbd> or <kbd>D-pad</kbd> <kbd>↑</kbd> to switch between the gun and missiles. Then fire with <kbd>J</kbd> or the gamepad’s <kbd>A</kbd> button. Retract the gear fully first. Press <kbd>H</kbd> for the HUD or <kbd>2</kbd> for the cockpit. Press <kbd>U</kbd> or <kbd>D-pad</kbd> <kbd>→</kbd> to replenish the selected weapon without resetting the flight. **Reduce flashes** softens both weapons’ effects.

**GUN** · The centreline 25 mm gun pod is selected by default. Hold to fire up to 220 rounds at 50 rounds per second. The green cockpit ring marks the bore axis without lead or drop correction.

**AIM-120** · In conventional flight, tap once per missile. The four stores alternate between bays. L BAY / R BAY indicates the doors opening and the launcher extending. AWAY confirms separation. Wait for RET to clear before firing again or reloading. Switching back to the gun before separation cancels the release. For SAFE, release the trigger, check the gear and exit STOVL. The missile drops clear, ignites and makes a shallow climb so you can see its exhaust over the nose in level flight. The simulator uses a simplified flight path without radar lock or target tracking.

**F-35B powered lift** · Press <kbd>V</kbd> to enter STOVL, disengage autopilot and brake rapidly to a hover. Hold <kbd>=</kbd> alone to climb or <kbd>-</kbd> to descend. Release to hold altitude. In a hover use <kbd>W</kbd> / <kbd>S</kbd> for small forward and backward adjustments, <kbd>A</kbd> / <kbd>D</kbd> to slide sideways and <kbd>Q</kbd> / <kbd>E</kbd> to turn. Pitch and bank each reach ±25°. On a gamepad use the triggers, left stick and shoulder buttons.

**STOVL acceleration and coasting** · Hold <kbd>=</kbd> with <kbd>W</kbd> or <kbd>S</kbd> to accelerate forward or backward with a slight climb. In the simulator, forward speed tops out at 300 kt and reverse speed at about 54 kt. Accelerating in the opposite direction brakes to a stop before reversing. The HUD shows REV while backing up. Release <kbd>=</kbd> to coast at the same speed and altitude. Press <kbd>-</kbd> to descend while coasting or <kbd>L</kbd> to slow to a hover.

**Thrust and transition to forward flight** · Press <kbd>H</kbd> to show the HUD. THR on the HUD and cockpit display shows throttle percentage. INC and DEC indicate increased and reduced power, HOLD returns to hover trim and IDLE indicates ground idle. Press <kbd>V</kbd> again to leave STOVL. The slower you fly forward, the more altitude you lose during the transition. Build up about 127 kt of forward speed first to avoid this sink.

**F-35B landing and taxi** · In conventional flight, press <kbd>G</kbd> to lower the gear. Terrain protection stays active until the gear is fully extended. In STOVL, the gear extends automatically near touchdown. AGL shows wheel clearance and GND indicates contact. On the ground the aircraft pitches and banks with the terrain under the three wheels. For a rolling landing in conventional mode, hold <kbd>-</kbd> to idle and brake to a stop. Add a little power to taxi and steer with <kbd>Q</kbd> / <kbd>E</kbd>. From rest, press <kbd>V</kbd> to enter STOVL and hold <kbd>=</kbd> to lift off.

In **Aircraft → Livery studio**, rotate the aircraft, choose a paint scheme and edit the airline and social handles. Each aircraft remembers its own finish. On the C-17, the tail emblem also appears on the parachutes. Custom names use the first and last initials, or the first two characters of a single word.

Tap to make small corrections. Hold to keep turning or pitching. When you let go, **Auto-level** returns the aircraft to level flight. Turn it off in **Flight** to hold your attitude.

| Action                       | Keyboard & mouse                                      | Standard gamepad                                        |
| ---------------------------- | ----------------------------------------------------- | ------------------------------------------------------- |
| Pitch up / down              | <kbd>W</kbd> <kbd>S</kbd> / <kbd>↑</kbd> <kbd>↓</kbd> | <kbd>LS</kbd> <kbd>↓</kbd> <kbd>↑</kbd>                 |
| Roll left / right            | <kbd>A</kbd> <kbd>D</kbd> / <kbd>←</kbd> <kbd>→</kbd> | <kbd>LS</kbd> <kbd>←</kbd> <kbd>→</kbd>                 |
| Yaw left / right             | <kbd>Q</kbd> <kbd>E</kbd>                             | <kbd>LB</kbd> <kbd>RB</kbd> / <kbd>←</kbd> <kbd>→</kbd> |
| Increase / decrease throttle | <kbd>=</kbd> <kbd>-</kbd>                             | <kbd>RT</kbd> <kbd>LT</kbd>                             |
| Level aircraft               | <kbd>L</kbd>                                          | <kbd>D-pad</kbd> <kbd>←</kbd> (F-35B)                   |
| Autopilot                    | <kbd>P</kbd>                                          | <kbd>D-pad</kbd> <kbd>↑</kbd> (except F-35B)            |
| Landing gear                 | <kbd>G</kbd>                                          | <kbd>X</kbd>                                            |
| Flaps                        | <kbd>X</kbd>                                          | <kbd>B</kbd>                                            |
| Switch weapons (F-35B)       | <kbd>I</kbd>                                          | <kbd>D-pad</kbd> <kbd>↑</kbd>                           |
| Fire (F-35B)                 | <kbd>J</kbd>                                          | <kbd>A</kbd>                                            |
| Reload weapon (F-35B)        | <kbd>U</kbd>                                          | <kbd>D-pad</kbd> <kbd>→</kbd>                           |
| Aircraft-specific action     | <kbd>V</kbd>                                          | <kbd>D-pad</kbd> <kbd>↓</kbd>                           |
| Change view                  | <kbd>1–7</kbd>                                        | <kbd>Y</kbd>                                            |
| Look around                  | <kbd>Drag</kbd>                                       | <kbd>RS</kbd>                                           |
| Reset                        | <kbd>R</kbd>                                          | —                                                       |

Pull the left stick (LS) back to raise the nose. Push it forward to lower the nose. Use the right stick (RS) to look around. On fixed-gear aircraft the landing gear shortcuts also cycle the flaps.

Open **Flight → Shortcuts** to see which controls your aircraft supports. On the **C-17**, for example, <kbd>V</kbd> or D-pad down drops twelve relief bundles. On autopilot, the camera follows the drop and returns to your view. The loads keep falling after the shot. Once out of view, they clear beyond 12 km from the aircraft or after 30 seconds on the ground. Press <kbd>Space</kbd> to pause, then drag or zoom to frame a photo. Resume with <kbd>Space</kbd>. Changing the view in flight ends the tracking shot. For a fixed camera, turn off **Follow aircraft actions** in **Flight**. In the cockpit, the small displays beside the autopilot panel show the door, ramp and bundles left on board.

- **Camera** · <kbd>1</kbd>–<kbd>5</kbd> aircraft views, <kbd>6</kbd> landmark lens, <kbd>7</kbd> landmark chase. Drag to look around and scroll to zoom.
- **Conditions** · <kbd>M</kbd> changes weather and <kbd>T</kbd> changes time. **Weather & time** lets you soften lightning flashes.
- **Sound** · Click or press a key to hear the engines. Press <kbd>B</kbd> for music or a live station.
- **Display** · <kbd>H</kbd> flight information, <kbd>F</kbd> full screen, <kbd>Space</kbd> pause.

## Photography

Press <kbd>K</kbd> for a clean frame. In a storm, <kbd>Shift</kbd> + <kbd>K</kbd> arms or cancels the lightning shutter. Open **Album** to revisit a view, download originals or make a four-photo collage. **Esc → Local storage** shows estimated sizes and lets you clear map tiles independently. Export photos before clearing browser data.

To recreate a shot, try a [camera plan](docs/recording.md#camera-plans). Each example sets the aircraft, light and camera movement. The recorder checks map coverage before saving each frame.

## Contributing

[Share a flyby](https://github.com/felixpy/tailfin/issues/new?template=flyby.yml) with a photograph and a flight code, [report a bug](https://github.com/felixpy/tailfin/issues/new?template=bug.yml) or [suggest a feature](https://github.com/felixpy/tailfin/issues/new?template=idea.yml).

Read the [contribution guide](CONTRIBUTING.md), see how to [add aircraft and activities](docs/architecture.md) or [build a model](docs/assets.md).

Please follow the [code of conduct](CODE_OF_CONDUCT.md) and [report security issues privately](SECURITY.md).

## Contributors

Thank you to everyone who builds, tests and translates Tailfin.

[![View Tailfin contributors on GitHub](https://raw.githubusercontent.com/felixpy/tailfin/refs/heads/codex/contributors/contributors.svg)](https://github.com/felixpy/tailfin/graphs/contributors)

## Star History

<a href="https://www.star-history.com/?repos=felixpy%2Ftailfin">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=felixpy/tailfin&type=date&theme=dark&legend=top-left">
    <img src="https://api.star-history.com/chart?repos=felixpy/tailfin&type=date&legend=top-left" alt="GitHub stars over time for Tailfin" width="100%">
  </picture>
</a>

## Credits and license

Created by [Felix Yang](https://github.com/felixpy) · [𝕏 @gofelixpy](https://x.com/gofelixpy) · [MIT license](LICENSE) · [Changelog](CHANGELOG.md)

Map data from OpenFreeMap, © OpenMapTiles and [©&nbsp;OpenStreetMap&nbsp;contributors](https://www.openstreetmap.org/copyright). Imagery © Esri and its providers, EOX. Terrain Tiles on AWS. Night lights from NASA GIBS. See [data and audio credits](docs/third-party.md).

For recreation only. Terrain, weather and instruments are approximations. Never use Tailfin for real navigation.
