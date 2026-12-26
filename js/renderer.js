import { BUS_COLORS, DIR_VECTORS, VEHICLE_TYPES } from './config.js';
import { getVehicleBounds } from './geometry.js';

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function traceRoundedLoop(ctx, r) {
  roundRect(ctx, r.x, r.y, r.w, r.h, r.radius);
}

/**
 * Dessine un petit symbole géométrique (accessibilité daltoniens + finition pro)
 */
function drawColorShape(ctx, shape, cx, cy, size, fill = 'rgba(255,255,255,0.88)') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = fill;
  ctx.beginPath();
  if (shape === 'circle') {
    ctx.arc(0, 0, size * 0.48, 0, Math.PI * 2);
  } else if (shape === 'square') {
    const s = size * 0.78;
    ctx.rect(-s / 2, -s / 2, s, s);
  } else if (shape === 'triangle') {
    const s = size * 0.56;
    ctx.moveTo(0, -s);
    ctx.lineTo(s * 0.95, s * 0.8);
    ctx.lineTo(-s * 0.95, s * 0.8);
    ctx.closePath();
  } else if (shape === 'diamond') {
    const s = size * 0.58;
    ctx.moveTo(0, -s);
    ctx.lineTo(s * 0.85, 0);
    ctx.lineTo(0, s);
    ctx.lineTo(-s * 0.85, 0);
    ctx.closePath();
  } else if (shape === 'hex') {
    const s = size * 0.55;
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const px = Math.cos(a) * s;
      const py = Math.sin(a) * s;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else {
    // star
    const outer = size * 0.58;
    const inner = size * 0.27;
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI / 5) * i - Math.PI / 2;
      const rad = i % 2 === 0 ? outer : inner;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
}

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.asphaltPattern = this._createAsphaltPattern();
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.cssWidth = 0;
    this.cssHeight = 0;
    this.dpr = 1;

    // Feuilles / nuages décoratifs persistants sur le grand parc
    this.leaves = Array.from({ length: 14 }, (_, i) => ({
      x: (i * 173) % 1000,
      y: (i * 97) % 1000,
      speed: 14 + (i % 4) * 5,
      size: 3 + (i % 3) * 1.4,
      phase: i * 1.3,
    }));
  }

  _createAsphaltPattern() {
    const off = document.createElement('canvas');
    off.width = 64;
    off.height = 64;
    const c = off.getContext('2d');
    c.fillStyle = '#3B4250';
    c.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 240; i++) {
      const x = (i * 29) % 64;
      const y = (i * 47 + Math.floor(i / 2) * 13) % 64;
      const bright = i % 3 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.09)';
      c.fillStyle = bright;
      c.fillRect(x, y, 2, 2);
    }
    return this.ctx.createPattern(off, 'repeat');
  }

  resize(cssWidth, cssHeight, vw, vh) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    this.canvas.width = Math.max(1, Math.floor(cssWidth * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(cssHeight * this.dpr));

    // Garde un cadrage confortable sur PC et smartphone
    this.scale = Math.min(cssWidth / vw, cssHeight / vh);
    this.offsetX = (cssWidth - vw * this.scale) / 2;
    this.offsetY = (cssHeight - vh * this.scale) / 2;
  }

  clientToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    return {
      x: (x - this.offsetX) / this.scale,
      y: (y - this.offsetY) / this.scale,
    };
  }

  render(state) {
    const ctx = this.ctx;
    const { layout, time, shakeX, shakeY } = state;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Fond de parc ensoleillé sur tout l'écran (zéro bande noire sur PC ou grand mobile)
    this._drawFullBackdrop(ctx, time);

    // 2. Transform vers l'espace de jeu virtuel (540 x 920)
    ctx.save();
    ctx.translate(this.offsetX + shakeX * this.scale, this.offsetY + shakeY * this.scale);
    ctx.scale(this.scale, this.scale);

    // 3. Décor autour de la gare (arbres, buissons, trottoirs)
    this._drawCityProps(ctx, layout, time);

    // 4. Route périphérique du parking (connecte les sorties jusqu'aux quais)
    this._drawPerimeterRoad(ctx, layout);

    // 5. Boucle des passagers + Plaza centrale avec fontaine
    this._drawLoopTrack(ctx, layout, state, time);

    // 6. Quais d'embarquement
    this._drawBoardingBays(ctx, layout, state, time);

    // 7. Grille du parking + marquages + barrières béton
    this._drawParkingLot(ctx, layout, state, time);

    // 8. Aperçu de sortie pour le véhicule survolé ou l'indice
    this._drawPreviews(ctx, layout, state, time);

    // 9. Véhicules garés dans le parking
    const parked = state.vehicles.filter((v) => v.state === 'parked');
    for (const v of parked) {
      this._drawParkedVehicle(ctx, v, layout, state, time);
    }

    // 10. Passagers circulant sur la boucle
    for (const p of state.loopPassengers) {
      this._drawPassenger(ctx, p.x, p.y, p.color, p.vip, p.skin, p.hair, time, p.walkPhase, 1.0);
    }

    // 11. Véhicules garés dans les quais d'embarquement
    for (const bay of layout.bays) {
      if (bay.bus) {
        this._drawBayBus(ctx, bay.bus, bay, state, time);
      }
    }

    // 12. Véhicules en mouvement (sortie / départ / hélicoptère VIP)
    const moving = state.vehicles.filter(
      (v) => v.state === 'driving_to_bay' || v.state === 'leaving' || v.state === 'vip_airlift'
    );
    for (const v of moving) {
      this._drawMovingVehicle(ctx, v, state, time);
    }

    // 13. Passagers en train de sauter dans un bus
    for (const h of state.hoppingPassengers) {
      const arc = Math.sin(h.t * Math.PI) * 26;
      const scale = 1 - Math.max(0, h.t - 0.5) * 0.7;
      this._drawPassenger(
        ctx,
        h.x,
        h.y - arc,
        h.color,
        h.vip,
        h.skin,
        h.hair,
        time,
        0,
        scale
      );
    }

    // 14. File d'attente en haut (prochains passagers qui entrent dans la boucle)
    this._drawStationQueue(ctx, layout, state, time);

    // 15. Particules & textes flottants
    this._drawParticles(ctx, state.particles);
    this._drawFloatingTexts(ctx, state.floatingTexts);

    // 16. Bandeau d'alerte doux si mode booster VIP actif
    if (state.vipSelectMode) {
      ctx.save();
      roundRect(ctx, layout.lot.x - 10, layout.lot.y - 10, layout.lot.w + 20, layout.lot.h + 20, 20);
      ctx.strokeStyle = `rgba(255, 198, 46, ${0.6 + 0.35 * Math.sin(time * 7)})`;
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 8]);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
    ctx.restore();
  }

  _drawFullBackdrop(ctx, time) {
    // Pelouse ensoleillée douce avec léger dégradé de lumière
    const grad = ctx.createLinearGradient(0, 0, this.cssWidth, this.cssHeight);
    grad.addColorStop(0, '#9ADFB8');
    grad.addColorStop(0.5, '#7BCFA2');
    grad.addColorStop(1, '#5DBB8D');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    // Bandes diagonales de pelouse tondue très subtiles
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.065)';
    const stripeW = 54;
    const diag = this.cssWidth + this.cssHeight;
    for (let x = -this.cssHeight; x < diag; x += stripeW * 2) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + stripeW, 0);
      ctx.lineTo(x + stripeW - this.cssHeight * 0.45, this.cssHeight);
      ctx.lineTo(x - this.cssHeight * 0.45, this.cssHeight);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Quelques brises / pétales lumineux flottant sur les côtés (très agréable sur PC)
    ctx.save();
    for (const leaf of this.leaves) {
      const lx = ((leaf.x + time * leaf.speed) % (this.cssWidth + 60)) - 30;
      const ly = ((leaf.y + Math.sin(time * 0.9 + leaf.phase) * 28) % (this.cssHeight + 40));
      ctx.fillStyle = 'rgba(255, 252, 230, 0.35)';
      ctx.beginPath();
      ctx.ellipse(lx, ly, leaf.size, leaf.size * 0.5, time * 0.6 + leaf.phase, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Grands arbres décoratifs dans les marges larges (PC / tablette paysage)
    if (this.offsetX > 48) {
      const leftSlots = [
        { x: this.offsetX * 0.42, y: this.cssHeight * 0.18, r: 34 },
        { x: this.offsetX * 0.62, y: this.cssHeight * 0.46, r: 28 },
        { x: this.offsetX * 0.38, y: this.cssHeight * 0.78, r: 36 },
      ];
      const rightSlots = [
        { x: this.cssWidth - this.offsetX * 0.42, y: this.cssHeight * 0.22, r: 32 },
        { x: this.cssWidth - this.offsetX * 0.6, y: this.cssHeight * 0.55, r: 30 },
        { x: this.cssWidth - this.offsetX * 0.38, y: this.cssHeight * 0.82, r: 35 },
      ];
      [...leftSlots, ...rightSlots].forEach((t, i) => {
        this._drawTree(ctx, t.x, t.y, t.r, time, i * 1.1);
      });
    }
  }

  _drawTree(ctx, x, y, r, time, phase = 0) {
    const swayX = Math.sin(time * 1.2 + phase) * 1.8;
    const swayY = Math.cos(time * 0.9 + phase) * 1.1;
    // Ombre portée douce
    ctx.fillStyle = 'rgba(21, 58, 42, 0.18)';
    ctx.beginPath();
    ctx.ellipse(x + 6, y + 8, r * 1.02, r * 0.92, 0, 0, Math.PI * 2);
    ctx.fill();
    // Couronne foncée
    ctx.fillStyle = '#389962';
    ctx.beginPath();
    ctx.arc(x + swayX, y + swayY, r, 0, Math.PI * 2);
    ctx.fill();
    // Touffes feuillues
    const puffs = [
      { ox: -0.32, oy: -0.22, s: 0.62, c: '#4BB875' },
      { ox: 0.28, oy: -0.18, s: 0.58, c: '#4BB875' },
      { ox: -0.1, oy: -0.28, s: 0.48, c: '#6ED492' },
    ];
    for (const p of puffs) {
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.arc(x + swayX + p.ox * r, y + swayY + p.oy * r, p.s * r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawCityProps(ctx, layout, time) {
    // Petits arbres et massifs fleuris aux coins du diorama central
    const trees = [
      { x: 24, y: 122, r: 17 },
      { x: layout.vw - 24, y: 122, r: 17 },
      { x: 22, y: 266, r: 15 },
      { x: layout.vw - 22, y: 266, r: 15 },
      { x: 24, y: layout.lot.y + layout.lot.h + 44, r: 18 },
      { x: layout.vw - 24, y: layout.lot.y + layout.lot.h + 44, r: 18 },
    ];
    trees.forEach((t, i) => this._drawTree(ctx, t.x, t.y, t.r, time, i * 0.9));
  }

  _drawPerimeterRoad(ctx, layout) {
    const r = layout.roadRing;
    const roadW = 46;
    const connY0 = layout.bayY + layout.bayH - 10;

    // Fonction locale : trace l'ensemble du réseau routier autour du parking et des quais
    const traceNetwork = () => {
      ctx.beginPath();
      ctx.rect(r.left, r.top, r.right - r.left, r.bottom - r.top);
      ctx.moveTo(r.left, connY0);
      ctx.lineTo(r.left, r.top);
      ctx.moveTo(r.right, connY0);
      ctx.lineTo(r.right, r.top);
      ctx.moveTo(r.left, r.entryY);
      ctx.lineTo(r.right, r.entryY);
      // Bretelle d'évacuation à droite pour les bus pleins
      ctx.moveTo(r.right, r.entryY);
      ctx.lineTo(layout.vw + 1600, r.entryY);
    };

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Passe 1 : trottoir crème continu
    ctx.strokeStyle = '#EAE2CF';
    ctx.lineWidth = roadW + 14;
    traceNetwork();
    ctx.stroke();

    // Remplit proprement la zone entre la voie des quais et le haut du parking
    ctx.fillStyle = this.asphaltPattern || '#3B4250';
    ctx.fillRect(r.left - roadW / 2, r.entryY - roadW / 2, r.right - r.left + roadW, (r.top - r.entryY) + roadW);

    // Passe 2 : asphalte continu sans coupure
    ctx.strokeStyle = this.asphaltPattern || '#3B4250';
    ctx.lineWidth = roadW;
    traceNetwork();
    ctx.stroke();

    // Passe 3 : pointillés blancs discrets sur la voie principale vers les quais
    ctx.strokeStyle = 'rgba(255, 248, 231, 0.36)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 12]);
    ctx.beginPath();
    ctx.moveTo(r.left + 12, r.entryY);
    ctx.lineTo(layout.vw + 1600, r.entryY);
    ctx.stroke();

    // Petite flèche de sortie à droite
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255, 248, 231, 0.58)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(r.right + 14, r.entryY - 6);
    ctx.lineTo(r.right + 22, r.entryY);
    ctx.lineTo(r.right + 14, r.entryY + 6);
    ctx.stroke();
    ctx.restore();
  }

  _drawLoopTrack(ctx, layout, state, time) {
    const lr = layout.loopRect;

    // Ombre sous la boucle
    ctx.save();
    traceRoundedLoop(ctx, { ...lr, y: lr.y + 6 });
    ctx.lineWidth = 54;
    ctx.strokeStyle = 'rgba(20, 48, 36, 0.16)';
    ctx.stroke();

    // Trottoir clair extérieur
    traceRoundedLoop(ctx, lr);
    ctx.lineWidth = 48;
    ctx.strokeStyle = '#F2EBD9';
    ctx.stroke();

    // Piste de boucle (tapis roulant / esplanade de couleur douce contrastée)
    traceRoundedLoop(ctx, lr);
    ctx.lineWidth = 38;
    ctx.strokeStyle = '#4B5566';
    ctx.stroke();

    // Bordure intérieure subtile
    traceRoundedLoop(ctx, lr);
    ctx.lineWidth = 28;
    ctx.strokeStyle = '#556175';
    ctx.stroke();

    // Flèches lumineuses animées le long de la boucle (indiquent le sens horaire !)
    const lp = layout.loopPath;
    const arrowSpacing = 54;
    const scrollOffset = (time * state.currentLoopSpeed * 0.48) % arrowSpacing;
    ctx.strokeStyle = 'rgba(255, 245, 200, 0.28)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let d = scrollOffset; d < lp.totalLength; d += arrowSpacing) {
      const pt = lp.sample(d);
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.angle);
      ctx.beginPath();
      ctx.moveTo(-4, -5);
      ctx.lineTo(3, 0);
      ctx.lineTo(-4, 5);
      ctx.stroke();
      ctx.restore();
    }

    // Plaza centrale ensoleillée au milieu de la boucle
    const innerPad = 24;
    const innerR = {
      x: lr.x + innerPad,
      y: lr.y + innerPad,
      w: lr.w - innerPad * 2,
      h: lr.h - innerPad * 2,
      radius: Math.max(12, lr.radius - innerPad),
    };
    roundRect(ctx, innerR.x, innerR.y, innerR.w, innerR.h, innerR.radius);
    const plazaGrad = ctx.createLinearGradient(innerR.x, innerR.y, innerR.x, innerR.y + innerR.h);
    plazaGrad.addColorStop(0, '#FDF8EC');
    plazaGrad.addColorStop(1, '#EFE5CE');
    ctx.fillStyle = plazaGrad;
    ctx.fill();
    ctx.strokeStyle = '#E0D2B2';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Fontaine centrale animée
    const fx = innerR.x + innerR.w * 0.5;
    const fy = innerR.y + innerR.h * 0.5;
    ctx.fillStyle = '#D5C7A8';
    ctx.beginPath();
    ctx.ellipse(fx, fy + 2, 26, 20, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#48C4E0';
    ctx.beginPath();
    ctx.ellipse(fx, fy, 21, 15.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ondulations d'eau
    const ripple = (time * 0.9) % 1;
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.72 * (1 - ripple)})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(fx, fy, 5 + ripple * 14, 3.6 + ripple * 10, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(fx, fy, 3.5 + Math.sin(time * 6) * 0.8, 0, Math.PI * 2);
    ctx.fill();

    // Petites jardinières vertes sur la plaza
    const planters = [
      { x: innerR.x + 56, y: fy },
      { x: innerR.x + innerR.w - 56, y: fy },
    ];
    for (const pl of planters) {
      ctx.fillStyle = '#D4C29E';
      ctx.beginPath();
      ctx.ellipse(pl.x, pl.y + 1, 18, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4EBA79';
      ctx.beginPath();
      ctx.ellipse(pl.x - 4, pl.y, 10, 8, 0, 0, Math.PI * 2);
      ctx.ellipse(pl.x + 6, pl.y + 1, 9, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      // Petites fleurs jaunes/corail
      ctx.fillStyle = '#FFCF4D';
      ctx.beginPath();
      ctx.arc(pl.x - 6, pl.y - 2, 2.2, 0, Math.PI * 2);
      ctx.arc(pl.x + 7, pl.y, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Compteur discret des passagers restants en attente hors boucle
    const waitingCount = state.waitingQueue.length;
    if (waitingCount > 0) {
      const badgeX = fx;
      const badgeY = innerR.y + innerR.h - 14;
      ctx.fillStyle = 'rgba(42, 54, 72, 0.82)';
      roundRect(ctx, badgeX - 48, badgeY - 10, 96, 20, 10);
      ctx.fill();
      ctx.fillStyle = '#FFF9E8';
      ctx.font = '700 10.5px Nunito, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+${waitingCount} en file`, badgeX, badgeY + 0.5);
    }

    ctx.restore();
  }

  _drawStationQueue(ctx, layout, state, time) {
    // Arche d'entrée de la gare en haut de la boucle + aperçu des 6 prochains passagers !
    const ox = layout.queueOrigin.x;
    const oy = layout.queueOrigin.y;

    ctx.save();
    // Petit tapis d'entrée
    roundRect(ctx, ox - 84, oy - 15, 168, 30, 15);
    ctx.fillStyle = 'rgba(255, 249, 232, 0.94)';
    ctx.fill();
    ctx.strokeStyle = '#DDD0B1';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Label minimaliste ou aperçu pastilles couleur
    const preview = state.waitingQueue.slice(0, 6);
    if (preview.length > 0) {
      const spacing = 22;
      const startX = ox - ((preview.length - 1) * spacing) / 2;
      for (let i = 0; i < preview.length; i++) {
        const px = startX + i * spacing;
        const py = oy + Math.sin(time * 4 + i * 0.6) * 1.1;
        const col = BUS_COLORS[preview[i].color];
        ctx.fillStyle = col.main;
        ctx.beginPath();
        ctx.arc(px, py, i === 0 ? 8.5 : 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
        if (preview[i].vip) {
          ctx.fillStyle = '#FFD43B';
          ctx.beginPath();
          ctx.arc(px, py - 9, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Petite flèche vers la boucle
      ctx.fillStyle = '#526073';
      ctx.beginPath();
      ctx.moveTo(ox - 6, oy + 14);
      ctx.lineTo(ox + 6, oy + 14);
      ctx.lineTo(ox, oy + 21);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = '#3B6E52';
      ctx.font = '800 11px Nunito, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BOUCLE COMPLÈTE', ox, oy + 0.5);
    }
    ctx.restore();
  }

  _drawBoardingBays(ctx, layout, state, time) {
    const allFull = layout.bays.every((b) => b.bus !== null);
    const dangerPulse = allFull && state.deadlockTimer > 0;

    for (const bay of layout.bays) {
      ctx.save();
      // Fond de quai (asphalte plus sombre)
      roundRect(ctx, bay.x, bay.y, bay.w, bay.h, 14);
      ctx.fillStyle = '#363E4C';
      ctx.fill();

      // Bordure de quai (pulse rouge si embouteillage imminent)
      if (dangerPulse) {
        ctx.strokeStyle = `rgba(255, 78, 91, ${0.55 + 0.45 * Math.sin(time * 12)})`;
        ctx.lineWidth = 3.5;
      } else if (bay.bus && bay.bus.boardingFlash > 0) {
        const col = BUS_COLORS[bay.bus.color];
        ctx.strokeStyle = col.light;
        ctx.lineWidth = 3.5;
      } else {
        ctx.strokeStyle = 'rgba(255, 248, 231, 0.45)';
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 6]);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Marquage au sol si le quai est vide
      if (!bay.bus && !bay.reservedBy) {
        ctx.fillStyle = 'rgba(255, 248, 231, 0.2)';
        ctx.font = '800 13px Fredoka, Nunito, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`Q${bay.index + 1}`, bay.cx, bay.cy + 4);
        // Petit chevron montant vers la boucle
        ctx.strokeStyle = 'rgba(255, 248, 231, 0.22)';
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bay.cx - 8, bay.y + 20);
        ctx.lineTo(bay.cx, bay.y + 12);
        ctx.lineTo(bay.cx + 8, bay.y + 20);
        ctx.stroke();
      }

      // Petit auvent vitré d'arrêt de bus tout en haut du quai
      roundRect(ctx, bay.x + 8, bay.y - 6, bay.w - 16, 10, 5);
      ctx.fillStyle = '#38A3A5';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.restore();
    }
  }

  _drawParkingLot(ctx, layout, state, time) {
    const lot = layout.lot;
    ctx.save();

    // Base du parking
    roundRect(ctx, lot.x - 4, lot.y - 4, lot.w + 8, lot.h + 8, 12);
    ctx.fillStyle = '#2F3642';
    ctx.fill();

    // Intérieur grille
    roundRect(ctx, lot.x, lot.y, lot.w, lot.h, 8);
    ctx.fillStyle = '#434C5C';
    ctx.fill();

    // Lignes fines entre places
    ctx.strokeStyle = 'rgba(255, 248, 231, 0.14)';
    ctx.lineWidth = 1.5;
    for (let r = 1; r < lot.rows; r++) {
      const y = lot.y + r * lot.cellSize;
      ctx.beginPath();
      ctx.moveTo(lot.x + 6, y);
      ctx.lineTo(lot.x + lot.w - 6, y);
      ctx.stroke();
    }
    for (let c = 1; c < lot.cols; c++) {
      const x = lot.x + c * lot.cellSize;
      ctx.beginPath();
      ctx.moveTo(x, lot.y + 6);
      ctx.lineTo(x, lot.y + lot.h - 6);
      ctx.stroke();
    }

    // Plots/coins jaunes & noirs (détail pro hypercasual)
    const corners = [
      { x: lot.x - 2, y: lot.y - 2 },
      { x: lot.x + lot.w + 2, y: lot.y - 2 },
      { x: lot.x - 2, y: lot.y + lot.h + 2 },
      { x: lot.x + lot.w + 2, y: lot.y + lot.h + 2 },
    ];
    for (const pt of corners) {
      ctx.fillStyle = '#FFC42E';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2B303A';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Barrières en béton
    for (const bar of state.barriers) {
      const bx = lot.x + bar.col * lot.cellSize + 5;
      const by = lot.y + bar.row * lot.cellSize + 5;
      const bs = lot.cellSize - 10;
      const flash = bar.hitFlash && bar.hitFlash > 0;

      // Ombre
      roundRect(ctx, bx + 2, by + 5, bs, bs, 10);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fill();

      // Bloc béton
      roundRect(ctx, bx, by, bs, bs, 10);
      ctx.fillStyle = flash ? '#FF9AA2' : '#9AA4B2';
      ctx.fill();

      roundRect(ctx, bx + 3, by + 3, bs - 6, bs - 10, 7);
      ctx.fillStyle = flash ? '#FFCDD2' : '#C2CBD6';
      ctx.fill();

      // Bandes danger diagonales
      ctx.save();
      roundRect(ctx, bx + 6, by + bs * 0.34, bs - 12, bs * 0.3, 4);
      ctx.clip();
      ctx.fillStyle = '#FFC42E';
      ctx.fillRect(bx, by, bs, bs);
      ctx.fillStyle = '#2C333F';
      for (let i = -bs; i < bs * 2; i += 14) {
        ctx.beginPath();
        ctx.moveTo(bx + i, by + bs);
        ctx.lineTo(bx + i + 7, by + bs);
        ctx.lineTo(bx + i + 17, by);
        ctx.lineTo(bx + i + 10, by);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  _drawPreviews(ctx, layout, state, time) {
    const targetId = state.hoveredVehicleId || state.hintVehicleId;
    if (!targetId) return;
    const v = state.vehicles.find((veh) => veh.id === targetId && veh.state === 'parked');
    if (!v || v.blocked || v.frozen > 0) return;

    const b = getVehicleBounds(v, layout);
    const vec = DIR_VECTORS[v.dir];
    const col = v.revealed ? BUS_COLORS[v.color] : { main: '#FFD04D', light: '#FFE899' };

    let tx = b.cx;
    let ty = b.cy;
    if (v.dir === 'up') ty = layout.roadRing.top + 8;
    if (v.dir === 'down') ty = layout.roadRing.bottom - 8;
    if (v.dir === 'left') tx = layout.roadRing.left + 8;
    if (v.dir === 'right') tx = layout.roadRing.right - 8;

    ctx.save();
    ctx.strokeStyle = state.hoveredVehicleId === v.id ? col.light : 'rgba(255, 224, 125, 0.85)';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.setLineDash([8, 8]);
    ctx.lineDashOffset = -time * 38;
    ctx.beginPath();
    ctx.moveTo(b.cx + vec.dc * (b.w * 0.25), b.cy + vec.dr * (b.h * 0.25));
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.restore();
  }

  _drawParkedVehicle(ctx, v, layout, state, time) {
    const b = getVehicleBounds(v, layout);
    let ox = 0;
    let oy = 0;
    if (v.bumpTimer > 0) {
      const vec = DIR_VECTORS[v.dir];
      const kick = Math.sin(v.bumpTimer * Math.PI * 5) * Math.min(1, v.bumpTimer * 3) * 10;
      ox = vec.dc * kick;
      oy = vec.dr * kick;
    }

    const isHovered = state.hoveredVehicleId === v.id;
    const isHinted = state.hintVehicleId === v.id;
    const isVipTarget = state.vipSelectMode;

    ctx.save();
    ctx.translate(b.cx + ox, b.cy + oy);
    const angle = DIR_VECTORS[v.dir].angle;
    ctx.rotate(angle);

    const horiz = v.dir === 'left' || v.dir === 'right';
    const lenPx = horiz ? b.w : b.h;
    const widPx = horiz ? b.h : b.w;
    const lift = isHovered ? 1.045 : 1.0;
    const revealPop = v.revealAnim > 0 ? 1 + Math.sin(v.revealAnim * Math.PI) * 0.14 : 1;
    ctx.scale(lift * revealPop, lift * revealPop);

    this._drawBusSprite(ctx, {
      lenPx,
      widPx,
      colorKey: v.color,
      revealed: v.revealed,
      frozen: v.frozen,
      capacity: v.capacity,
      boarded: v.boarded || 0,
      showArrow: true,
      highlight: isHovered || isHinted || isVipTarget || (v.hitFlash && v.hitFlash > 0),
      highlightColor: v.hitFlash > 0 ? '#FF4E5B' : isVipTarget ? '#FFC42E' : '#FFFFFF',
      time,
      dimmed: false,
    });

    ctx.restore();
  }

  _drawBayBus(ctx, v, bay, state, time) {
    ctx.save();
    ctx.translate(bay.cx, bay.cy + 4);
    const pulse = v.boardingFlash > 0 ? 1 + v.boardingFlash * 0.08 : 1;
    ctx.scale(pulse, pulse);
    // Garé nez vers le haut (face à la boucle des passagers !)
    ctx.rotate(-Math.PI / 2);

    const lenPx = bay.h - 14;
    const widPx = Math.min(bay.w - 14, 48);

    this._drawBusSprite(ctx, {
      lenPx,
      widPx,
      colorKey: v.color,
      revealed: true,
      frozen: 0,
      capacity: v.capacity,
      boarded: v.boarded,
      showArrow: false,
      highlight: v.boardingFlash > 0,
      highlightColor: BUS_COLORS[v.color].light,
      time,
      showSeatDots: true,
    });

    ctx.restore();

    // Badge numérique compact (ex : 3/6) juste sous le pare-chocs arrière
    const col = BUS_COLORS[v.color];
    ctx.save();
    roundRect(ctx, bay.cx - 20, bay.y + bay.h - 18, 40, 17, 8.5);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = col.dark;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = col.dark;
    ctx.font = '800 10.5px Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${v.boarded}/${v.capacity}`, bay.cx, bay.y + bay.h - 9.2);
    ctx.restore();
  }

  _drawMovingVehicle(ctx, v, state, time) {
    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.rotate(v.angle);

    let scale = 1.0;
    if (v.state === 'vip_airlift') {
      scale = 1.08 + Math.sin(v.animT * Math.PI) * 0.28;
    } else if (v.type === 'coach') {
      scale = 0.88;
    }
    ctx.scale(scale, scale);

    const lenPx = v.state === 'leaving' ? 76 : v.type === 'van' ? 68 : v.type === 'bus' ? 84 : 98;
    const widPx = 42;

    this._drawBusSprite(ctx, {
      lenPx,
      widPx,
      colorKey: v.color,
      revealed: true,
      frozen: 0,
      capacity: v.capacity,
      boarded: v.boarded,
      showArrow: false,
      highlight: v.state === 'vip_airlift',
      highlightColor: '#FFD04D',
      time,
      showSeatDots: v.state === 'leaving',
    });

    // Petite hélice dorée animée pendant le transport aérien VIP !
    if (v.state === 'vip_airlift') {
      ctx.rotate(-v.angle);
      ctx.strokeStyle = 'rgba(255, 224, 125, 0.9)';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const a = time * 26 + (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 28, Math.sin(a) * 28);
        ctx.stroke();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * Dessine un bus jouet 2.5D poli orienté vers +X (avant à droite, arrière à gauche)
   */
  _drawBusSprite(ctx, opts) {
    const {
      lenPx,
      widPx,
      colorKey,
      revealed,
      frozen,
      capacity,
      boarded,
      showArrow,
      highlight,
      highlightColor,
      time,
      showSeatDots,
    } = opts;

    const palette = revealed
      ? BUS_COLORS[colorKey]
      : {
          main: '#5A6475',
          light: '#828E9F',
          dark: '#39414F',
          roof: '#6E798B',
          accent: '#D9E0E8',
          shape: 'circle',
        };

    const hl = lenPx / 2;
    const hw = widPx / 2;
    const r = Math.min(11, hw * 0.48);

    // Roues qui dépassent légèrement
    ctx.fillStyle = '#20252E';
    const wheelW = Math.max(9, lenPx * 0.14);
    const wheelPositions = [-hl * 0.56, hl * 0.52];
    for (const wx of wheelPositions) {
      roundRect(ctx, wx - wheelW / 2, -hw - 2.5, wheelW, 5, 2);
      ctx.fill();
      roundRect(ctx, wx - wheelW / 2, hw - 2.5, wheelW, 5, 2);
      ctx.fill();
    }

    // Ombre portée contact 2.5D
    roundRect(ctx, -hl + 2, -hw + 5, lenPx, widPx, r);
    ctx.fillStyle = 'rgba(15, 22, 34, 0.34)';
    ctx.fill();

    // Halo de surbrillance (hover / indice / erreur / VIP)
    if (highlight) {
      roundRect(ctx, -hl - 3.5, -hw - 3.5, lenPx + 7, widPx + 7, r + 3);
      ctx.strokeStyle = highlightColor;
      ctx.lineWidth = 3.2;
      ctx.stroke();
    }

    // Carrosserie inférieure (effet relief 3D)
    roundRect(ctx, -hl, -hw, lenPx, widPx, r);
    ctx.fillStyle = palette.dark;
    ctx.fill();

    // Corps principal
    roundRect(ctx, -hl, -hw - 1, lenPx - 2, widPx - 3, r);
    ctx.fillStyle = palette.main;
    ctx.fill();

    // Panneau de toit brillant
    const roofPadX = Math.max(7, lenPx * 0.13);
    const roofPadY = Math.max(5, widPx * 0.16);
    roundRect(ctx, -hl + roofPadX * 0.7, -hw + roofPadY - 1, lenPx - roofPadX * 1.9, widPx - roofPadY * 2 - 2, Math.max(6, r - 4));
    ctx.fillStyle = palette.roof;
    ctx.fill();

    // Reflet vitré de toit
    roundRect(ctx, -hl + roofPadX * 0.9, -hw + roofPadY + 1, lenPx - roofPadX * 2.4, (widPx - roofPadY * 2) * 0.36, 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.fill();

    // Pare-brise panoramique avant (+X)
    const wsW = Math.max(8, lenPx * 0.14);
    roundRect(ctx, hl - wsW - 5, -hw + 4.5, wsW, widPx - 11, 5);
    ctx.fillStyle = '#1E2A3A';
    ctx.fill();
    // Reflet bleu ciel sur le pare-brise
    ctx.fillStyle = 'rgba(150, 215, 255, 0.45)';
    ctx.beginPath();
    ctx.moveTo(hl - wsW - 2, -hw + 7);
    ctx.lineTo(hl - 7, -hw + 7);
    ctx.lineTo(hl - wsW - 2, 0);
    ctx.closePath();
    ctx.fill();

    // Phares avant
    ctx.fillStyle = '#FFF3B0';
    ctx.beginPath();
    ctx.roundRect(hl - 3.5, -hw + 6, 3.5, 6, 1.5);
    ctx.roundRect(hl - 3.5, hw - 14, 3.5, 6, 1.5);
    ctx.fill();

    // Feux arrière rouges
    ctx.fillStyle = '#FF3B4A';
    ctx.beginPath();
    ctx.roundRect(-hl + 0.5, -hw + 6, 2.5, 6, 1.2);
    ctx.roundRect(-hl + 0.5, hw - 14, 2.5, 6, 1.2);
    ctx.fill();

    // Contenu du toit : Mystère « ? », points de sièges, ou flèche directionnelle + symbole
    const centerX = -4;
    const centerY = -1.5;

    if (!revealed) {
      // Sangles de bâche mystère
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(centerX - 10, -hw + 6);
      ctx.lineTo(centerX - 10, hw - 8);
      ctx.moveTo(centerX + 8, -hw + 6);
      ctx.lineTo(centerX + 8, hw - 8);
      ctx.stroke();

      ctx.fillStyle = '#FFE07D';
      ctx.font = '800 20px Fredoka, Nunito, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', centerX, centerY + 1 + Math.sin(time * 4) * 1);
    } else if (showSeatDots) {
      // Grille de sièges sur le toit qui se remplit à chaque passager embarqué !
      const cols = 2;
      const rows = Math.ceil(capacity / cols);
      const spacingX = Math.min(11, (lenPx - 28) / Math.max(1, rows));
      const spacingY = 10.5;
      const startX = centerX - ((rows - 1) * spacingX) / 2;
      const startY = centerY - ((cols - 1) * spacingY) / 2;
      for (let i = 0; i < capacity; i++) {
        const rr = Math.floor(i / cols);
        const cc = i % cols;
        const sx = startX + rr * spacingX;
        const sy = startY + cc * spacingY;
        const filled = i < boarded;
        ctx.fillStyle = filled ? '#FFFFFF' : 'rgba(15, 25, 40, 0.35)';
        ctx.beginPath();
        ctx.arc(sx, sy, filled ? 4 : 3.4, 0, Math.PI * 2);
        ctx.fill();
        if (filled) {
          ctx.fillStyle = palette.dark;
          ctx.beginPath();
          ctx.arc(sx, sy, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      // Petit symbole géométrique discret (daltoniens) à l'arrière + flèche nette au centre
      drawColorShape(ctx, palette.shape, -hl + 14, centerY, 9.5, 'rgba(255,255,255,0.8)');

      if (showArrow) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(centerX - 6, centerY);
        ctx.lineTo(centerX + 9, centerY);
        ctx.moveTo(centerX + 3, centerY - 6);
        ctx.lineTo(centerX + 10, centerY);
        ctx.lineTo(centerX + 3, centerY + 6);
        ctx.stroke();
      }
    }

    // Couche de glace cristalline si le bus est gelé !
    if (frozen > 0) {
      roundRect(ctx, -hl - 1, -hw - 2, lenPx + 2, widPx + 2, r + 1);
      ctx.fillStyle = 'rgba(155, 232, 255, 0.52)';
      ctx.fill();
      ctx.strokeStyle = '#E8FAFF';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Reflet de givre diagonal
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-hl + 10, -hw + 5);
      ctx.lineTo(-hl + 22, hw - 7);
      ctx.moveTo(4, -hw + 5);
      ctx.lineTo(14, hw - 7);
      ctx.stroke();

      // Pastille nombre de départs requis pour dégeler
      ctx.fillStyle = '#0F4C81';
      ctx.beginPath();
      ctx.arc(centerX, centerY, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 11px Nunito, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`❄${frozen}`, centerX, centerY + 0.5);
    }
  }

  _drawPassenger(ctx, x, y, colorKey, vip, skin, hair, time, walkPhase = 0, scale = 1) {
    const col = BUS_COLORS[colorKey];
    const bob = Math.sin(time * 9 + walkPhase) * 1.4;
    const sway = Math.cos(time * 9 + walkPhase) * 1.2;

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // Ombre portée
    ctx.fillStyle = 'rgba(18, 28, 42, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 7, 8.5, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Corps / manteau coloré
    ctx.fillStyle = col.dark;
    ctx.beginPath();
    ctx.roundRect(-8, -2 + bob, 16, 11, 6);
    ctx.fill();

    ctx.fillStyle = col.main;
    ctx.beginPath();
    ctx.roundRect(-7.5, -3 + bob, 15, 10, 5.5);
    ctx.fill();

    // Petit symbole daltonien sur la veste
    drawColorShape(ctx, col.shape, 0, 2.2 + bob, 5.6, 'rgba(255,255,255,0.9)');

    // Tête chibi
    ctx.fillStyle = skin || '#FAD4B4';
    ctx.beginPath();
    ctx.arc(sway * 0.25, -7 + bob, 6.2, 0, Math.PI * 2);
    ctx.fill();

    // Cheveux / casquette assortie
    ctx.fillStyle = vip ? '#FFD43B' : hair || '#3A261A';
    ctx.beginPath();
    ctx.arc(sway * 0.25, -8.5 + bob, 6.1, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();

    // Couronne dorée scintillante pour les passagers VIP
    if (vip) {
      ctx.save();
      ctx.translate(sway * 0.25, -15 + bob);
      ctx.fillStyle = '#FFD43B';
      ctx.strokeStyle = '#B87B00';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-6, 3);
      ctx.lineTo(-7, -3);
      ctx.lineTo(-2.5, 0);
      ctx.lineTo(0, -5);
      ctx.lineTo(2.5, 0);
      ctx.lineTo(7, -3);
      ctx.lineTo(6, 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  _drawParticles(ctx, particles) {
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 'confetti') {
        ctx.fillRect(-p.size, -p.size * 0.45, p.size * 2, p.size * 0.9);
      } else if (p.shape === 'shard') {
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.lineTo(p.size * 0.8, p.size);
        ctx.lineTo(-p.size * 0.8, p.size * 0.7);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawFloatingTexts(ctx, texts) {
    for (const t of texts) {
      ctx.save();
      const alpha = Math.max(0, Math.min(1, (t.life / t.maxLife) * 1.6));
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${t.size || 16}px Fredoka, Nunito, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = 'rgba(22, 32, 46, 0.85)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color || '#FFFFFF';
      ctx.fillText(t.text, t.x, t.y);
      ctx.restore();
    }
  }
}
