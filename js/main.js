// Boot, HUD and the 12-effect FX panel.
(function (MM) {
  'use strict';

  const FEATURE_LABELS = [
    ['noise', '01 · Procedural noise'],
    ['normalMap', '02 · Normal mapping'],
    ['roughnessMap', '03 · Roughness map'],
    ['ao', '04 · Ambient occlusion'],
    ['softShadows', '05 · Soft directional shadows'],
    ['sss', '06 · Subsurface scattering'],
    ['planarReflection', '07 · Planar water reflection'],
    ['caustics', '08 · Water caustics'],
    ['fresnelRim', '09 · Fresnel rim lights'],
    ['volumetricFog', '10 · Volumetric fog (occasional)'],
    ['bloom', '11 · Emissive bloom nitro'],
    ['aces', '12 · ACES filmic tone mapping'],
  ];

  window.addEventListener('DOMContentLoaded', () => {
    const canvas = document.getElementById('gl');
    const status = document.getElementById('status');
    const fxList = document.getElementById('fx-list');
    const intro = document.getElementById('intro');
    let engine;

    try {
      engine = new MM.Engine(canvas);
    } catch (err) {
      status.textContent = err.message;
      intro.classList.add('error');
      return;
    }
    window.madmax = engine; // handy for debugging in the console

    for (const [key, label] of FEATURE_LABELS) {
      const row = document.createElement('label');
      row.className = 'fx-row';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = engine.features[key];
      cb.addEventListener('change', () => { engine.features[key] = cb.checked; });
      const span = document.createElement('span');
      span.textContent = label;
      row.append(cb, span);
      fxList.appendChild(row);
    }

    const audio = new MM.AudioFX();
    engine.audio = audio;
    const unlockAudio = () => { audio.ensure(); audio.resume(); };
    // Try to start the thriller score during the aerial pre-roll; browsers that
    // block autoplay resume it on the first click/key.
    unlockAudio();
    window.addEventListener('pointerdown', unlockAudio, { once: false });
    window.addEventListener('keydown', unlockAudio, { once: false });

    const musicBtn = document.getElementById('music-btn');
    musicBtn.addEventListener('click', () => {
      unlockAudio();
      audio.setMusicEnabled(!audio.musicEnabled);
      musicBtn.textContent = audio.musicEnabled ? 'MUSIC: ON' : 'MUSIC: OFF';
    });

    const pauseBtn = document.getElementById('pause-btn');
    const setPaused = (p) => {
      engine.paused = p;
      pauseBtn.textContent = p ? 'RESUME (P)' : 'PAUSE (P)';
    };
    pauseBtn.addEventListener('click', () => setPaused(!engine.paused));
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyP') setPaused(!engine.paused);
      if (e.code === 'KeyR' && !e.repeat) { engine.restartRace(); setPaused(false); }
    });

    document.getElementById('storm-btn').addEventListener('click', () => engine.triggerStorm());
    document.getElementById('reset-btn').addEventListener('click', () => { engine.restartRace(); setPaused(false); });
    document.getElementById('fx-toggle').addEventListener('click', () => {
      document.getElementById('fx-panel').classList.toggle('collapsed');
    });
    const countdownEl = document.getElementById('countdown');
    const ignite = () => {
      unlockAudio();
      intro.classList.add('hidden');
      engine.startCountdown();
    };
    document.getElementById('drive-btn').addEventListener('click', ignite);
    window.addEventListener('keydown', (e) => {
      if (engine.cinematic && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        ignite();
      }
    });

    const speedEl = document.getElementById('speed');
    const nitroEl = document.getElementById('nitro-fill');
    const scoreEl = document.getElementById('score');
    const gateEl = document.getElementById('gate');
    const posEl = document.getElementById('race-pos');
    const weatherEl = document.getElementById('weather');
    const fpsEl = document.getElementById('fps');
    const stormBanner = document.getElementById('storm-banner');

    let last = performance.now(), acc = 0, fps = 60;
    function frame(now) {
      const raw = Math.max(0.001, (now - last) / 1000);
      const dt = Math.min(0.05, raw);
      last = now;
      fps += (1 / raw - fps) * 0.12;
      engine.render(dt);
      acc += dt;
      if (acc > 0.1) {
        acc = 0;
        const c = engine.carState;
        speedEl.textContent = Math.round(Math.abs(c.speed) * 3.6);
        nitroEl.style.width = Math.round(c.nitro * 100) + '%';
        scoreEl.textContent = String(c.score).padStart(5, '0');
        const total = engine.checkpoints.gates.length;
        gateEl.textContent = 'LAP ' + (c.laps + 1) + ' · GATE ' + (c.nextGate + 1) + '/' + total;
        const pos = engine.getRacePosition();
        posEl.textContent = 'POS ' + pos.place + '/' + pos.total;
        if (engine.countdownText) {
          countdownEl.textContent = engine.countdownText;
          countdownEl.className = 'countdown show' + (engine.countdownText === 'GO!' ? ' go' : '');
        } else if (countdownEl.className !== 'countdown') {
          countdownEl.className = 'countdown';
        }
        weatherEl.textContent = engine.storm > 0.45 ? 'DUST STORM' : c.inWater ? 'SALT FLAT' : (c.inBog ? 'SALT BOG' : 'CLEAR SKY');
        fpsEl.textContent = Math.round(fps) + ' FPS · ' + (engine.hdr ? 'HDR16F' : 'LDR8');
        stormBanner.classList.toggle('show', engine.storm > 0.45 && engine.features.volumetricFog);
      }
      requestAnimationFrame(frame);
    }
    status.textContent = 'WEBGL2 READY · ' + (engine.hdr ? 'RGBA16F HDR' : 'RGBA8 fallback');
    requestAnimationFrame(frame);
  });
})(window.MM = window.MM || {});
