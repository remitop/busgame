/**
 * Configuration globale de Bus Loop Fever
 * Palette lumineuse haute lisibilité + symboles géométriques (accessibilité daltoniens)
 */

export const BUS_COLORS = {
  red: {
    id: 'red',
    name: 'Rouge',
    main: '#FF4E5B',
    light: '#FF7D87',
    dark: '#C92A38',
    roof: '#FF636F',
    accent: '#FFD6D9',
    shirt: '#FF3B4A',
    shape: 'circle',
  },
  blue: {
    id: 'blue',
    name: 'Bleu',
    main: '#2E8BFF',
    light: '#6FB0FF',
    dark: '#1458C2',
    roof: '#479CFF',
    accent: '#D6E9FF',
    shirt: '#1F7DF5',
    shape: 'triangle',
  },
  yellow: {
    id: 'yellow',
    name: 'Jaune',
    main: '#FFC42E',
    light: '#FFE07D',
    dark: '#C98A08',
    roof: '#FFD04D',
    accent: '#FFF4C9',
    shirt: '#FFB800',
    shape: 'star',
  },
  green: {
    id: 'green',
    name: 'Vert',
    main: '#26C473',
    light: '#69E2A0',
    dark: '#108B4D',
    roof: '#3BD484',
    accent: '#CFFAE1',
    shirt: '#1EB566',
    shape: 'square',
  },
  purple: {
    id: 'purple',
    name: 'Violet',
    main: '#9B5DE5',
    light: '#C194F7',
    dark: '#6A2EB5',
    roof: '#AA70EE',
    accent: '#ECDDFD',
    shirt: '#8E49E0',
    shape: 'diamond',
  },
  orange: {
    id: 'orange',
    name: 'Corail',
    main: '#FF8533',
    light: '#FFB07A',
    dark: '#C9560A',
    roof: '#FF9852',
    accent: '#FFE3CE',
    shirt: '#F5731D',
    shape: 'hex',
  },
};

export const COLOR_KEYS = Object.keys(BUS_COLORS);

export const VEHICLE_TYPES = {
  van: {
    id: 'van',
    length: 2, // cases occupées
    capacity: 4,
    label: 'Navette',
    speed: 620,
  },
  bus: {
    id: 'bus',
    length: 3,
    capacity: 6,
    label: 'Bus',
    speed: 560,
  },
  coach: {
    id: 'coach',
    length: 4,
    capacity: 8,
    label: 'Autocar',
    speed: 500,
  },
};

export const GAME_CONFIG = {
  DEFAULT_BAYS: 4,
  MAX_BAYS: 5,
  MAX_LOOP_PASSENGERS: 24,
  LOOP_BASE_SPEED: 108, // px/s sur l'espace virtuel (540x920)
  PASSENGER_SPACING: 32, // espacement minimal le long de la boucle
  BOARD_COOLDOWN: 0.14, // délai minimal entre 2 embarquements sur le même bus
  VIRTUAL_WIDTH: 540,
  VIRTUAL_HEIGHT: 920,
  STORAGE_KEY: 'bus_loop_fever_save_v1',
  BOOSTER_COSTS: {
    extraBay: 80,
    shuffle: 60,
    vip: 120,
  },
  REWARDS: {
    levelBase: 45,
    levelPerIndex: 8,
    starBonus: 15,
    vipBonus: 20,
  },
};

export const DIR_VECTORS = {
  up: { dr: -1, dc: 0, angle: -Math.PI / 2 },
  down: { dr: 1, dc: 0, angle: Math.PI / 2 },
  left: { dr: 0, dc: -1, angle: Math.PI },
  right: { dr: 0, dc: 1, angle: 0 },
};

export const SKIN_TONES = ['#FAD4B4', '#E8B892', '#C6865B', '#8D5524', '#FFDFC4'];
export const HAIR_COLORS = ['#2C1E1A', '#5C3A21', '#B56B2A', '#E0B454', '#1A1A22', '#7D3224'];
