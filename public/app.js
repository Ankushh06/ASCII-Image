import {
  CipherDecodeEngine,
  DistortionField,
  FallingPiecesEngine,
  InterlaceSliceEngine,
  MatrixRainEngine,
  RAIN_ALPHABET,
  RippleRevealEngine,
  ScatterAssembleEngine,
  getDensityTier,
  parseArtGrid,
} from "./animations.js";
import { decodeGif, isGifBytes } from "./gif_decoder.js";
import { decodeImageFile, rgbaToAscii } from "./photo_to_ascii.js";

const FONT_STACK = '"Cascadia Mono", Consolas, "Courier New", monospace';

const MATRIX_FINAL_SHADES = ["#22c55e", "#4ade80", "#bbf7d0"];
const WHITE_FINAL_SHADES = ["#94a3b8", "#cbd5e1", "#f8fafc"];

const EFFECTS = {
  matrix: {
    label: "Matrix Rain",
    duration: 6.0,
    Engine: MatrixRainEngine,
    toneOnLabel: "Green Shade",
    toneOffLabel: "White Final",
    activeColor: "#4ade80",
    flashColor: "#f0fdf4",
  },
  falling: {
    label: "Falling Pieces",
    duration: 5.5,
    Engine: FallingPiecesEngine,
    toneOnLabel: "Cyan/Gold",
    toneOffLabel: "Monochrome",
    activeColor: "#38bdf8",
    flashColor: "#fde047",
  },
  scatter: {
    label: "Vortex Scatter",
    duration: 5.5,
    Engine: ScatterAssembleEngine,
    toneOnLabel: "Violet/Cyan",
    toneOffLabel: "Monochrome",
    activeColor: "#a78bfa",
    flashColor: "#38bdf8",
  },
  ripple: {
    label: "Center Ripple",
    duration: 5.0,
    Engine: RippleRevealEngine,
    toneOnLabel: "Neon Pulse",
    toneOffLabel: "Monochrome",
    activeColor: "#f472b6",
    flashColor: "#67e8f9",
  },
  decode: {
    label: "Cyber Decode",
    duration: 5.5,
    Engine: CipherDecodeEngine,
    toneOnLabel: "Amber/Green",
    toneOffLabel: "Monochrome",
    activeColor: "#facc15",
    flashColor: "#4ade80",
  },
  interlace: {
    label: "Slice Interlace",
    duration: 4.8,
    Engine: InterlaceSliceEngine,
    toneOnLabel: "Teal Scan",
    toneOffLabel: "Monochrome",
    activeColor: "#2dd4bf",
    flashColor: "#e0f2fe",
  },
};
const EFFECT_ORDER = Object.keys(EFFECTS);

const stage = document.getElementById("stage");
const bgRainCanvas = document.getElementById("bgRainCanvas");
const bgCtx = bgRainCanvas.getContext("2d");
const welcomeView = document.getElementById("welcomeView");
const canvas = document.getElementById("artCanvas");
const ctx = canvas.getContext("2d");

const controlSidebar = document.getElementById("controlSidebar");
const drawerBackdrop = document.getElementById("drawerBackdrop");
const btnOpenDrawer = document.getElementById("btnOpenDrawer");
const btnCloseDrawer = document.getElementById("btnCloseDrawer");
const btnMobileBrand = document.getElementById("btnMobileBrand");

const stageHud = document.getElementById("stageHud");
const btnHudMode = document.getElementById("btnHudMode");
const btnHudReplay = document.getElementById("btnHudReplay");
const btnStageFullscreen = document.getElementById("btnStageFullscreen");

const btnBrandHome = document.getElementById("btnBrandHome");
const artMeta = document.getElementById("artMeta");
const statusText = document.getElementById("statusText");
const errorBanner = document.getElementById("errorBanner");
const dropOverlay = document.getElementById("dropOverlay");

const photoInput = document.getElementById("photoInput");
const txtInput = document.getElementById("txtInput");
const urlForm = document.getElementById("urlForm");
const urlInput = document.getElementById("urlInput");
const btnSideSamplePhoto = document.getElementById("btnSideSamplePhoto");
const btnSideSampleGif = document.getElementById("btnSideSampleGif");
const btnLoadSavedArt = document.getElementById("btnLoadSavedArt");
const btnTrySamplePhoto = document.getElementById("btnTrySamplePhoto");
const btnTrySampleGif = document.getElementById("btnTrySampleGif");

const effectGrid = document.getElementById("effectGrid");
const effectButtons = Array.from(effectGrid.querySelectorAll("[data-mode]"));
const btnReplay = document.getElementById("btnReplay");
const btnFullscreen = document.getElementById("btnFullscreen");
const fullscreenLabel = document.getElementById("fullscreenLabel");
const speedRange = document.getElementById("speedRange");
const speedValue = document.getElementById("speedValue");
const btnTone = document.getElementById("btnTone");
const btnDistort = document.getElementById("btnDistort");
const distortLabel = document.getElementById("distortLabel");

const photoGroup = document.getElementById("photoGroup");
const photoWidth = document.getElementById("photoWidth");
const photoWidthVal = document.getElementById("photoWidthVal");
const photoContrast = document.getElementById("photoContrast");
const photoContrastVal = document.getElementById("photoContrastVal");
const photoEdge = document.getElementById("photoEdge");
const photoEdgeVal = document.getElementById("photoEdgeVal");
const btnInkMode = document.getElementById("btnInkMode");

const gifRow = document.getElementById("gifRow");
const btnGifToggle = document.getElementById("btnGifToggle");
const gifFrameMeta = document.getElementById("gifFrameMeta");

const exportGroup = document.getElementById("exportGroup");
const btnCopyTxt = document.getElementById("btnCopyTxt");
const btnDownloadTxt = document.getElementById("btnDownloadTxt");
const btnDownloadPng = document.getElementById("btnDownloadPng");
const btnBackHome = document.getElementById("btnBackHome");

const state = {
  view: "welcome", // "welcome" | "studio"
  art: null,
  rawArtText: "",
  filename: "",
  mode: "matrix", // "matrix" | "falling"
  speedMultiplier: 1.0,
  whiteFinal: false,
  colorDrops: true,
  distortEnabled: true,
  photoBuffer: null,
  gifData: null,
  gifFrames: null,
  gifDelays: null,
  gifIndex: 0,
  gifElapsed: 0,
  gifPlaying: true,
  photoSettings: {
    width: 160,
    contrast: 1.25,
    edgeBoost: 0.25,
    inkMode: false,
  },
  engine: null,
  distortion: null,
  lastPointer: null,
  rafId: null,
  lastTime: 0,
  bgRafId: null,
  bgDrops: [],
  bgCols: 0,
  bgLastTick: 0,
  metrics: {
    fontSize: 10,
    charW: 6,
    rowH: 11.7,
    cssW: 800,
    cssH: 500,
  },
};

function getEffectConfig(mode = state.mode) {
  return EFFECTS[mode] || EFFECTS.matrix;
}

function getNextMode(mode = state.mode) {
  const idx = EFFECT_ORDER.indexOf(mode);
  return EFFECT_ORDER[(idx + 1) % EFFECT_ORDER.length];
}

function updateToneButtonLabel() {
  const effect = getEffectConfig();
  if (state.mode === "matrix") {
    btnTone.textContent = state.whiteFinal
      ? effect.toneOffLabel
      : effect.toneOnLabel;
  } else {
    btnTone.textContent = state.colorDrops
      ? effect.toneOnLabel
      : effect.toneOffLabel;
  }
}

function updateDistortButton() {
  btnDistort.classList.toggle("is-on", state.distortEnabled);
  distortLabel.textContent = state.distortEnabled
    ? "Distort: On"
    : "Distort: Off";
  canvas.classList.toggle("distort-cursor", state.distortEnabled);
}

function updateGifControls() {
  if (!state.gifFrames) {
    gifRow.hidden = true;
    return;
  }
  gifRow.hidden = false;
  btnGifToggle.classList.toggle("is-on", state.gifPlaying);
  btnGifToggle.textContent = state.gifPlaying ? "Pause GIF" : "Play GIF";
  gifFrameMeta.textContent = `Frame ${state.gifIndex + 1} / ${state.gifFrames.length}`;
}

function updateFullscreenButtons() {
  const isFull = document.fullscreenElement === stage;
  btnStageFullscreen.textContent = isFull ? "Exit Fullscreen" : "Fullscreen";
  fullscreenLabel.textContent = isFull ? "Exit Full" : "Fullscreen";
}

/* Subtle ambient Matrix rain behind the default welcome card */
function resizeBgRain() {
  const w = Math.max(200, stage.clientWidth);
  const h = Math.max(160, stage.clientHeight);
  bgRainCanvas.width = w;
  bgRainCanvas.height = h;
  const colStep = 18;
  state.bgCols = Math.max(1, Math.floor(w / colStep));
  state.bgDrops = Array.from({ length: state.bgCols }, () =>
    Math.floor(Math.random() * (h / 18)),
  );
}

function stopAmbientRain() {
  if (state.bgRafId !== null) {
    cancelAnimationFrame(state.bgRafId);
    state.bgRafId = null;
  }
  bgRainCanvas.hidden = true;
}

function startAmbientRain() {
  if (state.view !== "welcome") return;
  bgRainCanvas.hidden = false;
  resizeBgRain();

  if (state.bgRafId !== null) return;
  state.bgLastTick = performance.now();

  const tickBg = (now) => {
    if (state.view !== "welcome") {
      state.bgRafId = null;
      return;
    }
    if (now - state.bgLastTick >= 55) {
      state.bgLastTick = now;
      const w = bgRainCanvas.width;
      const h = bgRainCanvas.height;
      bgCtx.fillStyle = "rgba(3, 6, 5, 0.16)";
      bgCtx.fillRect(0, 0, w, h);
      bgCtx.font = `14px ${FONT_STACK}`;

      for (let i = 0; i < state.bgCols; i += 1) {
        const glyph =
          RAIN_ALPHABET[Math.floor(Math.random() * RAIN_ALPHABET.length)];
        const x = i * 18;
        const y = state.bgDrops[i] * 18;
        bgCtx.fillStyle = Math.random() > 0.85 ? "#86efac" : "#15803d";
        bgCtx.fillText(glyph, x, y);

        if (y > h && Math.random() > 0.96) {
          state.bgDrops[i] = 0;
        } else {
          state.bgDrops[i] += 1;
        }
      }
    }
    state.bgRafId = requestAnimationFrame(tickBg);
  };

  state.bgRafId = requestAnimationFrame(tickBg);
}

function showWelcomeView() {
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
  state.view = "welcome";
  state.engine = null;
  state.art = null;
  state.photoBuffer = null;
  state.gifData = null;
  state.gifFrames = null;
  state.gifDelays = null;

  errorBanner.hidden = true;
  welcomeView.hidden = false;
  canvas.hidden = true;
  stageHud.hidden = true;
  photoGroup.hidden = true;
  gifRow.hidden = true;
  exportGroup.hidden = true;
  btnReplay.disabled = true;
  artMeta.textContent = "Ready for a photo or GIF";
  statusText.textContent = "Upload a photo or GIF, or try a sample to start";

  startAmbientRain();
}

function showStudioView() {
  state.view = "studio";
  stopAmbientRain();
  welcomeView.hidden = true;
  canvas.hidden = false;
  stageHud.hidden = false;
  exportGroup.hidden = false;
  btnReplay.disabled = false;
}

function measureCanvasMetrics() {
  if (!state.art || state.art.width === 0 || state.art.height === 0) return;

  const isCompact = stage.clientWidth <= 560;
  const padX = isCompact ? 16 : 32;
  const padY = isCompact ? 80 : 56;
  const availW = Math.max(100, stage.clientWidth - padX);
  const availH = Math.max(100, stage.clientHeight - padY);

  ctx.font = `10px ${FONT_STACK}`;
  const refCharW = Math.max(4, ctx.measureText("M").width);
  const refRowH = refCharW * 1.95;

  const scaleW = availW / (state.art.width * refCharW);
  const scaleH = availH / (state.art.height * refRowH);
  const fontSize = Math.max(1.2, Math.min(22, 10 * Math.min(scaleW, scaleH)));

  ctx.font = `${fontSize}px ${FONT_STACK}`;
  const charW = ctx.measureText("M").width;
  const rowH = charW * 1.95;

  const cssW = Math.ceil(state.art.width * charW);
  const cssH = Math.ceil(state.art.height * rowH);
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.width = Math.max(1, Math.floor(cssW * dpr));
  canvas.height = Math.max(1, Math.floor(cssH * dpr));

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = `${fontSize}px ${FONT_STACK}`;
  ctx.textBaseline = "top";

  state.metrics = { fontSize, charW, rowH, cssW, cssH };
}

function getActiveRows() {
  if (state.gifFrames && state.gifFrames.length > 0) {
    return state.gifFrames[state.gifIndex].rows;
  }
  return state.engine ? state.engine.rows : [];
}

function drawCell(ch, r, c, width, baseColor, lastColor, drawCol = c, drawRow = r) {
  const { charW, rowH } = state.metrics;
  const dist = state.distortEnabled ? state.distortion : null;

  if (dist && dist.isActive) {
    const idx = r * width + c;
    const ox = dist.ox[idx];
    const oy = dist.oy[idx];
    const g = dist.glitch[idx];

    if (ox !== 0 || oy !== 0 || g !== 0) {
      const drawX = (drawCol + ox) * charW;
      const drawY = (drawRow + oy) * rowH;
      const glyph = g > 0.28 ? RAIN_ALPHABET[dist.glitchGlyph[idx]] : ch;

      if (g > 0.14) {
        const split = g * charW * 0.44;
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(34, 211, 238, 0.58)";
        ctx.fillText(glyph, drawX - split, drawY);
        ctx.fillStyle =
          state.mode === "matrix"
            ? "rgba(74, 222, 128, 0.52)"
            : "rgba(244, 63, 94, 0.48)";
        ctx.fillText(glyph, drawX + split, drawY);
      }

      ctx.fillStyle = g > 0.45 ? "#f0fdf4" : baseColor;
      ctx.fillText(glyph, drawX, drawY);
      return "";
    }
  }

  if (baseColor !== lastColor) {
    ctx.fillStyle = baseColor;
  }
  ctx.fillText(ch, drawCol * charW, drawRow * rowH);
  return baseColor;
}

function drawMatrixFrame(engine) {
  const { cssW, cssH } = state.metrics;
  const { width, height, revealed, flashTimer, streams } = engine;
  const activeRows = getActiveRows();

  ctx.clearRect(0, 0, cssW, cssH);

  for (let c = 0; c < width; c += 1) {
    const stream = streams[c];
    if (!stream) continue;
    const headRow = Math.floor(stream.headY);

    for (let offset = 0; offset <= stream.trailLen; offset += 1) {
      const r = headRow - offset;
      if (r < 0 || r >= height) continue;
      if (revealed[r][c] === 1 && activeRows[r][c] !== " ") continue;

      let color;
      if (offset === 0) {
        color = "#ecfdf5";
        ctx.shadowColor = "#4ade80";
        ctx.shadowBlur = 7;
      } else if (offset * 3 < stream.trailLen) {
        color = "#4ade80";
        ctx.shadowBlur = 0;
      } else if (offset * 3 < stream.trailLen * 2) {
        color = "#16a34a";
        ctx.shadowBlur = 0;
      } else {
        color = "#14532d";
        ctx.shadowBlur = 0;
      }

      drawCell(stream.chars[r], r, c, width, color, "");
    }
  }
  ctx.shadowBlur = 0;

  const palette = state.whiteFinal ? WHITE_FINAL_SHADES : MATRIX_FINAL_SHADES;
  let lastColor = "";
  for (let r = 0; r < height; r += 1) {
    const row = activeRows[r];
    const rowRev = revealed[r];
    const rowFlash = flashTimer[r];

    for (let c = 0; c < width; c += 1) {
      if (rowRev[c] === 0) continue;
      const ch = row[c];
      if (ch === " ") continue;

      const color =
        rowFlash[c] > 0 ? "#f0fdf4" : palette[getDensityTier(ch)];
      lastColor = drawCell(ch, r, c, width, color, lastColor);
    }
  }
}

function drawParticleFrame(engine, effect) {
  const { cssW, cssH } = state.metrics;
  const { width, height, revealed, flashTimer, activeParticles } = engine;
  const activeRows = getActiveRows();
  const useFinalGreen = state.mode === "decode" && state.colorDrops;
  const finalPalette = useFinalGreen ? MATRIX_FINAL_SHADES : WHITE_FINAL_SHADES;

  ctx.clearRect(0, 0, cssW, cssH);

  let lastColor = "";
  for (let r = 0; r < height; r += 1) {
    const row = activeRows[r];
    const rowRev = revealed[r];
    const rowFlash = flashTimer[r];

    for (let c = 0; c < width; c += 1) {
      if (rowRev[c] === 0) continue;
      const ch = row[c];
      if (ch === " ") continue;

      const color =
        state.colorDrops && rowFlash[c] > 0
          ? effect.flashColor
          : finalPalette[getDensityTier(ch)];
      lastColor = drawCell(ch, r, c, width, color, lastColor);
    }
  }

  const activeColor = state.colorDrops ? effect.activeColor : "#cbd5e1";
  lastColor = "";
  for (const p of activeParticles) {
    const r = p.targetRow;
    const c = p.targetCol;
    const drawC = p.drawCol;
    const drawR = p.drawRow;
    if (drawC < -2 || drawC > width + 1 || drawR < -2 || drawR > height + 1) {
      continue;
    }
    const ch =
      state.mode !== "decode" &&
      state.gifFrames &&
      activeRows[r][c] !== " "
        ? activeRows[r][c]
        : p.char;
    lastColor = drawCell(ch, r, c, width, activeColor, lastColor, drawC, drawR);
  }
}

function updateStatus() {
  if (!state.engine || !state.art) return;
  const { revealedCount, totalTargets, isComplete } = state.engine;
  const pct =
    totalTargets > 0 ? Math.round((revealedCount / totalTargets) * 100) : 100;
  const label = getEffectConfig().label;
  const gifNote = state.gifFrames
    ? ` • GIF ${state.gifIndex + 1}/${state.gifFrames.length}`
    : "";
  statusText.textContent = isComplete
    ? `${label}: Complete${gifNote} — move cursor over digits to distort`
    : `${label}: ${pct}% (${revealedCount} / ${totalTargets})${gifNote}`;
}

function renderCurrentFrame() {
  if (state.view !== "studio" || !state.engine) return;
  if (state.mode === "matrix") {
    drawMatrixFrame(state.engine);
  } else {
    drawParticleFrame(state.engine, getEffectConfig());
  }
  updateStatus();
}

function needsFrameLoop() {
  if (state.view !== "studio") return false;
  const animActive = Boolean(state.engine && !state.engine.isComplete);
  const distortActive = Boolean(
    state.distortEnabled && state.distortion && state.distortion.isActive,
  );
  const gifActive = Boolean(state.gifFrames && state.gifPlaying);
  return animActive || distortActive || gifActive;
}

function tickFrame(now) {
  const dt = Math.min(0.1, Math.max(0.001, (now - state.lastTime) / 1000));
  state.lastTime = now;

  if (state.engine && !state.engine.isComplete) {
    state.engine.step(dt);
  }
  if (state.distortEnabled && state.distortion && state.distortion.isActive) {
    state.distortion.step(dt);
  }
  if (state.gifFrames && state.gifPlaying && state.gifDelays) {
    state.gifElapsed += dt * 1000 * state.speedMultiplier;
    const delay = state.gifDelays[state.gifIndex] || 100;
    if (state.gifElapsed >= delay) {
      state.gifElapsed %= delay;
      state.gifIndex = (state.gifIndex + 1) % state.gifFrames.length;
      state.rawArtText = state.gifFrames[state.gifIndex].rows.join("\n");
      gifFrameMeta.textContent = `Frame ${state.gifIndex + 1} / ${state.gifFrames.length}`;
    }
  }

  renderCurrentFrame();

  if (needsFrameLoop()) {
    state.rafId = requestAnimationFrame(tickFrame);
  } else {
    state.rafId = null;
  }
}

function ensureLoopRunning() {
  if (state.rafId !== null || !needsFrameLoop()) return;
  state.lastTime = performance.now();
  state.rafId = requestAnimationFrame(tickFrame);
}

function startAnimation() {
  if (!state.art || state.art.totalTargets === 0) return;

  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }

  showStudioView();

  const effect = getEffectConfig();
  const duration = effect.duration / state.speedMultiplier;
  state.engine = new effect.Engine(state.art, { duration });

  if (state.distortion) {
    state.distortion.clear();
  }

  measureCanvasMetrics();
  updateToneButtonLabel();
  updateDistortButton();
  updateGifControls();
  renderCurrentFrame();
  ensureLoopRunning();
}

function showInstantArt() {
  if (!state.art || state.art.totalTargets === 0) return;

  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }

  showStudioView();

  const effect = getEffectConfig();
  const engine = new effect.Engine(state.art, { duration: 1 });
  for (let r = 0; r < engine.height; r += 1) {
    engine.revealed[r].fill(1);
  }
  if ("landedCount" in engine) {
    engine.landedCount = engine.totalTargets;
  } else {
    engine.revealedCount = engine.totalTargets;
  }
  if (engine.streams) engine.streams.fill(null);
  if (engine.active) engine.active = [];
  if (engine.activeBands) engine.activeBands = [];
  if (engine.activeParticles) engine.activeParticles = [];
  engine.hasActiveFlash = false;

  state.engine = engine;
  measureCanvasMetrics();
  updateToneButtonLabel();
  updateDistortButton();
  updateGifControls();
  renderCurrentFrame();
  ensureLoopRunning();
}

function setArtText(rawText, filename, options = {}) {
  const { isCustom = false, keepPhotoBar = false, animate = true } = options;
  const parsed = parseArtGrid(rawText);
  if (parsed.totalTargets === 0) {
    errorBanner.textContent = `No visible ASCII characters found in ${filename}.`;
    errorBanner.hidden = false;
    return;
  }
  errorBanner.hidden = true;
  state.art = parsed;
  state.rawArtText = rawText;
  state.filename = filename;
  state.distortion = new DistortionField(parsed.width, parsed.height);

  if (!keepPhotoBar) {
    state.photoBuffer = null;
    state.gifData = null;
    state.gifFrames = null;
    state.gifDelays = null;
    photoGroup.hidden = true;
    gifRow.hidden = true;
  }
  artMeta.textContent = `${filename} • ${parsed.width}×${parsed.height} (${parsed.totalTargets} chars)`;

  if (animate) {
    startAnimation();
  } else {
    showInstantArt();
  }
}

function buildUnionArtGrid(asciiFrames) {
  const first = asciiFrames[0];
  const width = first.width;
  const height = first.height;
  const unionRows = [];
  let totalTargets = 0;

  for (let r = 0; r < height; r += 1) {
    let rowStr = "";
    for (let c = 0; c < width; c += 1) {
      let chosen = " ";
      for (let f = 0; f < asciiFrames.length; f += 1) {
        const ch = asciiFrames[f].rows[r][c];
        if (ch !== " ") {
          chosen = ch;
          break;
        }
      }
      if (chosen !== " ") totalTargets += 1;
      rowStr += chosen;
    }
    unionRows.push(rowStr);
  }
  return { rows: unionRows, width, height, totalTargets };
}

function convertLoadedMedia(animate = false) {
  if (state.gifData) {
    const { width, height, frames, name } = state.gifData;
    const asciiTexts = frames.map((frame) =>
      rgbaToAscii(frame.rgba, width, height, state.photoSettings),
    );
    const parsedFrames = asciiTexts.map((txt) =>
      parseArtGrid(txt, { trimBlankRows: false }),
    );
    const unionGrid = buildUnionArtGrid(parsedFrames);
    if (unionGrid.totalTargets === 0) {
      errorBanner.textContent = `No visible ASCII characters found in ${name}.`;
      errorBanner.hidden = false;
      return;
    }

    errorBanner.hidden = true;
    state.gifFrames = parsedFrames;
    state.gifDelays = frames.map((f) => f.delayMs);
    state.gifIndex = Math.min(state.gifIndex, parsedFrames.length - 1);
    state.gifElapsed = 0;

    const baseName = name.replace(/\.[^.]+$/, "") || "animation";
    state.art = unionGrid;
    state.rawArtText = asciiTexts[state.gifIndex];
    state.filename = `${baseName}_ascii.txt`;
    state.distortion = new DistortionField(unionGrid.width, unionGrid.height);
    artMeta.textContent = `${name} • ${unionGrid.width}×${unionGrid.height} (${parsedFrames.length} frames)`;

    if (animate) {
      startAnimation();
    } else {
      showInstantArt();
    }
    return;
  }

  if (state.photoBuffer) {
    const { rgba, width, height, name } = state.photoBuffer;
    const ascii = rgbaToAscii(rgba, width, height, state.photoSettings);
    const baseName = name.replace(/\.[^.]+$/, "") || "photo";
    setArtText(ascii, `${baseName}_ascii.txt`, {
      isCustom: true,
      keepPhotoBar: true,
      animate,
    });
  }
}

function isImageFile(file) {
  return (
    file.type.startsWith("image/") ||
    /\.(png|jpe?g|webp|bmp|gif|tiff?)$/i.test(file.name)
  );
}

async function handleImageBlob(blob, filename) {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (isGifBytes(bytes)) {
    const decoded = decodeGif(bytes);
    if (decoded.frames.length > 1) {
      state.photoBuffer = null;
      state.gifData = { ...decoded, name: filename };
      state.gifIndex = 0;
      state.gifPlaying = true;
      photoGroup.hidden = false;
      btnInkMode.textContent = state.photoSettings.inkMode
        ? "Style: Dark Ink"
        : "Style: Glow";
      convertLoadedMedia(true);
      return;
    }
  }

  state.gifData = null;
  state.gifFrames = null;
  state.gifDelays = null;
  state.photoBuffer = await decodeImageFile(blob, filename);
  photoGroup.hidden = false;
  gifRow.hidden = true;
  btnInkMode.textContent = state.photoSettings.inkMode
    ? "Style: Dark Ink"
    : "Style: Glow";
  convertLoadedMedia(true);
}

async function handleSelectedFile(file) {
  if (!file) return;
  try {
    if (isImageFile(file)) {
      await handleImageBlob(file, file.name);
    } else {
      const text = await file.text();
      setArtText(text, file.name, {
        isCustom: true,
        keepPhotoBar: false,
        animate: true,
      });
    }
  } catch (err) {
    errorBanner.textContent = `Could not load ${file.name} (${err.message}).`;
    errorBanner.hidden = false;
  }
}

async function loadUrlSource(fetchPath, displayName) {
  errorBanner.hidden = true;
  statusText.textContent = `Loading ${displayName}…`;
  try {
    const res = await fetch(fetchPath, { cache: "no-store" });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const body = await res.json();
        if (body?.error) msg = body.error;
      } catch {
        // Ignore non-JSON error bodies
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    await handleImageBlob(blob, displayName);
  } catch (err) {
    errorBanner.textContent = `Could not load ${displayName} (${err.message}).`;
    errorBanner.hidden = false;
  }
}

async function loadSavedArtTxt() {
  try {
    const res = await fetch("/api/art", { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    setArtText(data.art, data.filename || "art.txt", {
      isCustom: false,
      keepPhotoBar: false,
      animate: true,
    });
  } catch (err) {
    errorBanner.textContent = `Could not load art.txt (${err.message}).`;
    errorBanner.hidden = false;
  }
}

function openDrawer() {
  controlSidebar.classList.add("open");
  drawerBackdrop.hidden = false;
  btnOpenDrawer.setAttribute("aria-expanded", "true");
}

function closeDrawer() {
  controlSidebar.classList.remove("open");
  drawerBackdrop.hidden = true;
  btnOpenDrawer.setAttribute("aria-expanded", "false");
}

function toggleFullscreen() {
  if (document.fullscreenElement === stage) {
    document.exitFullscreen().catch(() => {});
  } else if (stage.requestFullscreen) {
    closeDrawer();
    stage.requestFullscreen().catch(() => {});
  }
}

function setMode(mode) {
  if (!EFFECTS[mode]) return;
  state.mode = mode;
  for (const btn of effectButtons) {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  }
  btnHudMode.textContent = `Next: ${EFFECTS[getNextMode(mode)].label}`;
  updateToneButtonLabel();
  if (state.view === "studio" && state.art) {
    startAnimation();
  }
}

function handlePointerDistort(event) {
  if (
    state.view !== "studio" ||
    !state.distortEnabled ||
    !state.distortion ||
    !state.art
  ) {
    return;
  }

  const rect = canvas.getBoundingClientRect();
  const { charW, rowH } = state.metrics;
  if (rect.width <= 0 || rect.height <= 0 || charW <= 0 || rowH <= 0) return;

  const x = ((event.clientX - rect.left) / rect.width) * state.metrics.cssW;
  const y = ((event.clientY - rect.top) / rect.height) * state.metrics.cssH;
  const colF = x / charW;
  const rowF = y / rowH;

  const now = performance.now();
  let velCol = 0;
  let velRow = 0;
  if (state.lastPointer) {
    const dt = Math.min(
      0.1,
      Math.max(0.008, (now - state.lastPointer.time) / 1000),
    );
    velCol = (colF - state.lastPointer.col) / dt;
    velRow = (rowF - state.lastPointer.row) / dt;
  }
  state.lastPointer = { col: colF, row: rowF, time: now };

  state.distortion.applyPointer(colF, rowF, velCol, velRow);
  ensureLoopRunning();
}

canvas.addEventListener("pointermove", handlePointerDistort);
canvas.addEventListener("pointerdown", handlePointerDistort);
canvas.addEventListener("pointerup", () => {
  state.lastPointer = null;
});
canvas.addEventListener("pointercancel", () => {
  state.lastPointer = null;
});
canvas.addEventListener("pointerleave", () => {
  state.lastPointer = null;
});

btnOpenDrawer.addEventListener("click", openDrawer);
btnCloseDrawer.addEventListener("click", closeDrawer);
drawerBackdrop.addEventListener("click", closeDrawer);
btnMobileBrand.addEventListener("click", () => {
  closeDrawer();
  showWelcomeView();
});

btnBrandHome.addEventListener("click", () => {
  closeDrawer();
  showWelcomeView();
});
btnBackHome.addEventListener("click", () => {
  closeDrawer();
  showWelcomeView();
});
btnSideSamplePhoto.addEventListener("click", () => {
  closeDrawer();
  loadUrlSource("/samples/astronaut.jpg", "astronaut_nasa.jpg");
});
btnTrySamplePhoto.addEventListener("click", () =>
  loadUrlSource("/samples/astronaut.jpg", "astronaut_nasa.jpg"),
);
btnSideSampleGif.addEventListener("click", () => {
  closeDrawer();
  loadUrlSource("/samples/earth.gif", "earth.gif");
});
btnTrySampleGif.addEventListener("click", () =>
  loadUrlSource("/samples/earth.gif", "earth.gif"),
);
btnLoadSavedArt.addEventListener("click", () => {
  closeDrawer();
  loadSavedArtTxt();
});

urlForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const rawUrl = urlInput.value.trim();
  if (!rawUrl) return;
  closeDrawer();
  const cleanName = rawUrl.split("?")[0].split("/").pop() || "internet_image";
  await loadUrlSource(`/api/fetch-image?url=${encodeURIComponent(rawUrl)}`, cleanName);
});

for (const btn of effectButtons) {
  btn.addEventListener("click", () => {
    closeDrawer();
    setMode(btn.dataset.mode);
  });
}
btnHudMode.addEventListener("click", () => setMode(getNextMode()));
btnReplay.addEventListener("click", () => {
  closeDrawer();
  startAnimation();
});
btnHudReplay.addEventListener("click", () => startAnimation());
btnFullscreen.addEventListener("click", toggleFullscreen);
btnStageFullscreen.addEventListener("click", toggleFullscreen);

document.addEventListener("fullscreenchange", () => {
  updateFullscreenButtons();
  if (state.view === "welcome") {
    resizeBgRain();
  } else {
    measureCanvasMetrics();
    renderCurrentFrame();
  }
});

btnDistort.addEventListener("click", () => {
  state.distortEnabled = !state.distortEnabled;
  if (!state.distortEnabled && state.distortion) {
    state.distortion.clear();
  }
  updateDistortButton();
  renderCurrentFrame();
});

btnTone.addEventListener("click", () => {
  if (state.mode === "matrix") {
    state.whiteFinal = !state.whiteFinal;
  } else {
    state.colorDrops = !state.colorDrops;
  }
  updateToneButtonLabel();
  renderCurrentFrame();
});

speedRange.addEventListener("input", () => {
  state.speedMultiplier = Number.parseFloat(speedRange.value);
  speedValue.textContent = `${state.speedMultiplier.toFixed(2).replace(/(\.\d)0$/, "$1")}×`;
  if (state.view === "studio" && state.art) {
    if (state.gifFrames) {
      ensureLoopRunning();
    } else {
      startAnimation();
    }
  }
});

photoInput.addEventListener("change", async () => {
  const file = photoInput.files?.[0];
  photoInput.value = "";
  closeDrawer();
  await handleSelectedFile(file);
});

txtInput.addEventListener("change", async () => {
  const file = txtInput.files?.[0];
  txtInput.value = "";
  closeDrawer();
  await handleSelectedFile(file);
});

photoWidth.addEventListener("input", () => {
  state.photoSettings.width = Number.parseInt(photoWidth.value, 10);
  photoWidthVal.textContent = String(state.photoSettings.width);
  convertLoadedMedia(false);
});

photoContrast.addEventListener("input", () => {
  state.photoSettings.contrast = Number.parseFloat(photoContrast.value);
  photoContrastVal.textContent = state.photoSettings.contrast.toFixed(2);
  convertLoadedMedia(false);
});

photoEdge.addEventListener("input", () => {
  state.photoSettings.edgeBoost = Number.parseFloat(photoEdge.value);
  photoEdgeVal.textContent = state.photoSettings.edgeBoost.toFixed(2);
  convertLoadedMedia(false);
});

btnInkMode.addEventListener("click", () => {
  state.photoSettings.inkMode = !state.photoSettings.inkMode;
  btnInkMode.textContent = state.photoSettings.inkMode
    ? "Style: Dark Ink"
    : "Style: Glow";
  convertLoadedMedia(false);
});

btnGifToggle.addEventListener("click", () => {
  if (!state.gifFrames) return;
  state.gifPlaying = !state.gifPlaying;
  updateGifControls();
  if (state.gifPlaying) {
    ensureLoopRunning();
  }
});

function triggerBlobDownload(blob, downloadName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = downloadName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getExportBaseName() {
  return (state.filename || "ascii_art").replace(/\.[^.]+$/, "") || "ascii_art";
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } finally {
    document.body.removeChild(textarea);
  }
  return ok;
}

function renderAsciiToPngBlob() {
  const rows =
    state.gifFrames && state.gifFrames.length > 0
      ? state.gifFrames[state.gifIndex].rows
      : state.art?.rows;
  if (!rows || rows.length === 0) return Promise.resolve(null);

  const artH = rows.length;
  const artW = rows[0].length;
  const offCanvas = document.createElement("canvas");
  const offCtx = offCanvas.getContext("2d");

  offCtx.font = `14px ${FONT_STACK}`;
  const refCharW = Math.max(4, offCtx.measureText("M").width);
  const maxContentW = 2400;
  const maxContentH = 2800;
  const scale = Math.min(
    1,
    maxContentW / (artW * refCharW),
    maxContentH / (artH * refCharW * 1.95),
  );
  const fontSize = Math.max(6, Math.round(14 * scale * 10) / 10);

  offCtx.font = `${fontSize}px ${FONT_STACK}`;
  const charW = offCtx.measureText("M").width;
  const rowH = charW * 1.95;
  const pad = Math.round(Math.max(16, fontSize * 1.8));

  offCanvas.width = Math.ceil(artW * charW + pad * 2);
  offCanvas.height = Math.ceil(artH * rowH + pad * 2);

  offCtx.fillStyle = "#030605";
  offCtx.fillRect(0, 0, offCanvas.width, offCanvas.height);
  offCtx.font = `${fontSize}px ${FONT_STACK}`;
  offCtx.textBaseline = "top";

  const useGreen =
    (state.mode === "matrix" && !state.whiteFinal) ||
    (state.mode === "decode" && state.colorDrops);
  const palette = useGreen ? MATRIX_FINAL_SHADES : WHITE_FINAL_SHADES;

  let lastColor = "";
  for (let r = 0; r < artH; r += 1) {
    const row = rows[r];
    const y = pad + r * rowH;
    for (let c = 0; c < artW; c += 1) {
      const ch = row[c];
      if (ch === " ") continue;
      const color = palette[getDensityTier(ch)];
      if (color !== lastColor) {
        offCtx.fillStyle = color;
        lastColor = color;
      }
      offCtx.fillText(ch, pad + c * charW, y);
    }
  }

  return new Promise((resolve) => {
    offCanvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

btnCopyTxt.addEventListener("click", async () => {
  if (!state.rawArtText) return;
  const ok = await copyTextToClipboard(state.rawArtText);
  btnCopyTxt.textContent = ok ? "Copied!" : "Copy failed";
  setTimeout(() => {
    btnCopyTxt.textContent = "Copy .txt";
  }, 1500);
});

btnDownloadTxt.addEventListener("click", () => {
  if (!state.rawArtText) return;
  const blob = new Blob([state.rawArtText], {
    type: "text/plain;charset=utf-8",
  });
  triggerBlobDownload(blob, `${getExportBaseName()}.txt`);
});

btnDownloadPng.addEventListener("click", async () => {
  if (!state.art) return;
  btnDownloadPng.disabled = true;
  try {
    const blob = await renderAsciiToPngBlob();
    if (blob) {
      triggerBlobDownload(blob, `${getExportBaseName()}.png`);
    }
  } finally {
    btnDownloadPng.disabled = false;
  }
});

let dragDepth = 0;
document.addEventListener("dragenter", (event) => {
  event.preventDefault();
  dragDepth += 1;
  dropOverlay.hidden = false;
});
document.addEventListener("dragover", (event) => {
  event.preventDefault();
});
document.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
document.addEventListener("drop", async (event) => {
  event.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  const file = event.dataTransfer?.files?.[0];
  await handleSelectedFile(file);
});

function handleStageResize() {
  if (window.innerWidth > 960) {
    closeDrawer();
  }
  if (state.view === "welcome") {
    resizeBgRain();
  } else {
    measureCanvasMetrics();
    renderCurrentFrame();
  }
}

if (typeof ResizeObserver === "function") {
  const observer = new ResizeObserver(handleStageResize);
  observer.observe(stage);
} else {
  window.addEventListener("resize", handleStageResize);
}

window.addEventListener("keydown", (event) => {
  if (event.target.tagName === "INPUT") return;
  if (event.key === "Escape") {
    closeDrawer();
  } else if (event.code === "Space" && state.view === "studio") {
    event.preventDefault();
    startAnimation();
  } else if (event.key >= "1" && event.key <= String(EFFECT_ORDER.length)) {
    setMode(EFFECT_ORDER[Number(event.key) - 1]);
  } else if (event.key === "m" || event.key === "M") {
    setMode("matrix");
  } else if (event.key === "f" || event.key === "F") {
    setMode("falling");
  }
});

updateFullscreenButtons();
showWelcomeView();
