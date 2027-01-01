/* =========================================================================
   STATE, CONSTANTS, OFFSCREEN BUFFERS & SHARED HELPERS (v1.1b3)
   ========================================================================= */

export const POLISHES = [
  { id: "cherry",   name: "Cherry Glaze",   hex: "#b81d3a", rgb: [184, 29, 58] },
  { id: "ballet",   name: "Ballet Sheer",   hex: "#f0b9c8", rgb: [240, 185, 200] },
  { id: "espresso", name: "Espresso Noir",  hex: "#2d1b18", rgb: [45, 27, 24] },
  { id: "matcha",   name: "Matcha Latte",   hex: "#95a87a", rgb: [149, 168, 122] },
  { id: "vanilla",  name: "French Vanilla", hex: "#f4ead7", rgb: [244, 234, 215] },
  { id: "plum",     name: "Velvet Plum",    hex: "#5b2349", rgb: [91, 35, 73] }
];

export const ACRYLIC_POWDERS = [
  {
    id: "clear",
    name: "Clear Glass",
    hex: "#e9f2f7",
    powderHex: "#f4f8fa",
    rgb: [238, 246, 250],
    opacity: 0.44
  },
  {
    id: "cover_pink",
    name: "Cover Pink",
    hex: "#f1c2cc",
    powderHex: "#f5d3da",
    rgb: [241, 194, 204],
    opacity: 0.80
  },
  {
    id: "soft_nude",
    name: "Soft Nude",
    hex: "#e2bfaa",
    powderHex: "#ebd0bf",
    rgb: [226, 191, 170],
    opacity: 0.90
  },
  {
    id: "milky_white",
    name: "Milky White",
    hex: "#f6f1e9",
    powderHex: "#faf7f2",
    rgb: [246, 241, 233],
    opacity: 0.86
  }
];

/* Guided tip-to-cuticle sculpting zones scaled by nail length (2 on S, 3 on M/L, 4 on XL) */
export const ACRYLIC_ZONES_BY_LENGTH = {
  short: [
    { id: "lower",   name: "Lower Plate & Tip", shortName: "Lower & Tip", y0: 0.45, y1: 1.00 },
    { id: "cuticle", name: "Cuticle Tuck",      shortName: "Cuticle",     y0: 0.00, y1: 0.45 }
  ],
  medium: [
    { id: "edge",    name: "Free Edge",         shortName: "Free Edge",   y0: 0.62, y1: 1.00 },
    { id: "apex",    name: "Apex & Seam",       shortName: "Apex",        y0: 0.30, y1: 0.62 },
    { id: "cuticle", name: "Cuticle Tuck",      shortName: "Cuticle",     y0: 0.00, y1: 0.30 }
  ],
  long: [
    { id: "edge",    name: "Free Edge",         shortName: "Free Edge",   y0: 0.61, y1: 1.00 },
    { id: "apex",    name: "Apex & Seam",       shortName: "Apex",        y0: 0.29, y1: 0.61 },
    { id: "cuticle", name: "Cuticle Tuck",      shortName: "Cuticle",     y0: 0.00, y1: 0.29 }
  ],
  xl: [
    { id: "tip",     name: "Tip",               shortName: "Tip",         y0: 0.74, y1: 1.00 },
    { id: "mid",     name: "Mid-Extension",     shortName: "Mid-Ext",     y0: 0.48, y1: 0.74 },
    { id: "apex",    name: "Apex & Seam",       shortName: "Apex",        y0: 0.24, y1: 0.48 },
    { id: "cuticle", name: "Cuticle Tuck",      shortName: "Cuticle",     y0: 0.00, y1: 0.24 }
  ]
};

export const BASE_COAT = {
  id: "base",
  name: "Base Coat",
  hex: "#f7eee8",
  rgba: "rgba(252, 244, 240, 0.56)"
};

export const TOP_COATS = {
  top_shiny: { id: "top_shiny", name: "Shiny Top", hex: "#dceefa" },
  top_matte: { id: "top_matte", name: "Matte Top", hex: "#d8cfc8" }
};

export const LENGTHS = {
  short:  { label: "S",  mult: 1.30 },
  medium: { label: "M",  mult: 1.55 },
  long:   { label: "L",  mult: 1.86 },
  xl:     { label: "XL", mult: 2.18 }
};

export const LENGTH_ORDER = ["short", "medium", "long", "xl"];

export const SHAPES_BY_MODE = {
  natural: ["round", "squoval", "square"],
  acrylic: ["square", "squoval", "coffin", "almond", "stiletto"]
};

export const STEPS_BY_MODE = {
  natural: ["cuticles", "file", "buff", "base", "coat1", "coat2", "top", "oil", "complete"],
  acrylic: ["cuticles", "tip", "file", "primer", "acrylic", "refine", "buff", "coat1", "coat2", "top", "oil", "complete"]
};

export const STEP_LABELS_BY_MODE = {
  natural: ["Cuticles", "File", "Buff", "Base", "Coat 1", "Coat 2", "Top", "Oil"],
  acrylic: ["Cuticles", "Tip & Glue", "Shape", "Primer", "Acrylic", "Refine", "Buff", "Coat 1", "Coat 2", "Top", "Oil"]
};

/* Kept for compatibility with any module referencing default natural arrays */
export const STEPS       = STEPS_BY_MODE.natural;
export const STEP_LABELS = STEP_LABELS_BY_MODE.natural;

export const CUTICLE_SEGS = 32;
export const EDGE_POINTS  = 41;
export const ANALYZE_W    = 128;
export const ANALYZE_H    = 168;
export const MAX_UNDO     = 15;

export const MONOMER_DIP_MIN      = 0.65;
export const ZONE_COMPLETE_TARGET = 0.85;

export const CUTICLE_ANIM_MS  = 520;
export const FLASH_CURE_MS    = 520;
export const ACRYLIC_SET_MS   = 720;
export const ZONE_GLINT_MS    = 560;
export const POT_DIP_MS       = 260;
export const BEAD_HOLD_MAX_MS = 900;
export const BUFF_ANIM_MS     = 650;
export const UV_CURE_MS       = 750;
export const GLINT_MS         = 780;
export const RESET_ANIM_MS    = 520;
export const ANALYZE_MS       = 600;
export const UI_THROTTLE_MS   = 65;

/* =========================================================================
   NAIL DATA FACTORIES
   ========================================================================= */
export function createCuticleBaseline() {
  const arr = [];
  for (let i = 0; i < CUTICLE_SEGS; i++) {
    const t = i / (CUTICLE_SEGS - 1);
    const arch = Math.sin(t * Math.PI);
    const organic = 0.76 + 0.22 * Math.sin(t * Math.PI * 5.0 + 0.5) + 0.13 * Math.cos(t * Math.PI * 9.3);
    arr.push(Math.max(0.18, Math.min(1.0, (0.44 + 0.56 * arch) * organic)));
  }
  return arr;
}

export function createOvergrownEdge() {
  const arr = [];
  for (let i = 0; i < EDGE_POINTS; i++) {
    const t = i / (EDGE_POINTS - 1);
    const crooked = 0.15 + 0.09 * t + 0.035 * Math.sin(t * Math.PI * 3.0);
    const snagDist = Math.abs(t - 0.68);
    const snag = snagDist < 0.12 ? (1 - snagDist / 0.12) * 0.115 : 0;
    arr.push(crooked + snag);
  }
  return arr;
}

/* Acrylic starts as an uncut straight-walled square tip (1.0 = full raw outline, 0.0 = filed to guide) */
export function createAcrylicTipEdge() {
  const arr = [];
  for (let i = 0; i < EDGE_POINTS; i++) {
    arr.push(1.0);
  }
  return arr;
}

/* Baseline subtle rough rim for File 2 (Refine), boosted wherever sculpted acrylic bulges past edges */
export function createRefineEdge() {
  const arr = [];
  for (let i = 0; i < EDGE_POINTS; i++) {
    const t = i / (EDGE_POINTS - 1);
    const wave = 0.22 + 0.12 * Math.sin(t * Math.PI * 5.5 + 0.4) + 0.08 * Math.cos(t * Math.PI * 8.2);
    arr.push(Math.max(0.12, Math.min(0.45, wave)));
  }
  return arr;
}

export function getPowderById(id) {
  for (let i = 0; i < ACRYLIC_POWDERS.length; i++) {
    if (ACRYLIC_POWDERS[i].id === id) return ACRYLIC_POWDERS[i];
  }
  return ACRYLIC_POWDERS[1];
}

export function getAcrylicZones(length) {
  const key = length || (app && app.nailData ? app.nailData.length : "medium");
  return ACRYLIC_ZONES_BY_LENGTH[key] || ACRYLIC_ZONES_BY_LENGTH.medium;
}

export function createFreshNailData(mode = "natural", length = "medium") {
  const isAcrylic = mode === "acrylic";
  const rawEdge = isAcrylic ? createAcrylicTipEdge() : createOvergrownEdge();
  const refineBase = createRefineEdge();
  return {
    mode: isAcrylic ? "acrylic" : "natural",
    length: LENGTHS[length] ? length : "medium",
    shape: isAcrylic ? "coffin" : "squoval",
    acrylicPowder: "cover_pink",
    stepIndex: 0,
    cuticleSegs: createCuticleBaseline(),
    rawEdgeY: rawEdge.slice(),
    edgeY: rawEdge.slice(),
    refineRawEdge: refineBase.slice(),
    refineEdge: refineBase.slice(),
    tip: {
      offsetX: 0,
      offsetY: 110,
      snapped: false
    },
    oilBeads: [],
    phases: {
      prep: { cuticlesDone: false, fileDone: false, refineDone: false, buffDone: false },
      tip: { glueDone: false, placed: false, cured: false, done: false },
      primer: { done: false },
      acrylic: { done: false, powderId: "cover_pink" },
      base: { done: false },
      coat1: { done: false, skipped: false },
      coat2: { done: false, skipped: false },
      top: { done: false, finish: null },
      oil: { done: false }
    },
    metrics: {
      cuticles: 0,
      glue: 0,
      primer: 0,
      file: 0,
      acrylic: 0,
      acrylicFlooded: false,
      refine: 0,
      buff: 0,
      coverage: 0,
      flooded: false,
      oil: 0
    }
  };
}

/* =========================================================================
   DOM REFERENCES, OFFSCREEN LAYERS & RUNTIME STATE
   ========================================================================= */
export const dom = {
  stageWrap: null,
  canvas: null,
  ctx: null,
  stageToast: null,
  pillDot: null,
  pillLabel: null,
  progressText: null,
  badgeChip: null,
  barFill: null,
  nextBtn: null,
  undoBtn: null,
  removerBtn: null,
  dockRow: null,
  stepStrip: null,
  stepPills: [],
  modeBar: null,
  modeNaturalBtn: null,
  modeAcrylicBtn: null,
  lengthGroup: null,
  lengthBtns: {}
};

export const layers = {
  curedCanvas: null,      curedCtx: null,
  wetCanvas: null,        wetCtx: null,
  shinyCanvas: null,      shinyCtx: null,
  matteCanvas: null,      matteCtx: null,
  curedShinyCanvas: null, curedShinyCtx: null,
  curedMatteCanvas: null, curedMatteCtx: null,
  glueCanvas: null,       glueCtx: null,
  primerCanvas: null,     primerCtx: null,
  acrylicCanvas: null,    acrylicCtx: null,
  buffCanvas: null,       buffCtx: null,
  oilCanvas: null,        oilCtx: null,
  tempCanvas: null,       tempCtx: null,
  fxCanvas: null,         fxCtx: null,
  analyzeCanvas: null,    analyzeCtx: null,
  maskCanvas: null,       maskCtx: null,
  mattePattern: null
};

export const app = {
  nailData: createFreshNailData(),
  dpr: 1,
  viewW: 360,
  viewH: 480,
  activeTool: "pusher",
  activePolish: POLISHES[0],
  activePowder: ACRYLIC_POWDERS[1],
  undoStack: [],
  lastAnalyzeAt: 0,
  lastUiAt: 0,
  renderVer: 0,
  topFloodPending: false,
  lastCenteredStep: -1,

  nailMaskIndices: [],
  skinMaskIndices: [],
  cuticleBorderMaskIndices: [],
  glueZoneMaskIndices: [],
  primerZoneMaskIndices: [],
  acrylicZoneMaskIndices: [],

  layerHas: {
    glue: false,
    primer: false,
    acrylic: false,
    wet: false,
    shiny: false,
    matte: false,
    curedShiny: false,
    curedMatte: false,
    oil: false
  },

  geom: {
    cx: 180,
    fingerW: 174,
    nailCX: 180,
    nailTopY: 120,
    nailW: 124,
    bedLen: 152,
    extLen: 0,
    nailLen: 152,
    seamY: 224,
    taperStartY: 238,
    camScale: 1,
    boxX: 70,
    boxY: 80,
    boxW: 220,
    boxH: 250,
    padX: 60,
    padY: 70,
    padW: 240,
    padH: 270
  },

  /* Bottom-corner tactile monomer dappen dish & acrylic powder jar */
  pots: {
    monomer: { x: 52, y: 410, r: 30 },
    powder:  { x: 308, y: 410, r: 32 }
  },

  /* Live Kolinsky brush + guided zone sculpting runtime */
  acrylic: {
    monomerLevel: 0,
    beadSize: 0,
    beadPowderId: "cover_pink",
    holdingPowder: false,
    powderHoldStart: 0,
    potAnim: { active: false, pot: null, start: 0 },
    liveBead: null,
    activeZone: 0,
    zoneCount: 3,
    zonesDone: [false, false, false],
    zoneCoverage: 0,
    zoneGlint: { active: false, zoneIndex: 0, start: 0 },
    setAnim: { active: false, start: 0 }
  },

  ptr: {
    down: false,
    visible: false,
    id: null,
    rawX: 0,
    rawY: 0,
    tipX: 0,
    tipY: 0,
    lastX: 0,
    lastY: 0,
    vx: 0,
    vy: 0,
    angle: 0,
    splay: 0,
    bend: 0
  },

  tipDrag: {
    active: false,
    grabOffsetX: 0,
    grabOffsetY: 0
  },

  targets: {
    glueX: 180,
    glueY: 236,
    hasGlue: false,
    primerX: 180,
    primerY: 180,
    hasPrimer: false,
    acrylicX: 180,
    acrylicY: 210,
    hasAcrylic: false,
    acrylicFloodX: 180,
    acrylicFloodY: 118,
    hasAcrylicFlood: false,
    buffX: 180,
    buffY: 190,
    hasBuff: false,
    polishX: 180,
    polishStartY: 150,
    polishEndY: 260,
    hasPolish: false,
    floodX: 180,
    floodY: 130,
    hasFlood: false,
    oilX: 180,
    oilY: 118,
    hasOil: false
  },

  idleSince: performance.now(),
  idleDelay: 300,
  idleAlpha: 0,
  outlineAlpha: 0,

  dustParticles: [],
  gritSparkles: [],
  acetoneSheen: [],
  oilSparkles: [],

  cuticleAnim: { active: false, start: 0, snap: null },
  flashCure:   { active: false, start: 0 },
  fileGlint:   { active: false, start: 0, played: false },
  buffAnim:    { active: false, start: 0 },
  uvCure:      { active: false, start: 0, selfLevel: false, fill: null, alpha: 1, step: "", topMode: "shiny" },
  cleanGlint:  { active: false, start: 0 },
  resetAnim:   { active: false, start: 0, cleared: false }
};

/* Cross-module event hooks */
export const hooks = {
  updateUI: () => {},
  buildDock: () => {},
  pushUndo: () => {},
  triggerReset: () => {},
  completeCuticles: () => {},
  completeFlashCure: () => {},
  completeAcrylicSet: () => {},
  completeBuff: () => {},
  completeUVCure: () => {},
  skipToTopCoat: () => {},
  clearAllForReset: () => {},
  setMode: () => {},
  setLength: () => {}
};

export function initStudioDOM() {
  dom.stageWrap    = document.getElementById("stageWrap");
  dom.canvas       = document.getElementById("studioCanvas");
  dom.ctx          = dom.canvas.getContext("2d");
  dom.stageToast   = document.getElementById("stageToast");
  dom.pillDot      = document.getElementById("pillDot");
  dom.pillLabel    = document.getElementById("pillLabel");
  dom.progressText = document.getElementById("progressText");
  dom.badgeChip    = document.getElementById("badgeChip");
  dom.barFill      = document.getElementById("barFill");
  dom.nextBtn      = document.getElementById("nextBtn");
  dom.undoBtn      = document.getElementById("undoBtn");
  dom.removerBtn   = document.getElementById("removerBtn");
  dom.dockRow      = document.getElementById("dockRow");
  dom.stepStrip    = document.getElementById("stepStrip");
  dom.stepPills    = dom.stepStrip
    ? Array.from(dom.stepStrip.querySelectorAll(".step-pill"))
    : [];

  dom.modeBar        = document.getElementById("modeBar");
  dom.modeNaturalBtn = document.getElementById("modeNaturalBtn");
  dom.modeAcrylicBtn = document.getElementById("modeAcrylicBtn");
  dom.lengthGroup    = document.getElementById("lengthGroup");
  dom.lengthBtns     = {
    short:  document.getElementById("lenShort"),
    medium: document.getElementById("lenMedium"),
    long:   document.getElementById("lenLong"),
    xl:     document.getElementById("lenXl")
  };

  const names = [
    "cured", "wet", "shiny", "matte", "curedShiny", "curedMatte",
    "glue", "primer", "acrylic", "buff", "oil", "temp", "fx"
  ];
  for (let i = 0; i < names.length; i++) {
    const c = document.createElement("canvas");
    layers[names[i] + "Canvas"] = c;
    layers[names[i] + "Ctx"] = c.getContext("2d");
  }

  layers.analyzeCanvas = document.createElement("canvas");
  layers.analyzeCanvas.width = ANALYZE_W;
  layers.analyzeCanvas.height = ANALYZE_H;
  layers.analyzeCtx = layers.analyzeCanvas.getContext("2d", { willReadFrequently: true });

  layers.maskCanvas = document.createElement("canvas");
  layers.maskCanvas.width = ANALYZE_W;
  layers.maskCanvas.height = ANALYZE_H;
  layers.maskCtx = layers.maskCanvas.getContext("2d", { willReadFrequently: true });

  app.dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
}

/* =========================================================================
   WEBVIEW-SAFE HELPERS & BOUNDING-BOX COMPOSITING UTILITIES
   ========================================================================= */
export function markRenderDirty() {
  app.renderVer = (app.renderVer + 1) | 0;
}

export function roundRectPath(c, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, Math.min(w, h) * 0.5));
  c.beginPath();
  c.moveTo(x + rad, y);
  c.lineTo(x + w - rad, y);
  c.quadraticCurveTo(x + w, y, x + w, y + rad);
  c.lineTo(x + w, y + h - rad);
  c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  c.lineTo(x + rad, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rad);
  c.lineTo(x, y + rad);
  c.quadraticCurveTo(x, y, x + rad, y);
  c.closePath();
}

export function clearPadBox(targetCtx) {
  targetCtx.clearRect(app.geom.padX, app.geom.padY, app.geom.padW, app.geom.padH);
}

export function blitPadBox(destCtx, srcCanvas, offsetX = 0, offsetY = 0) {
  const dpr = app.dpr;
  const sx = Math.max(0, Math.floor(app.geom.padX * dpr));
  const sy = Math.max(0, Math.floor(app.geom.padY * dpr));
  const sw = Math.max(1, Math.min(srcCanvas.width - sx, Math.ceil(app.geom.padW * dpr)));
  const sh = Math.max(1, Math.min(srcCanvas.height - sy, Math.ceil(app.geom.padH * dpr)));
  destCtx.drawImage(srcCanvas, sx, sy, sw, sh, sx / dpr + offsetX, sy / dpr + offsetY, sw / dpr, sh / dpr);
}

export function isAcrylicMode() {
  return app.nailData.mode === "acrylic";
}

export function getSteps() {
  return isAcrylicMode() ? STEPS_BY_MODE.acrylic : STEPS_BY_MODE.natural;
}

export function getStepLabels() {
  return isAcrylicMode() ? STEP_LABELS_BY_MODE.acrylic : STEP_LABELS_BY_MODE.natural;
}

export function getStep() {
  const steps = getSteps();
  return steps[app.nailData.stepIndex] || "complete";
}

export function isTipCommitted() {
  return isAcrylicMode() && app.nailData.phases.tip.done;
}

export function isModeLocked() {
  return app.nailData.stepIndex > 0;
}

export function isLengthLocked() {
  if (!isAcrylicMode()) return true;
  const step = getStep();
  if (step === "cuticles") return false;
  if (step === "tip") return app.nailData.phases.tip.cured || app.flashCure.active;
  return true;
}

export function isShapeLocked() {
  return getStep() !== "file" || app.nailData.metrics.file > 0.005;
}

export function isPolishStep(step) {
  return step === "base" || step === "coat1" || step === "coat2" || step === "top";
}

export function isBrushTool(tool) {
  return tool === "base" || tool === "color" || tool === "top_shiny" || tool === "top_matte";
}

export function isBusy() {
  return app.cuticleAnim.active ||
         app.flashCure.active ||
         app.acrylic.setAnim.active ||
         app.buffAnim.active ||
         app.uvCure.active ||
         app.resetAnim.active;
}

export function capFirst(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}

export function showToast(msg) {
  dom.stageToast.textContent = msg;
  dom.stageToast.classList.add("visible");
}

export function hideToast() {
  dom.stageToast.classList.remove("visible");
}

export function resetIdle(delayMs) {
  app.idleSince = performance.now();
  app.idleDelay = delayMs;
  if (delayMs <= 350) app.idleAlpha = 0;
}

export function cloneCanvas(src) {
  if (!src || src.width < 1 || src.height < 1) return null;
  const copy = document.createElement("canvas");
  copy.width = src.width;
  copy.height = src.height;
  copy.getContext("2d").drawImage(src, 0, 0);
  return copy;
}

export function cloneBox(src) {
  if (!src || src.width < 1 || src.height < 1) return null;
  const dpr = app.dpr;
  const sx = Math.max(0, Math.floor(app.geom.padX * dpr));
  const sy = Math.max(0, Math.floor(app.geom.padY * dpr));
  const sw = Math.max(1, Math.min(src.width - sx, Math.ceil(app.geom.padW * dpr)));
  const sh = Math.max(1, Math.min(src.height - sy, Math.ceil(app.geom.padH * dpr)));
  const copy = document.createElement("canvas");
  copy.width = sw;
  copy.height = sh;
  copy.getContext("2d").drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
  return { canvas: copy, sx, sy, sw, sh };
}

export function restoreBox(targetCtx, snapBox) {
  if (!snapBox || !snapBox.canvas) return;
  targetCtx.setTransform(1, 0, 0, 1, 0, 0);
  targetCtx.clearRect(0, 0, targetCtx.canvas.width, targetCtx.canvas.height);
  targetCtx.drawImage(snapBox.canvas, 0, 0, snapBox.sw, snapBox.sh, snapBox.sx, snapBox.sy, snapBox.sw, snapBox.sh);
  targetCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  if (getStep() === "top") app.topFloodPending = true;
  markRenderDirty();
}

export function cloneTipState(tip) {
  return { offsetX: tip.offsetX, offsetY: tip.offsetY, snapped: tip.snapped };
}

export function cloneOilBeads(beads) {
  const out = [];
  for (let i = 0; i < beads.length; i++) {
    const b = beads[i];
    out.push({ x: b.x, y: b.y, r: b.r, maxR: b.maxR, melt: b.melt });
  }
  return out;
}

export function cloneLiveBead(bead) {
  if (!bead) return null;
  return {
    x: bead.x,
    y: bead.y,
    r: bead.r,
    maxR: bead.maxR,
    volume: bead.volume,
    workability: bead.workability,
    powderId: bead.powderId,
    zoneIndex: typeof bead.zoneIndex === "number" ? bead.zoneIndex : 0,
    placedAt: bead.placedAt
  };
}
