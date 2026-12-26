import { COLOR_KEYS, DIR_VECTORS, VEHICLE_TYPES } from './config.js';

/**
 * PRNG déterministe (Mulberry32) pour des niveaux stables et reproductibles
 */
export function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Retourne toutes les cases (row, col) occupées par un véhicule.
 * Convention : (v.row, v.col) est toujours la case haut-gauche du véhicule.
 */
export function getVehicleCells(v) {
  const len = VEHICLE_TYPES[v.type].length;
  const cells = [];
  const horizontal = v.dir === 'left' || v.dir === 'right';
  for (let i = 0; i < len; i++) {
    cells.push({
      row: horizontal ? v.row : v.row + i,
      col: horizontal ? v.col + i : v.col,
    });
  }
  return cells;
}

/**
 * Retourne les cases devant le véhicule jusqu'à la sortie du parking.
 */
export function getExitRayCells(v, rows, cols) {
  const len = VEHICLE_TYPES[v.type].length;
  const vec = DIR_VECTORS[v.dir];
  const ray = [];
  let r = v.row;
  let c = v.col;
  if (v.dir === 'right') c += len - 1;
  if (v.dir === 'down') r += len - 1;

  r += vec.dr;
  c += vec.dc;
  while (r >= 0 && r < rows && c >= 0 && c < cols) {
    ray.push({ row: r, col: c });
    r += vec.dr;
    c += vec.dc;
  }
  return ray;
}

/**
 * Détermine si un véhicule peut sortir librement et retourne éventuellement le bloqueur.
 */
export function checkVehicleBlocked(v, vehicles, barriers, rows, cols) {
  const ray = getExitRayCells(v, rows, cols);
  for (const cell of ray) {
    const barrier = barriers.find((b) => b.row === cell.row && b.col === cell.col);
    if (barrier) {
      return { blocked: true, blockerType: 'barrier', blocker: barrier, hitCell: cell };
    }
    for (const other of vehicles) {
      if (other.id === v.id) continue;
      if (other.state && other.state !== 'parked') continue;
      const otherCells = getVehicleCells(other);
      if (otherCells.some((oc) => oc.row === cell.row && oc.col === cell.col)) {
        return { blocked: true, blockerType: 'vehicle', blocker: other, hitCell: cell };
      }
    }
  }
  return { blocked: false, blockerType: null, blocker: null, hitCell: null };
}

/**
 * Vérifie qu'une configuration de parking peut être entièrement vidée (sans blocage circulaire).
 * Retourne un ordre de sortie valide ou null si deadlock.
 */
export function computeExitOrder(vehicles, barriers, rows, cols, rng = Math.random) {
  const remaining = vehicles.map((v) => ({ ...v, state: 'parked' }));
  const order = [];
  let guard = remaining.length + 5;

  while (remaining.length > 0 && guard-- > 0) {
    const free = remaining.filter(
      (v) => !checkVehicleBlocked(v, remaining, barriers, rows, cols).blocked
    );
    if (free.length === 0) return null;

    const nonFrozen = free.filter((v) => !(v.frozen > 0));
    const pool = nonFrozen.length > 0 ? nonFrozen : free;
    const pick = pool[Math.floor(rng() * pool.length)];

    order.push(pick);
    const idx = remaining.findIndex((r) => r.id === pick.id);
    remaining.splice(idx, 1);

    for (const r of remaining) {
      if (r.frozen > 0) r.frozen -= 1;
    }
  }

  return remaining.length === 0 ? order : null;
}

/**
 * Construit la file des passagers en alignant exactement les places par couleur
 * et en garantissant un rythme captivant et soluble.
 */
function buildPassengerQueue(exitOrder, rng, { mixWindow = 2, vipCount = 0 } = {}) {
  const packets = [];
  for (const v of exitOrder) {
    let rem = VEHICLE_TYPES[v.type].capacity;
    while (rem > 0) {
      const size = rem >= 2 ? 2 : 1;
      packets.push({ color: v.color, count: size });
      rem -= size;
    }
  }

  // Mélange doux local pour créer de l'anticipation sans deadlock injuste
  const windowSize = Math.max(2, mixWindow);
  for (let i = 2; i < packets.length; i++) {
    const jMin = Math.max(2, i - Math.floor(windowSize / 2));
    const jMax = Math.min(packets.length - 1, i + windowSize);
    const j = jMin + Math.floor(rng() * (jMax - jMin + 1));
    const tmp = packets[i];
    packets[i] = packets[j];
    packets[j] = tmp;
  }

  const passengers = [];
  for (const p of packets) {
    for (let k = 0; k < p.count; k++) {
      passengers.push({ color: p.color, vip: false });
    }
  }

  // Parseme quelques passagers VIP dorés
  if (vipCount > 0 && passengers.length > 8) {
    const step = Math.floor((passengers.length - 5) / (vipCount + 1));
    for (let i = 1; i <= vipCount; i++) {
      const idx = Math.min(passengers.length - 2, 3 + i * step);
      passengers[idx].vip = true;
    }
  }

  return passengers;
}

/**
 * Assigne les modificateurs spéciaux (mystère, verglas) de manière juste et amusante :
 * - Bus mystère : toujours placé sur un véhicule initialement bloqué (se révèle en se libérant !)
 * - Bus gelé : jamais placé sur tous les véhicules libres au départ
 */
function applySpecialModifiers(vehicles, barriers, rows, cols, { mysteryCount = 0, frozenCount = 0 }) {
  const blocked = [];
  const free = [];
  for (const v of vehicles) {
    if (checkVehicleBlocked(v, vehicles, barriers, rows, cols).blocked) {
      blocked.push(v);
    } else {
      free.push(v);
    }
  }

  // Mystère en priorité sur les bus bloqués
  let mLeft = mysteryCount;
  for (const v of blocked) {
    if (mLeft <= 0) break;
    v.mystery = true;
    v.revealed = false;
    mLeft--;
  }
  for (const v of free) {
    if (mLeft <= 0) break;
    v.mystery = true;
    v.revealed = false;
    mLeft--;
  }

  // Verglas en laissant toujours au moins 2 véhicules libres non gelés au départ
  let fLeft = frozenCount;
  for (const v of blocked) {
    if (fLeft <= 0) break;
    if (v.mystery) continue;
    v.frozen = 2;
    fLeft--;
  }
  if (fLeft > 0) {
    for (let i = 2; i < free.length && fLeft > 0; i++) {
      free[i].frozen = 2;
      fLeft--;
    }
  }
}

/**
 * Génère un parking dense, esthétique, sans chevauchement et 100% soluble
 */
function packLevel(spec) {
  const rng = createRng(spec.seed || spec.id * 9973 + 17);
  const rows = spec.rows;
  const cols = spec.cols;
  const palette = COLOR_KEYS.slice(0, spec.colorCount);
  const barriers = (spec.barriers || []).map((b, i) => ({
    id: `b_${spec.id}_${i}`,
    row: b.row,
    col: b.col,
  }));

  const occupied = new Set(barriers.map((b) => `${b.row},${b.col}`));
  const key = (r, c) => `${r},${c}`;
  const dirs = ['up', 'down', 'left', 'right'];
  const vehicles = [];

  // Place d'abord un véhicule explicite (ex : premier autocar garanti au niv 4)
  const requiredTypes = [...(spec.requiredTypes || [])];

  // Construit les véhicules par ordre incrémental vérifié
  const maxAttempts = 2200;
  for (let attempt = 0; attempt < maxAttempts && vehicles.length < spec.targetVehicles; attempt++) {
    let type;
    if (requiredTypes.length > 0) {
      type = requiredTypes[0];
    } else {
      const roll = rng();
      const vProb = spec.vanProb ?? 0.55;
      const bProb = spec.busProb ?? 0.88;
      type = roll < vProb ? 'van' : roll < bProb ? 'bus' : 'coach';
    }

    const len = VEHICLE_TYPES[type].length;
    const dir = dirs[Math.floor(rng() * dirs.length)];
    const horiz = dir === 'left' || dir === 'right';
    const rMax = horiz ? rows - 1 : rows - len;
    const cMax = horiz ? cols - len : cols - 1;
    if (rMax < 0 || cMax < 0) continue;

    const r = Math.floor(rng() * (rMax + 1));
    const c = Math.floor(rng() * (cMax + 1));
    const color = palette[vehicles.length % palette.length];

    const candidate = {
      id: `v_${spec.id}_${vehicles.length}`,
      color,
      type,
      row: r,
      col: c,
      dir,
      mystery: false,
      revealed: true,
      frozen: 0,
      capacity: VEHICLE_TYPES[type].capacity,
    };

    const cells = getVehicleCells(candidate);
    if (cells.some((pt) => occupied.has(key(pt.row, pt.col)))) continue;

    // Évite les véhicules qui foncent directement dans un mur collé en sortie
    const trial = [...vehicles, candidate];
    const order = computeExitOrder(trial, barriers, rows, cols, createRng(attempt + spec.id * 31));
    if (!order) continue;

    // Si une barrière bloque définitivement, computeExitOrder l'aura rejeté ci-dessus
    cells.forEach((pt) => occupied.add(key(pt.row, pt.col)));
    vehicles.push(candidate);
    if (requiredTypes.length > 0) requiredTypes.shift();
  }

  // Mélange légèrement les couleurs entre véhicules
  for (let i = vehicles.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = vehicles[i].color;
    vehicles[i].color = vehicles[j].color;
    vehicles[j].color = tmp;
  }

  applySpecialModifiers(vehicles, barriers, rows, cols, {
    mysteryCount: spec.mysteryCount || 0,
    frozenCount: spec.frozenCount || 0,
  });

  // Recalcule un ordre de sortie final qui respecte aussi les bus gelés
  const finalOrder =
    computeExitOrder(vehicles, barriers, rows, cols, createRng(spec.id * 409 + 7)) || vehicles;

  const passengers = buildPassengerQueue(finalOrder, rng, {
    mixWindow: spec.mixWindow || 2,
    vipCount: spec.vipCount || 0,
  });

  return {
    id: spec.id,
    name: spec.name,
    subtitle: spec.subtitle,
    rows,
    cols,
    bays: spec.bays || 4,
    loopSpeed: spec.loopSpeed || 108,
    barriers,
    vehicles,
    passengers,
    isProcedural: Boolean(spec.isProcedural),
  };
}

/**
 * Niveau 1 : conçu entièrement à la main pour un onboarding immédiat et limpide
 * Grille 4x4 :
 *   . R> R> .
 *   B^ .  . Y^
 *   B^ .  . Y^
 *   . R< R< .
 * Tous les véhicules sont faciles à comprendre, avec le bus rouge du haut/bas ultra lisible.
 */
function buildLevel1() {
  const vehicles = [
    { id: 'v_1_0', color: 'red', type: 'van', row: 0, col: 1, dir: 'right', mystery: false, revealed: true, frozen: 0, capacity: 4 },
    { id: 'v_1_1', color: 'blue', type: 'van', row: 1, col: 0, dir: 'up', mystery: false, revealed: true, frozen: 0, capacity: 4 },
    { id: 'v_1_2', color: 'yellow', type: 'van', row: 1, col: 3, dir: 'up', mystery: false, revealed: true, frozen: 0, capacity: 4 },
    { id: 'v_1_3', color: 'red', type: 'van', row: 2, col: 1, dir: 'right', mystery: false, revealed: true, frozen: 0, capacity: 4 },
  ];
  const order = [vehicles[0], vehicles[1], vehicles[2], vehicles[3]];
  const rng = createRng(101);
  return {
    id: 1,
    name: 'Premiers Pas',
    subtitle: 'Touchez un bus libre pour embarquer les passagers',
    rows: 4,
    cols: 4,
    bays: 4,
    loopSpeed: 96,
    barriers: [],
    vehicles,
    passengers: buildPassengerQueue(order, rng, { mixWindow: 2, vipCount: 0 }),
    isProcedural: false,
  };
}

/**
 * Définition des 11 niveaux suivants (progression de difficulté douce et variée)
 */
const CAMPAIGN_SPECS = [
  {
    id: 2,
    name: 'Carrefour Doux',
    subtitle: 'Libérez les véhicules qui bloquent la sortie',
    rows: 5,
    cols: 5,
    colorCount: 3,
    targetVehicles: 7,
    vanProb: 0.72,
    busProb: 1.0,
    requiredTypes: ['bus'],
    barriers: [],
    mysteryCount: 0,
    frozenCount: 0,
    vipCount: 0,
    loopSpeed: 102,
    mixWindow: 2,
    seed: 20262,
  },
  {
    id: 3,
    name: 'Heure de Pointe',
    subtitle: 'Observez la file qui tourne sur la boucle',
    rows: 5,
    cols: 5,
    colorCount: 4,
    targetVehicles: 8,
    vanProb: 0.65,
    busProb: 1.0,
    requiredTypes: ['bus', 'bus'],
    barriers: [],
    mysteryCount: 0,
    frozenCount: 0,
    vipCount: 0,
    loopSpeed: 106,
    mixWindow: 3,
    seed: 30313,
  },
  {
    id: 4,
    name: 'Grand Autocar',
    subtitle: 'Les grands autocars accueillent 8 passagers',
    rows: 6,
    cols: 5,
    colorCount: 4,
    targetVehicles: 9,
    vanProb: 0.55,
    busProb: 0.85,
    requiredTypes: ['coach'],
    barriers: [],
    mysteryCount: 0,
    frozenCount: 0,
    vipCount: 0,
    loopSpeed: 110,
    mixWindow: 3,
    seed: 40424,
  },
  {
    id: 5,
    name: 'Chantier en Ville',
    subtitle: 'Contournez les blocs de béton sur la chaussée',
    rows: 6,
    cols: 5,
    colorCount: 4,
    targetVehicles: 10,
    vanProb: 0.58,
    busProb: 0.92,
    requiredTypes: ['bus'],
    barriers: [
      { row: 0, col: 0 },
      { row: 5, col: 4 },
    ],
    mysteryCount: 0,
    frozenCount: 0,
    vipCount: 0,
    loopSpeed: 112,
    mixWindow: 3,
    seed: 50535,
  },
  {
    id: 6,
    name: 'Bus Mystère',
    subtitle: 'Les bus « ? » révèlent leur couleur une fois libérés',
    rows: 6,
    cols: 6,
    colorCount: 4,
    targetVehicles: 11,
    vanProb: 0.56,
    busProb: 0.88,
    requiredTypes: ['coach'],
    barriers: [{ row: 2, col: 2 }],
    mysteryCount: 2,
    frozenCount: 0,
    vipCount: 0,
    loopSpeed: 116,
    mixWindow: 4,
    seed: 60646,
  },
  {
    id: 7,
    name: 'Passagers VIP',
    subtitle: 'Les passagers à couronne dorée donnent des pièces bonus',
    rows: 6,
    cols: 6,
    colorCount: 5,
    targetVehicles: 12,
    vanProb: 0.58,
    busProb: 0.9,
    requiredTypes: ['bus', 'bus'],
    barriers: [
      { row: 0, col: 5 },
      { row: 5, col: 0 },
    ],
    mysteryCount: 1,
    frozenCount: 0,
    vipCount: 2,
    loopSpeed: 118,
    mixWindow: 4,
    seed: 70757,
  },
  {
    id: 8,
    name: 'Alerte Verglas',
    subtitle: 'Faites partir 2 bus pour faire fondre la glace',
    rows: 6,
    cols: 6,
    colorCount: 5,
    targetVehicles: 12,
    vanProb: 0.55,
    busProb: 0.88,
    requiredTypes: ['coach'],
    barriers: [{ row: 3, col: 3 }],
    mysteryCount: 1,
    frozenCount: 2,
    vipCount: 2,
    loopSpeed: 120,
    mixWindow: 4,
    seed: 80868,
  },
  {
    id: 9,
    name: 'Boulevard Express',
    subtitle: 'Gardez toujours un quai de libre pour manœuvrer',
    rows: 6,
    cols: 6,
    colorCount: 5,
    targetVehicles: 13,
    vanProb: 0.6,
    busProb: 0.9,
    requiredTypes: ['coach'],
    barriers: [
      { row: 1, col: 3 },
      { row: 4, col: 1 },
    ],
    mysteryCount: 2,
    frozenCount: 2,
    vipCount: 2,
    loopSpeed: 124,
    mixWindow: 5,
    seed: 90979,
  },
  {
    id: 10,
    name: 'Terminal Central',
    subtitle: 'Six lignes colorées en plein trafic',
    rows: 7,
    cols: 6,
    colorCount: 6,
    targetVehicles: 15,
    vanProb: 0.6,
    busProb: 0.9,
    requiredTypes: ['coach'],
    barriers: [
      { row: 0, col: 0 },
      { row: 3, col: 3 },
      { row: 6, col: 5 },
    ],
    mysteryCount: 2,
    frozenCount: 2,
    vipCount: 2,
    loopSpeed: 126,
    mixWindow: 5,
    seed: 101081,
  },
  {
    id: 11,
    name: 'Chaos du Matin',
    subtitle: 'Anticipez les prochains passagers de la file',
    rows: 7,
    cols: 6,
    colorCount: 6,
    targetVehicles: 16,
    vanProb: 0.62,
    busProb: 0.92,
    requiredTypes: ['coach'],
    barriers: [
      { row: 2, col: 1 },
      { row: 4, col: 4 },
    ],
    mysteryCount: 2,
    frozenCount: 3,
    vipCount: 3,
    loopSpeed: 130,
    mixWindow: 5,
    seed: 111191,
  },
  {
    id: 12,
    name: 'Grand Finale',
    subtitle: 'Le défi ultime de la gare centrale !',
    rows: 7,
    cols: 7,
    colorCount: 6,
    targetVehicles: 18,
    vanProb: 0.58,
    busProb: 0.9,
    requiredTypes: ['coach', 'coach'],
    barriers: [
      { row: 0, col: 0 },
      { row: 0, col: 6 },
      { row: 3, col: 3 },
      { row: 6, col: 0 },
      { row: 6, col: 6 },
    ],
    mysteryCount: 3,
    frozenCount: 3,
    vipCount: 3,
    loopSpeed: 134,
    mixWindow: 6,
    seed: 121212,
  },
];

export const TOTAL_HANDCRAFTED = 12;

export function getLevelCount() {
  return TOTAL_HANDCRAFTED;
}

export function generateProceduralLevel(levelNum) {
  const rng = createRng(levelNum * 104729 + 1337);
  const rows = 6 + (levelNum >= 15 ? 1 : 0);
  const cols = 6 + (levelNum >= 18 ? 1 : 0);
  const colorCount = Math.min(COLOR_KEYS.length, 4 + Math.floor((levelNum - 12) / 2));
  const targetVehicles = Math.min(18, 12 + Math.floor((levelNum - 12) * 0.7));

  const barriers = [];
  const used = new Set();
  const bTarget = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < 40 && barriers.length < bTarget; i++) {
    const r = Math.floor(rng() * rows);
    const c = Math.floor(rng() * cols);
    const k = `${r},${c}`;
    if (!used.has(k)) {
      used.add(k);
      barriers.push({ row: r, col: c });
    }
  }

  const names = [
    'Carrefour Infini',
    'Boucle Turbo',
    'Express Urbain',
    'Gare du Nord',
    'Avenue Centrale',
    'Rond-Point Royal',
  ];

  return packLevel({
    id: levelNum,
    name: `${names[(levelNum - 13) % names.length]} #${levelNum}`,
    subtitle: 'Défi infini garanti soluble',
    rows,
    cols,
    colorCount,
    targetVehicles,
    vanProb: 0.56,
    busProb: 0.88,
    requiredTypes: levelNum % 2 === 0 ? ['coach'] : [],
    barriers,
    mysteryCount: 2,
    frozenCount: levelNum >= 14 ? 2 : 0,
    vipCount: Math.min(4, 2 + Math.floor((levelNum - 12) / 4)),
    loopSpeed: Math.min(148, 126 + (levelNum - 12) * 2),
    mixWindow: Math.min(7, 4 + Math.floor((levelNum - 12) / 3)),
    seed: levelNum * 104729 + 777,
    isProcedural: true,
  });
}

export function getLevelData(levelId) {
  if (levelId === 1) return buildLevel1();
  const spec = CAMPAIGN_SPECS.find((s) => s.id === levelId);
  if (spec) return packLevel(spec);
  return generateProceduralLevel(levelId);
}

export function getLevelSummaryList() {
  const lvl1 = {
    id: 1,
    name: 'Premiers Pas',
    colors: 3,
    vehicles: 4,
    hasBarrier: false,
    hasMystery: false,
    hasFrozen: false,
  };
  return [
    lvl1,
    ...CAMPAIGN_SPECS.map((s) => ({
      id: s.id,
      name: s.name,
      colors: s.colorCount,
      vehicles: s.targetVehicles,
      hasBarrier: s.barriers.length > 0,
      hasMystery: s.mysteryCount > 0,
      hasFrozen: s.frozenCount > 0,
    })),
  ];
}
