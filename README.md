# MAD MAX · Wasteland Run

A self-contained WebGL2 3D wasteland driving game built with plain JavaScript and GLSL ES 3.00 — no bundler, no CDN, no external assets. All textures, meshes, terrain, caustics and dust are generated procedurally at runtime.

## Run

Open `madmax/index.html` directly in a recent Chrome, Edge or Firefox, or serve the project root:

```powershell
py -m http.server 8000
```

Then visit <http://localhost:8000/madmax/>. WebGL2 is required; the renderer uses `EXT_color_buffer_float` when available (RGBA16F HDR) and falls back to RGBA8 otherwise.

## Controls

| Input | Action |
| --- | --- |
| `W A S D` / Arrow keys | Accelerate, brake/reverse, steer |
| `Shift` / `Space` | Nitro boost (blue / royal-blue HDR plasma jets + bloom) |
| `J` / `E` | Jump — or launch naturally off dune crests |
| `T` | Trigger a dust storm |
| `P` | Pause / resume |
| `R` | Restart the run and replay the full opening cinematic + countdown |

The game opens with an aerial pre-roll over the whole circuit. Press **IGNITION · START RACE** (or `Enter`/`Space`) to launch the **multi-shot cinematic countdown**: an aerial sweep across the map → **1** (front shot of all four cars on the grid) → **2** (directly overhead) → **3** (top-down merging into the driver's POV) → **GO!** (the race launches from the POV and eases back to the chase cam). An original procedural industrial-thriller chase score (ominous drone, dissonant pad, 128 BPM kick/snare/hats, sawtooth bass riff, synth stabs and countdown swells) plays throughout; use **MUSIC: ON/OFF** in the FX panel to mute it. The HUD shows your race position (`POS x/4`, computed from continuous unwrapped track progress so it never jumps at the start/finish seam), lap and gate count, speed, nitro and score.

The wasteland is a **closed-loop circuit** (~927 m) carved into the dune field, with continuous uphill climbs and plunging downhills (~14 m total elevation range, grades up to ~25%), marked by compacted tire ruts, amber chevrons, burning gate drums and eight sequential checkpoint arches (including a checkered start/finish gantry). Three AI war-rig opponents race you around the loop, each with its own banner (Scorpion ochre-black, Vulture bone-and-rust eye, Ripper olive saw-tooth); smooth lane avoidance, lookahead obstacle dodging, solid obstacle deflection and oriented-box separation keep them from clipping, phasing through scenery or deforming on contact. Gravity, suspension compression and pitch/roll keep the interceptor airborne after jumps and dune launches; braking flares the red tail-light bar. Low wheel dust fades out near the chase camera so visibility stays clear. Rusted wrecks, container stacks, oil derricks, burning barrels, boulders and war-rig towers are solid obstacles (you can jump over smaller ones); the flooded salt basin slows the interceptor and kicks up spray.

## The twelve rendering features

Every feature is a real shader / render-pass path and can be toggled individually in the **RENDER FX · 12/12** panel to compare the result.

| # | Feature | Where it lives |
| --- | --- | --- |
| 1 | Procedural noise | `js/noise.js` (hash, value, fBm, ridged, domain warp) drives wind-carved dunes, closed-loop track distance field, texture baking, caustics and the `NOISE` GLSL chunk for micro-detail and clouds |
| 2 | Normal mapping | Sobel-derived tangent-space normal maps (15 baked materials, including three distinct war-rig banners, in `js/textures.js`); TBN per-vertex tangents in `js/geometry.js`; sampled in `PBR_FS` with terrain rock/salt/road splatting |
| 3 | Roughness map | Per-material roughness maps baked from noise and sampled in `PBR_FS` for GGX specular + analytic environment reflections |
| 4 | Ambient occlusion | Cavity AO maps from local height blur, modulating hemispheric ambient and contact shading in `PBR_FS` |
| 5 | Soft directional shadows | 1536² depth-only shadow map following the player, 9-tap rotated Poisson PCF in `shadowPCF` |
| 6 | Subsurface scattering | Wrap diffuse + back-lit translucency in `PBR_FS`; strongest on the waving war flag, cloth banners, amber windshield and salt/sand |
| 7 | Planar reflection in water | Mirrored camera (`mat4.reflectY`) renders the scene into `reflFBO` with a water-plane clip; `WATER_FS` blends it by Fresnel with ripple distortion, Beer–Lambert absorption and screen-space refraction |
| 8 | Water caustics | Animated interfering wave-fronts in `caustic()`, projected onto the water surface and onto submerged terrain through the baked basin depth map |
| 9 | Fresnel rim lights | `pow(1 - N·V, 3.4)` warm sun-side / cool sky-side rim in `PBR_FS` |
| 10 | Volumetric fog (occasional) | Dust storms roll through periodically (or press `T`); `FOG_FS` raymarches 8 shadow-sampled half-res steps with 3D fBm density and Henyey–Greenstein sun phase for light shafts |
| 11 | Emissive bloom nitro | Subdivided, 3D-billowing HDR flame ribbons (`FLAME_VS` / `FLAME_FS`) with advected turbulent eddies, torn tongues and sooty tips; blue / royal-blue palette for the nitro jets, orange fire for burning barrels, plus brake lights and beacons; bright-pass + three separable Gaussian blur iterations + anamorphic sun streak in `COMPOSITE_FS` |
| 12 | ACES filmic tone mapping | Narkowicz ACES fit + exposure, split-tone grading, S-curve, gamma, vignette and fine grain in `COMPOSITE_FS` |

Also: camera-faded billboard dust/spray/smoke/spark particles, point lights from nearby fires and nitro, an interceptor headlight cone, drifting FBM desert clouds plus storm clouds, a subdivided waving war flag on the roof rack, and long wind-carved linear dunes with aeolian ripples and quartz grain.

## Render pipeline

1. Depth-only directional shadow map (`shadowFBO`, 1536²)
2. Planar reflection pass (`reflFBO`, mirrored camera, 55% resolution, clipped at water level)
3. Main HDR scene (`sceneFBO`, RGBA16F + depth texture): sky, PBR world (player + three AI war rigs), turbulent flame ribbons, refraction copy, reflective water, camera-faded particles
4. Half-res volumetric fog scattering / light shafts (`fogFBO`)
5. Bloom bright-pass + separable Gaussian blur (`bloomA` / `bloomB`, half resolution)
6. ACES filmic composite (fog + scene + bloom) to the canvas

## Files

```text
madmax/
  index.html          Canvas, HUD, FX panel, intro screen
  css/style.css       Wasteland HUD / FX panel styling
  js/math.js          mat4 / vec3 helpers, planar reflection matrix
  js/noise.js         Procedural noise + shared world height field
  js/textures.js      Albedo, normal, roughness, AO map baking
  js/geometry.js      MeshBuilder, UV-derived tangents, VAOs
  js/shaders.js       GLSL ES 3.00 shader library
  js/world.js         Terrain, water + depth map, wrecks, checkpoints, interceptor
  js/engine.js        WebGL2 passes, feature flags, driving physics, HUD state
  js/main.js          Boot, input, FX checkboxes, HUD updates
```
