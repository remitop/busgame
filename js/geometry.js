import { GAME_CONFIG, VEHICLE_TYPES } from './config.js';

/**
 * Paramétrisation par longueur d'arc d'un rectangle arrondi (stade / boucle)
 * Permet une vitesse constante et un espacement parfait des passagers dans les virages !
 */
export class RoundedLoopPath {
  constructor(x, y, width, height, radius) {
    this.x = x;
    this.y = y;
    this.w = width;
    this.h = height;
    this.r = Math.min(radius, width / 2, height / 2);

    const straightW = Math.max(0, this.w - 2 * this.r);
    const straightH = Math.max(0, this.h - 2 * this.r);
    const arcLen = 0.5 * Math.PI * this.r;

    // Sens horaire en partant de la ligne droite du haut (gauche -> droite)
    this.segments = [
      { type: 'line', len: straightW, x0: x + this.r, y0: y, x1: x + this.w - this.r, y1: y },
      { type: 'arc', len: arcLen, cx: x + this.w - this.r, cy: y + this.r, a0: -Math.PI / 2, a1: 0 },
      { type: 'line', len: straightH, x0: x + this.w, y0: y + this.r, x1: x + this.w, y1: y + this.h - this.r },
      { type: 'arc', len: arcLen, cx: x + this.w - this.r, cy: y + this.h - this.r, a0: 0, a1: Math.PI / 2 },
      // Ligne droite du bas (droite -> gauche, juste devant les quais !)
      { type: 'line', len: straightW, x0: x + this.w - this.r, y0: y + this.h, x1: x + this.r, y1: y + this.h },
      { type: 'arc', len: arcLen, cx: x + this.r, cy: y + this.h - this.r, a0: Math.PI / 2, a1: Math.PI },
      { type: 'line', len: straightH, x0: x, y0: y + this.h - this.r, x1: x, y1: y + this.r },
      { type: 'arc', len: arcLen, cx: x + this.r, cy: y + this.r, a0: Math.PI, a1: 1.5 * Math.PI },
    ];

    this.totalLength = 0;
    for (const seg of this.segments) {
      seg.start = this.totalLength;
      this.totalLength += seg.len;
      seg.end = this.totalLength;
    }

    // Repère utile : point d'entrée depuis la gare (centre de la ligne du haut)
    this.spawnDist = straightW * 0.5;
  }

  sample(dist) {
    let d = dist % this.totalLength;
    if (d < 0) d += this.totalLength;
    for (const seg of this.segments) {
      if (d <= seg.end || seg === this.segments[this.segments.length - 1]) {
        const local = Math.min(seg.len, Math.max(0, d - seg.start));
        const t = seg.len > 0 ? local / seg.len : 0;
        if (seg.type === 'line') {
          const x = seg.x0 + (seg.x1 - seg.x0) * t;
          const y = seg.y0 + (seg.y1 - seg.y0) * t;
          const angle = Math.atan2(seg.y1 - seg.y0, seg.x1 - seg.x0);
          return { x, y, angle, tx: Math.cos(angle), ty: Math.sin(angle) };
        }
        const a = seg.a0 + (seg.a1 - seg.a0) * t;
        const x = seg.cx + Math.cos(a) * this.r;
        const y = seg.cy + Math.sin(a) * this.r;
        const angle = a + Math.PI / 2;
        return { x, y, angle, tx: Math.cos(angle), ty: Math.sin(angle) };
      }
    }
    return { x: this.x + this.r, y: this.y, angle: 0, tx: 1, ty: 0 };
  }

  /**
   * Retourne la distance d'arc la plus proche d'un point X sur la ligne droite du bas
   */
  bottomDistForX(worldX) {
    const bottomSeg = this.segments[4];
    const clampedX = Math.max(bottomSeg.x1, Math.min(bottomSeg.x0, worldX));
    const ratio = (bottomSeg.x0 - clampedX) / Math.max(1, bottomSeg.x0 - bottomSeg.x1);
    return bottomSeg.start + ratio * bottomSeg.len;
  }
}

/**
 * Calcule la mise en page complète dans l'espace virtuel (540 x 920)
 */
export function computeLayout(level, bayCount = GAME_CONFIG.DEFAULT_BAYS) {
  const VW = GAME_CONFIG.VIRTUAL_WIDTH;
  const VH = GAME_CONFIG.VIRTUAL_HEIGHT;

  // Boucle des passagers (haut)
  const loopRect = {
    x: 44,
    y: 112,
    w: VW - 88,
    h: 132,
    radius: 62,
  };
  const loopPath = new RoundedLoopPath(
    loopRect.x,
    loopRect.y,
    loopRect.w,
    loopRect.h,
    loopRect.radius
  );

  // Quais d'embarquement (alignés juste sous la ligne droite du bas de la boucle)
  const bayAreaW = VW - 68;
  const bayGap = bayCount >= 5 ? 9 : 14;
  const bayW = Math.floor((bayAreaW - bayGap * (bayCount - 1)) / bayCount);
  const bayH = 82;
  const bayY = loopRect.y + loopRect.h + 32;
  const bayStartX = Math.floor((VW - (bayW * bayCount + bayGap * (bayCount - 1))) / 2);

  const bays = [];
  for (let i = 0; i < bayCount; i++) {
    const bx = bayStartX + i * (bayW + bayGap);
    const cx = bx + bayW / 2;
    const cy = bayY + bayH / 2;
    bays.push({
      index: i,
      x: bx,
      y: bayY,
      w: bayW,
      h: bayH,
      cx,
      cy,
      pickupDist: loopPath.bottomDistForX(cx),
      pickupX: cx,
      pickupY: loopRect.y + loopRect.h,
    });
  }

  // Zone de parking (bas, entre les quais et la barre de boosters)
  const maxLotW = VW - 84;
  const maxLotH = 382;
  const lotCenterY = 616;
  const cellSize = Math.floor(Math.min(maxLotW / level.cols, maxLotH / level.rows, 78));
  const lotW = cellSize * level.cols;
  const lotH = cellSize * level.rows;
  const lotX = Math.floor((VW - lotW) / 2);
  const lotY = Math.floor(lotCenterY - lotH / 2);

  const roadRing = {
    left: lotX - 24,
    right: lotX + lotW + 24,
    top: lotY - 24,
    bottom: lotY + lotH + 24,
    entryY: bayY + bayH + 20,
  };

  return {
    vw: VW,
    vh: VH,
    loopRect,
    loopPath,
    bayY,
    bayH,
    bayW,
    bays,
    lot: { x: lotX, y: lotY, w: lotW, h: lotH, rows: level.rows, cols: level.cols, cellSize },
    roadRing,
    queueOrigin: { x: VW / 2, y: loopRect.y - 30 },
  };
}

/**
 * Retourne la bounding box en coordonnées virtuelles d'un véhicule garé dans le parking.
 */
export function getVehicleBounds(v, layout) {
  const { x, y, cellSize } = layout.lot;
  const len = VEHICLE_TYPES[v.type].length;
  const horiz = v.dir === 'left' || v.dir === 'right';
  const pad = Math.max(4, Math.floor(cellSize * 0.08));
  const w = (horiz ? len * cellSize : cellSize) - pad * 2;
  const h = (horiz ? cellSize : len * cellSize) - pad * 2;
  const vx = x + v.col * cellSize + pad;
  const vy = y + v.row * cellSize + pad;
  return { x: vx, y: vy, w, h, cx: vx + w / 2, cy: vy + h / 2 };
}

/**
 * Chemin en polyligne lissée (segments + longueur cumulée) pour animer les bus
 */
export class PolylinePath {
  constructor(points) {
    this.points = points;
    this.cum = [0];
    this.totalLength = 0;
    for (let i = 1; i < points.length; i++) {
      const dx = points[i].x - points[i - 1].x;
      const dy = points[i].y - points[i - 1].y;
      const len = Math.hypot(dx, dy);
      if (len < 0.5) continue;
      this.totalLength += len;
      this.cum.push(this.totalLength);
    }
    // Filtre les points dupliqués consécutifs
    this.clean = [points[0]];
    this.cum = [0];
    this.totalLength = 0;
    for (let i = 1; i < points.length; i++) {
      const prev = this.clean[this.clean.length - 1];
      const d = Math.hypot(points[i].x - prev.x, points[i].y - prev.y);
      if (d > 1) {
        this.clean.push(points[i]);
        this.totalLength += d;
        this.cum.push(this.totalLength);
      }
    }
  }

  sample(dist) {
    const d = Math.max(0, Math.min(this.totalLength, dist));
    if (this.clean.length < 2) {
      const p = this.clean[0] || { x: 0, y: 0 };
      return { x: p.x, y: p.y, angle: 0 };
    }
    for (let i = 1; i < this.clean.length; i++) {
      if (d <= this.cum[i] || i === this.clean.length - 1) {
        const segLen = Math.max(0.001, this.cum[i] - this.cum[i - 1]);
        const t = (d - this.cum[i - 1]) / segLen;
        const p0 = this.clean[i - 1];
        const p1 = this.clean[i];
        return {
          x: p0.x + (p1.x - p0.x) * t,
          y: p0.y + (p1.y - p0.y) * t,
          angle: Math.atan2(p1.y - p0.y, p1.x - p0.x),
        };
      }
    }
    const last = this.clean[this.clean.length - 1];
    return { x: last.x, y: last.y, angle: 0 };
  }
}

/**
 * Construit une trajectoire fluide entre la place de parking d'un bus et un quai d'embarquement
 */
export function buildDispatchPath(v, layout, bay) {
  const b = getVehicleBounds(v, layout);
  const ring = layout.roadRing;
  const pts = [{ x: b.cx, y: b.cy }];

  // Sortie directe hors du parking selon la direction du bus
  let exitPt;
  if (v.dir === 'up') {
    exitPt = { x: b.cx, y: ring.top };
    pts.push(exitPt);
    // Monte directement ou passe par le couloir vers le quai
    pts.push({ x: b.cx, y: ring.entryY });
    pts.push({ x: bay.cx, y: ring.entryY });
    pts.push({ x: bay.cx, y: bay.cy });
  } else if (v.dir === 'left') {
    exitPt = { x: ring.left, y: b.cy };
    pts.push(exitPt);
    pts.push({ x: ring.left, y: ring.entryY });
    pts.push({ x: bay.cx, y: ring.entryY });
    pts.push({ x: bay.cx, y: bay.cy });
  } else if (v.dir === 'right') {
    exitPt = { x: ring.right, y: b.cy };
    pts.push(exitPt);
    pts.push({ x: ring.right, y: ring.entryY });
    pts.push({ x: bay.cx, y: ring.entryY });
    pts.push({ x: bay.cx, y: bay.cy });
  } else {
    // down : contourne par le côté le plus proche du quai
    exitPt = { x: b.cx, y: ring.bottom };
    pts.push(exitPt);
    const goLeft = Math.abs(b.cx - ring.left) + Math.abs(bay.cx - ring.left) <=
                   Math.abs(b.cx - ring.right) + Math.abs(bay.cx - ring.right);
    const sideX = goLeft ? ring.left : ring.right;
    pts.push({ x: sideX, y: ring.bottom });
    pts.push({ x: sideX, y: ring.entryY });
    pts.push({ x: bay.cx, y: ring.entryY });
    pts.push({ x: bay.cx, y: bay.cy });
  }

  // Arrondi léger des coins via subdivision Chaikin (1 passe suffit pour des virages doux)
  return new PolylinePath(smoothCorners(pts, 2));
}

function smoothCorners(pts, iterations = 1) {
  let curr = pts;
  for (let it = 0; it < iterations; it++) {
    if (curr.length < 3) return curr;
    const next = [curr[0]];
    for (let i = 0; i < curr.length - 1; i++) {
      const a = curr[i];
      const b = curr[i + 1];
      if (i > 0) {
        next.push({ x: a.x * 0.78 + b.x * 0.22, y: a.y * 0.78 + b.y * 0.22 });
      }
      if (i < curr.length - 2) {
        next.push({ x: a.x * 0.22 + b.x * 0.78, y: a.y * 0.22 + b.y * 0.78 });
      }
    }
    next.push(curr[curr.length - 1]);
    curr = next;
  }
  return curr;
}
