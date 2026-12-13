# APEX VELOCITY - Three.js based Supercar Racing Game
>In Pure HTML , CSS & JS without any External Libraries!

<img src="readme-assests/banner.png" alt="APEX VELOCITY" width="100%" style="border-radius: 16px;" />

An arcade racer that runs in the browser. Eight cars, ten circuits, two free-roam maps, and a drift system worth learning.

## Tech

- **three.js r187** (vendored, no CDN needed at runtime)
- **Vanilla HTML / CSS / JavaScript** with ES modules and an import map
- **Canvas 2D** for textures, decals and the minimap
- **Web Audio API** for procedural engine, tyre, wind, nitro and UI sounds
- No build step, no framework, no external assets

## Project structure

```mermaid
graph TD
n_1[apexvelocity/]
n_2[LICENSE]
n_1 --> n_2
n_3[index.html]
n_1 --> n_3
n_4[src/]
n_1 --> n_4
n_5[ai.js]
n_4 --> n_5
n_6[audio.js]
n_4 --> n_6
n_7[camera.js]
n_4 --> n_7
n_8[car.js]
n_4 --> n_8
n_9[city.js]
n_4 --> n_9
n_10[data.js]
n_4 --> n_10
n_11[engine.js]
n_4 --> n_11
n_12[environment.js]
n_4 --> n_12
n_13[heroes.js]
n_4 --> n_13
n_14[main.js]
n_4 --> n_14
n_15[particles.js]
n_4 --> n_15
n_16[race.js]
n_4 --> n_16
n_17[textures.js]
n_4 --> n_17
n_18[track.js]
n_4 --> n_18
n_19[ui.js]
n_4 --> n_19
n_20[util.js]
n_4 --> n_20
n_21[styles.css]
n_1 --> n_21
n_22[vendor/]
n_1 --> n_22
n_23[jsm/]
n_22 --> n_23
n_24[postprocessing/]
n_23 --> n_24
n_25[EffectComposer.js]
n_24 --> n_25
n_26[MaskPass.js]
n_24 --> n_26
n_27[OutputPass.js]
n_24 --> n_27
n_28[Pass.js]
n_24 --> n_28
n_29[RenderPass.js]
n_24 --> n_29
n_30[ShaderPass.js]
n_24 --> n_30
n_31[UnrealBloomPass.js]
n_24 --> n_31
n_32[shaders/]
n_23 --> n_32
n_33[CopyShader.js]
n_32 --> n_33
n_34[LuminosityHighPassShader.js]
n_32 --> n_34
n_35[OutputShader.js]
n_32 --> n_35
n_36[utils/]
n_23 --> n_36
n_37[BufferGeometryUtils.js]
n_36 --> n_37
n_38[three.core.js]
n_22 --> n_38
n_39[three.module.js]
n_22 --> n_39
```

## Gameplay

> Make sure to turn the volume up!
<video src="https://github.com/user-attachments/assets/9a5d2afd-6479-4b4d-8aa5-e9e9b3ab3c50" controls width="100%"></video>
<video src="https://github.com/user-attachments/assets/efa0f4de-c0cd-4f02-bda7-e7bd7c807742" controls width="100%"></video>
<video src="https://github.com/user-attachments/assets/c399b896-692a-4b48-8986-7c3719044054" controls width="100%"></video>

## Details

Ten hand-built circuits and two free-roam maps: the endless asphalt slab of **Apex Yard** and the new **Downtown** city, a full grid with lit towers, storefronts, traffic lights, NPC traffic that obeys them, and pedestrians who have a very bad day if you catch them.

Drifting is the point. Kick the back out with the handbrake, hold the slide, and the score climbs with your angle and multiplier. Bank it and you get nitro back. Best drift is saved.

Run it locally:

```
python -m http.server 8123
```

Then open http://127.0.0.1:8123.

Controls: **WASD / arrows** drive · **Space** handbrake/drift · **Shift** nitro · **C** camera · **R** reset · **Esc** pause.

---

**Star the repo if you liked it** → https://github.com/aryanshrai03/apexvelocity

Made by **Aryansh Rai** · https://github.com/aryanshrai03
