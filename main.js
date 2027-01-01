/* =========================================================================
   UNDO STACK, MODE/LENGTH SWITCHING, GUIDED ACRYLIC FLOW & BOOTSTRAP (v1.1b3)
   ========================================================================= */

import {
  POLISHES,
  ACRYLIC_POWDERS,
  BASE_COAT,
  SHAPES_BY_MODE,
  CUTICLE_SEGS,
  EDGE_POINTS,
  MAX_UNDO,
  getAcrylicZones,
  createFreshNailData,
  dom,
  layers,
  app,
  hooks,
  initStudioDOM,
  markRenderDirty,
  blitPadBox,
  isAcrylicMode,
  getSteps,
  getStep,
  isModeLocked,
  isLengthLocked,
  isBusy,
  showToast,
  hideToast,
  resetIdle,
  cloneCanvas,
  cloneBox,
  restoreBox,
  cloneTipState,
  cloneOilBeads,
  cloneLiveBead
} from "./state.js";

import {
  computeGeometry,
  getInitialTipOffsetY,
  traceNailPath,
  buildMasks,
  buildRefineEdgeFromAcrylic,
  recalcCuticles,
  recalcFile,
  recalcRefine,
  analyzeGlue,
  analyzePrimer,
  analyzeAcrylic,
  analyzeBuff,
  analyzeOil,
  analyzeWet,
  detectSingleColor,
  detectTopFinish
} from "./geometry.js";

import {
  onPointerDown,
  onPointerMove,
  onPointerUp,
  commitLiveBead
} from "./tools.js";

import {
  buildDock,
  countUnmeltedBeads,
  updateUI
} from "./ui.js";

import {
  buildMattePattern,
  renderFrame
} from "./render.js";

function goToStep(stepName) {
  const steps = getSteps();
  const idx = steps.indexOf(stepName);
  app.nailData.stepIndex = idx >= 0 ? idx : steps.length - 1;
}

function resetAcrylicRuntime() {
  const zones = getAcrylicZones();
  app.acrylic.monomerLevel = 0;
  app.acrylic.beadSize = 0;
  app.acrylic.beadPowderId = app.activePowder.id;
  app.acrylic.holdingPowder = false;
  app.acrylic.powderHoldStart = 0;
  app.acrylic.potAnim = { active: false, pot: null, start: 0 };
  app.acrylic.liveBead = null;
  app.acrylic.activeZone = 0;
  app.acrylic.zoneCount = zones.length;
  app.acrylic.zonesDone = zones.map(() => false);
  app.acrylic.zoneCoverage = 0;
  app.acrylic.zoneGlint = { active: false, zoneIndex: 0, start: 0 };
  app.acrylic.setAnim = { active: false, start: 0 };
}

/* =========================================================================
   1. 15-STEP CROPPED BOUNDING-BOX UNDO & COTTON-PAD REMOVER RESET
   ========================================================================= */
function pushUndo() {
  const step = getStep();
  const nailData = app.nailData;
  let snap = null;

  if (step === "cuticles") {
    snap = { step, segs: nailData.cuticleSegs.slice() };
  } else if (step === "tip") {
    const g = cloneBox(layers.glueCanvas);
    if (g) {
      snap = {
        step,
        box: g,
        hasGlue: app.layerHas.glue,
        tip: cloneTipState(nailData.tip),
        glueDone: nailData.phases.tip.glueDone,
        placed: nailData.phases.tip.placed,
        tool: app.activeTool
      };
    }
  } else if (step === "file") {
    snap = { step, shape: nailData.shape, edgeY: nailData.edgeY.slice() };
  } else if (step === "primer") {
    const pr = cloneBox(layers.primerCanvas);
    if (pr) {
      snap = {
        step,
        box: pr,
        hasPrimer: app.layerHas.primer
      };
    }
  } else if (step === "acrylic") {
    const ac = cloneBox(layers.acrylicCanvas);
    if (ac) {
      snap = {
        step,
        box: ac,
        hasAcrylic: app.layerHas.acrylic,
        liveBead: cloneLiveBead(app.acrylic.liveBead),
        beadSize: app.acrylic.beadSize,
        beadPowderId: app.acrylic.beadPowderId,
        monomerLevel: app.acrylic.monomerLevel,
        acrylicPowder: nailData.acrylicPowder,
        activeZone: app.acrylic.activeZone,
        zonesDone: app.acrylic.zonesDone.slice(),
        zoneCoverage: app.acrylic.zoneCoverage
      };
    }
  } else if (step === "refine") {
    snap = { step, refineEdge: nailData.refineEdge.slice() };
  } else if (step === "buff") {
    const b = cloneBox(layers.buffCanvas);
    if (b) snap = { step, box: b };
  } else if (step === "top") {
    const tw = cloneBox(layers.wetCanvas);
    const ts = cloneBox(layers.shinyCanvas);
    const tm = cloneBox(layers.matteCanvas);
    if (tw && ts && tm) {
      snap = {
        step,
        wet: tw,
        shiny: ts,
        matte: tm,
        hasWet: app.layerHas.wet,
        hasShiny: app.layerHas.shiny,
        hasMatte: app.layerHas.matte
      };
    }
  } else if (step === "oil") {
    const oc = cloneBox(layers.oilCanvas);
    if (oc) {
      snap = {
        step,
        box: oc,
        beads: cloneOilBeads(nailData.oilBeads),
        hasOil: app.layerHas.oil
      };
    }
  } else if (step === "base" || step === "coat1" || step === "coat2") {
    const w = cloneBox(layers.wetCanvas);
    if (w) snap = { step, box: w, hasWet: app.layerHas.wet };
  }

  if (snap) {
    app.undoStack.push(snap);
    if (app.undoStack.length > MAX_UNDO) app.undoStack.shift();
    updateUI();
  }
}

function performUndo() {
  if (app.undoStack.length === 0 || isBusy()) return;
  const snap = app.undoStack.pop();
  if (snap.step !== getStep()) return;

  if (snap.step === "cuticles") {
    app.nailData.cuticleSegs = snap.segs.slice();
    recalcCuticles();
    updateUI();
  } else if (snap.step === "tip" && snap.box) {
    restoreBox(layers.glueCtx, snap.box);
    app.layerHas.glue = !!snap.hasGlue;
    app.nailData.tip = cloneTipState(snap.tip);
    app.nailData.phases.tip.glueDone = !!snap.glueDone;
    app.nailData.phases.tip.placed = !!snap.placed;
    app.activeTool = snap.tool || "glue";
    analyzeGlue();
    buildDock();
  } else if (snap.step === "file") {
    app.nailData.shape = snap.shape;
    app.nailData.edgeY = snap.edgeY.slice();
    recalcFile();
    app.fileGlint.played = app.nailData.metrics.file >= 0.93;
    markRenderDirty();
    buildDock();
  } else if (snap.step === "primer" && snap.box) {
    restoreBox(layers.primerCtx, snap.box);
    app.layerHas.primer = !!snap.hasPrimer;
    analyzePrimer();
  } else if (snap.step === "acrylic" && snap.box) {
    restoreBox(layers.acrylicCtx, snap.box);
    app.layerHas.acrylic = !!snap.hasAcrylic;
    app.acrylic.liveBead = cloneLiveBead(snap.liveBead);
    app.acrylic.beadSize = snap.beadSize || 0;
    app.acrylic.beadPowderId = snap.beadPowderId || app.activePowder.id;
    if (typeof snap.monomerLevel === "number") app.acrylic.monomerLevel = snap.monomerLevel;
    if (snap.acrylicPowder) app.nailData.acrylicPowder = snap.acrylicPowder;
    if (typeof snap.activeZone === "number") app.acrylic.activeZone = snap.activeZone;
    if (Array.isArray(snap.zonesDone)) app.acrylic.zonesDone = snap.zonesDone.slice();
    if (typeof snap.zoneCoverage === "number") app.acrylic.zoneCoverage = snap.zoneCoverage;
    app.acrylic.zoneGlint.active = false;
    analyzeAcrylic(true);
    updateUI();
  } else if (snap.step === "refine") {
    app.nailData.refineEdge = snap.refineEdge.slice();
    recalcRefine();
    app.fileGlint.played = app.nailData.metrics.refine >= 0.93;
    markRenderDirty();
    updateUI();
  } else if (snap.step === "buff" && snap.box) {
    restoreBox(layers.buffCtx, snap.box);
    analyzeBuff();
  } else if (snap.step === "oil" && snap.box) {
    restoreBox(layers.oilCtx, snap.box);
    app.nailData.oilBeads = cloneOilBeads(snap.beads || []);
    app.layerHas.oil = !!snap.hasOil;
    analyzeOil();
  } else if (snap.step === "top" && snap.wet && snap.shiny && snap.matte) {
    restoreBox(layers.wetCtx, snap.wet);
    restoreBox(layers.shinyCtx, snap.shiny);
    restoreBox(layers.matteCtx, snap.matte);
    app.layerHas.wet = !!snap.hasWet;
    app.layerHas.shiny = !!snap.hasShiny;
    app.layerHas.matte = !!snap.hasMatte;
    analyzeWet(false);
    app.topFloodPending = app.nailData.metrics.flooded;
  } else if (snap.box) {
    restoreBox(layers.wetCtx, snap.box);
    app.layerHas.wet = !!snap.hasWet;
    analyzeWet(false);
  }
}

function triggerReset() {
  if (isBusy()) return;
  app.resetAnim.active = true;
  app.resetAnim.start = performance.now();
  app.resetAnim.cleared = false;
  app.ptr.down = false;
  app.ptr.visible = false;
  app.tipDrag.active = false;
  app.acrylic.holdingPowder = false;
  updateUI();
}

function clearLayerBuffers() {
  const w = app.viewW;
  const h = app.viewH;
  layers.curedCtx.clearRect(0, 0, w, h);
  layers.wetCtx.clearRect(0, 0, w, h);
  layers.shinyCtx.clearRect(0, 0, w, h);
  layers.matteCtx.clearRect(0, 0, w, h);
  layers.curedShinyCtx.clearRect(0, 0, w, h);
  layers.curedMatteCtx.clearRect(0, 0, w, h);
  layers.glueCtx.clearRect(0, 0, w, h);
  layers.primerCtx.clearRect(0, 0, w, h);
  layers.acrylicCtx.clearRect(0, 0, w, h);
  layers.buffCtx.clearRect(0, 0, w, h);
  layers.oilCtx.clearRect(0, 0, w, h);
  layers.fxCtx.clearRect(0, 0, w, h);

  app.layerHas.glue = false;
  app.layerHas.primer = false;
  app.layerHas.acrylic = false;
  app.layerHas.wet = false;
  app.layerHas.shiny = false;
  app.layerHas.matte = false;
  app.layerHas.curedShiny = false;
  app.layerHas.curedMatte = false;
  app.layerHas.oil = false;
  app.topFloodPending = false;

  app.dustParticles = [];
  app.gritSparkles = [];
  app.acetoneSheen = [];
  app.oilSparkles = [];
  app.undoStack = [];
  app.outlineAlpha = 0;
  app.tipDrag.active = false;
  app.flashCure.active = false;
  app.fileGlint.played = false;
  app.lastCenteredStep = -1;
  resetAcrylicRuntime();
  markRenderDirty();
}

function clearAllForReset() {
  app.activePowder = ACRYLIC_POWDERS[1];
  const prevMode = app.nailData.mode;
  const prevLen = app.nailData.length;
  app.nailData = createFreshNailData(prevMode, prevLen);
  clearLayerBuffers();
  app.activeTool = "pusher";
  app.activePolish = POLISHES[0];

  computeGeometry();
  app.nailData.tip.offsetY = getInitialTipOffsetY();
  buildMasks();
  buildDock();
}

function setMode(nextMode) {
  if (isModeLocked() || isBusy()) return;
  if (nextMode !== "natural" && nextMode !== "acrylic") return;
  if (app.nailData.mode === nextMode) return;

  app.activePowder = ACRYLIC_POWDERS[1];
  app.nailData = createFreshNailData(nextMode, app.nailData.length);
  clearLayerBuffers();
  app.activeTool = "pusher";
  computeGeometry();
  app.nailData.tip.offsetY = getInitialTipOffsetY();
  buildMasks();
  buildDock();
  showToast(nextMode === "acrylic" ? "Acrylic mode enabled" : "Natural nail mode");
  setTimeout(hideToast, 1300);
}

function setLength(nextLength) {
  if (isLengthLocked() || isBusy()) return;
  if (!isAcrylicMode() || app.nailData.length === nextLength) return;

  const step = getStep();
  const oldGeom = {
    cx: app.geom.nailCX,
    topY: app.geom.nailTopY,
    w: app.geom.nailW,
    bedLen: app.geom.bedLen
  };
  const prevGlue = (step === "tip" && app.layerHas.glue) ? cloneCanvas(layers.glueCanvas) : null;

  app.nailData.length = nextLength;
  const validShapes = SHAPES_BY_MODE.acrylic;
  if (!validShapes.includes(app.nailData.shape)) {
    app.nailData.shape = "coffin";
  }

  resetAcrylicRuntime();
  computeGeometry();

  // Re-anchor existing painted glue onto the rescaled natural plate if length changes mid-step
  if (prevGlue) {
    try {
      const dpr = app.dpr;
      const sx = Math.max(0, (oldGeom.cx - oldGeom.w * 0.5) * dpr);
      const sy = Math.max(0, oldGeom.topY * dpr);
      const sw = Math.max(1, Math.min(prevGlue.width - sx, oldGeom.w * dpr));
      const sh = Math.max(1, Math.min(prevGlue.height - sy, (oldGeom.bedLen + oldGeom.w * 0.12) * dpr));

      layers.glueCtx.save();
      layers.glueCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      layers.glueCtx.clearRect(0, 0, app.viewW, app.viewH);
      layers.glueCtx.drawImage(
        prevGlue,
        sx, sy, sw, sh,
        app.geom.nailCX - app.geom.nailW * 0.5,
        app.geom.nailTopY,
        app.geom.nailW,
        app.geom.bedLen + app.geom.nailW * 0.12
      );
      layers.glueCtx.restore();
    } catch (err) {}
  }

  if (!app.nailData.tip.snapped) {
    app.nailData.tip.offsetY = getInitialTipOffsetY();
  }

  markRenderDirty();
  buildMasks();
  if (step === "tip") analyzeGlue();
  buildDock();
}

/* =========================================================================
   2. STEP PROGRESSION, FLASH CURE, AIR-SET ACRYLIC & UV CURE TRANSITIONS
   ========================================================================= */
function skipToTopCoat() {
  if (isBusy() || !isAcrylicMode() || getStep() !== "coat1" || app.layerHas.wet) return;
  const nailData = app.nailData;
  const w = app.viewW;
  const h = app.viewH;

  nailData.phases.coat1 = { done: false, skipped: true };
  nailData.phases.coat2 = { done: false, skipped: true };
  nailData.metrics.coverage = 0;
  nailData.metrics.flooded = false;

  layers.wetCtx.clearRect(0, 0, w, h);
  layers.shinyCtx.clearRect(0, 0, w, h);
  layers.matteCtx.clearRect(0, 0, w, h);
  app.layerHas.wet = false;
  app.layerHas.shiny = false;
  app.layerHas.matte = false;
  app.topFloodPending = false;
  app.undoStack = [];
  app.outlineAlpha = 0;

  goToStep("top");
  app.activeTool = "top_shiny";
  markRenderDirty();
  resetIdle(300);
  buildDock();
  analyzeWet(false);
  showToast("Pure acrylic set — ready for Top Coat!");
  setTimeout(hideToast, 1700);
}

function onNextClick() {
  if (isBusy()) return;
  const nailData = app.nailData;
  const step = getStep();

  if (step === "complete") {
    triggerReset();
    return;
  }

  if (step === "cuticles") {
    if (nailData.metrics.cuticles < 0.92) return;
    app.cuticleAnim.active = true;
    app.cuticleAnim.start = performance.now();
    app.cuticleAnim.snap = nailData.cuticleSegs.slice();
    app.ptr.down = false;
    app.ptr.visible = false;
    showToast("Cuticles prepped!");
    updateUI();
    return;
  }

  if (step === "tip") {
    const tipPhase = nailData.phases.tip;
    if (!tipPhase.glueDone || !tipPhase.placed || tipPhase.cured) return;
    nailData.tip.offsetX = 0;
    nailData.tip.offsetY = 0;
    nailData.tip.snapped = true;
    app.tipDrag.active = false;
    app.ptr.down = false;
    app.ptr.visible = false;
    app.flashCure.active = true;
    app.flashCure.start = performance.now();
    showToast("Flash curing tip bond...");
    updateUI();
    return;
  }

  if (step === "file") {
    if (nailData.metrics.file < 0.93) return;
    for (let i = 0; i < EDGE_POINTS; i++) nailData.edgeY[i] = 0;
    nailData.metrics.file = 1;
    nailData.phases.prep.fileDone = true;
    buildMasks();

    app.undoStack = [];
    app.ptr.down = false;
    app.ptr.visible = false;
    markRenderDirty();

    if (isAcrylicMode()) {
      layers.primerCtx.clearRect(0, 0, app.viewW, app.viewH);
      app.layerHas.primer = false;
      nailData.metrics.primer = 0;
      goToStep("primer");
      app.activeTool = "primer";
      resetIdle(300);
      buildDock();
      analyzePrimer();
    } else {
      layers.buffCtx.clearRect(0, 0, app.viewW, app.viewH);
      nailData.metrics.buff = 0;
      goToStep("buff");
      app.activeTool = "buffer";
      resetIdle(300);
      buildDock();
      analyzeBuff();
    }
    return;
  }

  if (step === "primer") {
    if (nailData.metrics.primer < 0.85) return;
    nailData.phases.primer.done = true;
    nailData.metrics.primer = 1;
    layers.primerCtx.clearRect(0, 0, app.viewW, app.viewH);
    app.layerHas.primer = false;

    layers.acrylicCtx.clearRect(0, 0, app.viewW, app.viewH);
    app.layerHas.acrylic = false;
    nailData.metrics.acrylic = 0;
    nailData.metrics.acrylicFlooded = false;
    nailData.acrylicPowder = app.activePowder.id;
    resetAcrylicRuntime();
    buildMasks();

    app.undoStack = [];
    app.outlineAlpha = 0;
    goToStep("acrylic");
    app.activeTool = "kolinsky";
    app.ptr.down = false;
    app.ptr.visible = false;
    markRenderDirty();
    resetIdle(300);
    buildDock();
    analyzeAcrylic(false);
    return;
  }

  if (step === "acrylic") {
    if (nailData.metrics.acrylic < 0.90 || nailData.metrics.acrylicFlooded) return;
    commitLiveBead();
    app.acrylic.beadSize = 0;
    app.acrylic.holdingPowder = false;
    app.acrylic.zoneGlint.active = false;
    app.ptr.down = false;
    app.ptr.visible = false;
    app.acrylic.setAnim = { active: true, start: performance.now() };
    showToast("Setting acrylic overlay...");
    updateUI();
    return;
  }

  if (step === "refine") {
    if (nailData.metrics.refine < 0.93) return;
    for (let i = 0; i < EDGE_POINTS; i++) nailData.refineEdge[i] = 0;
    nailData.metrics.refine = 1;
    nailData.phases.prep.refineDone = true;

    app.undoStack = [];
    layers.buffCtx.clearRect(0, 0, app.viewW, app.viewH);
    nailData.metrics.buff = 0;
    goToStep("buff");
    app.activeTool = "buffer";
    app.ptr.down = false;
    app.ptr.visible = false;
    markRenderDirty();
    resetIdle(300);
    buildDock();
    analyzeBuff();
    return;
  }

  if (step === "buff") {
    if (nailData.metrics.buff < 0.90) return;
    app.buffAnim.active = true;
    app.buffAnim.start = performance.now();
    app.ptr.down = false;
    app.ptr.visible = false;
    showToast("Dusting off...");
    updateUI();
    return;
  }

  if (step === "oil") {
    const totalBeads = nailData.oilBeads.length;
    const unmelted = countUnmeltedBeads();
    const ready = (nailData.metrics.oil >= 0.85) || (nailData.metrics.oil >= 0.72 && totalBeads >= 4 && unmelted === 0);
    if (!ready) return;

    for (let b = 0; b < nailData.oilBeads.length; b++) {
      nailData.oilBeads[b].melt = 1;
    }
    nailData.phases.oil.done = true;
    nailData.metrics.oil = 1;
    goToStep("complete");
    app.undoStack = [];
    app.ptr.down = false;
    app.ptr.visible = false;
    markRenderDirty();
    showToast("Salon manicure complete!");
    setTimeout(hideToast, 1800);
    buildDock();
    return;
  }

  const target = (step === "base") ? 0.90 : 0.92;
  if (nailData.metrics.coverage < target || nailData.metrics.flooded) return;

  app.ptr.down = false;
  app.ptr.visible = false;

  if (step === "base") {
    app.uvCure.active = true;
    app.uvCure.start = performance.now();
    app.uvCure.selfLevel = true;
    app.uvCure.fill = BASE_COAT.rgba;
    app.uvCure.alpha = 1.0;
    app.uvCure.step = "base";
    showToast("UV curing Base Coat...");
  } else if (step === "top") {
    const topRes = detectTopFinish();
    app.uvCure.active = true;
    app.uvCure.start = performance.now();
    app.uvCure.selfLevel = topRes.selfLevel;
    app.uvCure.fill = null;
    app.uvCure.alpha = 1.0;
    app.uvCure.step = "top";
    app.uvCure.topMode = topRes.mode;
    if (topRes.mode === "matte") showToast("Curing Velvet Matte Top Coat...");
    else if (topRes.mode === "mixed") showToast("Curing custom finish...");
    else showToast("Curing Mirror Gloss Top Coat...");
  } else {
    const res = detectSingleColor();
    app.uvCure.active = true;
    app.uvCure.start = performance.now();
    app.uvCure.selfLevel = res.single;
    app.uvCure.fill = res.hex;
    app.uvCure.alpha = (step === "coat1") ? 0.62 : 1.0;
    app.uvCure.step = step;
    showToast(res.single ? "Self-leveling & curing..." : "Curing custom brushwork...");
  }
  updateUI();
}

function completeCuticles() {
  const nailData = app.nailData;
  for (let i = 0; i < CUTICLE_SEGS; i++) nailData.cuticleSegs[i] = 0;
  nailData.metrics.cuticles = 1;
  nailData.phases.prep.cuticlesDone = true;
  app.cuticleAnim.active = false;
  hideToast();

  app.undoStack = [];
  markRenderDirty();

  if (isAcrylicMode()) {
    layers.glueCtx.clearRect(0, 0, app.viewW, app.viewH);
    app.layerHas.glue = false;
    nailData.metrics.glue = 0;
    nailData.phases.tip = { glueDone: false, placed: false, cured: false, done: false };
    nailData.tip = { offsetX: 0, offsetY: getInitialTipOffsetY(), snapped: false };
    goToStep("tip");
    app.activeTool = "glue";
    buildMasks();
    resetIdle(300);
    buildDock();
    analyzeGlue();
  } else {
    goToStep("file");
    app.activeTool = "file";
    app.fileGlint.played = false;
    resetIdle(300);
    recalcFile();
    buildDock();
  }
}

function completeFlashCure() {
  const nailData = app.nailData;
  app.flashCure.active = false;
  nailData.phases.tip.cured = true;
  nailData.phases.tip.done = true;
  layers.glueCtx.clearRect(0, 0, app.viewW, app.viewH);
  app.layerHas.glue = false;
  hideToast();

  app.undoStack = [];
  goToStep("file");
  app.activeTool = "file";
  app.fileGlint.played = false;
  markRenderDirty();
  buildMasks();
  recalcFile();
  resetIdle(300);
  buildDock();
}

function completeAcrylicSet() {
  const nailData = app.nailData;
  app.acrylic.setAnim.active = false;
  app.acrylic.zoneGlint.active = false;
  app.acrylic.liveBead = null;
  app.acrylic.beadSize = 0;
  app.acrylic.monomerLevel = 0;

  nailData.phases.acrylic = {
    done: true,
    powderId: nailData.acrylicPowder || app.activePowder.id
  };
  nailData.metrics.acrylic = 1;
  nailData.metrics.acrylicFlooded = false;
  hideToast();

  // Measure actual sculpted bead overhangs along sidewalls & free edge for File 2 (Refine)
  buildRefineEdgeFromAcrylic();

  app.undoStack = [];
  app.outlineAlpha = 0;
  goToStep("refine");
  app.activeTool = "file";
  app.fileGlint.played = false;
  markRenderDirty();
  recalcRefine();
  resetIdle(300);
  buildDock();
}

function completeBuff() {
  const nailData = app.nailData;
  nailData.metrics.buff = 1;
  nailData.phases.prep.buffDone = true;
  layers.buffCtx.clearRect(0, 0, app.viewW, app.viewH);
  app.buffAnim.active = false;
  hideToast();

  app.undoStack = [];
  app.layerHas.wet = false;
  app.topFloodPending = false;
  nailData.metrics.coverage = 0;
  nailData.metrics.flooded = false;
  markRenderDirty();

  if (isAcrylicMode()) {
    goToStep("coat1");
    app.activeTool = "color";
    app.activePolish = POLISHES[0];
  } else {
    goToStep("base");
    app.activeTool = "base";
  }

  resetIdle(300);
  buildDock();
  analyzeWet(false);
}

function completeUVCure() {
  const nailData = app.nailData;
  const geom = app.geom;
  const dpr = app.dpr;
  const w = app.viewW;
  const h = app.viewH;
  const step = app.uvCure.step;

  if (step === "top") {
    layers.curedShinyCtx.clearRect(0, 0, w, h);
    layers.curedMatteCtx.clearRect(0, 0, w, h);
    app.layerHas.curedShiny = false;
    app.layerHas.curedMatte = false;

    if (app.uvCure.topMode === "shiny") {
      layers.curedShinyCtx.save();
      layers.curedShinyCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      traceNailPath(layers.curedShinyCtx, "target");
      layers.curedShinyCtx.fillStyle = "#ffffff";
      layers.curedShinyCtx.fill();
      layers.curedShinyCtx.restore();
      app.layerHas.curedShiny = true;
    } else if (app.uvCure.topMode === "matte") {
      layers.curedMatteCtx.save();
      layers.curedMatteCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      traceNailPath(layers.curedMatteCtx, "target");
      layers.curedMatteCtx.fillStyle = "#ffffff";
      layers.curedMatteCtx.fill();
      layers.curedMatteCtx.restore();
      app.layerHas.curedMatte = true;
    } else {
      if (app.layerHas.shiny) {
        layers.curedShinyCtx.save();
        layers.curedShinyCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        traceNailPath(layers.curedShinyCtx, "target");
        layers.curedShinyCtx.clip();
        blitPadBox(layers.curedShinyCtx, layers.shinyCanvas);
        layers.curedShinyCtx.restore();
        app.layerHas.curedShiny = true;
      }
      if (app.layerHas.matte) {
        layers.curedMatteCtx.save();
        layers.curedMatteCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        traceNailPath(layers.curedMatteCtx, "target");
        layers.curedMatteCtx.clip();
        blitPadBox(layers.curedMatteCtx, layers.matteCanvas);
        layers.curedMatteCtx.restore();
        app.layerHas.curedMatte = true;
      }
    }

    nailData.phases.top = { done: true, finish: app.uvCure.topMode };
    layers.wetCtx.clearRect(0, 0, w, h);
    layers.shinyCtx.clearRect(0, 0, w, h);
    layers.matteCtx.clearRect(0, 0, w, h);
    app.layerHas.wet = false;
    app.layerHas.shiny = false;
    app.layerHas.matte = false;
    app.topFloodPending = false;
  } else {
    const curedCtx = layers.curedCtx;
    curedCtx.save();
    curedCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    traceNailPath(curedCtx, "target");
    curedCtx.clip();

    if (app.uvCure.selfLevel) {
      curedCtx.globalAlpha = app.uvCure.alpha;
      curedCtx.fillStyle = app.uvCure.fill;
      curedCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    } else {
      curedCtx.globalAlpha = app.uvCure.alpha;
      blitPadBox(curedCtx, layers.wetCanvas);
    }
    curedCtx.restore();

    layers.wetCtx.clearRect(0, 0, w, h);
    app.layerHas.wet = false;
  }

  app.uvCure.active = false;
  hideToast();
  app.undoStack = [];
  nailData.metrics.coverage = 0;
  nailData.metrics.flooded = false;
  app.outlineAlpha = 0;
  markRenderDirty();

  if (step === "base") {
    nailData.phases.base.done = true;
    goToStep("coat1");
    app.activeTool = "color";
    app.activePolish = POLISHES[0];
  } else if (step === "coat1") {
    nailData.phases.coat1.done = true;
    goToStep("coat2");
    app.activeTool = "color";
  } else if (step === "coat2") {
    nailData.phases.coat2.done = true;
    goToStep("top");
    app.activeTool = "top_shiny";
    layers.shinyCtx.clearRect(0, 0, w, h);
    layers.matteCtx.clearRect(0, 0, w, h);
    app.layerHas.shiny = false;
    app.layerHas.matte = false;
    app.topFloodPending = false;
  } else {
    goToStep("oil");
    app.activeTool = "oil_dropper";
    layers.oilCtx.clearRect(0, 0, w, h);
    app.layerHas.oil = false;
    nailData.oilBeads = [];
    nailData.metrics.oil = 0;
  }

  resetIdle(300);
  buildDock();
  const nextStep = getStep();
  if (nextStep === "oil") analyzeOil();
  else if (nextStep !== "complete") analyzeWet(false);
}

/* =========================================================================
   3. RESIZE HANDLER
   ========================================================================= */
function resizeCanvas() {
  const rect = dom.stageWrap.getBoundingClientRect();
  const nextW = Math.max(1, Math.round(rect.width || window.innerWidth || 360));
  const nextH = Math.max(1, Math.round(rect.height || (window.innerHeight - 180) || 400));
  const nextDpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));

  const prevCured      = app.viewW > 0 ? cloneCanvas(layers.curedCanvas) : null;
  const prevWet        = app.viewW > 0 ? cloneCanvas(layers.wetCanvas) : null;
  const prevShiny      = app.viewW > 0 ? cloneCanvas(layers.shinyCanvas) : null;
  const prevMatte      = app.viewW > 0 ? cloneCanvas(layers.matteCanvas) : null;
  const prevCuredShiny = app.viewW > 0 ? cloneCanvas(layers.curedShinyCanvas) : null;
  const prevCuredMatte = app.viewW > 0 ? cloneCanvas(layers.curedMatteCanvas) : null;
  const prevGlue       = app.viewW > 0 ? cloneCanvas(layers.glueCanvas) : null;
  const prevPrimer     = app.viewW > 0 ? cloneCanvas(layers.primerCanvas) : null;
  const prevAcrylic    = app.viewW > 0 ? cloneCanvas(layers.acrylicCanvas) : null;
  const prevBuff       = app.viewW > 0 ? cloneCanvas(layers.buffCanvas) : null;
  const prevOil        = app.viewW > 0 ? cloneCanvas(layers.oilCanvas) : null;

  app.viewW = nextW;
  app.viewH = nextH;
  app.dpr   = nextDpr;

  const pxW = Math.max(1, Math.round(app.viewW * app.dpr));
  const pxH = Math.max(1, Math.round(app.viewH * app.dpr));

  const list = [
    dom.canvas,
    layers.curedCanvas,
    layers.wetCanvas,
    layers.shinyCanvas,
    layers.matteCanvas,
    layers.curedShinyCanvas,
    layers.curedMatteCanvas,
    layers.glueCanvas,
    layers.primerCanvas,
    layers.acrylicCanvas,
    layers.buffCanvas,
    layers.oilCanvas,
    layers.tempCanvas,
    layers.fxCanvas
  ];
  for (let i = 0; i < list.length; i++) {
    list[i].width = pxW;
    list[i].height = pxH;
  }

  const ctxList = [
    dom.ctx,
    layers.curedCtx,
    layers.wetCtx,
    layers.shinyCtx,
    layers.matteCtx,
    layers.curedShinyCtx,
    layers.curedMatteCtx,
    layers.glueCtx,
    layers.primerCtx,
    layers.acrylicCtx,
    layers.buffCtx,
    layers.oilCtx,
    layers.tempCtx,
    layers.fxCtx
  ];
  for (let i = 0; i < ctxList.length; i++) {
    ctxList[i].setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  }

  const restores = [
    [layers.curedCtx, prevCured],
    [layers.wetCtx, prevWet],
    [layers.shinyCtx, prevShiny],
    [layers.matteCtx, prevMatte],
    [layers.curedShinyCtx, prevCuredShiny],
    [layers.curedMatteCtx, prevCuredMatte],
    [layers.glueCtx, prevGlue],
    [layers.primerCtx, prevPrimer],
    [layers.acrylicCtx, prevAcrylic],
    [layers.buffCtx, prevBuff],
    [layers.oilCtx, prevOil]
  ];
  for (let i = 0; i < restores.length; i++) {
    const [targetCtx, prev] = restores[i];
    if (prev) {
      targetCtx.save();
      targetCtx.setTransform(1, 0, 0, 1, 0, 0);
      targetCtx.drawImage(prev, 0, 0, pxW, pxH);
      targetCtx.restore();
    }
  }

  computeGeometry();
  if (!app.nailData.tip.snapped) {
    app.nailData.tip.offsetY = getInitialTipOffsetY();
  }
  markRenderDirty();
  buildMasks();
  updateUI();
}

/* =========================================================================
   4. STUDIO INITIALIZATION
   ========================================================================= */
function bootStudio() {
  try {
    initStudioDOM();

    hooks.updateUI = updateUI;
    hooks.buildDock = buildDock;
    hooks.pushUndo = pushUndo;
    hooks.triggerReset = triggerReset;
    hooks.completeCuticles = completeCuticles;
    hooks.completeFlashCure = completeFlashCure;
    hooks.completeAcrylicSet = completeAcrylicSet;
    hooks.completeBuff = completeBuff;
    hooks.completeUVCure = completeUVCure;
    hooks.skipToTopCoat = skipToTopCoat;
    hooks.clearAllForReset = clearAllForReset;
    hooks.setMode = setMode;
    hooks.setLength = setLength;

    buildMattePattern();
    buildDock();
    updateUI();

    dom.modeNaturalBtn?.addEventListener("click", () => setMode("natural"));
    dom.modeAcrylicBtn?.addEventListener("click", () => setMode("acrylic"));
    for (const [lenKey, btn] of Object.entries(dom.lengthBtns)) {
      btn?.addEventListener("click", () => setLength(lenKey));
    }

    dom.undoBtn.addEventListener("click", performUndo);
    dom.removerBtn.addEventListener("click", triggerReset);
    dom.nextBtn.addEventListener("click", onNextClick);

    dom.canvas.addEventListener("pointerdown", onPointerDown);
    dom.canvas.addEventListener("pointermove", onPointerMove);
    dom.canvas.addEventListener("pointerup", onPointerUp);
    dom.canvas.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("resize", resizeCanvas);

    resizeCanvas();
    resetIdle(300);
    window.requestAnimationFrame(renderFrame);
  } catch (err) {
    if (dom.stageToast) showToast("Studio ready");
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootStudio);
} else {
  bootStudio();
}
