// WebGL2 renderer + arcade driving game loop with all 12 toggleable effects.
(function (MM) {
  'use strict';

  const M = MM.M;
  const N = MM.Noise;
  const S = MM.Shaders;
  const W = MM.World;
  const WORLD = N.WORLD;

  function arcDelta(a, b, L) {
    let d = (a - b) % L;
    if (d > L * 0.5) d -= L;
    if (d < -L * 0.5) d += L;
    return d;
  }

  function compile(gl, type, src, name) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(name + ' shader: ' + gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  function program(gl, vsSrc, fsSrc, name) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vsSrc, name + ' VS'));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fsSrc, name + ' FS'));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(name + ' link: ' + gl.getProgramInfoLog(p));
    }
    const cache = {};
    p.u = (n) => (n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(p, n)));
    return p;
  }

  class Engine {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', {
        antialias: false, alpha: false, depth: true, powerPreference: 'high-performance',
      });
      if (!gl) throw new Error('WebGL2 is required. Use a recent Chrome, Edge or Firefox.');
      this.gl = gl;
      this.hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
      this.colorFormat = this.hdr ? gl.RGBA16F : gl.RGBA8;
      this.colorType = this.hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

      this.features = {
        noise: true, normalMap: true, roughnessMap: true, ao: true,
        softShadows: true, sss: true, planarReflection: true, caustics: true,
        fresnelRim: true, volumetricFog: true, bloom: true, aces: true,
      };

      this.time = 0;
      this.storm = 0;
      this.stormTimer = 26;
      this.stormActive = false;
      this.stormManual = 0;
      this.shake = 0;
      this.paused = false;
      this.keys = {};
      this.particles = [];
      // Opening cinematic: aerial sweep -> 1 (front 4 cars) -> 2 (top-down)
      // -> 3 (top-down into driver POV) -> GO! (race starts from POV).
      this.cinematic = true;
      this.cineHold = true;
      this.cineTime = 0;
      this.seqTime = 0;
      this.countdownText = '';
      this.goHold = 0;
      this.povBlend = 0;
      this.readyToDrive = false;
      this.initPrograms();
      this.textures = MM.Textures.buildAll(gl);
      this.terrain = W.buildTerrain(gl);
      this.trackMap = W.buildTrackMap(gl);
      this.water = W.buildWater(gl);
      this.scenery = W.buildScenery(gl);
      this.checkpoints = W.buildCheckpoints(gl);
      this.car = W.buildCar(gl);
      this.emptyVAO = gl.createVertexArray();
      this.initParticleBuffers();
      this.shadowSize = 1536;
      this.initFBOs();
      this.resetCar();
      this.resize();
      this.updateAerialCamera(0);
      this.bindInput();
    }

    initPrograms() {
      const gl = this.gl;
      this.prog = {
        pbr: program(gl, S.PBR_VS, S.PBR_FS, 'PBR'),
        shadow: program(gl, S.SHADOW_VS, S.SHADOW_FS, 'Shadow'),
        sky: program(gl, S.FULLSCREEN_VS, S.SKY_FS, 'Sky'),
        water: program(gl, S.WATER_VS, S.WATER_FS, 'Water'),
        fog: program(gl, S.FULLSCREEN_VS, S.FOG_FS, 'VolumetricFog'),
        bright: program(gl, S.FULLSCREEN_VS, S.BRIGHT_FS, 'BrightPass'),
        blur: program(gl, S.FULLSCREEN_VS, S.BLUR_FS, 'Blur'),
        composite: program(gl, S.FULLSCREEN_VS, S.COMPOSITE_FS, 'Composite'),
        particle: program(gl, S.PARTICLE_VS, S.PARTICLE_FS, 'Particles'),
        flame: program(gl, S.FLAME_VS, S.FLAME_FS, 'Flame'),
      };
      this.flameRibbon = W.buildFlameRibbon(gl, 'z');
      this.fireRibbon = W.buildFlameRibbon(gl, 'y');
    }

    initParticleBuffers() {
      const gl = this.gl;
      this.particleVAO = gl.createVertexArray();
      this.particleVBO = gl.createBuffer();
      gl.bindVertexArray(this.particleVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVBO);
      // per-vertex: center(3), corner(2), color(4), size(1) = 10 floats
      const stride = 40;
      const defs = [[0, 3, 0], [1, 2, 12], [2, 4, 20], [3, 1, 36]];
      for (const [loc, size, off] of defs) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off);
      }
      gl.bindVertexArray(null);
      this.particleData = new Float32Array(600 * 6 * 10);
    }

    depthTex(w, h) {
      const gl = this.gl, t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }

    colorTex(w, h) {
      const gl = this.gl, t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, this.colorFormat, w, h, 0, gl.RGBA, this.colorType, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }

    makeFBO(w, h, withDepth = false, depthTexture = true) {
      const gl = this.gl;
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      const color = this.colorTex(w, h);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
      let depth = null, depthIsTexture = depthTexture;
      if (withDepth) {
        if (depthTexture) {
          depth = this.depthTex(w, h);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
        } else {
          depthIsTexture = false;
          depth = gl.createRenderbuffer();
          gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
          gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
        }
      }
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE) console.warn('FBO incomplete:', status.toString(16));
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { fbo, color, depth, depthIsTexture, w, h };
    }

    initFBOs() {
      const gl = this.gl;
      this.shadow = { fbo: gl.createFramebuffer(), depth: this.depthTex(this.shadowSize, this.shadowSize) };
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadow.depth, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) console.warn('Shadow FBO incomplete');
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.scene = this.fog = this.refl = this.refract = this.bloomA = this.bloomB = null;
    }

    resize() {
      const gl = this.gl;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.35);
      const w = Math.max(2, Math.floor(this.canvas.clientWidth * dpr));
      const h = Math.max(2, Math.floor(this.canvas.clientHeight * dpr));
      if (this.canvas.width === w && this.canvas.height === h && this.scene) return;
      this.canvas.width = w; this.canvas.height = h;
      this.width = w; this.height = h;
      for (const f of [this.scene, this.fog, this.refl, this.refract, this.bloomA, this.bloomB]) {
        if (!f) continue;
        gl.deleteFramebuffer(f.fbo); gl.deleteTexture(f.color);
        if (f.depth) {
          if (f.depthIsTexture) gl.deleteTexture(f.depth);
          else gl.deleteRenderbuffer(f.depth);
        }
      }
      const rw = Math.max(2, Math.floor(w * 0.55)), rh = Math.max(2, Math.floor(h * 0.55));
      const hw = Math.max(2, w >> 1), hh = Math.max(2, h >> 1);
      this.scene = this.makeFBO(w, h, true, true);
      this.fog = this.makeFBO(Math.max(2, w >> 1), Math.max(2, h >> 1), false);
      this.refract = this.makeFBO(w, h, false);
      this.refl = this.makeFBO(rw, rh, true, false);
      this.bloomA = this.makeFBO(hw, hh, false);
      this.bloomB = this.makeFBO(hw, hh, false);
    }

    initOpponents() {
      // Compact staggered 2x2 grid around the player so all four cars frame
      // cleanly in the cinematic front and overhead shots.
      const specs = [
        { s: 12, lane: -3.2, speed: 21, tint: [0.52, 0.72, 0.46], name: 'WAR RIG · SCORPION', flagMat: 'flagScorpion' },
        { s: 12, lane: 3.2, speed: 18, tint: [0.92, 0.42, 0.22], name: 'WAR RIG · VULTURE', flagMat: 'flagVulture' },
        { s: -3, lane: 0.0, speed: 24, tint: [0.48, 0.48, 0.52], name: 'WAR RIG · RIPPER', flagMat: 'flagRipper' },
      ];
      const L = N.TRACK.length;
      const startArc = this.prevCarArc || 0;
      this.opponents = specs.map((o, i) => {
        const ss = ((o.s % L) + L) % L;
        return {
          ...o, s: ss, x: 0, y: -1e3, z: 0, prevX: 0, prevZ: 0, heading: 0, pitch: 0, roll: 0,
          avoid: 0, obsAvoid: 0, slow: 0, wheelSpin: 0, vy: 0, suspension: 0, airborne: false, boost: 0, braking: false,
          seed: i * 3.7 + 1.2,
          // Continuous signed distance from the player's starting position;
          // never wraps, so race rank stays monotonic over multiple laps.
          progress: arcDelta(ss, startArc, L),
        };
      });
      this.updateOpponents(0);
    }

    resetCar() {
      const x = 0, z = -166;
      const y = Math.max(N.terrainHeight(x, z), WORLD.waterLevel - 0.55) + 0.85;
      this.carState = {
        x, y, z, heading: Math.PI, speed: 0, nitro: 1, boost: 0,
        vy: 0, airborne: false, suspension: 0, pitch: 0, roll: 0,
        jumpCooldown: 0, braking: false,
        score: 0, nextGate: 0, laps: 0, wheelSpin: 0, steer: 0, inWater: false,
      };
      this.camEye = null; this.camTarget = null;
      this.particles.length = 0;
      this.prevCarArc = N.trackInfo(x, z).arc;
      this.carProgress = 0;
      this.initOpponents();
    }

    bindInput() {
      window.addEventListener('keydown', (e) => {
        const code = e.code;
        this.keys[code] = true;
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) e.preventDefault();
        if (code === 'KeyT') this.triggerStorm();
        if (code === 'KeyJ' || code === 'KeyE') this.jumpCar();
      });
      window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });
      window.addEventListener('blur', () => { this.keys = {}; });
      window.addEventListener('resize', () => this.resize());
    }

    // Reset the grid and replay the full opening cinematic + 1-2-3-GO! sequence.
    restartRace() {
      this.resetCar();
      this.paused = false;
      this.cinematic = true;
      this.cineHold = false;
      this.seqTime = 0;
      this.countdownText = '';
      this.goHold = 0;
      this.povBlend = 0;
      this.readyToDrive = false;
      this.keys = {};
      this.updateAerialCamera(this.cineTime);
      if (this.audio) { this.audio.ensure(); this.audio.resume(); }
    }

    // Called when the player dismisses the title card: play the full multi-shot
    // cinematic countdown from the aerial sweep through 1, 2, 3 to GO!
    startCountdown() {
      if (!this.cinematic) return;
      this.cineHold = false;
      this.seqTime = 0;
      this.countdownText = '';
      this.goHold = 0;
      this.povBlend = 0;
      this.readyToDrive = false;
      this.keys = {};
    }

    triggerStorm() { this.stormManual = 1; this.stormTimer = 0; this.stormActive = true; }

    jumpCar() {
      const c = this.carState;
      if (c.airborne || c.jumpCooldown > 0) return;
      c.vy = 10.5 + Math.min(Math.abs(c.speed), 40) * 0.14;
      c.airborne = true;
      c.jumpCooldown = 1.0;
      this.shake = Math.min(1, this.shake + 0.16);
    }

    spawnParticle(p) {
      if (this.particles.length >= 480) this.particles.shift();
      this.particles.push(p);
    }

    updateParticles(dt, c, fwd) {
      // Thin wind-borne dust wisps well away from the chase camera (the volumetric
      // FOG_FS pass handles storm haze; particles never smother the windshield).
      if (Math.random() < 0.10 + this.storm * 0.9) {
        const a = Math.random() * 6.283, d = 32 + Math.random() * 60;
        this.spawnParticle({
          x: c.x + Math.cos(a) * d, y: c.y + 0.5 + Math.random() * 3.5,
          z: c.z + Math.sin(a) * d,
          vx: 3.0 + Math.random() * 3 + this.storm * 5, vy: 0.1 + Math.random() * 0.3,
          vz: -0.8 + (Math.random() - 0.5) * 2.0,
          life: 3.0 + Math.random() * 2, max: 5.0,
          size: 2.2 + Math.random() * 2.8, grow: 0.5,
          color: [0.66, 0.45, 0.28, 0.022 + this.storm * 0.035],
        });
      }
      // Low, sparse wheel dust / water spray that stays below camera height and
      // fades out near the camera in PARTICLE_FS.
      const speed = Math.abs(c.speed);
      if (!c.airborne && speed > 5 && Math.random() < Math.min(0.65, speed / 45)) {
        const right = [Math.cos(c.heading), -Math.sin(c.heading)];
        const sx = (Math.random() < 0.5 ? -1 : 1) * 1.6;
        const px = c.x - fwd[0] * 2.4 + right[0] * sx;
        const pz = c.z - fwd[1] * 2.4 + right[1] * sx;
        if (c.inWater) {
          this.spawnParticle({
            x: px, y: WORLD.waterLevel + 0.25, z: pz,
            vx: -fwd[0] * 1.5 + (Math.random()-0.5)*3, vy: 2.8 + Math.random()*2.5,
            vz: -fwd[1] * 1.5 + (Math.random()-0.5)*3,
            life: 0.55, max: 0.55, size: 0.45 + Math.random()*0.4, grow: 1.1,
            color: [0.72, 0.84, 0.82, 0.34],
          });
        } else {
          this.spawnParticle({
            x: px, y: c.y - 0.35, z: pz,
            vx: right[0] * Math.sign(sx) * (1.5 + Math.random()*2) - fwd[0] * 0.8,
            vy: 0.25 + Math.random()*0.55,
            vz: right[1] * Math.sign(sx) * (1.5 + Math.random()*2) - fwd[1] * 0.8,
            life: 0.65, max: 0.65, size: 0.45 + Math.random()*0.35, grow: 0.7,
            color: [0.66, 0.48, 0.32, 0.11 + this.storm * 0.05],
          });
        }
      }
      // Hot nitro sparks streaming from the exhausts.
      if (c.boost > 0.25 && Math.random() < 0.7) {
        for (const sx of [-1.42, 1.42]) {
          const right = [Math.cos(c.heading), -Math.sin(c.heading)];
          this.spawnParticle({
            x: c.x - fwd[0] * 4.2 + right[0] * sx + (Math.random()-0.5)*0.3,
            y: c.y + 0.7 + (Math.random()-0.5)*0.3,
            z: c.z - fwd[1] * 4.2 + right[1] * sx + (Math.random()-0.5)*0.3,
            vx: -fwd[0] * 11 + (Math.random()-0.5)*2, vy: 0.3 + Math.random()*1.2,
            vz: -fwd[1] * 11 + (Math.random()-0.5)*2,
            life: 0.30, max: 0.30, size: 0.16 + Math.random()*0.16, grow: 0.2,
            color: [3.4, 1.3, 0.35, 0.85],
          });
        }
      }
      // Smoke and embers from nearby burning barrels.
      for (const f of this.scenery.fires) {
        if (Math.hypot(f.x - c.x, f.z - c.z) > 60) continue;
        if (Math.random() < 0.20) {
          this.spawnParticle({
            x: f.x + (Math.random()-0.5)*0.5, y: f.y, z: f.z + (Math.random()-0.5)*0.5,
            vx: (Math.random()-0.5)*0.5, vy: 1.6 + Math.random()*1.2, vz: (Math.random()-0.5)*0.5,
            life: 1.6, max: 1.6, size: 0.35 + Math.random()*0.35, grow: 1.4,
            color: Math.random() < 0.35 ? [2.6, 0.9, 0.2, 0.7] : [0.14, 0.10, 0.09, 0.14],
          });
        }
      }
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) { this.particles.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.size += p.grow * dt;
        p.vx *= Math.exp(-dt * 0.9); p.vz *= Math.exp(-dt * 0.9);
        p.vy *= Math.exp(-dt * 0.4);
      }
    }

    update(dt) {
      this.time += dt;
      // Feature 10: dust storms roll through occasionally (or on demand).
      if (this.stormManual > 0) this.stormManual = Math.max(0, this.stormManual - dt / 10);
      else if (this.stormActive) {
        this.stormTimer -= dt;
        if (this.stormTimer <= 0) { this.stormActive = false; this.stormTimer = 34 + Math.random() * 18; }
      } else {
        this.stormTimer -= dt;
        if (this.stormTimer <= 0) { this.stormActive = true; this.stormTimer = 11 + Math.random() * 5; }
      }
      const target = this.stormManual > 0 ? Math.min(1, this.stormManual * 1.6)
        : this.stormActive ? Math.min(1, this.stormTimer / 2.5) : 0;
      this.storm += (target - this.storm) * Math.min(1, dt * 1.2);

      const c = this.carState;
      const k = this.keys;
      if (this.paused) {
        if (this.audio) this.audio.update(dt, { speed: c.speed, throttle: 0, boost: 0, inWater: false, onSand: false, paused: true, phase: 'race' });
        return;
      }
      // Opening cinematic / countdown: grid is frozen, camera directs the shots.
      if (this.cinematic) {
        if (this.cineHold) {
          this.cineTime = (this.cineTime + dt) % 600;
          this.updateAerialCamera(this.cineTime);
          if (this.audio) this.audio.update(dt, { speed: 0, throttle: 0, boost: 0, inWater: false, onSand: false, phase: 'cinematic' });
        } else {
          this.cineTime += dt;
          this.seqTime += dt;
          this.updateCinematicSequence();
          if (this.cinematic && this.audio) this.audio.update(dt, { speed: 0, throttle: 0, boost: 0, inWater: false, onSand: false, phase: 'countdown' });
        }
        return;
      }
      if (this.goHold > 0) {
        this.goHold -= dt;
        if (this.goHold <= 0) this.countdownText = '';
      }
      this.povBlend = Math.max(0, this.povBlend - dt / 1.6);
      const throttle = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 0.8 : 0);
      const steer = (k.KeyA || k.ArrowLeft ? 1 : 0) - (k.KeyD || k.ArrowRight ? 1 : 0);
      const wantBoost = (k.ShiftLeft || k.ShiftRight || k.Space) && c.nitro > 0.02 && throttle >= 0;
      c.boost += ((wantBoost ? 1 : 0) - c.boost) * Math.min(1, dt * 6);
      c.nitro = M.clamp(c.nitro + (wantBoost ? -0.22 : 0.075) * dt, 0, 1);

      const maxSpeed = 38 + c.boost * 30;
      c.speed += throttle * (18 + c.boost * 26) * dt;
      c.speed *= Math.exp(-dt * (0.48 + Math.abs(c.speed) / 95));
      c.speed = M.clamp(c.speed, -14, maxSpeed);

      const fwd = [-Math.sin(c.heading), -Math.cos(c.heading)];
      const airGrip = c.airborne ? 0.35 : 1.0;
      c.steer += (steer - c.steer) * Math.min(1, dt * 8);
      const turn = c.steer * (1.25 + Math.min(Math.abs(c.speed), 40) * 0.018)
        * M.clamp(Math.abs(c.speed) / 7, 0, 1) * (c.speed < -0.3 ? -1 : 1) * airGrip;
      c.heading += turn * dt;
      c.x += fwd[0] * c.speed * dt;
      c.z += fwd[1] * c.speed * dt;
      c.wheelSpin += c.speed * dt * 1.3;
      c.braking = throttle < -0.1 && c.speed > 0.5;

      const lim = WORLD.size * 0.44;
      if (Math.abs(c.x) > lim) { c.x = Math.sign(c.x) * lim; c.speed *= 0.4; }
      if (Math.abs(c.z) > lim) { c.z = Math.sign(c.z) * lim; c.speed *= 0.4; }

      this.hitCooldown = Math.max(0, (this.hitCooldown || 0) - dt);
      for (const o of this.scenery.obstacles) {
        if (o.ramp) continue; // launchable ramp, not a wall
        if (c.y > o.y + 1.9) continue; // cleared the wreck by jumping over it
        const dx = c.x - o.x, dz = c.z - o.z;
        const minD = o.r + 2.1, d2 = dx * dx + dz * dz;
        if (d2 < minD * minD && d2 > 1e-5) {
          const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
          c.x = o.x + nx * minD; c.z = o.z + nz * minD;
          const tangent = fwd[0] * -nz + fwd[1] * nx;
          c.heading += (tangent >= 0 ? 1 : -1) * dt * 2.4;
          if (this.hitCooldown <= 0) {
            c.speed *= 0.72;
            this.shake = Math.min(1, this.shake + 0.35);
            this.hitCooldown = 0.25;
            if (this.audio) this.audio.bump(0.8);
          }
        }
      }

      // Gravity, suspension and dune-crest jumps: the car stays airborne until
      // vertical motion actually brings it back down to the ground.
      const grav = 26, dtS = Math.max(dt, 1e-4);
      const gh = Math.max(N.terrainHeight(c.x, c.z), WORLD.waterLevel - 0.7);
      c.inWater = gh < WORLD.waterLevel + 0.15 && !c.airborne;
      const bog = this.scenery.bog;
      c.inBog = !!(bog && !c.airborne && Math.hypot(c.x - bog.x, c.z - bog.z) < bog.r);
      if (c.inWater) { c.speed *= Math.exp(-dt * 2.4); c.nitro = Math.min(1, c.nitro + dt * 0.12); }
      if (c.inBog) { c.speed *= Math.exp(-dt * 1.6); }
      const groundRate = (gh - (c.groundY === undefined ? gh : c.groundY)) / dtS;
      c.groundY = gh;
      c.jumpCooldown = Math.max(0, c.jumpCooldown - dt);
      if (!c.airborne && (k.KeyJ || k.KeyE) && c.jumpCooldown <= 0) this.jumpCar();
      if (c.airborne) {
        c.vy -= grav * dt;
        c.y += c.vy * dt;
        if (c.y <= gh) {
          c.y = gh;
          if (c.vy < -3.5) {
            c.suspension = M.clamp(-c.vy / 14, 0, 1);
            this.shake = Math.min(1, this.shake + Math.min(0.45, -c.vy * 0.02));
            if (this.audio) this.audio.land(M.clamp(-c.vy / 10, 0.25, 1));
            for (let i = 0; i < 5; i++) {
              const a = Math.random() * 6.283;
              this.spawnParticle({
                x: c.x + Math.cos(a) * 1.4, y: c.y + 0.1, z: c.z + Math.sin(a) * 1.4,
                vx: Math.cos(a) * 3.2, vy: 0.4 + Math.random() * 0.6, vz: Math.sin(a) * 3.2,
                life: 0.7, max: 0.7, size: 0.55 + Math.random() * 0.35, grow: 0.9,
                color: [0.66, 0.48, 0.32, 0.14],
              });
            }
          }
          c.vy = 0;
          c.airborne = false;
        }
      } else {
        c.vy = M.clamp(groundRate, -18, 18);
        const freeY = c.y + c.vy * dt - 0.5 * grav * dt * dt;
        if (freeY > gh + 0.12 && Math.abs(c.speed) > 11) {
          c.y = freeY;
          c.vy -= grav * dt;
          c.airborne = true;
        } else {
          c.y = gh;
        }
      }
      c.suspension *= Math.exp(-dt * 7);

      const n = N.terrainNormal(c.x, c.z, 0.9);
      const f3 = [-Math.sin(c.heading), 0, -Math.cos(c.heading)];
      const r3 = [Math.cos(c.heading), 0, -Math.sin(c.heading)];
      const gp = M.clamp(-Math.asin(M.clamp(M.vec3.dot(n, f3), -0.8, 0.8)), -0.30, 0.30);
      const gr = M.clamp(Math.asin(M.clamp(M.vec3.dot(n, r3), -0.8, 0.8)), -0.30, 0.30);
      const tp = c.airborne ? M.clamp(-c.vy * 0.026 + throttle * 0.05, -0.38, 0.38) : gp - c.boost * 0.035;
      const tr = c.airborne ? -c.steer * 0.15 : gr + c.steer * Math.min(Math.abs(c.speed), 40) * 0.0018;
      c.pitch += (tp - c.pitch) * Math.min(1, dt * 6);
      c.roll += (tr - c.roll) * Math.min(1, dt * 6);

      // Accumulate signed arc-length delta so progress never jumps at the 0/L seam.
      const curArc = N.trackInfo(c.x, c.z).arc;
      this.carProgress += arcDelta(curArc, this.prevCarArc, N.TRACK.length);
      this.prevCarArc = curArc;

      this.updateOpponents(dt);

      const gate = this.checkpoints.gates[c.nextGate];
      const arcErr = Math.abs(arcDelta(N.trackInfo(c.x, c.z).arc, gate.s, N.TRACK.length));
      if (Math.hypot(c.x - gate.x, c.z - gate.z) < 11.5 && arcErr < 26 && !c.airborne) {
        c.nextGate = (c.nextGate + 1) % this.checkpoints.gates.length;
        if (c.nextGate === 0) c.laps++;
        c.score += 250;
        c.nitro = Math.min(1, c.nitro + 0.35);
      }
      this.shake = Math.max(0, this.shake - dt * 2.2);
      this.updateParticles(dt, c, fwd);
      if (this.audio) this.audio.update(dt, { speed: c.speed, throttle, boost: c.boost, inWater: c.inWater, onSand: !c.inWater && Math.abs(c.speed) > 6, phase: 'race' });

      this.updateChaseCamera(dt, fwd);
    }

    // Shot 1: high sweeping aerial pass over the whole circuit.
    aerialCameraTargets(t) {
      const ang = -2.35 + t * 0.42;
      const rad = 245 - 30 * Math.sin(t * 0.35);
      return {
        eye: [25 + Math.cos(ang) * rad, 138 - 18 * Math.sin(t * 0.45), -15 + Math.sin(ang) * rad],
        target: [25, 0, -15],
        fov: M.deg(55),
      };
    }

    // Shot 2 ("1"): low front 3/4 shot of all four cars on the start grid.
    frontGridCameraTargets() {
      const c = this.carState, L = N.TRACK.length;
      const arc = N.trackInfo(c.x, c.z).arc;
      const ahead = N.trackPoint((arc + 21) % L);
      const pack = N.trackPoint((arc + 4) % L);
      return {
        eye: [ahead.x - ahead.tz * 1.8, N.terrainHeight(ahead.x, ahead.z) + 4.6, ahead.z + ahead.tx * 1.8],
        target: [pack.x, N.terrainHeight(pack.x, pack.z) + 1.4, pack.z],
        fov: M.deg(56),
      };
    }

    // Shot 3 ("2"): directly above the four cars.
    topDownCameraTargets() {
      let x = this.carState.x, z = this.carState.z, y = this.carState.y;
      for (const o of this.opponents) { x += o.x; z += o.z; y += o.y; }
      const n = 1 + this.opponents.length;
      x /= n; y /= n; z /= n;
      return {
        eye: [x + 1.5, y + 31, z + 1.5],
        target: [x, y + 0.6, z],
        fov: M.deg(58),
      };
    }

    // Driver's point of view over the hood / bull bar.
    driverPOVTargets() {
      const m = this.carModel();
      return {
        eye: M.mat4.transformPoint(m, [0, 2.12, -1.18]),
        target: M.mat4.transformPoint(m, [0, 1.55, -24]),
        fov: M.deg(74),
      };
    }

    blendShot(a, b, raw) {
      const t = M.clamp(raw, 0, 1);
      const s = t * t * (3 - 2 * t);
      return {
        eye: [0, 1, 2].map((i) => M.lerp(a.eye[i], b.eye[i], s)),
        target: [0, 1, 2].map((i) => M.lerp(a.target[i], b.target[i], s)),
        fov: M.lerp(a.fov, b.fov, s),
      };
    }

    setShot(shot) {
      this.camEye = shot.eye;
      this.camTarget = shot.target;
      this.fov = shot.fov;
    }

    // Timeline: aerial sweep -> "1" front shot -> "2" top-down ->
    // "3" top-down merging into driver POV -> "GO!" (race starts from POV).
    updateAerialCamera(t) {
      this.setShot(this.aerialCameraTargets(t));
    }

    updateCinematicSequence() {
      const t = this.seqTime;
      let stage = '';
      let shot;
      if (t < 3.4) {
        shot = this.aerialCameraTargets(this.cineTime);
      } else if (t < 4.55) {
        stage = '1';
        shot = this.frontGridCameraTargets();
      } else if (t < 5.60) {
        stage = '2';
        shot = this.topDownCameraTargets();
      } else if (t < 6.75) {
        stage = '3';
        shot = this.blendShot(this.topDownCameraTargets(), this.driverPOVTargets(), (t - 5.60) / 1.15);
      } else {
        // GO! — hand off to the race at driver POV, then ease back to chase cam.
        this.cinematic = false;
        this.readyToDrive = true;
        this.countdownText = 'GO!';
        this.goHold = 0.95;
        this.povBlend = 1;
        this.setShot(this.driverPOVTargets());
        if (this.audio) this.audio.countdown('GO!');
        return;
      }
      if (stage !== this.countdownText) {
        this.countdownText = stage;
        if (stage && this.audio) this.audio.countdown(stage);
      }
      this.setShot(shot);
    }

    chaseCameraTargets(fwd) {
      const c = this.carState;
      const back = [-fwd[0], -fwd[1]];
      const shakeAmp = this.shake * 0.5 + c.boost * 0.08;
      const eyeX = c.x + back[0] * (11.5 + c.boost * 1.8) - fwd[1] * shakeAmp;
      const eyeZ = c.z + back[1] * (11.5 + c.boost * 1.8) + fwd[0] * shakeAmp;
      return {
        eye: [
          eyeX,
          Math.max(c.y + 5.0 + c.boost * 0.4, N.terrainHeight(eyeX, eyeZ) + 2.2, WORLD.waterLevel + 2.6),
          eyeZ,
        ],
        target: [c.x + fwd[0] * 7, c.y + 1.7, c.z + fwd[1] * 7],
        fov: M.deg(60 + c.boost * 11),
      };
    }

    updateChaseCamera(dt, fwd) {
      const desired = this.chaseCameraTargets(fwd);
      if (this.povBlend > 0) {
        const pov = this.driverPOVTargets();
        const from = this.blendShot(pov, desired, 1 - this.povBlend);
        const s = Math.min(1, dt * 8);
        for (let i = 0; i < 3; i++) {
          this.camEye[i] = M.lerp(this.camEye[i], from.eye[i], s);
          this.camTarget[i] = M.lerp(this.camTarget[i], from.target[i], s);
        }
        this.fov = from.fov;
        return;
      }
      if (!this.camEye) { this.camEye = desired.eye; this.camTarget = desired.target; }
      const s = Math.min(1, dt * 5.5);
      for (let i = 0; i < 3; i++) {
        this.camEye[i] = M.lerp(this.camEye[i], desired.eye[i], s);
        this.camTarget[i] = M.lerp(this.camTarget[i], desired.target[i], s);
      }
      this.fov = desired.fov;
    }

    updateOpponents(dt) {
      const c = this.carState, L = N.TRACK.length;
      const carArc = N.trackInfo(c.x, c.z).arc;
      const maxLane = WORLD.roadHalfWidth - 1.8;
      for (const o of this.opponents) {
        const rel = arcDelta(carArc, o.s, L);
        let spd = o.speed * (1 - (o.slow || 0) * 0.55);
        if (rel > 75) spd *= 1.30;
        else if (rel < -95) spd *= 0.74;
        o.s = (o.s + spd * dt + L) % L;
        o.progress += spd * dt;
        const p = N.trackPoint(o.s);

        // Lookahead steering around solid scenery so AI rigs dodge wrecks,
        // boulders, barrels and gantry legs instead of driving through them.
        o.obsAvoid = (o.obsAvoid || 0) * Math.exp(-dt * 1.8);
        const look = N.trackPoint((o.s + 14 + spd * 0.55) % L);
        for (const ob of this.scenery.obstacles) {
          if (ob.ramp) continue;
          const dLook = Math.hypot(look.x - ob.x, look.z - ob.z);
          if (dLook > ob.r + 7.5) continue;
          const obLat = (ob.x - look.x) * (-look.tz) + (ob.z - look.z) * look.tx;
          if (Math.abs(obLat) < ob.r + 3.4) {
            const away = obLat >= 0 ? -1 : 1;
            const urgency = 1 - dLook / (ob.r + 7.5);
            o.obsAvoid = M.clamp(o.obsAvoid + away * urgency * dt * 9,
              -(maxLane + 3.2), maxLane + 3.2);
          }
        }

        // Smooth, rate-limited lane avoidance — no instant sideways teleport
        // when the player pulls alongside.
        const dCar = Math.hypot(c.x - p.x, c.z - p.z);
        const near = dCar < 16 && Math.abs(rel) < 20;
        const pLat = N.trackInfo(c.x, c.z).signed;
        const avoidTarget = near ? (pLat >= 0 ? -1 : 1) * 3.3 : 0;
        o.avoid += (avoidTarget - o.avoid) * Math.min(1, dt * 2.6);
        const lane = M.clamp(o.lane + Math.sin(this.time * 0.55 + o.seed) * 0.55
          + o.avoid + o.obsAvoid, -(maxLane + 3.0), maxLane + 3.0);
        let x = p.x - p.tz * lane, z = p.z + p.tx * lane;

        // Solid obstacle collision: push the rig out and bleed speed so it
        // physically deflects around scenery rather than phasing through it.
        let push = 0;
        for (const ob of this.scenery.obstacles) {
          if (ob.ramp || o.y > ob.y + 1.9) continue;
          const odx = x - ob.x, odz = z - ob.z, minD = ob.r + 2.0;
          const od2 = odx * odx + odz * odz;
          if (od2 < minD * minD) {
            const od = Math.sqrt(od2) || 0.001;
            const nx = odx / od, nz = odz / od;
            const pen = minD - od;
            x = ob.x + nx * minD; z = ob.z + nz * minD;
            const side = nx * (-p.tz) + nz * p.tx;
            o.obsAvoid = M.clamp(o.obsAvoid + side * pen * 1.6,
              -(maxLane + 3.2), maxLane + 3.2);
            push = Math.max(push, M.clamp(pen / minD, 0.15, 1));
          }
        }
        if (push > 0) {
          o.s = (o.s - push * spd * dt * 1.6 + L) % L;
          o.slow = Math.max(o.slow || 0, push);
        }
        o.slow = (o.slow || 0) * Math.exp(-dt * 3.5);
        o.prevX = o.x; o.prevZ = o.z;
        o.x = x; o.z = z;
        const gh = Math.max(N.terrainHeight(x, z), WORLD.waterLevel - 0.7);
        o.vy -= 26 * dt;
        o.y += o.vy * dt;
        if (o.y <= gh) {
          if (o.vy < -4) o.suspension = M.clamp(-o.vy / 12, 0, 1);
          o.y = gh;
          o.vy = 0;
          o.airborne = false;
          const ah = N.trackPoint(o.s + spd * 0.20);
          const ga = Math.max(N.terrainHeight(ah.x - ah.tz * lane, ah.z + ah.tx * lane), WORLD.waterLevel - 0.7);
          if (ga < gh - 0.16 && spd > 16) o.vy = Math.min(7, (gh - ga) * 11);
        } else o.airborne = true;
        o.suspension = (Number.isFinite(o.suspension) ? o.suspension : 0) * Math.exp(-dt * 6);

        // Steer toward actual travel direction so lane changes yaw the chassis
        // naturally instead of sliding the body sideways.
        const trackHeading = Math.atan2(-p.tx, -p.tz);
        const mvx = x - o.prevX, mvz = z - o.prevZ;
        if (dt > 0 && mvx * mvx + mvz * mvz > 0.0025) {
          const moveHeading = Math.atan2(-mvx, -mvz);
          const diff = ((moveHeading - trackHeading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          o.heading = trackHeading + M.clamp(diff, -0.45, 0.45);
        } else o.heading = trackHeading;
        o.wheelSpin += spd * dt * 1.3;
        o.braking = near && dCar < 11 && Math.abs(rel) < 15;

        const n = N.terrainNormal(x, z, 1.0);
        const f = [-Math.sin(o.heading), 0, -Math.cos(o.heading)];
        const r = [Math.cos(o.heading), 0, -Math.sin(o.heading)];
        const gp = M.clamp(-Math.asin(M.clamp(M.vec3.dot(n, f), -0.8, 0.8)), -0.38, 0.38);
        const gr = M.clamp(Math.asin(M.clamp(M.vec3.dot(n, r), -0.8, 0.8)), -0.38, 0.38);
        o.pitch = o.airborne ? M.clamp(-o.vy * 0.028, -0.35, 0.35) : gp;
        o.roll = o.airborne ? 0 : gr;

        // Oriented-box separation in the opponent's local frame. Resolve the
        // shallowest overlap, slide along the contact plane, and only damp the
        // velocity component pushing into the rig so contact doesn't feel sticky.
        const dx = c.x - x, dz = c.z - z;
        if (Math.abs(c.y - o.y) < 2.0) {
          const along = dx * f[0] + dz * f[2];
          const side = dx * r[0] + dz * r[2];
          const penL = 6.9 - Math.abs(along), penW = 3.5 - Math.abs(side);
          if (penL > 0 && penW > 0) {
            if (penL < penW) {
              const sgn = along >= 0 ? 1 : -1;
              c.x += f[0] * sgn * (penL + 0.04);
              c.z += f[2] * sgn * (penL + 0.04);
              if (sgn < 0 && c.speed > spd * 0.65) c.speed = M.lerp(c.speed, spd * 0.92, 0.45);
              else c.speed *= 0.995;
              // nudge sideways off the bumper instead of sticking
              c.x += r[0] * M.clamp(side * 0.08, -0.25, 0.25);
              c.z += r[2] * M.clamp(side * 0.08, -0.25, 0.25);
            } else {
              const sgn = side >= 0 ? 1 : -1;
              c.x += r[0] * sgn * (penW + 0.04);
              c.z += r[2] * sgn * (penW + 0.04);
              o.avoid = M.clamp(o.avoid - sgn * Math.min(2.2, penW * 0.8), -maxLane, maxLane);
              // keep forward momentum, bleed only a little
              c.speed *= 0.996;
              c.heading += sgn * Math.min(0.25, penW * 0.04) * dt * 8;
            }
            if (this.hitCooldown <= 0) {
              this.shake = Math.min(1, this.shake + 0.14);
              this.hitCooldown = 0.35;
              this.audio && this.audio.bump(0.55);
            }
          }
        }
        o.model = M.mat4.mul(
          M.mat4.mul(M.mat4.translate(o.x, o.y + 0.14 - o.suspension * 0.14, o.z), M.mat4.rotateY(o.heading)),
          M.mat4.mul(M.mat4.rotateX(o.pitch), M.mat4.rotateZ(o.roll))
        );
      }
    }

    carModel() {
      const c = this.carState;
      return M.mat4.mul(
        M.mat4.mul(M.mat4.translate(c.x, c.y + 0.14 - c.suspension * 0.14, c.z), M.mat4.rotateY(c.heading)),
        M.mat4.mul(M.mat4.rotateX(c.pitch), M.mat4.rotateZ(c.roll))
      );
    }

    wheelModelsFor(carModel, wheelSpin, steer) {
      const models = [];
      for (const sz of [-2.0, 2.0]) for (const sx of [-1.55, 1.55]) {
        let m = M.mat4.mul(carModel, M.mat4.translate(sx, 0.78, sz));
        if (sz < 0) m = M.mat4.mul(m, M.mat4.rotateY(-steer * 0.45));
        m = M.mat4.mul(m, M.mat4.rotateX(-wheelSpin));
        models.push(m);
      }
      return models;
    }

    wheelModels(carModel) {
      return this.wheelModelsFor(carModel, this.carState.wheelSpin, this.carState.steer);
    }

    getRacePosition() {
      // Continuous, unwrapped progress for both player and opponents: rank can
      // never reset to 4/4 when crossing the start/finish seam.
      let place = 1;
      for (const o of this.opponents) {
        if (o.progress > this.carProgress + 1) place++;
      }
      return { place, total: this.opponents.length + 1, carProg: this.carProgress };
    }

    bindTex(unit, tex) {
      this.gl.activeTexture(this.gl.TEXTURE0 + unit);
      this.gl.bindTexture(this.gl.TEXTURE_2D, tex);
    }

    drawFullscreen() {
      this.gl.bindVertexArray(this.emptyVAO);
      this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
    }

    setupLights(p, carModel) {
      const gl = this.gl, c = this.carState;
      const pos = new Float32Array(16), col = new Float32Array(16);
      // Two nearest burning barrels
      const fires = this.scenery.fires.slice().sort((a, b) =>
        (a.x-c.x)**2 + (a.z-c.z)**2 - ((b.x-c.x)**2 + (b.z-c.z)**2)).slice(0, 2);
      for (let i = 0; i < 2; i++) {
        const f = fires[i];
        if (!f) continue;
        pos[i*4] = f.x; pos[i*4+1] = f.y; pos[i*4+2] = f.z; pos[i*4+3] = f.radius;
        col[i*4] = f.color[0]; col[i*4+1] = f.color[1]; col[i*4+2] = f.color[2];
        col[i*4+3] = f.intensity * (0.9 + 0.15 * Math.sin(this.time * 9 + f.seed));
      }
      // Nitro underglow point light
      const back = [Math.sin(c.heading), Math.cos(c.heading)];
      pos[8] = c.x + back[0] * 4; pos[9] = c.y + 1.5; pos[10] = c.z + back[1] * 4; pos[11] = 22;
      col[8] = 1.0; col[9] = 0.42; col[10] = 0.10; col[11] = c.boost * 7.0;
      // Nearest checkpoint beacon glow
      const gate = this.checkpoints.gates[c.nextGate];
      pos[12] = gate.x; pos[13] = gate.y + 9; pos[14] = gate.z; pos[15] = 26;
      col[12] = 1.0; col[13] = 0.48; col[14] = 0.14; col[15] = 3.0;
      gl.uniform4fv(p.u('uPointPos[0]'), pos);
      gl.uniform4fv(p.u('uPointCol[0]'), col);
      const fwd = [-Math.sin(c.heading), -Math.cos(c.heading)];
      gl.uniform3f(p.u('uSpotPos'), c.x + fwd[0] * 3.4, c.y + 1.4, c.z + fwd[1] * 3.4);
      gl.uniform3f(p.u('uSpotDir'), fwd[0], -0.12, fwd[1]);
      gl.uniform4f(p.u('uSpotCol'), 1.0, 0.88, 0.68, 6.5);
    }

    setPBRCommon(p, viewProj, lightVP, clipWater) {
      const gl = this.gl, f = this.features;
      const sun = this.sunDir;
      gl.useProgram(p);
      gl.uniformMatrix4fv(p.u('uViewProj'), false, viewProj);
      gl.uniformMatrix4fv(p.u('uLightVP'), false, lightVP);
      gl.uniform3fv(p.u('uCamPos'), this.camEye);
      gl.uniform3fv(p.u('uSunDir'), sun);
      gl.uniform3fv(p.u('uSunColor'), [2.35, 1.56, 0.96]);
      gl.uniform2f(p.u('uShadowTexel'), 1 / this.shadowSize, 1 / this.shadowSize);
      gl.uniform1f(p.u('uTime'), this.time);
      gl.uniform1f(p.u('uWaterLevel'), WORLD.waterLevel);
      gl.uniform1f(p.u('uStorm'), this.storm);
      gl.uniform1f(p.u('uShadowSoft'), 4.0 + this.storm * 1.6);
      gl.uniform1f(p.u('uUseNormal'), f.normalMap ? 1 : 0);
      gl.uniform1f(p.u('uUseRough'), f.roughnessMap ? 1 : 0);
      gl.uniform1f(p.u('uUseAO'), f.ao ? 1 : 0);
      gl.uniform1f(p.u('uUseShadow'), f.softShadows ? 1 : 0);
      gl.uniform1f(p.u('uUseSSS'), f.sss ? 1 : 0);
      gl.uniform1f(p.u('uUseRim'), f.fresnelRim ? 1 : 0);
      gl.uniform1f(p.u('uUseNoise'), f.noise ? 1 : 0);
      gl.uniform1f(p.u('uUseCaustics'), f.caustics ? 1 : 0);
      gl.uniform1f(p.u('uClipWater'), clipWater ? 1 : 0);
      this.bindTex(4, this.shadow.depth);
      gl.uniform1i(p.u('uShadowMap'), 4);
      const rock = this.textures.rock, salt = this.textures.salt;
      this.bindTex(5, rock.albedo); this.bindTex(6, rock.normal);
      this.bindTex(7, rock.roughness); this.bindTex(8, rock.ao);
      this.bindTex(9, salt.albedo); this.bindTex(10, salt.normal);
      this.bindTex(11, salt.roughness); this.bindTex(12, salt.ao);
      gl.uniform1i(p.u('uRockAlbedo'), 5); gl.uniform1i(p.u('uRockNormal'), 6);
      gl.uniform1i(p.u('uRockRough'), 7); gl.uniform1i(p.u('uRockAO'), 8);
      gl.uniform1i(p.u('uSaltAlbedo'), 9); gl.uniform1i(p.u('uSaltNormal'), 10);
      gl.uniform1i(p.u('uSaltRough'), 11); gl.uniform1i(p.u('uSaltAO'), 12);
      this.bindTex(13, this.trackMap);
      gl.uniform1i(p.u('uTrackMap'), 13);
      this.setupLights(p);
    }

    setPBRMaterial(p, key, override) {
      const gl = this.gl, m = W.MATERIALS[key], tx = this.textures[m.tex];
      this.bindTex(0, tx.albedo); this.bindTex(1, tx.normal);
      this.bindTex(2, tx.roughness); this.bindTex(3, tx.ao);
      gl.uniform1i(p.u('uAlbedo'), 0); gl.uniform1i(p.u('uNormalMap'), 1);
      gl.uniform1i(p.u('uRoughMap'), 2); gl.uniform1i(p.u('uAOMap'), 3);
      gl.uniform3fv(p.u('uTint'), override && override.tint ? override.tint : m.tint);
      gl.uniform1f(p.u('uUVScale'), m.uvScale);
      gl.uniform1f(p.u('uMetallic'), m.metallic);
      gl.uniform1f(p.u('uSSS'), m.sss);
      gl.uniform1f(p.u('uRim'), m.rim);
      gl.uniform1f(p.u('uWave'), override && override.wave ? override.wave : 0);
      gl.uniform1f(p.u('uIsTerrain'), key === 'sand' && override && override.terrain ? 1 : 0);
      gl.uniform1f(p.u('uDetailStrength'), m.detail);
      const em = override && override.emissive ? override.emissive : m.emissive;
      const scale = this.hdr ? 1 : 0.25;
      gl.uniform3f(p.u('uEmissive'), em[0] * scale, em[1] * scale, em[2] * scale);
    }

    drawPBRMesh(p, mesh, model, key, override) {
      if (!mesh) return;
      const gl = this.gl;
      gl.uniformMatrix4fv(p.u('uModel'), false, model);
      this.setPBRMaterial(p, key, override);
      gl.bindVertexArray(mesh.vao);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }

    drawCarParts(p, model, tint, braking, flagMat) {
      const wheels = this.wheelModelsFor(model, tint ? 0 : this.carState.wheelSpin, tint ? 0 : this.carState.steer);
      for (const wm of wheels) {
        this.drawPBRMesh(p, this.car.wheel.rubber, wm, 'rubber', tint ? { tint } : null);
        this.drawPBRMesh(p, this.car.wheel.iron, wm, 'iron', tint ? { tint } : null);
      }
      for (const part of this.car.parts) {
        let override = tint ? { tint } : null;
        let key = part.mat;
        if (part.dynamic === 'flag') {
          key = flagMat || 'flag';
          // Keep each war rig's banner colours unmixed by the body tint.
          override = { ...(override || {}), tint: [1, 1, 1], wave: 0.78 + this.storm * 0.35 };
        } else if (part.dynamic === 'brake') {
          const base = W.MATERIALS[part.mat].emissive;
          const m = braking ? 1.85 : 0.42;
          override = { ...(override || {}), emissive: [base[0]*m, base[1]*m, base[2]*m] };
        }
        this.drawPBRMesh(p, part.mesh, model, key, override);
      }
    }

    drawWorld(p, viewProj, lightVP, clipWater) {
      this.setPBRCommon(p, viewProj, lightVP, clipWater);
      this.drawPBRMesh(p, this.terrain, M.mat4.identity(), 'sand', { terrain: true });
      const sc = this.scenery.meshes;
      for (const key in sc) this.drawPBRMesh(p, sc[key], M.mat4.identity(), key);
      const cp = this.checkpoints.meshes;
      for (const key in cp) this.drawPBRMesh(p, cp[key], M.mat4.identity(), key);
      for (const o of this.opponents) this.drawCarParts(p, o.model, o.tint, o.braking, o.flagMat);
      this.drawCarParts(p, this.carModelMatrix, null, this.carState.braking);
    }

    // Turbulent HDR flames: blue/royal-blue nitro jets and warm oil-drum fires.
    drawFlames(viewProj) {
      const gl = this.gl, p = this.prog.flame, c = this.carState;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      gl.useProgram(p);
      gl.uniformMatrix4fv(p.u('uViewProj'), false, viewProj);
      gl.uniform1f(p.u('uTime'), this.time);
      const draw = (ribbon, model, hot, cool, boost, seed) => {
        gl.uniformMatrix4fv(p.u('uModel'), false, model);
        gl.uniform3fv(p.u('uHot'), hot);
        gl.uniform3fv(p.u('uCool'), cool);
        gl.uniform1f(p.u('uBoost'), boost);
        gl.uniform1f(p.u('uSeed'), seed);
        gl.uniform1f(p.u('uAxis'), ribbon.axis);
        gl.bindVertexArray(ribbon.vao);
        gl.drawArrays(gl.TRIANGLES, 0, ribbon.count);
      };
      if (c.boost > 0.02) {
        const flick = 0.82 + 0.28 * Math.sin(this.time * 37) + 0.12 * Math.sin(this.time * 63 + 0.7);
        const len = (2.4 + c.boost * 5.2) * flick;
        const wid = 0.95 + c.boost * 0.85;
        for (let i = 0; i < 2; i++) {
          const sx = i ? 1.42 : -1.42;
          const base = M.mat4.mul(this.carModelMatrix, M.mat4.translate(sx, 1.52, 3.96));
          // Blue + royal blue plasma plume: royal-blue body, bright blue core.
          const m = M.mat4.mul(base, M.mat4.mul(M.mat4.rotateX(0.06), M.mat4.scale(wid, wid, len)));
          draw(this.flameRibbon, m, [0.40, 0.85, 3.1], [0.06, 0.16, 1.65], c.boost, i * 5.7 + 1.3);
          // Secondary broken tongue for fragmented look.
          const m2 = M.mat4.mul(base, M.mat4.mul(M.mat4.rotateX(0.12), M.mat4.scale(wid * 0.75, wid * 0.75, len * 0.78)));
          draw(this.flameRibbon, m2, [0.28, 0.62, 2.7], [0.04, 0.10, 1.35], c.boost * 0.85, i * 5.7 + 9.4);
        }
      }
      for (const f of this.scenery.fires) {
        if (Math.hypot(f.x - c.x, f.z - c.z) > 190) continue;
        const flick = 0.84 + 0.22 * Math.sin(this.time * 13 + f.seed);
        const s = f.flame || 0.55;
        const m = M.mat4.mul(M.mat4.translate(f.x, f.y - 0.10, f.z),
          M.mat4.scale(s, s * 2.6 * flick, s));
        draw(this.fireRibbon, m, [2.6, 1.45, 0.22], [1.4, 0.34, 0.03], 0.78, f.seed);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    drawShadow(carModel, wheelModels) {
      const gl = this.gl, p = this.prog.shadow;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.fbo);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.useProgram(p);
      gl.uniformMatrix4fv(p.u('uLightVP'), false, this.lightVP);
      const draw = (mesh, model = M.mat4.identity()) => {
        if (!mesh) return;
        gl.uniformMatrix4fv(p.u('uModel'), false, model);
        gl.bindVertexArray(mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      };
      draw(this.terrain);
      for (const key in this.scenery.meshes) draw(this.scenery.meshes[key]);
      for (const key in this.checkpoints.meshes) draw(this.checkpoints.meshes[key]);
      for (const o of this.opponents) {
        for (const wm of this.wheelModelsFor(o.model, o.wheelSpin, 0)) {
          draw(this.car.wheel.rubber, wm); draw(this.car.wheel.iron, wm);
        }
        for (const part of this.car.parts) if (!part.dynamic) draw(part.mesh, o.model);
      }
      for (const wm of wheelModels) { draw(this.car.wheel.rubber, wm); draw(this.car.wheel.iron, wm); }
      for (const part of this.car.parts) if (part.dynamic !== 'flag') draw(part.mesh, carModel);
    }

    drawSky() {
      const gl = this.gl, p = this.prog.sky;
      gl.useProgram(p);
      gl.uniformMatrix4fv(p.u('uInvViewProj'), false, M.mat4.invert(this.viewProj));
      gl.uniform3fv(p.u('uCamPos'), this.camEye);
      gl.uniform3fv(p.u('uSunDir'), this.sunDir);
      gl.uniform3fv(p.u('uSunColor'), [2.35, 1.56, 0.96]);
      gl.uniform1f(p.u('uTime'), this.time);
      gl.uniform1f(p.u('uStorm'), this.storm);
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      this.drawFullscreen();
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
    }

    drawWater() {
      const gl = this.gl, p = this.prog.water, f = this.features;
      gl.useProgram(p);
      gl.uniformMatrix4fv(p.u('uViewProj'), false, this.viewProj);
      gl.uniformMatrix4fv(p.u('uReflVP'), false, this.reflVP);
      gl.uniform3fv(p.u('uCamPos'), this.camEye);
      gl.uniform3fv(p.u('uSunDir'), this.sunDir);
      gl.uniform3fv(p.u('uSunColor'), [2.35, 1.56, 0.96]);
      gl.uniform2f(p.u('uResolution'), this.width, this.height);
      gl.uniform1f(p.u('uTime'), this.time);
      gl.uniform1f(p.u('uWaterLevel'), WORLD.waterLevel);
      gl.uniform1f(p.u('uStorm'), this.storm);
      gl.uniform1f(p.u('uUseReflection'), f.planarReflection ? 1 : 0);
      gl.uniform1f(p.u('uUseCaustics'), f.caustics ? 1 : 0);
      gl.uniform1f(p.u('uUseNoise'), f.noise ? 1 : 0);
      this.bindTex(0, this.refl.color);
      this.bindTex(1, this.water.depthMap);
      this.bindTex(2, this.refract.color);
      gl.uniform1i(p.u('uReflection'), 0);
      gl.uniform1i(p.u('uDepthMap'), 1);
      gl.uniform1i(p.u('uRefraction'), 2);
      gl.bindVertexArray(this.water.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.water.count);
    }

    drawParticles() {
      const data = this.particleData;
      let n = 0;
      const corners = [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]];
      for (const p of this.particles) {
        const fade = Math.min(1, p.life / (p.max * 0.35));
        const a = p.color[3] * fade;
        for (const [cx, cy] of corners) {
          const o = n * 10;
          data[o] = p.x; data[o+1] = p.y; data[o+2] = p.z;
          data[o+3] = cx; data[o+4] = cy;
          data[o+5] = p.color[0]; data[o+6] = p.color[1]; data[o+7] = p.color[2]; data[o+8] = a;
          data[o+9] = p.size;
          n++;
        }
        if (n >= 600 * 6) break;
      }
      if (!n) return;
      const gl = this.gl, pr = this.prog.particle;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(pr);
      gl.uniformMatrix4fv(pr.u('uView'), false, this.view);
      gl.uniformMatrix4fv(pr.u('uProj'), false, this.proj);
      gl.uniform3fv(pr.u('uCamPos'), this.camEye);
      gl.uniform1f(pr.u('uTime'), this.time);
      gl.bindVertexArray(this.particleVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.particleVBO);
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * 10), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, n);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    drawFog() {
      const gl = this.gl, p = this.prog.fog;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fog.fbo);
      gl.viewport(0, 0, this.fog.w, this.fog.h);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(p);
      gl.uniformMatrix4fv(p.u('uInvViewProj'), false, M.mat4.invert(this.viewProj));
      gl.uniformMatrix4fv(p.u('uLightVP'), false, this.lightVP);
      gl.uniform3fv(p.u('uCamPos'), this.camEye);
      gl.uniform3fv(p.u('uSunDir'), this.sunDir);
      gl.uniform3fv(p.u('uSunColor'), [2.35, 1.56, 0.96]);
      gl.uniform1f(p.u('uTime'), this.time);
      gl.uniform1f(p.u('uStorm'), this.storm);
      gl.uniform1f(p.u('uWaterLevel'), WORLD.waterLevel);
      gl.uniform1f(p.u('uUseFog'), this.features.volumetricFog ? 1 : 0);
      this.bindTex(0, this.scene.depth);
      this.bindTex(1, this.shadow.depth);
      gl.uniform1i(p.u('uSceneDepth'), 0);
      gl.uniform1i(p.u('uShadowMap'), 1);
      this.drawFullscreen();
    }

    drawBloom() {
      const gl = this.gl;
      gl.disable(gl.DEPTH_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
      gl.viewport(0, 0, this.bloomA.w, this.bloomA.h);
      gl.useProgram(this.prog.bright);
      gl.uniform1f(this.prog.bright.u('uThreshold'), this.hdr ? 0.68 : 0.56);
      this.bindTex(0, this.scene.color);
      this.bindTex(1, this.fog.color);
      gl.uniform1i(this.prog.bright.u('uTex'), 0);
      gl.uniform1i(this.prog.bright.u('uFog'), 1);
      this.drawFullscreen();
      for (let i = 0; i < 3; i++) {
        const spread = 0.9 + i * 1.5;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB.fbo);
        gl.useProgram(this.prog.blur);
        gl.uniform2f(this.prog.blur.u('uDir'), spread / this.bloomA.w, 0);
        this.bindTex(0, this.bloomA.color);
        gl.uniform1i(this.prog.blur.u('uTex'), 0);
        this.drawFullscreen();
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
        gl.uniform2f(this.prog.blur.u('uDir'), 0, spread / this.bloomA.h);
        this.bindTex(0, this.bloomB.color);
        this.drawFullscreen();
      }
    }

    composite() {
      const gl = this.gl, p = this.prog.composite, f = this.features;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.width, this.height);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(p);
      this.bindTex(0, this.scene.color);
      this.bindTex(1, this.bloomA.color);
      this.bindTex(2, this.fog.color);
      gl.uniform1i(p.u('uScene'), 0);
      gl.uniform1i(p.u('uBloom'), 1);
      gl.uniform1i(p.u('uFog'), 2);
      gl.uniform1f(p.u('uExposure'), this.hdr ? 0.92 : 1.0);
      gl.uniform1f(p.u('uBloomStrength'), this.hdr ? 1.25 : 0.72);
      gl.uniform1f(p.u('uTime'), this.time);
      gl.uniform1f(p.u('uUseBloom'), f.bloom ? 1 : 0);
      gl.uniform1f(p.u('uUseACES'), f.aces ? 1 : 0);
      gl.uniform1f(p.u('uStorm'), this.storm);
      // Project sun direction to screen for the anamorphic streak
      const sunPoint = M.vec3.add(this.camEye, M.vec3.scale(this.sunDir, 100));
      const m = this.viewProj;
      const sw = m[3]*sunPoint[0] + m[7]*sunPoint[1] + m[11]*sunPoint[2] + m[15];
      const sx = (m[0]*sunPoint[0] + m[4]*sunPoint[1] + m[8]*sunPoint[2] + m[12]) / sw;
      const sy = (m[1]*sunPoint[0] + m[5]*sunPoint[1] + m[9]*sunPoint[2] + m[13]) / sw;
      gl.uniform2f(p.u('uSunScreen'), sx * 0.5 + 0.5, sy * 0.5 + 0.5);
      this.drawFullscreen();
    }

    render(dt) {
      this.resize();
      this.update(dt);
      const gl = this.gl;
      const aspect = this.width / this.height;
      this.near = 0.35; this.far = 680;
      this.proj = M.mat4.perspective(this.fov, aspect, this.near, this.far);
      this.view = M.mat4.lookAt(this.camEye, this.camTarget, [0, 1, 0]);
      this.viewProj = M.mat4.mul(this.proj, this.view);
      this.sunDir = M.vec3.norm([-0.68, 0.42, -0.60]);
      const carModel = this.carModel();
      this.carModelMatrix = carModel;
      const wheelModels = this.wheelModels(carModel);

      const center = [this.carState.x, this.carState.y, this.carState.z];
      const span = this.cinematic ? 220 : 68;
      const lightEye = M.vec3.add(center, M.vec3.scale(this.sunDir, this.cinematic ? 320 : 120));
      this.lightVP = M.mat4.mul(
        M.mat4.ortho(-span, span, -span, span, 1, this.cinematic ? 560 : 250),
        M.mat4.lookAt(lightEye, center, [0, 1, 0])
      );

      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);

      // 1. Soft directional shadow map
      this.drawShadow(carModel, wheelModels);

      // 2. Planar reflection mirrored across the water plane
      if (this.features.planarReflection) {
        this.reflVP = M.mat4.mul(this.proj, M.mat4.reflectY(this.view, WORLD.waterLevel));
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.refl.fbo);
        gl.viewport(0, 0, this.refl.w, this.refl.h);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        this.drawSky();
        this.drawWorld(this.prog.pbr, this.reflVP, this.lightVP, true);
        this.drawFlames(this.reflVP);
      } else {
        this.reflVP = this.viewProj;
      }

      // 3. Main HDR scene
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
      gl.viewport(0, 0, this.width, this.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      this.drawSky();
      this.drawWorld(this.prog.pbr, this.viewProj, this.lightVP, false);
      this.drawFlames(this.viewProj);
      // Copy pre-water scene color for real refraction through the water surface.
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.scene.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.refract.fbo);
      gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
      this.drawWater();
      this.drawParticles();

      // 4. Volumetric dust fog + light shafts
      this.drawFog();

      // 5. Emissive bloom
      if (this.features.bloom) this.drawBloom();

      // 6. ACES filmic composite
      this.composite();
    }
  }

  MM.Engine = Engine;
})(window.MM = window.MM || {});
