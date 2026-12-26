import { BUS_COLORS, GAME_CONFIG, HAIR_COLORS, SKIN_TONES, VEHICLE_TYPES } from './config.js';
import { SoundEngine } from './audio.js';
import { buildDispatchPath, computeLayout, getVehicleBounds, PolylinePath } from './geometry.js';
import { checkVehicleBlocked, getLevelCount, getLevelData, getLevelSummaryList } from './levels.js';
import { GameRenderer } from './renderer.js';

const DEFAULT_SAVE = {
  unlockedLevel: 1,
  coins: 160,
  stars: {},
  boosters: {
    extraBay: 1,
    shuffle: 2,
    vip: 1,
  },
  sfx: true,
  music: true,
};

function loadSave() {
  try {
    const raw = localStorage.getItem(GAME_CONFIG.STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SAVE);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_SAVE),
      ...parsed,
      boosters: { ...DEFAULT_SAVE.boosters, ...(parsed.boosters || {}) },
      stars: { ...(parsed.stars || {}) },
    };
  } catch {
    return structuredClone(DEFAULT_SAVE);
  }
}

function writeSave(save) {
  try {
    localStorage.setItem(GAME_CONFIG.STORAGE_KEY, JSON.stringify(save));
  } catch {
    // ignore storage errors
  }
}

export class BusLoopGame {
  constructor(canvas, uiCallbacks) {
    this.canvas = canvas;
    this.ui = uiCallbacks;
    this.audio = new SoundEngine();
    this.renderer = new GameRenderer(canvas);
    this.save = loadSave();

    this.audio.setSfxEnabled(this.save.sfx);
    this.audio.setMusicEnabled(this.save.music);

    this.mode = 'menu'; // 'menu' | 'playing' | 'victory' | 'gameover'
    this.speedMult = 1;
    this.time = 0;
    this.lastTs = 0;
    this.rafId = null;

    this.currentLevelId = Math.min(this.save.unlockedLevel, getLevelCount());
    this.level = null;
    this.layout = null;
    this.bayCount = GAME_CONFIG.DEFAULT_BAYS;

    this.vehicles = [];
    this.barriers = [];
    this.waitingQueue = [];
    this.loopPassengers = [];
    this.hoppingPassengers = [];
    this.particles = [];
    this.floatingTexts = [];

    this.totalPassengers = 0;
    this.boardedTotal = 0;
    this.vipCollected = 0;
    this.boostersUsedThisLevel = 0;
    this.blockedTaps = 0;
    this.comboCount = 0;
    this.comboTimer = 0;

    this.deadlockTimer = 0;
    this.idleTimer = 0;
    this.hintVehicleId = null;
    this.hoveredVehicleId = null;
    this.vipSelectMode = false;

    this.shakeMag = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.currentLoopSpeed = GAME_CONFIG.LOOP_BASE_SPEED;
    this.passengerIdSeq = 1;

    this._bindEvents();
    this.loadLevel(this.currentLevelId, { stayInMenu: true });
    this.handleResize();
    this.startLoop();
  }

  _bindEvents() {
    this._onResize = () => this.handleResize();
    window.addEventListener('resize', this._onResize);

    this._onPointerDown = (e) => {
      this.audio.unlock();
      if (this.mode !== 'playing') return;
      const pt = this.renderer.clientToWorld(e.clientX, e.clientY);
      this.handleBoardTap(pt.x, pt.y);
    };

    this._onPointerMove = (e) => {
      if (this.mode !== 'playing' || e.pointerType === 'touch') {
        this.hoveredVehicleId = null;
        return;
      }
      const pt = this.renderer.clientToWorld(e.clientX, e.clientY);
      const hit = this._findVehicleAt(pt.x, pt.y);
      this.hoveredVehicleId = hit ? hit.id : null;
      this.canvas.style.cursor = hit ? 'pointer' : 'default';
    };

    this._onPointerLeave = () => {
      this.hoveredVehicleId = null;
      this.canvas.style.cursor = 'default';
    };

    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerleave', this._onPointerLeave);
  }

  destroy() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this._onResize);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerleave', this._onPointerLeave);
    this.audio.stopMusicLoop();
  }

  handleResize() {
    const parent = this.canvas.parentElement;
    const w = parent ? parent.clientWidth : window.innerWidth;
    const h = parent ? parent.clientHeight : window.innerHeight;
    this.renderer.resize(w, h, GAME_CONFIG.VIRTUAL_WIDTH, GAME_CONFIG.VIRTUAL_HEIGHT);
  }

  startLoop() {
    this.lastTs = performance.now();
    const tick = (ts) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      this.update(rawDt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  loadLevel(levelId, { stayInMenu = false } = {}) {
    this.currentLevelId = levelId;
    this.level = getLevelData(levelId);
    this.bayCount = this.level.bays || GAME_CONFIG.DEFAULT_BAYS;
    this.layout = computeLayout(this.level, this.bayCount);
    this.layout.bays.forEach((b) => {
      b.bus = null;
      b.reservedBy = null;
    });

    this.vehicles = this.level.vehicles.map((v) => ({
      ...v,
      state: 'parked',
      blocked: false,
      boarded: 0,
      incoming: 0,
      boardCooldown: 0,
      boardingFlash: 0,
      bumpTimer: 0,
      hitFlash: 0,
      revealAnim: 0,
      x: 0,
      y: 0,
      angle: 0,
      animT: 0,
      path: null,
      pathDist: 0,
      bayIndex: -1,
    }));

    this.barriers = this.level.barriers.map((b) => ({ ...b, hitFlash: 0 }));
    this.waitingQueue = this.level.passengers.map((p) => this._hydratePassenger(p));
    this.loopPassengers = [];
    this.hoppingPassengers = [];
    this.particles = [];
    this.floatingTexts = [];

    this.totalPassengers = this.waitingQueue.length;
    this.boardedTotal = 0;
    this.vipCollected = 0;
    this.boostersUsedThisLevel = 0;
    this.blockedTaps = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.deadlockTimer = 0;
    this.idleTimer = 0;
    this.hintVehicleId = null;
    this.hoveredVehicleId = null;
    this.vipSelectMode = false;
    this.currentLoopSpeed = this.level.loopSpeed || GAME_CONFIG.LOOP_BASE_SPEED;

    this._seedInitialLoopPassengers();
    this._refreshBlockedStates(false);

    this.mode = stayInMenu ? 'menu' : 'playing';
    this._notifyUI();
  }

  _hydratePassenger(p) {
    const id = this.passengerIdSeq++;
    return {
      id,
      color: p.color,
      vip: Boolean(p.vip),
      skin: SKIN_TONES[id % SKIN_TONES.length],
      hair: HAIR_COLORS[(id * 3) % HAIR_COLORS.length],
      walkPhase: (id * 1.7) % (Math.PI * 2),
      dist: 0,
      x: 0,
      y: 0,
    };
  }

  _seedInitialLoopPassengers() {
    const totalLen = this.layout.loopPath.totalLength;
    const count = Math.min(GAME_CONFIG.MAX_LOOP_PASSENGERS, this.waitingQueue.length);
    const spacing = Math.max(GAME_CONFIG.PASSENGER_SPACING, totalLen / Math.max(1, count));
    for (let i = 0; i < count; i++) {
      const p = this.waitingQueue.shift();
      p.dist = (i * spacing) % totalLen;
      const sample = this.layout.loopPath.sample(p.dist);
      p.x = sample.x;
      p.y = sample.y;
      this.loopPassengers.push(p);
    }
  }

  _refreshBlockedStates(allowReveal = true) {
    for (const v of this.vehicles) {
      if (v.state !== 'parked') continue;
      const info = checkVehicleBlocked(v, this.vehicles, this.barriers, this.level.rows, this.level.cols);
      v.blocked = info.blocked;
      v.blockerInfo = info;

      // Révèle automatiquement les bus mystères « ? » dès que leur voie est dégagée !
      if (allowReveal && v.mystery && !v.revealed && !v.blocked) {
        v.revealed = true;
        v.revealAnim = 1.0;
        const b = getVehicleBounds(v, this.layout);
        this.audio.playMysteryReveal();
        this._spawnBurst(b.cx, b.cy, BUS_COLORS[v.color].main, 12, 'confetti');
        this._spawnText(b.cx, b.cy - 18, 'RÉVÉLÉ !', BUS_COLORS[v.color].light, 14);
      }
    }
  }

  _findVehicleAt(wx, wy) {
    const parked = this.vehicles.filter((v) => v.state === 'parked');
    for (const v of parked) {
      const b = getVehicleBounds(v, this.layout);
      // Petite marge tactile généreuse sur smartphone
      const pad = 4;
      if (wx >= b.x - pad && wx <= b.x + b.w + pad && wy >= b.y - pad && wy <= b.y + b.h + pad) {
        return v;
      }
    }
    return null;
  }

  startGame(levelId = null) {
    this.audio.unlock();
    this.audio.playClick();
    if (levelId !== null) {
      this.loadLevel(levelId, { stayInMenu: false });
    } else if (this.mode === 'menu') {
      this.mode = 'playing';
      this._notifyUI();
    } else {
      this.loadLevel(this.currentLevelId, { stayInMenu: false });
    }
  }

  nextLevel() {
    this.audio.unlock();
    this.audio.playClick();
    this.loadLevel(this.currentLevelId + 1, { stayInMenu: false });
  }

  restartLevel() {
    this.audio.unlock();
    this.audio.playClick();
    this.loadLevel(this.currentLevelId, { stayInMenu: false });
  }

  returnToMenu() {
    this.audio.unlock();
    this.audio.playClick();
    this.mode = 'menu';
    this.vipSelectMode = false;
    this._notifyUI();
  }

  toggleSpeed() {
    this.audio.unlock();
    this.audio.playClick();
    this.speedMult = this.speedMult === 1 ? 2 : 1;
    this._notifyUI();
  }

  toggleSfx() {
    this.audio.unlock();
    this.save.sfx = !this.save.sfx;
    this.audio.setSfxEnabled(this.save.sfx);
    if (this.save.sfx) this.audio.playClick();
    writeSave(this.save);
    this._notifyUI();
  }

  toggleMusic() {
    this.audio.unlock();
    this.save.music = !this.save.music;
    this.audio.setMusicEnabled(this.save.music);
    writeSave(this.save);
    this._notifyUI();
  }

  _consumeBooster(key) {
    if (this.save.boosters[key] > 0) {
      this.save.boosters[key] -= 1;
      writeSave(this.save);
      return true;
    }
    const cost = GAME_CONFIG.BOOSTER_COSTS[key];
    if (this.save.coins >= cost) {
      this.save.coins -= cost;
      writeSave(this.save);
      return true;
    }
    return false;
  }

  canAffordBooster(key) {
    return this.save.boosters[key] > 0 || this.save.coins >= GAME_CONFIG.BOOSTER_COSTS[key];
  }

  useExtraBayBooster() {
    this.audio.unlock();
    if (this.mode !== 'playing' && this.mode !== 'gameover') return;
    if (this.bayCount >= GAME_CONFIG.MAX_BAYS) {
      this._spawnText(270, 310, 'MAX 5 QUAIS !', '#FFE07D', 16);
      return;
    }
    if (!this._consumeBooster('extraBay')) {
      this._spawnText(270, 790, 'Pas assez de pièces', '#FF9AA2', 15);
      this.audio.playBlockedHorn();
      return;
    }

    // Sauvegarde les bus déjà garés/réservés sur les quais avant recalcul
    const oldBays = this.layout.bays.map((b) => ({ bus: b.bus, reservedBy: b.reservedBy }));
    this.bayCount += 1;
    this.layout = computeLayout(this.level, this.bayCount);
    this.layout.bays.forEach((b, i) => {
      b.bus = oldBays[i] ? oldBays[i].bus : null;
      b.reservedBy = oldBays[i] ? oldBays[i].reservedBy : null;
    });

    // Met à jour la trajectoire des véhicules déjà en route
    for (const v of this.vehicles) {
      if (v.state === 'driving_to_bay' && v.bayIndex >= 0) {
        const bay = this.layout.bays[v.bayIndex];
        v.path = buildDispatchPath(v, this.layout, bay);
      }
    }

    this.deadlockTimer = 0;
    this.boostersUsedThisLevel += 1;
    if (this.mode === 'gameover') this.mode = 'playing';
    this.audio.playExtraBay();
    const newBay = this.layout.bays[this.bayCount - 1];
    this._spawnBurst(newBay.cx, newBay.cy, '#FFD04D', 18, 'confetti');
    this._spawnText(newBay.cx, newBay.cy - 22, '+1 QUAI !', '#FFE07D', 17);
    this._notifyUI();
  }

  useShuffleBooster() {
    this.audio.unlock();
    if (this.mode !== 'playing') return;
    const parked = this.vehicles.filter((v) => v.state === 'parked');
    if (parked.length < 2) return;
    if (!this._consumeBooster('shuffle')) {
      this._spawnText(270, 790, 'Pas assez de pièces', '#FF9AA2', 15);
      this.audio.playBlockedHorn();
      return;
    }

    // Trie les passagers sur la boucle pour donner des couleurs utiles aux bus libres !
    const loopColors = {};
    for (const p of this.loopPassengers) {
      loopColors[p.color] = (loopColors[p.color] || 0) + 1;
    }

    // Garde exactement le même multi-ensemble de couleurs par capacité (van/bus/coach) !
    const byCap = new Map();
    for (const v of parked) {
      if (!byCap.has(v.capacity)) byCap.set(v.capacity, []);
      byCap.get(v.capacity).push(v);
    }

    for (const [, group] of byCap.entries()) {
      if (group.length < 2) continue;
      const colors = group.map((g) => g.color);
      // Trie les bus : d'abord les libres et non gelés
      group.sort((a, b) => {
        const scoreA = (!a.blocked && a.frozen <= 0 ? 0 : 1);
        const scoreB = (!b.blocked && b.frozen <= 0 ? 0 : 1);
        return scoreA - scoreB;
      });
      // Trie les couleurs par présence actuelle sur la boucle
      colors.sort((a, b) => (loopColors[b] || 0) - (loopColors[a] || 0));
      group.forEach((v, i) => {
        v.color = colors[i];
        v.revealAnim = 0.8;
        if (v.mystery) v.revealed = true;
        const b = getVehicleBounds(v, this.layout);
        this._spawnBurst(b.cx, b.cy, BUS_COLORS[v.color].light, 7, 'dot');
      });
    }

    this.boostersUsedThisLevel += 1;
    this.deadlockTimer = 0;
    this.audio.playShuffle();
    this._spawnText(270, this.layout.lot.y + 10, 'MÉLANGÉ !', '#FFFFFF', 18);
    this._notifyUI();
  }

  toggleVipBooster() {
    this.audio.unlock();
    if (this.mode !== 'playing') return;
    if (this.vipSelectMode) {
      this.vipSelectMode = false;
      this.audio.playClick();
      this._notifyUI();
      return;
    }
    if (!this.canAffordBooster('vip')) {
      this._spawnText(270, 790, 'Pas assez de pièces', '#FF9AA2', 15);
      this.audio.playBlockedHorn();
      return;
    }
    this.vipSelectMode = true;
    this.audio.playClick();
    this._spawnText(270, this.layout.lot.y - 16, 'Choisissez un bus !', '#FFE07D', 15);
    this._notifyUI();
  }

  handleBoardTap(wx, wy) {
    const v = this._findVehicleAt(wx, wy);
    if (!v) return;

    this.idleTimer = 0;
    this.hintVehicleId = null;

    // Mode hélice VIP : enlève N'IMPORTE quel bus (même bloqué ou gelé) !
    if (this.vipSelectMode) {
      const bay = this.layout.bays.find((b) => b.bus === null && b.reservedBy === null);
      if (!bay) {
        this._spawnText(270, 310, 'Tous les quais sont pleins !', '#FF9AA2', 15);
        this.audio.playBlockedHorn();
        return;
      }
      if (!this._consumeBooster('vip')) {
        this.vipSelectMode = false;
        this._notifyUI();
        return;
      }
      this.vipSelectMode = false;
      this.boostersUsedThisLevel += 1;
      v.frozen = 0;
      v.revealed = true;
      this._launchVipAirlift(v, bay);
      this._notifyUI();
      return;
    }

    // Bus gelé ?
    if (v.frozen > 0) {
      v.bumpTimer = 0.25;
      v.hitFlash = 0.35;
      this.shakeMag = Math.max(this.shakeMag, 4);
      const b = getVehicleBounds(v, this.layout);
      this.audio.playBlockedHorn();
      this._spawnText(b.cx, b.cy - 20, `❄ Encore ${v.frozen} départ${v.frozen > 1 ? 's' : ''}`, '#C8F1FF', 13.5);
      return;
    }

    // Bus bloqué ?
    this._refreshBlockedStates(true);
    if (v.blocked) {
      this.blockedTaps += 1;
      v.bumpTimer = 0.3;
      this.shakeMag = Math.max(this.shakeMag, 4.5);
      if (v.blockerInfo?.blocker) {
        v.blockerInfo.blocker.hitFlash = 0.42;
      }
      const b = getVehicleBounds(v, this.layout);
      this.audio.playBlockedHorn();
      this._spawnBurst(b.cx, b.cy, '#FFF3B0', 6, 'dot');
      this._spawnText(b.cx, b.cy - 18, 'BLOQUÉ !', '#FF9AA2', 13);
      return;
    }

    // Trouve un quai libre
    const bay = this.layout.bays.find((b) => b.bus === null && b.reservedBy === null);
    if (!bay) {
      v.bumpTimer = 0.25;
      this.shakeMag = Math.max(this.shakeMag, 4);
      this.audio.playBlockedHorn();
      this._spawnText(270, this.layout.bayY - 8, 'QUAIS COMPLETS !', '#FF9AA2', 15);
      return;
    }

    // Révèle immédiatement si c'était un bus mystère libre
    if (!v.revealed) {
      v.revealed = true;
      this.audio.playMysteryReveal();
    }

    this._dispatchVehicleToBay(v, bay);
  }

  _dispatchVehicleToBay(v, bay) {
    v.state = 'driving_to_bay';
    v.bayIndex = bay.index;
    bay.reservedBy = v.id;

    const path = buildDispatchPath(v, this.layout, bay);
    v.path = path;
    v.pathDist = 0;
    const start = path.sample(0);
    v.x = start.x;
    v.y = start.y;
    v.angle = start.angle;

    this.audio.playDispatch();
    this._spawnBurst(start.x, start.y, 'rgba(240, 240, 240, 0.7)', 6, 'dot');
    this._refreshBlockedStates(true);
    this.deadlockTimer = 0;
  }

  _launchVipAirlift(v, bay) {
    const b = getVehicleBounds(v, this.layout);
    v.state = 'vip_airlift';
    v.bayIndex = bay.index;
    bay.reservedBy = v.id;
    v.animT = 0;
    v.startPos = { x: b.cx, y: b.cy };
    v.endPos = { x: bay.cx, y: bay.cy };
    v.x = b.cx;
    v.y = b.cy;
    v.angle = -Math.PI / 2;

    this.audio.playVipLift();
    this._spawnBurst(b.cx, b.cy, '#FFD04D', 14, 'confetti');
    this._spawnText(b.cx, b.cy - 24, 'AIRLIFT VIP !', '#FFE07D', 15);
    this._refreshBlockedStates(true);
    this.deadlockTimer = 0;
  }

  _thawFrozenVehicles() {
    let anyCracked = false;
    for (const v of this.vehicles) {
      if (v.state === 'parked' && v.frozen > 0) {
        v.frozen -= 1;
        anyCracked = true;
        const b = getVehicleBounds(v, this.layout);
        if (v.frozen === 0) {
          this._spawnBurst(b.cx, b.cy, '#9BE8FF', 16, 'shard');
          this._spawnText(b.cx, b.cy - 18, 'DÉGELÉ !', '#E8FAFF', 14);
        } else {
          this._spawnBurst(b.cx, b.cy, '#C8F1FF', 8, 'shard');
        }
      }
    }
    if (anyCracked) this.audio.playIceCrack();
  }

  update(rawDt) {
    const simMult = this.mode === 'playing' ? this.speedMult : 1;
    const dt = rawDt * simMult;
    this.time += rawDt;

    // Secousse caméra
    if (this.shakeMag > 0.1) {
      this.shakeMag *= Math.pow(0.015, rawDt);
      this.shakeX = (Math.random() - 0.5) * this.shakeMag * 2;
      this.shakeY = (Math.random() - 0.5) * this.shakeMag * 2;
    } else {
      this.shakeMag = 0;
      this.shakeX = 0;
      this.shakeY = 0;
    }

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.comboCount = 0;
    }

    // 1. Animations locales des véhicules garés et barrières
    for (const v of this.vehicles) {
      if (v.bumpTimer > 0) v.bumpTimer = Math.max(0, v.bumpTimer - rawDt);
      if (v.hitFlash > 0) v.hitFlash = Math.max(0, v.hitFlash - rawDt);
      if (v.revealAnim > 0) v.revealAnim = Math.max(0, v.revealAnim - rawDt * 2.5);
      if (v.boardingFlash > 0) v.boardingFlash = Math.max(0, v.boardingFlash - rawDt * 4.5);
      if (v.boardCooldown > 0) v.boardCooldown = Math.max(0, v.boardCooldown - dt);
    }
    for (const bar of this.barriers) {
      if (bar.hitFlash > 0) bar.hitFlash = Math.max(0, bar.hitFlash - rawDt);
    }

    // 2. Déplacement des passagers sur la boucle
    const loopLen = this.layout.loopPath.totalLength;
    this.currentLoopSpeed = this.level.loopSpeed || GAME_CONFIG.LOOP_BASE_SPEED;
    for (const p of this.loopPassengers) {
      p.dist = (p.dist + this.currentLoopSpeed * dt) % loopLen;
      const sample = this.layout.loopPath.sample(p.dist);
      p.x = sample.x;
      p.y = sample.y;
    }

    // 3. Alimentation fluide depuis la file d'attente vers la boucle
    this._feedWaitingPassengers();

    // 4. Véhicules en transit vers un quai / en hélicoptère / en départ
    this._updateMovingVehicles(dt);

    // 5. Embarquement automatique sur les quais (mode jeu)
    if (this.mode === 'playing') {
      this._updateBoarding();
    }

    // 6. Passagers en train de sauter dans un bus
    this._updateHoppingPassengers(dt);

    // 7. Particules & textes flottants
    this._updateParticles(rawDt);

    // 8. Indice automatique doux après 8s d'inactivité
    if (this.mode === 'playing') {
      this.idleTimer += rawDt;
      if (this.idleTimer > 8 && !this.hintVehicleId && !this.vipSelectMode) {
        this._pickHintVehicle();
      }
      this._checkEndConditions(rawDt);
    }
  }

  _feedWaitingPassengers() {
    if (this.waitingQueue.length === 0) return;
    if (this.loopPassengers.length >= GAME_CONFIG.MAX_LOOP_PASSENGERS) return;

    const spawnD = this.layout.loopPath.spawnDist;
    const loopLen = this.layout.loopPath.totalLength;
    const minSpace = GAME_CONFIG.PASSENGER_SPACING;

    // Vérifie que la zone d'entrée est libre
    const tooClose = this.loopPassengers.some((p) => {
      let diff = Math.abs(p.dist - spawnD);
      diff = Math.min(diff, loopLen - diff);
      return diff < minSpace;
    });

    if (!tooClose) {
      const p = this.waitingQueue.shift();
      p.dist = spawnD;
      const sample = this.layout.loopPath.sample(spawnD);
      p.x = sample.x;
      p.y = sample.y;
      this.loopPassengers.push(p);
    }
  }

  _updateMovingVehicles(dt) {
    for (const v of this.vehicles) {
      if (v.state === 'driving_to_bay') {
        const speed = VEHICLE_TYPES[v.type].speed;
        v.pathDist += speed * dt;
        if (v.pathDist >= v.path.totalLength) {
          const bay = this.layout.bays[v.bayIndex];
          v.state = 'in_bay';
          v.x = bay.cx;
          v.y = bay.cy;
          v.angle = -Math.PI / 2;
          bay.bus = v;
          bay.reservedBy = null;
          this.audio.playPark();
        } else {
          const s = v.path.sample(v.pathDist);
          v.x = s.x;
          v.y = s.y;
          v.angle = s.angle;
        }
      } else if (v.state === 'vip_airlift') {
        v.animT += dt * 1.45;
        if (v.animT >= 1) {
          const bay = this.layout.bays[v.bayIndex];
          v.state = 'in_bay';
          v.x = bay.cx;
          v.y = bay.cy;
          v.angle = -Math.PI / 2;
          bay.bus = v;
          bay.reservedBy = null;
          this.audio.playPark();
          this._spawnBurst(bay.cx, bay.cy, '#FFD04D', 12, 'confetti');
        } else {
          const ease = 1 - Math.pow(1 - v.animT, 3);
          v.x = v.startPos.x + (v.endPos.x - v.startPos.x) * ease;
          v.y = v.startPos.y + (v.endPos.y - v.startPos.y) * ease - Math.sin(v.animT * Math.PI) * 58;
        }
      } else if (v.state === 'leaving') {
        v.pathDist += 680 * dt;
        if (v.pathDist >= v.path.totalLength) {
          v.state = 'done';
        } else {
          const s = v.path.sample(v.pathDist);
          v.x = s.x;
          v.y = s.y;
          v.angle = s.angle;
        }
      }
    }
  }

  _updateBoarding() {
    const loopLen = this.layout.loopPath.totalLength;
    const grabRadius = 30;

    for (const bay of this.layout.bays) {
      const bus = bay.bus;
      if (!bus || bus.boardCooldown > 0) continue;
      if (bus.boarded + bus.incoming >= bus.capacity) continue;

      // Cherche le passager correspondant passant devant ce quai
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < this.loopPassengers.length; i++) {
        const p = this.loopPassengers[i];
        if (p.color !== bus.color) continue;
        let d = Math.abs(p.dist - bay.pickupDist);
        d = Math.min(d, loopLen - d);
        if (d <= grabRadius && d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }

      if (bestIdx >= 0) {
        const [pax] = this.loopPassengers.splice(bestIdx, 1);
        bus.incoming += 1;
        bus.boardCooldown = GAME_CONFIG.BOARD_COOLDOWN;
        this.hoppingPassengers.push({
          ...pax,
          startX: pax.x,
          startY: pax.y,
          endX: bay.cx,
          endY: bay.cy - 4,
          x: pax.x,
          y: pax.y,
          t: 0,
          targetBusId: bus.id,
          bayIndex: bay.index,
        });
      }
    }
  }

  _updateHoppingPassengers(dt) {
    for (let i = this.hoppingPassengers.length - 1; i >= 0; i--) {
      const h = this.hoppingPassengers[i];
      h.t += dt * 4.4;
      h.x = h.startX + (h.endX - h.startX) * Math.min(1, h.t);
      h.y = h.startY + (h.endY - h.startY) * Math.min(1, h.t);

      if (h.t >= 1) {
        this.hoppingPassengers.splice(i, 1);
        const bus = this.vehicles.find((v) => v.id === h.targetBusId);
        if (bus) {
          bus.incoming = Math.max(0, bus.incoming - 1);
          bus.boarded += 1;
          bus.boardingFlash = 1.0;
          this.boardedTotal += 1;
          this.comboCount += 1;
          this.comboTimer = 1.1;

          this.audio.playBoardPop(this.comboCount - 1);
          this._spawnBurst(h.endX, h.endY, BUS_COLORS[bus.color].light, 5, 'dot');

          if (h.vip) {
            this.vipCollected += 1;
            this.save.coins += GAME_CONFIG.REWARDS.vipBonus;
            writeSave(this.save);
            this._spawnBurst(h.endX, h.endY - 8, '#FFD43B', 14, 'confetti');
            this._spawnText(h.endX, h.endY - 26, `VIP +${GAME_CONFIG.REWARDS.vipBonus}`, '#FFE066', 15);
          }

          if (bus.boarded >= bus.capacity) {
            this._departBus(bus);
          }
          this._notifyUI();
        }
      }
    }
  }

  _departBus(bus) {
    const bay = this.layout.bays[bus.bayIndex];
    if (bay && bay.bus === bus) {
      bay.bus = null;
    }

    bus.state = 'leaving';
    bus.x = bay ? bay.cx : bus.x;
    bus.y = bay ? bay.cy : bus.y;
    const exitRight = true;
    const pts = [
      { x: bus.x, y: bus.y },
      { x: bus.x, y: this.layout.roadRing.entryY },
      { x: exitRight ? this.layout.vw + 900 : -900, y: this.layout.roadRing.entryY },
    ];
    bus.path = new PolylinePath(pts);
    bus.pathDist = 0;

    this.audio.playBusFull();
    this._spawnBurst(bus.x, bus.y - 10, BUS_COLORS[bus.color].main, 16, 'confetti');
    this._spawnBurst(bus.x, bus.y - 10, '#FFD43B', 8, 'confetti');
    this._spawnText(bus.x, bus.y - 34, 'COMPLET !', '#FFFFFF', 15);

    this.deadlockTimer = 0;
    this._thawFrozenVehicles();
    this._notifyUI();
  }

  _pickHintVehicle() {
    const free = this.vehicles.filter(
      (v) => v.state === 'parked' && !v.blocked && v.frozen <= 0
    );
    if (free.length === 0) return;

    const loopSet = new Set(this.loopPassengers.map((p) => p.color));
    const best = free.find((v) => v.revealed && loopSet.has(v.color)) || free[0];
    this.hintVehicleId = best.id;
  }

  _checkEndConditions(rawDt) {
    // 1. Victoire !
    const remainingActive = this.vehicles.some((v) => v.state !== 'done' && v.state !== 'leaving');
    if (this.boardedTotal >= this.totalPassengers && !remainingActive) {
      this._triggerVictory();
      return;
    }

    // 2. Détection d'embouteillage équitable :
    //    - Tous les quais occupés par des bus garés
    //    - Aucun bus en déplacement, aucun passager en saut
    const anyMoving = this.vehicles.some(
      (v) => v.state === 'driving_to_bay' || v.state === 'vip_airlift'
    );
    const anyHopping = this.hoppingPassengers.length > 0;
    const allBaysFull = this.layout.bays.every((b) => b.bus !== null);

    if (allBaysFull && !anyMoving && !anyHopping) {
      const bayColors = new Set(this.layout.bays.map((b) => b.bus.color));
      const matchOnLoop = this.loopPassengers.some((p) => bayColors.has(p.color));
      if (!matchOnLoop) {
        this.deadlockTimer += rawDt;
        if (this.deadlockTimer >= 2.3) {
          this._triggerGameOver();
        }
        return;
      }
    }
    this.deadlockTimer = 0;
  }

  _triggerVictory() {
    this.mode = 'victory';
    this.vipSelectMode = false;

    const starsEarned = this.boostersUsedThisLevel === 0 ? (this.blockedTaps <= 3 ? 3 : 2) : 2;
    const prevStars = this.save.stars[this.currentLevelId] || 0;
    this.save.stars[this.currentLevelId] = Math.max(prevStars, starsEarned);

    const reward =
      GAME_CONFIG.REWARDS.levelBase +
      Math.min(this.currentLevelId, 15) * GAME_CONFIG.REWARDS.levelPerIndex +
      starsEarned * GAME_CONFIG.REWARDS.starBonus;
    this.save.coins += reward;
    this.save.unlockedLevel = Math.max(this.save.unlockedLevel, this.currentLevelId + 1);
    writeSave(this.save);

    this.lastVictory = {
      stars: starsEarned,
      reward,
      vipBonus: this.vipCollected * GAME_CONFIG.REWARDS.vipBonus,
    };

    // Pluie de confettis de victoire !
    for (let i = 0; i < 4; i++) {
      const color = ['#FF4E5B', '#2E8BFF', '#FFC42E', '#26C473', '#9B5DE5'][i % 5];
      this._spawnBurst(110 + i * 110, 260, color, 22, 'confetti');
    }
    this.audio.playVictory();
    this._notifyUI();
  }

  _triggerGameOver() {
    this.mode = 'gameover';
    this.vipSelectMode = false;
    this.audio.playGameOver();
    this.shakeMag = 7;
    this._notifyUI();
  }

  _spawnBurst(x, y, color, count = 10, shape = 'dot') {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = shape === 'confetti' ? 70 + Math.random() * 170 : 40 + Math.random() * 110;
      const maxLife = 0.45 + Math.random() * 0.45;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - (shape === 'confetti' ? 65 : 20),
        size: shape === 'confetti' ? 4 + Math.random() * 3.5 : 3 + Math.random() * 3,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 10,
        color,
        shape,
        life: maxLife,
        maxLife,
        gravity: shape === 'confetti' ? 280 : shape === 'shard' ? 320 : 120,
      });
    }
  }

  _spawnText(x, y, text, color = '#FFFFFF', size = 15) {
    this.floatingTexts.push({
      x,
      y,
      vy: -42,
      text,
      color,
      size,
      life: 1.0,
      maxLife: 1.0,
    });
  }

  _updateParticles(rawDt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= rawDt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * rawDt;
      p.x += p.vx * rawDt;
      p.y += p.vy * rawDt;
      p.rot += p.vrot * rawDt;
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const t = this.floatingTexts[i];
      t.life -= rawDt;
      if (t.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      t.y += t.vy * rawDt;
      t.vy *= 0.94;
    }
  }

  render() {
    this.renderer.render({
      layout: this.layout,
      vehicles: this.vehicles,
      barriers: this.barriers,
      waitingQueue: this.waitingQueue,
      loopPassengers: this.loopPassengers,
      hoppingPassengers: this.hoppingPassengers,
      particles: this.particles,
      floatingTexts: this.floatingTexts,
      hoveredVehicleId: this.hoveredVehicleId,
      hintVehicleId: this.hintVehicleId,
      vipSelectMode: this.vipSelectMode,
      deadlockTimer: this.deadlockTimer,
      currentLoopSpeed: this.currentLoopSpeed * (this.mode === 'playing' ? this.speedMult : 1),
      time: this.time,
      shakeX: this.shakeX,
      shakeY: this.shakeY,
    });
  }

  _notifyUI() {
    if (!this.ui) return;
    this.ui({
      mode: this.mode,
      levelId: this.currentLevelId,
      levelName: this.level?.name || '',
      levelSubtitle: this.level?.subtitle || '',
      isProcedural: Boolean(this.level?.isProcedural),
      boarded: this.boardedTotal,
      total: this.totalPassengers,
      coins: this.save.coins,
      boosters: { ...this.save.boosters },
      boosterCosts: GAME_CONFIG.BOOSTER_COSTS,
      bayCount: this.bayCount,
      maxBays: GAME_CONFIG.MAX_BAYS,
      speedMult: this.speedMult,
      sfx: this.save.sfx,
      music: this.save.music,
      vipSelectMode: this.vipSelectMode,
      unlockedLevel: this.save.unlockedLevel,
      stars: this.save.stars,
      levels: getLevelSummaryList(),
      lastVictory: this.lastVictory || null,
      canRescueExtraBay:
        this.bayCount < GAME_CONFIG.MAX_BAYS && this.canAffordBooster('extraBay'),
    });
  }
}
