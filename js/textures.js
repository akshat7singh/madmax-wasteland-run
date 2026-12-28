// Features 1-4: high-detail procedural PBR texture baking (albedo, tangent-space normal,
// roughness and cavity ambient occlusion) — zero external image assets.
(function (MM) {
  'use strict';

  const N = MM.Noise;
  const SIZE = 256;

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function mix(a, b, t) { return a + (b - a) * t; }
  function smooth(a, b, x) { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }

  const MATERIALS = {
    sand: {
      seed: 3, normalStrength: 5.6,
      height(u, v) {
        const w = N.tileFbm(u, v, 3, 3, 7) * 0.045;
        // Asymmetric aeolian ripples: gentle windward face, steep leeward slip face.
        const p1 = v * 26 + u * 1.0 + w * 9 + N.tileFbm(u, v, 4, 2, 19) * 0.28;
        const s1 = p1 - Math.floor(p1);
        const r1 = Math.pow(s1 < 0.74 ? s1 / 0.74 : 1 - (s1 - 0.74) / 0.26, 1.45);
        const p2 = v * 58 + u * 3 + w * 6;
        const s2 = p2 - Math.floor(p2);
        const r2 = Math.pow(s2 < 0.78 ? s2 / 0.78 : 1 - (s2 - 0.78) / 0.22, 1.7);
        const grain = N.tileNoise(u, v, 96, 19) * 0.075 + N.tileNoise(u, v, 48, 31) * 0.045;
        const pebble = Math.pow(Math.max(0, N.tileNoise(u, v, 24, 53)), 9) * 0.55;
        return r1 * 0.44 + r2 * 0.14 + N.tileFbm(u, v, 4, 4, 3) * 0.20 + grain + pebble;
      },
      color(h, u, v) {
        const m = N.tileFbm(u, v, 3, 4, 13) * 0.5 + 0.5;
        const streak = (N.tileNoise(u, v, 8, 29) * 0.55 + N.tileNoise(u, v, 16, 43) * 0.30
          + N.tileFbm(u, v, 4, 3, 29) * 0.15) * 0.5 + 0.5;
        const iron = smooth(0.64, 0.90, m) * 0.13;
        const speck = N.tileNoise(u, v, 96, 41) * 0.06;
        // Ripple troughs are slightly darker from self-shadowing and coarse grains.
        const shade = 0.68 + 0.40 * smooth(0.18, 0.82, h);
        return [
          mix(0.34, 0.80, h) * mix(0.80, 1.15, m * 0.6 + streak * 0.4) * shade + iron + speck,
          mix(0.20, 0.51, h) * mix(0.82, 1.10, m * 0.6 + streak * 0.4) * shade + iron * 0.28 + speck * 0.8,
          mix(0.10, 0.29, h) * mix(0.85, 1.07, m * 0.6 + streak * 0.4) * shade + speck * 0.5,
        ];
      },
      rough(h, u, v) {
        const glint = Math.pow(Math.max(0, N.tileNoise(u, v, 96, 77)), 11) * 0.45;
        return clamp01(0.74 + 0.18 * (1 - h) + N.tileNoise(u, v, 32, 12) * 0.04 - glint);
      },
    },
    rock: {
      seed: 17, normalStrength: 5.4,
      height(u, v) {
        const warp = N.tileFbm(u, v, 3, 3, 27) * 0.12;
        const strata = Math.sin((v * 9 + warp * 6) * Math.PI * 2) * 0.5 + 0.5;
        const crack = Math.pow(1 - Math.abs(N.tileFbm(u, v, 5, 4, 17)), 5);
        return strata * 0.28 + crack * 0.52 + N.tileFbm(u, v, 8, 5, 23) * 0.32 + N.tileNoise(u, v, 48, 31) * 0.08;
      },
      color(h, u, v) {
        const strata = Math.sin((v * 9 + N.tileFbm(u, v, 3, 3, 27) * 0.7) * Math.PI * 2) * 0.5 + 0.5;
        const iron = smooth(0.35, 0.8, N.tileFbm(u, v, 4, 3, 51) * 0.5 + 0.5);
        return [
          mix(0.15, 0.44, h) * mix(0.78, 1.18, strata) + iron * 0.14,
          mix(0.11, 0.32, h) * mix(0.80, 1.12, strata) + iron * 0.04,
          mix(0.09, 0.24, h) * mix(0.85, 1.08, strata),
        ];
      },
      rough(h) { return 0.94 - h * 0.22; },
    },
    rust: {
      seed: 31, normalStrength: 5.2,
      height(u, v) {
        const pit = N.tileFbm(u, v, 10, 5, 31);
        const flake = Math.pow(N.ridged2(u * 12, v * 12, 3, 61), 2) * 0.42;
        const drip = Math.sin(u * 70 + N.tileFbm(u, v * 0.25, 5, 3, 44) * 5) * 0.05;
        return pit * 0.55 + flake + drip;
      },
      color(h, u, v) {
        const bloom = smooth(-0.2, 0.45, N.tileFbm(u, v, 4, 4, 71));
        const drip = clamp01(N.tileFbm(u * 1.4, v * 0.28, 7, 3, 73) * 0.5 + 0.5);
        const bare = smooth(0.78, 0.95, h) * 0.4;
        return [
          mix(0.16, 0.62, bloom) * mix(0.65, 1.1, drip) * (1 - bare) + bare * 0.24,
          mix(0.06, 0.24, bloom) * mix(0.7, 1.05, drip) * (1 - bare) + bare * 0.22,
          mix(0.03, 0.11, bloom) * (1 - bare) + bare * 0.20,
        ];
      },
      rough(h, u, v) { return clamp01(0.95 - h * 0.45 + N.tileNoise(u, v, 20, 12) * 0.05); },
    },
    paint: {
      seed: 41, normalStrength: 3.2,
      height(u, v) {
        const chip = smooth(0.1, 0.5, N.tileFbm(u, v, 7, 4, 41));
        const seam = Math.pow(1 - Math.abs(Math.sin(v * 12 * Math.PI)), 20) * 0.25;
        return chip * 0.35 + seam + N.tileFbm(u, v, 12, 4, 43) * 0.2;
      },
      color(h, u, v) {
        const chip = smooth(0.15, 0.48, N.tileFbm(u, v, 7, 4, 41));
        const stripe = smooth(0.42, 0.5, Math.abs(u - 0.5)) * 0.22;
        const wear = smooth(0.55, 0.9, N.tileFbm(u, v, 5, 4, 47) * 0.5 + 0.5);
        return [
          mix(0.62, 0.22, chip) + stripe * 0.28 + wear * 0.06,
          mix(0.28, 0.10, chip) + stripe * 0.12,
          mix(0.08, 0.05, chip),
        ];
      },
      rough(h, u, v) { return 0.36 + smooth(0.15, 0.48, N.tileFbm(u, v, 7, 4, 41)) * 0.48 + h * 0.08; },
    },
    iron: {
      seed: 47, normalStrength: 2.6,
      height(u, v) {
        const scratch = Math.sin(v * 120 + N.tileNoise(u, v, 8, 47) * 5) * 0.06;
        const weld = Math.pow(1 - Math.abs(Math.sin(u * 6 * Math.PI)), 24) * 0.22;
        return N.tileFbm(u, v, 8, 4, 47) * 0.35 + scratch + weld;
      },
      color(h, u, v) {
        const oil = smooth(-0.2, 0.4, N.tileFbm(u, v, 4, 3, 83));
        const g = mix(0.14, 0.40, h) * mix(0.55, 1.0, oil);
        return [g * 1.04, g * 0.99, g * 0.94];
      },
      rough(h, u, v) { return 0.22 + (1 - h) * 0.38 + N.tileNoise(u, v, 16, 91) * 0.07; },
    },
    rubber: {
      seed: 59, normalStrength: 3.6,
      height(u, v) {
        const tread = ((Math.floor(u * 14) + Math.floor(v * 7)) % 2 ? 0.30 : -0.16);
        const lug = Math.sin(v * 56) * 0.06;
        return tread + lug + N.tileNoise(u, v, 40, 59) * 0.10;
      },
      color(h, u, v) {
        const dust = smooth(0.1, 0.6, N.tileFbm(u, v, 6, 3, 61) * 0.5 + 0.5) * 0.08;
        return [mix(0.04, 0.10, h) + dust, mix(0.04, 0.09, h) + dust * 0.75, mix(0.04, 0.08, h) + dust * 0.5];
      },
      rough(h) { return 0.96 - h * 0.12; },
    },
    cloth: {
      seed: 67, normalStrength: 2.4,
      height(u, v) {
        const weave = Math.sin(u * 140 * Math.PI) * Math.sin(v * 140 * Math.PI) * 0.16;
        return weave + N.tileFbm(u, v, 6, 4, 67) * 0.4 + Math.sin(v * 18 + N.tileNoise(u, v, 8, 9) * 4) * 0.08;
      },
      color(h, u, v) {
        const stain = smooth(-0.2, 0.4, N.tileFbm(u, v, 4, 4, 73));
        return [mix(0.28, 0.74, stain) * mix(0.7, 1.08, h), mix(0.18, 0.50, stain), mix(0.10, 0.27, stain)];
      },
      rough() { return 0.94; },
    },
    flag: {
      seed: 83, normalStrength: 2.2,
      height(u, v) {
        const weave = Math.sin(u * 120 * Math.PI) * Math.sin(v * 120 * Math.PI) * 0.12;
        const fray = smooth(0.78, 1.0, u) * N.tileNoise(u, v, 28, 83) * 0.35;
        return weave + N.tileFbm(u, v, 7, 3, 83) * 0.30 + fray;
      },
      color(h, u, v) {
        const wear = N.tileFbm(u, v, 5, 4, 87) * 0.5 + 0.5;
        // Dark blood-red field with diagonal black war bands.
        const band = Math.abs(((u * 2.4 + v * 1.2) % 1) - 0.5) < 0.16 ? 1 : 0;
        let c = band > 0.5
          ? [0.11 + wear * 0.08, 0.06 + wear * 0.05, 0.05 + wear * 0.04]
          : [0.58 + wear * 0.22, 0.14 + wear * 0.09, 0.08 + wear * 0.05];
        // Painted skull-and-crossbones emblem in the centre of the banner.
        const dx = (u - 0.44) * 1.0, dy = (v - 0.44) * 1.0;
        const skull = smooth(0.24, 0.20, Math.hypot(dx, dy));
        const jaw = smooth(0.14, 0.11, Math.hypot(dx, dy - 0.22));
        const eyeL = smooth(0.065, 0.045, Math.hypot(dx + 0.08, dy - 0.02));
        const eyeR = smooth(0.065, 0.045, Math.hypot(dx - 0.08, dy - 0.02));
        const nose = smooth(0.035, 0.020, Math.hypot(dx, dy - 0.10));
        const bone = clamp01(skull + jaw) * (1 - clamp01(eyeL + eyeR + nose));
        const cross1 = smooth(0.055, 0.035, Math.abs(dx - dy) * 0.7) * smooth(0.42, 0.36, Math.hypot(dx, dy));
        const cross2 = smooth(0.055, 0.035, Math.abs(dx + dy) * 0.7) * smooth(0.42, 0.36, Math.hypot(dx, dy));
        c = c.map((x) => mix(x, 0.86 * mix(0.85, 1.05, h), clamp01(bone + (cross1 + cross2) * 0.85)));
        return c;
      },
      rough(h) { return 0.92 - h * 0.10; },
    },
    // Distinct war-rig banners so each opponent is identifiable at a glance.
    flagScorpion: {
      seed: 109, normalStrength: 2.2,
      height(u, v) {
        return Math.sin(u * 110 * Math.PI) * Math.sin(v * 110 * Math.PI) * 0.10
          + N.tileFbm(u, v, 6, 3, 109) * 0.28 + smooth(0.78, 1.0, u) * N.tileNoise(u, v, 24, 109) * 0.35;
      },
      color(h, u, v) {
        const wear = N.tileFbm(u, v, 5, 4, 113) * 0.5 + 0.5;
        const stripe = ((u * 3.2 + v * 2.4) % 1) < 0.48 ? 1 : 0;
        let c = stripe
          ? [0.12 + wear * 0.07, 0.10 + wear * 0.05, 0.06 + wear * 0.03]
          : [0.86 + wear * 0.12, 0.52 + wear * 0.12, 0.10 + wear * 0.06];
        // Stinging curved tail + pincers silhouette in ochre-black.
        const dx = u - 0.48, dy = v - 0.48;
        const body = smooth(0.13, 0.10, Math.hypot(dx, dy * 0.65));
        const tail = smooth(0.06, 0.035, Math.abs(Math.hypot(dx - 0.14, dy + 0.18) - 0.20))
          * smooth(-0.05, 0.15, -dy);
        const clawL = smooth(0.07, 0.045, Math.hypot(dx + 0.24, dy - 0.20));
        const clawR = smooth(0.07, 0.045, Math.hypot(dx + 0.24, dy + 0.20));
        const mark = clamp01(body + tail + clawL + clawR);
        return c.map((x) => mix(x, 0.07 + wear * 0.06, mark));
      },
      rough(h) { return 0.92 - h * 0.10; },
    },
    flagVulture: {
      seed: 127, normalStrength: 2.2,
      height(u, v) {
        return Math.sin(u * 110 * Math.PI) * Math.sin(v * 110 * Math.PI) * 0.10
          + N.tileFbm(u, v, 6, 3, 127) * 0.28 + smooth(0.78, 1.0, u) * N.tileNoise(u, v, 24, 127) * 0.35;
      },
      color(h, u, v) {
        const wear = N.tileFbm(u, v, 5, 4, 131) * 0.5 + 0.5;
        const chev = Math.abs(Math.abs(v - 0.5) - u * 0.42 + 0.18);
        const wing = chev < 0.075 ? 1 : 0;
        let c = [0.72 + wear * 0.20, 0.66 + wear * 0.18, 0.54 + wear * 0.14];
        c = c.map((x, i) => mix(x, [0.10, 0.09, 0.09][i] + wear * 0.06, wing));
        // Rust-red carrion eye in the centre.
        const eye = smooth(0.14, 0.11, Math.hypot(u - 0.42, v - 0.5));
        const pupil = smooth(0.055, 0.035, Math.hypot(u - 0.42, v - 0.5));
        c = c.map((x, i) => mix(x, [0.68, 0.14, 0.07][i], eye));
        return c.map((x, i) => mix(x, 0.05, pupil));
      },
      rough(h) { return 0.92 - h * 0.10; },
    },
    flagRipper: {
      seed: 149, normalStrength: 2.2,
      height(u, v) {
        return Math.sin(u * 110 * Math.PI) * Math.sin(v * 110 * Math.PI) * 0.10
          + N.tileFbm(u, v, 6, 3, 149) * 0.28 + smooth(0.78, 1.0, u) * N.tileNoise(u, v, 24, 149) * 0.35;
      },
      color(h, u, v) {
        const wear = N.tileFbm(u, v, 5, 4, 151) * 0.5 + 0.5;
        const saw = (v * 7 + Math.sin(u * 9) * 0.14) % 1;
        const tooth = saw < 0.42 ? 1 : 0;
        const soil = ((v * 3.0) % 1) < 0.5 ? 1 : 0;
        let c = soil
          ? [0.12 + wear * 0.06, 0.15 + wear * 0.06, 0.10 + wear * 0.04]
          : [0.32 + wear * 0.16, 0.48 + wear * 0.16, 0.14 + wear * 0.08];
        return c.map((x, i) => mix(x, [0.80, 0.76, 0.60][i] * (0.85 + wear * 0.2), tooth * 0.85));
      },
      rough(h) { return 0.92 - h * 0.10; },
    },
    salt: {
      seed: 79, normalStrength: 2.8,
      height(u, v) {
        const cell = Math.pow(N.ridged2(u * 11, v * 11, 3, 79), 2);
        return cell * 0.65 + N.tileFbm(u, v, 8, 4, 89) * 0.28;
      },
      color(h, u, v) {
        const damp = smooth(0.2, 0.65, N.tileFbm(u, v, 3, 3, 97) * 0.5 + 0.5);
        return [mix(0.36, 0.82, h) * mix(0.72, 1, damp), mix(0.34, 0.78, h) * mix(0.72, 1, damp), mix(0.29, 0.70, h) * mix(0.74, 1, damp)];
      },
      rough(h, u, v) { return 0.45 + (1 - h) * 0.35; },
    },
    glass: {
      seed: 97, normalStrength: 0.9,
      height(u, v) {
        const cracks = Math.pow(N.ridged2(u * 8, v * 8, 3, 97), 9) * 0.4;
        return N.tileFbm(u, v, 6, 3, 97) * 0.12 + cracks;
      },
      color(h, u, v) {
        const grime = smooth(0.0, 0.5, N.tileFbm(u * 1.2, v * 0.4, 5, 3, 99));
        return [mix(0.32, 0.12, grime), mix(0.24, 0.09, grime), mix(0.15, 0.06, grime)];
      },
      rough(h, u, v) { return 0.06 + smooth(-0.1, 0.5, N.tileFbm(u * 1.2, v * 0.4, 5, 3, 99)) * 0.34; },
    },
    concrete: {
      seed: 113, normalStrength: 4.2,
      height(u, v) {
        const spall = smooth(0.15, 0.6, N.tileFbm(u, v, 6, 4, 113));
        const crack = Math.pow(1 - Math.abs(N.tileFbm(u, v, 5, 3, 117)), 7);
        return spall * 0.4 + crack * 0.5 + N.tileNoise(u, v, 64, 119) * 0.12;
      },
      color(h, u, v) {
        const g = mix(0.16, 0.45, h);
        return [g * 1.05, g * 0.96, g * 0.82];
      },
      rough(h) { return 0.92 - h * 0.1; },
    },
  };

  function makeTexture(gl, data, size) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT,
      Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return tex;
  }

  function bake(gl, def) {
    const S = SIZE;
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        h[y * S + x] = clamp01(def.height(x / S, y / S) * 0.5 + 0.5);
      }
    }
    const sample = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
    const blur = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let sum = 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) sum += sample(x + dx, y + dy);
      blur[y * S + x] = sum / 49;
    }
    const albedo = new Uint8Array(S * S * 4), normal = new Uint8Array(S * S * 4);
    const rough = new Uint8Array(S * S * 4), ao = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * def.normalStrength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * def.normalStrength;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const cavity = clamp01((blur[i] - h[i]) * 6.5);
      const occ = clamp01(1 - cavity * 0.95);
      const c = def.color(h[i], x / S, y / S);
      const r = clamp01(def.rough(h[i], x / S, y / S));
      albedo[i*4] = clamp01(c[0])*255; albedo[i*4+1] = clamp01(c[1])*255; albedo[i*4+2] = clamp01(c[2])*255; albedo[i*4+3] = 255;
      normal[i*4] = (-dx*inv*0.5+0.5)*255; normal[i*4+1] = (-dy*inv*0.5+0.5)*255; normal[i*4+2] = (inv*0.5+0.5)*255; normal[i*4+3] = 255;
      rough[i*4] = rough[i*4+1] = rough[i*4+2] = r*255; rough[i*4+3] = 255;
      ao[i*4] = ao[i*4+1] = ao[i*4+2] = occ*255; ao[i*4+3] = 255;
    }
    return {
      albedo: makeTexture(gl, albedo, S), normal: makeTexture(gl, normal, S),
      roughness: makeTexture(gl, rough, S), ao: makeTexture(gl, ao, S),
    };
  }

  function buildAll(gl) {
    const out = {};
    for (const key in MATERIALS) out[key] = bake(gl, MATERIALS[key]);
    return out;
  }

  MM.Textures = { buildAll, SIZE };
})(window.MM = window.MM || {});
