// Procedural wasteland: terrain, flooded salt basin, detailed wrecks, war rigs,
// checkpoints, burning fires and the player's interceptor.
(function (MM) {
  'use strict';

  const M = MM.M;
  const N = MM.Noise;
  const MB = MM.MeshBuilder;
  const W = N.WORLD;

  const MATERIALS = {
    sand:     { tex: 'sand',     tint: [1, 1, 1],        uvScale: 0.12, metallic: 0.0,  sss: 0.14, rim: 0.22, detail: 0.42, emissive: [0, 0, 0] },
    rock:     { tex: 'rock',     tint: [1, 0.94, 0.88],  uvScale: 0.45, metallic: 0.0,  sss: 0.0,  rim: 0.32, detail: 0.30, emissive: [0, 0, 0] },
    rust:     { tex: 'rust',     tint: [0.82, 0.76, 0.72], uvScale: 0.65, metallic: 0.32, sss: 0.0,  rim: 0.48, detail: 0.20, emissive: [0, 0, 0] },
    paint:    { tex: 'paint',    tint: [0.62, 0.54, 0.50], uvScale: 0.55, metallic: 0.46, sss: 0.0,  rim: 0.68, detail: 0.10, emissive: [0, 0, 0] },
    iron:     { tex: 'iron',     tint: [1, 1, 1],        uvScale: 0.7,  metallic: 0.86, sss: 0.0,  rim: 0.68, detail: 0.05, emissive: [0, 0, 0] },
    rubber:   { tex: 'rubber',   tint: [1, 1, 1],        uvScale: 1.0,  metallic: 0.0,  sss: 0.0,  rim: 0.22, detail: 0.14, emissive: [0, 0, 0] },
    cloth:    { tex: 'cloth',    tint: [1, 0.86, 0.70],  uvScale: 0.9,  metallic: 0.0,  sss: 1.0,  rim: 0.55, detail: 0.06, emissive: [0, 0, 0] },
    flag:     { tex: 'flag',     tint: [1, 1, 1],        uvScale: 1.0,  metallic: 0.0,  sss: 1.0,  rim: 0.35, detail: 0.04, emissive: [0, 0, 0] },
    flagScorpion: { tex: 'flagScorpion', tint: [1, 1, 1], uvScale: 1.0, metallic: 0.0, sss: 1.0, rim: 0.35, detail: 0.04, emissive: [0, 0, 0] },
    flagVulture:  { tex: 'flagVulture',  tint: [1, 1, 1], uvScale: 1.0, metallic: 0.0, sss: 1.0, rim: 0.35, detail: 0.04, emissive: [0, 0, 0] },
    flagRipper:   { tex: 'flagRipper',   tint: [1, 1, 1], uvScale: 1.0, metallic: 0.0, sss: 1.0, rim: 0.35, detail: 0.04, emissive: [0, 0, 0] },
    salt:     { tex: 'salt',     tint: [1, 1, 0.96],     uvScale: 0.24, metallic: 0.0,  sss: 0.22, rim: 0.30, detail: 0.22, emissive: [0, 0, 0] },
    concrete: { tex: 'concrete', tint: [1, 0.96, 0.90],  uvScale: 0.4,  metallic: 0.0,  sss: 0.0,  rim: 0.30, detail: 0.26, emissive: [0, 0, 0] },
    glass:    { tex: 'glass',    tint: [0.55, 0.40, 0.24],uvScale: 1.0,  metallic: 0.12, sss: 0.80, rim: 1.25, detail: 0.01, emissive: [0, 0, 0] },
    beacon:   { tex: 'iron',     tint: [0.18, 0.10, 0.05], uvScale: 1.0, metallic: 0.1, sss: 0.0, rim: 0.10, detail: 0.0, emissive: [3.8, 1.25, 0.25] },
    fire:     { tex: 'iron',     tint: [0.05, 0.03, 0.02], uvScale: 1.0, metallic: 0.0, sss: 0.9, rim: 0.2, detail: 0.0, emissive: [4.8, 1.5, 0.22] },
    lamp:     { tex: 'iron',     tint: [0.2, 0.2, 0.2],  uvScale: 1.0,  metallic: 0.0,  sss: 0.0,  rim: 0.1, detail: 0.0, emissive: [3.2, 2.5, 1.5] },
    tail:     { tex: 'iron',     tint: [0.24, 0.03, 0.02],uvScale: 1.0,  metallic: 0.0,  sss: 0.0,  rim: 0.1, detail: 0.0, emissive: [4.2, 0.20, 0.06] },
    brake:    { tex: 'iron',     tint: [0.30, 0.02, 0.01],uvScale: 1.0,  metallic: 0.0,  sss: 0.0,  rim: 0.1, detail: 0.0, emissive: [5.5, 0.30, 0.08] },
  };

  function hash(i, j, k = 0) { return N.hash2(i * 17 + k * 97, j * 31 - k * 13, 5); }

  // Keep the closed-loop circuit clear of obstacles.
  function onTrack(x, z, margin = 11) { return N.trackInfo(x, z).dist < margin; }

  // Baked circuit map: R = compacted road, G = tire ruts, B = directional chevrons
  // and edge dashes, A = gravel shoulders. Sampled in PBR_FS for the road surface.
  function buildTrackMap(gl) {
    const S = 512, data = new Uint8Array(S * S * 4);
    const hw = W.roadHalfWidth;
    for (let j = 0; j < S; j++) {
      const z = -W.size * 0.5 + (j / (S - 1)) * W.size;
      for (let i = 0; i < S; i++) {
        const x = -W.size * 0.5 + (i / (S - 1)) * W.size;
        const t = N.trackInfo(x, z), d = t.dist, lat = Math.abs(t.signed);
        const road = 1 - M.smoothstep(hw - 0.8, hw + 2.5, d);
        const rut = Math.exp(-(((lat - 2.5) / 0.62) ** 2)) * road;
        // Forward-pointing chevrons down the centre + dashed edge stripes.
        const along = t.arc;
        const chevPhase = ((along + lat * 3.2) % 14 + 14) % 14;
        const chev = (chevPhase < 0.85 ? 1 : 0)
          * M.smoothstep(0.4, 0.9, lat) * (1 - M.smoothstep(2.8, 3.4, lat)) * road;
        const edge = Math.exp(-(((lat - (hw - 0.55)) / 0.35) ** 2))
          * (Math.sin(along * 0.20) > 0.05 ? 1 : 0) * road;
        const sign = M.clamp(t.signed, -1, 1);
        const chevron = M.clamp(chev + edge * (0.7 + 0.3 * Math.abs(sign)), 0, 1);
        const shoulder = (1 - M.smoothstep(hw, hw + 6, d)) * M.smoothstep(hw - 2.2, hw + 0.8, d);
        const o = (j * S + i) * 4;
        data[o] = road * 255;
        data[o + 1] = rut * 255;
        data[o + 2] = chevron * 255;
        data[o + 3] = shoulder * 255;
      }
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  function buildTerrain(gl) {
    const b = new MB();
    const NSEG = 176, S = W.size, half = S / 2, step = S / NSEG;
    for (let z = 0; z < NSEG; z++) {
      for (let x = 0; x < NSEG; x++) {
        const x0 = -half + x * step, z0 = -half + z * step;
        const x1 = x0 + step, z1 = z0 + step;
        const p = (px, pz) => [px, N.terrainHeight(px, pz), pz];
        const a = p(x0, z0), bb = p(x1, z0), c = p(x1, z1), d = p(x0, z1);
        const uv = (px, pz) => [px, pz];
        b.quad(a, d, c, bb, [uv(x0,z0), uv(x0,z1), uv(x1,z1), uv(x1,z0)],
          [N.terrainNormal(x0,z0), N.terrainNormal(x0,z1), N.terrainNormal(x1,z1), N.terrainNormal(x1,z0)]);
      }
    }
    return b.build(gl);
  }

  function buildWater(gl) {
    const b = new MB();
    const r = 92, y = W.waterLevel, segs = 40, step = (2 * r) / segs;
    for (let j = 0; j < segs; j++) for (let i = 0; i < segs; i++) {
      const x0 = W.basinX - r + i * step, z0 = W.basinZ - r + j * step;
      const x1 = x0 + step, z1 = z0 + step;
      const uv = (px, pz) => [(px - (W.basinX - r)) / (2 * r), (pz - (W.basinZ - r)) / (2 * r)];
      b.quad([x0,y,z0], [x0,y,z1], [x1,y,z1], [x1,y,z0],
        [uv(x0,z0), uv(x0,z1), uv(x1,z1), uv(x1,z0)],
        [[0,1,0],[0,1,0],[0,1,0],[0,1,0]]);
    }
    const S = 128, data = new Uint8Array(S * S * 4);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = W.basinX - r + (i / (S - 1)) * 2 * r;
      const z = W.basinZ - r + (j / (S - 1)) * 2 * r;
      const d = M.clamp((W.waterLevel - N.terrainHeight(x, z)) / 6.0, 0, 1) * 255;
      const o = (j * S + i) * 4;
      data[o] = data[o+1] = data[o+2] = d; data[o+3] = 255;
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const mesh = b.build(gl);
    mesh.depthMap = tex;
    return mesh;
  }

  function addWreck(bRust, bIron, bRubber, bPaint, x, z, rot, scale, id) {
    const y = N.terrainHeight(x, z), c = Math.cos(rot), s = Math.sin(rot);
    const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
    const T = (b, lx, ly, lz, w, h, d) => { const p = P(lx, ly, lz); b.box(p[0], p[1], p[2], w, h, d, rot); };
    const U = (b, a, bb, r) => b.tube(P(...a), P(...bb), r * scale, r * scale * 0.85, 6);
    const truck = hash(id, 33) > 0.72;
    if (truck) {
      T(bRust, 0, 1.2 * scale, 0, 4.6 * scale, 1.7 * scale, 10.5 * scale);
      T(bPaint, 0, 3.1 * scale, -3.6 * scale, 4.2 * scale, 2.1 * scale, 3.2 * scale);
      bRust.wedge(...P(0, 4.0 * scale, -5.5 * scale), 4.0 * scale, 0.8 * scale, 1.6 * scale, 0.4 * scale);
      T(bIron, 0, 2.0 * scale, -5.4 * scale, 5.0 * scale, 0.6 * scale, 0.4 * scale);
      for (const sx of [-2.2, 2.2]) for (const sz of [-3.4, 0.5, 3.4]) {
        const p = P(sx * scale, 0.9 * scale, sz * scale);
        bRubber.cylinder(p[0], p[1], p[2], 0.95 * scale, 0.95 * scale, 0.6 * scale, 12, 'x');
      }
      U(bIron, [-2.1, 2.5, -5.2], [-2.8, 4.8, -5.6], 0.12);
      U(bIron, [2.1, 2.5, -5.2], [2.8, 4.8, -5.6], 0.12);
      return { x, z, r: 6.0 * scale, y };
    }
    T(bRust, 0, 0.85 * scale, 0, 3.8 * scale, 1.1 * scale, 7.0 * scale);
    bRust.wedge(...P(0, 1.3 * scale, -2.3 * scale), 3.5 * scale, 0.7 * scale, 2.4 * scale, 0.35 * scale);
    bPaint.wedge(...P(0, 2.1 * scale, 0.7 * scale), 3.0 * scale, 0.9 * scale, 2.3 * scale, 0.25 * scale);
    T(bIron, 0, 1.0 * scale, -3.6 * scale, 4.2 * scale, 0.35 * scale, 0.35 * scale);
    T(bIron, 0, 2.2 * scale, 0.7 * scale, 3.2 * scale, 0.12 * scale, 2.5 * scale);
    U(bIron, [-1.5, 1.4, 0.1], [-1.5, 2.6, 0.4], 0.07);
    U(bIron, [1.5, 1.4, 0.1], [1.5, 2.6, 0.4], 0.07);
    U(bIron, [-1.5, 2.6, 0.4], [1.5, 2.6, 0.4], 0.07);
    U(bIron, [-1.5, 1.4, 2.0], [-1.5, 2.6, 1.8], 0.07);
    U(bIron, [1.5, 1.4, 2.0], [1.5, 2.6, 1.8], 0.07);
    for (const sx of [-1.85, 1.85]) for (const sz of [-2.2, 2.2]) {
      const p = P(sx * scale, 0.72 * scale, sz * scale);
      bRubber.cylinder(p[0], p[1], p[2], 0.78 * scale, 0.78 * scale, 0.48 * scale, 12, 'x');
    }
    return { x, z, r: 4.0 * scale, y };
  }

  function addBarrel(bIron, bFire, fires, x, z, id) {
    const y = N.terrainHeight(x, z);
    bIron.cylinder(x, y + 0.65, z, 0.52, 0.55, 1.3, 12);
    bIron.cylinder(x, y + 1.32, z, 0.54, 0.54, 0.09, 12);
    bFire.cylinder(x, y + 1.40, z, 0.34, 0.42, 0.22, 8); // glowing coal bed
    fires.push({ x, y: y + 1.45, z, radius: 17, flame: 0.55,
      color: [1.0, 0.42, 0.12], intensity: 4.5, seed: id });
    return { x, z, r: 0.9, y };
  }

  function addDeadTree(bRust, x, z, id) {
    const y = N.terrainHeight(x, z);
    const h = 5 + hash(id, 7) * 4;
    const a = hash(id, 8) * 6.28, lean = 1.4;
    const base = [x, y, z], top = [x + Math.cos(a) * lean, y + h, z + Math.sin(a) * lean];
    bRust.tube(base, top, 0.34, 0.09, 7);
    for (let i = 0; i < 4; i++) {
      const t = 0.42 + i * 0.14;
      const mid = M.vec3.add(base, M.vec3.scale(M.vec3.sub(top, base), t));
      const ba = a + (i % 2 ? 1 : -1) * (0.8 + hash(id, i + 20));
      const len = 1.6 + hash(id, i + 30) * 2.0;
      const end = [mid[0] + Math.cos(ba) * len, mid[1] + len * 0.65, mid[2] + Math.sin(ba) * len];
      bRust.tube(mid, end, 0.10, 0.025, 5);
      const tip = [end[0] + Math.cos(ba + 0.5) * len * 0.5, end[1] + len * 0.35, end[2] + Math.sin(ba + 0.5) * len * 0.5];
      bRust.tube(end, tip, 0.035, 0.012, 4);
    }
    return { x, z, r: 0.6, y };
  }

  function addWatchtower(bIron, bCloth, bBeacon, x, z, id) {
    const y = N.terrainHeight(x, z), h = 14 + hash(id, 9) * 6, w = 2.4;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      bIron.tube([x + sx*w, y, z + sz*w], [x + sx*w*0.7, y + h, z + sz*w*0.7], 0.16, 0.12, 6);
    }
    for (let k = 1; k < 6; k++) {
      const t = k / 6, yy = y + h * t, ww = M.lerp(w, w*0.7, t);
      bIron.box(x, yy, z - ww, ww * 2, 0.09, 0.09);
      bIron.box(x, yy, z + ww, ww * 2, 0.09, 0.09);
      bIron.box(x - ww, yy, z, 0.09, 0.09, ww * 2);
      bIron.box(x + ww, yy, z, 0.09, 0.09, ww * 2);
    }
    bIron.box(x, y + h + 0.4, z, w * 2.4, 0.3, w * 2.4);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) bIron.tube([x + sx*w, y + h, z + sz*w], [x + sx*w, y + h + 2.2, z + sz*w], 0.08, 0.06, 5);
    bIron.box(x, y + h + 2.3, z, w * 2.4, 0.18, w * 2.4);
    bBeacon.box(x, y + h + 2.7, z, 0.7, 0.7, 0.7);
    const bw = 1.8, bh = 4.2;
    bCloth.quad([x-bw,y+h-0.1,z+w], [x-bw,y+h-bh,z+w], [x+bw,y+h-bh+0.4,z+w], [x+bw,y+h-0.1,z+w],
      [[0,0],[0,bh],[bw*2,bh],[bw*2,0]]);
    return { x, z, r: 3.3, y };
  }

  function buildScenery(gl) {
    const bRock = new MB(), bRust = new MB(), bIron = new MB();
    const bRubber = new MB(), bCloth = new MB(), bSalt = new MB();
    const bConcrete = new MB(), bPaint = new MB(), bFire = new MB(), bBeacon = new MB();
    const obstacles = [], fires = [];

    // Layered boulders and mesas with smaller scree at their base.
    for (let i = 0; i < 115; i++) {
      const x = (hash(i, 0) - 0.5) * 395, z = (hash(i, 1) - 0.5) * 395;
      if (Math.hypot(x - W.basinX, z - W.basinZ) < W.basinRadius * 1.05 || onTrack(x, z, 12)) continue;
      const y = N.terrainHeight(x, z), s = 1.3 + hash(i, 2) * 5.6;
      bRock.rock(x, y + s * 0.32, z, s * 1.2, s * 0.9, s, i * 1.37);
      if (s > 3.5) for (let k = 0; k < 3; k++) {
        const a = hash(i, 40 + k) * 6.28, d = s * (0.9 + hash(i, 50 + k) * 0.7);
        const sx = x + Math.cos(a) * d, sz = z + Math.sin(a) * d, ss = s * 0.28;
        bRock.rock(sx, N.terrainHeight(sx, sz) + ss * 0.3, sz, ss * 1.3, ss, ss, i + k * 7);
      }
      obstacles.push({ x, z, r: s * 0.95, y });
    }

    // Dramatic horizon mesas beyond the playable arena.
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2 + hash(i, 60) * 0.08;
      const rad = 255 + hash(i, 61) * 65;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      const s = 18 + hash(i, 62) * 28;
      bRock.rock(x, 2 + s * 0.45, z, s * 1.5, s * 0.75, s * 1.2, i * 2.7);
    }

    // Salt crust shelves around the flooded basin.
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 + hash(i, 9) * 0.2;
      const rad = W.basinRadius * (0.95 + hash(i, 10) * 0.35);
      const x = W.basinX + Math.cos(a) * rad, z = W.basinZ + Math.sin(a) * rad;
      bSalt.box(x, N.terrainHeight(x, z) + 0.12, z, 5 + hash(i, 11) * 9, 0.35, 4 + hash(i, 12) * 8, a);
    }

    // Wrecked cars and tanker hulks.
    for (let i = 0; i < 30; i++) {
      const x = (hash(i, 20) - 0.5) * 340, z = (hash(i, 21) - 0.5) * 340;
      if (Math.hypot(x - W.basinX, z - W.basinZ) < W.basinRadius * 0.98 || onTrack(x, z, 12)) continue;
      obstacles.push(addWreck(bRust, bIron, bRubber, bPaint, x, z, hash(i, 22) * 6.28, 0.8 + hash(i, 23) * 0.55, i));
    }

    // Burning barrels: emissive fire + warm point lights.
    for (let i = 0; i < 10; i++) {
      const x = (hash(i, 70) - 0.5) * 290, z = (hash(i, 71) - 0.5) * 290;
      if (Math.hypot(x - W.basinX, z - W.basinZ) < W.basinRadius * 1.05 || onTrack(x, z, 8)) continue;
      obstacles.push(addBarrel(bIron, bFire, fires, x, z, i));
    }
    // Burning barrels beside the start stretch and first gate for immediate firelight.
    obstacles.push(addBarrel(bIron, bFire, fires, 13.5, -150, 98));
    obstacles.push(addBarrel(bIron, bFire, fires, 9.5, -128, 99));

    // Dead twisted trees and scrap tire stacks.
    for (let i = 0; i < 22; i++) {
      const x = (hash(i, 80) - 0.5) * 340, z = (hash(i, 81) - 0.5) * 340;
      if (Math.hypot(x - W.basinX, z - W.basinZ) < W.basinRadius * 1.02 || onTrack(x, z, 8)) continue;
      obstacles.push(addDeadTree(bRust, x, z, i));
    }
    for (let i = 0; i < 16; i++) {
      const x = (hash(i, 85) - 0.5) * 260, z = (hash(i, 86) - 0.5) * 260;
      if (Math.hypot(x - W.basinX, z - W.basinZ) < W.basinRadius || onTrack(x, z, 8)) continue;
      const y = N.terrainHeight(x, z);
      for (let k = 0; k < 3; k++) bRubber.cylinder(x, y + 0.28 + k * 0.52, z, 0.66, 0.66, 0.5, 12);
      obstacles.push({ x, z, r: 1.0, y });
    }

    // Collapsed concrete bunkers with exposed rebar.
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.2;
      const x = Math.cos(a) * (115 + hash(i, 90) * 55);
      const z = Math.sin(a) * (115 + hash(i, 91) * 55);
      const y = N.terrainHeight(x, z), w = 7 + hash(i, 92) * 6, h = 2.5 + hash(i, 93) * 3.5;
      const rot = hash(i, 94) * 6.28, c = Math.cos(rot), s = Math.sin(rot);
      const P = (lx, ly, lz) => [x + lx*c + lz*s, y + ly, z - lx*s + lz*c];
      bConcrete.box(...P(0, h*0.5, 0), w, h, 0.8, rot);
      bConcrete.box(...P(-w*0.5, h*0.35, 1.2), 0.8, h*0.7, 2.4, rot);
      bConcrete.box(...P(w*0.5, h*0.25, -1.0), 0.8, h*0.5, 2.0, rot);
      for (let k = 0; k < 5; k++) {
        const lx = (k / 4 - 0.5) * w;
        bIron.tube(P(lx, h, 0), P(lx + 0.3, h + 1.2 + hash(i, 100+k) * 1.5, 0.4), 0.045, 0.04, 5);
      }
      obstacles.push({ x, z, r: w * 0.45, y });
    }

    // Rusted shipping container stacks with corrugated ribs and leaning panels.
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.35;
      const rad = 95 + hash(i, 130) * 55;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (Math.hypot(x - W.basinX, z - W.basinZ) < W.basinRadius * 1.1 || onTrack(x, z, 12)) continue;
      const y = N.terrainHeight(x, z), rot = hash(i, 131) * 6.28;
      const levels = 1 + (hash(i, 132) > 0.55 ? 1 : 0);
      const c = Math.cos(rot), s = Math.sin(rot);
      const P = (lx, ly, lz) => [x + lx*c + lz*s, y + ly, z - lx*s + lz*c];
      for (let k = 0; k < levels; k++) {
        const ly = 1.35 + k * 2.7, off = (hash(i, 133 + k) - 0.5) * 0.8;
        const col = (k % 2 ? bIron : bRust);
        col.box(...P(off, ly, 0), 7.6, 2.6, 2.8, rot + (k ? 0.08 : 0));
        for (let r = -3; r <= 3; r++) {
          bRust.box(...P(off + r * 1.05, ly, 1.43), 0.16, 2.4, 0.08, rot);
        }
      }
      // Tattered cloth flap hanging from the container roof
      bCloth.quad(P(-3.4, 2.6 + levels * 2.6, 1.5), P(-3.4, 0.9 + levels * 2.6, 1.5),
        P(-1.2, 1.1 + levels * 2.6, 1.6), P(-1.2, 2.6 + levels * 2.6, 1.5),
        [[0,0],[0,1.7],[2.2,1.7],[2.2,0]]);
      obstacles.push({ x, z, r: 4.4, y });
    }

    // Roadside fire-beacon pylons and scrap arrow signs guiding the closed loop.
    const L = N.TRACK.length;
    for (let i = 0; i < 44; i++) {
      const s = (i / 44) * L;
      const p = N.trackPoint(s);
      const side = i % 2 ? 1 : -1;
      const lat = side * (W.roadHalfWidth + 2.2);
      const x = p.x - p.tz * lat, z = p.z + p.tx * lat;
      const y = N.terrainHeight(x, z), rot = Math.atan2(p.tx, p.tz);
      bIron.tube([x, y, z], [x, y + 3.6, z], 0.11, 0.08, 6);
      bIron.box(x, y + 0.25, z, 1.3, 0.5, 1.3, rot);
      bBeacon.box(x, y + 3.85, z, 0.45, 0.5, 0.45, rot);
      if (i % 4 === 0) {
        // Tattered directional cloth banner on a leaning roadside frame.
        const c = Math.cos(rot), sn = Math.sin(rot);
        const P = (lx, ly, lz) => [x + lx*c + lz*sn, y + ly, z - lx*sn + lz*c];
        bIron.tube(P(0, 3.5, 0), P(side * 2.0, 6.8, 0), 0.10, 0.07, 5);
        bCloth.quad(P(side*2.0, 6.7, 0), P(side*2.0, 4.8, 0),
          P(side*4.6, 5.0, 0), P(side*4.6, 6.6, 0), [[0,0],[0,1.9],[2.6,1.9],[2.6,0]]);
      }
      obstacles.push({ x, z, r: 0.7, y });
    }

    // Rusting oil derricks with cross-bracing and beacon crowns.
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.8;
      const x = Math.cos(a) * (150 + hash(i, 150) * 45);
      const z = Math.sin(a) * (150 + hash(i, 151) * 45);
      const y = N.terrainHeight(x, z), h = 22 + hash(i, 152) * 14, w = 3.2;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        bRust.tube([x + sx*w, y, z + sz*w], [x + sx*0.45, y + h, z + sz*0.45], 0.22, 0.10, 6);
      }
      for (let k = 1; k < 7; k++) {
        const t = k / 7, yy = y + h * t, ww = M.lerp(w, 0.45, t);
        bIron.box(x, yy, z - ww, ww*2, 0.08, 0.08);
        bIron.box(x, yy, z + ww, ww*2, 0.08, 0.08);
        bIron.tube([x - ww, yy, z - ww], [x + ww, yy + h/7, z + ww], 0.05, 0.05, 4);
      }
      bBeacon.box(x, y + h + 0.5, z, 0.6, 0.6, 0.6);
      obstacles.push({ x, z, r: 3.6, y });
    }

    // War-rig watchtowers with SSS banners and beacons (offset off the highway axes).
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * Math.PI * 2;
      const x = Math.cos(a) * (115 + hash(i, 30) * 55);
      const z = Math.sin(a) * (115 + hash(i, 31) * 55);
      if (onTrack(x, z, 16)) continue;
      obstacles.push(addWatchtower(bIron, bCloth, bBeacon, x, z, i));
    }

    // Ruined scrap gantries spanning the circuit at intervals.
    for (let i = 0; i < 6; i++) {
      const p = N.trackPoint((i / 6) * L + 22);
      const ang = Math.atan2(p.tx, p.tz), c = Math.cos(ang), sn = Math.sin(ang);
      const P = (lx, ly, lz) => [p.x + lx*c + lz*sn, N.terrainHeight(p.x, p.z) + ly, p.z - lx*sn + lz*c];
      bIron.tube(P(-9, 0, 0), P(-9.6, 9.6, 0), 0.36, 0.28, 7);
      bIron.tube(P(9, 0, 0), P(9.6, 9.6, 0), 0.36, 0.28, 7);
      bIron.box(...P(0, 9.6, 0), 20.5, 0.55, 0.65, ang);
      bIron.tube(P(-9.6, 9.6, 0), P(-5, 6.0, 0), 0.12, 0.10, 5);
      bIron.tube(P(9.6, 9.6, 0), P(5, 6.0, 0), 0.12, 0.10, 5);
      bBeacon.box(...P(-9.6, 10.0, 0), 0.6, 0.55, 0.6);
      bBeacon.box(...P(9.6, 10.0, 0), 0.6, 0.55, 0.6);
      obstacles.push({ x: P(-9,0,0)[0], z: P(-9,0,0)[2], r: 1.0, y: P(-9,0,0)[1] },
                      { x: P(9,0,0)[0], z: P(9,0,0)[2], r: 1.0, y: P(9,0,0)[1] });
    }

    // A few distinct, well-spaced lap features (kept sparse to avoid clutter).
    // 1) Sunken salt-mud bog: slows the car and kicks up pale spray (not water).
    const bog = N.trackPoint(L * 0.18);
    const bogY = N.terrainHeight(bog.x, bog.z);
    bSalt.cylinder(bog.x, bogY + 0.03, bog.z, 10.5, 10.5, 0.08, 18);
    // 2) Scrap jump ramp on a straight.
    const rampP = N.trackPoint(L * 0.34);
    const rampAng = Math.atan2(rampP.tx, rampP.tz);
    const rampY = N.terrainHeight(rampP.x, rampP.z);
    bRust.box(rampP.x, rampY + 0.55, rampP.z, 5.2, 0.55, 7.5, rampAng);
    bIron.box(rampP.x + Math.cos(rampAng)*0.0, rampY + 1.25, rampP.z, 4.8, 0.25, 4.2, rampAng);
    obstacles.push({ x: rampP.x - Math.cos(rampAng)*2.0, z: rampP.z + Math.sin(rampAng)*2.0, r: 1.2, y: rampY, ramp: true });
    // 3) Rock arch gate over the road.
    const archP = N.trackPoint(L * 0.57);
    const archAng = Math.atan2(archP.tx, archP.tz);
    const ac = Math.cos(archAng), as = Math.sin(archAng);
    const AY = N.terrainHeight(archP.x, archP.z);
    bRock.tube([archP.x - ac*7.2, AY, archP.z + as*7.2], [archP.x - ac*5.8, AY+7.5, archP.z + as*5.8], 1.6, 1.1, 7);
    bRock.tube([archP.x + ac*7.2, AY, archP.z - as*7.2], [archP.x + ac*5.8, AY+7.5, archP.z - as*5.8], 1.6, 1.1, 7);
    bRock.tube([archP.x - ac*6.2, AY+7.2, archP.z + as*6.2], [archP.x + ac*6.2, AY+7.2, archP.z - as*6.2], 1.2, 1.2, 7);
    bRock.box(archP.x, AY+7.8, archP.z, 15.0, 1.6, 2.6, archAng);
    // 4) Narrow wreck-chicane (two offset wrecks, leaves a gap).
    const chP = N.trackPoint(L * 0.78);
    const chAng = Math.atan2(chP.tx, chP.tz);
    const cc = Math.cos(chAng), cs = Math.sin(chAng);
    const chY = N.terrainHeight(chP.x, chP.z);
    const w1x = chP.x - cc*3.2, w1z = chP.z + cs*3.2;
    const w2x = chP.x + cc*3.2 + chP.tx*7, w2z = chP.z - cs*3.2 + chP.tz*7;
    bRust.box(w1x, chY+0.8, w1z, 2.2, 1.0, 2.2, chAng+0.4);
    bIron.box(w1x, chY+1.7, w1z, 1.2, 0.35, 2.6, chAng+0.4);
    bRust.box(w2x, N.terrainHeight(w2x,w2z)+0.8, w2z, 2.0, 0.9, 2.4, chAng-0.3);
    obstacles.push({ x:w1x, z:w1z, r:2.2, y:chY }, { x:w2x, z:w2z, r:2.1, y:N.terrainHeight(w2x,w2z) });

    const make = (b) => b.p.length ? b.build(gl) : null;
    return {
      obstacles, fires, bog: { x: bog.x, z: bog.z, r: 10.5 },
      meshes: {
        rock: make(bRock), rust: make(bRust), iron: make(bIron), rubber: make(bRubber),
        cloth: make(bCloth), salt: make(bSalt), concrete: make(bConcrete),
        paint: make(bPaint), fire: make(bFire), beacon: make(bBeacon),
      },
    };
  }

  // Eight checkpoint arches evenly spaced around the closed circuit, aligned
  // with the track tangent so the entire sequence forms one continuous lap.
  function buildCheckpoints(gl) {
    const bIron = new MB(), bBeacon = new MB(), bCloth = new MB(), bConcrete = new MB();
    const N_GATES = 8, L = N.TRACK.length, gates = [];
    for (let i = 0; i < N_GATES; i++) {
      const s = 40 + (i / N_GATES) * L;
      const p = N.trackPoint(s);
      const x = p.x, z = p.z, y = N.terrainHeight(x, z);
      const ang = Math.atan2(p.tx, p.tz);
      gates.push({ x, y, z, ang, s, index: i });
      const c = Math.cos(ang), sn = Math.sin(ang);
      const T = (px, py, pz) => [x + px*c + pz*sn, y + py, z - px*sn + pz*c];
      for (const sx of [-7.6, 7.6]) {
        bIron.tube(T(sx, 0, 0), T(sx * 1.06, 9.2, 0), 0.34, 0.25, 7);
        bIron.tube(T(sx, 1.2, 0), T(sx * 1.04, 8.4, 1.8), 0.11, 0.09, 5); // brace
        bBeacon.box(...T(sx, 9.2, 0), 0.9, 1.2, 0.9, ang);
        // Burning oil drum at each gate foot
        bIron.cylinder(...T(sx * 1.16, 0.7, 0.6), 0.45, 0.48, 1.4, 10);
      }
      bIron.box(...T(0, 9.4, 0), 16.8, 0.45, 0.6, ang);
      bIron.tube(T(-7.8, 9.4, 0), T(-2.5, 10.6, 0), 0.12, 0.10, 5);
      bIron.tube(T(7.8, 9.4, 0), T(2.5, 10.6, 0), 0.12, 0.10, 5);
      if (i === 0) {
        // Start / finish checkered banner.
        for (let k = -6; k <= 6; k++) {
          const mat = ((k + 12) % 2) ? bConcrete : bIron;
          mat.box(...T(k * 1.05, 8.55, 0), 1.05, 1.15, 0.16, ang);
        }
        bBeacon.box(...T(0, 10.6, 0), 3.2, 0.28, 0.32, ang);
      } else {
        bBeacon.box(...T(0, 9.5, 0), 14.2, 0.20, 0.26, ang);
        bCloth.quad(T(-2.6, 9.0, 0), T(-2.6, 5.8, 0), T(2.6, 6.1, 0), T(2.6, 9.0, 0),
          [[0,0],[0,3.2],[5.2,3.2],[5.2,0]]);
      }
    }
    return {
      gates,
      meshes: {
        iron: bIron.build(gl), beacon: bBeacon.build(gl),
        cloth: bCloth.build(gl), concrete: bConcrete.build(gl),
      },
    };
  }

  // A single detailed wheel mesh centered at origin, rotated along its X axle.
  function buildWheel(gl) {
    const rubber = new MB(), iron = new MB();
    rubber.cylinder(0, 0, 0, 0.84, 0.84, 0.62, 18, 'x');
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const y = Math.cos(a) * 0.84, z = Math.sin(a) * 0.84;
      rubber.box(0, y, z, 0.64, 0.16, 0.22, 0);
    }
    iron.cylinder(0, 0, 0, 0.40, 0.40, 0.66, 12, 'x');
    iron.cylinder(0, 0, 0, 0.14, 0.14, 0.72, 8, 'x');
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      iron.box(0, Math.cos(a) * 0.27, Math.sin(a) * 0.27, 0.68, 0.08, 0.12, 0);
    }
    return { rubber: rubber.build(gl), iron: iron.build(gl) };
  }

  // Subdivided crossed flame ribbons (nozzle at local 0, tip at local 1).
  // Longitudinal segments let FLAME_VS billow and curl the flame in 3D.
  function buildFlameRibbon(gl, axis = 'z') {
    const mb = new MB();
    const SEG = 14, PLANES = 4;
    for (let pi = 0; pi < PLANES; pi++) {
      const a = (pi / PLANES) * Math.PI;
      const c = Math.cos(a), s = Math.sin(a);
      const u = axis === 'z' ? [c, s, 0] : [c, 0, s];
      const p = (side, t) => axis === 'z'
        ? [u[0] * side * 0.5, u[1] * side * 0.5, t]
        : [u[0] * side * 0.5, t, u[2] * side * 0.5];
      for (let i = 0; i < SEG; i++) {
        const t0 = i / SEG, t1 = (i + 1) / SEG;
        mb.quad(p(-1, t0), p(1, t0), p(1, t1), p(-1, t1),
          [[0, t0], [1, t0], [1, t1], [0, t1]]);
      }
    }
    const count = mb.p.length / 3;
    const data = new Float32Array(count * 5);
    for (let i = 0; i < count; i++) {
      data[i*5] = mb.p[i*3]; data[i*5+1] = mb.p[i*3+1]; data[i*5+2] = mb.p[i*3+2];
      data[i*5+3] = mb.uv[i*2]; data[i*5+4] = mb.uv[i*2+1];
    }
    const vao = gl.createVertexArray(), vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);
    return { vao, vbo, count, axis: axis === 'z' ? 0 : 1 };
  }

  // Detailed V8 interceptor: sculpted armoured body, supercharger, tube roll cage,
  // bull bar and spikes, roof rack, spare tyre, war flag, headlights, dual exhausts
  // and a prominent red tail / brake light cluster.
  function buildCar(gl) {
    const body = new MB(), paint = new MB(), iron = new MB(), glass = new MB();
    const flag = new MB(), lamp = new MB(), tail = new MB(), brake = new MB();
    // Chassis & armoured hull
    body.box(0, 0.72, 0.1, 2.72, 0.55, 5.7);
    paint.wedge(0, 1.18, -1.95, 2.55, 0.76, 2.85, 0.30); // long sloped hood
    paint.box(0, 1.14, 1.25, 2.65, 0.68, 2.55);          // rear quarter panels
    paint.wedge(0, 1.98, 0.30, 2.15, 0.85, 2.35, -0.25); // cabin
    paint.box(0, 1.62, -0.95, 2.35, 0.22, 0.45);          // cowl
    paint.box(0, 2.48, 0.38, 2.15, 0.14, 2.15);           // roof plate
    // Blown V8 supercharger poking through the hood with twin scoops and vents
    iron.box(0, 1.66, -2.05, 0.86, 0.42, 0.95);
    iron.cylinder(-0.22, 1.94, -2.05, 0.18, 0.22, 0.30, 10);
    iron.cylinder(0.22, 1.94, -2.05, 0.18, 0.22, 0.30, 10);
    for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) {
      iron.box(sx * 0.82, 1.56, -1.45 - k * 0.44, 0.34, 0.06, 0.16, 0);
    }
    // Fender flares, bolted side armour and skirts
    for (const sx of [-1, 1]) {
      body.box(sx * 1.50, 1.05, -1.95, 0.58, 0.44, 2.05);
      body.box(sx * 1.50, 1.05, 1.95, 0.58, 0.44, 2.05);
      iron.box(sx * 1.44, 0.56, 0.0, 0.20, 0.20, 4.7);
      paint.box(sx * 1.36, 1.36, 0.25, 0.16, 0.52, 3.6);
      for (let k = 0; k < 6; k++) iron.box(sx * 1.45, 1.30, -1.2 + k * 0.62, 0.07, 0.07, 0.07);
      iron.tube([sx*1.4, 0.9, -2.8], [sx*1.85, 0.72, -3.65], 0.09, 0.07, 6); // ram hooks
    }
    // Bull bar, plough wedge, ram spikes and vertical grille slats
    iron.box(0, 0.80, -3.44, 3.35, 0.40, 0.32);
    iron.box(0, 1.45, -3.34, 3.15, 0.22, 0.22);
    iron.wedge(0, 0.52, -3.55, 3.1, 0.30, 0.45, 0.25);
    for (const sx of [-1.28, -0.45, 0.45, 1.28]) {
      iron.tube([sx, 0.55, -3.42], [sx, 1.86, -3.44], 0.09, 0.08, 6);
      iron.tube([sx, 1.02, -3.46], [sx * 1.05, 1.02, -4.10], 0.10, 0.015, 6);
    }
    for (let i = -3; i <= 3; i++) iron.box(i * 0.31, 1.24, -3.18, 0.06, 0.50, 0.08);
    // Roll cage tubes (A/B pillars, roof rails, diagonals)
    for (const sx of [-1, 1]) {
      iron.tube([sx*1.08, 1.35, -1.05], [sx*0.98, 2.55, -0.55], 0.075, 0.075, 7);
      iron.tube([sx*1.08, 1.35, 1.55], [sx*0.98, 2.55, 1.45], 0.075, 0.075, 7);
      iron.tube([sx*0.98, 2.55, -0.55], [sx*0.98, 2.55, 1.45], 0.075, 0.075, 7);
      iron.tube([sx*1.08, 1.35, -1.05], [sx*0.98, 2.55, 1.45], 0.06, 0.06, 6);
    }
    iron.tube([-0.98, 2.55, -0.55], [0.98, 2.55, -0.55], 0.075, 0.075, 7);
    iron.tube([-0.98, 2.55, 1.45], [0.98, 2.55, 1.45], 0.075, 0.075, 7);
    // Roof rack, jerry cans, four-spotlight light bar and waving war flag
    iron.box(0, 2.66, 0.40, 2.25, 0.06, 2.1);
    for (const sz of [-0.45, 0.45, 1.3]) iron.box(0, 2.72, sz, 2.25, 0.05, 0.06);
    body.box(-0.68, 2.98, 1.15, 0.5, 0.62, 0.34);
    body.box(0.68, 2.98, 1.15, 0.5, 0.62, 0.34);
    iron.tube([-1.05, 2.74, -0.72], [1.05, 2.74, -0.72], 0.06, 0.06, 6);
    for (const sx of [-0.78, -0.26, 0.26, 0.78]) {
      iron.box(sx, 2.86, -0.78, 0.34, 0.34, 0.24);
      lamp.box(sx, 2.86, -0.92, 0.26, 0.26, 0.06);
    }
    iron.tube([-1.0, 2.5, 2.0], [-1.0, 5.35, 2.2], 0.055, 0.04, 6);
    // UV.x runs from pole to free edge so the vertex shader waves the whole cloth.
    flag.subdivQuad([-0.98, 5.15, 2.2], [-0.98, 3.55, 2.2], [0.42, 3.70, 2.2], [0.42, 5.05, 2.2],
      [[0,0],[0,1],[1,1],[1,0]], 14, 6);
    // Side exhaust stacks, jet nozzles, rear wing and spare tyre
    for (const sx of [-1.42, 1.42]) {
      iron.tube([sx, 0.95, -0.4], [sx, 1.75, 1.4], 0.13, 0.13, 8);
      iron.tube([sx, 1.75, 1.4], [sx, 1.75, 3.2], 0.15, 0.16, 8);
      iron.tube([sx, 1.75, 3.2], [sx, 1.52, 3.95], 0.16, 0.13, 8);
      iron.cylinder(sx, 1.52, 3.98, 0.20, 0.20, 0.16, 10, 'z'); // nozzle ring
    }
    iron.box(0, 2.02, 2.75, 2.9, 0.10, 0.75);
    iron.tube([-1.0, 1.5, 2.65], [-1.0, 2.00, 2.75], 0.08, 0.07, 5);
    iron.tube([1.0, 1.5, 2.65], [1.0, 2.00, 2.75], 0.08, 0.07, 5);
    body.cylinder(0, 1.55, 2.95, 0.74, 0.74, 0.42, 14, 'z');
    // Glass (windshield + side windows) with SSS
    glass.quad([-0.96,1.58,-1.08],[-0.90,2.42,-0.42],[0.90,2.42,-0.42],[0.96,1.58,-1.08],
      [[0,0],[0,0.9],[2,0.9],[2,0]]);
    for (const sx of [-1, 1]) {
      glass.quad([sx*1.08,1.45,-0.85],[sx*0.98,2.40,-0.45],[sx*0.98,2.40,1.35],[sx*1.08,1.45,1.45],
        [[0,0],[0,1],[2,1],[2,0]]);
    }
    // Headlights in recessed housings + amber corner markers
    for (const sx of [-0.92, 0.92]) {
      iron.box(sx, 1.28, -3.20, 0.62, 0.42, 0.14);
      lamp.box(sx, 1.28, -3.29, 0.46, 0.28, 0.10);
      lamp.box(sx * 1.42, 1.12, -3.08, 0.16, 0.15, 0.10);
    }
    // Prominent rear tail-light cluster: wide red bar, twin caged lamps,
    // high-mounted centre brake strip and white reverse lamps.
    iron.box(0, 1.36, 2.84, 2.75, 0.52, 0.14);
    tail.box(-0.96, 1.36, 2.94, 0.62, 0.30, 0.12);
    tail.box(0.96, 1.36, 2.94, 0.62, 0.30, 0.12);
    tail.box(0, 1.36, 2.94, 0.72, 0.24, 0.12);
    brake.box(0, 1.36, 3.01, 2.48, 0.09, 0.06);       // full-width brake strip
    brake.box(0, 2.16, 2.88, 1.05, 0.14, 0.10);       // high-mounted stop lamp
    lamp.box(-1.26, 1.36, 2.94, 0.16, 0.22, 0.10);    // reversing lamps
    lamp.box(1.26, 1.36, 2.94, 0.16, 0.22, 0.10);
    for (const sx of [-0.96, 0.96]) {
      iron.box(sx, 1.36, 3.02, 0.06, 0.36, 0.06);     // protective light cages
      iron.box(sx, 1.54, 2.96, 0.68, 0.05, 0.06);
    }
    // Rear diffuser fins and tow shackles
    for (let k = -2; k <= 2; k++) iron.box(k * 0.46, 0.60, 2.92, 0.07, 0.42, 0.52);
    for (const sx of [-1.05, 1.05]) iron.tube([sx, 0.72, 2.85], [sx, 0.72, 3.28], 0.08, 0.08, 6);

    return {
      parts: [
        { mesh: body.build(gl), mat: 'rust' },
        { mesh: paint.build(gl), mat: 'paint' },
        { mesh: iron.build(gl), mat: 'iron' },
        { mesh: glass.build(gl), mat: 'glass' },
        { mesh: flag.build(gl), mat: 'flag', dynamic: 'flag' },
        { mesh: lamp.build(gl), mat: 'lamp' },
        { mesh: tail.build(gl), mat: 'tail' },
        { mesh: brake.build(gl), mat: 'brake', dynamic: 'brake' },
      ],
      wheel: buildWheel(gl),
      flame: buildFlameRibbon(gl, 'z'),
    };
  }

  MM.World = {
    MATERIALS, buildTerrain, buildWater, buildScenery, buildCheckpoints,
    buildCar, buildFlameRibbon, buildTrackMap,
  };
})(window.MM = window.MM || {});
