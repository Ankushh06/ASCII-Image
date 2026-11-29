/**
 * Pure JavaScript ASCII art animation engines (Matrix Rain & Falling Pieces).
 * Designed for 60fps HTML5 Canvas rendering and zero-DOM unit testing.
 */

export const DENSITY_SCALE = " .:-;=+xX80S#";
export const DENSITY_RANK = Object.fromEntries(
  [...DENSITY_SCALE].map((ch, idx) => [ch, idx]),
);

export const RAIN_ALPHABET =
  "01#$%&*+=~;:<>?!{}[]/\\|abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Deterministic PRNG when a seed is given; falls back to Math.random otherwise.
 */
export function createRng(seed = null) {
  if (seed === null || seed === undefined) {
    return () => Math.random();
  }
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Parse raw text into a rectangular grid with leading/trailing blank lines trimmed.
 */
export function parseArtGrid(rawText, options = {}) {
  const { trimBlankRows = true } = options;
  const lines = rawText
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\t/g, "    "));

  if (trimBlankRows) {
    while (lines.length > 0 && lines[0].trim() === "") {
      lines.shift();
    }
    while (lines.length > 0 && lines[lines.length - 1].trim() === "") {
      lines.pop();
    }
  }
  if (lines.length === 0) {
    return { rows: [], width: 0, height: 0, totalTargets: 0 };
  }

  const width = Math.max(...lines.map((line) => line.length));
  const rows = lines.map((line) => line.padEnd(width, " "));
  let totalTargets = 0;
  for (const row of rows) {
    for (let c = 0; c < width; c += 1) {
      if (row[c] !== " ") {
        totalTargets += 1;
      }
    }
  }

  return { rows, width, height: rows.length, totalTargets };
}

/**
 * Return a visual brightness bucket (0=light, 1=medium, 2=dense) for density shading.
 */
export function getDensityTier(ch) {
  const rank = DENSITY_RANK[ch] ?? 6;
  if (rank >= 9) return 2;
  if (rank >= 5) return 1;
  return 0;
}

/**
 * Matrix-style digital rain reveal engine.
 */
export class MatrixRainEngine {
  constructor(art, options = {}) {
    this.rows = art.rows;
    this.width = art.width;
    this.height = art.height;
    this.totalTargets = art.totalTargets;
    this.duration = Math.max(0.5, options.duration ?? 6.0);
    this.revealDeadline = this.duration * 0.78;
    this.rng = createRng(options.seed ?? null);

    this.elapsed = 0;
    this.revealedCount = 0;
    this.baseSpeed = Math.max(22, this.height * 1.15); // rows per second

    this.revealed = Array.from({ length: this.height }, () =>
      new Uint8Array(this.width),
    );
    this.flashTimer = Array.from({ length: this.height }, () =>
      new Float32Array(this.width),
    );

    this.streams = Array.from({ length: this.width }, (_, col) =>
      this.#createStream(col, -this.rng() * this.height * 0.9, false),
    );
    this.hasActiveFlash = false;
  }

  #pickGlyph() {
    return RAIN_ALPHABET[Math.floor(this.rng() * RAIN_ALPHABET.length)];
  }

  #createStream(col, startY = null, forceLock = false) {
    const initialY =
      startY !== null ? startY : -this.rng() * Math.max(3, this.height * 0.45);
    const minTrail = Math.max(4, Math.floor(this.height / 5));
    const maxTrail = Math.max(7, Math.floor(this.height / 2));
    const trailLen = minTrail + Math.floor(this.rng() * (maxTrail - minTrail + 1));
    const speedFactor = forceLock
      ? 1.05 + this.rng() * 0.4
      : 0.75 + this.rng() * 0.6;
    const chars = Array.from({ length: this.height + 2 }, () => this.#pickGlyph());

    return {
      col,
      headY: initialY,
      speed: this.baseSpeed * speedFactor,
      trailLen,
      forceLock,
      chars,
      shimmerAccum: 0,
    };
  }

  #findFirstUnrevealedRow(col) {
    for (let r = 0; r < this.height; r += 1) {
      if (this.rows[r][col] !== " " && this.revealed[r][col] === 0) {
        return r;
      }
    }
    return -1;
  }

  get isComplete() {
    if (this.totalTargets === 0) return true;
    return (
      this.revealedCount >= this.totalTargets &&
      !this.hasActiveFlash &&
      this.streams.every((s) => s === null)
    );
  }

  get progress() {
    if (this.totalTargets === 0) return 1;
    return this.revealedCount / this.totalTargets;
  }

  step(rawDt) {
    if (this.isComplete) return;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;

    const p = Math.min(1, this.elapsed / this.revealDeadline);
    const unlockProb = p >= 0.78 ? 1.0 : 0.28 + 0.72 * p ** 1.4;
    const pastDeadline = this.elapsed >= this.revealDeadline;

    let anyFlash = false;
    for (let r = 0; r < this.height; r += 1) {
      const rowFlash = this.flashTimer[r];
      for (let c = 0; c < this.width; c += 1) {
        if (rowFlash[c] > 0) {
          rowFlash[c] = Math.max(0, rowFlash[c] - dt);
          if (rowFlash[c] > 0) anyFlash = true;
        }
      }
    }

    for (let c = 0; c < this.width; c += 1) {
      const stream = this.streams[c];
      if (!stream) {
        if (this.revealedCount < this.totalTargets && pastDeadline) {
          const topMissing = this.#findFirstUnrevealedRow(c);
          if (topMissing !== -1) {
            this.streams[c] = this.#createStream(c, topMissing - 1, true);
          }
        }
        continue;
      }

      const prevRow = Math.floor(stream.headY);
      stream.headY += stream.speed * dt;
      const newRow = Math.floor(stream.headY);

      stream.shimmerAccum += dt;
      if (stream.shimmerAccum >= 0.04) {
        stream.shimmerAccum = 0;
        for (let i = 0; i < stream.chars.length; i += 1) {
          if (this.rng() < 0.2) {
            stream.chars[i] = this.#pickGlyph();
          }
        }
      }

      const startR = Math.max(0, prevRow + 1);
      const endR = Math.min(this.height - 1, newRow);
      for (let r = startR; r <= endR; r += 1) {
        if (this.rows[r][c] !== " " && this.revealed[r][c] === 0) {
          if (stream.forceLock || this.rng() < unlockProb) {
            this.revealed[r][c] = 1;
            this.flashTimer[r][c] = 0.12;
            anyFlash = true;
            this.revealedCount += 1;
          }
        }
      }

      if (pastDeadline) {
        stream.forceLock = true;
      }

      if (stream.headY - stream.trailLen > this.height) {
        if (this.revealedCount < this.totalTargets) {
          if (!pastDeadline) {
            this.streams[c] = this.#createStream(c, null, false);
          } else {
            const topMissing = this.#findFirstUnrevealedRow(c);
            this.streams[c] =
              topMissing !== -1
                ? this.#createStream(c, topMissing - 1, true)
                : null;
          }
        } else {
          this.streams[c] = null;
        }
      }
    }

    this.hasActiveFlash = anyFlash;
  }
}

function createGridMask(height, width) {
  return Array.from({ length: height }, () => new Uint8Array(width));
}

function createFlashGrid(height, width) {
  return Array.from({ length: height }, () => new Float32Array(width));
}

function decayFlashGrid(flashTimer, width, height, dt) {
  let anyFlash = false;
  for (let r = 0; r < height; r += 1) {
    const rowFlash = flashTimer[r];
    for (let c = 0; c < width; c += 1) {
      if (rowFlash[c] > 0) {
        rowFlash[c] = Math.max(0, rowFlash[c] - dt);
        if (rowFlash[c] > 0) anyFlash = true;
      }
    }
  }
  return anyFlash;
}

/**
 * Gravity-driven Falling Pieces engine: characters drop from row 0 into place.
 */
export class FallingPiecesEngine {
  constructor(art, options = {}) {
    this.rows = art.rows;
    this.width = art.width;
    this.height = art.height;
    this.totalTargets = art.totalTargets;
    this.spawnDuration = Math.max(0.5, options.duration ?? 5.5);
    this.rng = createRng(options.seed ?? null);

    this.elapsed = 0;
    this.landedCount = 0;
    this.nextSpawnIdx = 0;
    this.hasActiveFlash = false;

    this.landed = createGridMask(this.height, this.width);
    this.flashTimer = createFlashGrid(this.height, this.width);

    const baseVy = Math.max(14, this.height * 0.42); // rows/sec
    const baseGravity = Math.max(70, this.height * 3.0); // rows/sec^2
    const scatter = Math.max(3, this.height * 0.35);

    const candidates = [];
    for (let r = 0; r < this.height; r += 1) {
      const row = this.rows[r];
      for (let c = 0; c < this.width; c += 1) {
        const ch = row[c];
        if (ch === " ") continue;
        const priority = this.height - 1 - r + this.rng() * scatter;
        candidates.push({
          priority,
          piece: {
            targetRow: r,
            targetCol: c,
            drawCol: c,
            drawRow: 0,
            char: ch,
            y: 0,
            vy: baseVy * (0.8 + this.rng() * 0.5),
            gravity: baseGravity * (0.85 + this.rng() * 0.4),
          },
        });
      }
    }

    candidates.sort((a, b) => a.priority - b.priority);
    this.pieces = candidates.map((entry) => entry.piece);
    this.active = [];
  }

  get revealed() {
    return this.landed;
  }

  get activeParticles() {
    return this.active;
  }

  get revealedCount() {
    return this.landedCount;
  }

  get isComplete() {
    if (this.totalTargets === 0) return true;
    return this.landedCount >= this.totalTargets && !this.hasActiveFlash;
  }

  get progress() {
    if (this.totalTargets === 0) return 1;
    return this.landedCount / this.totalTargets;
  }

  step(rawDt) {
    if (this.isComplete) return;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;

    let anyFlash = decayFlashGrid(this.flashTimer, this.width, this.height, dt);

    const spawnRatio = Math.min(1, this.elapsed / this.spawnDuration);
    const targetSpawned = Math.min(
      this.totalTargets,
      Math.floor(this.totalTargets * spawnRatio) + 1,
    );
    while (this.nextSpawnIdx < targetSpawned) {
      this.active.push(this.pieces[this.nextSpawnIdx]);
      this.nextSpawnIdx += 1;
    }

    const stillFalling = [];
    for (const piece of this.active) {
      piece.y += piece.vy * dt + 0.5 * piece.gravity * dt * dt;
      piece.vy += piece.gravity * dt;

      if (piece.y >= piece.targetRow) {
        this.landed[piece.targetRow][piece.targetCol] = 1;
        this.flashTimer[piece.targetRow][piece.targetCol] = 0.11;
        anyFlash = true;
        this.landedCount += 1;
      } else {
        piece.drawRow = piece.y;
        stillFalling.push(piece);
      }
    }
    this.active = stillFalling;
    this.hasActiveFlash = anyFlash;
  }
}

/**
 * Vortex Scatter engine: scattered glyphs swirl inward into the portrait.
 */
export class ScatterAssembleEngine {
  constructor(art, options = {}) {
    this.rows = art.rows;
    this.width = art.width;
    this.height = art.height;
    this.totalTargets = art.totalTargets;
    this.duration = Math.max(0.6, options.duration ?? 5.5);
    this.rng = createRng(options.seed ?? null);

    this.elapsed = 0;
    this.revealedCount = 0;
    this.nextIdx = 0;
    this.hasActiveFlash = false;

    this.revealed = createGridMask(this.height, this.width);
    this.flashTimer = createFlashGrid(this.height, this.width);

    const cx = (this.width - 1) / 2;
    const cy = (this.height - 1) / 2;
    const maxRadius = Math.max(12, Math.hypot(this.width, this.height) * 0.55);

    const pending = [];
    for (let r = 0; r < this.height; r += 1) {
      const row = this.rows[r];
      for (let c = 0; c < this.width; c += 1) {
        const ch = row[c];
        if (ch === " ") continue;
        const angle = this.rng() * Math.PI * 2;
        const dist = maxRadius * (0.35 + this.rng() * 0.65);
        const startCol = Math.max(
          -this.width * 0.15,
          Math.min(this.width * 1.15, cx + Math.cos(angle) * dist),
        );
        const startRow = Math.max(
          -this.height * 0.15,
          Math.min(this.height * 1.15, cy + (Math.sin(angle) * dist) / 1.95),
        );
        const delay = this.rng() * this.duration * 0.52;
        const travel = this.duration * (0.34 + this.rng() * 0.22);
        pending.push({
          targetRow: r,
          targetCol: c,
          startCol,
          startRow,
          drawCol: startCol,
          drawRow: startRow,
          swirl: (this.rng() > 0.5 ? 1 : -1) * (0.8 + this.rng() * 1.1),
          delay,
          travel,
          char: ch,
        });
      }
    }

    pending.sort((a, b) => a.delay - b.delay);
    this.pending = pending;
    this.activeParticles = [];
  }

  get isComplete() {
    if (this.totalTargets === 0) return true;
    return (
      this.revealedCount >= this.totalTargets &&
      !this.hasActiveFlash &&
      this.activeParticles.length === 0
    );
  }

  get progress() {
    return this.totalTargets === 0 ? 1 : this.revealedCount / this.totalTargets;
  }

  step(rawDt) {
    if (this.isComplete) return;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;

    let anyFlash = decayFlashGrid(this.flashTimer, this.width, this.height, dt);

    while (
      this.nextIdx < this.pending.length &&
      this.pending[this.nextIdx].delay <= this.elapsed
    ) {
      this.activeParticles.push(this.pending[this.nextIdx]);
      this.nextIdx += 1;
    }

    const remaining = [];
    for (const p of this.activeParticles) {
      const t = (this.elapsed - p.delay) / p.travel;
      if (t >= 1) {
        this.revealed[p.targetRow][p.targetCol] = 1;
        this.flashTimer[p.targetRow][p.targetCol] = 0.11;
        anyFlash = true;
        this.revealedCount += 1;
        continue;
      }
      const ease = 1 - (1 - t) ** 3;
      const dx = p.targetCol - p.startCol;
      const dy = p.targetRow - p.startRow;
      const theta = (1 - ease) * p.swirl;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const remX = dx * (1 - ease);
      const remY = dy * (1 - ease);
      p.drawCol = p.targetCol - (remX * cos - remY * sin * 1.95);
      p.drawRow = p.targetRow - ((remX * sin) / 1.95 + remY * cos);
      remaining.push(p);
    }
    this.activeParticles = remaining;
    this.hasActiveFlash = anyFlash;
  }
}

/**
 * Center Ripple engine: radial shockwave pops digits upward from center outward.
 */
export class RippleRevealEngine {
  constructor(art, options = {}) {
    this.rows = art.rows;
    this.width = art.width;
    this.height = art.height;
    this.totalTargets = art.totalTargets;
    this.duration = Math.max(0.6, options.duration ?? 5.5);
    this.waveDuration = this.duration * 0.78;
    this.rng = createRng(options.seed ?? null);

    this.elapsed = 0;
    this.revealedCount = 0;
    this.nextIdx = 0;
    this.hasActiveFlash = false;

    this.revealed = createGridMask(this.height, this.width);
    this.flashTimer = createFlashGrid(this.height, this.width);

    const cx = (this.width - 1) / 2;
    const cy = (this.height - 1) / 2;
    const maxDist = Math.max(1, Math.hypot(cx, cy * 1.95));

    const ordered = [];
    for (let r = 0; r < this.height; r += 1) {
      const row = this.rows[r];
      for (let c = 0; c < this.width; c += 1) {
        const ch = row[c];
        if (ch === " ") continue;
        const normD = Math.hypot(c - cx, (r - cy) * 1.95) / maxDist;
        const wakeAt = Math.max(0, normD + (this.rng() - 0.5) * 0.05);
        ordered.push({
          targetRow: r,
          targetCol: c,
          drawCol: c,
          drawRow: r,
          wakeAt,
          age: 0,
          bounceTime: 0.28,
          char: ch,
        });
      }
    }

    ordered.sort((a, b) => a.wakeAt - b.wakeAt);
    this.ordered = ordered;
    this.activeParticles = [];
  }

  get isComplete() {
    if (this.totalTargets === 0) return true;
    return (
      this.revealedCount >= this.totalTargets &&
      !this.hasActiveFlash &&
      this.activeParticles.length === 0
    );
  }

  get progress() {
    return this.totalTargets === 0 ? 1 : this.revealedCount / this.totalTargets;
  }

  step(rawDt) {
    if (this.isComplete) return;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;

    let anyFlash = decayFlashGrid(this.flashTimer, this.width, this.height, dt);
    const waveFront = this.elapsed / this.waveDuration;

    while (
      this.nextIdx < this.ordered.length &&
      this.ordered[this.nextIdx].wakeAt <= waveFront
    ) {
      this.activeParticles.push(this.ordered[this.nextIdx]);
      this.nextIdx += 1;
    }

    const bouncing = [];
    for (const p of this.activeParticles) {
      p.age += dt;
      const u = p.age / p.bounceTime;
      if (u >= 1) {
        this.revealed[p.targetRow][p.targetCol] = 1;
        this.flashTimer[p.targetRow][p.targetCol] = 0.12;
        anyFlash = true;
        this.revealedCount += 1;
      } else {
        p.drawRow = Math.max(0, p.targetRow - Math.sin(u * Math.PI) * 1.6);
        bouncing.push(p);
      }
    }
    this.activeParticles = bouncing;
    this.hasActiveFlash = anyFlash;
  }
}

/**
 * Cyber Decode engine: diagonal sweep scrambles cipher glyphs before locking.
 */
export class CipherDecodeEngine {
  constructor(art, options = {}) {
    this.rows = art.rows;
    this.width = art.width;
    this.height = art.height;
    this.totalTargets = art.totalTargets;
    this.duration = Math.max(0.6, options.duration ?? 5.5);
    this.scanDuration = this.duration * 0.78;
    this.rng = createRng(options.seed ?? null);

    this.elapsed = 0;
    this.revealedCount = 0;
    this.nextIdx = 0;
    this.hasActiveFlash = false;

    this.revealed = createGridMask(this.height, this.width);
    this.flashTimer = createFlashGrid(this.height, this.width);

    const wDenom = Math.max(1, this.width - 1);
    const hDenom = Math.max(1, this.height - 1);
    const ordered = [];

    for (let r = 0; r < this.height; r += 1) {
      const row = this.rows[r];
      for (let c = 0; c < this.width; c += 1) {
        const ch = row[c];
        if (ch === " ") continue;
        const scanAt =
          (r / hDenom) * 0.7 + (c / wDenom) * 0.25 + this.rng() * 0.1;
        ordered.push({
          targetRow: r,
          targetCol: c,
          drawCol: c,
          drawRow: r,
          scanAt,
          age: 0,
          glyphTimer: 0,
          scrambleDuration: 0.24 + this.rng() * 0.22,
          char: RAIN_ALPHABET[Math.floor(this.rng() * RAIN_ALPHABET.length)],
        });
      }
    }

    ordered.sort((a, b) => a.scanAt - b.scanAt);
    this.ordered = ordered;
    this.activeParticles = [];
  }

  get isComplete() {
    if (this.totalTargets === 0) return true;
    return (
      this.revealedCount >= this.totalTargets &&
      !this.hasActiveFlash &&
      this.activeParticles.length === 0
    );
  }

  get progress() {
    return this.totalTargets === 0 ? 1 : this.revealedCount / this.totalTargets;
  }

  step(rawDt) {
    if (this.isComplete) return;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;

    let anyFlash = decayFlashGrid(this.flashTimer, this.width, this.height, dt);
    const front = this.elapsed / this.scanDuration;

    while (
      this.nextIdx < this.ordered.length &&
      this.ordered[this.nextIdx].scanAt <= front
    ) {
      this.activeParticles.push(this.ordered[this.nextIdx]);
      this.nextIdx += 1;
    }

    const decoding = [];
    for (const p of this.activeParticles) {
      p.age += dt;
      p.glyphTimer += dt;
      if (p.age >= p.scrambleDuration) {
        this.revealed[p.targetRow][p.targetCol] = 1;
        this.flashTimer[p.targetRow][p.targetCol] = 0.1;
        anyFlash = true;
        this.revealedCount += 1;
      } else {
        if (p.glyphTimer >= 0.04) {
          p.glyphTimer = 0;
          p.char = RAIN_ALPHABET[Math.floor(this.rng() * RAIN_ALPHABET.length)];
        }
        decoding.push(p);
      }
    }
    this.activeParticles = decoding;
    this.hasActiveFlash = anyFlash;
  }
}

/**
 * Slice Interlace engine: horizontal rows slide in from alternating edges.
 */
export class InterlaceSliceEngine {
  constructor(art, options = {}) {
    this.rows = art.rows;
    this.width = art.width;
    this.height = art.height;
    this.totalTargets = art.totalTargets;
    this.duration = Math.max(0.6, options.duration ?? 5.5);
    this.rng = createRng(options.seed ?? null);

    this.elapsed = 0;
    this.revealedCount = 0;
    this.nextBandIdx = 0;
    this.hasActiveFlash = false;

    this.revealed = createGridMask(this.height, this.width);
    this.flashTimer = createFlashGrid(this.height, this.width);

    const hDenom = Math.max(1, this.height - 1);
    const bandSpecs = [];
    for (let r = 0; r < this.height; r += 1) {
      const row = this.rows[r];
      const cells = [];
      for (let c = 0; c < this.width; c += 1) {
        if (row[c] !== " ") {
          cells.push({ targetRow: r, targetCol: c, char: row[c] });
        }
      }
      if (cells.length === 0) continue;
      const fromLeft = r % 2 === 0;
      const offsetCols = (fromLeft ? -1 : 1) * (this.width * 0.65);
      const delay = (r / hDenom) * this.duration * 0.5 + this.rng() * 0.12;
      const travel = this.duration * 0.36;
      bandSpecs.push({ r, cells, offsetCols, delay, travel });
    }

    bandSpecs.sort((a, b) => a.delay - b.delay);
    this.bandSpecs = bandSpecs;
    this.activeBands = [];
    this.activeParticles = [];
  }

  get isComplete() {
    if (this.totalTargets === 0) return true;
    return (
      this.revealedCount >= this.totalTargets &&
      !this.hasActiveFlash &&
      this.activeBands.length === 0
    );
  }

  get progress() {
    return this.totalTargets === 0 ? 1 : this.revealedCount / this.totalTargets;
  }

  step(rawDt) {
    if (this.isComplete) return;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;

    let anyFlash = decayFlashGrid(this.flashTimer, this.width, this.height, dt);

    while (
      this.nextBandIdx < this.bandSpecs.length &&
      this.bandSpecs[this.nextBandIdx].delay <= this.elapsed
    ) {
      this.activeBands.push(this.bandSpecs[this.nextBandIdx]);
      this.nextBandIdx += 1;
    }

    const movingBands = [];
    const particles = [];
    for (const band of this.activeBands) {
      const t = (this.elapsed - band.delay) / band.travel;
      if (t >= 1) {
        for (const cell of band.cells) {
          this.revealed[cell.targetRow][cell.targetCol] = 1;
          this.flashTimer[cell.targetRow][cell.targetCol] = 0.09;
          this.revealedCount += 1;
        }
        anyFlash = true;
      } else {
        const ease = 1 - (1 - t) ** 3;
        const shift = band.offsetCols * (1 - ease);
        for (const cell of band.cells) {
          particles.push({
            targetRow: cell.targetRow,
            targetCol: cell.targetCol,
            drawCol: cell.targetCol + shift,
            drawRow: cell.targetRow,
            char: cell.char,
          });
        }
        movingBands.push(band);
      }
    }

    this.activeBands = movingBands;
    this.activeParticles = particles;
    this.hasActiveFlash = anyFlash;
  }
}

/**
 * Interactive spring-damper distortion and glitch field driven by cursor motion.
 * Displacements are stored in cell units (ox in columns, oy in rows) so physics
 * remains independent of canvas zoom or window resizing.
 */
export class DistortionField {
  constructor(width, height, options = {}) {
    this.width = Math.max(0, width);
    this.height = Math.max(0, height);
    const size = this.width * this.height;

    this.ox = new Float32Array(size);
    this.oy = new Float32Array(size);
    this.vx = new Float32Array(size);
    this.vy = new Float32Array(size);
    this.glitch = new Float32Array(size);
    this.glitchGlyph = new Uint16Array(size);

    this.rng = createRng(options.seed ?? null);
    this.radiusCols = options.radiusCols ?? Math.max(7, this.width * 0.075);
    this.radiusRows = options.radiusRows ?? Math.max(4, this.radiusCols / 1.95);
    this.stiffness = options.stiffness ?? 150;
    this.damping = options.damping ?? 14;

    this.elapsed = 0;
    this.glyphTimer = 0;
    this.isActive = false;

    for (let i = 0; i < size; i += 1) {
      this.glitchGlyph[i] = Math.floor(this.rng() * RAIN_ALPHABET.length);
    }
  }

  clear() {
    this.ox.fill(0);
    this.oy.fill(0);
    this.vx.fill(0);
    this.vy.fill(0);
    this.glitch.fill(0);
    this.isActive = false;
  }

  /**
   * Inject radial repulsion, cursor wake drag, and glyph scramble around (colF, rowF).
   */
  applyPointer(colF, rowF, velCol = 0, velRow = 0) {
    if (this.width === 0 || this.height === 0) return;

    const rCols = this.radiusCols;
    const rRows = this.radiusRows;
    const minC = Math.max(0, Math.floor(colF - rCols));
    const maxC = Math.min(this.width - 1, Math.ceil(colF + rCols));
    const minR = Math.max(0, Math.floor(rowF - rRows));
    const maxR = Math.min(this.height - 1, Math.ceil(rowF + rRows));

    const speed = Math.hypot(velCol, velRow * 1.95);
    const moveBoost = Math.min(2.4, Math.max(0.45, speed / 36));
    const dragX = Math.max(-18, Math.min(18, velCol * 0.28));
    const dragY = Math.max(-10, Math.min(10, velRow * 0.28));

    for (let r = minR; r <= maxR; r += 1) {
      const ny = (r - rowF) / rRows;
      const ny2 = ny * ny;
      const rowOffset = r * this.width;

      for (let c = minC; c <= maxC; c += 1) {
        const nx = (c - colF) / rCols;
        const d2 = nx * nx + ny2;
        if (d2 >= 1) continue;

        const d = Math.sqrt(d2);
        const falloff = (1 - d) * (1 - d);
        const idx = rowOffset + c;

        const invD = d > 0.001 ? 1 / d : 0;
        const wave = 1 + 0.35 * Math.sin(d * 11 - this.elapsed * 18);
        const push = 24 * falloff * moveBoost * wave;

        this.vx[idx] += (nx * invD * push + dragX * falloff) * 0.45;
        this.vy[idx] += (ny * invD * push * 0.55 + dragY * falloff) * 0.45;

        // Clamp velocity spikes during very fast cursor flicks
        this.vx[idx] = Math.max(-42, Math.min(42, this.vx[idx]));
        this.vy[idx] = Math.max(-24, Math.min(24, this.vy[idx]));

        const glitchBoost = Math.min(1, falloff * (0.45 + 0.55 * (moveBoost / 2.4)));
        if (glitchBoost > this.glitch[idx]) {
          this.glitch[idx] = glitchBoost;
        }
        this.isActive = true;
      }
    }
  }

  /**
   * Advance spring recovery and glitch decay.
   */
  step(rawDt) {
    if (!this.isActive) return;

    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.elapsed += dt;
    this.glyphTimer += dt;
    const refreshGlyphs = this.glyphTimer >= 0.045;
    if (refreshGlyphs) {
      this.glyphTimer = 0;
    }

    const k = this.stiffness;
    const damp = this.damping;
    const len = this.ox.length;
    let anyActive = false;

    for (let i = 0; i < len; i += 1) {
      let x = this.ox[i];
      let y = this.oy[i];
      let vx = this.vx[i];
      let vy = this.vy[i];
      let g = this.glitch[i];

      if (x === 0 && y === 0 && vx === 0 && vy === 0 && g === 0) {
        continue;
      }

      const ax = -k * x - damp * vx;
      const ay = -k * y - damp * vy;
      vx += ax * dt;
      vy += ay * dt;
      x = Math.max(-3.5, Math.min(3.5, x + vx * dt));
      y = Math.max(-2.0, Math.min(2.0, y + vy * dt));
      g = Math.max(0, g - dt * 2.5);

      if (refreshGlyphs && g > 0.12) {
        this.glitchGlyph[i] = Math.floor(this.rng() * RAIN_ALPHABET.length);
      }

      if (
        Math.abs(x) < 0.004 &&
        Math.abs(y) < 0.004 &&
        Math.abs(vx) < 0.02 &&
        Math.abs(vy) < 0.02 &&
        g < 0.015
      ) {
        this.ox[i] = 0;
        this.oy[i] = 0;
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.glitch[i] = 0;
      } else {
        this.ox[i] = x;
        this.oy[i] = y;
        this.vx[i] = vx;
        this.vy[i] = vy;
        this.glitch[i] = g;
        anyActive = true;
      }
    }

    this.isActive = anyActive;
  }
}
