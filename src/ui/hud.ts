import type { BiomeZone } from '../world/terrain';

export interface HudSnapshot {
  biome: BiomeZone;
  timeText: string;
  phase: string;
  yaw: number;
  windAngle: number;
  windSpeed: number;
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  ammo: number;
  maxAmmo: number;
  reloading: boolean;
  score: number;
  kills: number;
  rangeMeters: number | null;
  scoped: boolean;
  binoculars: boolean;
  holdingBreath: boolean;
  nightVision: boolean;
  stealth: boolean;
  alertLevel: number; // 0..1 from isolated villagers
  villageDiscovered: boolean;
  statusMessage: string | null;
  isLocked: boolean;
}

export interface HudSystem {
  update: (snap: HudSnapshot) => void;
  showToast: (text: string, durationMs?: number) => void;
  showHitMarker: (isCrit: boolean) => void;
  onStartClick: (cb: () => void) => void;
  onTimeSlider: (cb: (hour: number) => void) => void;
}

export function createHudSystem(root: HTMLElement): HudSystem {
  root.innerHTML = `
    <!-- Sniper Scope Overlay -->
    <div id="scope-overlay" class="scope-overlay hidden">
      <div class="scope-ring">
        <div class="scope-line-h"></div>
        <div class="scope-line-v"></div>
        <div class="scope-ticks-v"></div>
        <div class="scope-ticks-h"></div>
        <div class="scope-center-dot"></div>
        <div class="scope-range" id="scope-range">--- m</div>
        <div class="scope-wind" id="scope-wind">WIND 0.0 m/s</div>
        <div class="scope-breath" id="scope-breath">HOLD SHIFT: STEADY</div>
      </div>
    </div>

    <!-- Binoculars Overlay -->
    <div id="bino-overlay" class="bino-overlay hidden">
      <div class="bino-range" id="bino-range">RANGE: --- m</div>
    </div>

    <!-- Night Vision Tint -->
    <div id="nv-overlay" class="nv-overlay hidden"></div>

    <!-- Crosshair (unscoped) -->
    <div id="crosshair" class="crosshair">
      <div class="ch-dot"></div>
    </div>

    <!-- Hit Marker -->
    <div id="hit-marker" class="hit-marker hidden">
      <span></span><span></span><span></span><span></span>
    </div>

    <!-- Top Left: Zone & Time -->
    <div class="hud-badge">
      <div class="hud-title">WORLD</div>
      <div class="hud-subtitle" id="hud-biome">Coral Shoreline</div>
      <div class="hud-meta"><span id="hud-clock">08:24</span> · <span id="hud-phase">Day</span></div>
    </div>

    <!-- Top Center: Compass & Alert -->
    <div class="compass-wrap">
      <div class="compass-bar">
        <span id="compass-heading">N 000°</span>
        <span class="compass-sep">|</span>
        <span id="hud-wind-top">WIND → 2.4 m/s</span>
      </div>
      <div id="alert-bar-wrap" class="alert-bar-wrap hidden">
        <div class="alert-label">ISLANDERS ALERT</div>
        <div class="alert-track"><div id="alert-fill" class="alert-fill"></div></div>
      </div>
    </div>

    <!-- Top Right: Score & Time Slider -->
    <div class="time-panel">
      <div class="time-panel-row">
        <span>Trophies</span>
        <span class="time-value" id="hud-kills">0</span>
      </div>
      <div class="time-panel-row">
        <span>Score</span>
        <span class="time-value" id="hud-score">0</span>
      </div>
      <div class="time-panel-row" style="margin-top:4px;">
        <span>Time</span>
        <span class="time-value" id="hud-time-right">08:24</span>
      </div>
      <input class="time-slider" id="time-slider" type="range" min="0" max="24" step="0.05" value="8.4" />
    </div>

    <!-- Center Toast Notification -->
    <div id="hud-toast" class="hud-toast hidden"></div>

    <!-- Bottom Left: Vitals & Stealth -->
    <div class="vitals-panel">
      <div class="vital-row">
        <span class="vital-label">HP</span>
        <div class="vital-track"><div id="hp-fill" class="vital-fill hp"></div></div>
      </div>
      <div class="vital-row">
        <span class="vital-label">STM</span>
        <div class="vital-track"><div id="stm-fill" class="vital-fill stm"></div></div>
      </div>
      <div class="stealth-badge" id="stealth-badge">STANDING</div>
    </div>

    <!-- Bottom Right: Ammo & Controls -->
    <div class="ammo-panel">
      <div class="ammo-count"><span id="ammo-cur">5</span><span class="ammo-max"> / <span id="ammo-max">5</span></span></div>
      <div class="ammo-label" id="ammo-label">7.62MM BOLT-ACTION</div>
      <div class="key-hints">
        <span>LMB Fire</span><span>RMB Scope</span><span>B Binoculars</span><span>N Night Vision</span><span>C Stealth</span><span>R Reload</span><span>F Campfire</span>
      </div>
    </div>

    <!-- Start / Pause Overlay -->
    <div id="start-overlay" class="start-overlay">
      <div class="start-card">
        <div class="start-eyebrow">ISOLATED ISLAND · OPEN WORLD</div>
        <h1 class="start-title">WORLD</h1>
        <p class="start-desc">
          Hunt across a vast living island with ballistic sniper physics, dynamic weather,
          and wild predators. Venture deep into the northern valley to discover people who
          have never seen the outside world.
        </p>
        <button id="start-btn" class="start-btn">ENTER ISLAND</button>
        <div class="start-keys">
          WASD Move · Shift Sprint / Steady · C Crouch · LMB Fire · RMB Scope · B Binoculars · N Night Vision · F Campfire · R Reload
        </div>
      </div>
    </div>
  `;

  const scopeOverlay = document.getElementById('scope-overlay')!;
  const binoOverlay = document.getElementById('bino-overlay')!;
  const nvOverlay = document.getElementById('nv-overlay')!;
  const crosshair = document.getElementById('crosshair')!;
  const hitMarker = document.getElementById('hit-marker')!;
  const biomeEl = document.getElementById('hud-biome')!;
  const clockEl = document.getElementById('hud-clock')!;
  const timeRightEl = document.getElementById('hud-time-right')!;
  const phaseEl = document.getElementById('hud-phase')!;
  const headingEl = document.getElementById('compass-heading')!;
  const windTopEl = document.getElementById('hud-wind-top')!;
  const scopeRangeEl = document.getElementById('scope-range')!;
  const scopeWindEl = document.getElementById('scope-wind')!;
  const scopeBreathEl = document.getElementById('scope-breath')!;
  const binoRangeEl = document.getElementById('bino-range')!;
  const killsEl = document.getElementById('hud-kills')!;
  const scoreEl = document.getElementById('hud-score')!;
  const hpFill = document.getElementById('hp-fill') as HTMLDivElement;
  const stmFill = document.getElementById('stm-fill') as HTMLDivElement;
  const stealthBadge = document.getElementById('stealth-badge')!;
  const ammoCur = document.getElementById('ammo-cur')!;
  const ammoMax = document.getElementById('ammo-max')!;
  const ammoLabel = document.getElementById('ammo-label')!;
  const alertWrap = document.getElementById('alert-bar-wrap')!;
  const alertFill = document.getElementById('alert-fill') as HTMLDivElement;
  const toastEl = document.getElementById('hud-toast')!;
  const startOverlay = document.getElementById('start-overlay')!;
  const startBtn = document.getElementById('start-btn')!;
  const timeSlider = document.getElementById('time-slider') as HTMLInputElement;

  let toastTimeout: number | undefined;
  let hitTimeout: number | undefined;

  const showToast = (text: string, durationMs = 3600) => {
    toastEl.textContent = text;
    toastEl.classList.remove('hidden');
    if (toastTimeout) window.clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => {
      toastEl.classList.add('hidden');
    }, durationMs);
  };

  const showHitMarker = (isCrit: boolean) => {
    hitMarker.classList.remove('hidden');
    hitMarker.classList.toggle('crit', isCrit);
    if (hitTimeout) window.clearTimeout(hitTimeout);
    hitTimeout = window.setTimeout(() => {
      hitMarker.classList.add('hidden');
    }, 220);
  };

  const onStartClick = (cb: () => void) => {
    startBtn.addEventListener('click', cb);
  };

  const onTimeSlider = (cb: (hour: number) => void) => {
    timeSlider.addEventListener('input', () => {
      cb(parseFloat(timeSlider.value));
    });
  };

  const cardinal = (deg: number) => {
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    return dirs[Math.round(deg / 45) % 8];
  };

  const update = (s: HudSnapshot) => {
    startOverlay.classList.toggle('hidden', s.isLocked);
    scopeOverlay.classList.toggle('hidden', !s.scoped);
    binoOverlay.classList.toggle('hidden', !s.binoculars || s.scoped);
    nvOverlay.classList.toggle('hidden', !s.nightVision);
    crosshair.classList.toggle('hidden', s.scoped || s.binoculars || !s.isLocked);

    biomeEl.textContent = s.biome;
    clockEl.textContent = s.timeText;
    timeRightEl.textContent = s.timeText;
    phaseEl.textContent = s.phase;

    const deg = ((-s.yaw * 180) / Math.PI % 360 + 360) % 360;
    headingEl.textContent = `${cardinal(deg)} ${String(Math.round(deg)).padStart(3, '0')}°`;

    const windText = `WIND ${s.windSpeed.toFixed(1)} m/s`;
    windTopEl.textContent = windText;
    scopeWindEl.textContent = windText;

    const rText = s.rangeMeters !== null ? `${Math.round(s.rangeMeters)} m` : '--- m';
    scopeRangeEl.textContent = rText;
    binoRangeEl.textContent = `RANGE: ${rText}`;
    scopeBreathEl.textContent = s.holdingBreath ? 'STEADY' : 'HOLD SHIFT: STEADY';
    scopeBreathEl.classList.toggle('active', s.holdingBreath);

    killsEl.textContent = String(s.kills);
    scoreEl.textContent = String(s.score);

    hpFill.style.width = `${Math.max(0, (s.health / s.maxHealth) * 100)}%`;
    stmFill.style.width = `${Math.max(0, (s.stamina / s.maxStamina) * 100)}%`;
    stealthBadge.textContent = s.stealth ? 'STEALTH' : 'STANDING';
    stealthBadge.classList.toggle('active', s.stealth);

    ammoCur.textContent = String(s.ammo);
    ammoMax.textContent = String(s.maxAmmo);
    ammoLabel.textContent = s.reloading ? 'RELOADING...' : '7.62MM BOLT-ACTION';

    alertWrap.classList.toggle('hidden', s.alertLevel < 0.05);
    alertFill.style.width = `${Math.min(100, s.alertLevel * 100)}%`;
  };

  return {
    update,
    showToast,
    showHitMarker,
    onStartClick,
    onTimeSlider,
  };
}
