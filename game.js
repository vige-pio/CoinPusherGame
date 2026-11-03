import * as THREE from 'three';
import * as CANNON from 'cannon-es';

// ============================================================================
// 1. 数値フォーマット (インフレ対応: K, M, B, T, Qa, Qi, Sx, Sp, Oc, No, Dc...)
// ============================================================================
const SUFFIXES = [
  '', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc',
  'UDc', 'DDc', 'TDc', 'QaDc', 'QiDc', 'SxDc', 'SpDc', 'ODc', 'NDc', 'Vg'
];

function formatNumber(num) {
  if (!Number.isFinite(num)) return '∞';
  if (Math.abs(num) < 1000) {
    return Number.isInteger(num) ? num.toString() : num.toFixed(1);
  }
  const tier = Math.floor(Math.log10(Math.abs(num)) / 3);
  if (tier <= 0) return Math.floor(num).toString();
  const suffix = SUFFIXES[tier] || `e${tier * 3}`;
  const scale = Math.pow(10, tier * 3);
  const scaled = num / scale;
  return scaled.toFixed(scaled < 10 ? 2 : scaled < 100 ? 1 : 0) + suffix;
}

// ============================================================================
// 2. Web Audio API プロシージャル効果音シンセサイザー
// ============================================================================
class SoundSystem {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.lastCoinTime = 0;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  playTone(freq, type = 'sine', duration = 0.12, gainVal = 0.12, slideFreq = null) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideFreq) {
      osc.frequency.exponentialRampToValueAtTime(slideFreq, now + duration);
    }

    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  coinDrop() {
    this.playTone(980 + Math.random() * 200, 'triangle', 0.07, 0.08, 1320);
  }

  coinScore(isBig = false) {
    const now = performance.now();
    if (now - this.lastCoinTime < 40 && !isBig) return;
    this.lastCoinTime = now;
    if (isBig) {
      this.playTone(587.33, 'triangle', 0.18, 0.18, 1174.66);
      setTimeout(() => this.playTone(880, 'sine', 0.25, 0.18, 1760), 70);
    } else {
      const base = 1100 + Math.random() * 350;
      this.playTone(base, 'sine', 0.11, 0.09, base * 1.45);
    }
  }

  chackerPass() {
    this.playTone(660, 'sine', 0.1, 0.14, 990);
    setTimeout(() => this.playTone(990, 'sine', 0.14, 0.14, 1480), 60);
  }

  slotStop() {
    this.playTone(440, 'square', 0.06, 0.08, 330);
  }

  slotWin(isFever = false) {
    const notes = isFever
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98]
      : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 'triangle', 0.22, 0.16), idx * 90);
    });
  }

  orbGet() {
    [587.33, 783.99, 987.77, 1174.66, 1567.98].forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 'sine', 0.25, 0.18), idx * 80);
    });
  }

  shake() {
    this.playTone(130, 'sawtooth', 0.28, 0.22, 45);
  }

  buyUpgrade() {
    this.playTone(520, 'triangle', 0.08, 0.12, 880);
  }
}

const sfx = new SoundSystem();

// ============================================================================
// 3. コイン進化ティア定義 (5レベルごとに見た目と倍率が進化！)
// ============================================================================
const COIN_TIERS = [
  { name: 'ブロンズメダル', color: 0xd97706, emissive: 0x220a00, metalness: 0.75, roughness: 0.3, css: '#d97706' },
  { name: 'シルバーメダル', color: 0xe2e8f0, emissive: 0x111827, metalness: 0.9, roughness: 0.2, css: '#e2e8f0' },
  { name: 'ゴールドメダル', color: 0xffd700, emissive: 0x332200, metalness: 0.88, roughness: 0.22, css: '#ffd700' },
  { name: 'エメラルドメダル', color: 0x10b981, emissive: 0x052e16, metalness: 0.75, roughness: 0.18, css: '#10b981' },
  { name: 'ルビーメダル', color: 0xf43f5e, emissive: 0x4c0519, metalness: 0.78, roughness: 0.18, css: '#f43f5e' },
  { name: 'サファイアメダル', color: 0x3b82f6, emissive: 0x172554, metalness: 0.82, roughness: 0.16, css: '#3b82f6' },
  { name: 'アメジストメダル', color: 0xa855f7, emissive: 0x3b0764, metalness: 0.85, roughness: 0.15, css: '#a855f7' },
  { name: 'ダイヤモンドメダル', color: 0x67e8f9, emissive: 0x083344, metalness: 0.95, roughness: 0.08, css: '#67e8f9' },
  { name: 'オリハルコンメダル', color: 0xfacc15, emissive: 0x713f12, metalness: 0.95, roughness: 0.1, css: '#facc15' },
  { name: 'コスミックメダル', color: 0xf472b6, emissive: 0x831843, metalness: 0.96, roughness: 0.08, css: '#f472b6' },
  { name: 'アンチマターメダル', color: 0xc084fc, emissive: 0x581c87, metalness: 1.0, roughness: 0.05, css: '#c084fc' }
];

// ============================================================================
// 4. ゲーム状態・セーブデータ・アップグレード定義
// ============================================================================
const DEFAULT_STATE = {
  coins: 120,
  lifetimeCoins: 120,
  vipChips: 0,
  jackpotPool: 5000,
  orbsCollected: 0,
  upgrades: {
    coinValue: 1,
    autoDrop: 0,
    pusherSpeed: 1,
    pusherStroke: 1,
    sideGuard: 0,
    chackerWidth: 1,
    slotMultiplier: 1,
    orbChance: 1,
    multiDrop: 1
  },
  vipUpgrades: {
    permMult: 0,
    startingCoins: 0,
    feverDuration: 0,
    jackpotBoost: 0
  }
};

let state = loadState();

function loadState() {
  try {
    const raw = localStorage.getItem('hyper_coin_pusher_3d_v1');
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      upgrades: { ...DEFAULT_STATE.upgrades, ...(parsed.upgrades || {}) },
      vipUpgrades: { ...DEFAULT_STATE.vipUpgrades, ...(parsed.vipUpgrades || {}) }
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

function saveState() {
  try {
    localStorage.setItem('hyper_coin_pusher_3d_v1', JSON.stringify(state));
  } catch (e) {
    // ignore storage quota errors
  }
}

// 計算ヘルパー
function getTierIndex() {
  const lvl = state.upgrades.coinValue;
  return Math.min(COIN_TIERS.length - 1, Math.floor((lvl - 1) / 5));
}

function getVipMultiplier() {
  const chipBonus = 1 + state.vipChips * 0.25;
  const upgBonus = Math.pow(1.5, state.vipUpgrades.permMult);
  return chipBonus * upgBonus;
}

function getBaseCoinValue() {
  const lvl = state.upgrades.coinValue;
  const tierMilestone = Math.floor((lvl - 1) / 5);
  // レベル毎に+35%成長 + 5レベルごとに進化ボーナスx2.5倍！
  const raw = Math.pow(1.35, lvl - 1) * Math.pow(2.5, tierMilestone);
  return Math.max(1, raw * getVipMultiplier());
}

// アップグレードカタログ
const CORE_UPGRADES = [
  {
    id: 'coinValue',
    name: '🪙 コイン基本価値強化',
    desc: 'コイン1枚あたりの獲得スコアを増加（5Lv毎に進化＆2.5倍！）',
    baseCost: 15,
    costScale: 1.55,
    maxLevel: 999,
    effectText: (lvl) => `現在: ${formatNumber(getBaseCoinValue())} /枚`
  },
  {
    id: 'autoDrop',
    name: '🤖 オートドロッパー',
    desc: '自動で上部からコインを連続投入します',
    baseCost: 25,
    costScale: 1.6,
    maxLevel: 50,
    effectText: (lvl) => lvl === 0 ? '未解放' : `${(1000 / getAutoDropIntervalMs()).toFixed(1)} 回/秒`
  },
  {
    id: 'multiDrop',
    name: '✨ マルチ投入ノズル',
    desc: '1回のクリック・自動投入で同時に落ちる枚数を増加 (1枚コストで複数出現!)',
    baseCost: 250,
    costScale: 4.2,
    maxLevel: 8,
    effectText: (lvl) => `同時 ${lvl} 枚出現`
  },
  {
    id: 'pusherSpeed',
    name: '⚡ プッシャー高速化',
    desc: 'プッシャーの往復速度を上げ、押し出し効率を強化',
    baseCost: 40,
    costScale: 1.75,
    maxLevel: 25,
    effectText: (lvl) => `速度 ${(100 + (lvl - 1) * 15)}%`
  },
  {
    id: 'pusherStroke',
    name: '📏 プッシャー可動域拡張',
    desc: 'プッシャーがより手前までせり出すようになります',
    baseCost: 90,
    costScale: 2.1,
    maxLevel: 15,
    effectText: (lvl) => `ストローク +${((lvl - 1) * 0.12).toFixed(2)}m`
  }
];

const GIMMICK_UPGRADES = [
  {
    id: 'sideGuard',
    name: '🛡️ サイドガード延長',
    desc: '左右のガター(横穴)にレーザー壁を展開し、コインの横落ち損失を防ぐ',
    baseCost: 60,
    costScale: 1.95,
    maxLevel: 15,
    effectText: (lvl) => `横穴防御率: ${Math.min(90, lvl * 6)}%`
  },
  {
    id: 'chackerWidth',
    name: '🎯 チャッカーリング大型化',
    desc: '中央の動くスロットリングを広げ、スロット突入率アップ',
    baseCost: 80,
    costScale: 1.9,
    maxLevel: 12,
    effectText: (lvl) => `サイズ ${(100 + (lvl - 1) * 14)}%`
  },
  {
    id: 'slotMultiplier',
    name: '🎰 スロット配当インフレ',
    desc: 'スロット当選時のボーナス枚数・配当倍率を大幅強化',
    baseCost: 150,
    costScale: 2.0,
    maxLevel: 50,
    effectText: (lvl) => `配当倍率 x${Math.pow(1.45, lvl - 1).toFixed(1)}`
  },
  {
    id: 'orbChance',
    name: '🔮 ラッキーオーブ召喚率',
    desc: 'スロットや投入時にジャックポット用オーブが出現する確率UP',
    baseCost: 300,
    costScale: 2.3,
    maxLevel: 15,
    effectText: (lvl) => `召喚補正 Lv.${lvl}`
  }
];

const VIP_UPGRADES = [
  {
    id: 'permMult',
    name: '💎 カジノオーナー権威',
    desc: '全コインの獲得価値が永続的に 1.5倍 ずつ乗算増加',
    baseCost: 1,
    costScale: 2.0,
    maxLevel: 100,
    effectText: (lvl) => `乗算 x${Math.pow(1.5, lvl).toFixed(2)}`
  },
  {
    id: 'jackpotBoost',
    name: '🏆 ジャックポット初期＆蓄積強化',
    desc: 'プログレッシブJPの増加速度と当選倍率が大幅アップ',
    baseCost: 2,
    costScale: 2.2,
    maxLevel: 50,
    effectText: (lvl) => `JP倍率 x${(1 + lvl * 0.5).toFixed(1)}`
  },
  {
    id: 'feverDuration',
    name: '🔥 確変FEVER延長',
    desc: '777当選時のFEVERタイム持続時間を +4秒 ずつ延長',
    baseCost: 2,
    costScale: 2.5,
    maxLevel: 15,
    effectText: (lvl) => `持続 ${20 + lvl * 4}秒`
  },
  {
    id: 'startingCoins',
    name: '🚀 転生時スタートダッシュ',
    desc: '転生直後の初期所持コインを大幅増加',
    baseCost: 1,
    costScale: 2.5,
    maxLevel: 30,
    effectText: (lvl) => `初期 ${formatNumber(120 * Math.pow(5, lvl))} 枚`
  }
];

function getUpgradeCost(def, currentLvl) {
  return Math.floor(def.baseCost * Math.pow(def.costScale, currentLvl));
}

function getAutoDropIntervalMs() {
  const lvl = state.upgrades.autoDrop;
  if (lvl <= 0) return Infinity;
  return Math.max(95, 1300 * Math.pow(0.89, lvl - 1));
}

// ============================================================================
// 5. Three.js シーン & Cannon-es 物理ワールド構築
// ============================================================================
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x090d1a, 0.018);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 120);

const CAMERA_PRESETS = [
  { name: '標準', pos: new THREE.Vector3(0, 11.5, 15.8), look: new THREE.Vector3(0, 1.2, 0.2) },
  { name: '上部ピンボード', pos: new THREE.Vector3(0, 8.8, 10.5), look: new THREE.Vector3(0, 4.2, -3.2) },
  { name: 'エッジ迫力', pos: new THREE.Vector3(0, 5.2, 12.2), look: new THREE.Vector3(0, 0.2, 2.5) },
  { name: '斜め俯瞰', pos: new THREE.Vector3(9.5, 11.8, 13.5), look: new THREE.Vector3(0, 1.0, 0.0) }
];
let currentCamPreset = 0;

function applyCameraPreset(idx) {
  const preset = CAMERA_PRESETS[idx];
  camera.position.copy(preset.pos);
  camera.lookAt(preset.look);
}
applyCameraPreset(0);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
container.appendChild(renderer.domElement);

// ライティング
const ambientLight = new THREE.AmbientLight(0x8899ff, 0.85);
scene.add(ambientLight);

const mainSpot = new THREE.DirectionalLight(0xfff4d6, 2.2);
mainSpot.position.set(6, 20, 12);
mainSpot.castShadow = true;
mainSpot.shadow.mapSize.width = 2048;
mainSpot.shadow.mapSize.height = 2048;
mainSpot.shadow.camera.near = 2;
mainSpot.shadow.camera.far = 40;
const d = 11;
mainSpot.shadow.camera.left = -d;
mainSpot.shadow.camera.right = d;
mainSpot.shadow.camera.top = d;
mainSpot.shadow.camera.bottom = -d;
mainSpot.shadow.bias = -0.0005;
scene.add(mainSpot);

const neonLightLeft = new THREE.PointLight(0xff007f, 4, 18);
neonLightLeft.position.set(-7, 5, 1);
scene.add(neonLightLeft);

const neonLightRight = new THREE.PointLight(0x00d4ff, 4, 18);
neonLightRight.position.set(7, 5, 1);
scene.add(neonLightRight);

const feverLight = new THREE.PointLight(0xffaa00, 0, 25);
feverLight.position.set(0, 8, 2);
scene.add(feverLight);

// 物理ワールド
const world = new CANNON.World();
world.gravity.set(0, -25, 0);
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = false;
world.solver.iterations = 20;
world.solver.tolerance = 0.0001;

const matTable = new CANNON.Material('table');
const matPusher = new CANNON.Material('pusher');
const matCoin = new CANNON.Material('coin');
const matPin = new CANNON.Material('pin');

world.addContactMaterial(new CANNON.ContactMaterial(matTable, matCoin, {
  friction: 0.22,
  restitution: 0.02,
  contactEquationStiffness: 1e8,
  contactEquationRelaxation: 3
}));
world.addContactMaterial(new CANNON.ContactMaterial(matPusher, matCoin, {
  friction: 0.32,
  restitution: 0.01,
  contactEquationStiffness: 1e8,
  contactEquationRelaxation: 3
}));
world.addContactMaterial(new CANNON.ContactMaterial(matCoin, matCoin, {
  friction: 0.16,
  restitution: 0.04,
  contactEquationStiffness: 1e8,
  contactEquationRelaxation: 3
}));
world.addContactMaterial(new CANNON.ContactMaterial(matPin, matCoin, {
  friction: 0.04,
  restitution: 0.45,
  contactEquationStiffness: 1e8,
  contactEquationRelaxation: 3
}));

// Cannon-es Cylinderの軸向き自動判定 (Y軸かZ軸か)
const testCyl = new CANNON.Cylinder(1, 1, 0.2, 8);
let maxCylY = 0;
for (let i = 0; i < testCyl.vertices.length; i++) {
  maxCylY = Math.max(maxCylY, Math.abs(testCyl.vertices[i].y));
}
const CYLINDER_IS_Y_ALIGNED = maxCylY < 0.5;

// ============================================================================
// 6. 筐体ジオメトリ & ギミック構築 (隙間ゼロ・めり込み防止設計)
// ============================================================================
const TABLE_WIDTH = 13.0; // X: -6.5 ~ +6.5
const TABLE_HALF_W = TABLE_WIDTH / 2;
const FRONT_EDGE_Z = 5.4; // これより手前(+Z)に落ちたら獲得！
const BED_TOP_Y = 0.0;
const PUSHER_TOP_Y = 1.10;
const SCRAPER_FRONT_Z = -3.05;

// 6.1 下段メインテーブル (上面 Y = 0.0, Z = -6.0 ~ +5.4)
const bedDepth = 11.4;
const bedCenterZ = -0.3;
const bedGeo = new THREE.BoxGeometry(TABLE_WIDTH, 1.0, bedDepth);
const bedMat = new THREE.MeshStandardMaterial({
  color: 0x162038,
  metalness: 0.65,
  roughness: 0.28
});
const bedMesh = new THREE.Mesh(bedGeo, bedMat);
bedMesh.position.set(0, -0.5, bedCenterZ);
bedMesh.receiveShadow = true;
scene.add(bedMesh);

// 物理ベッドは厚みを3.0にして高速落下でも絶対に貫通しないようにする
const bedBody = new CANNON.Body({
  mass: 0,
  material: matTable,
  shape: new CANNON.Box(new CANNON.Vec3(TABLE_HALF_W, 1.5, bedDepth / 2))
});
bedBody.position.set(0, -1.5, bedCenterZ);
world.addBody(bedBody);

// 手前エッジのネオンライン (ここを超えると落下して獲得！)
const edgeLineGeo = new THREE.BoxGeometry(TABLE_WIDTH, 0.14, 0.18);
const edgeLineMat = new THREE.MeshStandardMaterial({
  color: 0x00ffcc,
  emissive: 0x00ffcc,
  emissiveIntensity: 0.9
});
const edgeLineMesh = new THREE.Mesh(edgeLineGeo, edgeLineMat);
edgeLineMesh.position.set(0, -0.02, FRONT_EDGE_Z);
scene.add(edgeLineMesh);

// 左右のガター（横落ちゾーン）の警告ネオンバー
[-1, 1].forEach((dir) => {
  const gutterBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.12, 5.2),
    new THREE.MeshStandardMaterial({ color: 0xff2a55, emissive: 0xff1144, emissiveIntensity: 0.7 })
  );
  gutterBar.position.set(dir * (TABLE_HALF_W + 0.05), -0.02, 2.8);
  scene.add(gutterBar);
});

// 6.2 上段プッシャーデッキ (Kinematic Body)
// 見た目は幅12.92・高さ1.10だが、物理ボディは左右壁および下段ベッドの内部まで拡張して「隙間へのコイン挟まり」を100%排除！
const PUSHER_VISUAL_WIDTH = 12.92;
const PUSHER_HEIGHT = PUSHER_TOP_Y;
const PUSHER_DEPTH = 6.2;
const pusherGeo = new THREE.BoxGeometry(PUSHER_VISUAL_WIDTH, PUSHER_HEIGHT, 1.0);
const pusherMat = new THREE.MeshStandardMaterial({
  color: 0xd97706,
  metalness: 0.75,
  roughness: 0.22
});
const pusherMesh = new THREE.Mesh(pusherGeo, pusherMat);
pusherMesh.castShadow = true;
pusherMesh.receiveShadow = true;
scene.add(pusherMesh);

// プッシャー前面のネオン装飾ストリップ
const pusherFrontStrip = new THREE.Mesh(
  new THREE.BoxGeometry(PUSHER_VISUAL_WIDTH - 0.1, 0.25, 0.08),
  new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf59e0b, emissiveIntensity: 0.9 })
);
scene.add(pusherFrontStrip);

const PUSHER_PHYS_HALF_H = 0.85; // Y = -0.60 ~ +1.10 までカバー (下段上面 Y=0 との隙間ゼロ)
const PUSHER_PHYS_Y = PUSHER_TOP_Y - PUSHER_PHYS_HALF_H; // 0.25
const PUSHER_BASE_Z = -3.05;
const PUSHER_BASE_FRONT_Z = PUSHER_BASE_Z + PUSHER_DEPTH / 2; // +0.05

const pusherBody = new CANNON.Body({
  mass: 0,
  type: CANNON.Body.KINEMATIC,
  material: matPusher,
  shape: new CANNON.Box(new CANNON.Vec3(TABLE_HALF_W + 0.3, PUSHER_PHYS_HALF_H, PUSHER_DEPTH / 2))
});
pusherBody.position.set(0, PUSHER_PHYS_Y, PUSHER_BASE_Z);
world.addBody(pusherBody);

function syncPusherVisuals(pusherFrontZ) {
  const backZ = -5.95;
  const depth = Math.max(0.15, pusherFrontZ - backZ);
  pusherMesh.scale.z = depth;
  pusherMesh.position.set(0, PUSHER_HEIGHT / 2, backZ + depth / 2);
  pusherFrontStrip.position.set(0, PUSHER_HEIGHT / 2, pusherFrontZ + 0.03);
}
syncPusherVisuals(PUSHER_BASE_FRONT_Z);

// 6.3 プッシャー上段の背面スクレーパー壁 (プッシャー後退時に上段コインを確実に前へ押し出す固定壁)
const scraperWallGeo = new THREE.BoxGeometry(TABLE_WIDTH, 2.2, 0.9);
const scraperWallMat = new THREE.MeshStandardMaterial({
  color: 0x1e293b,
  metalness: 0.8,
  roughness: 0.25
});
const scraperWallMesh = new THREE.Mesh(scraperWallGeo, scraperWallMat);
scraperWallMesh.position.set(0, PUSHER_TOP_Y + 1.1, SCRAPER_FRONT_Z - 0.45);
scraperWallMesh.receiveShadow = true;
scene.add(scraperWallMesh);

// 物理スクレーパー壁は下端を Y=0.80 まで下げてプッシャー上面(Y=1.10)との隙間を完全にゼロにする
const scraperWallBody = new CANNON.Body({
  mass: 0,
  material: matTable,
  shape: new CANNON.Box(new CANNON.Vec3(TABLE_HALF_W + 0.3, 1.35, 0.45))
});
scraperWallBody.position.set(0, PUSHER_TOP_Y + 0.95, SCRAPER_FRONT_Z - 0.45);
world.addBody(scraperWallBody);

// ピンボード下端から上段プッシャーへ滑らかにコインを寝かせて送り出すスロープ (引っかかり防止)
const chuteGeo = new THREE.BoxGeometry(TABLE_WIDTH - 0.2, 0.3, 1.1);
const chuteMat = new THREE.MeshStandardMaterial({
  color: 0x334155,
  metalness: 0.75,
  roughness: 0.2
});
const chuteMesh = new THREE.Mesh(chuteGeo, chuteMat);
chuteMesh.position.set(0, PUSHER_TOP_Y + 0.95, SCRAPER_FRONT_Z + 0.15);
chuteMesh.rotation.x = 0.65;
scene.add(chuteMesh);

const chuteBody = new CANNON.Body({
  mass: 0,
  material: matPin,
  shape: new CANNON.Box(new CANNON.Vec3(TABLE_HALF_W, 0.15, 0.55))
});
chuteBody.position.copy(chuteMesh.position);
chuteBody.quaternion.copy(chuteMesh.quaternion);
world.addBody(chuteBody);

// 6.4 固定サイドウォール (奥側 Z = -6.0 ~ +0.2 は完全に壁で囲う)
[-1, 1].forEach((dir) => {
  const wallX = dir * (TABLE_HALF_W + 0.45);
  const backSideGeo = new THREE.BoxGeometry(0.9, 8.5, 6.4);
  const backSideMat = new THREE.MeshStandardMaterial({
    color: 0x1e1b4b,
    metalness: 0.7,
    roughness: 0.3
  });
  const backSideMesh = new THREE.Mesh(backSideGeo, backSideMat);
  backSideMesh.position.set(wallX, 3.5, -2.9);
  scene.add(backSideMesh);

  const backSideBody = new CANNON.Body({
    mass: 0,
    material: matTable,
    shape: new CANNON.Box(new CANNON.Vec3(0.45, 4.5, 3.2))
  });
  backSideBody.position.copy(backSideMesh.position);
  world.addBody(backSideBody);
});

// 6.5 サイドガード拡張壁 (Z = +0.2 ~ +5.4 の横穴をアップグレードやFEVERに応じて塞ぐ！)
let currentSideGuardMaxZ = 0.2;

const sideGuards = [-1, 1].map((dir) => {
  const geo = new THREE.BoxGeometry(0.4, 1.4, 1.0);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.65,
    transparent: true,
    opacity: 0.75
  });
  const mesh = new THREE.Mesh(geo, mat);
  scene.add(mesh);

  const body = new CANNON.Body({
    mass: 0,
    type: CANNON.Body.KINEMATIC,
    material: matTable,
    shape: new CANNON.Box(new CANNON.Vec3(0.35, 1.0, 2.6))
  });
  world.addBody(body);
  return { dir, mesh, body };
});

function updateSideGuards() {
  // 防御率: 通常時は Lv * 6% (最大90%)、FEVER中は 100%！
  const ratio = feverTimeRemaining > 0
    ? 1.0
    : Math.min(0.9, state.upgrades.sideGuard * 0.06);

  const maxLen = 5.2; // Z = +0.2 から +5.4 まで
  const activeLen = Math.max(0.05, maxLen * ratio);
  const targetFrontZ = 0.2 + activeLen;
  currentSideGuardMaxZ = ratio <= 0.001 ? 0.2 : targetFrontZ;
  const bodyCenterZ = targetFrontZ - 2.6;

  sideGuards.forEach((sg) => {
    const physX = sg.dir * (TABLE_HALF_W + 0.35);
    const visX = sg.dir * (TABLE_HALF_W + 0.2);
    sg.body.position.set(physX, 0.5, ratio <= 0.001 ? -12 : bodyCenterZ);
    sg.mesh.visible = ratio > 0.001;
    sg.mesh.scale.z = activeLen;
    sg.mesh.position.set(visX, 0.6, 0.2 + activeLen / 2);
    if (feverTimeRemaining > 0) {
      sg.mesh.material.color.setHex(0xffd700);
      sg.mesh.material.emissive.setHex(0xff8800);
    } else {
      sg.mesh.material.color.setHex(0x38bdf8);
      sg.mesh.material.emissive.setHex(0x0284c7);
    }
  });
}

// 6.6 上部パチンコピンボード (コイン投入エリア: Y = 2.4 ~ 8.8, Z = -2.95 付近)
const backBoardGeo = new THREE.BoxGeometry(TABLE_WIDTH, 7.2, 0.6);
const backBoardMat = new THREE.MeshStandardMaterial({
  color: 0x0f172a,
  metalness: 0.6,
  roughness: 0.35
});
const backBoardMesh = new THREE.Mesh(backBoardGeo, backBoardMat);
backBoardMesh.position.set(0, 5.7, -3.70);
scene.add(backBoardMesh);

const backBoardBody = new CANNON.Body({
  mass: 0,
  material: matTable,
  shape: new CANNON.Box(new CANNON.Vec3(TABLE_HALF_W, 3.8, 0.3))
});
backBoardBody.position.copy(backBoardMesh.position);
world.addBody(backBoardBody);

// 前面ガラスガイド (投入したコインがピンボードから前に飛び出さないようにガイドする透明壁)
const glassGuideBody = new CANNON.Body({
  mass: 0,
  material: matTable,
  shape: new CANNON.Box(new CANNON.Vec3(TABLE_HALF_W, 3.2, 0.3))
});
glassGuideBody.position.set(0, 6.0, -2.20);
world.addBody(glassGuideBody);

// ピン(釘)の配置: コイン直径(1.10)に対して十分な間隔(水平2.40・斜め1.81)を確保し、釘同士の間での挟まりを100%防止！
const PIN_RADIUS = 0.09;
const pinGeo = new THREE.CylinderGeometry(PIN_RADIUS, PIN_RADIUS, 0.9, 16);
pinGeo.rotateX(Math.PI / 2);
const pinMat = new THREE.MeshStandardMaterial({
  color: 0xfbbf24,
  emissive: 0x78350f,
  metalness: 0.9,
  roughness: 0.15
});

const pinPositions = [];
const pinRows = [
  { y: 7.50, count: 5 },
  { y: 6.15, count: 4 },
  { y: 4.80, count: 5 }
];

pinRows.forEach((row) => {
  const spacing = 2.40;
  const startX = -((row.count - 1) * spacing) / 2;
  for (let i = 0; i < row.count; i++) {
    const px = startX + i * spacing;
    const py = row.y;
    const pz = -2.95;

    const pMesh = new THREE.Mesh(pinGeo, pinMat);
    pMesh.position.set(px, py, pz);
    scene.add(pMesh);

    pinPositions.push({ x: px, y: py, r: PIN_RADIUS });
  }
});

// クリック投入インジケーターバー (Y = 8.45, Z = -2.95)
const dropZoneGeo = new THREE.BoxGeometry(TABLE_WIDTH - 1.0, 0.35, 0.6);
const dropZoneMat = new THREE.MeshStandardMaterial({
  color: 0x22d3ee,
  emissive: 0x0891b2,
  emissiveIntensity: 0.7,
  transparent: true,
  opacity: 0.55
});
const dropZoneMesh = new THREE.Mesh(dropZoneGeo, dropZoneMat);
dropZoneMesh.position.set(0, 8.45, -2.95);
scene.add(dropZoneMesh);

// 6.7 動くチャッカーリング (スロット始動ゲート)
const chackerGroup = new THREE.Group();
const chackerRingGeo = new THREE.TorusGeometry(0.85, 0.11, 12, 28);
const chackerRingMat = new THREE.MeshStandardMaterial({
  color: 0x00ffcc,
  emissive: 0x00ffcc,
  emissiveIntensity: 1.0
});
const chackerRingMesh = new THREE.Mesh(chackerRingGeo, chackerRingMat);
chackerGroup.add(chackerRingMesh);
chackerGroup.position.set(0, 3.25, -2.85);
scene.add(chackerGroup);

let chackerTime = 0;
let chackerFlashTimer = 0;

function getChackerRadius() {
  return 0.85 * (1 + (state.upgrades.chackerWidth - 1) * 0.14);
}

// ============================================================================
// 7. 動的オブジェクト管理 (薄型リアルメダル形状・刻印テクスチャ・重厚物理)
// ============================================================================
const activeObjects = []; // { mesh, body, type, value, tierIdx, radius, halfH, chackerChecked, stuckTimer }
const MAX_ACTIVE_OBJECTS = 320;

// 本物のメダルらしい薄型プロポーション (直径 1.10 に対して厚み 0.09)
const COIN_RADIUS = 0.55;
const COIN_HEIGHT = 0.09;
const ORB_RADIUS = 0.62;

// メダル表面の刻印バンプ/模様テクスチャをプロシージャル生成
function createMedalFaceTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // ベース
  ctx.fillStyle = '#d4d4d8';
  ctx.fillRect(0, 0, 256, 256);

  // 外周リムリング
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.arc(128, 128, 112, 0, Math.PI * 2);
  ctx.stroke();

  // 内周溝リング
  ctx.strokeStyle = '#71717a';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  // ドット装飾
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(128 + Math.cos(a) * 84, 128 + Math.sin(a) * 84, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // 中央スター刻印
  ctx.fillStyle = '#f4f4f5';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 48 : 22;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const x = 128 + Math.cos(a) * r;
    const y = 128 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}

const medalFaceTex = createMedalFaceTexture();

// 共有ジオメトリ・マテリアルキャッシュ (薄型メダル)
const coinGeoNormal = new THREE.CylinderGeometry(COIN_RADIUS, COIN_RADIUS, COIN_HEIGHT, 28);
const orbGeo = new THREE.SphereGeometry(ORB_RADIUS, 24, 24);
const ingotGeo = new THREE.BoxGeometry(1.40, 0.36, 0.88);

// 側面(ギザエッジ)と表裏面でコントラストを付けて薄いメダルでも重なりがくっきり見えるようにする
const tierMaterials = COIN_TIERS.map((t) => {
  const faceMat = new THREE.MeshStandardMaterial({
    color: t.color,
    emissive: t.emissive,
    metalness: t.metalness,
    roughness: t.roughness,
    map: medalFaceTex,
    bumpMap: medalFaceTex,
    bumpScale: 0.015
  });
  const rimColor = new THREE.Color(t.color).multiplyScalar(0.55);
  const rimMat = new THREE.MeshStandardMaterial({
    color: rimColor,
    emissive: t.emissive,
    metalness: Math.min(1, t.metalness + 0.05),
    roughness: Math.min(1, t.roughness + 0.15)
  });
  return [rimMat, faceMat, faceMat];
});

// ラッキーオーブの球面回転がはっきり視認できるマーブル＆スター模様テクスチャ
function createOrbTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  // ベースグラデーション
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#be185d');
  grad.addColorStop(0.5, '#ff2a85');
  grad.addColorStop(1, '#831843');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // 経度方向の光沢ストライプ（転がった時に回転がよく見えるバンド）
  for (let i = 0; i < 6; i++) {
    const x = i * (256 / 6);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(253, 224, 71, 0.45)' : 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(x, 0, 14, 128);
  }

  // 赤道ゴールドリング
  ctx.fillStyle = 'rgba(253, 224, 71, 0.78)';
  ctx.fillRect(0, 56, 256, 16);

  // スター刻印（4箇所）
  ctx.fillStyle = '#ffffff';
  for (let s = 0; s < 4; s++) {
    const cx = 32 + s * 64;
    const cy = 64;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = k % 2 === 0 ? 18 : 8;
      const a = (k / 10) * Math.PI * 2 - Math.PI / 2;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

const orbTex = createOrbTexture();

const orbMaterial = new THREE.MeshStandardMaterial({
  color: 0xff4da6,
  map: orbTex,
  emissive: 0xd946ef,
  emissiveMap: orbTex,
  emissiveIntensity: 0.55,
  metalness: 0.35,
  roughness: 0.12
});

const ingotMaterial = new THREE.MeshStandardMaterial({
  color: 0x38bdf8,
  emissive: 0x0284c7,
  emissiveIntensity: 0.45,
  metalness: 0.95,
  roughness: 0.05
});

function createCylinderBody(radius, height, mass) {
  // Cannon-es内部のConvexPolyhedron同士の反発バグ(薄板が跳ねる現象)を無効化し、
  // 重厚な金属メダル専用の解析的物理ソルバーで100%制御する
  const shape = new CANNON.Sphere(radius * 0.5);
  const body = new CANNON.Body({
    mass,
    material: matCoin,
    linearDamping: 0.15,
    angularDamping: 0.5,
    collisionFilterGroup: 2,
    collisionFilterMask: 0
  });
  body.addShape(shape);
  return body;
}

// スポーン位置が既存オブジェクトと重ならないように微調整するヘルパー
function findNonOverlappingSpawnPos(x, y, z, radius, halfH, standUp) {
  let tx = x;
  let ty = y;
  let tz = z;
  for (let attempt = 0; attempt < 6; attempt++) {
    let hit = false;
    for (let i = activeObjects.length - 1; i >= 0; i--) {
      const o = activeObjects[i];
      const op = o.body.position;
      const dx = tx - op.x;
      const dy = ty - op.y;
      const dz = tz - op.z;
      const minR = radius + o.radius;
      if (standUp) {
        if (Math.hypot(dx, dy) < minR * 0.95 && Math.abs(dz) < 0.5) {
          tx = Math.max(-5.4, Math.min(5.4, tx + (dx >= 0 ? 0.45 : -0.45)));
          ty += 0.35;
          hit = true;
          break;
        }
      } else {
        if (o.type === 'orb' && Math.hypot(dx, dz) < minR * 1.05) {
          // 球体オーブの真上にはスポーンさせず、水平方向へずらす
          const dist = Math.hypot(dx, dz);
          const ux = dist > 0.001 ? dx / dist : 1;
          const uz = dist > 0.001 ? dz / dist : 0;
          tx = Math.max(-5.4, Math.min(5.4, op.x + ux * (minR * 1.08)));
          tz = Math.max(-2.3, Math.min(5.2, op.z + uz * (minR * 1.08)));
          hit = true;
          break;
        }
        if (Math.hypot(dx, dz) < minR * 0.92 && Math.abs(dy) < (halfH + o.halfH) * 0.85) {
          ty = Math.max(ty, op.y + halfH + o.halfH + 0.002);
          hit = true;
          break;
        }
      }
    }
    if (!hit) break;
  }
  return { x: tx, y: ty, z: tz };
}

function spawnCoin({
  x = 0,
  y = 8.2,
  z = -2.95,
  type = 'coin', // 'coin' | 'orb' | 'ingot'
  standUp = false,
  customValue = null,
  exactPos = false
} = {}) {
  // オブジェクト上限を超える場合は最も古い通常コインを回収
  if (activeObjects.length >= MAX_ACTIVE_OBJECTS) {
    const oldIdx = activeObjects.findIndex((o) => o.type === 'coin');
    if (oldIdx !== -1) {
      removeObjectAt(oldIdx);
    }
  }

  const tierIdx = getTierIndex();
  const baseVal = getBaseCoinValue();
  let mesh;
  let body;
  let value = customValue ?? baseVal;
  let radius = COIN_RADIUS;
  let halfH = COIN_HEIGHT / 2;

  if (type === 'orb') {
    radius = ORB_RADIUS;
    halfH = ORB_RADIUS;
    mesh = new THREE.Mesh(orbGeo, orbMaterial);
    body = new CANNON.Body({
      mass: 3.0,
      material: matCoin,
      shape: new CANNON.Sphere(ORB_RADIUS),
      linearDamping: 0.15,
      angularDamping: 0.3,
      collisionFilterGroup: 2,
      collisionFilterMask: 0
    });
    value = baseVal * 25;
  } else if (type === 'ingot') {
    radius = 0.66;
    halfH = 0.18;
    mesh = new THREE.Mesh(ingotGeo, ingotMaterial);
    body = new CANNON.Body({
      mass: 4.5,
      material: matCoin,
      shape: new CANNON.Box(new CANNON.Vec3(0.70, 0.18, 0.44)),
      linearDamping: 0.2,
      angularDamping: 0.4,
      collisionFilterGroup: 2,
      collisionFilterMask: 0
    });
    value = baseVal * 50;
  } else {
    mesh = new THREE.Mesh(coinGeoNormal, tierMaterials[tierIdx]);
    body = createCylinderBody(COIN_RADIUS, COIN_HEIGHT, 1.0);
  }

  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);

  const safePos = exactPos
    ? { x, y, z }
    : findNonOverlappingSpawnPos(x, y, z, radius, halfH, standUp && type === 'coin');
  body.position.set(safePos.x, safePos.y, safePos.z);

  const enterPinboard = Boolean(standUp && type === 'coin');

  if (enterPinboard) {
    // ピンボードを転がり落ちるように縦向きにスポーン (Z軸を法線にする)
    body.quaternion.setFromEuler(
      Math.PI / 2,
      0,
      (Math.random() - 0.5) * 0.2
    );
    body.velocity.set((Math.random() - 0.5) * 1.2, -2.5, 0);
  } else {
    // 水平にスポーン
    body.quaternion.setFromEuler(0, Math.random() * Math.PI * 2, 0);
  }

  world.addBody(body);

  const obj = {
    mesh,
    body,
    type,
    value,
    tierIdx,
    radius,
    halfH,
    inPinboard: enterPinboard,
    yaw: Math.random() * Math.PI * 2,
    gradX: 0,
    gradZ: 0,
    tiltX: 0,
    tiltZ: 0,
    stackLoad: 0,
    supportCoins: [],
    grounded: Boolean(exactPos),
    chackerChecked: false,
    stuckTimer: 0,
    spawnTime: performance.now()
  };
  activeObjects.push(obj);
  return obj;
}

function removeObjectAt(idx) {
  const obj = activeObjects[idx];
  if (!obj) return;
  scene.remove(obj.mesh);
  world.removeBody(obj.body);
  activeObjects.splice(idx, 1);
}

// 初期フィールドのコイン整列配置 (本物のメダルゲームのように薄く重厚に敷き詰める)
function seedInitialTable() {
  // 下段フィールド 1層目（コイン直径 1.10 に対して十分な間隔を空けて初期干渉を防止）
  for (let z = 1.40; z <= 5.05; z += 1.15) {
    for (let x = -5.4; x <= 5.4; x += 1.16) {
      const jx = x + (Math.random() - 0.5) * 0.03;
      const jz = z + (Math.random() - 0.5) * 0.03;
      spawnCoin({ x: jx, y: BED_TOP_Y + COIN_HEIGHT / 2, z: jz, type: 'coin', exactPos: true });
    }
  }
  // 下段フィールド 2層目（うろこ状に少し重なったメダル層）
  for (let z = 1.85; z <= 4.55; z += 1.25) {
    for (let x = -4.6; x <= 4.6; x += 1.35) {
      const jx = x + (Math.random() - 0.5) * 0.03;
      spawnCoin({ x: jx, y: BED_TOP_Y + COIN_HEIGHT * 1.5, z, type: 'coin', exactPos: true });
    }
  }
  // 上段プッシャーの上
  for (let z = -2.25; z <= -0.35; z += 1.15) {
    for (let x = -4.8; x <= 4.8; x += 1.16) {
      const jx = x + (Math.random() - 0.5) * 0.03;
      const jz = z + (Math.random() - 0.5) * 0.03;
      spawnCoin({
        x: jx,
        y: PUSHER_TOP_Y + COIN_HEIGHT / 2,
        z: jz,
        type: 'coin',
        exactPos: true
      });
    }
  }
  // 中央にオーブ配置
  spawnCoin({ x: 0, y: BED_TOP_Y + COIN_HEIGHT * 2 + ORB_RADIUS, z: 2.8, type: 'orb', exactPos: true });
}

// ============================================================================
// コインタワー出現シーケンス管理:
// 1. RETRACT: プッシャーが露出していない状態(SCRAPER_FRONT_Z奥)まで完全に下げる（上段のコインを下段へ落とす）
// 2. FULL_PUSH: プッシャーを最前面(FRONT_EDGE_Z)まで出し切ることで盤面の全コインを押し出してクリアする
// 3. RETURN: プッシャーを定位置へ戻す
// 4. クリアされた盤面の上にコインタワーのみを出現させる！
// ============================================================================
const towerSweep = {
  phase: 'IDLE', // 'IDLE' | 'RETRACT' | 'WAIT_RETRACT' | 'FULL_PUSH' | 'WAIT_PUSH' | 'RETURN'
  timer: 0,
  queue: [] // [{ x, z }]
};

function spawnCoinTower(centerX = 0, centerZ = 2.6) {
  // 同時に2つ以上のタワーが出現しないよう、キューは常に単一タワーのみ保持する
  const clampedX = Math.max(-1.2, Math.min(1.2, centerX));
  towerSweep.queue = [{ x: clampedX, z: centerZ }];

  if (towerSweep.phase === 'IDLE') {
    towerSweep.phase = 'RETRACT';
    towerSweep.timer = 0;
    sfx.slotWin(false);
    slotStatusEl.textContent = '🏰 タワー準備：プッシャー全格納中...';
    createFloatingPopup('⚠️ タワー出現準備：盤面クリア開始!!', window.innerWidth * 0.5, window.innerHeight * 0.42, '#fde047');
  }
}

// 盤面クリア完了後に実際にコインタワーをテーブル面(BED_TOP_Y)から建設する関数
// （中央の芯を持たない中空構造で、半枚ずつ互い違いに噛み合う細長い18段バベル式円筒タワーを構築）
function buildTowerStructure(centerX = 0, centerZ = 2.6) {
  const layers = 18; // 細長くそびえ立つ18段タワー
  const outerCount = 6; // 1周6枚のスリムな円環（中央の芯なし）
  const outerRadius = 1.105; // 同一層の隣接コイン同士(弦長1.105 > 1.10)が反発せずピタッと細い円筒を描く半径

  for (let l = 0; l < layers; l++) {
    const y = BED_TOP_Y + COIN_HEIGHT / 2 + l * COIN_HEIGHT;
    const baseTwist = Math.floor(l / 2) * 0.04;

    // 外周バベルリングのみ（中央の芯なし・1段ごとにメダル半個分 = 0.5ピッチずつ互い違いにずらしてレンガ状に噛み合わせる）
    const halfPitchShift = (l % 2) * 0.5;
    for (let i = 0; i < outerCount; i++) {
      const angle = ((i + halfPitchShift) / outerCount) * Math.PI * 2 + baseTwist;
      spawnCoin({
        x: centerX + Math.cos(angle) * outerRadius,
        y,
        z: centerZ + Math.sin(angle) * outerRadius,
        type: 'coin',
        customValue: getBaseCoinValue() * 3,
        exactPos: true
      });
    }
  }
}

// ============================================================================
// 8. 3D → 2D スクリーンポップアップ演出 & 獲得レート計測
// ============================================================================
const popupContainer = document.getElementById('popup-container');
const recentEarnings = []; // { time, amount }

function recordEarning(amount) {
  state.coins += amount;
  state.lifetimeCoins += amount;
  // ジャックポットプールにも一部蓄積！
  const jpBoost = 1 + state.vipUpgrades.jackpotBoost * 0.5;
  state.jackpotPool += amount * 0.15 * jpBoost;
  recentEarnings.push({ time: performance.now(), amount });
}

function getCurrentCPS() {
  const now = performance.now();
  while (recentEarnings.length > 0 && now - recentEarnings[0].time > 3000) {
    recentEarnings.shift();
  }
  const sum = recentEarnings.reduce((acc, e) => acc + e.amount, 0);
  return sum / 3;
}

function projectToScreen(vec3) {
  const v = vec3.clone().project(camera);
  return {
    x: (v.x * 0.5 + 0.5) * window.innerWidth,
    y: (-v.y * 0.5 + 0.5) * window.innerHeight
  };
}

function createFloatingPopup(text, x, y, color = '#ffd700') {
  const el = document.createElement('div');
  el.className = 'floating-popup';
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  el.style.color = color;
  el.textContent = text;
  popupContainer.appendChild(el);
  setTimeout(() => el.remove(), 1300);
}

// ============================================================================
// 9. スロットマシン & FEVER モード & ジャックポットルーレット
// ============================================================================
let slotStock = 0;
let slotSpinning = false;
let feverTimeRemaining = 0;
let feverRainAccum = 0;

const SYMBOLS = ['777', 'ORB', 'TOW', 'ING', 'WIN', '111'];
const reelEls = [
  document.getElementById('reel-0'),
  document.getElementById('reel-1'),
  document.getElementById('reel-2')
];
const slotStockEl = document.getElementById('slot-stock');
const slotStatusEl = document.getElementById('slot-status');

function addSlotStock(amount = 1) {
  slotStock = Math.min(10, slotStock + amount);
  slotStockEl.textContent = slotStock;
  if (!slotSpinning && slotStock > 0) {
    startNextSlotSpin();
  }
}

function startNextSlotSpin() {
  if (slotSpinning || slotStock <= 0) return;
  slotStock--;
  slotStockEl.textContent = slotStock;
  slotSpinning = true;
  slotStatusEl.textContent = '🎰 抽選中...';

  reelEls.forEach((r) => r.classList.add('spinning'));

  // 当選抽選ロジック (オーブ確率強化を反映)
  const orbBonus = (state.upgrades.orbChance - 1) * 0.015;
  const roll = Math.random();
  let outcome = 'MISS';
  let finalReels = ['1', '3', '5'];

  if (roll < 0.11) {
    outcome = 'FEVER'; // 777: 確変フィーバータイム！
    finalReels = ['7', '7', '7'];
  } else if (roll < 0.25 + orbBonus) {
    outcome = 'ORB'; // ORB召喚
    finalReels = ['🔮', '🔮', '🔮'];
  } else if (roll < 0.31 + orbBonus * 0.5) {
    outcome = 'TOW'; // メダルタワー召喚（超巨大タワー化に伴い出現率を調整）
    finalReels = ['🏰', '🏰', '🏰'];
  } else if (roll < 0.56 + orbBonus) {
    outcome = 'ING'; // ダイヤインゴット召喚
    finalReels = ['💎', '💎', '💎'];
  } else if (roll < 0.82) {
    outcome = 'SHOWER'; // コインシャワー
    finalReels = ['🪙', '🪙', '🪙'];
  } else {
    // リーチハズレでも少しコイン還元
    outcome = 'SMALL';
    finalReels = ['7', '7', '🪙'];
  }

  const spinInterval = setInterval(() => {
    const pool = ['7', '🔮', '🏰', '🪙', '💎'];
    reelEls.forEach((r) => {
      if (r.classList.contains('spinning')) {
        r.textContent = pool[Math.floor(Math.random() * pool.length)];
      }
    });
  }, 75);

  [450, 850, 1250].forEach((delay, idx) => {
    setTimeout(() => {
      reelEls[idx].classList.remove('spinning');
      reelEls[idx].textContent = finalReels[idx];
      sfx.slotStop();
      if (idx === 2) {
        clearInterval(spinInterval);
        resolveSlotOutcome(outcome);
      }
    }, delay);
  });
}

function resolveSlotOutcome(outcome) {
  const slotMult = Math.pow(1.45, state.upgrades.slotMultiplier - 1);
  const baseVal = getBaseCoinValue() * slotMult;

  if (outcome === 'FEVER') {
    sfx.slotWin(true);
    const dur = 20 + state.vipUpgrades.feverDuration * 4;
    feverTimeRemaining = Math.max(feverTimeRemaining, dur);
    slotStatusEl.textContent = `🔥 777大当たり!! FEVER ${dur}秒突入!!`;
    createFloatingPopup('🔥 777 SUPER FEVER!! 🔥', window.innerWidth * 0.5, window.innerHeight * 0.35, '#ff2a85');
  } else if (outcome === 'ORB') {
    sfx.slotWin(false);
    slotStatusEl.textContent = '🔮 ラッキーオーブ召喚当選!!';
    spawnCoin({ x: (Math.random() - 0.5) * 4, y: 2.8, z: -1.1, type: 'orb' });
  } else if (outcome === 'TOW') {
    slotStatusEl.textContent = '🏰 メダルタワー建設当選!!';
    spawnCoinTower((Math.random() - 0.5) * 3.5, 2.6);
  } else if (outcome === 'ING') {
    sfx.slotWin(false);
    slotStatusEl.textContent = '💎 ダイヤインゴット×2 降臨!!';
    for (let i = -1; i <= 1; i += 2) {
      spawnCoin({ x: i * 2.2, y: 2.8, z: -1.2, type: 'ingot', customValue: baseVal * 50 });
    }
  } else if (outcome === 'SHOWER') {
    sfx.slotWin(false);
    const count = 18;
    slotStatusEl.textContent = `🪙 コインシャワー (+${count}枚降臨)!!`;
    for (let i = 0; i < count; i++) {
      setTimeout(() => {
        spawnCoin({
          x: (Math.random() - 0.5) * 9.0,
          y: 2.8 + (i % 3) * 0.45,
          z: -1.4 + Math.random() * 4.2,
          type: 'coin',
          customValue: baseVal * 1.5
        });
      }, i * 55);
    }
  } else {
    slotStatusEl.textContent = '✨ 小当たり！コイン3枚補充';
    for (let i = -1; i <= 1; i++) {
      spawnCoin({ x: i * 2.2 + (Math.random() - 0.5) * 0.5, y: 2.6, z: -1.2, type: 'coin', customValue: baseVal });
    }
  }

  setTimeout(() => {
    slotSpinning = false;
    if (slotStock > 0) {
      startNextSlotSpin();
    }
  }, 600);
}

// ============================================================================
// 10. ジャックポットルーレット (オーブ3個達成時)
// ============================================================================
const rouletteOverlay = document.getElementById('roulette-overlay');
const wheelCanvas = document.getElementById('wheel-canvas');
const wheelCtx = wheelCanvas.getContext('2d');
const rouletteResultEl = document.getElementById('roulette-result');

const WHEEL_WEDGES = [
  { label: 'MINI JP (30%)', color: '#2563eb', type: 'MINI' },
  { label: 'TOWER + 50枚', color: '#059669', type: 'TOWER' },
  { label: 'MAJOR JP (60%)', color: '#9333ea', type: 'MAJOR' },
  { label: 'SUPER FEVER', color: '#db2777', type: 'FEVER' },
  { label: '★ GRAND JP 100% ★', color: '#d97706', type: 'GRAND' },
  { label: 'VIPチップ +2', color: '#4f46e5', type: 'VIP' }
];

let wheelAngle = 0;
let isRouletteActive = false;

function drawWheel(angle) {
  const cx = wheelCanvas.width / 2;
  const cy = wheelCanvas.height / 2;
  const r = cx - 10;
  wheelCtx.clearRect(0, 0, wheelCanvas.width, wheelCanvas.height);

  const arc = (Math.PI * 2) / WHEEL_WEDGES.length;
  WHEEL_WEDGES.forEach((w, i) => {
    const start = angle + i * arc;
    const end = start + arc;
    wheelCtx.beginPath();
    wheelCtx.moveTo(cx, cy);
    wheelCtx.arc(cx, cy, r, start, end);
    wheelCtx.closePath();
    wheelCtx.fillStyle = w.color;
    wheelCtx.fill();
    wheelCtx.lineWidth = 2;
    wheelCtx.strokeStyle = '#fde047';
    wheelCtx.stroke();

    wheelCtx.save();
    wheelCtx.translate(cx, cy);
    wheelCtx.rotate(start + arc / 2);
    wheelCtx.textAlign = 'right';
    wheelCtx.fillStyle = '#ffffff';
    wheelCtx.font = 'bold 13px sans-serif';
    wheelCtx.fillText(w.label, r - 14, 5);
    wheelCtx.restore();
  });

  // 中心円
  wheelCtx.beginPath();
  wheelCtx.arc(cx, cy, 24, 0, Math.PI * 2);
  wheelCtx.fillStyle = '#fbbf24';
  wheelCtx.fill();
}

function triggerJackpotRoulette() {
  if (isRouletteActive) return;
  isRouletteActive = true;
  rouletteOverlay.classList.remove('hidden');
  rouletteResultEl.textContent = '運命のルーレット回転中...!!';

  // 既存のキャンバスピクセルサイズに合わせて描画
  if (wheelCanvas.width !== 320) {
    wheelCanvas.width = 320;
    wheelCanvas.height = 320;
  }

  const startAngle = wheelAngle;
  const totalRotation = Math.PI * 2 * (6 + Math.random() * 4);
  const duration = 3400;
  const startTime = performance.now();

  function animateWheel(now) {
    const t = Math.min(1, (now - startTime) / duration);
    // Ease out quart
    const ease = 1 - Math.pow(1 - t, 4);
    wheelAngle = startAngle + totalRotation * ease;
    drawWheel(wheelAngle);

    if (t < 1) {
      requestAnimationFrame(animateWheel);
    } else {
      // 上部ポインター (角度 = -Math.PI / 2) が指しているウェッジを計算
      const arc = (Math.PI * 2) / WHEEL_WEDGES.length;
      const norm = ((-Math.PI / 2 - wheelAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      const idx = Math.floor(norm / arc) % WHEEL_WEDGES.length;
      const prize = WHEEL_WEDGES[idx];
      applyRoulettePrize(prize);
    }
  }
  requestAnimationFrame(animateWheel);
}

function applyRoulettePrize(prize) {
  sfx.slotWin(true);
  const jp = state.jackpotPool;
  if (prize.type === 'GRAND') {
    const win = jp;
    recordEarning(win);
    state.jackpotPool = 5000 * getVipMultiplier();
    rouletteResultEl.textContent = `🏆 GRAND JACKPOT!! +${formatNumber(win)} メダル獲得!!`;
    spawnFountain(45);
  } else if (prize.type === 'MAJOR') {
    const win = jp * 0.6;
    recordEarning(win);
    state.jackpotPool *= 0.5;
    rouletteResultEl.textContent = `🎉 MAJOR JACKPOT!! +${formatNumber(win)} メダル獲得!!`;
    spawnFountain(30);
  } else if (prize.type === 'MINI') {
    const win = jp * 0.3;
    recordEarning(win);
    rouletteResultEl.textContent = `✨ MINI JACKPOT!! +${formatNumber(win)} メダル獲得!!`;
    spawnFountain(20);
  } else if (prize.type === 'TOWER') {
    rouletteResultEl.textContent = `🏰 巨大メダルタワー降臨!!`;
    spawnCoinTower(0, 2.6);
  } else if (prize.type === 'FEVER') {
    const dur = 25 + state.vipUpgrades.feverDuration * 4;
    feverTimeRemaining += dur;
    rouletteResultEl.textContent = `🔥 SUPER FEVER +${dur}秒 発動!!`;
  } else if (prize.type === 'VIP') {
    state.vipChips += 2;
    rouletteResultEl.textContent = `👑 VIPチップ +2個 直接獲得!! (永続倍率UP!)`;
  }

  setTimeout(() => {
    rouletteOverlay.classList.add('hidden');
    isRouletteActive = false;
    updateUI();
  }, 2400);
}

function spawnFountain(count) {
  for (let i = 0; i < count; i++) {
    setTimeout(() => {
      spawnCoin({
        x: (Math.random() - 0.5) * 9,
        y: 2.8 + (i % 4) * 0.4,
        z: -1.3 + Math.random() * 4.2,
        type: i % 15 === 0 ? 'ingot' : 'coin'
      });
    }, i * 50);
  }
}

// ============================================================================
// 11. コイン投入操作 & アクティブスキル
// ============================================================================
let lastManualDropTime = 0;
let isPointerDown = false;
let pointerWorldX = 0;

function tryDropPlayerCoin(targetX = 0, isAuto = false) {
  const now = performance.now();
  if (!isAuto && now - lastManualDropTime < 110) return;

  // FEVER中はコイン消費ゼロ！通常時は1枚消費（0枚の時は救済で無料投入可能）
  if (feverTimeRemaining <= 0 && state.coins >= 1) {
    state.coins -= 1;
  }

  if (!isAuto) lastManualDropTime = now;
  sfx.coinDrop();

  const count = state.upgrades.multiDrop;

  for (let i = 0; i < count; i++) {
    const spreadX = count > 1 ? (i - (count - 1) / 2) * 0.85 : 0;
    const x = Math.max(-5.2, Math.min(5.2, targetX + spreadX + (Math.random() - 0.5) * 0.25));

    // 通常コインをピンボードへ投入
    spawnCoin({
      x,
      y: 8.35 + i * 0.18,
      z: -2.95,
      type: 'coin',
      standUp: true
    });
  }
}

// マウス/タッチ座標から投入X座標を計算
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
const dropPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 2.95);
const intersectPt = new THREE.Vector3();

function updatePointerWorldX(clientX, clientY) {
  pointerNDC.x = (clientX / window.innerWidth) * 2 - 1;
  pointerNDC.y = -(clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, camera);
  if (raycaster.ray.intersectPlane(dropPlane, intersectPt)) {
    pointerWorldX = Math.max(-5.4, Math.min(5.4, intersectPt.x));
    dropZoneMesh.position.x = pointerWorldX * 0.15;
  }
}

container.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  isPointerDown = true;
  updatePointerWorldX(e.clientX, e.clientY);
  tryDropPlayerCoin(pointerWorldX, false);
});

window.addEventListener('pointermove', (e) => {
  updatePointerWorldX(e.clientX, e.clientY);
});

window.addEventListener('pointerup', () => {
  isPointerDown = false;
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    tryDropPlayerCoin((Math.random() - 0.5) * 8, false);
  }
});

// アクティブスキル管理
const skillCooldowns = {
  shake: { remain: 0, max: 12, btn: document.getElementById('skill-shake'), cdEl: document.getElementById('cd-shake') },
  magnet: { remain: 0, max: 22, btn: document.getElementById('skill-magnet'), cdEl: document.getElementById('cd-magnet') },
  tower: { remain: 0, max: 35, btn: document.getElementById('skill-tower'), cdEl: document.getElementById('cd-tower') }
};

let cameraShakeIntensity = 0;

document.getElementById('skill-shake').addEventListener('click', () => {
  if (skillCooldowns.shake.remain > 0) return;
  skillCooldowns.shake.remain = skillCooldowns.shake.max;
  sfx.shake();
  cameraShakeIntensity = 0.38;
  // 跳ね上がらせず、重みのある振動で手前(+Z)へズシッと滑り出させる（タワーや重なったメダルも一体となって前進）
  activeObjects.forEach((o) => {
    if (!o.inPinboard && o.body.position.y >= -0.2) {
      const isStacked = (o.stackLoad || 0) > 0.5 || (o.supportCoins && o.supportCoins.length > 0);
      const dz = isStacked ? 0.38 : 0.32 + Math.random() * 0.14;
      o.body.position.z += dz;
      o.body.velocity.z = Math.max(o.body.velocity.z, 1.8);
    }
  });
  createFloatingPopup('💥 台シェイク発動!!', window.innerWidth * 0.5, window.innerHeight * 0.5, '#f97316');
});

document.getElementById('skill-magnet').addEventListener('click', () => {
  if (skillCooldowns.magnet.remain > 0) return;
  skillCooldowns.magnet.remain = skillCooldowns.magnet.max;
  sfx.slotWin(false);
  activeObjects.forEach((o) => {
    if (!o.inPinboard && o.body.position.y >= -0.2) {
      o.body.position.z += 0.55;
      o.body.velocity.z = Math.max(o.body.velocity.z, 2.8);
      o.body.velocity.x *= 0.25; // 横落ちを防いで中央手前に集める！
    }
  });
  createFloatingPopup('🧲 グラビティ吸引!!', window.innerWidth * 0.5, window.innerHeight * 0.5, '#38bdf8');
});

document.getElementById('skill-tower').addEventListener('click', () => {
  if (skillCooldowns.tower.remain > 0) return;
  skillCooldowns.tower.remain = skillCooldowns.tower.max;
  spawnCoinTower((Math.random() - 0.5) * 3.0, 2.3);
});

// ============================================================================
// 12. ショップUI・転生システム・ボタンイベント
// ============================================================================
const shopDomRefs = []; // { def, lvlStore, isVip, itemEl, lvlEl, effectEl, btnEl }

function initShopLists() {
  shopDomRefs.length = 0;
  buildCategoryList('upgrade-list-core', CORE_UPGRADES, state.upgrades, false);
  buildCategoryList('upgrade-list-gimmicks', GIMMICK_UPGRADES, state.upgrades, false);
  buildCategoryList('upgrade-list-vip', VIP_UPGRADES, state.vipUpgrades, true);
  refreshShopLists();
}

function tryBuyUpgrade(def, lvlStore, isVip) {
  const curLvl = lvlStore[def.id] || 0;
  if (curLvl >= def.maxLevel) return false;
  const curCost = getUpgradeCost(def, curLvl);
  if (isVip) {
    if (state.vipChips < curCost) return false;
    state.vipChips -= curCost;
  } else {
    if (state.coins < curCost) return false;
    state.coins -= curCost;
  }
  lvlStore[def.id] = curLvl + 1;
  sfx.buyUpgrade();
  updateSideGuards();
  saveState();
  refreshShopLists();
  updateUI();
  return true;
}

// 押しっぱなし連続購入タイマー管理
let holdBuyDelayTimer = null;
let holdBuyIntervalTimer = null;
let holdBuyTickCount = 0;

function stopHoldBuy() {
  if (holdBuyDelayTimer !== null) {
    clearTimeout(holdBuyDelayTimer);
    holdBuyDelayTimer = null;
  }
  if (holdBuyIntervalTimer !== null) {
    clearInterval(holdBuyIntervalTimer);
    holdBuyIntervalTimer = null;
  }
  holdBuyTickCount = 0;
}

window.addEventListener('pointerup', stopHoldBuy);
window.addEventListener('pointercancel', stopHoldBuy);
window.addEventListener('blur', stopHoldBuy);

function buildCategoryList(containerId, defs, lvlStore, isVip) {
  const wrap = document.getElementById(containerId);
  wrap.innerHTML = '';

  defs.forEach((def) => {
    const item = document.createElement('div');
    item.className = 'upg-item';
    item.innerHTML = `
      <div class="upg-info">
        <div class="upg-title">
          <span>${def.name}</span>
          <span class="upg-lvl"></span>
        </div>
        <div class="upg-desc">${def.desc}</div>
        <div class="upg-effect"></div>
      </div>
      <button type="button" class="upg-buy ${isVip ? 'vip-buy' : ''}"></button>
    `;

    const lvlEl = item.querySelector('.upg-lvl');
    const effectEl = item.querySelector('.upg-effect');
    const btnEl = item.querySelector('button');

    btnEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || btnEl.disabled) return;
      e.preventDefault();
      stopHoldBuy();

      // 押した瞬間に1回購入
      if (!tryBuyUpgrade(def, lvlStore, isVip)) return;

      // 押しっぱなしで連続高速購入（長押しするほど加速して一気に購入可能）
      holdBuyDelayTimer = setTimeout(() => {
        holdBuyIntervalTimer = setInterval(() => {
          holdBuyTickCount++;
          const batchCount = holdBuyTickCount > 25 ? 3 : holdBuyTickCount > 10 ? 2 : 1;
          for (let b = 0; b < batchCount; b++) {
            if (!tryBuyUpgrade(def, lvlStore, isVip)) {
              stopHoldBuy();
              break;
            }
          }
        }, 45);
      }, 200);
    });

    btnEl.addEventListener('pointerleave', stopHoldBuy);

    wrap.appendChild(item);
    shopDomRefs.push({ def, lvlStore, isVip, itemEl: item, lvlEl, effectEl, btnEl });
  });
}

function refreshShopLists() {
  shopDomRefs.forEach((ref) => {
    const { def, lvlStore, isVip, itemEl, lvlEl, effectEl, btnEl } = ref;
    const lvl = lvlStore[def.id] || 0;
    const isMax = lvl >= def.maxLevel;
    const cost = getUpgradeCost(def, lvl);
    const currency = isVip ? state.vipChips : state.coins;
    const canAfford = !isMax && currency >= cost;

    itemEl.classList.toggle('can-afford', canAfford);
    lvlEl.textContent = `Lv.${lvl}${def.maxLevel < 900 ? '/' + def.maxLevel : ''}`;
    effectEl.textContent = def.effectText(lvl);
    btnEl.disabled = !canAfford;
    btnEl.textContent = isMax ? 'MAX' : `${formatNumber(cost)} ${isVip ? 'VIP' : '🪙'}`;
  });
}

// 転生で獲得可能なVIPチップ計算
function calcPendingVipChips() {
  // 累計10,000コインからVIPチップ獲得可能 (平方根スケール)
  const totalPotential = Math.floor(Math.pow(state.lifetimeCoins / 8000, 0.55));
  return Math.max(0, totalPotential - state.vipChips);
}

document.getElementById('btn-prestige').addEventListener('click', () => {
  const gain = calcPendingVipChips();
  if (gain <= 0) return;

  state.vipChips += gain;
  const startCoins = 120 * Math.pow(5, state.vipUpgrades.startingCoins);
  state.coins = startCoins;
  state.orbsCollected = 0;
  state.jackpotPool = 5000 * getVipMultiplier();
  state.upgrades = structuredClone(DEFAULT_STATE.upgrades);

  // フィールドのコインをリセットして再配置
  while (activeObjects.length > 0) {
    removeObjectAt(0);
  }
  seedInitialTable();
  updateSideGuards();
  saveState();
  initShopLists();
  updateUI();
  sfx.slotWin(true);
  createFloatingPopup(`👑 カジノ転生完了!! +${gain} VIPチップ!`, window.innerWidth * 0.5, window.innerHeight * 0.4, '#e879f9');
});

// タブ切り替え
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab).classList.add('active');
  });
});

// 上部コントロールボタン
document.getElementById('btn-camera').addEventListener('click', (e) => {
  currentCamPreset = (currentCamPreset + 1) % CAMERA_PRESETS.length;
  applyCameraPreset(currentCamPreset);
  e.currentTarget.textContent = `🎥 視点: ${CAMERA_PRESETS[currentCamPreset].name}`;
});

document.getElementById('btn-sound').addEventListener('click', (e) => {
  sfx.enabled = !sfx.enabled;
  e.currentTarget.textContent = `🔊 音: ${sfx.enabled ? 'ON' : 'OFF'}`;
});

document.getElementById('btn-reset').addEventListener('click', () => {
  if (!confirm('セーブデータを完全に初期化しますか？')) return;
  localStorage.removeItem('hyper_coin_pusher_3d_v1');
  location.reload();
});

// ============================================================================
// 13. UI更新ループ
// ============================================================================
const hudCoins = document.getElementById('hud-coins');
const hudCoinVal = document.getElementById('hud-coin-val');
const hudCps = document.getElementById('hud-cps');
const hudVip = document.getElementById('hud-vip');
const hudVipMult = document.getElementById('hud-vip-mult');
const hudJackpot = document.getElementById('hud-jackpot');
const feverBanner = document.getElementById('fever-banner');
const feverTimerEl = document.getElementById('fever-timer');
const tierSwatch = document.getElementById('tier-swatch');
const tierName = document.getElementById('tier-name');
const tierSub = document.getElementById('tier-sub');
const presLifetime = document.getElementById('pres-lifetime');
const presGain = document.getElementById('pres-gain');
const btnPrestige = document.getElementById('btn-prestige');

function updateUI() {
  hudCoins.textContent = formatNumber(state.coins);
  hudCoinVal.textContent = formatNumber(getBaseCoinValue());
  hudCps.innerHTML = `獲得レート: ${formatNumber(getCurrentCPS())} /秒 | 1枚価値: <span id="hud-coin-val">${formatNumber(getBaseCoinValue())}</span>`;
  hudVip.textContent = formatNumber(state.vipChips);
  hudVipMult.textContent = `永続倍率: x${formatNumber(getVipMultiplier())}`;
  hudJackpot.textContent = formatNumber(state.jackpotPool);

  // オーブスロット表示
  for (let i = 0; i < 3; i++) {
    const dot = document.getElementById(`orb-${i}`);
    if (dot) dot.classList.toggle('filled', i < state.orbsCollected);
  }

  // コインティア表示
  const tIdx = getTierIndex();
  const tier = COIN_TIERS[tIdx];
  tierSwatch.style.background = tier.css;
  tierName.textContent = tier.name;
  tierSub.textContent = `基本価値 Lv.${state.upgrades.coinValue} (5Lv毎に進化＆価値2.5倍!)`;

  // 転生タブ更新
  const gain = calcPendingVipChips();
  presLifetime.textContent = formatNumber(state.lifetimeCoins);
  presGain.textContent = `+${formatNumber(gain)} VIP`;
  btnPrestige.disabled = gain <= 0;
  btnPrestige.textContent = gain > 0 ? `👑 転生する (+${formatNumber(gain)} VIP)` : '累計8,000以上で転生可能';
}

// ============================================================================
// 14. メインアニメーション＆重厚メダル物理エンジン（跳ね返りゼロ・うろこ重なり対応）
// ============================================================================
let pusherPhase = 0;
let autoDropAccum = 0;
let uiRefreshAccum = 0;
let saveAccum = 0;
let physicsAccum = 0;
let lastTime = performance.now();

// 重みのある落下感にするため重力を強めに設定
world.gravity.set(0, -34, 0);

const tempEuler = new THREE.Euler();
const tempQuat = new THREE.Quaternion();
const tempQuatYaw = new THREE.Quaternion();
const tempQuatTilt = new THREE.Quaternion();
const tempNormal = new THREE.Vector3();
const UP_AXIS = new THREE.Vector3(0, 1, 0);

// コイン円周上のサンプル方向キャッシュ（8方向：外側リム＆内側リング用）
const DISK_SAMPLE_DIRS = Array.from({ length: 8 }, (_, k) => {
  const a = (k * Math.PI) / 4;
  return { ux: Math.cos(a), uz: Math.sin(a) };
});

// メダルの姿勢更新（ワールド空間の接触面勾配 gradX, gradZ とコイン自身のスピン角 yaw を分離して合成）
// ※従来の Euler('YXZ') のように yaw によって傾き方向がねじれる不具合を完全に排除し、
//   どの向きに回転しているコインでも必ず接触面の3D法線ベクトルに沿って正確に傾くようにする
function applyDeckCoinOrientation(obj, targetGradX, targetGradZ) {
  if (obj.type !== 'coin') return;
  obj.gradX += (targetGradX - obj.gradX) * 0.42;
  obj.gradZ += (targetGradZ - obj.gradZ) * 0.42;

  // 平面 Y(x, z) = y0 + gradX*(x - x0) + gradZ*(z - z0) の上向き単位法線ベクトル N = normalize(-gradX, 1, -gradZ)
  const gx = obj.gradX;
  const gz = obj.gradZ;
  const invLen = 1 / Math.sqrt(1 + gx * gx + gz * gz);
  tempNormal.set(-gx * invLen, invLen, -gz * invLen);

  // 1) コイン自身の軸周りスピン (yaw)
  tempQuatYaw.setFromAxisAngle(UP_AXIS, obj.yaw);
  // 2) ワールド空間での傾き回転 (UP_AXIS -> 法線ベクトル tempNormal)
  tempQuatTilt.setFromUnitVectors(UP_AXIS, tempNormal);
  // 3) 合成: q = qTilt * qYaw
  tempQuat.multiplyQuaternions(tempQuatTilt, tempQuatYaw);

  obj.body.quaternion.set(tempQuat.x, tempQuat.y, tempQuat.z, tempQuat.w);
  obj.body.angularVelocity.set(0, 0, 0);
}

// 指定したワールド座標 (wx, wz) における下層メダル群＋盤面の高さを正確に計算するヘルパー
function sampleSupportHeightAt(wx, wz, deckY, lowers) {
  let bestH = deckY;
  let bestCoin = null;
  for (let k = 0; k < lowers.length; k++) {
    const B = lowers[k];
    // 球体オーブの上にはメダルが乗らないようにサポート面から除外
    if (B.type === 'orb') continue;
    const pb = B.body.position;
    const bx = wx - pb.x;
    const bz = wz - pb.z;
    const bDist = Math.hypot(bx, bz);
    if (bDist <= B.radius) {
      const bgx = B.gradX || 0;
      const bgz = B.gradZ || 0;
      const bScale = Math.sqrt(1 + bgx * bgx + bgz * bgz);
      // 下層メダルBの傾きを考慮した上面の正確な3D高さ
      let topH = pb.y + B.halfH * bScale + bgx * bx + bgz * bz;
      // 外周8%のエッジ部分には滑らかな面取り(ベベル)を持たせ、1mmかすめた時の不自然な跳ね上がりを防ぐ
      if (bDist > B.radius * 0.92) {
        const bevel = (B.radius - bDist) / (B.radius * 0.08);
        const botH = Math.max(deckY, pb.y - B.halfH * bScale);
        topH = botH + (topH - botH) * bevel;
      }
      if (topH > bestH) {
        bestH = topH;
        bestCoin = B;
      }
    }
  }
  return { h: bestH, coin: bestCoin };
}

// 1) 上部ピンボード内の重厚な落下・釘衝突処理（引っかかりゼロ＆滑らかな落下）
function updatePinboardCoin(obj, subDt) {
  const pos = obj.body.position;
  const vel = obj.body.velocity;
  const r = obj.radius;

  pos.z = -2.95;
  vel.z = 0;

  // 落下速度を安定化（止まらず重厚に落ちる速度域を維持）
  if (vel.y < -10.5) vel.y = -10.5;
  if (vel.y > -1.5) vel.y -= 22.0 * subDt;

  // 左右壁との反射
  const maxPinX = TABLE_HALF_W - r - 0.15;
  if (pos.x > maxPinX) {
    pos.x = maxPinX;
    vel.x = -Math.abs(vel.x) * 0.35 - 0.8;
  } else if (pos.x < -maxPinX) {
    pos.x = -maxPinX;
    vel.x = Math.abs(vel.x) * 0.35 + 0.8;
  }

  // ピン(釘)との解析的円衝突（中心間距離 minDist = r + PIN_RADIUS = 0.64）
  const minDist = r + PIN_RADIUS;
  for (let i = 0; i < pinPositions.length; i++) {
    const pin = pinPositions[i];
    const dx = pos.x - pin.x;
    const dy = pos.y - pin.y;
    if (Math.abs(dx) >= minDist || Math.abs(dy) >= minDist) continue;
    const dist = Math.hypot(dx, dy);
    if (dist < minDist) {
      let nx = dist > 0.0001 ? dx / dist : (i % 2 === 0 ? 1 : -1);
      let ny = dist > 0.0001 ? dy / dist : 0;

      // ピンの真上付近に当たった場合は必ず左右どちらかに角度をつけて、ピン上に居座るのを100%防止
      if (ny > 0.75 && Math.abs(nx) < 0.38) {
        const side = Math.abs(dx) > 0.01 ? Math.sign(dx) : (Math.random() < 0.5 ? 1 : -1);
        nx = side * 0.45;
        ny = 0.89;
      }

      const pen = minDist - dist;
      pos.x += nx * pen;
      pos.y += ny * pen;

      const vn = vel.x * nx + vel.y * ny;
      if (vn < 0) {
        const restitution = 0.16;
        vel.x -= (1 + restitution) * vn * nx;
        vel.y -= (1 + restitution) * vn * ny;
      }
      // 釘の上半分に接触した時は横へ転がり落ちる速度を確実に与える
      if (ny > 0.2 && Math.abs(vel.x) < 1.5) {
        vel.x = (nx >= 0 ? 1 : -1) * (1.6 + Math.random() * 0.4);
      }
      obj.yaw += vel.x * subDt * 1.8;
    }
  }

  // 万が一ピンボード内で減速した場合の強制落下アシスト
  if (Math.hypot(vel.x, vel.y) < 1.2) {
    obj.stuckTimer += subDt;
    if (obj.stuckTimer > 0.05) {
      vel.x += (pos.x >= 0 ? -2.0 : 2.0);
      vel.y = -3.5;
      obj.stuckTimer = 0;
    }
  } else {
    obj.stuckTimer = 0;
  }

  // ピンボード内では縦向き姿勢を維持
  tempEuler.set(Math.PI / 2, 0, obj.yaw);
  tempQuat.setFromEuler(tempEuler);
  obj.body.quaternion.set(tempQuat.x, tempQuat.y, tempQuat.z, tempQuat.w);
  obj.body.angularVelocity.set(0, 0, 0);
}

// 2) 単体オブジェクトの壁・プッシャー前面・サイドガード境界クランプ
function clampHorizontalBoundaries(obj, pusherFrontZ, pusherVz) {
  const pos = obj.body.position;
  const vel = obj.body.velocity;
  const r = obj.radius;

  const isFullSweep = towerSweep.phase === 'FULL_PUSH' || towerSweep.phase === 'WAIT_PUSH';

  // タワー準備の全押し出し(FULL_PUSH)中は、盤面上の全物体をプッシャー前面で確実に前へ一掃する
  if (isFullSweep && pos.y >= -0.35 && pos.y < 3.5) {
    if (pos.z - r < pusherFrontZ) {
      pos.z = pusherFrontZ + r + 0.004;
      const pushV = Math.max(1.5, pusherVz);
      if (vel.z < pushV) vel.z = pushV;
      obj.pushed = true;
    }
    const maxSweepX = TABLE_HALF_W - r;
    if (pos.x > maxSweepX) pos.x = maxSweepX;
    else if (pos.x < -maxSweepX) pos.x = -maxSweepX;
    return;
  }

  // 上段プッシャー上の背面スクレーパー壁クランプ（プッシャー後退時にせき止めて前へ押し出す）
  if (pos.z < pusherFrontZ && pos.y >= PUSHER_TOP_Y - 0.15) {
    if (pos.z - r <= SCRAPER_FRONT_Z + 0.004) {
      if (pos.z - r < SCRAPER_FRONT_Z) {
        pos.z = SCRAPER_FRONT_Z + r;
        if (vel.z < 0) vel.z = 0;
      }
      if (pusherVz < -0.01) {
        obj.pushed = true;
      }
    }
  } else if (pos.y < PUSHER_TOP_Y - 0.02 && pos.y >= -0.35) {
    // 下段テーブル上のプッシャー前面クランプ
    if (pos.z - r <= pusherFrontZ + 0.004 && pos.z > pusherFrontZ - PUSHER_DEPTH - 3.0) {
      if (pos.z - r < pusherFrontZ) {
        pos.z = pusherFrontZ + r + 0.002;
        const pushV = Math.max(0, pusherVz);
        if (vel.z < pushV) vel.z = pushV;
      }
      if (pusherVz > 0.01) {
        obj.pushed = true;
      }
    }
  }

  // 左右の固定壁およびサイドガード壁クランプ
  const hasSideWall =
    pos.y > -0.1 && (pos.z <= 0.25 || (pos.z <= currentSideGuardMaxZ && pos.y < 1.65));
  if (hasSideWall) {
    const maxAbsX = TABLE_HALF_W - r;
    if (pos.x > maxAbsX) {
      pos.x = maxAbsX;
      if (vel.x > 0) vel.x = 0;
    } else if (pos.x < -maxAbsX) {
      pos.x = -maxAbsX;
      if (vel.x < 0) vel.x = 0;
    }
  }
}

// 3) 全体の重厚物理ソルバー（プッシャー搬送・摩擦減衰・連鎖押し出し・うろこ重なり・タワー追従）
function resolveObjectCollisions(subDt, pusherFrontZ, pusherVz) {
  const n = activeObjects.length;
  const pinboardObjects = [];
  const deckObjects = [];

  // ステップA: ピンボード処理 ＆ ピンボード出口から上段プッシャーへの確実な送り出し
  for (let i = 0; i < n; i++) {
    const obj = activeObjects[i];
    const pos = obj.body.position;
    const vel = obj.body.velocity;

    if (obj.inPinboard) {
      // ピンボード下端 (Y <= PUSHER_TOP_Y + 0.55) に到達したら、確実にピンボードから出して上段プッシャーへ合流させる！
      if (pos.y <= PUSHER_TOP_Y + 0.55) {
        obj.inPinboard = false;
        pos.y = PUSHER_TOP_Y + obj.halfH;
        pos.z = SCRAPER_FRONT_Z + obj.radius + 0.12 + Math.random() * 0.20;
        vel.y = 0;
        vel.x *= 0.25;
        vel.z = 2.2;
        obj.gradX = 0;
        obj.gradZ = 0;
        obj.grounded = true;
        applyDeckCoinOrientation(obj, 0, 0);
      } else {
        updatePinboardCoin(obj, subDt);
        pinboardObjects.push(obj);
        continue;
      }
    }

    obj.pushed = false;
    obj.stepDx = 0;
    obj.stepDz = 0;
    deckObjects.push(obj);

    const hasCoinBeneath = obj.supportCoins && obj.supportCoins.length > 0;

    // 上段プッシャー天板に直接乗っている1層目オブジェクトのみプッシャーと一緒に移動させる
    // （2層目以降のコインはStep Cの静止摩擦追従で1層目から100%移動量を受け継ぐため二重移動させない）
    const onUpperDeck =
      !hasCoinBeneath &&
      pos.z <= pusherFrontZ &&
      pos.y >= PUSHER_TOP_Y - 0.12 &&
      pos.y <= PUSHER_TOP_Y + obj.halfH + COIN_HEIGHT * 0.9 &&
      Math.abs(pos.x) <= TABLE_HALF_W;

    if (onUpperDeck) {
      pos.z += pusherVz * subDt;
    }

    // 接地しているオブジェクトの摩擦減衰（コインは強い金属摩擦で静止、球体オーブは低い転がり抵抗で滑らかに転がる）
    if (obj.grounded) {
      if (obj.type === 'orb') {
        vel.x *= 0.985;
        vel.z *= 0.985;
        if (Math.abs(vel.x) < 0.015) vel.x = 0;
        if (Math.abs(vel.z) < 0.015) vel.z = 0;
      } else {
        const damp = hasCoinBeneath ? 0.20 : 0.45;
        vel.x *= damp;
        vel.z *= damp;
        const stopThresh = hasCoinBeneath ? 0.12 : 0.08;
        if (Math.abs(vel.x) < stopThresh) vel.x = 0;
        if (Math.abs(vel.z) < stopThresh) vel.z = 0;
      }
    }

    clampHorizontalBoundaries(obj, pusherFrontZ, pusherVz);
  }

  // ピンボード内のコイン同士が重なって詰まらないようX-Y平面で下方向へ押し流す
  for (let i = 0; i < pinboardObjects.length; i++) {
    const A = pinboardObjects[i];
    const pa = A.body.position;
    for (let j = i + 1; j < pinboardObjects.length; j++) {
      const B = pinboardObjects[j];
      const pb = B.body.position;
      const minD = (A.radius + B.radius) * 0.92;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      if (Math.abs(dx) >= minD || Math.abs(dy) >= minD) continue;
      const dist = Math.hypot(dx, dy);
      if (dist < minD && dist > 0.0001) {
        const pen = minD - dist;
        const nx = dx / dist;
        const ny = dy / dist;
        pa.x -= nx * pen * 0.5;
        pb.x += nx * pen * 0.5;
        // 下にある方のコインを優先的に下へ押し出して滞留を防ぐ
        if (pa.y < pb.y) {
          pa.y -= Math.abs(ny) * pen * 0.8;
        } else {
          pb.y -= Math.abs(ny) * pen * 0.8;
        }
      }
    }
  }

  // ステップB: 奥(-Z)から手前(+Z)へ順番に並べて、同一層の水平衝突解決＆プッシャー押し出し伝達
  deckObjects.sort((a, b) => a.body.position.z - b.body.position.z);
  const m = deckObjects.length;

  for (let iter = 0; iter < 4; iter++) {
    for (let i = 0; i < m; i++) {
      const A = deckObjects[i];
      const pa = A.body.position;
      const va = A.body.velocity;

      for (let j = i + 1; j < m; j++) {
        const B = deckObjects[j];
        const pb = B.body.position;

        const minDistXZ = A.radius + B.radius;
        const dz = pb.z - pa.z;
        if (dz >= minDistXZ) break; // Zソート済みなのでこれ以上先は離れている

        const dx = pb.x - pa.x;
        if (Math.abs(dx) >= minDistXZ) continue;

        const minDistY = A.halfH + B.halfH;
        const dy = pb.y - pa.y;
        const absDy = Math.abs(dy);
        const involvesOrb = A.type === 'orb' || B.type === 'orb';

        // 1) 完全に同じ層にあるメダル同士の水平衝突 (absDy < minDistY * 0.35)
        //    または球体オーブの下半球側面とメダルの接触 (absDy < minDistY * 0.85)
        // ※斜めに重なっている上下のコイン同士(absDy >= minDistY * 0.35)を水平に反発させると、
        //   Step Cの摩擦追従とループして永久機関のように自走してしまうため絶対に水平反発させない！
        if (absDy < minDistY * (involvesOrb ? 0.85 : 0.35)) {
          const distXZ = Math.hypot(dx, dz);
          const effMinDistXZ = involvesOrb
            ? Math.max(minDistXZ * 0.58, Math.sqrt(Math.max(0.05, minDistXZ * minDistXZ - absDy * absDy * 0.82)))
            : minDistXZ;
          if (distXZ >= effMinDistXZ) continue;

          const overlapXZ = effMinDistXZ - distXZ;
          if (overlapXZ <= 0.0015) continue;

          let nx = 0;
          let nz = 1;
          if (distXZ > 0.0001) {
            nx = dx / distXZ;
            nz = dz / distXZ;
          }

          // 奥側(A)がプッシャーやスクレーパーから押されている場合、前側(B)へ押し出し状態を伝播
          if (A.pushed && dz > 0) {
            B.pushed = true;
          }

          const isPushedPair = A.pushed || B.pushed;

          if (isPushedPair) {
            // プッシャーから実際に押されている列：前方(+Z)主体で力強く押し出す
            const loadB = B.stackLoad || 0;
            const loadA = A.stackLoad || 0;
            const corr = overlapXZ * 0.90;
            if (loadB >= 1.2 || loadA >= 1.2) {
              pa.x -= nx * corr * 0.15;
              pb.x += nx * corr * 0.25;
              pa.z -= nz * corr * 0.08;
              pb.z += nz * corr * 0.92;
            } else {
              pa.x -= nx * corr * 0.30;
              pb.x += nx * corr * 0.70;
              pa.z -= nz * corr * 0.12;
              pb.z += nz * corr * 0.88;
            }

            // オーブが後ろから押された時は球体として前へコロコロ転がる速度を与える
            if (B.type === 'orb') {
              B.body.velocity.x += nx * 0.35;
              B.body.velocity.z = Math.max(B.body.velocity.z, 0.85);
            } else if (A.type === 'orb') {
              A.body.velocity.x -= nx * 0.25;
              A.body.velocity.z = Math.max(A.body.velocity.z, 0.65);
            }

            // プッシャーに強く圧縮された単層コイン同士のみ、後ろのコイン(A)が前のコイン(B)の背に乗り上げる
            if (
              A.pushed &&
              iter === 3 &&
              overlapXZ > minDistXZ * 0.22 &&
              loadA < 0.8 &&
              loadB < 0.8 &&
              A.type === 'coin' &&
              B.type === 'coin'
            ) {
              pa.y = Math.max(pa.y, pb.y + minDistY * 0.48);
              if (va.y < 0) va.y = 0;
            }
          } else if (overlapXZ > 0.003) {
            // 押されていない静止状態のオブジェクト同士：対称補正（オーブの場合は軽く転がり反発）
            const corr = (overlapXZ - 0.002) * 0.50;
            pa.x -= nx * corr * 0.50;
            pb.x += nx * corr * 0.50;
            pa.z -= nz * corr * 0.50;
            pb.z += nz * corr * 0.50;
            if (B.type === 'orb') {
              B.body.velocity.x += nx * corr * 4.0;
              B.body.velocity.z += nz * corr * 4.0;
            } else if (A.type === 'orb') {
              A.body.velocity.x -= nx * corr * 4.0;
              A.body.velocity.z -= nz * corr * 4.0;
            }
          }
        }
      }
    }

    for (let i = 0; i < m; i++) {
      clampHorizontalBoundaries(deckObjects[i], pusherFrontZ, pusherVz);
    }
  }

  // 各オブジェクトの水平移動量を算出（微小な浮動小数点ノイズはデッドゾーンで完全ゼロ化）
  for (let i = 0; i < m; i++) {
    const obj = deckObjects[i];
    const dx = obj.body.position.x - obj.prevX;
    const dz = obj.body.position.z - obj.prevZ;
    obj.stepDx = Math.abs(dx) > 0.0002 ? dx : 0;
    obj.stepDz = Math.abs(dz) > 0.0002 ? dz : 0;
  }

  // ステップB.5: 高層タワー土台リングの一体摩擦結合
  // ※中空リング構造のタワーが後ろから押された際も円環が潰れず一体として前進するよう、
  //   実際にプッシャーから押されている(pushed)高層スタック(stackLoad >= 2.5)の土台リング全体を結合する
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < m; i++) {
      const A = deckObjects[i];
      if ((A.stackLoad || 0) < 2.5) continue;
      const pa = A.body.position;
      for (let j = i + 1; j < m; j++) {
        const B = deckObjects[j];
        if ((B.stackLoad || 0) < 2.5) continue;
        if (!A.pushed && !B.pushed) continue;
        if (A.stepDz <= 0.0005 && B.stepDz <= 0.0005) continue;

        const pb = B.body.position;
        if (Math.abs(pa.y - pb.y) > COIN_HEIGHT * 0.45) continue;
        const dx = pb.x - pa.x;
        const dz = pb.z - pa.z;
        const maxTouch = 2.35; // スリム中空リング(直径2.21)の対向コイン同士まで一体結合
        if (Math.abs(dx) >= maxTouch || Math.abs(dz) >= maxTouch) continue;
        if (Math.hypot(dx, dz) < maxTouch) {
          A.pushed = true;
          B.pushed = true;
          const avgDx = (A.stepDx + B.stepDx) * 0.5;
          const targetDz = Math.max(A.stepDz, B.stepDz) * 0.35 + (A.stepDz + B.stepDz) * 0.5 * 0.65;
          const rate = 0.70;
          const ax = (avgDx - A.stepDx) * rate;
          const az = (targetDz - A.stepDz) * rate;
          const bx = (avgDx - B.stepDx) * rate;
          const bz = (targetDz - B.stepDz) * rate;
          pa.x += ax;
          pa.z += az;
          A.stepDx += ax;
          A.stepDz += az;
          pb.x += bx;
          pb.z += bz;
          B.stepDx += bx;
          B.stepDz += bz;
        }
      }
    }
  }

  // ステップC: 3D多点接触面・傾きソルバー（斜めに傾いたメダルの重なり・エッジ垂れ下がり・100%静止摩擦追従を厳密計算）
  deckObjects.sort((a, b) => a.body.position.y - b.body.position.y);

  for (let i = 0; i < m; i++) {
    const obj = deckObjects[i];
    obj.stackLoad = 0;
    obj.supportCoins = [];
  }

  for (let i = 0; i < m; i++) {
    const A = deckObjects[i];
    const pa = A.body.position;
    const va = A.body.velocity;
    const r = A.radius;
    const h = A.halfH;

    const overUpper =
      pa.z <= pusherFrontZ &&
      pa.y >= PUSHER_TOP_Y - 0.14 &&
      Math.abs(pa.x) <= TABLE_HALF_W;

    const overLower =
      !overUpper &&
      pa.z <= FRONT_EDGE_Z &&
      pa.y >= -0.25 &&
      Math.abs(pa.x) <= TABLE_HALF_W;

    let deckY = -999;
    if (overUpper) {
      deckY = PUSHER_TOP_Y;
    } else if (overLower) {
      deckY = BED_TOP_Y;
    }

    // 自分より下にあり水平方向に重なっているオブジェクト群を収集
    const lowers = [];
    for (let j = 0; j < m; j++) {
      if (j === i) continue;
      const B = deckObjects[j];
      const pb = B.body.position;
      const dx = pa.x - pb.x;
      const dz = pa.z - pb.z;
      const sumR = r + B.radius;
      if (Math.abs(dx) >= sumR || Math.abs(dz) >= sumR) continue;
      const distXZ = Math.hypot(dx, dz);
      if (distXZ >= sumR) continue;

      // 球体オーブの上半球にメダル等が重なった場合、オーブの上に乗ったままにならないよう球面に沿って外側へ滑り落とす
      if (B.type === 'orb') {
        if (pa.y >= pb.y - B.radius * 0.25 && pa.y <= pb.y + B.radius + h + 0.35) {
          let ux = 0;
          let uz = 1;
          if (distXZ > 0.001) {
            ux = dx / distXZ;
            uz = dz / distXZ;
          } else {
            const angle = ((i + 1) * 2.39996) % (Math.PI * 2);
            ux = Math.cos(angle);
            uz = Math.sin(angle);
          }
          const pushOut = Math.max(0.09, (sumR - distXZ) * 0.65);
          pa.x += ux * pushOut;
          pa.z += uz * pushOut;
          va.x += ux * 2.2;
          va.z += uz * 2.2;
          // 球体オーブ側もメダルが滑り落ちた反動でわずかに転がる
          B.body.velocity.x -= ux * 0.35;
          B.body.velocity.z -= uz * 0.35;
        }
        continue;
      }

      if (j > i || pb.y > pa.y + 0.03) continue;
      // 同一平面上で外周がわずかに触れているだけのものは下層サポートから除外
      if (pa.y - pb.y < (h + B.halfH) * 0.24 && distXZ > sumR * 0.90) continue;
      lowers.push(B);
    }

    let supportY = -999;
    let targetGradX = 0;
    let targetGradZ = 0;
    let supportCoin = null;

    if (deckY > -100) {
      if (lowers.length === 0) {
        supportY = deckY + h;
      } else {
        // コインAの円盤面上のサンプル点（中心＋外周8点＋内周8点＋各下層メダルのエッジ接触点）を構築
        const pts = [];
        const cSample = sampleSupportHeightAt(pa.x, pa.z, deckY, lowers);
        pts.push({ ox: 0, oz: 0, h: cSample.h, coin: cSample.coin });

        for (let k = 0; k < 8; k++) {
          const d = DISK_SAMPLE_DIRS[k];
          const ox1 = d.ux * (r * 0.92);
          const oz1 = d.uz * (r * 0.92);
          const s1 = sampleSupportHeightAt(pa.x + ox1, pa.z + oz1, deckY, lowers);
          pts.push({ ox: ox1, oz: oz1, h: s1.h, coin: s1.coin });

          const ox2 = d.ux * (r * 0.48);
          const oz2 = d.uz * (r * 0.48);
          const s2 = sampleSupportHeightAt(pa.x + ox2, pa.z + oz2, deckY, lowers);
          pts.push({ ox: ox2, oz: oz2, h: s2.h, coin: s2.coin });
        }

        for (let k = 0; k < lowers.length; k++) {
          const B = lowers[k];
          const pb = B.body.position;
          const vx = pb.x - pa.x;
          const vz = pb.z - pa.z;
          const dist = Math.hypot(vx, vz);
          if (dist > 0.001) {
            const ux = vx / dist;
            const uz = vz / dist;
            // 下層メダルBのエッジがコインAの底面を支える正確な位置
            const sRim = Math.max(0, Math.min(r * 0.94, dist - B.radius * 0.94));
            const oxR = ux * sRim;
            const ozR = uz * sRim;
            const srSample = sampleSupportHeightAt(pa.x + oxR, pa.z + ozR, deckY, lowers);
            pts.push({ ox: oxR, oz: ozR, h: srSample.h, coin: srSample.coin });

            // コインAの上り側エッジが下層メダルBの上面に乗る位置
            const sEdge = Math.min(r * 0.94, dist);
            const oxE = ux * sEdge;
            const ozE = uz * sEdge;
            const seSample = sampleSupportHeightAt(pa.x + oxE, pa.z + ozE, deckY, lowers);
            pts.push({ ox: oxE, oz: ozE, h: seSample.h, coin: seSample.coin });
          }
        }

        // 最高サポート点と最低サポート点を検索
        let maxPt = pts[0];
        for (let k = 1; k < pts.length; k++) {
          const p = pts[k];
          if (p.h > maxPt.h) maxPt = p;
        }

        // 高層タワーの上層メダルで外周サンプル点が空中にある場合、盤面(deckY=0)までの全高差で過剰に傾かないよう1段分の段差にクランプ
        const stepFloorH = Math.max(deckY, maxPt.h - COIN_HEIGHT);
        let minH = Math.max(stepFloorH, pts[0].h);
        for (let k = 0; k < pts.length; k++) {
          if (pts[k].h < stepFloorH) {
            pts[k].h = stepFloorH;
          }
          if (pts[k].h < minH) minH = pts[k].h;
        }

        supportCoin = pts[0].coin || maxPt.coin;

        // 重心(pts[0])自体が最高面でしっかり支えられているか、
        // または中心を挟んで対向する2点以上でブリッジ支持（バベル式の交互レンガ積み）されている場合は水平安定 (targetGrad = 0)
        let centerSupported = pts[0].h >= maxPt.h - 0.004;
        if (!centerSupported) {
          for (let aIdx = 1; aIdx < pts.length && !centerSupported; aIdx++) {
            const paPt = pts[aIdx];
            if (paPt.h < maxPt.h - 0.006) continue;
            for (let bIdx = aIdx + 1; bIdx < pts.length; bIdx++) {
              const pbPt = pts[bIdx];
              if (pbPt.h < maxPt.h - 0.006) continue;
              if (paPt.ox * pbPt.ox + paPt.oz * pbPt.oz < -0.005) {
                centerSupported = true;
                break;
              }
            }
          }
        }

        // 高低差がある場合、重力下で重心高さを最小化しつつどの下層メダルにもめり込まない3D接触平面の勾配 (targetGradX, targetGradZ) を厳密算出
        if (!centerSupported && maxPt.h - minH > 0.002) {
          // 中心から見て最も急勾配となる実質的な支点（下層メダルのエッジ接触点）の方向を主軸 (ux, uz) に選ぶ
          let pivotPt = maxPt;
          let maxSteepness = -1;
          for (let k = 1; k < pts.length; k++) {
            const p = pts[k];
            if (p.h > minH + 0.002) {
              const dist = Math.hypot(p.ox, p.oz);
              if (dist > 0.015) {
                const steep = (p.h - minH) / dist;
                if (steep > maxSteepness) {
                  maxSteepness = steep;
                  pivotPt = p;
                }
              }
            }
          }

          const r1 = Math.hypot(pivotPt.ox, pivotPt.oz);
          if (r1 > 0.015) {
            const ux = pivotPt.ox / r1;
            const uz = pivotPt.oz / r1;

            // 主傾斜方向 (ux, uz) における凸エンベロープ最小化 (minimax定理):
            // sU = max_{u_i > 0} min_{u_j <= 0} (h_i - h_j) / (u_i - u_j)
            let bestSU = 0;
            for (let iIdx = 0; iIdx < pts.length; iIdx++) {
              const pi = pts[iIdx];
              const ui = pi.ox * ux + pi.oz * uz;
              if (ui <= 0.015) continue;

              let minSj = Infinity;
              for (let jIdx = 0; jIdx < pts.length; jIdx++) {
                const pj = pts[jIdx];
                const uj = pj.ox * ux + pj.oz * uz;
                if (uj <= 0.005 && ui - uj > 0.03) {
                  const s = (pi.h - pj.h) / (ui - uj);
                  if (s < minSj) minSj = s;
                }
              }
              if (minSj < Infinity && minSj > bestSU) {
                bestSU = minSj;
              }
            }
            const sU = Math.max(0, Math.min(0.55, bestSU));

            // 直交方向 (vx, vz) の3点支持スロープ計算（斜め横に別のメダルがある場合もピタッと3点接地させる）
            const vx = -uz;
            const vz = ux;
            let bestSV = 0;

            for (const dirSign of [1, -1]) {
              let dirBest = 0;
              for (let iIdx = 0; iIdx < pts.length; iIdx++) {
                const pi = pts[iIdx];
                const vi = (pi.ox * vx + pi.oz * vz) * dirSign;
                if (vi <= 0.015) continue;
                const hi = pi.h - sU * (pi.ox * ux + pi.oz * uz);

                let minSj = Infinity;
                for (let jIdx = 0; jIdx < pts.length; jIdx++) {
                  const pj = pts[jIdx];
                  const vj = (pj.ox * vx + pj.oz * vz) * dirSign;
                  if (vj <= 0.005 && vi - vj > 0.03) {
                    const hj = pj.h - sU * (pj.ox * ux + pj.oz * uz);
                    const s = (hi - hj) / (vi - vj);
                    if (s < minSj) minSj = s;
                  }
                }
                if (minSj < Infinity && minSj > dirBest) {
                  dirBest = minSj;
                }
              }
              if (dirBest > Math.abs(bestSV)) {
                bestSV = dirSign * Math.min(0.45, dirBest);
              }
            }

            targetGradX = sU * ux + bestSV * vx;
            targetGradZ = sU * uz + bestSV * vz;

            const totalGrad = Math.hypot(targetGradX, targetGradZ);
            if (totalGrad > 0.55) {
              const scale = 0.55 / totalGrad;
              targetGradX *= scale;
              targetGradZ *= scale;
            }
          }
        }

        // 全サンプル点でめり込みゼロを保証する底面中心高さ supportBotY を算出
        let supportBotY = deckY;
        for (let k = 0; k < pts.length; k++) {
          const p = pts[k];
          const reqY = p.h - targetGradX * p.ox - targetGradZ * p.oz;
          if (reqY > supportBotY) supportBotY = reqY;
        }

        // 実際にこのメダルAの底面を支えている下層メダル群 (supportCoins) をすべて抽出
        for (let k = 0; k < pts.length; k++) {
          const p = pts[k];
          if (!p.coin) continue;
          const planeH = supportBotY + targetGradX * p.ox + targetGradZ * p.oz;
          if (planeH - p.h <= 0.025 && !A.supportCoins.includes(p.coin)) {
            A.supportCoins.push(p.coin);
          }
        }
        if (A.supportCoins.length === 0 && supportCoin) {
          A.supportCoins.push(supportCoin);
        }

        // 傾いた円柱の法線方向の厚み補正（球体オーブの場合は球面底部高さ）を加えて3D中心座標 supportY を決定
        if (A.type === 'orb') {
          let maxSphereCenterY = deckY + r;
          for (let k = 0; k < pts.length; k++) {
            const p = pts[k];
            const d2 = p.ox * p.ox + p.oz * p.oz;
            if (d2 < r * r * 0.92) {
              const sphereVerticalOffset = Math.sqrt(Math.max(0, r * r - d2));
              const reqCenterY = p.h + sphereVerticalOffset;
              if (reqCenterY > maxSphereCenterY) {
                maxSphereCenterY = reqCenterY;
              }
            }
          }
          supportY = maxSphereCenterY;
        } else {
          const normScale = Math.sqrt(1 + targetGradX * targetGradX + targetGradZ * targetGradZ);
          supportY = supportBotY + h * normScale;
        }
      }
    }

    if (supportY > -100 && pa.y <= supportY + 0.05) {
      pa.y = supportY;
      // 跳ね返り完全ゼロ！着地した瞬間に垂直速度を0にする
      if (va.y < 0) va.y = 0;
      if (va.y > 0.2) va.y = 0;
      A.grounded = true;

      // 下のコインに乗っている場合、強い静止摩擦(100%追従)で下層コイン群の移動量に完全同期させる
      // これにより、タワーや重なったメダルの下段が押された時も崩れず一体となって手前へ移動する
      if (A.supportCoins.length > 0) {
        let sumStepDx = 0;
        let sumStepDz = 0;
        const scLen = A.supportCoins.length;
        for (let k = 0; k < scLen; k++) {
          const sc = A.supportCoins[k];
          sumStepDx += sc.stepDx;
          sumStepDz += sc.stepDz;
        }
        const avgStepDx = sumStepDx / scLen;
        const avgStepDz = sumStepDz / scLen;

        // 既に自身がStep A/Bで移動した分との差分を加算することで、何十層積まれたタワーでも100%等速で一体追従させる
        const carryRate = A.type === 'orb' ? 0.85 : 1.0;
        const carryDx = (avgStepDx - A.stepDx) * carryRate;
        const carryDz = (avgStepDz - A.stepDz) * carryRate;
        if (Math.abs(carryDx) > 0.00015 || Math.abs(carryDz) > 0.00015) {
          pa.x += carryDx;
          pa.z += carryDz;
          A.stepDx += carryDx;
          A.stepDz += carryDz;
        }

        if (A.type === 'orb') {
          // 球体オーブは下層メダルの傾斜 (targetGradX, targetGradZ) に沿って重力でコロコロと転がり落ちる！
          va.x -= targetGradX * 16.0 * subDt;
          va.z -= targetGradZ * 16.0 * subDt;
        } else {
          // 重なっているメダルが微小速度で勝手にドリフトしないよう通常時は速度をゼロ固定
          if (Math.hypot(va.x, va.z) < 1.5) {
            va.x = 0;
            va.z = 0;
          }
          if (A.type === 'ingot') {
            A.body.angularVelocity.set(0, 0, 0);
          }
        }
      }

      // エッジ先端に差し掛かったコイン・オーブは前方に傾きながら滑り・転がり落ちる (gradZ < 0 で前方 +Z 側が下がる)
      const nearUpperEdge = overUpper && pa.z > pusherFrontZ - r * 0.50;
      const nearFrontEdge = overLower && pa.z > FRONT_EDGE_Z - r * 0.50;
      if (nearUpperEdge || nearFrontEdge) {
        const edgeZ = nearUpperEdge ? pusherFrontZ : FRONT_EDGE_Z;
        const overhangRatio = Math.max(0, (pa.z - (edgeZ - r * 0.50)) / (r * 0.50));
        targetGradZ -= overhangRatio * 0.48;
        if (va.z < 0.55) va.z = 0.55;
      }

      clampHorizontalBoundaries(A, pusherFrontZ, pusherVz);

      // 球体オーブは水平移動量 (pa - prev) に完全連動して3D球面を転がり回転させる（滑りなし転がり運動: ω = v / R）
      if (A.type === 'orb') {
        const rollDx = pa.x - A.prevX;
        const rollDz = pa.z - A.prevZ;
        const rollDist = Math.hypot(rollDx, rollDz);
        if (rollDist > 0.00005) {
          // 進行方向 (rollDx, 0, rollDz) と上向き法線 (0, 1, 0) の外積軸 (rollDz, 0, -rollDx) 周りに rollDist / r だけ回転
          tempNormal.set(rollDz / rollDist, 0, -rollDx / rollDist);
          tempQuatTilt.setFromAxisAngle(tempNormal, rollDist / r);
          tempQuat.set(
            A.body.quaternion.x,
            A.body.quaternion.y,
            A.body.quaternion.z,
            A.body.quaternion.w
          );
          tempQuat.premultiply(tempQuatTilt);
          tempQuat.normalize();
          A.body.quaternion.set(tempQuat.x, tempQuat.y, tempQuat.z, tempQuat.w);
        }
        A.body.angularVelocity.set(va.z / r, 0, -va.x / r);
      } else {
        applyDeckCoinOrientation(A, targetGradX, targetGradZ);
      }
    } else {
      A.grounded = false;
      // 落下中（上段から下段へ落ちる時や手前エッジから落ちる時）
      if (pa.z > pusherFrontZ && pa.z < pusherFrontZ + r + 0.02 && pa.y < PUSHER_TOP_Y + h) {
        // 上段エッジから落下中にプッシャー前面角に引っかからないよう僅かに前へクリアする
        pa.z = pusherFrontZ + r + 0.01;
      }
      if (A.type === 'coin') {
        // 落下中はワールド空間の前方(+Z側が下がる方向 = gradZ < 0)へ自然に傾く
        const nextGradZ = Math.max(-1.8, (A.gradZ || 0) - subDt * 6.5);
        applyDeckCoinOrientation(A, (A.gradX || 0) * 0.95, nextGradZ);
      } else if (A.type === 'orb') {
        A.body.angularVelocity.set(va.z / r, 0, -va.x / r);
      }
    }
  }

  // 上から下へ荷重(stackLoad)を伝播して次サブステップの摩擦結合に反映
  for (let i = m - 1; i >= 0; i--) {
    const A = deckObjects[i];
    if (A.grounded && A.supportCoins.length > 0) {
      const share = (1 + A.stackLoad) / A.supportCoins.length;
      for (let k = 0; k < A.supportCoins.length; k++) {
        A.supportCoins[k].stackLoad += share;
      }
    }
  }
}

seedInitialTable();
updateSideGuards();
initShopLists();
updateUI();

function animate(now) {
  requestAnimationFrame(animate);

  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  // タワー出現用の盤面クリアシーケンス中は自動投入等を一時停止
  const isSweepingForTower = towerSweep.phase !== 'IDLE';

  // 14.1 長押し連続投入 & オートドロッパー
  if (isPointerDown && !isSweepingForTower) {
    tryDropPlayerCoin(pointerWorldX, false);
  }

  const autoInterval = getAutoDropIntervalMs();
  if (Number.isFinite(autoInterval) && !isSweepingForTower) {
    autoDropAccum += dt * 1000;
    if (autoDropAccum >= autoInterval) {
      autoDropAccum = 0;
      const autoX = Math.sin(now * 0.0017) * 4.6;
      tryDropPlayerCoin(autoX, true);
    }
  }

  // 14.2 FEVERタイム処理
  if (feverTimeRemaining > 0) {
    feverTimeRemaining = Math.max(0, feverTimeRemaining - dt);
    feverBanner.classList.remove('hidden');
    feverTimerEl.textContent = feverTimeRemaining.toFixed(1);
    feverLight.intensity = 6 + Math.sin(now * 0.02) * 3;
    updateSideGuards();

    // FEVER中は空から自動的にコインが降り注ぐ！
    if (!isSweepingForTower) {
      feverRainAccum += dt;
      if (feverRainAccum >= 0.16) {
        feverRainAccum = 0;
        spawnCoin({
          x: (Math.random() - 0.5) * 9.5,
          y: 8.2,
          z: -2.95,
          type: 'coin',
          standUp: true
        });
      }
    }
    if (feverTimeRemaining <= 0) {
      feverBanner.classList.add('hidden');
      feverLight.intensity = 0;
      updateSideGuards();
    }
  }

  // 14.3 スキルクールダウン更新
  Object.values(skillCooldowns).forEach((sk) => {
    if (sk.remain > 0) {
      sk.remain = Math.max(0, sk.remain - dt);
      sk.btn.disabled = true;
      sk.cdEl.textContent = `${sk.remain.toFixed(1)}s`;
    } else {
      sk.btn.disabled = false;
      sk.cdEl.textContent = 'READY';
    }
  });

  // 14.4 120Hz 固定サブステップによる物理演算＆プッシャー移動（通常往復 or タワー出現用盤面クリア）
  const speedMult = (1 + (state.upgrades.pusherSpeed - 1) * 0.15) * (feverTimeRemaining > 0 ? 1.85 : 1.0);
  const strokeHalf = 1.10 + (state.upgrades.pusherStroke - 1) * 0.06;
  const omega = 1.65 * speedMult;

  const FIXED_DT = 1 / 120;
  physicsAccum = Math.min(physicsAccum + dt, FIXED_DT * 4);

  while (physicsAccum >= FIXED_DT) {
    physicsAccum -= FIXED_DT;

    let targetZ = pusherBody.position.z;

    if (towerSweep.phase === 'IDLE') {
      pusherPhase += omega * FIXED_DT;
      targetZ = PUSHER_BASE_Z + Math.sin(pusherPhase) * strokeHalf;
    } else if (towerSweep.phase === 'RETRACT') {
      // ① プッシャーが露出していない状態 (SCRAPER_FRONT_Z の奥) まで完全に下げる
      const retractTargetZ = (SCRAPER_FRONT_Z - 0.08) - PUSHER_DEPTH / 2;
      targetZ = Math.max(retractTargetZ, pusherBody.position.z - 4.8 * FIXED_DT);
      if (targetZ <= retractTargetZ + 0.001) {
        targetZ = retractTargetZ;
        towerSweep.phase = 'WAIT_RETRACT';
        towerSweep.timer = 0.30;
      }
    } else if (towerSweep.phase === 'WAIT_RETRACT') {
      // 上段のコインがすべて下段へ落ち切るまで少し待機
      towerSweep.timer -= FIXED_DT;
      if (towerSweep.timer <= 0) {
        towerSweep.phase = 'FULL_PUSH';
        sfx.shake();
        slotStatusEl.textContent = '🌊 プッシャー全開放！盤面一掃スイープ中!!';
        createFloatingPopup('🌊 プッシャー全開放！盤面全押し出し!!', window.innerWidth * 0.5, window.innerHeight * 0.42, '#38bdf8');
      }
    } else if (towerSweep.phase === 'FULL_PUSH') {
      // ② プッシャーを最前面エッジまで出し切ることで盤面のコインをすべて押し出してクリアする
      const pushTargetZ = (FRONT_EDGE_Z + 0.35) - PUSHER_DEPTH / 2;
      targetZ = Math.min(pushTargetZ, pusherBody.position.z + 5.6 * FIXED_DT);
      if (targetZ >= pushTargetZ - 0.001) {
        targetZ = pushTargetZ;
        towerSweep.phase = 'WAIT_PUSH';
        towerSweep.timer = 0.25;
      }
    } else if (towerSweep.phase === 'WAIT_PUSH') {
      // 押し出されたコインがすべて落下するまで少し待機
      towerSweep.timer -= FIXED_DT;
      if (towerSweep.timer <= 0) {
        // 万が一盤面に残っているオブジェクトがあればすべて獲得処理して盤面を完全クリア
        for (let i = activeObjects.length - 1; i >= 0; i--) {
          const o = activeObjects[i];
          recordEarning(o.value);
          removeObjectAt(i);
        }
        towerSweep.phase = 'RETURN';
        slotStatusEl.textContent = '🏰 クリア完了！コインタワー建設中...';
      }
    } else if (towerSweep.phase === 'RETURN') {
      // ③ プッシャーを通常基準位置へ戻し、クリアされた盤面にタワーを出現させる
      targetZ = Math.max(PUSHER_BASE_Z, pusherBody.position.z - 7.0 * FIXED_DT);
      if (targetZ <= PUSHER_BASE_Z + 0.001) {
        targetZ = PUSHER_BASE_Z;
        pusherPhase = 0;
        towerSweep.phase = 'IDLE';

        const towerTarget = towerSweep.queue.shift();
        towerSweep.queue.length = 0;
        // クリアされた盤面の上にコインタワーを1基のみ建設（周囲の平置きコインや2基同時出現はさせない）
        if (towerTarget) {
          buildTowerStructure(towerTarget.x, towerTarget.z);
        }

        sfx.slotWin(true);
        slotStatusEl.textContent = '🏰 巨大メダルタワー出現完了!!';
        createFloatingPopup('🏰 巨大メダルタワー降臨!!', window.innerWidth * 0.5, window.innerHeight * 0.40, '#fde047');
      }
    }

    const vz = (targetZ - pusherBody.position.z) / FIXED_DT;

    // world.step 実行前の各オブジェクトの水平座標を記録（速度積分による移動分もすべて上層メダルへ摩擦伝達するため）
    for (let i = 0; i < activeObjects.length; i++) {
      const o = activeObjects[i];
      o.prevX = o.body.position.x;
      o.prevZ = o.body.position.z;
    }

    // Kinematicボディに正確な速度を与えてworld.step内で積分させる
    pusherBody.velocity.set(0, 0, vz);
    world.step(FIXED_DT);
    pusherBody.position.set(0, PUSHER_PHYS_Y, targetZ);

    const pusherFrontZ = targetZ + PUSHER_DEPTH / 2;
    resolveObjectCollisions(FIXED_DT, pusherFrontZ, vz);
  }

  syncPusherVisuals(pusherBody.position.z + PUSHER_DEPTH / 2);

  // 14.5 チャッカーリングの横移動とサイズ更新
  chackerTime += dt * 1.8;
  const chackerX = Math.sin(chackerTime) * 3.8;
  chackerGroup.position.x = chackerX;
  const cScale = 1 + (state.upgrades.chackerWidth - 1) * 0.14;
  chackerGroup.scale.set(cScale, cScale, 1);

  if (chackerFlashTimer > 0) {
    chackerFlashTimer -= dt;
    chackerRingMat.color.setHex(0xffff00);
    chackerRingMat.emissive.setHex(0xffaa00);
  } else {
    chackerRingMat.color.setHex(0x00ffcc);
    chackerRingMat.emissive.setHex(0x00ffcc);
  }

  // 14.6 各オブジェクトのメッシュ同期・チャッカー通過判定・落下判定
  const cRadius = getChackerRadius();

  for (let i = activeObjects.length - 1; i >= 0; i--) {
    const obj = activeObjects[i];
    const pos = obj.body.position;

    obj.mesh.position.copy(pos);
    obj.mesh.quaternion.copy(obj.body.quaternion);

    // チャッカー通過判定 (ピンボードを落下中にリングを通過したか)
    if (!obj.chackerChecked && pos.y < 3.9 && pos.y > 2.5 && pos.z < -2.1) {
      const dx = pos.x - chackerGroup.position.x;
      const dy = pos.y - chackerGroup.position.y;
      if (Math.hypot(dx, dy) <= cRadius + 0.28) {
        obj.chackerChecked = true;
        chackerFlashTimer = 0.35;
        sfx.chackerPass();
        addSlotStock(1);
        const scr = projectToScreen(obj.mesh.position);
        createFloatingPopup('🎯 SLOT IN!!', scr.x, scr.y, '#00ffcc');
      }
    }

    // 落下判定
    if (pos.y < -1.1) {
      // 手前のエッジ (Z > FRONT_EDGE_Z - 0.3 && |X| <= TABLE_WIDTH / 2 + 0.5) から落ちた場合は獲得！
      const isFrontWin = pos.z >= FRONT_EDGE_Z - 0.35 && Math.abs(pos.x) <= TABLE_WIDTH / 2 + 0.55;

      if (isFrontWin) {
        const scr = projectToScreen(obj.mesh.position);
        if (obj.type === 'orb') {
          sfx.orbGet();
          state.orbsCollected++;
          recordEarning(obj.value);
          createFloatingPopup(`🔮 LUCKY ORB GET!! (${state.orbsCollected}/3)`, scr.x, scr.y, '#ff2a85');
          if (state.orbsCollected >= 3) {
            state.orbsCollected = 0;
            triggerJackpotRoulette();
          }
        } else if (obj.type === 'ingot') {
          sfx.coinScore(true);
          recordEarning(obj.value);
          createFloatingPopup(`💎 ダイヤインゴット +${formatNumber(obj.value)}!!`, scr.x, scr.y, '#38bdf8');
        } else {
          sfx.coinScore(false);
          recordEarning(obj.value);
          createFloatingPopup(`+${formatNumber(obj.value)}`, scr.x, scr.y, '#ffd700');
        }
      }
      removeObjectAt(i);
    }
  }

  // 14.7 カメラシェイク演出
  if (cameraShakeIntensity > 0) {
    const preset = CAMERA_PRESETS[currentCamPreset];
    camera.position.set(
      preset.pos.x + (Math.random() - 0.5) * cameraShakeIntensity,
      preset.pos.y + (Math.random() - 0.5) * cameraShakeIntensity,
      preset.pos.z + (Math.random() - 0.5) * cameraShakeIntensity
    );
    cameraShakeIntensity = Math.max(0, cameraShakeIntensity - dt * 1.5);
    if (cameraShakeIntensity === 0) {
      applyCameraPreset(currentCamPreset);
    }
  }

  // 14.8 定期UI更新・オートセーブ
  uiRefreshAccum += dt;
  if (uiRefreshAccum >= 0.25) {
    uiRefreshAccum = 0;
    updateUI();
    refreshShopLists();
  }

  saveAccum += dt;
  if (saveAccum >= 5.0) {
    saveAccum = 0;
    saveState();
  }

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

requestAnimationFrame(animate);
