// Feature 1 foundation: deterministic procedural noise (hash, value, fBm, ridged, warp).
// Also defines the closed-loop circuit, road distance field and wind-carved dune height.
(function (MM) {
  'use strict';
  const M = MM.M;

  function hash2(x, y, seed = 0) {
    let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function value2(x, y, seed = 0) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = fade(xf), v = fade(yf);
    const a = hash2(xi, yi, seed);
    const b = hash2(xi + 1, yi, seed);
    const c = hash2(xi, yi + 1, seed);
    const d = hash2(xi + 1, yi + 1, seed);
    return lerp(lerp(a, b, u), lerp(c, d, u), v) * 2 - 1;
  }

  function fbm2(x, y, octaves = 5, seed = 0, lacunarity = 2.03, gain = 0.5) {
    let sum = 0, amp = 0.5, freq = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += value2(x * freq, y * freq, seed + i * 31) * amp;
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return sum / norm;
  }

  function ridged2(x, y, octaves = 4, seed = 0) {
    let sum = 0, amp = 0.5, freq = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(value2(x * freq, y * freq, seed + i * 73));
      sum += n * n * amp;
      norm += amp;
      freq *= 2.07;
      amp *= 0.5;
    }
    return sum / norm;
  }

  function warp2(x, y, strength = 1.2, seed = 0) {
    const wx = fbm2(x + 3.1, y - 1.7, 3, seed + 101);
    const wy = fbm2(x - 5.4, y + 2.9, 3, seed + 211);
    return [x + wx * strength, y + wy * strength];
  }

  // Tileable periodic value noise for seamless generated textures.
  function tileNoise(u, v, period, seed = 0) {
    const x = u * period, y = v * period;
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const sx = fade(xf), sy = fade(yf);
    const p = (n) => ((n % period) + period) % period;
    const a = hash2(p(xi), p(yi), seed);
    const b = hash2(p(xi + 1), p(yi), seed);
    const c = hash2(p(xi, yi + 1), seed);
    const d = hash2(p(xi + 1, yi + 1), seed);
    return lerp(lerp(a, b, sx), lerp(c, d, sx), sy) * 2 - 1;
  }

  function tileFbm(u, v, basePeriod = 4, octaves = 5, seed = 0) {
    let sum = 0, amp = 0.5, period = basePeriod, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += tileNoise(u, v, period, seed + i * 37) * amp;
      norm += amp;
      period *= 2;
      amp *= 0.5;
    }
    return sum / norm;
  }

  // World constants shared by terrain, water, physics and shaders.
  const WORLD = {
    size: 460,
    waterLevel: -2.35,
    basinX: 78,
    basinZ: -68,
    basinRadius: 62,
    roadHalfWidth: 6.8,
  };

  // ---------------------------------------------------------------------------
  // Closed-loop wasteland circuit. Catmull-Rom spline sampled into a lookup
  // table + a distance field grid so terrain carving, AI racers, gates and road
  // markings all follow exactly the same lap.
  // ---------------------------------------------------------------------------
  const CTRL = [
    [0, -172], [0, -126], [-16, -70], [-62, -24], [-98, 28], [-82, 96],
    [-26, 138], [46, 142], [112, 116], [146, 56], [138, -6], [148, -76],
    [118, -142], [58, -172],
  ];

  function catmull(p0, p1, p2, p3, t) {
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * ((2 * p1) + (-p0 + p2) * t
      + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
      + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  }

  const TRACK = { samples: [], length: 0, grid: null };

  (function initTrack() {
    const SUB = 22, n = CTRL.length;
    const raw = [];
    for (let i = 0; i < n; i++) {
      const p0 = CTRL[(i - 1 + n) % n], p1 = CTRL[i];
      const p2 = CTRL[(i + 1) % n], p3 = CTRL[(i + 2) % n];
      for (let j = 0; j < SUB; j++) {
        const t = j / SUB;
        raw.push([catmull(p0[0], p1[0], p2[0], p3[0], t),
                  catmull(p0[1], p1[1], p2[1], p3[1], t)]);
      }
    }
    const m = raw.length;
    let arc = 0;
    for (let i = 0; i < m; i++) {
      const a = raw[i], b = raw[(i + 1) % m];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz) || 1;
      TRACK.samples.push({ x: a[0], z: a[1], tx: dx / len, tz: dz / len, s: arc, seg: len });
      arc += len;
    }
    TRACK.length = arc;

    // Distance / signed lateral / arc-length field for fast terrain and shader queries.
    const G = 96, ext = WORLD.size * 0.5 + 24;
    const dist = new Float32Array(G * G), signed = new Float32Array(G * G), arcs = new Float32Array(G * G);
    for (let j = 0; j < G; j++) {
      const z = -ext + (j / (G - 1)) * 2 * ext;
      for (let i = 0; i < G; i++) {
        const x = -ext + (i / (G - 1)) * 2 * ext;
        let best = 1e9, bestSign = 0, bestArc = 0;
        for (let k = 0; k < m; k++) {
          const a = TRACK.samples[k], b = TRACK.samples[(k + 1) % m];
          const vx = b.x - a.x, vz = b.z - a.z;
          const l2 = vx * vx + vz * vz || 1;
          const t = M.clamp(((x - a.x) * vx + (z - a.z) * vz) / l2, 0, 1);
          const px = a.x + vx * t, pz = a.z + vz * t;
          const d2 = (x - px) ** 2 + (z - pz) ** 2;
          if (d2 < best) {
            best = d2;
            const tx = vx / Math.sqrt(l2), tz = vz / Math.sqrt(l2);
            bestSign = (x - px) * (-tz) + (z - pz) * tx;
            bestArc = a.s + Math.sqrt(l2) * t;
          }
        }
        const o = j * G + i;
        dist[o] = Math.sqrt(best); signed[o] = bestSign; arcs[o] = bestArc;
      }
    }
    TRACK.grid = { G, ext, dist, signed, arcs };
  })();

  function trackInfo(x, z) {
    const g = TRACK.grid, G = g.G;
    const fx = M.clamp((x + g.ext) / (2 * g.ext) * (G - 1), 0, G - 1.0001);
    const fz = M.clamp((z + g.ext) / (2 * g.ext) * (G - 1), 0, G - 1.0001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const o = j * G + i;
    const bl = (arr) => lerp(lerp(arr[o], arr[o + 1], u), lerp(arr[o + G], arr[o + G + 1], u), v);
    // Unwrap arc-length across the 0/L seam before bilinear interpolation so
    // elevation harmonics stay continuous at the start/finish line.
    const L = TRACK.length;
    const arcAt = (idx) => {
      let d = g.arcs[idx] - g.arcs[o];
      if (d > L * 0.5) d -= L;
      else if (d < -L * 0.5) d += L;
      return g.arcs[o] + d;
    };
    const arc = ((lerp(lerp(arcAt(o), arcAt(o + 1), u), lerp(arcAt(o + G), arcAt(o + G + 1), u), v) % L) + L) % L;
    return { dist: bl(g.dist), signed: bl(g.signed), arc };
  }

  function trackPoint(s) {
    const L = TRACK.length, S = TRACK.samples;
    s = ((s % L) + L) % L;
    let lo = 0, hi = S.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (S[mid].s <= s) lo = mid; else hi = mid - 1;
    }
    const a = S[lo], b = S[(lo + 1) % S.length];
    const t = M.clamp((s - a.s) / (a.seg || 1), 0, 1);
    const tx = lerp(a.tx, b.tx, t), tz = lerp(a.tz, b.tz, t);
    const tl = Math.hypot(tx, tz) || 1;
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), tx: tx / tl, tz: tz / tl, s };
  }

  // Procedural height field: long wind-carved linear dunes, rocky ridges, a
  // compacted closed-loop circuit through the wasteland and a flooded salt basin.
  function terrainHeight(x, z) {
    // Rotate into wind coordinates so dunes form coherent long sinuous ridges.
    const ca = 0.866, sa = 0.5;
    const wx = x * ca + z * sa, wz = -x * sa + z * ca;
    const warp = fbm2(wx * 0.0045, wz * 0.0045, 3, 7) * 7.5;
    const phase = (wz + warp) * 0.052 + fbm2(x * 0.009, z * 0.009, 2, 13) * 1.1;
    const d = Math.sin(phase);
    // Asymmetric dune cross-section: long windward slope, sharp leeward drop.
    let h = fbm2(wx * 0.0035, wz * 0.0035, 4, 11) * 5.0;
    h += (d * 0.5 + 0.5) * 2.2 + Math.pow(Math.max(d, 0.0), 2.6) * 6.4;
    h += ridged2(x * 0.012 + 4.2, z * 0.012 - 2.1, 3, 29) * 2.6;
    // Fine aeolian corrugations aligned with the dune crests.
    h += Math.sin((wz + warp * 0.35) * 0.72 + fbm2(x * 0.03, z * 0.03, 2, 5) * 2.4) * 0.16;

    // Flooded salt flat / oasis basin where planar reflection + caustics live.
    const bd = Math.hypot(x - WORLD.basinX, z - WORLD.basinZ);
    const basin = 1 - M.smoothstep(WORLD.basinRadius * 0.42, WORLD.basinRadius * 1.18, bd);
    h = lerp(h, WORLD.waterLevel - 3.4 + fbm2(x * 0.05, z * 0.05, 3, 91) * 0.55, basin);

    // Closed-loop compacted highway: flatten dunes into a drivable graded road
    // with a subtle crown and raised gravel shoulders.
    const info = trackInfo(x, z);
    const road = 1 - M.smoothstep(WORLD.roadHalfWidth, WORLD.roadHalfWidth + 10.5, info.dist);
    if (road > 0.001) {
      // Periodic harmonics of the closed loop so the grade changes continuously
      // (steep climbs, plunging descents and sharp dune-crest ramps) while
      // meeting seamlessly back at the start line.
      const u = (info.arc / TRACK.length) * Math.PI * 2;
      const hills = Math.sin(u * 3 + 0.35) * 4.6
        + Math.sin(u * 5 - 1.15) * 2.9
        + Math.sin(u * 8 + 2.1) * 1.35
        + Math.pow(Math.max(0, Math.sin(u * 4 + 0.6)), 3) * 3.4;
      const roadH = hills + fbm2(x * 0.009, z * 0.009, 2, 131) * 0.85 + 0.45;
      const crown = (1 - M.smoothstep(0, WORLD.roadHalfWidth, info.dist)) * 0.28;
      const ruts = Math.exp(-(((Math.abs(info.signed) - 2.5) / 0.65) ** 2)) * -0.10;
      h = lerp(h, roadH + crown + ruts, road * 0.95);
      const berm = M.smoothstep(WORLD.roadHalfWidth - 0.4, WORLD.roadHalfWidth + 1.8, info.dist)
        * (1 - M.smoothstep(WORLD.roadHalfWidth + 1.8, WORLD.roadHalfWidth + 4.5, info.dist));
      h += berm * 0.32;
    }

    // Rise at the edges so the arena has natural walls.
    const edge = Math.max(Math.abs(x), Math.abs(z)) / (WORLD.size * 0.5);
    h += M.smoothstep(0.74, 1.0, edge) * 24;
    return h;
  }

  function terrainNormal(x, z, eps = 0.6) {
    const hL = terrainHeight(x - eps, z), hR = terrainHeight(x + eps, z);
    const hD = terrainHeight(x, z - eps), hU = terrainHeight(x, z + eps);
    return MM.M.vec3.norm([hL - hR, 2 * eps, hD - hU]);
  }

  MM.Noise = {
    hash2, value2, fbm2, ridged2, warp2, tileNoise, tileFbm,
    terrainHeight, terrainNormal, WORLD, TRACK, trackInfo, trackPoint,
  };
})(window.MM = window.MM || {});
