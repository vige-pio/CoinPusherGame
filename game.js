import * as THREE from 'three';
import * as CANNON from 'cannon-es';

const urlParams = new URLSearchParams(window.location.search);
const IS_DEBUG_MODE = (urlParams.get('debug') || '').trim().toLowerCase() === 'true';
const PERF_MODE_STORAGE_KEY = 'hyper_coin_pusher_3d_perf_v1';

function loadPerformanceMode() {
  const param = (urlParams.get('light') || urlParams.get('perf') || '').trim().toLowerCase();
  if (param === 'true' || param === 'low' || param === '1') return true;
  if (param === 'false' || param === 'high' || param === '0') return false;
  try {
    return localStorage.getItem(PERF_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function savePerformanceMode(enabled) {
  try {
    localStorage.setItem(PERF_MODE_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

let isLightweightMode = loadPerformanceMode();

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
    return Number.isInteger(num) ? num.toString() : (Math.floor(num * 10) / 10).toFixed(1);
  }
  const tier = Math.floor(Math.log10(Math.abs(num)) / 3);
  if (tier <= 0) return Math.floor(num).toString();
  const suffix = SUFFIXES[tier] || `e${tier * 3}`;
  const scale = Math.pow(10, tier * 3);
  const scaled = num / scale;
  const decimals = scaled < 10 ? 2 : scaled < 100 ? 1 : 0;
  const factor = Math.pow(10, decimals);
  const truncated = Math.floor((scaled + 1e-9) * factor) / factor;
  return truncated.toFixed(decimals) + suffix;
}

// ============================================================================
// 2. Web Audio API プロシージャル効果音シンセサイザー (アーケード・メダルゲーム音響エンジン)
// ============================================================================
class SoundSystem {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.noiseBuffer = null;

    // スロットル＆コンボ管理タイマー
    this.lastCoinTime = 0;
    this.lastAutoDropTime = 0;
    this.lastPinHitTime = 0;
    this.lastChackerBounceTime = 0;
    this.lastDeckLandTime = 0;
    this.lastGutterTime = 0;
    this.scoreCombo = 0;
    this.lastComboTime = 0;
    this.feverBeatStep = 0;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        // 大量同時発音時にも音割れせず迫力を保つダイナミクスコンプレッサー
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-15, this.ctx.currentTime);
        this.compressor.knee.setValueAtTime(24, this.ctx.currentTime);
        this.compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
        this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
        this.compressor.release.setValueAtTime(0.18, this.ctx.currentTime);

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(0.85, this.ctx.currentTime);

        this.compressor.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        // 金属アタック・振動・蒸気音用のホワイトノイズバッファを事前生成 (GC負荷ゼロ)
        const sampleRate = this.ctx.sampleRate;
        const length = Math.floor(sampleRate * 0.6);
        this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) {
          data[i] = Math.random() * 2 - 1;
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  get dest() {
    return this.compressor || (this.ctx ? this.ctx.destination : null);
  }

  playTone(freq, type = 'sine', duration = 0.12, gainVal = 0.12, slideFreq = null, delaySec = 0, attackSec = 0.003) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;

    const start = this.ctx.currentTime + Math.max(0, delaySec);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (slideFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideFreq), start + duration);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainVal, start + Math.min(attackSec, duration * 0.3));
    gain.gain.exponentialRampToValueAtTime(0.0008, start + duration);

    osc.connect(gain);
    gain.connect(this.dest);
    osc.start(start);
    osc.stop(start + duration + 0.01);
  }

  // メダル特有の金属倍音（基音＋非整数次倍音＋アタッククリック）を合成するプロシージャル金属チャイム
  playMetallicPing(baseFreq, duration = 0.11, gainVal = 0.09, delaySec = 0) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;

    const start = this.ctx.currentTime + Math.max(0, delaySec);
    const dest = this.dest;

    // 1) 基音 (Sine/Triangle)
    const osc1 = this.ctx.createOscillator();
    const g1 = this.ctx.createGain();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(baseFreq, start);
    g1.gain.setValueAtTime(0.0001, start);
    g1.gain.linearRampToValueAtTime(gainVal, start + 0.002);
    g1.gain.exponentialRampToValueAtTime(0.0008, start + duration);
    osc1.connect(g1);
    g1.connect(dest);
    osc1.start(start);
    osc1.stop(start + duration + 0.01);

    // 2) 金属非整数倍音 (x2.42) - 「チャリン！」の煌びやかな金属響き
    const osc2 = this.ctx.createOscillator();
    const g2 = this.ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(baseFreq * 2.42, start);
    const d2 = duration * 0.58;
    g2.gain.setValueAtTime(0.0001, start);
    g2.gain.linearRampToValueAtTime(gainVal * 0.52, start + 0.0015);
    g2.gain.exponentialRampToValueAtTime(0.0008, start + d2);
    osc2.connect(g2);
    g2.connect(dest);
    osc2.start(start);
    osc2.stop(start + d2 + 0.01);

    // 3) 超高域エッジ倍音 (x3.86)
    const osc3 = this.ctx.createOscillator();
    const g3 = this.ctx.createGain();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(baseFreq * 3.86, start);
    const d3 = duration * 0.28;
    g3.gain.setValueAtTime(0.0001, start);
    g3.gain.linearRampToValueAtTime(gainVal * 0.28, start + 0.001);
    g3.gain.exponentialRampToValueAtTime(0.0008, start + d3);
    osc3.connect(g3);
    g3.connect(dest);
    osc3.start(start);
    osc3.stop(start + d3 + 0.01);
  }

  // フィルタ付きノイズバースト（台シェイク・ハッチ開放・金属ジャラジャラ感の補強用）
  playNoise(duration = 0.15, gainVal = 0.08, filterType = 'bandpass', freq = 1200, q = 1.5, slideFreq = null, delaySec = 0) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx || !this.noiseBuffer) return;

    const start = this.ctx.currentTime + Math.max(0, delaySec);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(40, freq), start);
    filter.Q.setValueAtTime(q, start);
    if (slideFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, slideFreq), start + duration);
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainVal, start + Math.min(0.008, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0008, start + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.dest);
    src.start(start);
    src.stop(start + Math.min(0.58, duration) + 0.01);
  }

  // 1) コイン投入音（手動投入は爽快なカキン！音、オート投入は耳に心地よい軽快なチャリン音）
  coinDrop(isAuto = false) {
    const now = performance.now();
    if (isAuto) {
      if (now - this.lastAutoDropTime < 75) return;
      this.lastAutoDropTime = now;
    }
    const vol = isAuto ? 0.042 : 0.095;
    const pitch = 1120 + Math.random() * 240;
    this.playMetallicPing(pitch, 0.075, vol, 0);
    this.playTone(pitch * 1.48, 'sine', 0.065, vol * 0.65, pitch * 1.82, 0.018);
  }

  // 2) ピンボードの釘（ピン）に当たった時の軽快なパチンコ/メダル釘音「チン♪」
  pinHit(impactSpeed = 2.0) {
    const now = performance.now();
    if (now - this.lastPinHitTime < 34) return;
    this.lastPinHitTime = now;
    const speedFactor = Math.min(1.0, Math.max(0.25, impactSpeed / 5.5));
    const freq = 2350 + Math.random() * 850;
    this.playMetallicPing(freq, 0.048, 0.036 * speedFactor, 0);
  }

  // 3) チャッカーリングの縁に弾かれた時のネオンバンパー音
  chackerBounce() {
    const now = performance.now();
    if (now - this.lastChackerBounceTime < 50) return;
    this.lastChackerBounceTime = now;
    this.playTone(540 + Math.random() * 80, 'triangle', 0.055, 0.05, 860, 0);
  }

  // 4) メダルがテーブルやメダル山に着地した時の重厚な「カチン・コツッ」金属接触音
  coinDeckLand(impactSpeed = 4.0) {
    const now = performance.now();
    if (now - this.lastDeckLandTime < 38) return;
    this.lastDeckLandTime = now;
    const speedFactor = Math.min(1.0, Math.max(0.28, impactSpeed / 8.5));
    const freq = 1180 + Math.random() * 280;
    this.playMetallicPing(freq, 0.046, 0.044 * speedFactor, 0);
    // 重みを感じさせる硬質な低中音アタックを重ねる
    this.playTone(250 + Math.random() * 70, 'triangle', 0.028, 0.038 * speedFactor, 140, 0);
  }

  // 5) メダル＆エメラルド獲得音（連続獲得で音階が駆け上がるコンボ・エスカレーション付き！）
  coinScore(isBig = false) {
    const now = performance.now();
    if (now - this.lastCoinTime < 28 && !isBig) return;
    this.lastCoinTime = now;

    if (now - this.lastComboTime < 480) {
      this.scoreCombo = Math.min(24, this.scoreCombo + 1);
    } else {
      this.scoreCombo = 0;
    }
    this.lastComboTime = now;

    if (isBig) {
      // エメラルド（高配当インゴット）獲得時：煌びやかなクリスタル和音アルペジオ
      const crystalNotes = [783.99, 987.77, 1174.66, 1567.98, 2349.32];
      crystalNotes.forEach((f, idx) => {
        this.playMetallicPing(f, 0.22, 0.12, idx * 0.042);
        this.playTone(f * 0.5, 'triangle', 0.18, 0.08, f, idx * 0.042);
      });
    } else {
      // 通常メダル獲得時：コンボ数に応じて明るいペンタトニック音階を駆け上がる爽快チャリン音！
      const scaleSemis = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31, 33, 36];
      const step = scaleSemis[Math.min(scaleSemis.length - 1, Math.floor(this.scoreCombo * 0.7))];
      const base = 987.77 * Math.pow(2, step / 12) + (Math.random() - 0.5) * 18;
      this.playMetallicPing(base, 0.11, 0.085, 0);
      this.playTone(base * 1.5, 'sine', 0.095, 0.06, base * 2.0, 0.016);
    }
  }

  // 6) 横穴（ガター）へこぼれ落ちた時の控えめなロスト音
  coinGutter() {
    const now = performance.now();
    if (now - this.lastGutterTime < 95) return;
    this.lastGutterTime = now;
    this.playTone(190 + Math.random() * 25, 'sine', 0.08, 0.038, 105, 0);
  }

  // 7) チャッカー通過音（アーケード特有の「キュイーン♪ピロリロリン！」）
  chackerPass() {
    this.playTone(587.33, 'sine', 0.11, 0.12, 1760, 0);
    const notes = [880, 1108.73, 1318.51, 1760];
    notes.forEach((f, idx) => {
      this.playMetallicPing(f, 0.13, 0.10, 0.04 + idx * 0.038);
    });
  }

  // 8) スロット回転開始＆リール回転ティック＆停止＆リーチ演出
  slotSpinStart() {
    this.playTone(330, 'triangle', 0.09, 0.07, 660, 0);
    this.playTone(440, 'sine', 0.10, 0.07, 880, 0.04);
  }

  slotTick() {
    this.playTone(620 + Math.random() * 140, 'triangle', 0.028, 0.026, 780, 0);
  }

  slotStop(reelIdx = 0, isReach = false) {
    const baseFreq = 420 + reelIdx * 85;
    this.playTone(baseFreq, 'square', 0.065, 0.085, baseFreq * 0.72, 0);
    this.playMetallicPing(baseFreq * 2, 0.06, 0.06, 0);

    // 2リール目停止時に絵柄がテンパイ（リーチ！）していたら激アツリーチ音「キュイキュイーン!!」
    if (reelIdx === 1 && isReach) {
      this.slotReach();
    }
  }

  slotReach() {
    // ゲーセン特有の「キュイーン！ピロピロピロ〜ン！」リーチ警報チャイム
    this.playTone(740, 'sawtooth', 0.14, 0.09, 1864.66, 0.04);
    this.playTone(880, 'sine', 0.18, 0.12, 2093.0, 0.14);
    const reachArp = [1046.5, 1318.5, 1567.98, 2093.0];
    reachArp.forEach((f, i) => {
      this.playMetallicPing(f, 0.14, 0.09, 0.22 + i * 0.045);
    });
  }

  slotSmallWin() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      this.playMetallicPing(f, 0.15, 0.09, idx * 0.055);
    });
  }

  slotMiss() {
    this.playTone(370, 'triangle', 0.11, 0.055, 293.66, 0);
    this.playTone(293.66, 'triangle', 0.16, 0.05, 196.0, 0.09);
  }

  slotWin(isFever = false, outcomeType = '') {
    if (isFever || outcomeType === 'FEVER') {
      // 777確変大当たり：ド派手なキュイーン警報＋ブラスファンファーレ和音！
      this.playTone(659.25, 'sawtooth', 0.22, 0.11, 1975.53, 0);
      this.playTone(880, 'sawtooth', 0.25, 0.11, 2637.02, 0.15);
      const fanfare = [
        { f: 523.25, t: 0.28, d: 0.14 },
        { f: 659.25, t: 0.39, d: 0.14 },
        { f: 783.99, t: 0.50, d: 0.14 },
        { f: 1046.5, t: 0.62, d: 0.22 },
        { f: 783.99, t: 0.80, d: 0.12 },
        { f: 1046.5, t: 0.92, d: 0.45 },
        { f: 1318.5, t: 0.92, d: 0.45 },
        { f: 1567.98, t: 0.92, d: 0.45 }
      ];
      fanfare.forEach((n) => {
        this.playTone(n.f, 'sawtooth', n.d, 0.085, null, n.t, 0.008);
        this.playMetallicPing(n.f * 1.5, n.d * 0.9, 0.08, n.t);
      });
    } else {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((n, idx) => {
        this.playTone(n, 'triangle', 0.20, 0.12, null, idx * 0.075);
        this.playMetallicPing(n * 2, 0.16, 0.075, idx * 0.075);
      });
    }
  }

  // 9) FEVERモード中の軽快なユーロビート/アーケードシンセパルス（コイン雨と同期してワクワク感を演出）
  feverBeat() {
    const bassScale = [130.81, 261.63, 164.81, 329.63, 196.0, 392.0, 220.0, 440.0,
                       146.83, 293.66, 174.61, 349.23, 196.0, 392.0, 246.94, 493.88];
    const step = this.feverBeatStep % bassScale.length;
    this.feverBeatStep++;
    const freq = bassScale[step];
    this.playTone(freq, 'triangle', 0.11, 0.042, freq * 0.98, 0);
    if (step % 2 === 1) {
      // 裏拍のハイハット＆キラメキ音
      this.playNoise(0.035, 0.022, 'highpass', 5500, 1.2, null, 0);
      this.playMetallicPing(freq * 4, 0.06, 0.028, 0);
    }
  }

  // 10) コインシャワー・ファウンテン降臨時のキラキラ落下チャイム
  coinRainDrop(idx = 0) {
    const scale = [1046.5, 1174.66, 1318.51, 1567.98, 1760.0, 2093.0, 2349.32, 2637.02];
    const f = scale[idx % scale.length];
    this.playMetallicPing(f, 0.085, 0.055, 0);
  }

  // 11) ラッキーオーブ獲得音（1個目→2個目→3個目で期待感が段階的に高まる！）
  orbGet(orbCount = 1) {
    const pitchShift = Math.pow(2, ((orbCount - 1) * 2) / 12);
    const notes = [587.33, 783.99, 987.77, 1174.66, 1567.98, 1975.53];
    notes.forEach((n, idx) => {
      const f = n * pitchShift;
      this.playTone(f, 'sine', 0.24, 0.13, f * 1.02, idx * 0.068);
      this.playMetallicPing(f * 1.5, 0.20, 0.09, idx * 0.068);
    });
  }

  // 12) ジャックポットルーレット開始＆ホイール回転カチカチ音＆当選ファンファーレ
  rouletteStart() {
    const intro = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    intro.forEach((f, i) => {
      this.playTone(f, 'sawtooth', 0.14, 0.08, f * 1.04, i * 0.055);
      this.playMetallicPing(f * 2, 0.14, 0.07, i * 0.055);
    });
  }

  rouletteTick(speedRatio = 0.5) {
    const freq = 680 + speedRatio * 420;
    const vol = 0.055 + (1 - speedRatio) * 0.045;
    this.playTone(freq, 'triangle', 0.032, vol, freq * 0.65, 0);
    this.playNoise(0.018, vol * 0.6, 'bandpass', 2400, 2.5, null, 0);
  }

  jackpotFanfare(prizeType = 'GRAND') {
    if (prizeType === 'ORB2' || prizeType === 'ORB3') {
      this.slotWin(false, 'ORB');
    } else if (prizeType === 'GRAND') {
      // 超豪華ジャックポットファンファーレ（トランペット風和音＋ベル乱舞）
      const chords = [
        { notes: [523.25, 659.25, 783.99], t: 0.0, d: 0.16 },
        { notes: [523.25, 659.25, 783.99], t: 0.18, d: 0.16 },
        { notes: [523.25, 659.25, 783.99], t: 0.36, d: 0.16 },
        { notes: [659.25, 830.61, 1046.5], t: 0.54, d: 0.34 },
        { notes: [587.33, 739.99, 987.77], t: 0.92, d: 0.24 },
        { notes: [523.25, 659.25, 783.99, 1046.5, 1567.98], t: 1.20, d: 0.65 }
      ];
      chords.forEach((c) => {
        c.notes.forEach((f) => {
          this.playTone(f, 'sawtooth', c.d, 0.065, null, c.t, 0.01);
          this.playMetallicPing(f * 2, c.d * 0.85, 0.06, c.t);
        });
      });
    } else {
      this.slotWin(true);
    }
  }

  // 13) バベルチャージ蓄積＆コインタワー出現シーケンス（ハッチ開放→エレベーターせり上がり→降臨完了ファンファーレ）
  babelChargeUp(chargeCount = 1) {
    // チャージ数が貯まるほど音程が上がるパワフルなエネルギー充填アルペジオ
    const pitchShift = Math.pow(2, Math.min(12, chargeCount - 1) / 18);
    const notes = [440, 554.37, 659.25, 880, 1108.73];
    notes.forEach((n, idx) => {
      const f = n * pitchShift;
      this.playTone(f, 'triangle', 0.16, 0.11, f * 1.06, idx * 0.055);
      this.playMetallicPing(f * 2, 0.16, 0.085, idx * 0.055);
    });
  }

  towerHatchOpen() {
    // 重厚な油圧ハッチ開放音＋重低音ゴゴゴ…
    this.playTone(110, 'sawtooth', 0.45, 0.14, 42, 0);
    this.playNoise(0.42, 0.09, 'lowpass', 650, 2.0, 140, 0);
    this.playMetallicPing(440, 0.18, 0.08, 0.05);
  }

  towerRiseStart(turns = 10) {
    // 下からバベルの塔がせり上がってくる上昇シンセ音（段数に応じて迫力アップ）
    const dur = Math.min(1.05, Math.max(0.45, 0.35 + turns * 0.016));
    this.playTone(150, 'sawtooth', dur, 0.10, 520 + Math.min(480, turns * 12), 0, 0.02);
    this.playTone(300, 'triangle', dur, 0.09, 1040 + Math.min(960, turns * 24), 0, 0.02);
    const steps = Math.min(10, Math.max(5, Math.floor(turns / 3)));
    for (let i = 0; i < steps; i++) {
      this.playMetallicPing(480 + i * 140, 0.09, 0.065, i * (dur / steps));
    }
  }

  towerComplete() {
    // せり上がり完了時のガシャン！ロック音＋威厳あるファンファーレ
    this.playTone(95, 'sawtooth', 0.25, 0.16, 45, 0);
    this.playNoise(0.18, 0.10, 'bandpass', 900, 1.8, 300, 0);
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    chord.forEach((f, i) => {
      this.playTone(f, 'sawtooth', 0.35, 0.075, null, 0.04 + i * 0.045, 0.008);
      this.playMetallicPing(f * 1.5, 0.28, 0.08, 0.04 + i * 0.045);
    });
  }

  // 14) アクティブスキル（台シェイク＆グラビティ吸引）
  shake() {
    // ドン！！という重低音衝撃＋台上のメダルが一斉にジャラジャラッと滑る金属残響
    this.playTone(145, 'sawtooth', 0.32, 0.22, 38, 0);
    this.playTone(85, 'sine', 0.36, 0.24, 28, 0);
    this.playNoise(0.26, 0.14, 'bandpass', 850, 1.2, 220, 0);
    for (let i = 0; i < 5; i++) {
      this.playMetallicPing(1100 + Math.random() * 700, 0.08, 0.055, 0.03 + i * 0.032);
    }
  }

  magnetSkill() {
    // SFグラビティ・トラクタービーム音（ギュイィィーン！）＋メダル引き寄せチャイム
    this.playTone(180, 'sawtooth', 0.26, 0.11, 920, 0);
    this.playTone(270, 'sine', 0.32, 0.12, 1380, 0.03);
    for (let i = 0; i < 6; i++) {
      this.playMetallicPing(880 + i * 180, 0.11, 0.065, 0.05 + i * 0.04);
    }
  }

  // 15) ショップ購入音・コイン進化ファンファーレ・VIP転生・UIクリック
  buyUpgrade(isVip = false, streak = 0) {
    const pitchMult = Math.pow(2, Math.min(14, streak) / 18);
    if (isVip) {
      const b = 587.33 * pitchMult;
      this.playMetallicPing(b, 0.12, 0.10, 0);
      this.playMetallicPing(b * 1.25, 0.14, 0.10, 0.045);
      this.playMetallicPing(b * 1.5, 0.18, 0.11, 0.09);
    } else {
      const b = 523.25 * pitchMult;
      this.playTone(b, 'triangle', 0.075, 0.10, b * 1.5, 0);
      this.playMetallicPing(b * 2, 0.085, 0.08, 0.025);
    }
  }

  coinEvolve() {
    const notes = [523.25, 659.25, 783.99, 987.77, 1318.51, 1567.98, 2093.0];
    notes.forEach((f, i) => {
      this.playMetallicPing(f, 0.22, 0.10, i * 0.05);
      this.playTone(f * 0.5, 'triangle', 0.18, 0.08, null, i * 0.05);
    });
  }

  prestigeFanfare() {
    const notes = [440, 554.37, 659.25, 880, 1108.73, 1318.51, 1760];
    notes.forEach((f, i) => {
      this.playTone(f, 'sawtooth', 0.32, 0.085, null, i * 0.07, 0.01);
      this.playMetallicPing(f * 1.5, 0.28, 0.09, i * 0.07);
    });
  }

  uiClick(pitch = 1.0) {
    this.playTone(720 * pitch, 'sine', 0.04, 0.055, 1080 * pitch, 0);
  }
}

const sfx = new SoundSystem();

// ============================================================================
// 3. コイン進化ティア定義 (VIPコイン価値強化1レベルごとに見た目が進化！)
// ============================================================================
const COIN_TIERS = [
  { name: 'メタルメダル', color: 0x94a3b8, emissive: 0x0f172a, metalness: 0.85, roughness: 0.28, css: '#94a3b8' },
  { name: 'ブロンズメダル', color: 0xd97706, emissive: 0x220a00, metalness: 0.75, roughness: 0.3, css: '#d97706' },
  { name: 'シルバーメダル', color: 0xe2e8f0, emissive: 0x111827, metalness: 0.82, roughness: 0.22, css: '#e2e8f0' },
  { name: 'ゴールドメダル', color: 0xffd700, emissive: 0x332200, metalness: 0.80, roughness: 0.22, css: '#ffd700' },
  { name: 'エメラルドメダル', color: 0x10b981, emissive: 0x052e16, metalness: 0.75, roughness: 0.20, css: '#10b981' },
  { name: 'ルビーメダル', color: 0xf43f5e, emissive: 0x4c0519, metalness: 0.76, roughness: 0.20, css: '#f43f5e' },
  { name: 'サファイアメダル', color: 0x3b82f6, emissive: 0x172554, metalness: 0.78, roughness: 0.20, css: '#3b82f6' },
  { name: 'アメジストメダル', color: 0xa855f7, emissive: 0x3b0764, metalness: 0.78, roughness: 0.20, css: '#a855f7' },
  { name: 'ダイヤモンドメダル', color: 0x67e8f9, emissive: 0x083344, metalness: 0.78, roughness: 0.20, css: '#67e8f9' },
  { name: 'オリハルコンメダル', color: 0xfacc15, emissive: 0x422006, metalness: 0.80, roughness: 0.20, css: '#facc15' },
  { name: 'コスミックメダル', color: 0xf472b6, emissive: 0x500724, metalness: 0.78, roughness: 0.20, css: '#f472b6' },
  { name: 'アンチマターメダル', color: 0xc084fc, emissive: 0x3b0764, metalness: 0.78, roughness: 0.20, css: '#c084fc' }
];
const MAX_COIN_TIER_LEVEL = COIN_TIERS.length - 1;

// ============================================================================
// 4. ゲーム状態・セーブデータ・アップグレード定義
// ============================================================================
const COIN_BUY_BATCH = 100;

const DEFAULT_STATE = {
  coins: 120,
  money: 100,
  lifetimeCoins: 0,
  vipChips: 0,
  jackpotPool: 5000,
  orbsCollected: 0,
  babelCharge: 0,
  upgrades: {
    autoDrop: 0,
    manualDropSpeed: 1,
    pusherSpeed: 1,
    pusherStroke: 1,
    slotMaxStock: 1,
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

const MAX_BABEL_CHARGE = 10;      // バベルチャージ上限 (10で最大23段 = 207枚)
let state = loadState();

function loadState() {
  try {
    const raw = localStorage.getItem('hyper_coin_pusher_3d_v1');
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    const merged = {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      upgrades: { ...DEFAULT_STATE.upgrades, ...(parsed.upgrades || {}) },
      vipUpgrades: { ...DEFAULT_STATE.vipUpgrades, ...(parsed.vipUpgrades || {}) }
    };
    merged.coins = Math.max(0, Math.floor(Number.isFinite(merged.coins) ? merged.coins : DEFAULT_STATE.coins));
    merged.money = Math.max(0, Number.isFinite(merged.money) ? merged.money : DEFAULT_STATE.money);
    merged.lifetimeCoins = Math.max(0, Math.floor(Number.isFinite(merged.lifetimeCoins) ? merged.lifetimeCoins : 0));
    merged.babelCharge = Math.min(MAX_BABEL_CHARGE, Math.max(0, Math.floor(Number.isFinite(merged.babelCharge) ? merged.babelCharge : 0)));
    merged.vipUpgrades.permMult = Math.min(
      MAX_COIN_TIER_LEVEL,
      Math.max(0, Math.floor(Number.isFinite(merged.vipUpgrades.permMult) ? merged.vipUpgrades.permMult : 0))
    );
    return merged;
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
const TOWER_BASE_TURNS = 3;       // バベルチャージ0の時の基本タワー段数 (3段 = 27枚)
const TOWER_TURNS_PER_CHARGE = 2; // バベルチャージ1つにつき増加する段数 (+2段 = +18枚)
const TOWER_MAX_TURNS = 23;       // 物理タワーの最大段数上限 (23段 = 207枚)

function getTowerTurnsForCharge(charge = state.babelCharge || 0) {
  const c = Math.max(0, Math.floor(charge));
  return Math.min(TOWER_MAX_TURNS, TOWER_BASE_TURNS + c * TOWER_TURNS_PER_CHARGE);
}

function getTowerValueMultForCharge(charge = state.babelCharge || 0) {
  const c = Math.max(0, Math.floor(charge));
  const maxChargeForHeight = Math.floor((TOWER_MAX_TURNS - TOWER_BASE_TURNS) / TOWER_TURNS_PER_CHARGE);
  return c > maxChargeForHeight ? 1 + (c - maxChargeForHeight) * 0.25 : 1;
}
function getTierIndex() {
  const lvl = state.vipUpgrades.permMult || 0;
  return Math.min(COIN_TIERS.length - 1, Math.max(0, lvl));
}

function getVipMultiplier() {
  const chipBonus = 1 + state.vipChips * 0.25;
  const upgBonus = Math.pow(1.5, state.vipUpgrades.permMult);
  return chipBonus * upgBonus;
}

function getBaseCoinValue() {
  return Math.max(1, getVipMultiplier());
}

function getCoinBuyCost() {
  return COIN_BUY_BATCH * getBaseCoinValue();
}

function getMaxSlotStock() {
  return 10 + ((state.upgrades.slotMaxStock || 1) - 1) * 5;
}

// アップグレードカタログ
const CORE_UPGRADES = [
  {
    id: 'manualDropSpeed',
    name: '👆 長押し投入高速化',
    desc: 'クリック押しっぱなしでのコイン連続投入間隔を短縮します',
    baseCost: 25,
    costScale: 1.65,
    maxLevel: 20,
    effectText: (lvl) => {
      const ms = getManualDropIntervalMs(lvl);
      return `間隔 ${(ms / 1000).toFixed(2)}秒 (${(1000 / ms).toFixed(1)} 回/秒)`;
    }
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
    desc: '1回のクリック・自動投入で同時に投入する枚数を増加（枚数と同数のコインを消費）',
    baseCost: 250,
    costScale: 4.2,
    maxLevel: 8,
    effectText: (lvl) => `同時 ${lvl} 枚投入 (消費 ${lvl} 枚)`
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
    id: 'slotMaxStock',
    name: '🔋 スロット保留上限拡張',
    desc: 'デジタルスロットの保留ストック最大数を +5個 ずつ増やします',
    baseCost: 75,
    costScale: 1.85,
    maxLevel: 19,
    effectText: (lvl) => `最大保留 ${10 + (lvl - 1) * 5} 個`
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
    desc: 'スロット当選時のボーナス配当倍率を強化',
    baseCost: 150,
    costScale: 2.0,
    maxLevel: 50,
    effectText: (lvl) => `配当倍率 x${Math.pow(1.12, lvl - 1).toFixed(2)}`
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
    desc: '全コインの獲得価値が永続的に 1.5倍 ずつ乗算増加（1Lv毎にメダルの色が進化！）',
    baseCost: 1,
    costScale: 1.0,
    maxLevel: MAX_COIN_TIER_LEVEL,
    effectText: (lvl) => `乗算 x${Math.pow(1.5, lvl).toFixed(2)}`
  },
  {
    id: 'jackpotBoost',
    name: '🏆 ジャックポット初期＆蓄積強化',
    desc: 'プログレッシブJPの増加速度と当選倍率が大幅アップ',
    baseCost: 1,
    costScale: 1.0,
    maxLevel: 50,
    effectText: (lvl) => `JP倍率 x${(1 + lvl * 0.5).toFixed(1)}`
  },
  {
    id: 'feverDuration',
    name: '🔥 確変FEVER延長',
    desc: '777当選時のFEVERタイム持続時間を +4秒 ずつ延長',
    baseCost: 1,
    costScale: 1.0,
    maxLevel: 15,
    effectText: (lvl) => `持続 ${10 + lvl * 4}秒`
  },
  {
    id: 'startingCoins',
    name: '🚀 転生時スタートダッシュ',
    desc: '転生直後の初期所持コインを大幅増加',
    baseCost: 1,
    costScale: 1.0,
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

function getManualDropIntervalMs(lvl = state.upgrades.manualDropSpeed) {
  const safeLvl = Math.max(1, Math.floor(Number.isFinite(lvl) ? lvl : 1));
  return Math.max(85, Math.round(650 * Math.pow(0.898, safeLvl - 1)));
}

// ============================================================================
// 5. Three.js シーン & Cannon-es 物理ワールド構築
// ============================================================================
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x090d1a, 0.018);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 120);

const CAMERA_PRESETS = [
  { name: '標準', pos: new THREE.Vector3(0, 12.2, 17.8), look: new THREE.Vector3(0, 1.0, 1.1) },
  { name: '上部ピンボード', pos: new THREE.Vector3(0, 8.8, 10.5), look: new THREE.Vector3(0, 4.2, -3.2) },
  { name: 'エッジ迫力', pos: new THREE.Vector3(0, 5.4, 14.4), look: new THREE.Vector3(0, 0.2, 4.2) },
  { name: '斜め俯瞰', pos: new THREE.Vector3(10.0, 12.5, 15.6), look: new THREE.Vector3(0, 0.9, 0.9) }
];
let currentCamPreset = 0;

// カメラの自由回転（右クリックドラッグ）＆ズーム（ホイール）状態管理
const camLookTarget = new THREE.Vector3();
const camEffectiveLook = new THREE.Vector3();
const camBasePos = new THREE.Vector3();
let camDistance = 20.0;
let camAzimuth = 0.0;
let camElevation = 0.55;
let camPresetElevation = 0.55;

function updateCameraTransform() {
  const cosElev = Math.cos(camElevation);
  const sinElev = Math.sin(camElevation);

  // ローアングル（見上げ視点）にした際は注視点Yも自然に持ち上げ、上部マーキーや背景アーチも見渡せるようにする
  const lookUpBoost = Math.max(0, (camPresetElevation - camElevation) * 4.2);
  camEffectiveLook.set(
    camLookTarget.x,
    camLookTarget.y + lookUpBoost,
    camLookTarget.z
  );

  camBasePos.set(
    camEffectiveLook.x + camDistance * cosElev * Math.sin(camAzimuth),
    Math.max(-5.2, camEffectiveLook.y + camDistance * sinElev),
    camEffectiveLook.z + camDistance * cosElev * Math.cos(camAzimuth)
  );

  camera.position.copy(camBasePos);
  camera.lookAt(camEffectiveLook);
}

function applyCameraPreset(idx) {
  const preset = CAMERA_PRESETS[idx];
  camLookTarget.copy(preset.look);
  const offset = preset.pos.clone().sub(preset.look);
  camDistance = offset.length();
  camElevation = Math.asin(THREE.MathUtils.clamp(offset.y / camDistance, -0.99, 0.99));
  camPresetElevation = camElevation;
  camAzimuth = Math.atan2(offset.x, offset.z);
  updateCameraTransform();
}
applyCameraPreset(0);

const renderer = new THREE.WebGLRenderer({
  antialias: !isLightweightMode,
  powerPreference: 'high-performance'
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isLightweightMode ? 1 : 2));
renderer.shadowMap.enabled = !isLightweightMode;
renderer.shadowMap.autoUpdate = !isLightweightMode;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
container.appendChild(renderer.domElement);

// ライティング
const ambientLight = new THREE.AmbientLight(0x8899ff, isLightweightMode ? 1.25 : 0.85);
scene.add(ambientLight);

const mainSpot = new THREE.DirectionalLight(0xfff4d6, isLightweightMode ? 1.95 : 2.2);
mainSpot.position.set(6, 20, 12);
mainSpot.castShadow = !isLightweightMode;
mainSpot.shadow.mapSize.width = 2048;
mainSpot.shadow.mapSize.height = 2048;
mainSpot.shadow.camera.near = 2;
mainSpot.shadow.camera.far = 42;
const d = 13;
mainSpot.shadow.camera.left = -d;
mainSpot.shadow.camera.right = d;
mainSpot.shadow.camera.top = d;
mainSpot.shadow.camera.bottom = -d;
mainSpot.shadow.bias = -0.0005;
scene.add(mainSpot);

const neonLightLeft = new THREE.PointLight(0xff007f, 4, 18);
neonLightLeft.position.set(-7, 5, 1);

const neonLightRight = new THREE.PointLight(0x00d4ff, 4, 18);
neonLightRight.position.set(7, 5, 1);

const feverLight = new THREE.PointLight(0xffaa00, 0, 25);
feverLight.position.set(0, 8, 2);

if (!isLightweightMode) {
  scene.add(neonLightLeft);
  scene.add(neonLightRight);
  scene.add(feverLight);
}

// 物理ワールド (剛体間および壁との衝突は120Hzカスタム解析的ソルバーで処理するため、Cannon内部は重力・減衰積分のみ担当)
const world = new CANNON.World();
world.gravity.set(0, -64, 0);
world.allowSleep = false;
world.solver.iterations = 1;

const matPusher = new CANNON.Material('pusher');
const matCoin = new CANNON.Material('coin');

// ============================================================================
// 6. 筐体ジオメトリ & ギミック構築 (隙間ゼロ・めり込み防止設計)
// ============================================================================
const TABLE_WIDTH = 13.0; // X: -6.5 ~ +6.5
const TABLE_HALF_W = TABLE_WIDTH / 2;
const FRONT_EDGE_Z = 6.5; // これより手前(+Z)に落ちたら獲得！（メダル1枚分＝1.1短縮）
const BED_TOP_Y = 0.0;
const FRONT_LIP_START_Z = 5.55; // 本物同様、手前エッジ約1枚分を少し上向きに起こす開始Z座標
const FRONT_LIP_HEIGHT = 0.16; // 手前エッジの起き上がり高さ（約9.6度の緩やかな上りリップ）
const FRONT_LIP_SLOPE = FRONT_LIP_HEIGHT / (FRONT_EDGE_Z - FRONT_LIP_START_Z);
const FRONT_LIP_INV_COS = Math.sqrt(1 + FRONT_LIP_SLOPE * FRONT_LIP_SLOPE);
const PUSHER_TOP_Y = 1.10;
const SCRAPER_FRONT_Z = -3.05;

// 下段テーブルの任意Z位置における上面高さ（手前エッジの起き上がりリップを含む）
function getLowerBedHeightAt(z) {
  if (z <= FRONT_LIP_START_Z) return BED_TOP_Y;
  const t = Math.min(1.0, (z - FRONT_LIP_START_Z) / (FRONT_EDGE_Z - FRONT_LIP_START_Z));
  return BED_TOP_Y + t * FRONT_LIP_HEIGHT;
}

// 6.1 下段メインテーブル (全体奥行 bedDepth / 水平部: Y = 0.0, Z = -6.0 ~ FRONT_LIP_START_Z)
const bedDepth = FRONT_EDGE_Z - (-6.0); // 12.5
const bedCenterZ = (-6.0 + FRONT_EDGE_Z) / 2; // 0.25
const bedFlatDepth = FRONT_LIP_START_Z - (-6.0); // 11.55
const bedFlatCenterZ = (-6.0 + FRONT_LIP_START_Z) / 2;
const bedGeo = new THREE.BoxGeometry(TABLE_WIDTH, 1.0, bedFlatDepth);
const bedMat = new THREE.MeshStandardMaterial({
  color: 0x162038,
  metalness: 0.65,
  roughness: 0.28
});
const bedMesh = new THREE.Mesh(bedGeo, bedMat);
bedMesh.position.set(0, -0.5, bedFlatCenterZ);
bedMesh.receiveShadow = true;
scene.add(bedMesh);

// 6.1b 手前エッジの起き上がりリップ（本物のアーケード筐体同様、手前1枚分が上向きに反り上がった金属プレート）
// 断面をXY平面に描いてX軸方向（幅 TABLE_WIDTH）に押し出す（rotateY(-Math.PI/2)で X->Z へマップ）
const lipLen = FRONT_EDGE_Z - FRONT_LIP_START_Z;
const lipShape = new THREE.Shape();
lipShape.moveTo(0, -1.0);
lipShape.lineTo(lipLen, -1.0);
lipShape.lineTo(lipLen, FRONT_LIP_HEIGHT);
lipShape.lineTo(0, 0);
lipShape.closePath();
const frontLipGeo = new THREE.ExtrudeGeometry(lipShape, {
  depth: TABLE_WIDTH,
  bevelEnabled: false
});
// ShapeのX軸(+lipLen)をワールド+Z、押し出しZ軸(+TABLE_WIDTH)をワールド-Xに回転させて中央合わせ
frontLipGeo.rotateY(-Math.PI / 2);
frontLipGeo.translate(TABLE_HALF_W, BED_TOP_Y, FRONT_LIP_START_Z);
const frontLipMat = new THREE.MeshStandardMaterial({
  color: 0x1e2d4d,
  metalness: 0.78,
  roughness: 0.22
});
const frontLipMesh = new THREE.Mesh(frontLipGeo, frontLipMat);
frontLipMesh.receiveShadow = true;
scene.add(frontLipMesh);

// 手前エッジのネオンライン (起き上がった先端ライン：ここを超えると落下して獲得！)
const edgeLineGeo = new THREE.BoxGeometry(TABLE_WIDTH, 0.12, 0.16);
const edgeLineMat = new THREE.MeshStandardMaterial({
  color: 0x00ffcc,
  emissive: 0x00ffcc,
  emissiveIntensity: 0.9
});
const edgeLineMesh = new THREE.Mesh(edgeLineGeo, edgeLineMat);
edgeLineMesh.position.set(0, BED_TOP_Y + FRONT_LIP_HEIGHT - 0.03, FRONT_EDGE_Z);
scene.add(edgeLineMesh);

// 左右のガター（横落ちゾーン）の警告ネオンバー
const gutterLen = FRONT_EDGE_Z - 0.2;
const gutterCenterZ = 0.2 + gutterLen / 2;
[-1, 1].forEach((dir) => {
  const gutterBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.12, gutterLen),
    new THREE.MeshStandardMaterial({ color: 0xff2a55, emissive: 0xff1144, emissiveIntensity: 0.7 })
  );
  gutterBar.position.set(dir * (TABLE_HALF_W + 0.05), -0.02, gutterCenterZ);
  scene.add(gutterBar);
});

// 6.2 上段プッシャーデッキ (Kinematic Body)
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
  collisionFilterGroup: 1,
  collisionFilterMask: 0,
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

// 6.4 固定サイドウォール (奥側 Z = -6.0 ~ +0.2 は完全に壁で囲う)
const backSideGeo = new THREE.BoxGeometry(0.9, 8.5, 6.4);
const backSideMat = new THREE.MeshStandardMaterial({
  color: 0x1e1b4b,
  metalness: 0.7,
  roughness: 0.3
});
// 上段盤面両側面のコインシャワー投入口（サイドシューター）
const sideShooterGlowMats = [];
const sideShooterFrameMat = new THREE.MeshStandardMaterial({
  color: 0x1e293b,
  metalness: 0.85,
  roughness: 0.22
});
const backSideMeshes = [];
[-1, 1].forEach((dir) => {
  const wallX = dir * (TABLE_HALF_W + 0.45);
  const backSideMesh = new THREE.Mesh(backSideGeo, backSideMat);
  backSideMesh.position.set(wallX, 3.5, -2.9);
  scene.add(backSideMesh);
  backSideMeshes.push(backSideMesh);

  // 側面コイン投入口フレーム＆ネオンスリット（上段盤面の中央奥行き Z = -1.65 付近）
  const shooterFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.42, 1.95),
    sideShooterFrameMat
  );
  shooterFrame.position.set(dir * (TABLE_HALF_W - 0.02), PUSHER_TOP_Y + 2.05, -1.65);
  scene.add(shooterFrame);

  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.55,
    metalness: 0.3,
    roughness: 0.2
  });
  sideShooterGlowMats.push(glowMat);
  const shooterSlit = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.16, 1.68),
    glowMat
  );
  shooterSlit.position.set(dir * (TABLE_HALF_W - 0.06), PUSHER_TOP_Y + 2.05, -1.65);
  scene.add(shooterSlit);
});

function pulseSideShooter(side) {
  const mat = sideShooterGlowMats[side < 0 ? 0 : 1];
  if (!mat) return;
  mat.emissiveIntensity = 2.6;
  setTimeout(() => {
    mat.emissiveIntensity = 0.55;
  }, 140);
}

// 6.5 サイドガード拡張壁 (Z = +0.2 ~ +5.4 の横穴をアップグレードやFEVERに応じて塞ぐ！)
let currentSideGuardMaxZ = 0.2;

const sideGuardGeo = new THREE.BoxGeometry(0.4, 1.4, 1.0);
const sideGuards = [-1, 1].map((dir) => {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.65,
    transparent: true,
    opacity: 0.75
  });
  const mesh = new THREE.Mesh(sideGuardGeo, mat);
  scene.add(mesh);
  return { dir, mesh };
});

function updateSideGuards() {
  // 防御率: 通常時は Lv * 6% (最大90%)、FEVER中は 100%！
  const ratio = feverTimeRemaining > 0
    ? 1.0
    : Math.min(0.9, state.upgrades.sideGuard * 0.06);

  const maxLen = FRONT_EDGE_Z - 0.2; // Z = +0.2 から FRONT_EDGE_Z まで
  const activeLen = Math.max(0.05, maxLen * ratio);
  const targetFrontZ = 0.2 + activeLen;
  currentSideGuardMaxZ = ratio <= 0.001 ? 0.2 : targetFrontZ;

  sideGuards.forEach((sg) => {
    const visX = sg.dir * (TABLE_HALF_W + 0.2);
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

// 6.6 上部パチンコピンボード (コイン投入エリア: Y = 2.4 ~ 8.8, Z = -2.95)
// 背面ボード前面(Z = -3.05)と前面透明アクリル(Z = -2.85)の間隔を 0.20（コイン厚み0.09の約2倍）に絞り、
// コインがピンボードに平行な向きを保ったまま向きを変えずに落下するリアルな狭いスロット空間を構築
const PINBOARD_Z = -2.95;
const PINBOARD_BACK_FACE_Z = -3.05;
const PINBOARD_FRONT_GLASS_Z = -2.83;

const backBoardGeo = new THREE.BoxGeometry(TABLE_WIDTH, 7.2, 0.6);
const backBoardMat = new THREE.MeshStandardMaterial({
  color: 0x0f172a,
  metalness: 0.6,
  roughness: 0.35
});
const backBoardMesh = new THREE.Mesh(backBoardGeo, backBoardMat);
backBoardMesh.position.set(0, 5.7, PINBOARD_BACK_FACE_Z - 0.30);
scene.add(backBoardMesh);

// 前面透明アクリルカバー（釘エリア Y = 3.90 ~ 8.85 を覆い、コインが横向きにならない狭いスペースを形成）
const pinGlassHeight = 4.95;
const pinGlassCenterY = 3.90 + pinGlassHeight / 2;
const pinGlassGeo = new THREE.BoxGeometry(TABLE_WIDTH - 0.12, pinGlassHeight, 0.04);
const pinGlassMat = new THREE.MeshPhysicalMaterial({
  color: 0xe0f2fe,
  transparent: true,
  opacity: 0.14,
  roughness: 0.08,
  metalness: 0.05,
  depthWrite: false
});
const pinGlassMesh = new THREE.Mesh(pinGlassGeo, pinGlassMat);
pinGlassMesh.position.set(0, pinGlassCenterY, PINBOARD_FRONT_GLASS_Z);
scene.add(pinGlassMesh);

// ピンボード狭いスロット空間を視覚的に示す左右ガイドレール＆上下クリア枠
const pinFrameMat = new THREE.MeshStandardMaterial({
  color: 0x38bdf8,
  emissive: 0x0284c7,
  emissiveIntensity: 0.45,
  metalness: 0.8,
  roughness: 0.25
});
const sideRailGeo = new THREE.BoxGeometry(0.14, pinGlassHeight + 0.08, 0.24);
[-1, 1].forEach((side) => {
  const rail = new THREE.Mesh(sideRailGeo, pinFrameMat);
  rail.position.set(side * (TABLE_HALF_W - 0.07), pinGlassCenterY, PINBOARD_Z);
  scene.add(rail);
});
const glassTrimGeo = new THREE.BoxGeometry(TABLE_WIDTH, 0.07, 0.06);
[3.90, 8.85].forEach((ty) => {
  const trim = new THREE.Mesh(glassTrimGeo, pinFrameMat);
  trim.position.set(0, ty, PINBOARD_FRONT_GLASS_Z);
  scene.add(trim);
});

// ピン(釘)の配置: コイン直径(1.10)に対して十分な間隔(水平2.40・斜め1.81)を確保し、釘同士の間での挟まりを100%防止！
// 背面ボードから前面ガラスまでちょうど収まる長さ(0.24)に設定
const PIN_RADIUS = 0.09;
const pinGeo = new THREE.CylinderGeometry(PIN_RADIUS, PIN_RADIUS, 0.24, 16);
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
    const pz = PINBOARD_Z;

    const pMesh = new THREE.Mesh(pinGeo, pinMat);
    pMesh.position.set(px, py, pz);
    scene.add(pMesh);

    pinPositions.push({ x: px, y: py, r: PIN_RADIUS });
  }
});

// クリック投入コイン挿入口ノズル (Y = 8.45, Z = -2.95：ピンボードに平行な細いスリットからコインを投入)
const dropZoneMesh = new THREE.Group();
const dropNozzleGeo = new THREE.BoxGeometry(1.45, 0.40, 0.30);
const dropNozzleMat = new THREE.MeshStandardMaterial({
  color: 0x22d3ee,
  emissive: 0x06b6d4,
  emissiveIntensity: 0.95,
  metalness: 0.4,
  roughness: 0.2,
  transparent: true,
  opacity: 0.88
});
const dropNozzleBody = new THREE.Mesh(dropNozzleGeo, dropNozzleMat);
dropZoneMesh.add(dropNozzleBody);

// 挿入口中央の細いスリット（コイン厚み0.09に合わせた平行スリット）＆下向きガイドマーカー
const dropSlitGeo = new THREE.BoxGeometry(1.22, 0.16, 0.16);
const dropSlitMat = new THREE.MeshBasicMaterial({ color: 0x020617 });
const dropSlitMesh = new THREE.Mesh(dropSlitGeo, dropSlitMat);
dropSlitMesh.position.set(0, -0.10, 0);
dropZoneMesh.add(dropSlitMesh);

const dropArrowGeo = new THREE.ConeGeometry(0.24, 0.32, 4);
dropArrowGeo.rotateX(Math.PI);
dropArrowGeo.rotateY(Math.PI / 4);
const dropArrowMat = new THREE.MeshStandardMaterial({
  color: 0xfef08a,
  emissive: 0xf59e0b,
  emissiveIntensity: 1.1
});
const dropArrowMesh = new THREE.Mesh(dropArrowGeo, dropArrowMat);
dropArrowMesh.position.set(0, -0.36, 0.18);
dropZoneMesh.add(dropArrowMesh);

dropZoneMesh.position.set(0, 8.45, PINBOARD_Z);
scene.add(dropZoneMesh);

// 6.7 動くチャッカーリング (スロット始動ゲート：上向き水平リング＋左右リム物理当たり判定)
const CHACKER_Y = 3.25;
const CHACKER_Z = -2.95;
const CHACKER_BASE_RADIUS = 0.98;
const CHACKER_TUBE_RADIUS = 0.12;

const chackerGroup = new THREE.Group();
// トーラスをX軸周りに回転させて「上向き（上から下へコインがくぐり抜ける水平フープ）」にする
const chackerRingGeo = new THREE.TorusGeometry(CHACKER_BASE_RADIUS, CHACKER_TUBE_RADIUS, 16, 36);
chackerRingGeo.rotateX(Math.PI / 2 - 0.14);
const chackerRingMat = new THREE.MeshStandardMaterial({
  color: 0x00ffcc,
  emissive: 0x00ffcc,
  emissiveIntensity: 1.0,
  metalness: 0.45,
  roughness: 0.2
});
const chackerRingMesh = new THREE.Mesh(chackerRingGeo, chackerRingMat);
chackerGroup.add(chackerRingMesh);

// 左右のリムエッジ（物理当たり判定部分）を強調するバンパー球
const chackerRimCapGeo = new THREE.SphereGeometry(CHACKER_TUBE_RADIUS * 1.25, 14, 14);
[-1, 1].forEach((dir) => {
  const cap = new THREE.Mesh(chackerRimCapGeo, chackerRingMat);
  cap.position.set(dir * CHACKER_BASE_RADIUS, 0, 0);
  chackerGroup.add(cap);
});

chackerGroup.position.set(0, CHACKER_Y, CHACKER_Z);
scene.add(chackerGroup);

let chackerTime = 0;
let chackerFlashTimer = 0;
let chackerFlashActive = false;
let chackerVx = 0;

function getChackerRadius() {
  return CHACKER_BASE_RADIUS * (1 + (state.upgrades.chackerWidth - 1) * 0.14);
}

// 6.8 背景＆筐体外装ネオン装飾 (軽量・低負荷設計：影計算なし・共有マテリアル・最小ドローコール)
const bgDecorGroup = new THREE.Group();
scene.add(bgDecorGroup);

// (A) 筐体上部ネオンマーキー（アーケード看板ヘッダー）
function createMarqueeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0, '#090d24');
  grad.addColorStop(0.5, '#1e1040');
  grad.addColorStop(1, '#090d24');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 192);

  // ネオン外枠ライン
  ctx.strokeStyle = '#00f2fe';
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, 1000, 168);
  ctx.strokeStyle = '#ff007f';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, 976, 144);

  // タイトルロゴ文字
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#ffaa00';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#fde047';
  ctx.font = '900 58px "Segoe UI", sans-serif';
  ctx.fillText('★ HYPER COIN PUSHER 3D ★', 512, 78);

  ctx.shadowColor = '#00ffcc';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#67e8f9';
  ctx.font = '800 30px "Segoe UI", sans-serif';
  ctx.fillText('INFINITE JACKPOT CASINO ARCADE', 512, 138);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = isLightweightMode ? 1 : 4;
  return tex;
}

const marqueeTex = createMarqueeTexture();

const marqueeBox = new THREE.Mesh(
  new THREE.BoxGeometry(TABLE_WIDTH + 1.2, 1.85, 0.9),
  new THREE.MeshBasicMaterial({ color: 0x111827 })
);
marqueeBox.position.set(0, 10.15, -3.65);
bgDecorGroup.add(marqueeBox);

const marqueeFace = new THREE.Mesh(
  new THREE.PlaneGeometry(TABLE_WIDTH + 0.9, 1.65),
  new THREE.MeshBasicMaterial({ map: marqueeTex })
);
marqueeFace.position.set(0, 10.15, -3.19);
bgDecorGroup.add(marqueeFace);

// (B) 筐体サイドのネオンピラー＆下部台座（ペデスタル）
const neonCyanMat = new THREE.MeshBasicMaterial({ color: 0x00f2fe });
const neonPinkMat = new THREE.MeshBasicMaterial({ color: 0xff2a85 });
const neonGoldMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
const darkFrameMat = new THREE.MeshBasicMaterial({ color: 0x0b0f1d });

// 下部ペデスタル（テーブル下の筐体ベース）
const pedestalMesh = new THREE.Mesh(
  new THREE.BoxGeometry(TABLE_WIDTH + 0.8, 5.0, bedDepth + 1.0),
  darkFrameMat
);
pedestalMesh.position.set(0, -3.55, bedCenterZ);
bgDecorGroup.add(pedestalMesh);

// 手前下部の獲得コイントレイ風ネオンバンパー（落下判定Y=-1.1より下方に配置し物理干渉ゼロ）
const frontTrayGlow = new THREE.Mesh(
  new THREE.BoxGeometry(TABLE_WIDTH + 0.6, 0.14, 0.18),
  neonCyanMat
);
frontTrayGlow.position.set(0, -1.55, FRONT_EDGE_Z + 0.35);
bgDecorGroup.add(frontTrayGlow);

// 筐体左右の縦ネオンチューブ
const sideTubeGeo = new THREE.BoxGeometry(0.18, 9.2, 0.18);
[-1, 1].forEach((dir) => {
  const tube = new THREE.Mesh(sideTubeGeo, dir < 0 ? neonPinkMat : neonCyanMat);
  tube.position.set(dir * (TABLE_HALF_W + 0.82), 4.7, -3.25);
  bgDecorGroup.add(tube);

  const frontLegTube = new THREE.Mesh(new THREE.BoxGeometry(0.16, 5.0, 0.16), neonGoldMat);
  frontLegTube.position.set(dir * (TABLE_HALF_W + 0.32), -3.5, FRONT_EDGE_Z + 0.25);
  bgDecorGroup.add(frontLegTube);
});

// (C) サイバーアーケード床面グリッド（単一Plane＋リピートテクスチャで1ドローコール）
function createFloorGridTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#060914';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(0, 212, 255, 0.26)';
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, 256, 256);

  ctx.strokeStyle = 'rgba(168, 85, 247, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  return tex;
}

const arcadeFloorMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(120, 120),
  new THREE.MeshBasicMaterial({ map: createFloorGridTexture() })
);
arcadeFloorMesh.rotation.x = -Math.PI / 2;
arcadeFloorMesh.position.set(0, -6.0, -4.0);
bgDecorGroup.add(arcadeFloorMesh);

const bgExtraDecorMeshes = [];

// 床面上の大型ネオンサークル（筐体を囲むステージリング）
const floorRing1 = new THREE.Mesh(
  new THREE.RingGeometry(10.5, 10.9, 48),
  new THREE.MeshBasicMaterial({ color: 0x00f2fe, side: THREE.DoubleSide, transparent: true, opacity: 0.45 })
);
floorRing1.rotation.x = -Math.PI / 2;
floorRing1.position.set(0, -5.95, 0.2);
bgDecorGroup.add(floorRing1);
bgExtraDecorMeshes.push(floorRing1);

const floorRing2 = new THREE.Mesh(
  new THREE.RingGeometry(14.2, 14.5, 48),
  new THREE.MeshBasicMaterial({ color: 0xff007f, side: THREE.DoubleSide, transparent: true, opacity: 0.35 })
);
floorRing2.rotation.x = -Math.PI / 2;
floorRing2.position.set(0, -5.95, 0.2);
bgDecorGroup.add(floorRing2);
bgExtraDecorMeshes.push(floorRing2);

// (D) 背景のサイバーネオンアーチ回廊 ＆ サイドレーザーピラー
const archPillarGeo = new THREE.BoxGeometry(0.55, 22.0, 0.55);
const archStripGeo = new THREE.BoxGeometry(0.18, 21.5, 0.62);
const archTopGeo = new THREE.BoxGeometry(28.0, 0.45, 0.45);

const bgArchMats = [
  new THREE.MeshBasicMaterial({ color: 0x00f2fe }),
  new THREE.MeshBasicMaterial({ color: 0xff2a85 }),
  new THREE.MeshBasicMaterial({ color: 0xa855f7 }),
  new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
];

[-9.5, -16.5, -24.0, -32.0].forEach((zPos, idx) => {
  const widthX = 13.5 + idx * 2.2;
  const glowMat = bgArchMats[idx % bgArchMats.length];

  [-1, 1].forEach((dir) => {
    const px = dir * widthX;
    const pillar = new THREE.Mesh(archPillarGeo, darkFrameMat);
    pillar.position.set(px, 4.8, zPos);
    bgDecorGroup.add(pillar);

    const strip = new THREE.Mesh(archStripGeo, glowMat);
    strip.position.set(px - dir * 0.22, 4.8, zPos);
    bgDecorGroup.add(strip);

    if (idx >= 2) {
      bgExtraDecorMeshes.push(pillar, strip);
    }
  });

  const topBeam = new THREE.Mesh(archTopGeo, glowMat);
  topBeam.scale.x = (widthX * 2 + 0.6) / 28.0;
  topBeam.position.set(0, 15.6 + idx * 0.6, zPos);
  bgDecorGroup.add(topBeam);
  if (idx >= 2) {
    bgExtraDecorMeshes.push(topBeam);
  }
});

// (E) 背面ホログラム・ジャックポットエンブレム（ゆっくり回転する多중ネオンリング）
const bgHoloGroup = new THREE.Group();
bgHoloGroup.position.set(0, 7.2, -13.5);
bgDecorGroup.add(bgHoloGroup);

const holoOuterRing = new THREE.Mesh(
  new THREE.TorusGeometry(8.2, 0.09, 8, 48),
  new THREE.MeshBasicMaterial({ color: 0x00f2fe, transparent: true, opacity: 0.55 })
);
bgHoloGroup.add(holoOuterRing);

const holoInnerRing = new THREE.Mesh(
  new THREE.TorusGeometry(6.4, 0.08, 8, 6), // 六角形ホログラムリング
  new THREE.MeshBasicMaterial({ color: 0xff2a85, transparent: true, opacity: 0.6 })
);
bgHoloGroup.add(holoInnerRing);

const holoCoreRing = new THREE.Mesh(
  new THREE.TorusGeometry(4.8, 0.07, 8, 8), // 八角形ゴールドリング
  new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.5 })
);
bgHoloGroup.add(holoCoreRing);

// (F) 背景スターダスト・ネオンパーティクル (単一 THREE.Points で1ドローコール・超軽量)
function createSparkleSprite() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.7)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

const BG_PARTICLE_COUNT = 160;
const bgParticlePositions = new Float32Array(BG_PARTICLE_COUNT * 3);
const bgParticleColors = new Float32Array(BG_PARTICLE_COUNT * 3);
const paletteColors = [
  new THREE.Color(0x00f2fe),
  new THREE.Color(0xff2a85),
  new THREE.Color(0xfde047),
  new THREE.Color(0xa855f7),
  new THREE.Color(0x34d399)
];

for (let i = 0; i < BG_PARTICLE_COUNT; i++) {
  // 盤面の手前視界を邪魔しないよう、筐体周囲（|X| > 8.5）または背面（Z < -6.5）に配置
  let px = (Math.random() - 0.5) * 56;
  let py = -3.5 + Math.random() * 24;
  let pz = -34 + Math.random() * 42;
  if (Math.abs(px) < 9.0 && pz > -6.5) {
    px = (px >= 0 ? 1 : -1) * (9.5 + Math.random() * 16);
  }
  bgParticlePositions[i * 3] = px;
  bgParticlePositions[i * 3 + 1] = py;
  bgParticlePositions[i * 3 + 2] = pz;

  const col = paletteColors[i % paletteColors.length];
  bgParticleColors[i * 3] = col.r;
  bgParticleColors[i * 3 + 1] = col.g;
  bgParticleColors[i * 3 + 2] = col.b;
}

const bgParticleGeo = new THREE.BufferGeometry();
bgParticleGeo.setAttribute('position', new THREE.BufferAttribute(bgParticlePositions, 3));
bgParticleGeo.setAttribute('color', new THREE.BufferAttribute(bgParticleColors, 3));

const bgParticleMat = new THREE.PointsMaterial({
  size: 0.65,
  map: createSparkleSprite(),
  vertexColors: true,
  transparent: true,
  opacity: 0.78,
  depthWrite: false,
  blending: THREE.AdditiveBlending
});
const bgParticles = new THREE.Points(bgParticleGeo, bgParticleMat);
bgDecorGroup.add(bgParticles);

// ============================================================================
// 7. 動的オブジェクト管理 (薄型リアルメダル形状・刻印テクスチャ・重厚物理)
// ============================================================================
const activeObjects = []; // { mesh, body, type, value, tierIdx, radius, halfH, chackerChecked, stuckTimer }

// 本物のメダルらしい重厚プロポーション (直径 1.10 に対して厚み 0.115)
const COIN_RADIUS = 0.55;
const COIN_HEIGHT = 0.115;
const ORB_RADIUS = 0.62;

// メダル表面の刻印バンプ/模様テクスチャをプロシージャル生成
function createMedalFaceTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // ベース
  ctx.fillStyle = '#b8b8c2';
  ctx.fillRect(0, 0, 256, 256);

  // 内側凹みフィールド（浮き彫りの星やドットがくっきり際立つように一段暗くする）
  ctx.fillStyle = '#82828e';
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.fill();

  // 外周リムリング
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.arc(128, 128, 112, 0, Math.PI * 2);
  ctx.stroke();

  // 内周溝リング
  ctx.strokeStyle = '#3f3f46';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();

  // ドット装飾（陰影縁取り付き）
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const dx = 128 + Math.cos(a) * 82;
    const dy = 128 + Math.sin(a) * 82;
    ctx.fillStyle = '#3f3f46';
    ctx.beginPath();
    ctx.arc(dx, dy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(dx, dy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // 中央スター刻印（陰影縁取り＋ハイライトで高ティアでもくっきり視認可能に）
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 50 : 23;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const x = 128 + Math.cos(a) * r;
    const y = 128 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.strokeStyle = '#3f3f46';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = isLightweightMode ? 1 : 4;
  return tex;
}

const medalFaceTex = createMedalFaceTexture();

// エメラルド（エメラルドカット・宝石バー形状）のファセットジオメトリを生成
function createGemIngotGeometry() {
  const geo = new THREE.BufferGeometry();

  // 物理バウンディング (1.40 x 0.36 x 0.88) に完全一致する3段エメラルドカット構造
  const xB = 0.62, zB = 0.36, cB = 0.14, yB = -0.18; // 底面（パビリオンベース）
  const xG = 0.70, zG = 0.44, cG = 0.17, yG = 0.02;  // 中央リム（ガードル・最大幅）
  const xT = 0.50, zT = 0.27, cT = 0.12, yT = 0.18;  // 天面（テーブル・クラウン）

  function makeOctagonRing(hx, hz, chamfer, y) {
    return [
      [hx, y, hz - chamfer],
      [hx - chamfer, y, hz],
      [-hx + chamfer, y, hz],
      [-hx, y, hz - chamfer],
      [-hx, y, -hz + chamfer],
      [-hx + chamfer, y, -hz],
      [hx - chamfer, y, -hz],
      [hx, y, -hz + chamfer]
    ];
  }

  const ringB = makeOctagonRing(xB, zB, cB, yB);
  const ringG = makeOctagonRing(xG, zG, cG, yG);
  const ringT = makeOctagonRing(xT, zT, cT, yT);
  const topCenter = [0, yT, 0];
  const botCenter = [0, yB, 0];

  const positions = [];
  function addTri(a, b, c) {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  }

  for (let i = 0; i < 8; i++) {
    const next = (i + 1) % 8;

    // 1) 上面テーブル（8分割ファセット）
    addTri(topCenter, ringT[i], ringT[next]);

    // 2) クラウン斜面（ガードル〜テーブル間のステップカット＆スターファセット）
    const midCrown = [
      (ringG[i][0] + ringG[next][0] + ringT[i][0] + ringT[next][0]) * 0.25,
      (yG + yT) * 0.5 + 0.012,
      (ringG[i][2] + ringG[next][2] + ringT[i][2] + ringT[next][2]) * 0.25
    ];
    addTri(ringG[i], ringG[next], midCrown);
    addTri(ringG[next], ringT[next], midCrown);
    addTri(ringT[next], ringT[i], midCrown);
    addTri(ringT[i], ringG[i], midCrown);

    // 3) パビリオン下部斜面（底面〜ガードル間のステップカット）
    addTri(ringB[i], ringB[next], ringG[next]);
    addTri(ringB[i], ringG[next], ringG[i]);

    // 4) 底面
    addTri(botCenter, ringB[next], ringB[i]);
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

// 共有ジオメトリ・マテリアルキャッシュ (薄型メダル + 軽量モード用低負荷版)
function createLowCoinGeometry() {
  const geo = new THREE.CylinderGeometry(COIN_RADIUS, COIN_RADIUS, COIN_HEIGHT, 14);
  const posAttr = geo.getAttribute('position');
  const vertCount = posAttr.count;
  const colors = new Float32Array(vertCount * 3);
  colors.fill(1.0);
  const idxAttr = geo.getIndex();
  if (idxAttr && geo.groups.length > 0) {
    // 側面グループのみ暗くして1ドローコールでもメダルの縁をくっきり見せる
    const rimGroup = geo.groups[0];
    const end = rimGroup.start + rimGroup.count;
    for (let i = rimGroup.start; i < end; i++) {
      const vIdx = idxAttr.getX(i);
      colors[vIdx * 3] = 0.56;
      colors[vIdx * 3 + 1] = 0.56;
      colors[vIdx * 3 + 2] = 0.56;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.clearGroups();
  return geo;
}

const coinGeoNormal = new THREE.CylinderGeometry(COIN_RADIUS, COIN_RADIUS, COIN_HEIGHT, 28);
const coinGeoLow = createLowCoinGeometry();
const orbGeo = new THREE.SphereGeometry(ORB_RADIUS, 24, 24);
const orbGeoLow = new THREE.SphereGeometry(ORB_RADIUS, 14, 10);
const ingotGeo = createGemIngotGeometry();
const ingotEdgesGeo = new THREE.EdgesGeometry(ingotGeo, 12);

// 側面(ギザエッジ)と表裏面でコントラストを付けて薄いメダルでも重なりがくっきり見えるようにする
const tierMaterials = COIN_TIERS.map((t) => {
  const faceMat = new THREE.MeshStandardMaterial({
    color: t.color,
    emissive: t.emissive,
    emissiveMap: medalFaceTex,
    metalness: t.metalness,
    roughness: t.roughness,
    map: medalFaceTex,
    bumpMap: medalFaceTex,
    bumpScale: 0.035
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

// 軽量モード用：1ドローコール＆バンプなし・簡易Phongシェーダ
const tierMaterialsLow = COIN_TIERS.map((t) => new THREE.MeshPhongMaterial({
  color: t.color,
  emissive: t.emissive,
  emissiveMap: medalFaceTex,
  emissiveIntensity: 0.85,
  map: medalFaceTex,
  shininess: 36,
  specular: 0x777777,
  vertexColors: true
}));

function getCoinMaterial(tierIdx) {
  return isLightweightMode ? tierMaterialsLow[tierIdx] : tierMaterials[tierIdx];
}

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

const orbMaterialLow = new THREE.MeshPhongMaterial({
  color: 0xff4da6,
  map: orbTex,
  emissive: 0xd946ef,
  emissiveMap: orbTex,
  emissiveIntensity: 0.6,
  shininess: 60,
  specular: 0xf9a8d4
});

const ingotMaterial = new THREE.MeshPhysicalMaterial({
  color: 0x10b981,
  emissive: 0x047857,
  emissiveIntensity: 0.55,
  metalness: 0.16,
  roughness: 0.04,
  clearcoat: 1.0,
  clearcoatRoughness: 0.02,
  reflectivity: 1.0,
  flatShading: true
});

const ingotMaterialLow = new THREE.MeshPhongMaterial({
  color: 0x10b981,
  emissive: 0x047857,
  emissiveIntensity: 0.65,
  shininess: 85,
  specular: 0xa7f3d0,
  flatShading: true
});

const ingotEdgeMaterial = new THREE.LineBasicMaterial({
  color: 0xa7f3d0,
  transparent: true,
  opacity: 0.88
});

function createLowCabinetPhongMat(stdMat, shininess = 26) {
  return new THREE.MeshPhongMaterial({
    color: stdMat.color,
    emissive: stdMat.emissive,
    emissiveIntensity: stdMat.emissiveIntensity,
    shininess,
    specular: 0x334155
  });
}

const pinGlassMatLow = new THREE.MeshBasicMaterial({
  color: 0xe0f2fe,
  transparent: true,
  opacity: 0.12,
  depthWrite: false
});
const bedMatLow = createLowCabinetPhongMat(bedMat, 22);
const frontLipMatLow = createLowCabinetPhongMat(frontLipMat, 32);
const pusherMatLow = createLowCabinetPhongMat(pusherMat, 36);
const scraperWallMatLow = createLowCabinetPhongMat(scraperWallMat, 20);
const backSideMatLow = createLowCabinetPhongMat(backSideMat, 20);
const backBoardMatLow = createLowCabinetPhongMat(backBoardMat, 18);

const objectPools = {
  coin: [],
  orb: [],
  ingot: []
};

const sharedCoinShape = new CANNON.Sphere(COIN_RADIUS * 0.5);
const sharedOrbShape = new CANNON.Sphere(ORB_RADIUS);
const sharedIngotShape = new CANNON.Box(new CANNON.Vec3(0.70, 0.18, 0.44));

function applyPerformanceModeToObject(obj) {
  const { mesh, type, tierIdx } = obj;
  if (type === 'orb') {
    mesh.geometry = isLightweightMode ? orbGeoLow : orbGeo;
    mesh.material = isLightweightMode ? orbMaterialLow : orbMaterial;
  } else if (type === 'ingot') {
    mesh.material = isLightweightMode ? ingotMaterialLow : ingotMaterial;
    if (obj.edgeLines) {
      obj.edgeLines.visible = !isLightweightMode;
    }
  } else {
    mesh.geometry = isLightweightMode ? coinGeoLow : coinGeoNormal;
    mesh.material = getCoinMaterial(tierIdx);
  }
  mesh.castShadow = !isLightweightMode;
  mesh.receiveShadow = !isLightweightMode && type !== 'coin';
}

function createDynamicObject(type, tierIdx) {
  let mesh;
  let body;
  let radius = COIN_RADIUS;
  let halfH = COIN_HEIGHT / 2;
  let edgeLines = null;

  if (type === 'orb') {
    radius = ORB_RADIUS;
    halfH = ORB_RADIUS;
    mesh = new THREE.Mesh(isLightweightMode ? orbGeoLow : orbGeo, isLightweightMode ? orbMaterialLow : orbMaterial);
    body = new CANNON.Body({
      mass: 3.0,
      material: matCoin,
      shape: sharedOrbShape,
      linearDamping: 0.02,
      angularDamping: 0.25,
      collisionFilterGroup: 2,
      collisionFilterMask: 0
    });
  } else if (type === 'ingot') {
    radius = 0.66;
    halfH = 0.18;
    mesh = new THREE.Mesh(ingotGeo, isLightweightMode ? ingotMaterialLow : ingotMaterial);
    edgeLines = new THREE.LineSegments(ingotEdgesGeo, ingotEdgeMaterial);
    edgeLines.visible = !isLightweightMode;
    mesh.add(edgeLines);
    body = new CANNON.Body({
      mass: 4.5,
      material: matCoin,
      shape: sharedIngotShape,
      linearDamping: 0.015,
      angularDamping: 0.35,
      collisionFilterGroup: 2,
      collisionFilterMask: 0
    });
  } else {
    mesh = new THREE.Mesh(isLightweightMode ? coinGeoLow : coinGeoNormal, getCoinMaterial(tierIdx));
    body = new CANNON.Body({
      mass: 1.0,
      material: matCoin,
      shape: sharedCoinShape,
      linearDamping: 0.015,
      angularDamping: 0.4,
      collisionFilterGroup: 2,
      collisionFilterMask: 0
    });
  }

  mesh.castShadow = !isLightweightMode;
  mesh.receiveShadow = !isLightweightMode && type !== 'coin';

  return {
    mesh,
    edgeLines,
    body,
    type,
    value: 1,
    tierIdx,
    radius,
    halfH,
    inPinboard: false,
    inHoleDrop: false,
    inTower: false,
    towerInitY: 0,
    towerBaseLayer: false,
    towerGradX: 0,
    towerGradZ: 0,
    collapseCascadeTimer: 0,
    collapseRelX: 0,
    collapseRelY: 0,
    collapseRelZ: 0,
    collapseReleaseAngle: 0,
    collapseHeightNorm: 0,
    yaw: 0,
    cosYaw: 1,
    sinYaw: 0,
    pinSpin: 0,
    didBounce: false,
    edgeDropping: false,
    fallPitch: 0,
    fallPitchVel: 0,
    gradX: 0,
    gradZ: 0,
    normScale: 1,
    stackLoad: 0,
    frontResist: 1.0,
    supportCoins: [],
    slidingOnSlope: false,
    slideMomentumTimer: 0,
    orbSlopeGradX: 0,
    orbSlopeGradZ: 0,
    grounded: false,
    pushed: false,
    directPusher: false,
    prevX: 0,
    prevZ: 0,
    stepDx: 0,
    stepDz: 0,
    chackerChecked: false,
    enteredChackerTop: false,
    chackerPassed: false,
    stuckTimer: 0,
    spawnTime: 0
  };
}

// スポーン位置が既存オブジェクトと重ならないように微調整するヘルパー
const spawnPosTemp = { x: 0, y: 0, z: 0 };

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
          tz = Math.max(-2.3, Math.min(FRONT_EDGE_Z - 0.2, op.z + uz * (minR * 1.08)));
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
  spawnPosTemp.x = tx;
  spawnPosTemp.y = ty;
  spawnPosTemp.z = tz;
  return spawnPosTemp;
}

function spawnCoin({
  x = 0,
  y = 8.2,
  z = -2.95,
  vx = 0,
  vy = 0,
  vz = 0,
  type = 'coin', // 'coin' | 'orb' | 'ingot'
  standUp = false,
  customValue = null,
  exactPos = false,
  inTower = false,
  towerGradX = 0,
  towerGradZ = 0,
  towerInitY = null,
  towerBaseLayer = false,
  initGradX = null,
  initGradZ = null,
  slideMomentumTimer = 0
} = {}) {
  const tierIdx = getTierIndex();
  const baseVal = getBaseCoinValue();
  const pool = objectPools[type];
  const obj = pool && pool.length > 0 ? pool.pop() : createDynamicObject(type, tierIdx);

  if (type === 'orb') {
    obj.value = customValue ?? baseVal * 25;
  } else if (type === 'ingot') {
    obj.value = customValue ?? baseVal * 50;
  } else {
    // 投入するコインと獲得したコインの価値は常に等価 (1枚 = getBaseCoinValue()、高層タワーボーナス時はcustomValue反映)
    obj.value = customValue ?? baseVal;
    const expectedMat = getCoinMaterial(tierIdx);
    if (obj.tierIdx !== tierIdx || obj.mesh.material !== expectedMat) {
      obj.tierIdx = tierIdx;
      obj.mesh.material = expectedMat;
    }
  }

  const { mesh, body, radius, halfH } = obj;
  const enterPinboard = Boolean(standUp && type === 'coin');

  let sx = x;
  let sy = y;
  let sz = z;
  if (!exactPos) {
    const safePos = findNonOverlappingSpawnPos(x, y, z, radius, halfH, enterPinboard);
    sx = safePos.x;
    sy = safePos.y;
    sz = safePos.z;
  }

  body.position.set(sx, sy, sz);
  body.previousPosition.set(sx, sy, sz);
  body.interpolatedPosition.set(sx, sy, sz);
  body.angularVelocity.set(0, 0, 0);
  body.force.set(0, 0, 0);
  body.torque.set(0, 0, 0);

  const initYaw = Math.random() * Math.PI * 2;
  if (enterPinboard) {
    // ピンボード（XY平面）に必ず100%平行な向きでスポーン (q = qPitch(X, +90°) * qYaw(Y, initYaw))
    tempQuatYaw.setFromAxisAngle(UP_AXIS, initYaw);
    tempQuatTilt.setFromAxisAngle(X_AXIS, Math.PI / 2);
    tempQuat.multiplyQuaternions(tempQuatTilt, tempQuatYaw);
    body.quaternion.set(tempQuat.x, tempQuat.y, tempQuat.z, tempQuat.w);
    body.velocity.set((Math.random() - 0.5) * 0.85, -3.5, 0);
  } else {
    // 水平にスポーン（初速指定があれば反映）
    body.quaternion.setFromEuler(0, initYaw, 0);
    body.velocity.set(vx, vy, vz);
  }

  const startGradX = initGradX !== null ? initGradX : towerGradX;
  const startGradZ = initGradZ !== null ? initGradZ : towerGradZ;

  obj.inPinboard = enterPinboard;
  obj.inHoleDrop = false;
  obj.inTower = Boolean(inTower);
  obj.towerInitY = towerInitY ?? sy;
  obj.towerBaseLayer = Boolean(towerBaseLayer);
  obj.towerGradX = towerGradX;
  obj.towerGradZ = towerGradZ;
  obj.collapseCascadeTimer = 0;
  obj.collapseRelX = 0;
  obj.collapseRelY = 0;
  obj.collapseRelZ = 0;
  obj.collapseReleaseAngle = 0;
  obj.collapseHeightNorm = 0;
  obj.yaw = initYaw;
  obj.cosYaw = Math.cos(initYaw);
  obj.sinYaw = Math.sin(initYaw);
  obj.pinSpin = enterPinboard ? (Math.random() - 0.5) * 3.5 : 0;
  obj.didBounce = false;
  obj.edgeDropping = false;
  obj.fallPitch = 0;
  obj.fallPitchVel = 0;
  obj.gradX = startGradX;
  obj.gradZ = startGradZ;
  obj.normScale = 1;
  obj.stackLoad = 0;
  obj.frontResist = 1.0;
  obj.supportCoins.length = 0;
  obj.slidingOnSlope = false;
  obj.slideMomentumTimer = slideMomentumTimer;
  obj.orbSlopeGradX = 0;
  obj.orbSlopeGradZ = 0;
  obj.grounded = Boolean(exactPos);
  obj.pushed = false;
  obj.directPusher = false;
  obj.prevX = sx;
  obj.prevZ = sz;
  obj.stepDx = 0;
  obj.stepDz = 0;
  obj.chackerChecked = false;
  obj.enteredChackerTop = false;
  obj.chackerPassed = false;
  obj.stuckTimer = 0;
  obj.spawnTime = performance.now();

  if ((inTower || initGradX !== null || initGradZ !== null) && (type === 'coin' || type === 'ingot')) {
    applyDeckCoinOrientation(obj, startGradX, startGradZ);
  }

  mesh.visible = !(inTower && sy < BED_TOP_Y - 0.06);
  mesh.position.copy(body.position);
  mesh.quaternion.copy(body.quaternion);
  scene.add(mesh);
  world.addBody(body);

  activeObjects.push(obj);
  return obj;
}

function removeObjectAt(idx) {
  const obj = activeObjects[idx];
  if (!obj) return;
  scene.remove(obj.mesh);
  world.removeBody(obj.body);
  obj.supportCoins.length = 0;
  activeObjects.splice(idx, 1);
  if (objectPools[obj.type]) {
    objectPools[obj.type].push(obj);
  }
}

function clearActiveObjects() {
  while (activeObjects.length > 0) {
    removeObjectAt(activeObjects.length - 1);
  }
  towerSweep.phase = 'IDLE';
  towerSweep.queue = [];
  towerHoleGroup.visible = false;
  resetTowerCollapse();
}

// 初期フィールドのコイン整列配置 (本物のメダルゲームのように薄く重厚に敷き詰める)
function seedInitialTable() {
  // 下段フィールド 1層目（コイン直径 1.10 に対して十分な間隔を空けて初期干渉を防止）
  for (let z = 1.40; z <= FRONT_EDGE_Z - 0.40; z += 1.15) {
    for (let x = -5.4; x <= 5.4; x += 1.16) {
      const jx = x + (Math.random() - 0.5) * 0.03;
      const jz = z + (Math.random() - 0.5) * 0.03;
      const bedY = getLowerBedHeightAt(jz);
      spawnCoin({ x: jx, y: bedY + COIN_HEIGHT / 2, z: jz, type: 'coin', exactPos: true });
    }
  }
  // 下段フィールド 2層目（うろこ状に少し重なったメダル層）
  for (let z = 1.85; z <= FRONT_EDGE_Z - 0.80; z += 1.25) {
    for (let x = -4.6; x <= 4.6; x += 1.35) {
      const jx = x + (Math.random() - 0.5) * 0.03;
      const bedY = getLowerBedHeightAt(z);
      spawnCoin({ x: jx, y: bedY + COIN_HEIGHT * 1.5, z, type: 'coin', exactPos: true });
    }
  }
  // 上段プッシャーの上 1層目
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
  // 上段プッシャーの上 2層目（うろこ状に重なったメダル層）
  for (let z = -1.90; z <= -0.75; z += 1.15) {
    for (let x = -4.2; x <= 4.2; x += 1.35) {
      const jx = x + (Math.random() - 0.5) * 0.03;
      const jz = z + (Math.random() - 0.5) * 0.03;
      spawnCoin({
        x: jx,
        y: PUSHER_TOP_Y + COIN_HEIGHT * 1.5,
        z: jz,
        type: 'coin',
        exactPos: true
      });
    }
  }
  // 中央にオーブ配置
  spawnCoin({ x: 0, y: BED_TOP_Y + COIN_HEIGHT * 2 + ORB_RADIUS, z: 3.6, type: 'orb', exactPos: true });
}

// ============================================================================
// コインタワー出現シーケンス管理:
// 1. OPEN_HOLE: タワー出現場所に円形の穴（ハッチ）が開き、その場所にあるコインだけが穴へ落下して消える（周囲のコインは落ちない）
// 2. RISE_TOWER: 空いた穴からコインタワーがせり出して出現し、ハッチが閉じる
// ============================================================================
const TOWER_SPIRAL_RADIUS = 0.95;
const TOWER_OUTER_RADIUS = TOWER_SPIRAL_RADIUS + COIN_RADIUS; // 1.50
const TOWER_HOLE_RADIUS = TOWER_OUTER_RADIUS + 0.14; // 1.64

// タワー出現場所に開く円形ハッチ（穴）の3Dメッシュ
const towerHoleGroup = new THREE.Group();
const holePitGeo = new THREE.CylinderGeometry(TOWER_HOLE_RADIUS, TOWER_HOLE_RADIUS, 0.03, 40);
const holePitMat = new THREE.MeshBasicMaterial({ color: 0x02040a });
const holePitMesh = new THREE.Mesh(holePitGeo, holePitMat);
holePitMesh.position.y = BED_TOP_Y + 0.006;
towerHoleGroup.add(holePitMesh);

const holeRimGeo = new THREE.RingGeometry(TOWER_HOLE_RADIUS - 0.05, TOWER_HOLE_RADIUS + 0.12, 40);
holeRimGeo.rotateX(-Math.PI / 2);
const holeRimMat = new THREE.MeshStandardMaterial({
  color: 0x38bdf8,
  emissive: 0x00d4ff,
  emissiveIntensity: 1.2,
  side: THREE.DoubleSide
});
const holeRimMesh = new THREE.Mesh(holeRimGeo, holeRimMat);
holeRimMesh.position.y = BED_TOP_Y + 0.024;
towerHoleGroup.add(holeRimMesh);

towerHoleGroup.visible = false;
scene.add(towerHoleGroup);

const towerSweep = {
  phase: 'IDLE', // 'IDLE' | 'OPEN_HOLE' | 'RISE_TOWER'
  timer: 0,
  targetX: 0,
  targetZ: 2.8,
  turns: TOWER_BASE_TURNS,
  valueMult: 1,
  initialLiftOffset: -1.90,
  riseDuration: 0.50,
  holeScale: 0,
  liftOffset: 0,
  queue: [] // [{ x, z, turns, valueMult }]
};

// バベル式メダルタワーの一斉倒壊・雪崩崩落ステート
const towerCollapse = {
  active: false,
  isTallTower: false,
  pivotX: 0,
  pivotY: BED_TOP_Y,
  pivotZ: FRONT_EDGE_Z,
  angle: 0,
  angVel: 0,
  dirX: 0,
  dirZ: 1,
  preLean: 0,
  elapsed: 0
};
const towerCoinsBuffer = [];
const tempCollapseAxis = new THREE.Vector3(1, 0, 0);

function resetTowerCollapse() {
  towerCollapse.active = false;
  towerCollapse.isTallTower = false;
  towerCollapse.angle = 0;
  towerCollapse.angVel = 0;
  towerCollapse.dirX = 0;
  towerCollapse.dirZ = 1;
  towerCollapse.preLean = 0;
  towerCollapse.elapsed = 0;
}

function startNextTowerHole() {
  const next = towerSweep.queue.shift();
  if (!next) {
    towerSweep.phase = 'IDLE';
    towerHoleGroup.visible = false;
    return;
  }
  towerSweep.targetX = next.x;
  towerSweep.targetZ = next.z;
  towerSweep.turns = next.turns || TOWER_BASE_TURNS;
  towerSweep.valueMult = next.valueMult || 1;
  towerSweep.phase = 'OPEN_HOLE';
  towerSweep.timer = 0.55;
  towerSweep.holeScale = 0.08;
  towerSweep.liftOffset = 0;

  towerHoleGroup.position.set(next.x, 0, next.z);
  towerHoleGroup.scale.set(0.08, 1, 0.08);
  towerHoleGroup.visible = true;

  // タワー出現場所にある下段オブジェクトに穴落下フラグを付与（周囲のコインはそのまま残す）
  for (let i = 0; i < activeObjects.length; i++) {
    const o = activeObjects[i];
    if (o.inPinboard || o.body.position.y >= PUSHER_TOP_Y - 0.05) continue;
    const dist = Math.hypot(o.body.position.x - next.x, o.body.position.z - next.z);
    if (dist < TOWER_HOLE_RADIUS + o.radius * 0.85) {
      o.inHoleDrop = true;
      o.inTower = false;
      o.grounded = false;
    } else if (o.inTower && dist < TOWER_OUTER_RADIUS * 2.1) {
      o.inTower = false;
    }
  }

  sfx.towerHatchOpen();
  slotStatusEl.textContent = `🕳️ ${towerSweep.turns}段タワー出現ハッチ開放中...`;
  createFloatingPopup(`🕳️ ${towerSweep.turns}段タワーハッチ開放!!`, window.innerWidth * 0.5, window.innerHeight * 0.42, '#38bdf8');
}

function spawnCoinTower(centerX = 0, centerZ = 2.8, turns = TOWER_BASE_TURNS, valueMult = 1) {
  // 同時に2つ以上のタワーが出現しないよう、キューは常に単一タワーのみ保持する
  const clampedX = Math.max(-1.8, Math.min(1.8, centerX));
  towerSweep.queue = [{ x: clampedX, z: centerZ, turns, valueMult }];

  if (towerSweep.phase === 'IDLE') {
    startNextTowerHole();
  }
}

// 空いた穴の位置からコインタワーをテーブル面(BED_TOP_Y)に建設する関数
// （中央に明確な空洞を持つ中空円筒構造：円周(半径0.95)に沿ってメダルをうろこ状に重ねながら螺旋状に巻き上げるバベルタワー）
function buildTowerStructure(centerX = 0, centerZ = 2.8, initialLiftOffset = 0, turns = TOWER_BASE_TURNS, valueMult = 1) {
  resetTowerCollapse();
  const coinsPerTurn = 9; // 1周あたり9枚のメダルが円周上で重なり合いながら1段分上昇
  const spiralRadius = TOWER_SPIRAL_RADIUS; // メダル半径(0.55)より大きい円周半径にすることで、中央に直径約0.80の明確な空洞を設ける
  const totalCoins = turns * coinsPerTurn;
  const customValue = valueMult > 1 ? getBaseCoinValue() * valueMult : null;

  for (let idx = 0; idx < totalCoins; idx++) {
    const turnProgress = idx / coinsPerTurn;
    const restY = BED_TOP_Y + COIN_HEIGHT / 2 + turnProgress * COIN_HEIGHT;
    const spawnY = restY + initialLiftOffset;
    // 1周ごとにわずかに位相をずらすことで、バベル実機特有の「螺旋の筋（らせん模様）」が側面に浮かび上がる
    const angle = turnProgress * Math.PI * 2 + Math.floor(turnProgress) * 0.16;

    // 螺旋の進行方向（円周接線方向）に沿って1枚前のメダルにわずかに乗り上げるうろこ傾斜を付与
    const tx = -Math.sin(angle);
    const tz = Math.cos(angle);
    const towerGradX = tx * 0.11;
    const towerGradZ = tz * 0.11;

    spawnCoin({
      x: centerX + Math.cos(angle) * spiralRadius,
      y: spawnY,
      z: centerZ + Math.sin(angle) * spiralRadius,
      type: 'coin',
      customValue,
      exactPos: true,
      inTower: true,
      towerInitY: restY,
      towerBaseLayer: idx < coinsPerTurn,
      towerGradX,
      towerGradZ
    });
  }
}

// ============================================================================
// 8. 3D → 2D スクリーンポップアップ演出 & 獲得レート計測
// ============================================================================
const popupContainer = document.getElementById('popup-container');
const recentEarnings = []; // { time, amount }

function recordMoneyEarning(amount, addToJackpot = true) {
  state.money += amount;
  if (addToJackpot) {
    // ジャックポットプールにも一部蓄積！
    const jpBoost = 1 + state.vipUpgrades.jackpotBoost * 0.5;
    state.jackpotPool += amount * 0.15 * jpBoost;
  }
  recentEarnings.push({ time: performance.now(), amount });
  if (state.coins < 1 && state.money >= getCoinBuyCost()) {
    tryBuyCoins(true);
  }
}

function recordCoinAcquisition(coinCount = 1) {
  const coinVal = getBaseCoinValue();
  const moneyGain = coinVal * coinCount;
  state.lifetimeCoins += coinCount;
  recordMoneyEarning(moneyGain, true);
  return moneyGain;
}

function getCurrentCPS() {
  const now = performance.now();
  while (recentEarnings.length > 0 && now - recentEarnings[0].time > 3000) {
    recentEarnings.shift();
  }
  let sum = 0;
  for (let i = 0; i < recentEarnings.length; i++) {
    sum += recentEarnings[i].amount;
  }
  return sum / 3;
}

const tempProjVec = new THREE.Vector3();

function projectToScreen(vec3) {
  tempProjVec.copy(vec3).project(camera);
  return {
    x: (tempProjVec.x * 0.5 + 0.5) * window.innerWidth,
    y: (-tempProjVec.y * 0.5 + 0.5) * window.innerHeight
  };
}

const MAX_LIGHTWEIGHT_POPUPS = 8;

function createFloatingPopup(text, x, y, color = '#ffd700') {
  if (isLightweightMode) {
    while (popupContainer.childElementCount >= MAX_LIGHTWEIGHT_POPUPS && popupContainer.firstElementChild) {
      popupContainer.firstElementChild.remove();
    }
  }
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

const REEL_SPIN_POOL = ['7', '🔮', '🏰', '🪙', '💎'];
const reelEls = [
  document.getElementById('reel-0'),
  document.getElementById('reel-1'),
  document.getElementById('reel-2')
];
const slotStockEl = document.getElementById('slot-stock');
const slotMaxStockEl = document.getElementById('slot-max-stock');
const slotStatusEl = document.getElementById('slot-status');
const slotProbEls = {
  fever: document.getElementById('slot-prob-fever'),
  orb: document.getElementById('slot-prob-orb'),
  tow: document.getElementById('slot-prob-tow'),
  ing: document.getElementById('slot-prob-ing'),
  shower: document.getElementById('slot-prob-shower')
};

function getSlotProbabilities() {
  const orbBonus = ((state.upgrades.orbChance || 1) - 1) * 0.01;
  const feverCutoff = 0.05;
  const orbCutoff = Math.min(0.72, 0.13 + orbBonus);
  const towCutoff = Math.min(0.72, Math.max(orbCutoff, 0.25 + orbBonus * 0.5));
  const ingCutoff = Math.min(0.72, Math.max(towCutoff, 0.36 + orbBonus));
  const showerCutoff = Math.min(0.72, Math.max(ingCutoff, 0.52 + orbBonus));
  const smallCutoff = 0.72;
  return {
    cutoffs: {
      fever: feverCutoff,
      orb: orbCutoff,
      tow: towCutoff,
      ing: ingCutoff,
      shower: showerCutoff,
      small: smallCutoff
    },
    probs: {
      fever: feverCutoff,
      orb: orbCutoff - feverCutoff,
      tow: towCutoff - orbCutoff,
      ing: ingCutoff - towCutoff,
      shower: showerCutoff - ingCutoff,
      small: smallCutoff - showerCutoff,
      miss: 1 - smallCutoff
    }
  };
}

function formatSlotProb(prob) {
  const pct = Math.round(prob * 1000) / 10;
  return `${Number.isInteger(pct) ? pct.toFixed(0) : pct.toFixed(1)}%`;
}

function addSlotStock(amount = 1) {
  const maxStock = getMaxSlotStock();
  slotStock = Math.min(maxStock, slotStock + amount);
  slotStockEl.textContent = slotStock;
  if (slotMaxStockEl) slotMaxStockEl.textContent = maxStock;
  if (!slotSpinning && slotStock > 0) {
    startNextSlotSpin();
  }
}

const SLOT_OUTCOME_REELS = {
  FEVER: ['7', '7', '7'],
  ORB: ['🔮', '🔮', '🔮'],
  TOW: ['🏰', '🏰', '🏰'],
  ING: ['💎', '💎', '💎'],
  SHOWER: ['🪙', '🪙', '🪙'],
  SMALL: ['7', '7', '🪙']
};

const SLOT_MISS_PATTERNS = [
  ['7', '🔮', '🪙'],
  ['💎', '7', '🔮'],
  ['🪙', '🏰', '💎'],
  ['🔮', '🪙', '7']
];

const debugForcedSlotQueue = [];

function getSlotReelsForOutcome(outcome) {
  if (SLOT_OUTCOME_REELS[outcome]) {
    return SLOT_OUTCOME_REELS[outcome];
  }
  return SLOT_MISS_PATTERNS[Math.floor(Math.random() * SLOT_MISS_PATTERNS.length)];
}

function triggerDebugSlotSpin(outcome) {
  debugForcedSlotQueue.push(outcome);
  if (!slotSpinning) {
    slotStock = Math.max(1, slotStock + 1);
    slotStockEl.textContent = slotStock;
    startNextSlotSpin();
  } else {
    slotStock += 1;
    slotStockEl.textContent = slotStock;
  }
}

function activateFeverMode(seconds, isAdd = false) {
  feverTimeRemaining = isAdd ? feverTimeRemaining + seconds : Math.max(feverTimeRemaining, seconds);
  updateSideGuards();
}

function stopFeverMode() {
  feverTimeRemaining = 0;
  feverRainAccum = 0;
  feverBanner.classList.add('hidden');
  feverLight.intensity = 0;
  updateSideGuards();
}

function startNextSlotSpin() {
  if (slotSpinning || slotStock <= 0) return;
  slotStock--;
  slotStockEl.textContent = slotStock;
  slotSpinning = true;
  slotStatusEl.textContent = '🎰 抽選中...';
  sfx.slotSpinStart();

  reelEls.forEach((r) => r.classList.add('spinning'));

  let outcome = 'MISS';
  if (debugForcedSlotQueue.length > 0) {
    outcome = debugForcedSlotQueue.shift();
  } else {
    // 当選抽選ロジック (従来より当選率・抽選倍率を引き下げて緊張感のあるバランスに調整)
    const { cutoffs } = getSlotProbabilities();
    const roll = Math.random();
    if (roll < cutoffs.fever) {
      outcome = 'FEVER'; // 777: 確変フィーバータイム (5%)
    } else if (roll < cutoffs.orb) {
      outcome = 'ORB'; // ORB召喚 (8% + α)
    } else if (roll < cutoffs.tow) {
      outcome = 'TOW'; // バベルチャージ+1 (12% - α/2)
    } else if (roll < cutoffs.ing) {
      outcome = 'ING'; // エメラルド召喚 (11% + α/2)
    } else if (roll < cutoffs.shower) {
      outcome = 'SHOWER'; // コインシャワー (16%)
    } else if (roll < cutoffs.small) {
      outcome = 'SMALL'; // リーチ小当たり (20% - α)
    }
  }
  const finalReels = getSlotReelsForOutcome(outcome);

  const isReach = finalReels[0] === finalReels[1];

  const spinInterval = setInterval(() => {
    let anySpinning = false;
    for (let i = 0; i < reelEls.length; i++) {
      const r = reelEls[i];
      if (r.classList.contains('spinning')) {
        r.textContent = REEL_SPIN_POOL[Math.floor(Math.random() * REEL_SPIN_POOL.length)];
        anySpinning = true;
      }
    }
    if (anySpinning) {
      sfx.slotTick();
    }
  }, 75);

  [450, 850, 1250].forEach((delay, idx) => {
    setTimeout(() => {
      reelEls[idx].classList.remove('spinning');
      reelEls[idx].textContent = finalReels[idx];
      sfx.slotStop(idx, isReach);
      if (idx === 1 && isReach) {
        slotStatusEl.textContent = `⚡ ${finalReels[0]}${finalReels[1]} リーチ!!`;
      }
      if (idx === 2) {
        clearInterval(spinInterval);
        resolveSlotOutcome(outcome);
      }
    }, delay);
  });
}

function addBabelCharge(amount = 1, sourceLabel = '🏰 バベルチャージ') {
  const prevCharge = state.babelCharge || 0;
  state.babelCharge = Math.min(MAX_BABEL_CHARGE, Math.max(0, prevCharge + amount));
  const nextTurns = getTowerTurnsForCharge(state.babelCharge);
  const nextCoins = nextTurns * 9;
  sfx.babelChargeUp(state.babelCharge);
  slotStatusEl.textContent = `🏰 バベルチャージ +${amount}!! (蓄積:${state.babelCharge}/${MAX_BABEL_CHARGE} → 次回${nextTurns}段/${nextCoins}枚)`;
  createFloatingPopup(
    `${sourceLabel} +${amount}!! (計${state.babelCharge}/${MAX_BABEL_CHARGE} / 次回${nextTurns}段)`,
    window.innerWidth * 0.5,
    window.innerHeight * 0.38,
    '#34d399'
  );
  updateUI();
  saveState();
}

function resolveSlotOutcome(outcome) {
  const slotMult = Math.pow(1.12, state.upgrades.slotMultiplier - 1);
  const baseVal = getBaseCoinValue();

  if (outcome === 'FEVER') {
    sfx.slotWin(true, 'FEVER');
    const dur = 10 + state.vipUpgrades.feverDuration * 4;
    activateFeverMode(dur, false);
    slotStatusEl.textContent = `🔥 777大当たり!! FEVER ${dur}秒突入!!`;
    createFloatingPopup('🔥 777 SUPER FEVER!! 🔥', window.innerWidth * 0.5, window.innerHeight * 0.35, '#ff2a85');
  } else if (outcome === 'ORB') {
    sfx.slotWin(false, 'ORB');
    slotStatusEl.textContent = '🔮 ラッキーオーブ召喚当選!!';
    spawnCoin({ x: (Math.random() - 0.5) * 4, y: 2.8, z: -1.1, type: 'orb' });
  } else if (outcome === 'TOW') {
    if ((state.babelCharge || 0) >= MAX_BABEL_CHARGE) {
      sfx.slotWin(false, 'ORB');
      slotStatusEl.textContent = `🔮 バベル上限(${MAX_BABEL_CHARGE})!! ラッキーオーブ召喚!!`;
      spawnCoin({ x: (Math.random() - 0.5) * 4, y: 2.8, z: -1.1, type: 'orb' });
      createFloatingPopup('🔮 バベルMAX変換 → オーブ召喚!!', window.innerWidth * 0.5, window.innerHeight * 0.38, '#ff2a85');
    } else {
      addBabelCharge(1, '🏰 バベルチャージ');
    }
  } else if (outcome === 'ING') {
    sfx.slotWin(false, 'ING');
    slotStatusEl.textContent = '💎 エメラルド×2 降臨!!';
    for (let i = -1; i <= 1; i += 2) {
      spawnCoin({ x: i * 2.2, y: 2.8, z: -1.2, type: 'ingot', customValue: baseVal * 50 * slotMult });
    }
  } else if (outcome === 'SHOWER') {
    sfx.slotWin(false, 'SHOWER');
    const count = 12;
    slotStatusEl.textContent = `🪙 コインシャワー (+${count}枚降臨)!!`;
    for (let i = 0; i < count; i++) {
      setTimeout(() => {
        sfx.coinRainDrop(i);
        const side = i % 2 === 0 ? -1 : 1; // 左(-1)・右(+1)の両側面から交互に投入
        pulseSideShooter(side);

        const pusherFrontZ = pusherBody.position.z + PUSHER_DEPTH / 2;
        const minUpperZ = SCRAPER_FRONT_Z + COIN_RADIUS + 0.25;
        const maxUpperZ = Math.max(minUpperZ + 0.25, Math.min(-0.85, pusherFrontZ - COIN_RADIUS - 0.35));
        const sx = side * (TABLE_HALF_W - COIN_RADIUS - 0.04);
        const sy = PUSHER_TOP_Y + 2.0 + (i % 3) * 0.14;
        const sz = minUpperZ + Math.random() * (maxUpperZ - minUpperZ);

        // 上段盤面の中央付近へ向けて弧を描いて挿入される初速を算出（重力 g = 64）
        const targetX = (Math.random() - 0.5) * 4.2;
        const vy = 3.8 + Math.random() * 1.8;
        const landY = PUSHER_TOP_Y + 0.18;
        const flightTime = (vy + Math.sqrt(vy * vy + 2 * 64 * Math.max(0.2, sy - landY))) / 64;
        const vx = ((targetX - sx) / flightTime) * 0.88;
        const vz = (Math.random() - 0.5) * 0.8;

        spawnCoin({
          x: sx,
          y: sy,
          z: sz,
          vx,
          vy,
          vz,
          type: 'coin',
          initGradX: side * 0.2,
          initGradZ: 0,
          slideMomentumTimer: 0.09
        });
      }, i * 60);
    }
  } else if (outcome === 'SMALL') {
    sfx.slotSmallWin();
    slotStatusEl.textContent = '✨ リーチ小当たり！コイン2枚補充';
    for (let i = 0; i < 2; i++) {
      spawnCoin({ x: (i === 0 ? -1.5 : 1.5) + (Math.random() - 0.5) * 0.5, y: 2.6, z: -1.2, type: 'coin' });
    }
  } else {
    sfx.slotMiss();
    slotStatusEl.textContent = '💨 ハズレ... 次回に期待！';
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
  { label: '🔮 オーブ ×2', color: '#2563eb', type: 'ORB2' },
  { label: '🏰 バベルタワー', color: '#059669', type: 'TOWER' },
  { label: '🔮 オーブ ×2', color: '#2563eb', type: 'ORB2' },
  { label: 'SUPER FEVER', color: '#db2777', type: 'FEVER' },
  { label: '🔮 オーブ ×3', color: '#7c3aed', type: 'ORB3' },
  { label: '★ GRAND JP 100% ★', color: '#d97706', type: 'GRAND' }
];

let wheelAngle = 0;
let isRouletteActive = false;

function drawWheel(angle) {
  const cx = wheelCanvas.width / 2;
  const cy = wheelCanvas.height / 2;
  const r = cx - 10;
  wheelCtx.clearRect(0, 0, wheelCanvas.width, wheelCanvas.height);

  const curTurns = getTowerTurnsForCharge(state.babelCharge || 0);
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

    const wedgeLabel = w.type === 'TOWER' ? `🏰 TOWER (${curTurns}段)` : w.label;
    wheelCtx.save();
    wheelCtx.translate(cx, cy);
    wheelCtx.rotate(start + arc / 2);
    wheelCtx.textAlign = 'right';
    wheelCtx.fillStyle = '#ffffff';
    wheelCtx.font = 'bold 13px sans-serif';
    wheelCtx.fillText(wedgeLabel, r - 14, 5);
    wheelCtx.restore();
  });

  // 中心円
  wheelCtx.beginPath();
  wheelCtx.arc(cx, cy, 24, 0, Math.PI * 2);
  wheelCtx.fillStyle = '#fbbf24';
  wheelCtx.fill();
}

function triggerJackpotRoulette(forcedPrizeType = null) {
  if (isRouletteActive) {
    if (forcedPrizeType) {
      createFloatingPopup('⏳ ルーレット回転中です', window.innerWidth * 0.5, window.innerHeight * 0.35, '#fbbf24');
    }
    return;
  }
  isRouletteActive = true;
  rouletteOverlay.classList.remove('hidden');
  const curCharge = state.babelCharge || 0;
  const curTurns = getTowerTurnsForCharge(curCharge);
  rouletteResultEl.textContent = `運命のルーレット回転中...!! (TOWER当選時: ${curTurns}段 / チャージ×${curCharge})`;
  sfx.rouletteStart();

  // 既存のキャンバスピクセルサイズに合わせて描画
  if (wheelCanvas.width !== 320) {
    wheelCanvas.width = 320;
    wheelCanvas.height = 320;
  }

  const startAngle = wheelAngle;
  const arc = (Math.PI * 2) / WHEEL_WEDGES.length;
  let totalRotation = Math.PI * 2 * (6 + Math.random() * 4);
  if (forcedPrizeType) {
    const matchingIndices = [];
    for (let i = 0; i < WHEEL_WEDGES.length; i++) {
      if (WHEEL_WEDGES[i].type === forcedPrizeType) matchingIndices.push(i);
    }
    if (matchingIndices.length > 0) {
      const targetIdx = matchingIndices[Math.floor(Math.random() * matchingIndices.length)];
      const targetNorm = (targetIdx + 0.5) * arc;
      const desiredMod = ((-Math.PI / 2 - targetNorm) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      const startMod = ((startAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const deltaMod = (desiredMod - startMod + Math.PI * 2) % (Math.PI * 2);
      totalRotation = Math.PI * 2 * 6 + deltaMod;
    }
  }
  const duration = 3400;
  const startTime = performance.now();
  let lastTickWedge = -1;

  function animateWheel(now) {
    const t = Math.min(1, (now - startTime) / duration);
    // Ease out quart
    const ease = 1 - Math.pow(1 - t, 4);
    wheelAngle = startAngle + totalRotation * ease;
    drawWheel(wheelAngle);

    // ポインターがウェッジ境界を跨ぐたびにリアルな「カチッ！」回転音を鳴らす
    const curWedge = Math.floor(wheelAngle / arc);
    if (curWedge !== lastTickWedge) {
      lastTickWedge = curWedge;
      sfx.rouletteTick(1 - t);
    }

    if (t < 1) {
      requestAnimationFrame(animateWheel);
    } else {
      // 上部ポインター (角度 = -Math.PI / 2) が指しているウェッジを計算
      const norm = ((-Math.PI / 2 - wheelAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      const idx = Math.floor(norm / arc) % WHEEL_WEDGES.length;
      const prize = WHEEL_WEDGES[idx];
      applyRoulettePrize(prize);
    }
  }
  requestAnimationFrame(animateWheel);
}

function applyRoulettePrize(prize) {
  sfx.jackpotFanfare(prize.type);
  const jp = state.jackpotPool;
  if (prize.type === 'GRAND') {
    const win = jp;
    recordMoneyEarning(win, false);
    state.jackpotPool = 5000 * getVipMultiplier();
    rouletteResultEl.textContent = `🏆 GRAND JACKPOT!! +¥${formatNumber(win)} 獲得!!`;
    spawnFountain(45);
  } else if (prize.type === 'ORB2' || prize.type === 'ORB3') {
    const count = prize.type === 'ORB3' ? 3 : 2;
    const spread = count === 3 ? 2.1 : 1.8;
    for (let i = 0; i < count; i++) {
      const offset = count === 3 ? i - 1 : (i === 0 ? -1 : 1);
      spawnCoin({
        x: offset * spread + (Math.random() - 0.5) * 0.35,
        y: 2.8,
        z: -1.1,
        type: 'orb'
      });
    }
    rouletteResultEl.textContent = `🔮 ラッキーオーブ×${count} 召喚!!`;
  } else if (prize.type === 'TOWER') {
    const consumedCharge = state.babelCharge || 0;
    const turns = getTowerTurnsForCharge(consumedCharge);
    const valueMult = getTowerValueMultForCharge(consumedCharge);
    const totalCoins = turns * 9;
    state.babelCharge = 0;
    saveState();
    updateUI();
    if (consumedCharge > 0) {
      rouletteResultEl.textContent = `🏰 バベルチャージ×${consumedCharge}全解放!! ${turns}段タワー(${totalCoins}枚)降臨!!`;
    } else {
      rouletteResultEl.textContent = `🏰 ${turns}段メダルタワー(${totalCoins}枚)降臨!! (スロット🏰でさらに高層化!)`;
    }
    spawnCoinTower(0, 2.8, turns, valueMult);
  } else if (prize.type === 'FEVER') {
    const dur = 25 + state.vipUpgrades.feverDuration * 4;
    activateFeverMode(dur, true);
    rouletteResultEl.textContent = `🔥 SUPER FEVER +${dur}秒 発動!!`;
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
      sfx.coinRainDrop(i);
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
let lastNoCoinWarnTime = 0;
let isPointerDown = false;
let pointerWorldX = 0;

function tryDropPlayerCoin(targetX = 0, isAuto = false, isHold = false) {
  const now = performance.now();
  if (!isAuto) {
    const holdIntervalMs = getManualDropIntervalMs();
    const minIntervalMs = isHold ? holdIntervalMs : Math.min(110, holdIntervalMs);
    if (now - lastManualDropTime < minIntervalMs) return;
  }

  const requestedCount = Math.max(1, Math.floor(state.upgrades.multiDrop || 1));
  let dropCount = requestedCount;

  // FEVER中はコイン消費ゼロ！通常時は出現枚数と同数の所持コインを消費（不足時は自動で100枚購入）
  if (feverTimeRemaining <= 0) {
    if (state.coins < requestedCount) {
      tryBuyCoins(true);
    }
    dropCount = Math.min(requestedCount, state.coins);
    if (dropCount <= 0) {
      if (!isAuto && now - lastNoCoinWarnTime > 700) {
        lastNoCoinWarnTime = now;
        sfx.uiClick(0.75);
        createFloatingPopup(
          `⚠️ コイン・所持金不足！(100枚補充に ¥${formatNumber(getCoinBuyCost())} 必要)`,
          window.innerWidth * 0.5,
          window.innerHeight * 0.32,
          '#f87171'
        );
      }
      return;
    }
    state.coins -= dropCount;
  }

  if (!isAuto) lastManualDropTime = now;
  sfx.coinDrop(isAuto);

  for (let i = 0; i < dropCount; i++) {
    const spreadX = dropCount > 1 ? (i - (dropCount - 1) / 2) * 0.85 : 0;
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
  if (feverTimeRemaining <= 0 && state.coins < 1 && tryBuyCoins(true)) {
    return;
  }
  updateUI();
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
    pointerWorldX = Math.max(-5.2, Math.min(5.2, intersectPt.x));
    dropZoneMesh.position.x = pointerWorldX;
  }
}

let isCameraDragging = false;
let camDragPrevX = 0;
let camDragPrevY = 0;

container.addEventListener('contextmenu', (e) => {
  e.preventDefault();
});

container.addEventListener('pointerdown', (e) => {
  if (e.button === 2) {
    e.preventDefault();
    isCameraDragging = true;
    camDragPrevX = e.clientX;
    camDragPrevY = e.clientY;
    container.style.cursor = 'grabbing';
    return;
  }
  if (e.button !== 0) return;
  isPointerDown = true;
  updatePointerWorldX(e.clientX, e.clientY);
  tryDropPlayerCoin(pointerWorldX, false, false);
});

window.addEventListener('pointermove', (e) => {
  if (isCameraDragging) {
    const dx = e.clientX - camDragPrevX;
    const dy = e.clientY - camDragPrevY;
    camDragPrevX = e.clientX;
    camDragPrevY = e.clientY;

    camAzimuth -= dx * 0.0065;
    camElevation = THREE.MathUtils.clamp(camElevation + dy * 0.0055, -0.32, 1.42);
    updateCameraTransform();
  }
  updatePointerWorldX(e.clientX, e.clientY);
});

window.addEventListener('pointerup', (e) => {
  if (e.button === 2) {
    isCameraDragging = false;
    container.style.cursor = 'pointer';
  }
  if (e.button === 0) {
    isPointerDown = false;
  }
});

window.addEventListener('pointercancel', () => {
  isCameraDragging = false;
  isPointerDown = false;
  container.style.cursor = 'pointer';
});

window.addEventListener('blur', () => {
  isCameraDragging = false;
  isPointerDown = false;
  container.style.cursor = 'pointer';
});

container.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const zoomFactor = Math.exp(e.deltaY * 0.0011);
    camDistance = THREE.MathUtils.clamp(camDistance * zoomFactor, 5.5, 42.0);
    updateCameraTransform();
    updatePointerWorldX(e.clientX, e.clientY);
  },
  { passive: false }
);

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) {
      return;
    }
    e.preventDefault();
    tryDropPlayerCoin((Math.random() - 0.5) * 8, false, e.repeat);
  }
});

// アクティブスキル管理（アコーディオン開閉＆コイン消費対応）
const skillCardEl = document.getElementById('skill-card');
const skillAccToggleBtn = document.getElementById('skill-accordion-toggle');
const skillAccBadgeEl = document.getElementById('skill-acc-badge');

if (skillAccToggleBtn && skillCardEl) {
  skillAccToggleBtn.addEventListener('click', () => {
    const isCollapsed = skillCardEl.classList.toggle('collapsed');
    sfx.uiClick(isCollapsed ? 0.88 : 1.12);
    if (skillAccBadgeEl) {
      skillAccBadgeEl.textContent = isCollapsed ? '▼ 開く' : '▲ 閉じる';
    }
  });
}

const skillCooldowns = {
  shake: { remain: 0, max: 12, cost: 50, btn: document.getElementById('skill-shake'), cdEl: document.getElementById('cd-shake'), lastText: '' },
  magnet: { remain: 0, max: 22, cost: 150, btn: document.getElementById('skill-magnet'), cdEl: document.getElementById('cd-magnet'), lastText: '' },
  tower: { remain: 0, max: 35, cost: 500, btn: document.getElementById('skill-tower'), cdEl: document.getElementById('cd-tower'), lastText: '' }
};
const skillList = Object.values(skillCooldowns);

let cameraShakeIntensity = 0;

function executeShakeEffect(costLabel) {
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
  createFloatingPopup(`💥 台シェイク発動!! (${costLabel})`, window.innerWidth * 0.5, window.innerHeight * 0.5, '#f97316');
}

function executeMagnetEffect(costLabel) {
  sfx.magnetSkill();
  activeObjects.forEach((o) => {
    if (!o.inPinboard && o.body.position.y >= -0.2) {
      o.body.position.z += 0.55;
      o.body.velocity.z = Math.max(o.body.velocity.z, 2.8);
      o.body.velocity.x *= 0.25; // 横落ちを防いで中央手前に集める！
    }
  });
  createFloatingPopup(`🧲 グラビティ吸引!! (${costLabel})`, window.innerWidth * 0.5, window.innerHeight * 0.5, '#38bdf8');
}

document.getElementById('skill-shake').addEventListener('click', () => {
  const sk = skillCooldowns.shake;
  if (sk.remain > 0 || state.money < sk.cost) return;
  state.money -= sk.cost;
  sk.remain = sk.max;
  updateUI();
  refreshShopLists();
  executeShakeEffect(`-¥${formatNumber(sk.cost)}`);
});

document.getElementById('skill-magnet').addEventListener('click', () => {
  const sk = skillCooldowns.magnet;
  if (sk.remain > 0 || state.money < sk.cost) return;
  state.money -= sk.cost;
  sk.remain = sk.max;
  updateUI();
  refreshShopLists();
  executeMagnetEffect(`-¥${formatNumber(sk.cost)}`);
});

document.getElementById('skill-tower').addEventListener('click', () => {
  const sk = skillCooldowns.tower;
  if (sk.remain > 0 || state.money < sk.cost) return;
  if ((state.babelCharge || 0) >= MAX_BABEL_CHARGE) {
    createFloatingPopup(`🏰 バベルチャージは上限(${MAX_BABEL_CHARGE})です！`, window.innerWidth * 0.5, window.innerHeight * 0.45, '#fbbf24');
    return;
  }
  state.money -= sk.cost;
  sk.remain = sk.max;
  addBabelCharge(1, '🏰 バベルチャージ注入');
  refreshShopLists();
});

// ============================================================================
// 12. ショップUI・コイン購入・転生システム・ボタンイベント
// ============================================================================
const shopDomRefs = []; // { def, lvlStore, isVip, itemEl, lvlEl, effectEl, btnEl }
const btnBuyCoins = document.getElementById('btn-buy-coins');
const buyCoinsCostEl = document.getElementById('buy-coins-cost');

function tryBuyCoins(isAutoBuy = false) {
  const cost = getCoinBuyCost();
  if (state.money < cost) return false;
  state.money -= cost;
  state.coins += COIN_BUY_BATCH;
  sfx.buyUpgrade(false, isAutoBuy ? 0 : holdBuyTickCount);
  saveState();
  refreshShopLists();
  updateUI();
  if (btnBuyCoins) {
    const rect = btnBuyCoins.getBoundingClientRect();
    const label = isAutoBuy
      ? `🪙 自動購入 +${COIN_BUY_BATCH}枚 (-¥${formatNumber(cost)})`
      : `🪙 +${COIN_BUY_BATCH}枚 (-¥${formatNumber(cost)})`;
    createFloatingPopup(
      label,
      rect.left + rect.width * 0.5,
      rect.bottom + 14,
      '#34d399'
    );
  }
  return true;
}

if (btnBuyCoins) {
  btnBuyCoins.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || btnBuyCoins.disabled) return;
    e.preventDefault();
    stopHoldBuy();

    if (!tryBuyCoins()) return;

    holdBuyDelayTimer = setTimeout(() => {
      holdBuyIntervalTimer = setInterval(() => {
        holdBuyTickCount++;
        const batchCount = holdBuyTickCount > 25 ? 3 : holdBuyTickCount > 10 ? 2 : 1;
        for (let b = 0; b < batchCount; b++) {
          if (!tryBuyCoins()) {
            stopHoldBuy();
            break;
          }
        }
      }, 60);
    }, 220);
  });
  btnBuyCoins.addEventListener('pointerleave', stopHoldBuy);
}

function initShopLists() {
  shopDomRefs.length = 0;
  buildCategoryList('upgrade-list-core', CORE_UPGRADES, state.upgrades, false);
  buildCategoryList('upgrade-list-gimmicks', GIMMICK_UPGRADES, state.upgrades, false);
  buildCategoryList('upgrade-list-vip', VIP_UPGRADES, state.vipUpgrades, true);
  refreshShopLists();
}

function syncAllObjectValuesAndMaterials() {
  const newTierIdx = getTierIndex();
  const newBaseVal = getBaseCoinValue();
  const slotMult = Math.pow(1.12, (state.upgrades.slotMultiplier || 1) - 1);
  for (let i = 0; i < activeObjects.length; i++) {
    const o = activeObjects[i];
    if (o.type === 'coin') {
      const expectedMat = getCoinMaterial(newTierIdx);
      if (o.tierIdx !== newTierIdx || o.mesh.material !== expectedMat) {
        o.tierIdx = newTierIdx;
        o.mesh.material = expectedMat;
      }
      o.value = newBaseVal;
    } else if (o.type === 'orb') {
      o.value = newBaseVal * 25;
    } else if (o.type === 'ingot') {
      o.value = newBaseVal * 50 * slotMult;
    }
  }
}

function tryBuyUpgrade(def, lvlStore, isVip) {
  const curLvl = lvlStore[def.id] || 0;
  if (curLvl >= def.maxLevel) return false;
  const curCost = getUpgradeCost(def, curLvl);
  if (isVip) {
    if (state.vipChips < curCost) return false;
    state.vipChips -= curCost;
  } else {
    if (state.money < curCost) return false;
    state.money -= curCost;
  }
  lvlStore[def.id] = curLvl + 1;
  if (def.id === 'permMult') {
    syncAllObjectValuesAndMaterials();
    sfx.coinEvolve();
  } else {
    sfx.buyUpgrade(isVip, holdBuyTickCount);
  }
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
  for (let i = 0; i < shopDomRefs.length; i++) {
    const { def, lvlStore, isVip, itemEl, lvlEl, effectEl, btnEl } = shopDomRefs[i];
    const lvl = lvlStore[def.id] || 0;
    const isMax = lvl >= def.maxLevel;
    const cost = getUpgradeCost(def, lvl);
    const currency = isVip ? state.vipChips : state.money;
    const canAfford = !isMax && currency >= cost;

    itemEl.classList.toggle('can-afford', canAfford);
    lvlEl.textContent = `Lv.${lvl}${def.maxLevel < 900 ? '/' + def.maxLevel : ''}`;
    effectEl.textContent = def.effectText(lvl);
    btnEl.disabled = !canAfford;
    btnEl.textContent = isMax ? 'MAX' : (isVip ? `${formatNumber(cost)} VIP` : `¥${formatNumber(cost)}`);
  }
}

// 転生で獲得可能なVIPチップ計算（累計獲得コイン枚数が10,000枚以上で転生可能、1回の転生につき固定で 1 VIP 獲得）
const PRESTIGE_REQUIRED_COINS = 10000;
function calcPendingVipChips() {
  return state.lifetimeCoins >= PRESTIGE_REQUIRED_COINS ? 1 : 0;
}

const prestigeModalOverlay = document.getElementById('prestige-modal-overlay');
const pmVipAfterEl = document.getElementById('pm-vip-after');
const pmStartCoinsEl = document.getElementById('pm-start-coins');
const btnPrestigeConfirm = document.getElementById('btn-prestige-confirm');
const btnPrestigeCancel = document.getElementById('btn-prestige-cancel');

function openPrestigeModal() {
  const gain = calcPendingVipChips();
  if (gain <= 0) return;
  sfx.uiClick(1.1);
  const startCoins = 120 * Math.pow(5, state.vipUpgrades.startingCoins);
  if (pmVipAfterEl) {
    pmVipAfterEl.textContent = `所持VIP: ${formatNumber(state.vipChips)} → ${formatNumber(state.vipChips + gain)}`;
  }
  if (pmStartCoinsEl) {
    pmStartCoinsEl.textContent = `${formatNumber(startCoins)} 枚`;
  }
  if (prestigeModalOverlay) {
    prestigeModalOverlay.classList.remove('hidden');
  }
}

function closePrestigeModal() {
  if (prestigeModalOverlay) {
    prestigeModalOverlay.classList.add('hidden');
  }
}

function executePrestige() {
  const gain = calcPendingVipChips();
  if (gain <= 0) return;

  closePrestigeModal();

  state.vipChips += gain;
  const startCoins = 120 * Math.pow(5, state.vipUpgrades.startingCoins);
  state.coins = startCoins;
  state.money = 0;
  state.lifetimeCoins = 0;
  state.orbsCollected = 0;
  state.babelCharge = 0;
  state.jackpotPool = 5000 * getVipMultiplier();
  state.upgrades = structuredClone(DEFAULT_STATE.upgrades);

  // フィールドのコインをリセットして再配置
  clearActiveObjects();
  seedInitialTable();
  updateSideGuards();
  saveState();
  initShopLists();
  updateUI();
  sfx.prestigeFanfare();
  createFloatingPopup(`👑 カジノ転生完了!! +${gain} VIPチップ!`, window.innerWidth * 0.5, window.innerHeight * 0.4, '#e879f9');
}

document.getElementById('btn-prestige').addEventListener('click', openPrestigeModal);
if (btnPrestigeConfirm) {
  btnPrestigeConfirm.addEventListener('click', executePrestige);
}
if (btnPrestigeCancel) {
  btnPrestigeCancel.addEventListener('click', () => {
    sfx.uiClick(0.85);
    closePrestigeModal();
  });
}
if (prestigeModalOverlay) {
  prestigeModalOverlay.addEventListener('click', (e) => {
    if (e.target === prestigeModalOverlay) {
      sfx.uiClick(0.85);
      closePrestigeModal();
    }
  });
}

// タブ切り替え (DOM参照をキャッシュ)
const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
const tabContents = Array.from(document.querySelectorAll('.tab-content'));
tabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    sfx.uiClick(1.05);
    for (let i = 0; i < tabBtns.length; i++) tabBtns[i].classList.remove('active');
    for (let i = 0; i < tabContents.length; i++) tabContents[i].classList.remove('active');
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab).classList.add('active');
  });
});

// 上部コントロールボタン & 軽量モード制御
const btnPerfMode = document.getElementById('btn-perf-mode');
const fpsCounterEl = document.getElementById('fps-counter');
const fpsValueEl = document.getElementById('fps-value');
const fpsObjEl = document.getElementById('fps-obj');
let fpsFrameCount = 0;
let fpsLastTime = performance.now();
let lastDisplayedFps = -1;
let lastFpsTier = '';
let showFpsObjCount = false;

if (fpsCounterEl) {
  fpsCounterEl.addEventListener('click', () => {
    showFpsObjCount = !showFpsObjCount;
    if (fpsObjEl) {
      fpsObjEl.classList.toggle('hidden', !showFpsObjCount);
      if (showFpsObjCount) {
        fpsObjEl.textContent = `· ${activeObjects.length} OBJ`;
      }
    }
    sfx.uiClick(1.05);
  });
}

function syncPerfModeButton() {
  if (!btnPerfMode) return;
  btnPerfMode.textContent = `⚡ 軽量: ${isLightweightMode ? 'ON' : 'OFF'}`;
  btnPerfMode.classList.toggle('perf-active', isLightweightMode);
}

function applyPerformanceMode(enabled, persist = true) {
  isLightweightMode = Boolean(enabled);
  if (persist) savePerformanceMode(isLightweightMode);

  document.body.classList.toggle('lightweight-mode', isLightweightMode);
  syncPerfModeButton();

  // 1) レンダラー解像度＆シャドウ無効化
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isLightweightMode ? 1 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = !isLightweightMode;
  renderer.shadowMap.autoUpdate = !isLightweightMode;
  if (!isLightweightMode) {
    renderer.shadowMap.needsUpdate = true;
  }

  // 2) ライティング最適化（PointLight 3灯のシェーダ計算を削減しつつ明るさを補正）
  mainSpot.castShadow = !isLightweightMode;
  ambientLight.intensity = isLightweightMode ? 1.25 : 0.85;
  mainSpot.intensity = isLightweightMode ? 1.95 : 2.2;
  if (isLightweightMode) {
    if (neonLightLeft.parent) scene.remove(neonLightLeft);
    if (neonLightRight.parent) scene.remove(neonLightRight);
    if (feverLight.parent) scene.remove(feverLight);
  } else {
    if (!neonLightLeft.parent) scene.add(neonLightLeft);
    if (!neonLightRight.parent) scene.add(neonLightRight);
    if (!feverLight.parent) scene.add(feverLight);
  }

  // 3) 筐体マテリアル・シャドウ受信・背景装飾の軽量化
  bedMesh.receiveShadow = !isLightweightMode;
  frontLipMesh.receiveShadow = !isLightweightMode;
  pusherMesh.castShadow = !isLightweightMode;
  pusherMesh.receiveShadow = !isLightweightMode;
  scraperWallMesh.receiveShadow = !isLightweightMode;

  bedMesh.material = isLightweightMode ? bedMatLow : bedMat;
  frontLipMesh.material = isLightweightMode ? frontLipMatLow : frontLipMat;
  pusherMesh.material = isLightweightMode ? pusherMatLow : pusherMat;
  scraperWallMesh.material = isLightweightMode ? scraperWallMatLow : scraperWallMat;
  backBoardMesh.material = isLightweightMode ? backBoardMatLow : backBoardMat;
  pinGlassMesh.material = isLightweightMode ? pinGlassMatLow : pinGlassMat;
  for (let i = 0; i < backSideMeshes.length; i++) {
    backSideMeshes[i].material = isLightweightMode ? backSideMatLow : backSideMat;
  }

  const aniso = isLightweightMode ? 1 : 4;
  if (medalFaceTex.anisotropy !== aniso) {
    medalFaceTex.anisotropy = aniso;
    medalFaceTex.needsUpdate = true;
  }
  if (marqueeTex.anisotropy !== aniso) {
    marqueeTex.anisotropy = aniso;
    marqueeTex.needsUpdate = true;
  }

  bgParticles.visible = !isLightweightMode;
  bgHoloGroup.visible = !isLightweightMode;
  for (let i = 0; i < bgExtraDecorMeshes.length; i++) {
    bgExtraDecorMeshes[i].visible = !isLightweightMode;
  }

  // 4) 盤面・プール内の全動的オブジェクトのジオメトリ＆マテリアルを即時切替
  for (let i = 0; i < activeObjects.length; i++) {
    applyPerformanceModeToObject(activeObjects[i]);
  }
  for (const key in objectPools) {
    const pool = objectPools[key];
    for (let i = 0; i < pool.length; i++) {
      applyPerformanceModeToObject(pool[i]);
    }
  }
}

applyPerformanceMode(isLightweightMode, false);

if (btnPerfMode) {
  btnPerfMode.addEventListener('click', () => {
    sfx.uiClick(isLightweightMode ? 0.95 : 1.15);
    applyPerformanceMode(!isLightweightMode, true);
    createFloatingPopup(
      isLightweightMode ? '⚡ 軽量モード ON（低負荷・内蔵GPU向け）' : '✨ 標準高画質モード ON',
      window.innerWidth * 0.5,
      window.innerHeight * 0.22,
      isLightweightMode ? '#34d399' : '#38bdf8'
    );
  });
}

document.getElementById('btn-camera').addEventListener('click', (e) => {
  currentCamPreset = (currentCamPreset + 1) % CAMERA_PRESETS.length;
  applyCameraPreset(currentCamPreset);
  sfx.uiClick(1.0);
  e.currentTarget.textContent = `🎥 視点: ${CAMERA_PRESETS[currentCamPreset].name}`;
});

document.getElementById('btn-sound').addEventListener('click', (e) => {
  sfx.enabled = !sfx.enabled;
  if (sfx.enabled) sfx.uiClick(1.2);
  e.currentTarget.textContent = `🔊 音: ${sfx.enabled ? 'ON' : 'OFF'}`;
});

const resetModalOverlay = document.getElementById('reset-modal-overlay');
const btnResetConfirm = document.getElementById('btn-reset-confirm');
const btnResetCancel = document.getElementById('btn-reset-cancel');

function openResetModal() {
  sfx.uiClick(0.95);
  if (resetModalOverlay) {
    resetModalOverlay.classList.remove('hidden');
  }
}

function closeResetModal() {
  if (resetModalOverlay) {
    resetModalOverlay.classList.add('hidden');
  }
}

document.getElementById('btn-reset').addEventListener('click', openResetModal);
if (btnResetCancel) {
  btnResetCancel.addEventListener('click', closeResetModal);
}
if (btnResetConfirm) {
  btnResetConfirm.addEventListener('click', () => {
    closeResetModal();
    localStorage.removeItem('hyper_coin_pusher_3d_v1');
    location.reload();
  });
}
if (resetModalOverlay) {
  resetModalOverlay.addEventListener('click', (e) => {
    if (e.target === resetModalOverlay) {
      closeResetModal();
    }
  });
}

// ============================================================================
// 13. UI更新ループ
// ============================================================================
const hudCoins = document.getElementById('hud-coins');
const hudLifetimeCoins = document.getElementById('hud-lifetime-coins');
const hudMoney = document.getElementById('hud-money');
const hudCoinVal = document.getElementById('hud-coin-val');
const hudCpsVal = document.getElementById('hud-cps-val');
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
const presProgressFill = document.getElementById('pres-progress-fill');
const btnPrestige = document.getElementById('btn-prestige');
const orbDots = [
  document.getElementById('orb-0'),
  document.getElementById('orb-1'),
  document.getElementById('orb-2')
];
const hudBabelCharge = document.getElementById('hud-babel-charge');
const hudBabelPreview = document.getElementById('hud-babel-preview');
const babelPipEls = Array.from(document.querySelectorAll('#babel-charge-pips .babel-pip'));

function updateUI() {
  const baseValStr = formatNumber(getBaseCoinValue());
  const cpsStr = formatNumber(getCurrentCPS());
  const buyCost = getCoinBuyCost();

  hudCoins.textContent = formatNumber(state.coins);
  if (hudLifetimeCoins) {
    hudLifetimeCoins.textContent = formatNumber(state.lifetimeCoins);
  }
  if (hudMoney) {
    hudMoney.textContent = `¥${formatNumber(state.money)}`;
  }
  if (buyCoinsCostEl) {
    buyCoinsCostEl.textContent = `¥${formatNumber(buyCost)}`;
  }
  if (btnBuyCoins) {
    btnBuyCoins.disabled = state.money < buyCost;
  }

  if (hudCpsVal && hudCoinVal) {
    hudCpsVal.textContent = cpsStr;
    hudCoinVal.textContent = baseValStr;
  } else {
    hudCps.textContent = `獲得: ¥${cpsStr}/秒 | 1枚価値: ¥${baseValStr}`;
  }
  hudVip.textContent = formatNumber(state.vipChips);
  hudVipMult.textContent = `永続倍率: x${formatNumber(getVipMultiplier())}`;
  hudJackpot.textContent = `¥${formatNumber(state.jackpotPool)}`;

  // オーブスロット表示
  for (let i = 0; i < 3; i++) {
    const dot = orbDots[i];
    if (dot) dot.classList.toggle('filled', i < state.orbsCollected);
  }

  // バベルチャージ表示
  const curCharge = state.babelCharge || 0;
  const nextTurns = getTowerTurnsForCharge(curCharge);
  const nextCoins = nextTurns * 9;
  const valMult = getTowerValueMultForCharge(curCharge);
  if (hudBabelCharge) {
    hudBabelCharge.textContent = formatNumber(curCharge);
  }
  for (let i = 0; i < babelPipEls.length; i++) {
    babelPipEls[i].classList.toggle('filled', i < curCharge);
  }
  if (hudBabelPreview) {
    const multTag = valMult > 1 ? ` (価値x${valMult.toFixed(2)})` : '';
    hudBabelPreview.innerHTML = `JPルーレット当選時: <b>${nextTurns}段タワー (${nextCoins}枚)${multTag}</b> 出現`;
  }

  // スロット最大保留数表示
  if (slotMaxStockEl) {
    slotMaxStockEl.textContent = getMaxSlotStock();
  }

  // スロット確率表示
  const { probs } = getSlotProbabilities();
  if (slotProbEls.fever) slotProbEls.fever.textContent = formatSlotProb(probs.fever);
  if (slotProbEls.orb) slotProbEls.orb.textContent = formatSlotProb(probs.orb);
  if (slotProbEls.tow) slotProbEls.tow.textContent = formatSlotProb(probs.tow);
  if (slotProbEls.ing) slotProbEls.ing.textContent = formatSlotProb(probs.ing);
  if (slotProbEls.shower) slotProbEls.shower.textContent = formatSlotProb(probs.shower);

  // コインティア表示
  const tIdx = getTierIndex();
  const tier = COIN_TIERS[tIdx];
  tierSwatch.style.background = tier.css;
  tierName.textContent = tier.name;
  tierSub.textContent = `VIPコイン価値 Lv.${state.vipUpgrades.permMult} (1Lv毎に進化＆価値1.5倍!)`;

  // 転生カード更新（累計獲得コイン枚数が条件）
  const gain = calcPendingVipChips();
  presLifetime.textContent = `${formatNumber(state.lifetimeCoins)} / ${formatNumber(PRESTIGE_REQUIRED_COINS)} 枚`;
  presGain.textContent = `+${formatNumber(gain)} VIP`;
  if (presProgressFill) {
    const progPct = Math.min(100, Math.max(0, (state.lifetimeCoins / PRESTIGE_REQUIRED_COINS) * 100));
    presProgressFill.style.width = `${progPct.toFixed(1)}%`;
  }
  btnPrestige.disabled = gain <= 0;
  if (gain > 0) {
    btnPrestige.textContent = `👑 転生する (+${formatNumber(gain)} VIP)`;
  } else {
    btnPrestige.textContent = '獲得 10,000 枚以上で転生可能';
  }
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

const tempEuler = new THREE.Euler();
const tempQuat = new THREE.Quaternion();
const tempQuatYaw = new THREE.Quaternion();
const tempQuatTilt = new THREE.Quaternion();
const tempNormal = new THREE.Vector3();
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);

// コイン円周上のサンプル方向キャッシュ（8方向：外側リム＆内側リング用）
const DISK_SAMPLE_DIRS = Array.from({ length: 8 }, (_, k) => {
  const a = (k * Math.PI) / 4;
  return { ux: Math.cos(a), uz: Math.sin(a) };
});

// ダイヤインゴット (1.40 x 0.36 x 0.88) のローカル底面サンプル点キャッシュ
const INGOT_HALF_X = 0.70;
const INGOT_HALF_Y = 0.18;
const INGOT_HALF_Z = 0.44;
const INGOT_SAMPLE_LOCAL = [
  { lx: -0.65, lz: -0.40 },
  { lx: 0.0, lz: -0.40 },
  { lx: 0.65, lz: -0.40 },
  { lx: -0.65, lz: 0.0 },
  { lx: 0.65, lz: 0.0 },
  { lx: -0.65, lz: 0.40 },
  { lx: 0.0, lz: 0.40 },
  { lx: 0.65, lz: 0.40 },
  { lx: -0.34, lz: -0.21 },
  { lx: 0.34, lz: -0.21 },
  { lx: -0.34, lz: 0.21 },
  { lx: 0.34, lz: 0.21 }
];

// メダルおよびダイヤインゴットの姿勢更新（ワールド空間の接触面勾配 gradX, gradZ と自身のスピン角 yaw を分離して合成）
// ※従来の Euler('YXZ') のように yaw によって傾き方向がねじれる不具合を完全に排除し、
//   どの向きに回転しているオブジェクトでも必ず接触面の3D法線ベクトルに沿って正確に傾くようにする
function applyDeckCoinOrientation(obj, targetGradX, targetGradZ) {
  if (obj.type !== 'coin' && obj.type !== 'ingot') return;
  const smooth = obj.type === 'ingot' ? 0.42 : 0.54;
  obj.gradX += (targetGradX - obj.gradX) * smooth;
  obj.gradZ += (targetGradZ - obj.gradZ) * smooth;

  // 平面 Y(x, z) = y0 + gradX*(x - x0) + gradZ*(z - z0) の上向き単位法線ベクトル N = normalize(-gradX, 1, -gradZ)
  const gx = obj.gradX;
  const gz = obj.gradZ;
  const invLen = 1 / Math.sqrt(1 + gx * gx + gz * gz);
  tempNormal.set(-gx * invLen, invLen, -gz * invLen);

  // 1) オブジェクト自身のY軸周りスピン (yaw)
  tempQuatYaw.setFromAxisAngle(UP_AXIS, obj.yaw);
  // 2) ワールド空間での傾き回転 (UP_AXIS -> 法線ベクトル tempNormal)
  tempQuatTilt.setFromUnitVectors(UP_AXIS, tempNormal);
  // 3) 合成: q = qTilt * qYaw
  tempQuat.multiplyQuaternions(tempQuatTilt, tempQuatYaw);

  obj.body.quaternion.set(tempQuat.x, tempQuat.y, tempQuat.z, tempQuat.w);
  obj.body.angularVelocity.set(0, 0, 0);
  obj.cosYaw = Math.cos(obj.yaw);
  obj.sinYaw = Math.sin(obj.yaw);
}

// 120Hz 物理ソルバー用 事前確保ワークバッファ（GC負荷を完全ゼロ化）
const fpTemp1 = { qx: 0, qz: 0, uXZ: 0, ux: 0, uz: 1, inside: false, bevel: 1.0 };
const fpTemp2 = { qx: 0, qz: 0, uXZ: 0, ux: 0, uz: 1, inside: false, bevel: 1.0 };
const contactTemp = { overlapXZ: 0, nx: 0, nz: 1, distXZ: 0, torqueA: 0, torqueB: 0 };
const supportSampleTemp = { h: 0, coin: null };

const pinboardObjects = [];
const deckObjects = [];
const lowersBuffer = [];
const highPtsBuffer = [];
const highStackBuffer = [];

// ステップC用 2D空間ハッシュグリッド（O(N^2)の下層探索をO(N)に削減）
const GRID_CELL_SIZE = 1.7;
const INV_GRID_CELL = 1 / GRID_CELL_SIZE;
const GRID_MIN_X = -8.5;
const GRID_MIN_Z = -5.5;
const GRID_COLS = 11;
const GRID_ROWS = 10;
const supportGrid = Array.from({ length: GRID_COLS * GRID_ROWS }, () => []);

const samplePtsPool = [];
let samplePtsLen = 0;
function pushSamplePt(ox, oz, h, coin) {
  let pt = samplePtsPool[samplePtsLen];
  if (!pt) {
    pt = { ox: 0, oz: 0, h: 0, coin: null };
    samplePtsPool.push(pt);
  }
  pt.ox = ox;
  pt.oz = oz;
  pt.h = h;
  pt.coin = coin;
  samplePtsLen++;
}

const orbContactsPool = [];
let orbContactsLen = 0;
function pushOrbContact(B, reqCenterY, ox, oz, vertOffset, bgx, bgz) {
  let c = orbContactsPool[orbContactsLen];
  if (!c) {
    c = { B: null, reqCenterY: 0, ox: 0, oz: 0, vertOffset: 0, bgx: 0, bgz: 0 };
    orbContactsPool.push(c);
  }
  c.B = B;
  c.reqCenterY = reqCenterY;
  c.ox = ox;
  c.oz = oz;
  c.vertOffset = vertOffset;
  c.bgx = bgx;
  c.bgz = bgz;
  orbContactsLen++;
}

// オブジェクトB（円柱メダル または 回転直方体インゴット）のXZ平面フットプリントに対する
// ワールド座標 (wx, wz) からの最近接点・はみ出し距離・面取り係数を正確に計算するヘルパー
function getClosestPointOnFootprintXZ(B, wx, wz, out = fpTemp1) {
  const pb = B.body.position;
  const bx = wx - pb.x;
  const bz = wz - pb.z;

  if (B.type === 'ingot') {
    const cosY = B.cosYaw !== undefined ? B.cosYaw : Math.cos(B.yaw || 0);
    const sinY = B.sinYaw !== undefined ? B.sinYaw : Math.sin(B.yaw || 0);
    // Bのローカル座標系へ変換
    const lx = bx * cosY + bz * sinY;
    const lz = -bx * sinY + bz * cosY;
    const cx = Math.max(-INGOT_HALF_X, Math.min(INGOT_HALF_X, lx));
    const cz = Math.max(-INGOT_HALF_Z, Math.min(INGOT_HALF_Z, lz));
    const dlx = lx - cx;
    const dlz = lz - cz;
    const uXZ = Math.hypot(dlx, dlz);
    const qx = pb.x + cx * cosY - cz * sinY;
    const qz = pb.z + cx * sinY + cz * cosY;
    let ux = 0;
    let uz = 1;
    if (uXZ > 0.0001) {
      ux = (wx - qx) / uXZ;
      uz = (wz - qz) / uXZ;
    } else {
      const distToX = INGOT_HALF_X - Math.abs(lx);
      const distToZ = INGOT_HALF_Z - Math.abs(lz);
      if (distToX < distToZ) {
        const sx = lx >= 0 ? 1 : -1;
        ux = sx * cosY;
        uz = sx * sinY;
      } else {
        const sz = lz >= 0 ? 1 : -1;
        ux = -sz * sinY;
        uz = sz * cosY;
      }
    }
    const inside = uXZ <= 0.0001;
    let bevel = 1.0;
    if (inside) {
      const normEdge = Math.max(Math.abs(lx) / INGOT_HALF_X, Math.abs(lz) / INGOT_HALF_Z);
      if (normEdge > 0.90) {
        bevel = Math.max(0, (1.0 - normEdge) / 0.10);
      }
    }
    out.qx = qx;
    out.qz = qz;
    out.uXZ = uXZ;
    out.ux = ux;
    out.uz = uz;
    out.inside = inside;
    out.bevel = bevel;
    return out;
  }

  // 円柱メダル / オーブ
  const bDist = Math.hypot(bx, bz);
  const r = B.radius;
  let ux = 0;
  let uz = 1;
  if (bDist > 0.0001) {
    ux = bx / bDist;
    uz = bz / bDist;
  }
  const inside = bDist <= r;
  const clampedR = Math.min(bDist, r);
  out.qx = pb.x + ux * clampedR;
  out.qz = pb.z + uz * clampedR;
  out.uXZ = Math.max(0, bDist - r);
  out.ux = ux;
  out.uz = uz;
  out.inside = inside;
  out.bevel = inside && bDist > r * 0.91 ? Math.max(0, (r - bDist) / (r * 0.09)) : 1.0;
  return out;
}

// 2つのオブジェクト A, B 間のXZ水平衝突情報（重なり量 overlapXZ・法線 (nx, nz)・インゴット回転モーメント腕）を算出
function computeHorizontalContactXZ(A, B) {
  const pa = A.body.position;
  const pb = B.body.position;
  const dx = pb.x - pa.x;
  const dz = pb.z - pa.z;

  // 1) 両方とも円形断面（coin または orb）の高速パス
  if (A.type !== 'ingot' && B.type !== 'ingot') {
    const distXZ = Math.hypot(dx, dz);
    const minDistXZ = A.radius + B.radius;
    if (distXZ >= minDistXZ) return null;
    let nx = 0;
    let nz = 1;
    if (distXZ > 0.0001) {
      nx = dx / distXZ;
      nz = dz / distXZ;
    }
    contactTemp.overlapXZ = minDistXZ - distXZ;
    contactTemp.nx = nx;
    contactTemp.nz = nz;
    contactTemp.distXZ = distXZ;
    contactTemp.torqueA = 0;
    contactTemp.torqueB = 0;
    return contactTemp;
  }

  // 2) Bがインゴット、Aが円形の場合
  if (B.type === 'ingot' && A.type !== 'ingot') {
    const fp = getClosestPointOnFootprintXZ(B, pa.x, pa.z, fpTemp1);
    const effR = A.radius;
    if (fp.uXZ >= effR && !fp.inside) return null;
    // AからBへ向かう単位法線
    const nx = -fp.ux;
    const nz = -fp.uz;
    const overlapXZ = fp.inside ? effR + 0.08 : effR - fp.uXZ;
    const armX = fp.qx - pb.x;
    const armZ = fp.qz - pb.z;
    contactTemp.overlapXZ = overlapXZ;
    contactTemp.nx = nx;
    contactTemp.nz = nz;
    contactTemp.distXZ = Math.hypot(dx, dz);
    contactTemp.torqueA = 0;
    contactTemp.torqueB = armX * nz - armZ * nx;
    return contactTemp;
  }

  if (A.type === 'ingot' && B.type !== 'ingot') {
    const fp = getClosestPointOnFootprintXZ(A, pb.x, pb.z, fpTemp1);
    const effR = B.radius;
    if (fp.uXZ >= effR && !fp.inside) return null;
    // AからBへ向かう単位法線
    const nx = fp.ux;
    const nz = fp.uz;
    const overlapXZ = fp.inside ? effR + 0.08 : effR - fp.uXZ;
    const armX = fp.qx - pa.x;
    const armZ = fp.qz - pa.z;
    contactTemp.overlapXZ = overlapXZ;
    contactTemp.nx = nx;
    contactTemp.nz = nz;
    contactTemp.distXZ = Math.hypot(dx, dz);
    contactTemp.torqueA = -(armX * nz - armZ * nx);
    contactTemp.torqueB = 0;
    return contactTemp;
  }

  // 3) 両方ともインゴット同士（OBB対OBBの角丸矩形衝突）
  const fpAB = getClosestPointOnFootprintXZ(B, pa.x, pa.z, fpTemp1);
  const fpBA = getClosestPointOnFootprintXZ(A, pb.x, pb.z, fpTemp2);
  const approxR = 0.56;
  const ov1 = fpAB.inside ? approxR + 0.1 : approxR - fpAB.uXZ;
  const ov2 = fpBA.inside ? approxR + 0.1 : approxR - fpBA.uXZ;
  const overlapXZ = Math.max(ov1, ov2);
  if (overlapXZ <= 0) return null;
  contactTemp.overlapXZ = overlapXZ;
  contactTemp.nx = ov1 >= ov2 ? -fpAB.ux : fpBA.ux;
  contactTemp.nz = ov1 >= ov2 ? -fpAB.uz : fpBA.uz;
  contactTemp.distXZ = Math.hypot(dx, dz);
  contactTemp.torqueA = 0;
  contactTemp.torqueB = 0;
  return contactTemp;
}

// 指定したワールド座標 (wx, wz) における下層メダル/インゴット群＋盤面（手前エッジの起き上がりリップ含む）の高さを正確に計算するヘルパー
function sampleSupportHeightAt(wx, wz, deckY, lowers) {
  const localDeckY = deckY === BED_TOP_Y ? getLowerBedHeightAt(wz) : deckY;
  let bestH = localDeckY;
  let bestCoin = null;
  for (let k = 0; k < lowers.length; k++) {
    const B = lowers[k];
    // 球体オーブは専用の3D球面接触ソルバーで処理するため平面サポートから除外
    if (B.type === 'orb') continue;
    const pb = B.body.position;
    const bx = wx - pb.x;
    const bz = wz - pb.z;

    if (B.type !== 'ingot') {
      // 円柱メダルの高速パス（二乗距離判定で不要な平方根・関数呼び出しをスキップ）
      const r = B.radius;
      const bDistSq = bx * bx + bz * bz;
      if (bDistSq > r * r) continue;

      const bgx = B.gradX || 0;
      const bgz = B.gradZ || 0;
      const halfHScaled = B.halfH * B.normScale;
      let topH = pb.y + halfHScaled + bgx * bx + bgz * bz;
      const innerR = r * 0.96;
      if (bDistSq > innerR * innerR) {
        const bDist = Math.sqrt(bDistSq);
        const bevel = Math.max(0, (r - bDist) / (r * 0.04));
        const botH = Math.max(localDeckY, pb.y - halfHScaled * 0.35);
        topH = botH + (topH - botH) * bevel;
      }
      if (topH > bestH) {
        bestH = topH;
        bestCoin = B;
      }
    } else {
      const fp = getClosestPointOnFootprintXZ(B, wx, wz, fpTemp1);
      if (fp.inside) {
        const bgx = B.gradX || 0;
        const bgz = B.gradZ || 0;
        const halfHScaled = B.halfH * B.normScale;
        let topH = pb.y + halfHScaled + bgx * bx + bgz * bz;
        if (fp.bevel < 1.0) {
          const botH = Math.max(localDeckY, pb.y - halfHScaled);
          topH = botH + (topH - botH) * fp.bevel;
        }
        if (topH > bestH) {
          bestH = topH;
          bestCoin = B;
        }
      }
    }
  }
  supportSampleTemp.h = bestH;
  supportSampleTemp.coin = bestCoin;
  return supportSampleTemp;
}

// 1) 上部ピンボード内の重厚な落下・釘衝突処理（引っかかりゼロ＆滑らかな落下）
function updatePinboardCoin(obj, subDt) {
  const pos = obj.body.position;
  const vel = obj.body.velocity;
  const r = obj.radius;

  pos.z = -2.95;
  vel.z = 0;

  // 落下速度を安定化（重い金属メダルらしく鋭く加速し、引っかからずストンッと落ちる）
  if (vel.y < -18.5) vel.y = -18.5;
  if (vel.y > -2.2) vel.y -= 28.0 * subDt;

  // 左右壁との反射
  const maxPinX = TABLE_HALF_W - r - 0.15;
  if (pos.x > maxPinX) {
    pos.x = maxPinX;
    vel.x = -Math.abs(vel.x) * 0.28 - 0.55;
    obj.pinSpin = Math.max(-18, Math.min(18, -vel.y * 0.7));
  } else if (pos.x < -maxPinX) {
    pos.x = -maxPinX;
    vel.x = Math.abs(vel.x) * 0.28 + 0.55;
    obj.pinSpin = Math.max(-18, Math.min(18, vel.y * 0.7));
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
      if (ny > 0.78 && Math.abs(nx) < 0.34) {
        const side = Math.abs(dx) > 0.01 ? Math.sign(dx) : (Math.random() < 0.5 ? 1 : -1);
        nx = side * 0.40;
        ny = 0.916;
      }

      const pen = minDist - dist;
      pos.x += nx * pen;
      pos.y += ny * pen;

      const vn = vel.x * nx + vel.y * ny;
      if (vn < 0) {
        if (vn < -0.75) {
          sfx.pinHit(-vn);
        }
        const restitution = 0.24;
        vel.x -= (1 + restitution) * vn * nx;
        vel.y -= (1 + restitution) * vn * ny;
        // 金属コインが釘をかすめた接線速度に応じてリアルな回転スピンを発生
        const vt = -vel.x * ny + vel.y * nx;
        obj.pinSpin = Math.max(-18, Math.min(18, obj.pinSpin * 0.4 + vt * 1.35));
      }
      // 釘の真上付近で横速度が極端に小さい場合のみ最小限の転がり落ちアシスト
      if (ny > 0.35 && Math.abs(vel.x) < 0.95) {
        vel.x = (nx >= 0 ? 1 : -1) * (1.05 + Math.random() * 0.35);
      }
    }
  }

  // 上向きチャッカーリングの左右リム（枠）との物理当たり判定 ＆ 上から下への貫通判定
  const chackerX = chackerGroup.position.x;
  const cRadius = getChackerRadius();
  const rimMinDist = r + CHACKER_TUBE_RADIUS;

  for (let side = -1; side <= 1; side += 2) {
    const rimX = chackerX + side * cRadius;
    const dx = pos.x - rimX;
    const dy = pos.y - CHACKER_Y;
    if (Math.abs(dx) >= rimMinDist || Math.abs(dy) >= rimMinDist) continue;
    const dist = Math.hypot(dx, dy);
    if (dist < rimMinDist) {
      let nx = dist > 0.0001 ? dx / dist : side;
      let ny = dist > 0.0001 ? dy / dist : 0;

      // リングの縁の真上に乗って止まらないよう、必ず内側または外側へ傾ける
      if (ny > 0.78 && Math.abs(nx) < 0.36) {
        const tiltDir = Math.abs(dx) > 0.005 ? Math.sign(dx) : side;
        nx = tiltDir * 0.42;
        ny = 0.907;
      }

      const pen = rimMinDist - dist;
      pos.x += nx * pen;
      pos.y += ny * pen;

      // 移動中のリングの水平速度(chackerVx)を考慮した相対速度で反射
      const relVx = vel.x - chackerVx;
      const vn = relVx * nx + vel.y * ny;
      if (vn < 0) {
        if (vn < -0.75) {
          sfx.chackerBounce();
        }
        const restitution = 0.28;
        vel.x -= (1 + restitution) * vn * nx;
        vel.y -= (1 + restitution) * vn * ny;
        const vt = -relVx * ny + vel.y * nx;
        obj.pinSpin = Math.max(-18, Math.min(18, obj.pinSpin * 0.4 + vt * 1.4));
      }
      if (ny > 0.35 && Math.abs(vel.x - chackerVx) < 1.0) {
        vel.x = chackerVx + (nx >= 0 ? 1 : -1) * 1.25;
      }
    }
  }

  // 落下中の慣性スピン回転
  obj.yaw += obj.pinSpin * subDt;
  obj.pinSpin *= 0.996;

  // リングを「上から下へちゃんとくぐり抜けたか」の厳密判定：
  // 1) リング上側(CHACKER_Y以上)でリング内径の穴エリアに入ったことを記録
  const innerHoleHalfW = Math.max(0.25, cRadius - CHACKER_TUBE_RADIUS);
  if (pos.y >= CHACKER_Y && pos.y <= CHACKER_Y + 0.65) {
    if (Math.abs(pos.x - chackerX) <= innerHoleHalfW) {
      obj.enteredChackerTop = true;
    } else if (Math.abs(pos.x - chackerX) > cRadius) {
      obj.enteredChackerTop = false;
    }
  } else if (!obj.chackerChecked && obj.enteredChackerTop && pos.y < CHACKER_Y - 0.05 && pos.y >= CHACKER_Y - 0.65) {
    // 2) 上から穴に入ったコインが、そのまま穴の内側を通ってリング下側(CHACKER_Y - 0.05未満)へ抜けた瞬間にOKとする！
    if (Math.abs(pos.x - chackerX) <= innerHoleHalfW + 0.04) {
      obj.chackerChecked = true;
      obj.chackerPassed = true;
    } else if (Math.abs(pos.x - chackerX) > cRadius) {
      obj.enteredChackerTop = false;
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

  // ピンボード内では常にピンボード（XY平面）に100%平行な向きを維持し、円盤の面内スピン(obj.yaw)のみ回転させる。
  // 下端出口カーブでは上段ステージへ向かって滑らかに前傾＆手前へ送り出す。
  const lowerExitY = PUSHER_TOP_Y + 0.42;
  const curveStartY = PUSHER_TOP_Y + 1.15;
  let pitchX = Math.PI / 2;
  if (pos.y < curveStartY) {
    const tCurve = Math.max(0, Math.min(1, (pos.y - lowerExitY) / (curveStartY - lowerExitY)));
    pos.z = PINBOARD_Z + (1 - tCurve) * 0.42;
    pitchX = 0.32 + (Math.PI / 2 - 0.32) * tCurve;
  }
  tempQuatYaw.setFromAxisAngle(UP_AXIS, obj.yaw);
  tempQuatTilt.setFromAxisAngle(X_AXIS, pitchX);
  tempQuat.multiplyQuaternions(tempQuatTilt, tempQuatYaw);
  obj.body.quaternion.set(tempQuat.x, tempQuat.y, tempQuat.z, tempQuat.w);
  obj.body.angularVelocity.set(0, 0, 0);
}

// 2) 単体オブジェクトの壁・プッシャー前面・サイドガード境界クランプ
function clampHorizontalBoundaries(obj, pusherFrontZ, pusherVz) {
  if (obj.inHoleDrop) return;
  const pos = obj.body.position;
  const vel = obj.body.velocity;
  const r = obj.radius;

  // タワー出現ハッチ開放中〜タワーせり出し中は、周囲の下段コインが穴の中へ滑り込まないようハッチ外周で保持
  if (
    towerSweep.phase !== 'IDLE' &&
    !obj.inTower &&
    pos.y >= -0.35 &&
    pos.y < PUSHER_TOP_Y - 0.02
  ) {
    const dxH = pos.x - towerSweep.targetX;
    const dzH = pos.z - towerSweep.targetZ;
    const distH = Math.hypot(dxH, dzH);
    const minRimDist = TOWER_HOLE_RADIUS + r * 0.85;
    if (distH < minRimDist && distH > 0.0001) {
      const ux = dxH / distH;
      const uz = dzH / distH;
      pos.x = towerSweep.targetX + ux * minRimDist;
      pos.z = towerSweep.targetZ + uz * minRimDist;
      const vn = vel.x * ux + vel.z * uz;
      if (vn < 0) {
        vel.x -= vn * ux;
        vel.z -= vn * uz;
      }
    }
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
        obj.directPusher = true;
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

// 3) 全体の重厚物理ソルバー（プッシャー搬送・摩擦減衰・3D剛体/球面衝突・うろこ重なり・タワー追従）
function resolveObjectCollisions(subDt, pusherFrontZ, pusherVz) {
  const n = activeObjects.length;
  pinboardObjects.length = 0;
  deckObjects.length = 0;

  // ステップA: ピンボード処理 ＆ ピンボード出口から上段プッシャーへの確実な送り出し
  for (let i = 0; i < n; i++) {
    const obj = activeObjects[i];
    const pos = obj.body.position;
    const vel = obj.body.velocity;

    if (obj.inPinboard) {
      // ピンボード下端 (Y <= PUSHER_TOP_Y + 0.42) に到達したら、上段プッシャー上の既存メダル群の上空へ
      // 落下エネルギーを保ったまま送り出し、実際の着地瞬間に硬質な金属音＆極小バウンドで定着させる
      if (pos.y <= PUSHER_TOP_Y + 0.42) {
        obj.inPinboard = false;
        const landingZ = SCRAPER_FRONT_Z + obj.radius + 0.06 + Math.random() * 0.22;
        let maxExistingTopY = PUSHER_TOP_Y;
        for (let k = 0; k < n; k++) {
          const other = activeObjects[k];
          if (other === obj || other.inPinboard || other.inHoleDrop) continue;
          const op = other.body.position;
          if (op.y >= PUSHER_TOP_Y - 0.1 && op.z <= pusherFrontZ) {
            if (Math.hypot(op.x - pos.x, op.z - landingZ) < (obj.radius + other.radius) * 1.15) {
              const topY = op.y + other.halfH;
              if (topY > maxExistingTopY) maxExistingTopY = topY;
            }
          }
        }
        pos.y = Math.max(pos.y, maxExistingTopY + obj.halfH + COIN_HEIGHT * 0.65);
        pos.z = landingZ;
        vel.x *= 0.28;
        vel.y = Math.min(-5.8, vel.y * 0.72);
        vel.z = 1.15 + Math.random() * 0.65;
        obj.gradX = Math.max(-0.22, Math.min(0.22, -vel.x * 0.05));
        obj.gradZ = -0.26;
        obj.grounded = false;
        obj.didBounce = false;
        obj.edgeDropping = false;
        obj.fallPitch = 0;
        obj.fallPitchVel = 0;
        obj.slideMomentumTimer = 0.065;
        applyDeckCoinOrientation(obj, obj.gradX, obj.gradZ);
      } else {
        updatePinboardCoin(obj, subDt);
        pinboardObjects.push(obj);
        continue;
      }
    }

    if (obj.slideMomentumTimer > 0) {
      obj.slideMomentumTimer = Math.max(0, obj.slideMomentumTimer - subDt);
    }
    if (obj.collapseCascadeTimer > 0) {
      obj.collapseCascadeTimer = Math.max(0, obj.collapseCascadeTimer - subDt);
    }

    // タワー出現ハッチ開放中(OPEN_HOLE)に穴エリア内にある下段コインを穴の中へ吸い込んで落下させる
    if (towerSweep.phase === 'OPEN_HOLE' && pos.y < PUSHER_TOP_Y - 0.05) {
      const distH = Math.hypot(pos.x - towerSweep.targetX, pos.z - towerSweep.targetZ);
      if (obj.inHoleDrop || distH < TOWER_HOLE_RADIUS + obj.radius * 0.85) {
        obj.inHoleDrop = true;
        obj.inTower = false;
        obj.grounded = false;
        pos.x += (towerSweep.targetX - pos.x) * 7.5 * subDt;
        pos.z += (towerSweep.targetZ - pos.z) * 7.5 * subDt;
        vel.x *= 0.5;
        vel.z *= 0.5;
        vel.y = Math.min(vel.y - 42.0 * subDt, -6.5);
        continue;
      }
    }

    obj.pushed = false;
    obj.directPusher = false;
    obj.stepDx = 0;
    obj.stepDz = 0;
    obj.orbSlopeGradX = 0;
    obj.orbSlopeGradZ = 0;
    obj.cosYaw = Math.cos(obj.yaw || 0);
    obj.sinYaw = Math.sin(obj.yaw || 0);
    deckObjects.push(obj);

    const hasCoinBeneath = obj.supportCoins.length > 0;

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

    // 接地しているオブジェクトの金属摩擦減衰（プラスチックのように長く滑らず、重厚にキュッと止まる）
    if (obj.grounded) {
      if (obj.type === 'orb') {
        vel.x *= 0.976;
        vel.z *= 0.976;
        if (Math.abs(vel.x) < 0.014) vel.x = 0;
        if (Math.abs(vel.z) < 0.014) vel.z = 0;
      } else if (obj.collapseCascadeTimer > 0) {
        // タワー一斉倒壊の雪崩中：急ブレーキをかけず、手前エッジへ一気に流れ落ちる慣性を維持
        vel.x *= 0.968;
        vel.z *= 0.968;
        if (pos.y < PUSHER_TOP_Y - 0.15 && pos.z > FRONT_LIP_START_Z - 1.5) {
          vel.z += 5.8 * subDt;
        }
      } else if (obj.slidingOnSlope || obj.slideMomentumTimer > 0) {
        vel.x *= 0.78;
        vel.z *= 0.78;
      } else {
        const damp = hasCoinBeneath ? 0.18 : 0.36;
        vel.x *= damp;
        vel.z *= damp;
        const stopThresh = hasCoinBeneath ? 0.14 : 0.09;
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

  // ステップB: 奥(-Z)から手前(+Z)へ順番に並べて、同一層の水平衝突解決・3D球体オーブ衝突・プッシャー押し出し伝達
  deckObjects.sort((a, b) => a.body.position.z - b.body.position.z);
  const m = deckObjects.length;

  // 前方堆積抵抗 (frontResist) の事前計算パス：
  // 手前(+Z)に積み上がったコイン群の重さ・底面摩擦・手前上りリップの登り抵抗を奥(-Z)側へ累積伝播させる。
  // これにより「手前が重いほど真っ直ぐ前に進みにくく、抵抗の少ない両サイドへ逃げる」実機特有の挙動を再現する。
  for (let i = 0; i < m; i++) {
    const o = deckObjects[i];
    const po = o.body.position;
    if (o.inHoleDrop) {
      o.frontResist = 0;
      continue;
    }
    const baseR = o.inTower ? 18.0 : o.type === 'ingot' ? 3.8 : o.type === 'orb' ? 2.4 : 1.0;
    let resist = baseR + (o.stackLoad || 0) * 1.25;
    // 下段テーブル手前の上りリップ(FRONT_LIP)による「蓋」抵抗（エッジ直前で最大、落ちかけで減衰）
    if (po.y < PUSHER_TOP_Y - 0.15 && po.z > FRONT_LIP_START_Z - o.radius * 0.45 && po.z < FRONT_EDGE_Z + 0.15) {
      const lipStart = FRONT_LIP_START_Z - o.radius * 0.45;
      const lipPeak = FRONT_EDGE_Z - 0.18;
      let lipFactor = 0;
      if (po.z <= lipPeak) {
        lipFactor = Math.max(0, Math.min(1, (po.z - lipStart) / Math.max(0.1, lipPeak - lipStart)));
      } else {
        lipFactor = Math.max(0, 1 - (po.z - lipPeak) / 0.35);
      }
      resist += 2.6 * lipFactor * (1 + (o.stackLoad || 0) * 0.55);
    }
    o.frontResist = resist;
  }
  for (let i = m - 1; i >= 0; i--) {
    const A = deckObjects[i];
    if (A.inHoleDrop) continue;
    const pa = A.body.position;
    const maxLookZ = A.radius * 2.5 + 0.35;
    let addedResist = 0;
    for (let j = i + 1; j < m; j++) {
      const B = deckObjects[j];
      if (B.inHoleDrop) continue;
      const pb = B.body.position;
      const dz = pb.z - pa.z;
      if (dz > maxLookZ) break;
      if (Math.abs(pa.y - pb.y) > 0.65) continue;
      const dx = pb.x - pa.x;
      const sumR = A.radius + B.radius;
      if (Math.abs(dx) >= sumR * 1.08) continue;
      const distXZ = Math.hypot(dx, dz);
      if (distXZ < sumR * 1.15 && distXZ > 0.001) {
        const alignZ = dz / distXZ; // 正面にいるほど前方抵抗を強く受ける
        if (alignZ > 0.22) {
          addedResist += B.frontResist * alignZ * 0.48;
        }
      }
    }
    A.frontResist = Math.min(30.0, A.frontResist + addedResist);
  }

  // タワー土台リングの中心座標 (towerCenterX, towerCenterZ) と土台枚数を事前計算（タワー側面で押したコインが左右へ回り込む挙動用）
  let towerCenterX = 0;
  let towerCenterZ = 0;
  let towerBaseTotal = 0;
  for (let i = 0; i < m; i++) {
    const o = deckObjects[i];
    if (o.inTower && o.towerInitY <= BED_TOP_Y + COIN_HEIGHT * 1.8) {
      towerCenterX += o.body.position.x;
      towerCenterZ += o.body.position.z;
      towerBaseTotal++;
    }
  }
  if (towerBaseTotal > 0) {
    towerCenterX /= towerBaseTotal;
    towerCenterZ /= towerBaseTotal;
  }

  for (let iter = 0; iter < 4; iter++) {
    for (let i = 0; i < m; i++) {
      const A = deckObjects[i];
      if (A.inHoleDrop) continue;
      const pa = A.body.position;
      const va = A.body.velocity;

      for (let j = i + 1; j < m; j++) {
        const B = deckObjects[j];
        if (B.inHoleDrop) continue;
        const pb = B.body.position;

        const maxBoundR = (A.type === 'ingot' ? 0.82 : A.radius) + (B.type === 'ingot' ? 0.82 : B.radius);
        const dz = pb.z - pa.z;
        if (dz >= maxBoundR) break; // Zソート済みなのでこれ以上先は離れている

        const dx = pb.x - pa.x;
        if (Math.abs(dx) >= maxBoundR) continue;

        // バベル式螺旋タワーを構成しているメダル同士(A.inTower && B.inTower)は、
        // 円周方向に密に重なり合って噛み合っているため水平反発させず、初回イテレーションで押し出しフラグのみ伝播する
        if (A.inTower && B.inTower) {
          if (iter === 0 && A.pushed && dz > 0) {
            B.pushed = true;
          }
          continue;
        }
        // タワー一斉倒壊中：解放直後の雪崩メダルとまだ倒れ込み中のタワーメダルが異常に弾き合うのを防止
        if (
          towerCollapse.active &&
          ((A.inTower && B.collapseCascadeTimer > 0) || (B.inTower && A.collapseCascadeTimer > 0))
        ) {
          continue;
        }

        // --- 1) 球体オーブ (orb) が関与する3D球面接触・衝突解決 ---
        if (A.type === 'orb' || B.type === 'orb') {
          if (A.type === 'orb' && B.type === 'orb') {
            // オーブ同士の3D球対球衝突
            const dy = pb.y - pa.y;
            const dist3D = Math.hypot(dx, dy, dz);
            const minD = A.radius + B.radius;
            if (dist3D < minD && dist3D > 0.0001) {
              const pen = (minD - dist3D) * 0.85;
              const nx = dx / dist3D;
              const ny = dy / dist3D;
              const nz = dz / dist3D;
              if (A.pushed && dz > 0) B.pushed = true;
              const wB = A.pushed ? 0.85 : 0.5;
              const wA = 1 - wB;
              pa.x -= nx * pen * wA;
              pa.y = Math.max(BED_TOP_Y + A.radius, pa.y - ny * pen * wA * 0.3);
              pa.z -= nz * pen * wA;
              pb.x += nx * pen * wB;
              pb.y = Math.max(BED_TOP_Y + B.radius, pb.y + ny * pen * wB * 0.3);
              pb.z += nz * pen * wB;
            }
            continue;
          }

          // S: 球体オーブ, C: メダルまたはダイヤインゴット
          const S = A.type === 'orb' ? A : B;
          const C = A.type === 'orb' ? B : A;
          const ps = S.body.position;
          const pc = C.body.position;
          const vs = S.body.velocity;
          const vc = C.body.velocity;

          // Cのフットプリント（円盤または回転矩形）上のpsに対する最近接点 (qx, qz) と水平距離 uXZ
          const fp = getClosestPointOnFootprintXZ(C, ps.x, ps.z, fpTemp1);
          const cgx = C.gradX || 0;
          const cgz = C.gradZ || 0;
          const ycAtQ = pc.y + cgx * (fp.qx - pc.x) + cgz * (fp.qz - pc.z);
          const qy = Math.max(ycAtQ - C.halfH, Math.min(ycAtQ + C.halfH, ps.y));
          const uY = ps.y - qy; // > 0 ならオーブ中心の方がCより上、< 0 ならCがオーブ中心より上
          const dist3D = Math.hypot(fp.uXZ, uY);
          const R = S.radius;

          if (dist3D < R - 0.001) {
            const pen = R - dist3D;
            const invD = dist3D > 0.0001 ? 1 / dist3D : 0;
            // CからオーブSへ向かう3D単位法線 (nx, ny, nz)
            const nx = fp.ux * fp.uXZ * invD;
            const ny = uY * invD;
            const nz = fp.uz * fp.uXZ * invD;

            if (ny < -0.10) {
              // C（メダル/インゴット）が球体オーブの上半球〜赤道付近に乗っている場合：
              // 球面の3D法線に沿って外側へ押し出し、球面接線方向に傾けて重力で滑らかに滑り落とす
              let outX = -nx;
              let outZ = -nz;
              const outH = Math.hypot(outX, outZ);
              if (outH < 0.05) {
                const fallbackAngle = ((i * 7 + j * 13) % 16) * (Math.PI / 8);
                outX = Math.cos(fallbackAngle);
                outZ = Math.sin(fallbackAngle);
              } else {
                outX /= outH;
                outZ /= outH;
              }
              const pushH = Math.max(0.025, pen * 0.85);
              pc.x += outX * pushH;
              pc.y = Math.max(pc.y, ps.y + Math.abs(ny) * R + C.halfH * 0.5);
              pc.z += outZ * pushH;

              if (iter === 0) {
                vc.x += outX * 1.4;
                vc.z += outZ * 1.4;
                vs.x -= outX * 0.18;
                vs.z -= outZ * 0.18;
              }
              // 球面の接線勾配を記録し、Step Cでメダル/インゴットを球面に沿って自然に傾ける
              const clampNy = Math.max(0.38, -ny);
              C.orbSlopeGradX = (nx / clampNy) * 0.65;
              C.orbSlopeGradZ = (nz / clampNy) * 0.65;
              C.slidingOnSlope = true;
            } else if (ny <= 0.86) {
              // オーブ側面〜下半球頬部分とメダル/インゴットの水平接触：
              // その高さ uY における球面の正確な水平断面半径 reqUXZ = sqrt(R^2 - uY^2) で衝突解決する（見えない隙間ゼロ！）
              const reqUXZ = Math.sqrt(Math.max(0.02, R * R - uY * uY));
              const overlapXZ = reqUXZ - fp.uXZ;
              if (overlapXZ > 0.0015) {
                if (A.pushed && dz > 0) B.pushed = true;
                const isPushedPair = A.pushed || B.pushed;
                // AからBへ向かう水平単位ベクトル
                const abX = A === C ? fp.ux : -fp.ux;
                const abZ = A === C ? fp.uz : -fp.uz;

                if (isPushedPair) {
                  const corr = overlapXZ * 0.88;
                  pa.x -= abX * corr * 0.22;
                  pb.x += abX * corr * 0.78;
                  pa.z -= abZ * corr * 0.12;
                  pb.z += abZ * corr * 0.88;
                  if (B === S) {
                    vs.x += abX * 0.35;
                    vs.z = Math.max(vs.z, 0.85);
                  } else {
                    vs.x -= abX * 0.25;
                    vs.z = Math.max(vs.z, 0.65);
                  }
                } else {
                  // 質量比（オーブ 3.0, インゴット 4.5, コイン 1.0）に応じた自然な押し分け
                  const massS = 3.0;
                  const massC = C.type === 'ingot' ? 4.5 : 1.0;
                  const wS = massC / (massS + massC);
                  const wC = massS / (massS + massC);
                  const corr = overlapXZ * 0.65;
                  ps.x += fp.ux * corr * wS;
                  ps.z += fp.uz * corr * wS;
                  pc.x -= fp.ux * corr * wC;
                  pc.z -= fp.uz * corr * wC;
                  if (iter === 0) {
                    vs.x += fp.ux * corr * 2.2 * wS;
                    vs.z += fp.uz * corr * 2.2 * wS;
                  }
                }
              }
            }
          }
          continue;
        }

        // --- 2) メダル (coin) および ダイヤインゴット (ingot) 同士の衝突判定 ---
        const contact = computeHorizontalContactXZ(A, B);
        if (!contact || contact.overlapXZ <= 0.0015) continue;

        const { overlapXZ, nx, nz, distXZ, torqueA, torqueB } = contact;

        // 中心Y座標の差だけでなく、サポート関係(supportCoins)および傾いた接触エッジの実寸高さも考慮して
        // 「横並び衝突」か「上下・うろこ重なり」かを厳密に判定する！
        const botA = pa.y - A.halfH;
        const topA = pa.y + A.halfH;
        const botB = pb.y - B.halfH;
        const topB = pb.y + B.halfH;
        const minHalfH = Math.min(A.halfH, B.halfH);
        const stackOverlapMargin = minHalfH * 1.35;

        const rimSpanA = Math.min(A.radius, distXZ * 0.65);
        const rimSpanB = Math.min(B.radius, distXZ * 0.65);
        const botATowardB = botA + ((A.gradX || 0) * nx + (A.gradZ || 0) * nz) * rimSpanA;
        const topBTowardA = topB - ((B.gradX || 0) * nx + (B.gradZ || 0) * nz) * rimSpanB;
        const botBTowardA = botB - ((B.gradX || 0) * nx + (B.gradZ || 0) * nz) * rimSpanB;
        const topATowardB = topA + ((A.gradX || 0) * nx + (A.gradZ || 0) * nz) * rimSpanA;

        const aOnTopOfB =
          botA >= topB - stackOverlapMargin ||
          (A.supportCoins.includes(B) && pa.y > pb.y + minHalfH * 0.22) ||
          (pa.y > pb.y + minHalfH * 0.28 && botATowardB >= topBTowardA - minHalfH * 0.95);
        const bOnTopOfA =
          botB >= topA - stackOverlapMargin ||
          (B.supportCoins.includes(A) && pb.y > pa.y + minHalfH * 0.22) ||
          (pb.y > pa.y + minHalfH * 0.28 && botBTowardA >= topATowardB - minHalfH * 0.95);

        const pushedTowerContact =
          (A.pushed || B.pushed) &&
          A.inTower !== B.inTower &&
          Math.min(pa.y, pb.y) <= BED_TOP_Y + COIN_HEIGHT * 1.6;

        // 上下・うろこ状に重なっているペア（aOnTopOfB または bOnTopOfA）：
        // 押されていない時は水平反発を一切行わず重なり状態を保持し、
        // 奥側から押された時のみ「うろこ重なり量(約42%)」を維持したまま前方へ押し出し力を伝達する！
        if ((aOnTopOfB || bOnTopOfA) && !pushedTowerContact) {
          if (A.pushed && dz > 0) {
            B.pushed = true;
          }
          const isShinglePair = Math.abs(pa.y - pb.y) < (A.halfH + B.halfH) * 0.92;
          if (isShinglePair && (A.pushed || B.pushed) && !A.inTower && !B.inTower) {
            const shingleAllowOverlap = (A.radius + B.radius) * 0.42;
            if (overlapXZ > shingleAllowOverlap) {
              const excess = (overlapXZ - shingleAllowOverlap) * 0.85;
              const onLower = pb.y < PUSHER_TOP_Y - 0.15;
              const resistB = B.frontResist || 1.0;
              const jam = onLower ? Math.min(0.65, Math.max(0, (resistB - 2.0) / (resistB + 5.5))) : 0;
              const fwdZ = 0.88 * (1.0 - jam * 0.40);
              const backZ = 1.0 - fwdZ;
              pa.x -= nx * excess * (0.14 + jam * 0.28);
              pb.x += nx * excess * (0.86 + jam * 0.24);
              if (jam > 0.05) {
                const outSign =
                  Math.abs(pb.x) > 0.35
                    ? Math.sign(pb.x)
                    : Math.abs(nx) > 0.08
                      ? Math.sign(nx)
                      : (i + j) % 2 === 0
                        ? 1
                        : -1;
                const openFactor = pb.z > currentSideGuardMaxZ ? 1.0 : 0.38;
                pb.x += outSign * excess * jam * 0.34 * openFactor;
              }
              pa.z -= nz * excess * backZ;
              pb.z += nz * excess * fwdZ;
            }
          }
          continue;
        }

        if ((!aOnTopOfB && !bOnTopOfA) || pushedTowerContact) {
          // 奥側(A)がプッシャーやスクレーパーから押されている場合、前側(B)へ押し出し状態を伝播
          if (A.pushed && dz > 0) {
            B.pushed = true;
          }

          const isPushedPair = A.pushed || B.pushed;
          const massA = A.type === 'ingot' ? 4.5 : 1.0;
          const massB = B.type === 'ingot' ? 4.5 : 1.0;
          const loadB = B.stackLoad || 0;
          const loadA = A.stackLoad || 0;
          const onLowerDeck = pa.y < PUSHER_TOP_Y - 0.15;

          // プッシャー/スクレーパーによる圧縮時、またはピンボード・上段からの着地スライド時に、
          // 後ろのコイン(A)の先端が前のコイン(B)の背へ滑らかにせり上がる（うろこ重なり遷移）
          // ※下段ではまず水平の押し合い・横逃げを優先し、逃げ場なく強く圧縮された時に乗り上がる
          const pushClimbOverlap = onLowerDeck ? 0.0058 : 0.0034;
          const pushClimbDzRatio = onLowerDeck ? 0.36 : 0.25;
          const canClimbShingle =
            iter === 0 &&
            !A.inTower &&
            !B.inTower &&
            A.type === 'coin' &&
            B.type === 'coin' &&
            dz > (A.radius + B.radius) * pushClimbDzRatio &&
            loadA < 0.85 &&
            loadB < 1.8 &&
            ((A.pushed && overlapXZ > pushClimbOverlap) || (A.slideMomentumTimer > 0 && overlapXZ > 0.0018));

          if (canClimbShingle) {
            const targetClimbY = pb.y + (A.halfH + B.halfH) * 0.66;
            pa.y = Math.max(pa.y, targetClimbY);
            A.gradX = nx * 0.16;
            A.gradZ = nz * 0.16;
            if (!A.supportCoins.includes(B)) {
              A.supportCoins.push(B);
            }
            // Aの先端がBの縁にしっかり掛かる距離まで前進を許容してStep Cの3D傾斜面サポートへ引き継ぐ
            const minEntryOverlap = (A.radius + B.radius) * 0.09;
            if (overlapXZ < minEntryOverlap) {
              const stepIn = Math.min(0.035, minEntryOverlap - overlapXZ);
              pa.x += nx * stepIn * 0.7;
              pa.z += nz * stepIn * 0.7;
            }
            if (va.y < 0) va.y = 0;
            continue;
          }

          if (isPushedPair) {
            const corr = overlapXZ * 0.90;

            if (!A.inTower && B.inTower) {
              // 通常のコイン(A)が20段(180枚)の重厚なコインタワー(B)を背後から押した時：
              // タワーの大質量による強い摩擦抵抗でタワー(B)はわずかにしか前進せず、
              // 押したコイン(A)がタワー円筒側面に沿って左右(±X)へググッと押し分けられて横にずれる！
              const relTowerX = pa.x - towerCenterX;
              const sideSign =
                Math.abs(relTowerX) > 0.02
                  ? Math.sign(relTowerX)
                  : Math.abs(dx) > 0.005
                    ? -Math.sign(dx)
                    : (i + j) % 2 === 0
                      ? 1
                      : -1;
              const wedgeMag = Math.max(Math.abs(nx), 0.68);
              pa.x += sideSign * wedgeMag * corr * 1.15;
              pa.z -= nz * corr * 0.84;
              pb.x += nx * corr * 0.04;
              pb.z += nz * corr * 0.16;
              va.x = sideSign * Math.max(Math.abs(va.x), 1.45);
            } else if (A.inTower && !B.inTower) {
              // 重厚なタワー(A)が前方・側方の単体コイン(B)を押し退ける時：
              pa.x -= nx * corr * 0.05;
              pa.z -= nz * corr * 0.06;
              pb.x += nx * corr * 0.95;
              pb.z += nz * corr * 0.94;
            } else if (loadB > loadA + 1.0) {
              // 前方のコイン(B)の上に重いスタックが乗っている場合：
              // 重いBは動きにくく、後ろから押した軽いコイン(A)が横(±X)へ逃げるようにずれる
              const heavyRatio = Math.min(0.82, (loadB - loadA) / (loadB + 2.0));
              const forwardShare = 0.85 * (1.0 - heavyRatio * 0.72);
              const backShare = 1.0 - forwardShare;
              const sideSign = Math.abs(nx) > 0.05 ? -Math.sign(nx) : (i + j) % 2 === 0 ? 1 : -1;
              const wedgeX = Math.max(Math.abs(nx), 0.52) * sideSign;
              pa.x += wedgeX * corr * (0.45 + heavyRatio * 0.65);
              pb.x += nx * corr * (1.0 - heavyRatio) * 0.35;
              pa.z -= nz * corr * backShare;
              pb.z += nz * corr * forwardShare;
            } else if (loadA > loadB + 1.0) {
              // 奥側の重いスタック(A)が前方の軽いコイン(B)を押す場合：
              pa.x -= nx * corr * 0.12;
              pb.x += nx * corr * 0.88;
              pa.z -= nz * corr * 0.08;
              pb.z += nz * corr * 0.92;
            } else if (onLowerDeck) {
              // 下段テーブル上：手前の堆積重量＋上りリップによる前方抵抗(frontResist)が高いほど
              // まっすぐ前(+Z)に進みにくくなり、抵抗の少ない両サイド(±X)へくさび状に力が逃げる（実機準拠）
              const resistB = B.frontResist || 1.0;
              const jamRatio = Math.min(0.76, Math.max(0, (resistB - 1.5) / (resistB + 4.8)));
              const baseForward = massA >= massB ? 0.86 : 0.70;
              const forwardShare = baseForward * (1.0 - jamRatio * 0.54);
              const backShare = 1.0 - forwardShare;

              // 1) 接触法線(nx)に沿った自然な横押し分け（前方が詰まるほど横ズレを強める）
              pa.x -= nx * corr * (0.24 + jamRatio * 0.56);
              pb.x += nx * corr * (0.76 + jamRatio * 0.38);

              // 2) 前方堆積によるポアソン的な側方逃げ（特にサイドガードより手前の開放エリアで顕著）
              if (jamRatio > 0.05) {
                const outSign =
                  Math.abs(pb.x) > 0.35
                    ? Math.sign(pb.x)
                    : Math.abs(nx) > 0.10
                      ? Math.sign(nx)
                      : (i + j) % 2 === 0
                        ? 1
                        : -1;
                const openSideMult = pb.z > currentSideGuardMaxZ ? 1.0 : 0.42;
                const edgeOpenness = 0.45 + 0.55 * Math.min(1, Math.abs(pb.x) / (TABLE_HALF_W * 0.85));
                const sideEscape = corr * jamRatio * openSideMult * edgeOpenness;
                const aWedgeSign =
                  Math.abs(nx) > 0.12
                    ? -Math.sign(nx)
                    : Math.abs(pa.x) > 0.35
                      ? Math.sign(pa.x)
                      : outSign;
                pa.x += aWedgeSign * sideEscape * 0.46;
                pb.x += outSign * sideEscape * 0.58;
              }

              pa.z -= nz * corr * backShare;
              pb.z += nz * corr * forwardShare;
            } else {
              // 上段プッシャー上（左右固定壁あり）：インゴットの重みも考慮した通常の前進配分
              const forwardShare = massA >= massB ? 0.88 : 0.72;
              const backShare = 1.0 - forwardShare;
              pa.x -= nx * corr * (backShare * 2.2);
              pb.x += nx * corr * (1.0 - backShare * 2.2);
              pa.z -= nz * corr * backShare;
              pb.z += nz * corr * forwardShare;
            }

            // インゴットの端が押された時はトルクに応じて自然なヨー回転 (yaw) を発生させる
            if (A.type === 'ingot' && Math.abs(torqueA) > 0.001) {
              A.yaw += torqueA * corr * 0.35;
              A.cosYaw = Math.cos(A.yaw);
              A.sinYaw = Math.sin(A.yaw);
            }
            if (B.type === 'ingot' && Math.abs(torqueB) > 0.001) {
              B.yaw += torqueB * corr * 0.35;
              B.cosYaw = Math.cos(B.yaw);
              B.sinYaw = Math.sin(B.yaw);
            }
          } else if (overlapXZ > 0.0025) {
            // 押されていないオブジェクト同士：質量＋積層荷重比に応じた滑らかな分離
            const effMassA = A.inTower ? 25.0 : massA * (1 + (A.stackLoad || 0) * 0.8);
            const effMassB = B.inTower ? 25.0 : massB * (1 + (B.stackLoad || 0) * 0.8);
            const invMassSum = 1 / (effMassA + effMassB);
            const wA = effMassB * invMassSum;
            const wB = effMassA * invMassSum;
            const sepFactor =
              A.collapseCascadeTimer > 0 && B.collapseCascadeTimer > 0 ? 0.24 : 0.55;
            const corr = (overlapXZ - 0.0015) * sepFactor;
            pa.x -= nx * corr * wA;
            pb.x += nx * corr * wB;
            pa.z -= nz * corr * wA;
            pb.z += nz * corr * wB;

            if (A.type === 'ingot' && Math.abs(torqueA) > 0.001) {
              A.yaw += torqueA * corr * 0.20;
              A.cosYaw = Math.cos(A.yaw);
              A.sinYaw = Math.sin(A.yaw);
            }
            if (B.type === 'ingot' && Math.abs(torqueB) > 0.001) {
              B.yaw += torqueB * corr * 0.20;
              B.cosYaw = Math.cos(B.yaw);
              B.sinYaw = Math.sin(B.yaw);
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

  // ステップB.5: バベル式螺旋タワー土台リングおよび高層スタックの一体摩擦結合
  // 1) 螺旋タワーの土台1周分(y <= BED_TOP_Y + COIN_HEIGHT * 1.8)のメダルの一部が押された時、
  //    タワー全体の重厚な慣性・底面摩擦を考慮して土台リング全体を重々しく前進させる
  if (!towerCollapse.active) {
    let towerPushedCount = 0;
    let towerDirectPusherCount = 0;
    let towerSumDx = 0;
    let towerSumDz = 0;
    let towerMaxDz = 0;
    for (let i = 0; i < m; i++) {
      const o = deckObjects[i];
      if (o.inTower && o.pushed && o.stepDz > 0.0002 && o.towerInitY <= BED_TOP_Y + COIN_HEIGHT * 2.2) {
        towerPushedCount++;
        if (o.directPusher) towerDirectPusherCount++;
        towerSumDx += o.stepDx;
        towerSumDz += o.stepDz;
        if (o.stepDz > towerMaxDz) towerMaxDz = o.stepDz;
      }
    }
    if (towerPushedCount > 0) {
      // 土台全周(9枚)の摩擦抵抗で割り、少数のコインに押された時はほとんど動かず周囲のコインが横へ逸れ、
      // 多数のコインが一斉に背面から押し込んだ時だけズシッと重厚に前進する
      const effectiveBase = Math.max(7, towerBaseTotal);
      const heavyScale =
        towerDirectPusherCount > 0
          ? 0.90
          : Math.min(0.68, 0.25 + towerPushedCount * 0.09);
      const baseDx = (towerSumDx / effectiveBase) * heavyScale * 0.55;
      const baseDz =
        towerDirectPusherCount > 0
          ? towerMaxDz * 0.95
          : (towerSumDz / effectiveBase) * heavyScale;
      for (let i = 0; i < m; i++) {
        const o = deckObjects[i];
        if (o.inTower && o.towerInitY <= BED_TOP_Y + COIN_HEIGHT * 1.65) {
          o.pushed = true;
          const ddx = baseDx - o.stepDx;
          const ddz = baseDz - o.stepDz;
          o.body.position.x += ddx;
          o.body.position.z += ddz;
          o.stepDx += ddx;
          o.stepDz += ddz;
        }
      }
    }
  }

  // 2) 一般の高層スタック(stackLoad >= 2.5)の土台同士の摩擦結合（該当オブジェクトのみ抽出してO(k^2)で処理）
  highStackBuffer.length = 0;
  for (let i = 0; i < m; i++) {
    const o = deckObjects[i];
    if ((o.stackLoad || 0) >= 2.5) {
      highStackBuffer.push(o);
    }
  }
  const hsLen = highStackBuffer.length;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < hsLen; i++) {
      const A = highStackBuffer[i];
      const pa = A.body.position;
      for (let j = i + 1; j < hsLen; j++) {
        const B = highStackBuffer[j];
        if (!A.pushed && !B.pushed) continue;
        if (A.stepDz <= 0.0005 && B.stepDz <= 0.0005) continue;

        const pb = B.body.position;
        if (Math.abs(pa.y - pb.y) > COIN_HEIGHT * 0.45) continue;
        const dx = pb.x - pa.x;
        const dz = pb.z - pa.z;
        const maxTouch = (A.radius + B.radius) * 1.08;
        if (Math.abs(dx) >= maxTouch || Math.abs(dz) >= maxTouch) continue;
        if (Math.hypot(dx, dz) < maxTouch) {
          A.pushed = true;
          B.pushed = true;
          const avgDx = (A.stepDx + B.stepDx) * 0.5;
          const targetDz = (A.stepDz + B.stepDz) * 0.5;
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

  // ステップB.8: バベル式メダルタワーの一斉倒壊・雪崩崩落ソルバー
  // 手前から少しずつ削れるのではなく、エッジ臨界点に達した瞬間にタワー全体が前傾倒壊し、
  // 上段から土台奥側まで一気に雪崩のように崩れ落ちるリアルな物理挙動を実現する
  towerCoinsBuffer.length = 0;
  if (towerSweep.phase === 'IDLE') {
    for (let i = 0; i < m; i++) {
      const o = deckObjects[i];
      if (o.inTower) {
        towerCoinsBuffer.push(o);
      }
    }
  }
  const tcLen = towerCoinsBuffer.length;
  if (tcLen === 0) {
    if (towerCollapse.active || towerCollapse.preLean > 0 || towerCollapse.isTallTower) {
      resetTowerCollapse();
    }
  } else if (!towerCollapse.active) {
    let baseCount = 0;
    let sumX = 0;
    let sumZ = 0;
    let frontZ = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    let maxInitY = BED_TOP_Y;
    for (let i = 0; i < tcLen; i++) {
      const o = towerCoinsBuffer[i];
      const po = o.body.position;
      if (o.towerInitY > maxInitY) maxInitY = o.towerInitY;
      if (o.towerBaseLayer || o.towerInitY <= BED_TOP_Y + COIN_HEIGHT * 1.8) {
        sumX += po.x;
        sumZ += po.z;
        baseCount++;
      }
      if (po.z > frontZ) frontZ = po.z;
      if (po.x < minX) minX = po.x;
      if (po.x > maxX) maxX = po.x;
    }

    // 8段以上 (最上段の高さ >= 7.8段分) のみ一斉倒壊の対象とし、7段以下は手前から少しずつ自然に崩れる挙動にする
    const isTall = maxInitY - BED_TOP_Y >= COIN_HEIGHT * 7.8;
    towerCollapse.isTallTower = isTall;

    if (isTall) {
      if (baseCount === 0) {
        for (let i = 0; i < tcLen; i++) {
          sumX += towerCoinsBuffer[i].body.position.x;
          sumZ += towerCoinsBuffer[i].body.position.z;
        }
        baseCount = tcLen;
      }
      const cx = sumX / baseCount;
      const cz = sumZ / baseCount;

      // 臨界点判定：一番手前のコインが大きくせり出して落ちるタイミングでタワー全体を一斉倒壊！
      const triggerZ = FRONT_EDGE_Z + 0.45;
      const hitFront = frontZ >= triggerZ;
      const hitLeft = minX <= -(TABLE_HALF_W + 0.45);
      const hitRight = maxX >= TABLE_HALF_W + 0.45;

      if (hitFront || hitLeft || hitRight) {
        let dirX = 0;
        let dirZ = 1;
        let pivotX = cx;
        let pivotZ = Math.min(FRONT_EDGE_Z - 0.04, cz + TOWER_SPIRAL_RADIUS * 0.55);

        if (hitFront) {
          // 基本は手前(+Z)へ倒壊しつつ、わずかな左右傾き揺らぎを付与
          dirX = (Math.random() - 0.5) * 0.22;
          dirZ = 1.0;
        } else if (hitLeft) {
          dirX = -0.92;
          dirZ = 0.38;
          pivotX = Math.max(-TABLE_HALF_W + 0.06, cx - TOWER_SPIRAL_RADIUS * 0.48);
          pivotZ = cz;
        } else {
          dirX = 0.92;
          dirZ = 0.38;
          pivotX = Math.min(TABLE_HALF_W - 0.06, cx + TOWER_SPIRAL_RADIUS * 0.48);
          pivotZ = cz;
        }
        const dLen = Math.hypot(dirX, dirZ) || 1;
        dirX /= dLen;
        dirZ /= dLen;

        const towerHeight = Math.max(COIN_HEIGHT * 2, maxInitY - BED_TOP_Y);
        towerCollapse.active = true;
        towerCollapse.pivotX = pivotX;
        towerCollapse.pivotY = BED_TOP_Y;
        towerCollapse.pivotZ = pivotZ;
        towerCollapse.dirX = dirX;
        towerCollapse.dirZ = dirZ;
        towerCollapse.angle = 0.05;
        towerCollapse.angVel = 0.95 + Math.min(0.65, towerHeight * 0.22);
        towerCollapse.preLean = 0;
        towerCollapse.elapsed = 0;

        // 各メダルのヒンジ相対座標と、一斉崩壊時の解放角度（上段・手前側から下段・奥側へ0.15秒ほどで一気に波及）を記録
        for (let i = 0; i < tcLen; i++) {
          const o = towerCoinsBuffer[i];
          const po = o.body.position;
          o.collapseRelX = po.x - pivotX;
          o.collapseRelY = Math.max(o.halfH, po.y - BED_TOP_Y);
          o.collapseRelZ = po.z - pivotZ;

          const hNorm = Math.max(0, Math.min(1, (o.towerInitY - BED_TOP_Y) / towerHeight));
          const forwardProj = ((po.x - cx) * dirX + (po.z - cz) * dirZ) / TOWER_SPIRAL_RADIUS;
          const fNorm = Math.max(0, Math.min(1, forwardProj * 0.5 + 0.5));
          o.collapseHeightNorm = hNorm;
          // 全体が約12°傾いたあたりから構造が一気にほどけ、約26°までに全段が一斉に崩落開始する
          o.collapseReleaseAngle =
            0.20 + (1 - hNorm) * 0.11 + (1 - fNorm) * 0.10 + Math.random() * 0.045;
        }

        cameraShakeIntensity = Math.max(cameraShakeIntensity, 0.24);
      }
    }
  } else {
    // 一斉倒壊フェーズ進行中：重力トルクによる剛体前傾加速 → 順次一気に雪崩解放
    const gravityAccel = 7.2 + Math.sin(Math.min(Math.PI * 0.48, towerCollapse.angle + 0.22)) * 18.5;
    towerCollapse.angVel = Math.min(8.2, towerCollapse.angVel + gravityAccel * subDt);
    towerCollapse.angle += towerCollapse.angVel * subDt;
    towerCollapse.elapsed += subDt;

    const theta = towerCollapse.angle;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const dirX = towerCollapse.dirX;
    const dirZ = towerCollapse.dirZ;
    const px = towerCollapse.pivotX;
    const py = towerCollapse.pivotY;
    const pz = towerCollapse.pivotZ;
    const omega = towerCollapse.angVel;

    // 回転軸: up(0,1,0) × dir(dirX,0,dirZ) = (dirZ, 0, -dirX)
    tempCollapseAxis.set(dirZ, 0, -dirX);
    tempQuatTilt.setFromAxisAngle(tempCollapseAxis, theta);

    let remaining = 0;
    for (let i = 0; i < tcLen; i++) {
      const o = towerCoinsBuffer[i];
      const po = o.body.position;
      const vo = o.body.velocity;

      const s = o.collapseRelX * dirX + o.collapseRelZ * dirZ;
      const t = o.collapseRelX * dirZ - o.collapseRelZ * dirX;
      const y = o.collapseRelY;

      const sRot = s * cosT + y * sinT;
      const yRot = -s * sinT + y * cosT;

      const newX = px + sRot * dirX + t * dirZ;
      const newZ = pz + sRot * dirZ - t * dirX;
      const overDeck = newZ <= FRONT_EDGE_Z && Math.abs(newX) <= TABLE_HALF_W;
      const newY = overDeck ? Math.max(BED_TOP_Y + o.halfH, py + yRot) : py + yRot;

      po.x = newX;
      po.y = newY;
      po.z = newZ;

      // 螺旋本来の微小傾斜にタワー全体の倒れ込み角を合成
      applyDeckCoinOrientation(o, o.towerGradX || 0, o.towerGradZ || 0);
      tempQuat.set(o.body.quaternion.x, o.body.quaternion.y, o.body.quaternion.z, o.body.quaternion.w);
      tempQuat.premultiply(tempQuatTilt);
      tempQuat.normalize();
      o.body.quaternion.set(tempQuat.x, tempQuat.y, tempQuat.z, tempQuat.w);

      // 解放条件に達したメダルを一斉にタワー結合から解き放ち、倒れ込みの勢い＋雪崩推進力で一気に崩落させる！
      const shouldRelease =
        theta >= o.collapseReleaseAngle ||
        newZ > FRONT_EDGE_Z + 0.18 ||
        Math.abs(newX) > TABLE_HALF_W + 0.18 ||
        towerCollapse.elapsed > 0.38;

      if (shouldRelease) {
        o.inTower = false;
        o.grounded = false;
        o.didBounce = false;
        o.edgeDropping = true;
        o.fallPitch = Math.min(1.15, theta + 0.10 + Math.random() * 0.14);
        o.fallPitchVel = 2.8 + Math.random() * 4.2;
        o.slideMomentumTimer = 0.25;
        o.collapseCascadeTimer = 0.62 + Math.random() * 0.26;

        // 剛体回転の接線速度 (sDot = omega * yRot, yDot = -omega * sRot) + 下段奥側まで一気に引きずり込む雪崩推進力
        const hNorm = o.collapseHeightNorm || 0;
        const sDot = omega * Math.max(0.15, yRot);
        const yDot = -omega * sRot;
        const avalancheFwd = Math.max(3.6 + hNorm * 1.4, sDot * 0.95 + 2.1 + hNorm * 1.5);

        // 中空円筒が崩れて広がる自然な放射散らばり
        const radAngle = Math.atan2(o.collapseRelZ, o.collapseRelX);
        const spread = (0.35 + Math.random() * 0.75) * (0.55 + hNorm * 0.75);

        vo.x = dirX * avalancheFwd + Math.cos(radAngle) * spread + (Math.random() - 0.5) * 0.7;
        vo.z = dirZ * avalancheFwd + Math.sin(radAngle) * spread * 0.35;
        vo.y = Math.min(-0.5, yDot * 0.55 - 0.9 - Math.random() * 0.8);
      } else {
        vo.set(0, 0, 0);
        o.grounded = true;
        remaining++;
      }
    }

    if (remaining === 0) {
      resetTowerCollapse();
    }
  }

  // ステップC: 3D多点接触面・剛体傾きソルバー（底面高さ順で下層から上層へ厳密に計算）
  deckObjects.sort((a, b) => {
    if (a.inTower && b.inTower) return a.towerInitY - b.towerInitY;
    return (a.body.position.y - a.halfH) - (b.body.position.y - b.halfH);
  });

  for (let i = 0; i < m; i++) {
    const obj = deckObjects[i];
    obj.stackLoad = 0;
    obj.supportCoins.length = 0;
    obj.slidingOnSlope = false;
    const gx = obj.gradX || 0;
    const gz = obj.gradZ || 0;
    obj.normScale = Math.sqrt(1 + gx * gx + gz * gz);
  }

  for (let g = 0; g < supportGrid.length; g++) {
    supportGrid[g].length = 0;
  }

  for (let i = 0; i < m; i++) {
    const A = deckObjects[i];
    if (towerCollapse.active && A.inTower) continue;
    const pa = A.body.position;
    const va = A.body.velocity;
    const r = A.radius;
    const h = A.halfH;

    const overUpper =
      pa.z <= pusherFrontZ &&
      pa.y >= PUSHER_TOP_Y - 0.14 &&
      Math.abs(pa.x) <= TABLE_HALF_W;

    const towerEdgeAllow = A.inTower && towerCollapse.isTallTower && !towerCollapse.active ? 0.52 : 0;
    const overLower =
      !overUpper &&
      !A.inHoleDrop &&
      pa.z <= FRONT_EDGE_Z + towerEdgeAllow &&
      pa.y >= (A.inTower && towerSweep.phase === 'RISE_TOWER' ? -10.0 : -0.25) &&
      Math.abs(pa.x) <= TABLE_HALF_W + towerEdgeAllow;

    let deckY = -999;
    if (overUpper) {
      deckY = PUSHER_TOP_Y;
    } else if (overLower) {
      deckY = BED_TOP_Y;
    }

    // 自分より下にあり水平方向に重なっている下層オブジェクト群を空間グリッドから収集
    lowersBuffer.length = 0;
    const lowers = lowersBuffer;
    if (deckY > -100) {
      const botA = pa.y - h;
      const boundRA = A.type === 'ingot' ? 0.82 : r;
      const rawCx = Math.floor((pa.x - GRID_MIN_X) * INV_GRID_CELL);
      const cx = rawCx < 0 ? 0 : rawCx >= GRID_COLS ? GRID_COLS - 1 : rawCx;
      const rawCz = Math.floor((pa.z - GRID_MIN_Z) * INV_GRID_CELL);
      const cz = rawCz < 0 ? 0 : rawCz >= GRID_ROWS ? GRID_ROWS - 1 : rawCz;
      const minGx = cx > 0 ? cx - 1 : 0;
      const maxGx = cx < GRID_COLS - 1 ? cx + 1 : GRID_COLS - 1;
      const minGz = cz > 0 ? cz - 1 : 0;
      const maxGz = cz < GRID_ROWS - 1 ? cz + 1 : GRID_ROWS - 1;

      for (let gz = minGz; gz <= maxGz; gz++) {
        const rowOffset = gz * GRID_COLS;
        for (let gx = minGx; gx <= maxGx; gx++) {
          const cell = supportGrid[rowOffset + gx];
          const cellLen = cell.length;
          for (let j = 0; j < cellLen; j++) {
            const B = cell[j];
            const pb = B.body.position;
            const boundRB = B.type === 'ingot' ? 0.82 : B.radius;
            const dx = pa.x - pb.x;
            const dz = pa.z - pb.z;
            const sumR = boundRA + boundRB;
            if (Math.abs(dx) >= sumR || Math.abs(dz) >= sumR) continue;
            const distXZ = Math.hypot(dx, dz);
            if (distXZ >= sumR) continue;

            if (A.inTower && B.inTower) {
              const dyRest = A.towerInitY - B.towerInitY;
              if (dyRest >= COIN_HEIGHT * 0.55 && dyRest <= COIN_HEIGHT * 1.45) {
                lowers.push(B);
              }
              continue;
            }

            const topB = pb.y + B.halfH;
            const minHalfH = Math.min(h, B.halfH);
            // Aの底面(botA)がBの上面付近より下にある場合（＝横並びで側面同士が接している場合）は下層サポートに含めない！
            if (botA < topB - minHalfH * 1.55 && pa.y <= pb.y + minHalfH * 0.25) continue;
            // 同一層付近で外周がわずかに触れているだけのものは除外
            if (pa.y - pb.y < (h + B.halfH) * 0.22 && distXZ > (r + B.radius) * 0.98) continue;

            lowers.push(B);
          }
        }
      }
    }

    let supportY = -999;
    let targetGradX = 0;
    let targetGradZ = 0;
    let supportCoin = null;
    let centerSupported = true;
    let stepHeightDiff = 0;

    // 7段以下は手前エッジに達したメダルから少しずつ自然に崩落させ、
    // 8段以上はステップB.8でタワー全体を一斉倒壊させる（盤面外の安全弁のみ判定）
    if (
      A.inTower &&
      towerSweep.phase === 'IDLE' &&
      (!overLower || (!towerCollapse.isTallTower && pa.z > FRONT_EDGE_Z - r * 0.38))
    ) {
      A.inTower = false;
    }

    if (deckY > -100 && A.inTower) {
      // 中空バベル式螺旋タワーの専用サポート計算（初期設計高さオフセットを厳密保持し、重力積分による自動沈み込み・短縮を100%防止）
      if (A.towerBaseLayer) {
        const lift = towerSweep.phase === 'RISE_TOWER' ? towerSweep.liftOffset : 0;
        supportY = deckY + (A.towerInitY - BED_TOP_Y) + lift;
        targetGradX = A.towerGradX || 0;
        targetGradZ = A.towerGradZ || 0;
      } else {
        let sumTargetY = 0;
        for (let k = 0; k < lowers.length; k++) {
          const B = lowers[k];
          if (!B.inTower) continue;
          const dyRest = A.towerInitY - B.towerInitY;
          if (dyRest >= COIN_HEIGHT * 0.55 && dyRest <= COIN_HEIGHT * 1.45) {
            A.supportCoins.push(B);
            sumTargetY += B.body.position.y + dyRest;
          }
        }
        if (A.supportCoins.length > 0) {
          supportY = sumTargetY / A.supportCoins.length;
          targetGradX = A.towerGradX || 0;
          targetGradZ = A.towerGradZ || 0;
        } else {
          // 下の段がエッジから落ちて支えを失った場合はタワー結合を解除して雪崩のように崩落させる！
          A.inTower = false;
        }
      }
    }

    if (deckY > -100 && !A.inTower) {
      if (A.type === 'orb') {
        // --- 球体オーブ専用の3D球面底部サポート＆転がり傾斜計算（手前起き上がりリップ対応） ---
        const onFrontLip = deckY === BED_TOP_Y && pa.z > FRONT_LIP_START_Z;
        const orbBaseDeckY = deckY === BED_TOP_Y ? getLowerBedHeightAt(pa.z) : deckY;
        let maxSphereCenterY = orbBaseDeckY + (onFrontLip ? r * FRONT_LIP_INV_COS : r);
        orbContactsLen = 0;
        for (let k = 0; k < lowers.length; k++) {
          const B = lowers[k];
          const fp = getClosestPointOnFootprintXZ(B, pa.x, pa.z, fpTemp1);
          // オーブ底部キャップと接触し得る範囲 (uXZ < r * 0.88)
          if (fp.uXZ < r * 0.88) {
            const pb = B.body.position;
            const bgx = B.gradX || 0;
            const bgz = B.gradZ || 0;
            const halfHScaled = B.halfH * B.normScale;
            let qy = pb.y + halfHScaled + bgx * (fp.qx - pb.x) + bgz * (fp.qz - pb.z);
            if (fp.bevel < 1.0) {
              const botH = Math.max(orbBaseDeckY, pb.y - halfHScaled);
              qy = botH + (qy - botH) * fp.bevel;
            }
            const vertOffset = Math.sqrt(Math.max(0, r * r - fp.uXZ * fp.uXZ));
            const reqCenterY = qy + vertOffset;
            pushOrbContact(B, reqCenterY, fp.qx - pa.x, fp.qz - pa.z, vertOffset, bgx, bgz);
            if (reqCenterY > maxSphereCenterY) {
              maxSphereCenterY = reqCenterY;
            }
          }
        }
        supportY = maxSphereCenterY;

        // 実際に球体底部と接している下層オブジェクト群と、接触点オフセットによる重力転がり勾配を合成
        let sumSlopeX = 0;
        let sumSlopeZ = 0;
        let contactCount = 0;
        for (let k = 0; k < orbContactsLen; k++) {
          const c = orbContactsPool[k];
          if (supportY - c.reqCenterY <= 0.025) {
            if (!A.supportCoins.includes(c.B)) {
              A.supportCoins.push(c.B);
            }
            const invVert = 1 / Math.max(0.20, c.vertOffset);
            sumSlopeX += (c.ox * invVert) + c.bgx * 0.5;
            sumSlopeZ += (c.oz * invVert) + c.bgz * 0.5;
            contactCount++;
          }
        }
        if (contactCount > 0) {
          targetGradX = sumSlopeX / contactCount;
          targetGradZ = sumSlopeZ / contactCount;
        } else if (onFrontLip && pa.z < FRONT_EDGE_Z - r * 0.35) {
          // フロントリップの上り坂に直接乗っているオーブは坂の傾斜でわずかに押し戻される
          targetGradZ = FRONT_LIP_SLOPE;
        }
      } else if (lowers.length === 0 && !(deckY === BED_TOP_Y && pa.z + r > FRONT_LIP_START_Z)) {
        supportY = deckY + h;
      } else {
        // --- メダル (coin) および ダイヤインゴット (ingot) の3D多点接触面・剛体傾き計算 ---
        samplePtsLen = 0;
        const cSample = sampleSupportHeightAt(pa.x, pa.z, deckY, lowers);
        pushSamplePt(0, 0, cSample.h, cSample.coin);

        if (A.type === 'ingot') {
          // ダイヤインゴットの回転矩形フットプリント (1.40 x 0.88) 上の12点をサンプリング
          const cosY = A.cosYaw;
          const sinY = A.sinYaw;
          for (let k = 0; k < INGOT_SAMPLE_LOCAL.length; k++) {
            const lp = INGOT_SAMPLE_LOCAL[k];
            const ox = lp.lx * cosY - lp.lz * sinY;
            const oz = lp.lx * sinY + lp.lz * cosY;
            const s = sampleSupportHeightAt(pa.x + ox, pa.z + oz, deckY, lowers);
            pushSamplePt(ox, oz, s.h, s.coin);
          }
        } else {
          // コイン円盤面上の外周8点＋内周8点をサンプリング
          for (let k = 0; k < 8; k++) {
            const d = DISK_SAMPLE_DIRS[k];
            const ox1 = d.ux * (r * 0.97);
            const oz1 = d.uz * (r * 0.97);
            const s1 = sampleSupportHeightAt(pa.x + ox1, pa.z + oz1, deckY, lowers);
            pushSamplePt(ox1, oz1, s1.h, s1.coin);

            const ox2 = d.ux * (r * 0.48);
            const oz2 = d.uz * (r * 0.48);
            const s2 = sampleSupportHeightAt(pa.x + ox2, pa.z + oz2, deckY, lowers);
            pushSamplePt(ox2, oz2, s2.h, s2.coin);
          }
        }

        // 各下層オブジェクトBのエッジ支点・接触点を追加サンプリング
        for (let k = 0; k < lowers.length; k++) {
          const B = lowers[k];
          const pb = B.body.position;
          const vx = pb.x - pa.x;
          const vz = pb.z - pa.z;
          const dist = Math.hypot(vx, vz);
          if (dist > 0.001) {
            const ux = vx / dist;
            const uz = vz / dist;
            const maxSpanA = A.type === 'ingot' ? 0.64 : r * 0.985;
            const spanB = B.type === 'ingot' ? 0.56 : B.radius * 0.975;

            const sRim = Math.max(0, Math.min(maxSpanA, dist - spanB));
            const oxR = ux * sRim;
            const ozR = uz * sRim;
            const srSample = sampleSupportHeightAt(pa.x + oxR, pa.z + ozR, deckY, lowers);
            pushSamplePt(oxR, ozR, srSample.h, srSample.coin);

            const sEdge = Math.min(maxSpanA, dist);
            const oxE = ux * sEdge;
            const ozE = uz * sEdge;
            const seSample = sampleSupportHeightAt(pa.x + oxE, pa.z + ozE, deckY, lowers);
            pushSamplePt(oxE, ozE, seSample.h, seSample.coin);
          }
        }

        // 最高サポート点と最低サポート点を検索（不自然な空中浮遊を生んでいた stepFloorH クランプを廃止し、実寸高さを使用）
        const pt0 = samplePtsPool[0];
        let maxPt = pt0;
        let minH = pt0.h;
        for (let k = 1; k < samplePtsLen; k++) {
          const p = samplePtsPool[k];
          if (p.h > maxPt.h) maxPt = p;
          if (p.h < minH) minH = p.h;
        }
        stepHeightDiff = maxPt.h - minH;
        supportCoin = pt0.coin || maxPt.coin;

        // 2D凸包の分離超平面定理 (GJK最短点判定) により、重心(0, 0)が最高接触点集合 T の凸包内部で支えられているか、
        // それとも外側に外れていてヒンジ軸周りに傾くかを厳密に判定する！
        centerSupported = pt0.h >= maxPt.h - 0.005;
        let hingeUx = 0;
        let hingeUz = 0;

        if (!centerSupported && stepHeightDiff > 0.002) {
          highPtsBuffer.length = 0;
          const highPts = highPtsBuffer;
          for (let k = 1; k < samplePtsLen; k++) {
            const p = samplePtsPool[k];
            if (p.h >= maxPt.h - 0.010) {
              highPts.push(p);
            }
          }

          // 最高接触点集合 highPts の頂点および全線分上の原点(0,0)からの最近接点 (bestQx, bestQz) を求める
          let bestQx = maxPt.ox;
          let bestQz = maxPt.oz;
          let bestD2 = bestQx * bestQx + bestQz * bestQz;

          for (let aIdx = 0; aIdx < highPts.length; aIdx++) {
            const paPt = highPts[aIdx];
            const d2A = paPt.ox * paPt.ox + paPt.oz * paPt.oz;
            if (d2A < bestD2) {
              bestD2 = d2A;
              bestQx = paPt.ox;
              bestQz = paPt.oz;
            }
            for (let bIdx = aIdx + 1; bIdx < highPts.length; bIdx++) {
              const pbPt = highPts[bIdx];
              const abx = pbPt.ox - paPt.ox;
              const abz = pbPt.oz - paPt.oz;
              const abLen2 = abx * abx + abz * abz;
              if (abLen2 > 0.0001) {
                const t = Math.max(0, Math.min(1, -(paPt.ox * abx + paPt.oz * abz) / abLen2));
                const qx = paPt.ox + t * abx;
                const qz = paPt.oz + t * abz;
                const d2 = qx * qx + qz * qz;
                if (d2 < bestD2) {
                  bestD2 = d2;
                  bestQx = qx;
                  bestQz = qz;
                }
              }
            }
          }

          if (bestD2 < 0.0004) {
            // 原点(0,0)が支持線分上に乗っている場合はブリッジ支持成立
            centerSupported = true;
          } else {
            const qLen = Math.sqrt(bestD2);
            const candUx = bestQx / qLen;
            const candUz = bestQz / qLen;
            // 全ての高所接触点がヒンジ法線 (candUx, candUz) の正の側にあるか確認
            let minProj = Infinity;
            for (let aIdx = 0; aIdx < highPts.length; aIdx++) {
              const proj = highPts[aIdx].ox * candUx + highPts[aIdx].oz * candUz;
              if (proj < minProj) minProj = proj;
            }
            if (minProj <= 0.005) {
              // 原点(0,0)が高所接触点の3点三角形の内部に囲まれているため水平安定
              centerSupported = true;
            } else {
              hingeUx = candUx;
              hingeUz = candUz;
            }
          }
        }

        // 重心が支持ポリゴン外にある場合、3D接触平面の勾配 (targetGradX, targetGradZ) を厳密算出
        if (!centerSupported && stepHeightDiff > 0.002) {
          let ux = hingeUx;
          let uz = hingeUz;
          if (ux === 0 && uz === 0) {
            const r1 = Math.hypot(maxPt.ox, maxPt.oz);
            if (r1 > 0.015) {
              ux = maxPt.ox / r1;
              uz = maxPt.oz / r1;
            }
          }

          if (ux !== 0 || uz !== 0) {
            const maxAllowedGrad = A.type === 'ingot' ? 0.58 : 0.65;
            // 主傾斜方向 (ux, uz) における凸エンベロープ最小化 (minimax定理):
            // sU = max_{u_i > 0} min_{u_j <= 0} (h_i - h_j) / (u_i - u_j)
            let bestSU = 0;
            for (let iIdx = 0; iIdx < samplePtsLen; iIdx++) {
              const pi = samplePtsPool[iIdx];
              const ui = pi.ox * ux + pi.oz * uz;
              if (ui <= 0.012) continue;

              let minSj = Infinity;
              for (let jIdx = 0; jIdx < samplePtsLen; jIdx++) {
                const pj = samplePtsPool[jIdx];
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
            const sU = Math.max(0, Math.min(maxAllowedGrad, bestSU));

            // 直交方向 (vx, vz) の3点支持スロープ計算（斜め横に別のメダルやインゴットがある場合もピタッと3点接地させる）
            const vx = -uz;
            const vz = ux;
            let bestSV = 0;

            for (let dIdx = 0; dIdx < 2; dIdx++) {
              const dirSign = dIdx === 0 ? 1 : -1;
              let dirBest = 0;
              for (let iIdx = 0; iIdx < samplePtsLen; iIdx++) {
                const pi = samplePtsPool[iIdx];
                const vi = (pi.ox * vx + pi.oz * vz) * dirSign;
                if (vi <= 0.015) continue;
                const hi = pi.h - sU * (pi.ox * ux + pi.oz * uz);

                let minSj = Infinity;
                for (let jIdx = 0; jIdx < samplePtsLen; jIdx++) {
                  const pj = samplePtsPool[jIdx];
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
                bestSV = dirSign * Math.min(0.48, dirBest);
              }
            }

            targetGradX = sU * ux + bestSV * vx;
            targetGradZ = sU * uz + bestSV * vz;

            const totalGrad = Math.hypot(targetGradX, targetGradZ);
            if (totalGrad > maxAllowedGrad) {
              const scale = maxAllowedGrad / totalGrad;
              targetGradX *= scale;
              targetGradZ *= scale;
            }
          }
        }

        // オーブの上半球に接触している場合は球面接線勾配をブレンド
        if (A.orbSlopeGradX !== 0 || A.orbSlopeGradZ !== 0) {
          targetGradX = A.orbSlopeGradX;
          targetGradZ = A.orbSlopeGradZ;
        }

        // 全サンプル点でめり込みゼロを保証する底面中心高さ supportBotY を算出
        let supportBotY = deckY;
        for (let k = 0; k < samplePtsLen; k++) {
          const p = samplePtsPool[k];
          const reqY = p.h - targetGradX * p.ox - targetGradZ * p.oz;
          if (reqY > supportBotY) supportBotY = reqY;
        }

        // 実際にこのオブジェクトAの底面を支えている下層オブジェクト群 (supportCoins) をすべて抽出
        for (let k = 0; k < samplePtsLen; k++) {
          const p = samplePtsPool[k];
          if (!p.coin) continue;
          const planeH = supportBotY + targetGradX * p.ox + targetGradZ * p.oz;
          if (planeH - p.h <= 0.028 && !A.supportCoins.includes(p.coin)) {
            A.supportCoins.push(p.coin);
          }
        }
        if (A.supportCoins.length === 0 && supportCoin) {
          A.supportCoins.push(supportCoin);
        }

        // 傾いた円柱/直方体の法線方向の厚み補正を加えて3D中心座標 supportY を決定
        const normScale = Math.sqrt(1 + targetGradX * targetGradX + targetGradZ * targetGradZ);
        supportY = supportBotY + h * normScale;
      }
    }

    const isRisingBounce = !A.inTower && A.didBounce && va.y > 0.15;
    if (
      (A.inTower && supportY > -100) ||
      (!isRisingBounce && supportY > -100 && pa.y <= supportY + 0.05)
    ) {
      const impactSpeed = !A.grounded && va.y < 0 ? -va.y : 0;

      // 落下着地した瞬間の硬質な金属接触音（速度連動）
      if (impactSpeed > 2.4 && (A.type === 'coin' || A.type === 'ingot')) {
        sfx.coinDeckLand(impactSpeed);
      }

      // 落下着地時に傾斜面へ当たった場合、垂直落下速度のごく一部を斜面下方向へ変換（重厚に抑える）
      if (impactSpeed > 1.8 && (Math.abs(targetGradX) > 0.08 || Math.abs(targetGradZ) > 0.08)) {
        const deflect = Math.min(1.05, impactSpeed * 0.13);
        va.x -= targetGradX * deflect;
        va.z -= targetGradZ * deflect;
      }

      // 十分な高さから落下した金属コインは1回だけごく小さく硬質に跳ねて（最大約0.045＝コイン半枚分）すぐ定着する
      if (!A.inTower && !A.didBounce && A.type === 'coin' && impactSpeed > 3.6) {
        A.didBounce = true;
        A.edgeDropping = false;
        A.grounded = false;
        A.fallPitch = 0;
        A.fallPitchVel = 0;
        pa.y = supportY + 0.002;
        va.y = Math.min(2.4, impactSpeed * 0.15);
        va.x *= 0.45;
        va.z *= 0.45;
        A.slideMomentumTimer = Math.max(A.slideMomentumTimer || 0, 0.045);
        clampHorizontalBoundaries(A, pusherFrontZ, pusherVz);
        applyDeckCoinOrientation(A, targetGradX, targetGradZ);
      } else {
        // 上段から下段への落下着地時などに極めて短いスライド慣性を与え、重厚にキュッと定着させる
        if (!A.grounded && impactSpeed > 1.8 && A.type === 'coin') {
          A.slideMomentumTimer = Math.max(A.slideMomentumTimer || 0, 0.045);
        }

        pa.y = supportY;
        // 2回目以降の着地および低速着地は跳ね返りゼロでズシッと定着
        if (va.y < 0) va.y = 0;
        if (va.y > 0.2) va.y = 0;
        A.grounded = true;
        A.didBounce = false;
        A.edgeDropping = false;
        A.fallPitch = 0;
        A.fallPitchVel = 0;

      // 下のコイン/インゴットに乗っている場合、強い静止摩擦で下層オブジェクト群の移動量に同期させる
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
        // （※下層が静止している時に上層自身のスライド・乗り上げ移動を打ち消さないよう、下層移動方向への不足分のみ追従させる）
        const carryRate = A.type === 'orb' ? 0.88 : 1.0;
        let carryDx = 0;
        let carryDz = 0;
        if (A.inTower) {
          carryDx = (avgStepDx - A.stepDx) * carryRate;
          carryDz = (avgStepDz - A.stepDz) * carryRate;
          if (A.pushed && carryDz < 0) carryDz = 0;
        } else {
          if (avgStepDx > 0.00015) {
            carryDx = Math.max(0, avgStepDx - Math.max(0, A.stepDx)) * carryRate;
          } else if (avgStepDx < -0.00015) {
            carryDx = Math.min(0, avgStepDx - Math.min(0, A.stepDx)) * carryRate;
          }
          if (avgStepDz > 0.00015) {
            carryDz = Math.max(0, avgStepDz - Math.max(0, A.stepDz)) * carryRate;
          } else if (avgStepDz < -0.00015 && !A.pushed) {
            carryDz = Math.min(0, avgStepDz - Math.min(0, A.stepDz)) * carryRate;
          }
        }
        if (Math.abs(carryDx) > 0.00015 || Math.abs(carryDz) > 0.00015) {
          pa.x += carryDx;
          pa.z += carryDz;
          A.stepDx += carryDx;
          A.stepDz += carryDz;
        }

        if (A.type === 'orb') {
          // 球体オーブは下層メダルの凹凸・傾斜 (targetGradX, targetGradZ) に沿って重力でコロコロと転がり落ちる！
          va.x -= targetGradX * 18.0 * subDt;
          va.z -= targetGradZ * 18.0 * subDt;
        } else {
          const totalGrad = Math.hypot(targetGradX, targetGradZ);
          // ダイヤインゴットの端や多段段差の縁に重心外で急角度 (totalGrad > 0.25) で引っかかっている場合は、
          // 空中で不自然に固まらず重力で斜面を滑り落ちて自然な角度に落ち着かせる！
          const isSteepOverhang =
            !centerSupported &&
            !A.pushed &&
            totalGrad > 0.25 &&
            stepHeightDiff > COIN_HEIGHT * 1.25;

          if (isSteepOverhang) {
            A.slidingOnSlope = true;
            const slideAccel = Math.min(14.0, (totalGrad - 0.20) * 24.0);
            const invG = 1 / totalGrad;
            va.x -= targetGradX * invG * slideAccel * subDt;
            va.z -= targetGradZ * invG * slideAccel * subDt;
          } else if ((A.slideMomentumTimer || 0) <= 0) {
            // 通常のうろこ重なり (1段分の緩やかな傾斜) では金属静止摩擦でピタッと保持し、勝手なドリフトを防止
            if (Math.hypot(va.x, va.z) < 1.5) {
              va.x = 0;
              va.z = 0;
            }
          }
          if (A.type === 'ingot') {
            A.body.angularVelocity.set(0, 0, 0);
          }
        }
      } else if (A.type === 'orb' && targetGradZ > 0) {
        // 下段の起き上がりフロントリップに直接乗っているオーブは坂の傾斜で緩やかに押し戻される
        va.z -= targetGradZ * 14.0 * subDt;
      }

      // エッジ先端：重心がエッジに迫るまでは金属摩擦と上載荷重でギリギリまで粘り、
      // 重心がエッジを超えた瞬間に重力トルクでガクンと前傾して滑り落ちる！
      const loadResist = Math.min(0.14, (A.stackLoad || 0) * 0.045);
      const edgeMargin = A.type === 'orb' ? r * 0.48 : Math.max(0.06, r * 0.24 - loadResist);
      const nearUpperEdge = overUpper && pa.z > pusherFrontZ - edgeMargin;
      const nearFrontEdge = overLower && pa.z > FRONT_EDGE_Z - edgeMargin;
      if (!A.inTower && (nearUpperEdge || nearFrontEdge)) {
        const edgeZ = nearUpperEdge ? pusherFrontZ : FRONT_EDGE_Z;
        const overhangRatio = Math.max(0, Math.min(1.5, (pa.z - (edgeZ - edgeMargin)) / edgeMargin));
        targetGradZ -= overhangRatio * overhangRatio * 0.72;
        if (overhangRatio > 0.45) {
          A.edgeDropping = true;
        }
        if (overhangRatio > 0.52) {
          va.z += (overhangRatio - 0.45) * 14.0 * subDt;
          A.slidingOnSlope = true;
        }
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
      }
    } else {
      A.grounded = false;
      const isEdgeDrop =
        !A.didBounce && A.edgeDropping && (pa.y < PUSHER_TOP_Y + 0.35 || A.collapseCascadeTimer > 0);

      // 落下中（上段から下段へ落ちる時や手前エッジから落ちる時）
      // 傾いた姿勢に応じた実効水平半径でプッシャー前面との干渉を滑らかにクリアする
      if (pa.y < PUSHER_TOP_Y - 0.01 && pa.z > pusherFrontZ - 0.2) {
        const pitchAbs = Math.max(Math.abs(A.fallPitch || 0), Math.atan(Math.abs(A.gradZ || 0)));
        const effR = r * Math.abs(Math.cos(pitchAbs)) + h * Math.abs(Math.sin(pitchAbs));
        if (pa.z < pusherFrontZ + effR + 0.01) {
          pa.z = pusherFrontZ + effR + 0.01;
          if (va.z < Math.max(0.35, pusherVz)) va.z = Math.max(0.35, pusherVz);
        }
      }
      if (A.type === 'coin' || A.type === 'ingot') {
        if (isEdgeDrop) {
          // エッジ落下時は重力トルクによるリアルな前転ピッチ加速（クルッと傾きながらズドンと落ちる）
          if (A.fallPitch <= 0.001) {
            A.fallPitch = Math.atan(Math.abs(A.gradZ || 0));
            A.fallPitchVel = A.type === 'ingot' ? 2.4 : 3.4;
          }
          const maxVel = A.type === 'ingot' ? 7.5 : 10.5;
          A.fallPitchVel = Math.min(maxVel, A.fallPitchVel + subDt * 22.0);
          A.fallPitch = Math.min(Math.PI * 0.92, A.fallPitch + A.fallPitchVel * subDt);
          A.gradX = (A.gradX || 0) * 0.96;
          A.gradZ = -Math.min(0.65, Math.sin(A.fallPitch) * 0.65);

          tempQuatYaw.setFromAxisAngle(UP_AXIS, A.yaw);
          tempQuatTilt.setFromAxisAngle(X_AXIS, A.fallPitch);
          tempQuat.multiplyQuaternions(tempQuatTilt, tempQuatYaw);
          A.body.quaternion.set(tempQuat.x, tempQuat.y, tempQuat.z, tempQuat.w);
          A.body.angularVelocity.set(0, 0, 0);
        } else {
          // 上空からの降下中・極小マイクロバウンド中は緩やかに姿勢を整える
          applyDeckCoinOrientation(A, (A.gradX || 0) * 0.95, (A.gradZ || 0) * 0.95);
        }
      } else if (A.type === 'orb') {
        A.body.angularVelocity.set(va.z / r, 0, -va.x / r);
      }
    }

    // 上層オブジェクトのサポート探索用に自身を空間グリッドへ登録（orbの上には乗らないため除外）
    if (A.type !== 'orb') {
      const regCxRaw = Math.floor((pa.x - GRID_MIN_X) * INV_GRID_CELL);
      const regCx = regCxRaw < 0 ? 0 : regCxRaw >= GRID_COLS ? GRID_COLS - 1 : regCxRaw;
      const regCzRaw = Math.floor((pa.z - GRID_MIN_Z) * INV_GRID_CELL);
      const regCz = regCzRaw < 0 ? 0 : regCzRaw >= GRID_ROWS ? GRID_ROWS - 1 : regCzRaw;
      supportGrid[regCz * GRID_COLS + regCx].push(A);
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

// ============================================================================
// 13.5 デバッグモード (?debug=true で有効化)
// ============================================================================
const debugObjCountEl = document.getElementById('debug-obj-count');

function debugNotify(text, color = '#67e8f9') {
  createFloatingPopup(`🐞 ${text}`, window.innerWidth * 0.5, window.innerHeight * 0.26, color);
}

function spawnAtFrontEdge(type) {
  const slotMult = Math.pow(1.12, (state.upgrades.slotMultiplier || 1) - 1);
  const customValue = type === 'ingot' ? getBaseCoinValue() * 50 * slotMult : null;
  const obj = spawnCoin({
    x: (Math.random() - 0.5) * 4.5,
    y: 1.4,
    z: FRONT_EDGE_Z + 0.12,
    type,
    customValue,
    exactPos: true
  });
  obj.body.velocity.set(0, -1.8, 2.2);
}

function spawnChackerDirectCoin() {
  const obj = spawnCoin({
    x: chackerGroup.position.x + chackerVx * 0.08,
    y: CHACKER_Y + 0.45,
    z: CHACKER_Z,
    type: 'coin',
    standUp: true,
    exactPos: true
  });
  obj.body.velocity.set(chackerVx, -6.5, 0);
}

function applyUpgradeBatch(defs, store, defaultStore, mode) {
  const prevPerm = state.vipUpgrades.permMult || 0;
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i];
    if (mode === 'inc') {
      store[d.id] = Math.min(d.maxLevel, (store[d.id] || 0) + 1);
    } else if (mode === 'max') {
      store[d.id] = d.maxLevel;
    } else {
      store[d.id] = defaultStore[d.id];
    }
  }
  syncAllObjectValuesAndMaterials();
  updateSideGuards();
  if ((state.vipUpgrades.permMult || 0) > prevPerm) {
    sfx.coinEvolve();
  }
  saveState();
  refreshShopLists();
  updateUI();
}

function initDebugMode() {
  if (!IS_DEBUG_MODE) return;

  const toggleBtn = document.getElementById('btn-debug-toggle');
  const panel = document.getElementById('debug-panel');
  const header = document.getElementById('debug-panel-header');
  const body = document.getElementById('debug-panel-body');
  const collapseBtn = document.getElementById('btn-debug-collapse');
  const closeBtn = document.getElementById('btn-debug-close');
  if (!toggleBtn || !panel || !header || !body) return;

  const clampDebugPanelPos = () => {
    if (panel.classList.contains('hidden')) return;
    const rect = panel.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - 44);
    const curLeft = parseFloat(panel.style.left);
    const curTop = parseFloat(panel.style.top);
    const nextLeft = Number.isFinite(curLeft) ? curLeft : rect.left;
    const nextTop = Number.isFinite(curTop) ? curTop : rect.top;
    panel.style.left = `${Math.max(8, Math.min(maxLeft, nextLeft))}px`;
    panel.style.top = `${Math.max(8, Math.min(maxTop, nextTop))}px`;
  };

  const setPanelVisible = (visible) => {
    panel.classList.toggle('hidden', !visible);
    toggleBtn.classList.toggle('active', visible);
    if (visible) {
      clampDebugPanelPos();
    }
  };

  toggleBtn.classList.remove('hidden');
  setPanelVisible(true);

  toggleBtn.addEventListener('click', () => {
    sfx.uiClick(1.05);
    setPanelVisible(panel.classList.contains('hidden'));
  });

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      sfx.uiClick(0.9);
      setPanelVisible(false);
    });
  }

  if (collapseBtn) {
    collapseBtn.addEventListener('click', () => {
      const collapsed = panel.classList.toggle('collapsed');
      sfx.uiClick(collapsed ? 0.88 : 1.12);
      collapseBtn.textContent = collapsed ? '▢' : '＿';
    });
  }

  // パネルヘッダーのドラッグ移動
  let isDragging = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;

  header.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    const rect = panel.getBoundingClientRect();
    isDragging = true;
    dragOffsetX = e.clientX - rect.left;
    dragOffsetY = e.clientY - rect.top;
    panel.style.left = `${rect.left}px`;
    panel.style.top = `${rect.top}px`;
  });

  window.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    panel.style.left = `${e.clientX - dragOffsetX}px`;
    panel.style.top = `${e.clientY - dragOffsetY}px`;
    clampDebugPanelPos();
  });

  window.addEventListener('pointerup', () => {
    isDragging = false;
  });

  window.addEventListener('resize', clampDebugPanelPos);

  const commitState = () => {
    updateUI();
    refreshShopLists();
    saveState();
  };

  const DEBUG_SECTIONS = [
    {
      title: '💰 通貨・リソース操作',
      cols: 3,
      items: [
        { label: '🪙 +100枚', cls: 'dbg-gold', action: () => { state.coins += 100; debugNotify('コイン +100枚', '#fde047'); commitState(); } },
        { label: '🪙 +10K枚', cls: 'dbg-gold', action: () => { state.coins += 10000; debugNotify('コイン +10,000枚', '#fde047'); commitState(); } },
        { label: '🪙 0枚にする', cls: 'dbg-danger', action: () => { state.coins = 0; debugNotify('所持コインを0枚にしました', '#fca5a5'); commitState(); } },
        { label: '💴 +¥1,000', cls: 'dbg-emerald', action: () => { state.money += 1000; debugNotify('所持金 +¥1,000', '#34d399'); commitState(); } },
        { label: '💴 +¥100万', cls: 'dbg-emerald', action: () => { state.money += 1e6; debugNotify('所持金 +¥1M', '#34d399'); commitState(); } },
        { label: '💴 +¥1兆', cls: 'dbg-emerald', action: () => { state.money += 1e12; debugNotify('所持金 +¥1T', '#34d399'); commitState(); } },
        { label: '💴 所持金 ×10', cls: 'dbg-emerald', action: () => { state.money = Math.max(1000, state.money * 10); debugNotify('所持金 ×10倍!', '#34d399'); commitState(); } },
        { label: '💴 ¥0にする', cls: 'dbg-danger', action: () => { state.money = 0; debugNotify('所持金を¥0にしました', '#fca5a5'); commitState(); } },
        { label: '👑 VIP +1', cls: 'dbg-purple', action: () => { state.vipChips += 1; debugNotify('VIPチップ +1', '#e879f9'); commitState(); } },
        { label: '👑 VIP +50', cls: 'dbg-purple', action: () => { state.vipChips += 50; debugNotify('VIPチップ +50', '#e879f9'); commitState(); } },
        { label: '🏆 JP +10万', cls: 'dbg-gold', action: () => { state.jackpotPool += 100000; debugNotify('JPプール +¥100K', '#fbbf24'); commitState(); } },
        { label: '🏆 JP ×10倍', cls: 'dbg-gold', action: () => { state.jackpotPool *= 10; debugNotify('JPプール ×10倍!', '#fbbf24'); commitState(); } }
      ]
    },
    {
      title: '🔮 オーブ・盤面アイテム召喚',
      cols: 2,
      items: [
        {
          label: '🔮 オーブゲージ +1',
          cls: 'dbg-pink',
          action: () => {
            state.orbsCollected++;
            sfx.orbGet(Math.min(3, state.orbsCollected));
            if (state.orbsCollected >= 3) {
              state.orbsCollected = 0;
              triggerJackpotRoulette();
              debugNotify('オーブ3/3達成 → ルーレット開始!', '#ff2a85');
            } else {
              debugNotify(`オーブゲージ ${state.orbsCollected}/3`, '#ff2a85');
            }
            commitState();
          }
        },
        {
          label: '🔮 ゲージ 3/3 (即JP)',
          cls: 'dbg-pink',
          action: () => {
            state.orbsCollected = 0;
            sfx.orbGet(3);
            triggerJackpotRoulette();
            commitState();
          }
        },
        {
          label: '🔮 オーブ召喚 (盤面)',
          cls: 'dbg-pink',
          action: () => {
            spawnCoin({ x: (Math.random() - 0.5) * 4, y: 2.8, z: -1.1, type: 'orb' });
            debugNotify('盤面にラッキーオーブ召喚!', '#ff2a85');
          }
        },
        {
          label: '🔮 オーブ (手前落下)',
          cls: 'dbg-pink',
          action: () => {
            spawnAtFrontEdge('orb');
            debugNotify('手前エッジにオーブ投下!', '#ff2a85');
          }
        },
        {
          label: '💎 エメラルド (盤面)',
          cls: 'dbg-emerald',
          action: () => {
            const slotMult = Math.pow(1.12, (state.upgrades.slotMultiplier || 1) - 1);
            spawnCoin({ x: (Math.random() - 0.5) * 4, y: 2.8, z: -1.1, type: 'ingot', customValue: getBaseCoinValue() * 50 * slotMult });
            debugNotify('盤面にエメラルド召喚!', '#34d399');
          }
        },
        {
          label: '💎 エメラルド (手前落下)',
          cls: 'dbg-emerald',
          action: () => {
            spawnAtFrontEdge('ingot');
            debugNotify('手前エッジにエメラルド投下!', '#34d399');
          }
        },
        {
          label: '🪙 コイン×10 (盤面)',
          cls: 'dbg-gold',
          action: () => {
            for (let i = 0; i < 10; i++) {
              spawnCoin({ x: (Math.random() - 0.5) * 8, y: 2.8 + (i % 3) * 0.35, z: -1.3 + Math.random() * 2.4, type: 'coin' });
            }
            debugNotify('盤面にコイン×10追加!', '#fde047');
          }
        },
        {
          label: '🪙 ピンボード投入×5',
          cls: 'dbg-gold',
          action: () => {
            for (let i = 0; i < 5; i++) {
              spawnCoin({ x: (i - 2) * 1.9 + (Math.random() - 0.5) * 0.3, y: 8.35 + i * 0.14, z: -2.95, type: 'coin', standUp: true });
            }
            debugNotify('ピンボードにコイン×5投入!', '#fde047');
          }
        },
        {
          label: '🪙 シャワー (12枚)',
          cls: 'dbg-gold',
          action: () => {
            resolveSlotOutcome('SHOWER');
            debugNotify('コインシャワー発動!', '#fde047');
          }
        },
        {
          label: '⛲ コイン噴水 (45枚)',
          cls: 'dbg-gold',
          action: () => {
            spawnFountain(45);
            debugNotify('コイン噴水(45枚)発動!', '#fde047');
          }
        },
        {
          label: '🎯 チャッカー直撃投入',
          cls: 'dbg-cyan',
          action: () => {
            spawnChackerDirectCoin();
            debugNotify('チャッカーリング直撃コイン投入!', '#00ffcc');
          }
        },
        {
          label: '🔮 オーブゲージ 0',
          cls: '',
          action: () => {
            state.orbsCollected = 0;
            debugNotify('オーブゲージを0にリセット', '#cbd5e1');
            commitState();
          }
        }
      ]
    },
    {
      title: '🎡 ルーレット即時開始・出目指定',
      cols: 2,
      items: [
        { label: '🎡 ルーレット (ランダム)', cls: 'dbg-gold', action: () => triggerJackpotRoulette() },
        { label: '🏆 GRAND JP (指定)', cls: 'dbg-gold', action: () => triggerJackpotRoulette('GRAND') },
        { label: '🏰 TOWER (指定)', cls: 'dbg-emerald', action: () => triggerJackpotRoulette('TOWER') },
        { label: '🔥 SUPER FEVER (指定)', cls: 'dbg-pink', action: () => triggerJackpotRoulette('FEVER') },
        { label: '🔮 オーブ×3 (指定)', cls: 'dbg-purple', action: () => triggerJackpotRoulette('ORB3') },
        { label: '🔮 オーブ×2 (指定)', cls: 'dbg-cyan', action: () => triggerJackpotRoulette('ORB2') }
      ]
    },
    {
      title: '🎰 スロット・FEVERギミック',
      cols: 3,
      items: [
        { label: '🎟️ 保留 +1', cls: 'dbg-cyan', action: () => addSlotStock(1) },
        { label: '🎟️ 保留 +5', cls: 'dbg-cyan', action: () => addSlotStock(5) },
        { label: '🎟️ 保留 MAX', cls: 'dbg-cyan', action: () => addSlotStock(getMaxSlotStock()) },
        { label: '7️⃣ 777(FEVER)', cls: 'dbg-pink', action: () => triggerDebugSlotSpin('FEVER') },
        { label: '🔮 🔮🔮🔮', cls: 'dbg-pink', action: () => triggerDebugSlotSpin('ORB') },
        { label: '🏰 🏰🏰🏰', cls: 'dbg-emerald', action: () => triggerDebugSlotSpin('TOW') },
        { label: '💎 💎💎💎', cls: 'dbg-emerald', action: () => triggerDebugSlotSpin('ING') },
        { label: '🪙 🪙🪙🪙', cls: 'dbg-gold', action: () => triggerDebugSlotSpin('SHOWER') },
        { label: '✨ リーチ小当', cls: 'dbg-gold', action: () => triggerDebugSlotSpin('SMALL') },
        { label: '💨 ハズレ', cls: '', action: () => triggerDebugSlotSpin('MISS') },
        { label: '🧹 保留 0', cls: '', action: () => { slotStock = 0; debugForcedSlotQueue.length = 0; slotStockEl.textContent = '0'; debugNotify('スロット保留を0にしました', '#cbd5e1'); } },
        { label: '🔥 正規FEVER', cls: 'dbg-pink', action: () => { const dur = 10 + state.vipUpgrades.feverDuration * 4; activateFeverMode(dur, false); sfx.slotWin(true, 'FEVER'); debugNotify(`正規FEVER発動 (${dur}秒)!`, '#ff2a85'); } },
        { label: '🔥 FEVER +15s', cls: 'dbg-pink', action: () => { activateFeverMode(15, true); sfx.slotWin(true, 'FEVER'); debugNotify('FEVER +15秒!', '#ff2a85'); } },
        { label: '🔥 FEVER +60s', cls: 'dbg-pink', action: () => { activateFeverMode(60, true); sfx.slotWin(true, 'FEVER'); debugNotify('FEVER +60秒!', '#ff2a85'); } },
        { label: '⏹️ FEVER終了', cls: 'dbg-danger', action: () => { stopFeverMode(); debugNotify('FEVERを終了しました', '#fca5a5'); } }
      ]
    },
    {
      title: '🏰 バベルチャージ・コインタワー',
      cols: 2,
      items: [
        { label: '⚡ チャージ +1', cls: 'dbg-emerald', action: () => addBabelCharge(1, '🐞 DEBUG') },
        { label: '⚡ チャージ MAX (10)', cls: 'dbg-emerald', action: () => { state.babelCharge = MAX_BABEL_CHARGE; sfx.babelChargeUp(MAX_BABEL_CHARGE); debugNotify(`バベルチャージ MAX (${MAX_BABEL_CHARGE})`, '#34d399'); commitState(); } },
        { label: '⚡ チャージ 0', cls: '', action: () => { state.babelCharge = 0; debugNotify('バベルチャージを0にしました', '#cbd5e1'); commitState(); } },
        { label: '🗼 現チャージで召喚', cls: 'dbg-gold', action: () => { const c = state.babelCharge || 0; spawnCoinTower(0, 2.8, getTowerTurnsForCharge(c), getTowerValueMultForCharge(c)); } },
        { label: '🗼 3段タワー (基本)', cls: 'dbg-gold', action: () => spawnCoinTower(0, 2.8, TOWER_BASE_TURNS, 1) },
        { label: '🗼 7段タワー (中)', cls: 'dbg-gold', action: () => spawnCoinTower(0, 2.8, 7, 1) },
        { label: '🗼 13段タワー (高)', cls: 'dbg-gold', action: () => spawnCoinTower(0, 2.8, 13, 1) },
        { label: '🗼 23段タワー (MAX)', cls: 'dbg-gold', action: () => spawnCoinTower(0, 2.8, TOWER_MAX_TURNS, 1) }
      ]
    },
    {
      title: '⚡ スキル・物理・盤面ユーティリティ',
      cols: 2,
      items: [
        { label: '💥 台シェイク (無料)', cls: 'dbg-gold', action: () => executeShakeEffect('DEBUG FREE') },
        { label: '🧲 グラビティ吸引 (無料)', cls: 'dbg-cyan', action: () => executeMagnetEffect('DEBUG FREE') },
        { label: '⏱️ 全スキルCDリセット', cls: 'dbg-cyan', action: () => { skillList.forEach((sk) => { sk.remain = 0; }); debugNotify('スキルクールダウンをリセット!', '#38bdf8'); } },
        { label: '🎥 カメラ視点リセット', cls: 'dbg-cyan', action: () => { applyCameraPreset(currentCamPreset); debugNotify('カメラ角度・距離をリセット!', '#38bdf8'); } },
        { label: '🧹 盤面初期配置リセット', cls: 'dbg-cyan', action: () => { clearActiveObjects(); seedInitialTable(); debugNotify('盤面を初期配置にリセット!', '#38bdf8'); } },
        { label: '🧽 盤面オブジェクト全消去', cls: 'dbg-danger', action: () => { clearActiveObjects(); debugNotify('盤面オブジェクトを全消去!', '#fca5a5'); } }
      ]
    },
    {
      title: '🛠️ 強化・進化・転生・データ',
      cols: 2,
      items: [
        { label: '⬆️ 通常/ギミック +1Lv', cls: 'dbg-cyan', action: () => { applyUpgradeBatch([...CORE_UPGRADES, ...GIMMICK_UPGRADES], state.upgrades, DEFAULT_STATE.upgrades, 'inc'); debugNotify('通常/ギミック強化 +1Lv!', '#38bdf8'); } },
        { label: '🔥 通常/ギミック MAX', cls: 'dbg-gold', action: () => { applyUpgradeBatch([...CORE_UPGRADES, ...GIMMICK_UPGRADES], state.upgrades, DEFAULT_STATE.upgrades, 'max'); debugNotify('通常/ギミック強化 ALL MAX!', '#fde047'); } },
        { label: '👑 VIP強化 +1Lv', cls: 'dbg-purple', action: () => { applyUpgradeBatch(VIP_UPGRADES, state.vipUpgrades, DEFAULT_STATE.vipUpgrades, 'inc'); debugNotify('VIP強化 +1Lv!', '#e879f9'); } },
        { label: '👑 VIP強化 MAX', cls: 'dbg-purple', action: () => { applyUpgradeBatch(VIP_UPGRADES, state.vipUpgrades, DEFAULT_STATE.vipUpgrades, 'max'); debugNotify('VIP強化 ALL MAX!', '#e879f9'); } },
        {
          label: '✨ コインランク +1',
          cls: 'dbg-gold',
          action: () => {
            state.vipUpgrades.permMult = Math.min(MAX_COIN_TIER_LEVEL, (state.vipUpgrades.permMult || 0) + 1);
            syncAllObjectValuesAndMaterials();
            sfx.coinEvolve();
            debugNotify(`コイン進化: ${COIN_TIERS[getTierIndex()].name}`, '#fde047');
            commitState();
          }
        },
        {
          label: '🔄 コインランク 0',
          cls: '',
          action: () => {
            state.vipUpgrades.permMult = 0;
            syncAllObjectValuesAndMaterials();
            debugNotify('コインランクをLv.0に戻しました', '#cbd5e1');
            commitState();
          }
        },
        { label: '👑 累計 +1万枚 (転生可)', cls: 'dbg-purple', action: () => { state.lifetimeCoins += PRESTIGE_REQUIRED_COINS; debugNotify('累計獲得 +10,000枚 (転生解放!)', '#e879f9'); commitState(); } },
        { label: '👑 転生確認を開く', cls: 'dbg-purple', action: () => { if (calcPendingVipChips() <= 0) state.lifetimeCoins = Math.max(state.lifetimeCoins, PRESTIGE_REQUIRED_COINS); updateUI(); openPrestigeModal(); } },
        { label: '🔄 通常強化 初期化', cls: '', action: () => { applyUpgradeBatch([...CORE_UPGRADES, ...GIMMICK_UPGRADES], state.upgrades, DEFAULT_STATE.upgrades, 'reset'); debugNotify('通常/ギミック強化を初期化', '#cbd5e1'); } },
        { label: '🗑️ セーブ消去＆再読込', cls: 'dbg-danger', action: () => { localStorage.removeItem('hyper_coin_pusher_3d_v1'); location.reload(); } }
      ]
    }
  ];

  body.innerHTML = '';
  DEBUG_SECTIONS.forEach((sec) => {
    const details = document.createElement('details');
    details.className = 'debug-section';
    details.open = true;

    const summary = document.createElement('summary');
    summary.className = 'debug-section-title';
    summary.textContent = sec.title;
    details.appendChild(summary);

    const grid = document.createElement('div');
    grid.className = `debug-grid${sec.cols === 3 ? ' cols-3' : ''}`;

    sec.items.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `debug-btn${item.cls ? ` ${item.cls}` : ''}`;
      btn.textContent = item.label;
      btn.title = item.label;
      btn.addEventListener('click', () => {
        sfx.uiClick(1.08);
        item.action();
      });
      grid.appendChild(btn);
    });

    details.appendChild(grid);
    body.appendChild(details);
  });

  if (debugObjCountEl) {
    debugObjCountEl.textContent = `OBJ: ${activeObjects.length}`;
  }
}

initDebugMode();

function animate(now) {
  requestAnimationFrame(animate);

  fpsFrameCount++;
  const fpsElapsed = now - fpsLastTime;
  if (fpsElapsed >= 500) {
    const fps = Math.round((fpsFrameCount * 1000) / fpsElapsed);
    fpsFrameCount = 0;
    fpsLastTime = now;
    if (fpsValueEl && fps !== lastDisplayedFps) {
      lastDisplayedFps = fps;
      fpsValueEl.textContent = fps;
    }
    if (fpsCounterEl) {
      const tier = fps >= 50 ? 'fps-good' : fps >= 30 ? 'fps-warn' : 'fps-low';
      if (tier !== lastFpsTier) {
        lastFpsTier = tier;
        fpsCounterEl.classList.remove('fps-good', 'fps-warn', 'fps-low');
        fpsCounterEl.classList.add(tier);
      }
    }
    if (showFpsObjCount && fpsObjEl) {
      fpsObjEl.textContent = `· ${activeObjects.length} OBJ`;
    }
  }

  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  // 14.1 長押し連続投入 & オートドロッパー
  if (isPointerDown) {
    tryDropPlayerCoin(pointerWorldX, false, true);
  }

  const autoInterval = getAutoDropIntervalMs();
  if (Number.isFinite(autoInterval)) {
    autoDropAccum += dt * 1000;
    if (autoDropAccum >= autoInterval) {
      autoDropAccum = 0;
      const autoX = Math.sin(now * 0.0017) * 4.6;
      tryDropPlayerCoin(autoX, true);
    }
  }

  // 14.2 FEVERタイム処理 (変化時のみDOM更新)
  if (feverTimeRemaining > 0) {
    feverTimeRemaining = Math.max(0, feverTimeRemaining - dt);
    if (feverBanner.classList.contains('hidden')) {
      feverBanner.classList.remove('hidden');
    }
    const timerText = feverTimeRemaining.toFixed(1);
    if (feverTimerEl.textContent !== timerText) {
      feverTimerEl.textContent = timerText;
    }
    if (!isLightweightMode) {
      feverLight.intensity = 6 + Math.sin(now * 0.02) * 3;
    }

    // FEVER中は空から自動的にコインが降り注ぐ！
    feverRainAccum += dt;
    if (feverRainAccum >= 0.16) {
      feverRainAccum = 0;
      sfx.feverBeat();
      spawnCoin({
        x: (Math.random() - 0.5) * 9.5,
        y: 8.2,
        z: -2.95,
        type: 'coin',
        standUp: true
      });
    }
    if (feverTimeRemaining <= 0) {
      feverBanner.classList.add('hidden');
      feverLight.intensity = 0;
      updateSideGuards();
    }
  }

  // 14.3 スキルクールダウン＆所持金チェック更新 (変化時のみDOM更新)
  for (let i = 0; i < skillList.length; i++) {
    const sk = skillList[i];
    if (sk.remain > 0) {
      sk.remain = Math.max(0, sk.remain - dt);
      if (!sk.btn.disabled) sk.btn.disabled = true;
      const text = `${sk.remain.toFixed(1)}s`;
      if (sk.lastText !== text) {
        sk.lastText = text;
        sk.cdEl.textContent = text;
        sk.cdEl.classList.add('cooling');
      }
    } else {
      const canAfford = state.money >= sk.cost;
      if (sk.btn.disabled !== !canAfford) {
        sk.btn.disabled = !canAfford;
      }
      const costText = `¥${formatNumber(sk.cost)}`;
      if (sk.lastText !== costText) {
        sk.lastText = costText;
        sk.cdEl.textContent = costText;
        sk.cdEl.classList.remove('cooling');
      }
    }
  }

  // 14.4 120Hz 固定サブステップによる物理演算＆プッシャー移動＆タワー出現ハッチ制御
  const speedMult = (1 + (state.upgrades.pusherSpeed - 1) * 0.15) * (feverTimeRemaining > 0 ? 1.85 : 1.0);
  const strokeHalf = 0.58 + (state.upgrades.pusherStroke - 1) * 0.06;
  const omega = 1.65 * speedMult;

  const FIXED_DT = 1 / 120;
  physicsAccum = Math.min(physicsAccum + dt, FIXED_DT * (isLightweightMode ? 3 : 4));

  while (physicsAccum >= FIXED_DT) {
    physicsAccum -= FIXED_DT;

    pusherPhase += omega * FIXED_DT;
    const targetZ = PUSHER_BASE_Z + Math.sin(pusherPhase) * strokeHalf;

    // タワー出現ハッチの開閉＆コインタワーせり出しシーケンス
    if (towerSweep.phase === 'OPEN_HOLE') {
      towerSweep.timer -= FIXED_DT;
      towerSweep.holeScale = Math.min(1.0, towerSweep.holeScale + FIXED_DT * 5.5);
      towerHoleGroup.scale.set(towerSweep.holeScale, 1, towerSweep.holeScale);

      if (towerSweep.timer <= 0) {
        // 穴エリアに残っている下段オブジェクトを確実に消去してからタワーをせり出させる
        for (let i = activeObjects.length - 1; i >= 0; i--) {
          const o = activeObjects[i];
          if (o.inPinboard || o.body.position.y >= PUSHER_TOP_Y - 0.05) continue;
          const distH = Math.hypot(
            o.body.position.x - towerSweep.targetX,
            o.body.position.z - towerSweep.targetZ
          );
          if (o.inHoleDrop || distH < TOWER_HOLE_RADIUS + o.radius * 0.85) {
            removeObjectAt(i);
          }
        }
        const turns = towerSweep.turns || TOWER_BASE_TURNS;
        const valueMult = towerSweep.valueMult || 1;
        towerSweep.initialLiftOffset = -(turns * COIN_HEIGHT + 0.12);
        towerSweep.liftOffset = towerSweep.initialLiftOffset;
        towerSweep.riseDuration = Math.min(1.05, Math.max(0.45, 0.35 + turns * 0.016));
        buildTowerStructure(towerSweep.targetX, towerSweep.targetZ, towerSweep.liftOffset, turns, valueMult);
        towerSweep.phase = 'RISE_TOWER';
        towerSweep.timer = towerSweep.riseDuration;
        sfx.towerRiseStart(turns);
        slotStatusEl.textContent = `🏰 ハッチから${turns}段コインタワー出現中...`;
      }
    } else if (towerSweep.phase === 'RISE_TOWER') {
      const prevLift = towerSweep.liftOffset;
      towerSweep.timer -= FIXED_DT;
      const dur = towerSweep.riseDuration || 0.50;
      const progress = 1 - Math.max(0, towerSweep.timer / dur);
      const ease = 1 - Math.pow(1 - progress, 3);
      towerSweep.liftOffset = towerSweep.timer <= 0 ? 0 : towerSweep.initialLiftOffset * (1 - ease);
      const deltaLift = towerSweep.liftOffset - prevLift;
      if (deltaLift !== 0) {
        for (let i = 0; i < activeObjects.length; i++) {
          const o = activeObjects[i];
          if (o.inTower) {
            o.body.position.y += deltaLift;
            o.body.velocity.y = 0;
            o.mesh.visible = o.body.position.y >= BED_TOP_Y - 0.06;
          }
        }
      }

      if (towerSweep.timer <= 0) {
        for (let i = 0; i < activeObjects.length; i++) {
          const o = activeObjects[i];
          if (o.inTower) o.mesh.visible = true;
        }
        sfx.towerComplete();
        const turns = towerSweep.turns || TOWER_BASE_TURNS;
        slotStatusEl.textContent = `🏰 ${turns}段メダルタワー(${turns * 9}枚)出現完了!!`;
        createFloatingPopup(`🏰 ${turns}段メダルタワー降臨!!`, window.innerWidth * 0.5, window.innerHeight * 0.40, '#fde047');
        if (towerSweep.queue.length > 0) {
          startNextTowerHole();
        } else {
          towerSweep.phase = 'IDLE';
          towerHoleGroup.visible = false;
        }
      }
    }

    const vz = (targetZ - pusherBody.position.z) / FIXED_DT;

    // チャッカーリングの水平位置と速度を120Hz物理ステップに完全同期して更新
    const prevChackerX = chackerGroup.position.x;
    chackerTime += FIXED_DT * 1.8;
    const nextChackerX = Math.sin(chackerTime) * 3.8;
    chackerVx = (nextChackerX - prevChackerX) / FIXED_DT;
    chackerGroup.position.x = nextChackerX;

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

  // 14.5 チャッカーリングのサイズ・発光更新（上向き水平リングのためX-Z平面をスケール）
  const cScale = 1 + (state.upgrades.chackerWidth - 1) * 0.14;
  chackerGroup.scale.set(cScale, 1, cScale);

  if (chackerFlashTimer > 0) {
    chackerFlashTimer -= dt;
    if (!chackerFlashActive) {
      chackerFlashActive = true;
      chackerRingMat.color.setHex(0xffff00);
      chackerRingMat.emissive.setHex(0xffaa00);
    }
  } else if (chackerFlashActive) {
    chackerFlashActive = false;
    chackerRingMat.color.setHex(0x00ffcc);
    chackerRingMat.emissive.setHex(0x00ffcc);
  }

  // 14.5b 背景ホログラムリング＆パーティクルの軽量アニメーション（軽量モード時は非表示のためスキップ）
  if (!isLightweightMode) {
    const bgAnimSpeed = feverTimeRemaining > 0 ? 2.6 : 1.0;
    holoOuterRing.rotation.z += dt * 0.18 * bgAnimSpeed;
    holoInnerRing.rotation.z -= dt * 0.28 * bgAnimSpeed;
    holoCoreRing.rotation.z += dt * 0.42 * bgAnimSpeed;
    bgParticles.rotation.y += dt * 0.035 * bgAnimSpeed;
    bgParticles.position.y = Math.sin(now * 0.0012) * 0.35;
  }

  // 14.6 各オブジェクトのメッシュ同期・チャッカー通過演出・落下判定
  for (let i = activeObjects.length - 1; i >= 0; i--) {
    const obj = activeObjects[i];
    const pos = obj.body.position;

    obj.mesh.position.copy(pos);
    obj.mesh.quaternion.copy(obj.body.quaternion);

    // チャッカー通過演出 (物理ステップ内で上向きリングを上から下へちゃんとくぐり抜けた瞬間のみ発動)
    if (obj.chackerPassed) {
      obj.chackerPassed = false;
      chackerFlashTimer = 0.35;
      sfx.chackerPass();
      addSlotStock(1);
      const scr = projectToScreen(obj.mesh.position);
      createFloatingPopup('🎯 SLOT IN!!', scr.x, scr.y, '#00ffcc');
    }

    // タワー出現ハッチの穴へ落下したコインは穴の内部で消去する
    if (obj.inHoleDrop && pos.y < -0.35) {
      removeObjectAt(i);
      continue;
    }

    // 落下判定（せり出し中のタワー下部メダルは除外）
    if (pos.y < -1.1 && !(obj.inTower && towerSweep.phase === 'RISE_TOWER')) {
      // 手前のエッジ (Z > FRONT_EDGE_Z - 0.3 && |X| <= TABLE_WIDTH / 2 + 0.5) から落ちた場合は獲得！
      const isFrontWin = pos.z >= FRONT_EDGE_Z - 0.35 && Math.abs(pos.x) <= TABLE_WIDTH / 2 + 0.55;

      if (isFrontWin) {
        const scr = projectToScreen(obj.mesh.position);
        if (obj.type === 'orb') {
          state.orbsCollected++;
          sfx.orbGet(state.orbsCollected);
          recordMoneyEarning(obj.value);
          createFloatingPopup(`🔮 LUCKY ORB GET!! (${state.orbsCollected}/3)`, scr.x, scr.y, '#ff2a85');
          if (state.orbsCollected >= 3) {
            state.orbsCollected = 0;
            triggerJackpotRoulette();
          }
        } else if (obj.type === 'ingot') {
          sfx.coinScore(true);
          recordMoneyEarning(obj.value);
          createFloatingPopup(`💎 エメラルド +¥${formatNumber(obj.value)}!!`, scr.x, scr.y, '#34d399');
        } else {
          sfx.coinScore(false);
          const moneyGain = recordCoinAcquisition(1);
          createFloatingPopup(`+¥${formatNumber(moneyGain)}`, scr.x, scr.y, '#ffd700');
        }
      } else {
        sfx.coinGutter();
      }
      removeObjectAt(i);
    }
  }

  // 14.7 カメラシェイク演出（カスタム視点・ズーム状態を維持したまま揺らす）
  if (cameraShakeIntensity > 0) {
    camera.position.set(
      camBasePos.x + (Math.random() - 0.5) * cameraShakeIntensity,
      camBasePos.y + (Math.random() - 0.5) * cameraShakeIntensity,
      camBasePos.z + (Math.random() - 0.5) * cameraShakeIntensity
    );
    cameraShakeIntensity = Math.max(0, cameraShakeIntensity - dt * 1.5);
    if (cameraShakeIntensity === 0) {
      updateCameraTransform();
    }
  }

  // 14.8 定期UI更新・オートセーブ
  uiRefreshAccum += dt;
  if (uiRefreshAccum >= 0.25) {
    uiRefreshAccum = 0;
    updateUI();
    refreshShopLists();
    if (IS_DEBUG_MODE && debugObjCountEl) {
      debugObjCountEl.textContent = `OBJ: ${activeObjects.length}`;
    }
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
