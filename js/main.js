import { BusLoopGame } from './game.js';

const canvas = document.getElementById('game-canvas');
const hud = document.getElementById('hud');
const boosterDock = document.getElementById('booster-dock');
const levelTip = document.getElementById('level-tip');

const overlayMenu = document.getElementById('overlay-menu');
const overlayLevels = document.getElementById('overlay-levels');
const overlayVictory = document.getElementById('overlay-victory');
const overlayGameover = document.getElementById('overlay-gameover');

const hudLevelNum = document.getElementById('hud-level-num');
const hudProgressFill = document.getElementById('hud-progress-fill');
const hudProgressText = document.getElementById('hud-progress-text');
const hudCoinsText = document.getElementById('hud-coins-text');

const btnSpeed = document.getElementById('btn-speed');
const btnSfx = document.getElementById('btn-sfx');
const btnMusic = document.getElementById('btn-music');
const btnMenuSound = document.getElementById('btn-menu-sound');

const btnPlayLevel = document.getElementById('btn-play-level');
const menuCoins = document.getElementById('menu-coins');
const menuStars = document.getElementById('menu-stars');
const menuStarsMax = document.getElementById('menu-stars-max');

const levelsGrid = document.getElementById('levels-grid');
const badgeBay = document.getElementById('badge-bay');
const badgeShuffle = document.getElementById('badge-shuffle');
const badgeVip = document.getElementById('badge-vip');
const btnBoosterBay = document.getElementById('btn-booster-bay');
const btnBoosterVip = document.getElementById('btn-booster-vip');

const victoryStars = document.getElementById('victory-stars');
const victoryTitle = document.getElementById('victory-title');
const victorySub = document.getElementById('victory-sub');
const victoryReward = document.getElementById('victory-reward');
const btnRescueBay = document.getElementById('btn-rescue-bay');

let lastTipKey = '';
let levelsModalOpen = false;

function updateBoosterBadge(el, stock, cost) {
  if (stock > 0) {
    el.textContent = String(stock);
    el.classList.remove('cost');
  } else {
    el.textContent = `${cost}`;
    el.classList.add('cost');
  }
}

function showTip(text, key) {
  if (!text || lastTipKey === key) return;
  lastTipKey = key;
  levelTip.textContent = text;
  levelTip.classList.remove('hidden');
  // Relance l'animation CSS proprement
  levelTip.style.animation = 'none';
  void levelTip.offsetWidth;
  levelTip.style.animation = '';
}

function renderLevelsGrid(state) {
  levelsGrid.innerHTML = '';
  for (const lvl of state.levels) {
    const unlocked = lvl.id <= state.unlockedLevel;
    const isCurrent = lvl.id === state.levelId;
    const earned = state.stars[lvl.id] || 0;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `level-tile${isCurrent ? ' current' : ''}`;
    btn.disabled = !unlocked;

    const tags = [];
    if (lvl.hasBarrier) tags.push('🚧');
    if (lvl.hasMystery) tags.push('❓');
    if (lvl.hasFrozen) tags.push('❄');

    const starStr = unlocked ? '★'.repeat(earned) + '☆'.repeat(3 - earned) : '🔒';

    btn.innerHTML = `
      <span class="level-tile-num">${lvl.id}</span>
      <span class="level-tile-stars">${starStr}</span>
      <span class="level-tile-tags">${tags.join(' ') || '&nbsp;'}</span>
    `;

    btn.addEventListener('click', () => {
      levelsModalOpen = false;
      overlayLevels.classList.add('hidden');
      lastTipKey = '';
      game.startGame(lvl.id);
    });

    levelsGrid.appendChild(btn);
  }
}

function syncUI(state) {
  const inPlay = state.mode === 'playing';
  hud.classList.toggle('hidden', state.mode === 'menu');
  boosterDock.classList.toggle('hidden', !inPlay);

  overlayMenu.classList.toggle('hidden', state.mode !== 'menu' || levelsModalOpen);
  overlayLevels.classList.toggle('hidden', !levelsModalOpen);
  overlayVictory.classList.toggle('hidden', state.mode !== 'victory');
  overlayGameover.classList.toggle('hidden', state.mode !== 'gameover');

  // HUD
  hudLevelNum.textContent = state.isProcedural ? `∞ ${state.levelId}` : `Niv. ${state.levelId}`;
  const pct = state.total > 0 ? Math.min(100, (state.boarded / state.total) * 100) : 0;
  hudProgressFill.style.width = `${pct}%`;
  hudProgressText.textContent = `${state.boarded}/${state.total}`;
  hudCoinsText.textContent = String(state.coins);

  btnSpeed.textContent = `${state.speedMult}×`;
  btnSpeed.classList.toggle('active', state.speedMult === 2);
  btnSfx.classList.toggle('muted', !state.sfx);
  btnMusic.classList.toggle('muted', !state.music);
  btnMenuSound.textContent = state.sfx ? 'Son : ON' : 'Son : OFF';

  // Boosters
  updateBoosterBadge(badgeBay, state.boosters.extraBay, state.boosterCosts.extraBay);
  updateBoosterBadge(badgeShuffle, state.boosters.shuffle, state.boosterCosts.shuffle);
  updateBoosterBadge(badgeVip, state.boosters.vip, state.boosterCosts.vip);
  btnBoosterBay.disabled = state.bayCount >= state.maxBays;
  btnBoosterVip.classList.toggle('active', state.vipSelectMode);

  // Menu
  btnPlayLevel.textContent = `NIV. ${Math.min(state.unlockedLevel, state.levelId)}`;
  menuCoins.textContent = String(state.coins);
  const totalStars = Object.values(state.stars).reduce((acc, s) => acc + s, 0);
  menuStars.textContent = String(totalStars);
  menuStarsMax.textContent = String(state.levels.length * 3);

  // Tip d'onboarding au début du niveau
  if (inPlay && state.boarded === 0) {
    showTip(state.levelSubtitle, `${state.levelId}:${state.levelSubtitle}`);
  } else if (!inPlay) {
    levelTip.classList.add('hidden');
  }

  // Victoire
  if (state.mode === 'victory' && state.lastVictory) {
    const { stars, reward, vipBonus } = state.lastVictory;
    const starEls = victoryStars.querySelectorAll('.star');
    starEls.forEach((el, idx) => {
      el.classList.toggle('earned', idx < stars);
    });
    victoryTitle.textContent = `Niveau ${state.levelId} réussi\u00a0!`;
    victorySub.textContent =
      vipBonus > 0
        ? `${state.levelName} — Bonus VIP inclus (+${vipBonus} pièces)\u00a0!`
        : `${state.levelName} — Trafic parfaitement fluide\u00a0!`;
    victoryReward.textContent = `+${reward}`;
  }

  // Game Over
  if (state.mode === 'gameover') {
    btnRescueBay.classList.toggle('hidden', !state.canRescueExtraBay);
    if (state.canRescueExtraBay) {
      const label =
        state.boosters.extraBay > 0
          ? 'Sauver avec +1 Quai (Gratuit)'
          : `Sauver avec +1 Quai (${state.boosterCosts.extraBay} 🪙)`;
      btnRescueBay.textContent = label;
    }
  }

  renderLevelsGrid(state);
}

const game = new BusLoopGame(canvas, syncUI);

// === Événements UI ===
document.getElementById('btn-play').addEventListener('click', () => {
  lastTipKey = '';
  game.startGame(game.save.unlockedLevel > game.currentLevelId ? game.save.unlockedLevel : game.currentLevelId);
});

document.getElementById('btn-open-levels').addEventListener('click', () => {
  game.audio.unlock();
  game.audio.playClick();
  levelsModalOpen = true;
  game._notifyUI();
});

document.getElementById('btn-close-levels').addEventListener('click', () => {
  game.audio.playClick();
  levelsModalOpen = false;
  game._notifyUI();
});

document.getElementById('btn-endless').addEventListener('click', () => {
  levelsModalOpen = false;
  lastTipKey = '';
  const startId = Math.max(13, game.save.unlockedLevel);
  game.startGame(startId);
});

document.getElementById('btn-menu').addEventListener('click', () => {
  game.returnToMenu();
});

document.getElementById('btn-menu-sound').addEventListener('click', () => {
  game.toggleSfx();
});

btnSpeed.addEventListener('click', () => game.toggleSpeed());
btnSfx.addEventListener('click', () => game.toggleSfx());
btnMusic.addEventListener('click', () => game.toggleMusic());

btnBoosterBay.addEventListener('click', () => game.useExtraBayBooster());
document.getElementById('btn-booster-shuffle').addEventListener('click', () => game.useShuffleBooster());
btnBoosterVip.addEventListener('click', () => game.toggleVipBooster());
document.getElementById('btn-restart').addEventListener('click', () => {
  lastTipKey = '';
  game.restartLevel();
});

document.getElementById('btn-next-level').addEventListener('click', () => {
  lastTipKey = '';
  game.nextLevel();
});

document.getElementById('btn-victory-replay').addEventListener('click', () => {
  lastTipKey = '';
  game.restartLevel();
});

document.getElementById('btn-victory-menu').addEventListener('click', () => game.returnToMenu());
document.getElementById('btn-retry').addEventListener('click', () => {
  lastTipKey = '';
  game.restartLevel();
});
document.getElementById('btn-gameover-menu').addEventListener('click', () => game.returnToMenu());
btnRescueBay.addEventListener('click', () => game.useExtraBayBooster());

// Raccourcis clavier pratiques sur PC
window.addEventListener('keydown', (e) => {
  if (e.key === 'r' || e.key === 'R') {
    if (game.mode === 'playing' || game.mode === 'gameover') {
      lastTipKey = '';
      game.restartLevel();
    }
  } else if (e.key === 's' || e.key === 'S') {
    game.toggleSpeed();
  } else if (e.key === 'm' || e.key === 'M') {
    game.toggleSfx();
  } else if (e.key === 'Escape') {
    if (levelsModalOpen) {
      levelsModalOpen = false;
      game._notifyUI();
    } else if (game.vipSelectMode) {
      game.toggleVipBooster();
    }
  }
});
