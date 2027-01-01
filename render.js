/* =========================================================================
   HIGH-CRAFT SALON RENDERING, 1:1 BRUSH PUTTY & LIQUID GLUE (v1.1b5)
   ========================================================================= */

import {
  BASE_COAT,
  TOP_COATS,
  CUTICLE_SEGS,
  EDGE_POINTS,
  MONOMER_DIP_MIN,
  CUTICLE_ANIM_MS,
  FLASH_CURE_MS,
  ACRYLIC_SET_MS,
  ZONE_GLINT_MS,
  POT_DIP_MS,
  BUFF_ANIM_MS,
  UV_CURE_MS,
  GLINT_MS,
  RESET_ANIM_MS,
  getPowderById,
  getAcrylicZones,
  dom,
  layers,
  app,
  hooks,
  roundRectPath,
  clearPadBox,
  blitPadBox,
  getStep,
  isAcrylicMode,
  isPolishStep,
  isBrushTool,
  isBusy,
  resetIdle
} from "./state.js";

import {
  getTipWellMetrics,
  getAcrylicZoneBounds,
  getAcrylicZoneDropPoint,
  clipToAcrylicZone,
  getTargetTipPoint,
  getLiveTipPoint,
  getFilePointExcess,
  getRefineTipPoint,
  getRefinePointExcess,
  traceFingerPath,
  traceNaturalPlatePath,
  traceGlueZonePath,
  tracePrimerZonePath,
  traceTipFormPath,
  traceNailPath
} from "./geometry.js";

import {
  spawnDust,
  getToolOffset,
  getAcrylicBrushRadius,
  updateAcrylicHold
} from "./tools.js";

/* Offscreen caches:
   - underlayCacheCanvas: static finger + (when unchanged) nail bed, acrylic & cured polish
   - staticCacheCanvas:   full static composite including active wet/acrylic/buff/top/oil layer
   - acrylicDomeCanvas:   pre-baked 3D C-curve & apex lighting (built once per geometry/shape) */
let underlayCacheCanvas = null;
let underlayCacheCtx = null;
let lastUnderlayCacheKey = "";

let staticCacheCanvas = null;
let staticCacheCtx = null;
let lastStaticCacheKey = "";

let acrylicDomeCanvas = null;
let acrylicDomeCtx = null;
let lastAcrylicDomeKey = "";

export function buildMattePattern() {
  try {
    const size = 64;
    const pCan = document.createElement("canvas");
    pCan.width = size;
    pCan.height = size;
    const pCtx = pCan.getContext("2d");

    // Seeded pseudo-random fine grain (eliminates repeating diagonal striping)
    let seed = 0x51a7c3d9;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 190; i++) {
      const x = nextRand() * size;
      const y = nextRand() * size;
      const r = 0.55 + nextRand() * 0.75;
      const light = nextRand() > 0.44;
      const alpha = light ? (0.14 + nextRand() * 0.14) : (0.08 + nextRand() * 0.09);
      pCtx.fillStyle = light
        ? "rgba(255, 252, 250, " + alpha.toFixed(2) + ")"
        : "rgba(92, 72, 66, " + alpha.toFixed(2) + ")";
      pCtx.fillRect(x, y, r, r);
    }
    layers.mattePattern = layers.tempCtx.createPattern(pCan, "repeat");
  } catch (err) {
    layers.mattePattern = null;
  }
}

/* Helper: true while Acrylic mode is still on the bare natural plate (before Flash Cure commits tip) */
function isNaturalPlateOnly() {
  const step = getStep();
  return isAcrylicMode() && (step === "cuticles" || step === "tip");
}

/* Helper: "live" during Shape (File 1), "refine" during Refine (File 2), "target" otherwise */
function getActiveNailMode() {
  const step = getStep();
  if (step === "cuticles" || step === "tip" || step === "file") {
    return "live";
  }
  if (step === "refine") {
    return "refine";
  }
  return "target";
}

function traceActiveBasePlate(c, nailMode) {
  if (isNaturalPlateOnly()) {
    traceNaturalPlatePath(c);
  } else {
    traceNailPath(c, nailMode);
  }
}

/* Pre-bakes 3D acrylic C-curve sidewall shading & apex dome highlight once per geometry/shape */
function ensureAcrylicDomeCache() {
  const mainCanvas = dom.canvas;
  if (!acrylicDomeCanvas) {
    acrylicDomeCanvas = document.createElement("canvas");
    acrylicDomeCtx = acrylicDomeCanvas.getContext("2d");
  }
  if (acrylicDomeCanvas.width !== mainCanvas.width || acrylicDomeCanvas.height !== mainCanvas.height) {
    acrylicDomeCanvas.width = mainCanvas.width;
    acrylicDomeCanvas.height = mainCanvas.height;
    lastAcrylicDomeKey = "";
  }

  const nailData = app.nailData;
  const dKey = app.viewW + "x" + app.viewH + "x" + app.dpr + "|" +
               nailData.mode + "|" + nailData.length + "|" + nailData.shape;
  if (dKey === lastAcrylicDomeKey) return;
  lastAcrylicDomeKey = dKey;

  const geom = app.geom;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const topY = geom.nailTopY;
  const c = acrylicDomeCtx;

  c.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  c.clearRect(0, 0, app.viewW, app.viewH);

  // Subtle C-curve sidewall depth + center dome lift
  const cCurve = c.createLinearGradient(cx - hw * 1.15, 0, cx + hw * 1.15, 0);
  cCurve.addColorStop(0.00, "rgba(128, 86, 76, 0.24)");
  cCurve.addColorStop(0.18, "rgba(150, 108, 96, 0.08)");
  cCurve.addColorStop(0.45, "rgba(255, 252, 250, 0.22)");
  cCurve.addColorStop(0.82, "rgba(150, 108, 96, 0.07)");
  cCurve.addColorStop(1.00, "rgba(128, 86, 76, 0.24)");
  c.fillStyle = cCurve;
  c.fillRect(geom.padX, geom.padY, geom.padW, geom.padH);

  // Apex structural swell over the natural stress point / tip seam
  const apexY = geom.seamY - geom.nailW * 0.06;
  const apexGlow = c.createRadialGradient(
    cx - hw * 0.14, apexY, geom.nailW * 0.06,
    cx, apexY, geom.nailW * 0.62
  );
  apexGlow.addColorStop(0.00, "rgba(255, 253, 251, 0.42)");
  apexGlow.addColorStop(0.48, "rgba(255, 250, 246, 0.14)");
  apexGlow.addColorStop(1.00, "rgba(255, 250, 246, 0.00)");
  c.fillStyle = apexGlow;
  c.beginPath();
  c.ellipse(cx - hw * 0.08, apexY, hw * 0.72, geom.nailLen * 0.36, -0.04, 0, Math.PI * 2);
  c.fill();

  // Soft vertical studio sheen down the sculpted ridge
  const ridge = c.createLinearGradient(cx - hw * 0.32, topY, cx - hw * 0.06, topY + geom.nailLen);
  ridge.addColorStop(0.00, "rgba(255, 255, 255, 0.05)");
  ridge.addColorStop(0.28, "rgba(255, 255, 255, 0.34)");
  ridge.addColorStop(0.68, "rgba(255, 255, 255, 0.12)");
  ridge.addColorStop(1.00, "rgba(255, 255, 255, 0.02)");
  c.fillStyle = ridge;
  c.beginPath();
  c.ellipse(cx - hw * 0.22, topY + geom.nailLen * 0.45, hw * 0.18, geom.nailLen * 0.38, -0.05, 0, Math.PI * 2);
  c.fill();
}

/* =========================================================================
   1. FINGER, NATURAL NAIL, TIP/GLUE/PRIMER & SCULPTED ACRYLIC OVERLAY
   ========================================================================= */
function drawFingerAndAnatomy() {
  const ctx = dom.ctx;
  const geom = app.geom;
  const cx = geom.cx;
  const fw = geom.fingerW;
  const hw = fw * 0.5;
  const fingerTipY = geom.nailTopY + geom.bedLen + geom.nailW * 0.24;
  const nailMode = getActiveNailMode();
  const naturalOnly = isNaturalPlateOnly();

  // Soft cast shadow matching real finger contour (anchored to bedLen)
  ctx.save();
  ctx.translate(10, 14);
  traceFingerPath(ctx);
  ctx.fillStyle = "rgba(112, 82, 66, 0.06)";
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(6, 9);
  traceFingerPath(ctx);
  ctx.fillStyle = "rgba(112, 82, 66, 0.09)";
  ctx.fill();
  ctx.restore();

  // Subtle cast shadow under free-hanging bonded acrylic extension
  if (isAcrylicMode() && !naturalOnly && geom.extLen > 2) {
    ctx.save();
    ctx.translate(7, 11);
    traceNailPath(ctx, nailMode);
    ctx.fillStyle = "rgba(96, 70, 56, 0.13)";
    ctx.fill();
    ctx.restore();
  }

  // Natural-sized finger skin
  ctx.save();
  traceFingerPath(ctx);

  const skinGrad = ctx.createLinearGradient(cx - hw, 0, cx + hw, 0);
  skinGrad.addColorStop(0.00, "#ca9075");
  skinGrad.addColorStop(0.16, "#e6b499");
  skinGrad.addColorStop(0.42, "#f6ceb7");
  skinGrad.addColorStop(0.68, "#efc0a6");
  skinGrad.addColorStop(0.88, "#dfaa8e");
  skinGrad.addColorStop(1.00, "#c1866a");
  ctx.fillStyle = skinGrad;
  ctx.fill();

  const padGlow = ctx.createRadialGradient(cx, fingerTipY - 8, 8, cx, fingerTipY - 8, hw * 1.02);
  padGlow.addColorStop(0, "rgba(216, 126, 110, 0.28)");
  padGlow.addColorStop(1, "rgba(216, 126, 110, 0)");
  ctx.fillStyle = padGlow;
  ctx.fill();

  ctx.strokeStyle = "rgba(148, 92, 72, 0.22)";
  ctx.lineWidth = 1.6;
  for (let k = 0; k < 2; k++) {
    const ky = geom.nailTopY - geom.nailW * (0.44 + k * 0.14);
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.44, ky);
    ctx.quadraticCurveTo(cx, ky + 7, cx + hw * 0.44, ky);
    ctx.stroke();
  }
  ctx.restore();

  // Skin-fold nail groove shadow (clipped to finger so it never halos the floating extension)
  ctx.save();
  traceFingerPath(ctx);
  ctx.clip();
  traceActiveBasePlate(ctx, nailMode);
  ctx.lineWidth = 6.5;
  ctx.strokeStyle = "rgba(148, 88, 72, 0.22)";
  ctx.stroke();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = "rgba(128, 74, 60, 0.24)";
  ctx.stroke();
  ctx.restore();

  // Crisp subtle edge definition along the active nail silhouette
  ctx.save();
  traceActiveBasePlate(ctx, nailMode);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = "rgba(128, 84, 70, 0.22)";
  ctx.stroke();
  ctx.restore();
}

function drawPlasticTipSurface(c, ox, oy, mode, seamAlpha) {
  const geom = app.geom;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const topY = geom.nailTopY;
  const well = getTipWellMetrics();

  c.save();
  traceTipFormPath(c, ox, oy, mode);
  c.clip();

  const extGrad = c.createLinearGradient(0, well.sideY + oy, 0, topY + geom.nailLen + oy);
  extGrad.addColorStop(0.00, "rgba(255, 250, 246, 0.42)");
  extGrad.addColorStop(0.28, "rgba(252, 246, 240, 0.58)");
  extGrad.addColorStop(1.00, "rgba(245, 238, 232, 0.76)");
  c.fillStyle = extGrad;
  c.fillRect(
    cx - hw - 16 + ox,
    well.sideY - 12 + oy,
    geom.nailW + 32,
    geom.nailLen + geom.nailW * 0.72
  );

  // Subtle plastic C-curve edge shading & gloss streak
  const cCurve = c.createLinearGradient(cx - hw + ox, 0, cx + hw + ox, 0);
  cCurve.addColorStop(0.00, "rgba(162, 122, 110, 0.22)");
  cCurve.addColorStop(0.18, "rgba(255, 255, 255, 0.14)");
  cCurve.addColorStop(0.42, "rgba(255, 255, 255, 0.28)");
  cCurve.addColorStop(0.82, "rgba(255, 255, 255, 0.06)");
  cCurve.addColorStop(1.00, "rgba(162, 122, 110, 0.22)");
  c.fillStyle = cCurve;
  c.fillRect(
    cx - hw - 16 + ox,
    well.sideY - 12 + oy,
    geom.nailW + 32,
    geom.nailLen + geom.nailW * 0.72
  );

  // Highlight along the curved half-well contact lip
  if (seamAlpha > 0.02) {
    c.strokeStyle = "rgba(255, 255, 255, " + (seamAlpha * 0.85).toFixed(2) + ")";
    c.lineWidth = 2.0;
    c.beginPath();
    c.moveTo(cx - hw + ox, well.sideY + oy + 1.4);
    c.quadraticCurveTo(cx + ox, well.ctrlY + oy + 1.4, cx + hw + ox, well.sideY + oy + 1.4);
    c.stroke();

    c.strokeStyle = "rgba(176, 126, 114, " + (seamAlpha * 0.62).toFixed(2) + ")";
    c.lineWidth = 1.25;
    c.beginPath();
    c.moveTo(cx - hw + ox, well.sideY + oy);
    c.quadraticCurveTo(cx + ox, well.ctrlY + oy, cx + hw + ox, well.sideY + oy);
    c.stroke();
  }

  c.restore();

  // Translucent plastic rim outline
  c.save();
  traceTipFormPath(c, ox, oy, mode);
  c.strokeStyle = "rgba(172, 134, 122, 0.34)";
  c.lineWidth = 1.1;
  c.stroke();
  c.restore();
}

function drawNaturalNail() {
  const ctx = dom.ctx;
  const tempCtx = layers.tempCtx;
  const geom = app.geom;
  const nailData = app.nailData;
  const dpr = app.dpr;
  const step = getStep();

  const nailMode = getActiveNailMode();
  const naturalOnly = isNaturalPlateOnly();
  const acrylicDone = isAcrylicMode() && nailData.phases.acrylic.done;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const topY = geom.nailTopY;
  const plateLen = naturalOnly ? geom.bedLen : geom.nailLen;

  ctx.save();
  traceActiveBasePlate(ctx, nailMode);
  ctx.clip();

  const bedGrad = ctx.createLinearGradient(cx - hw, topY, cx + hw, topY + geom.bedLen);
  bedGrad.addColorStop(0.00, "#edc3b9");
  bedGrad.addColorStop(0.42, "#f6d6cd");
  bedGrad.addColorStop(0.80, "#efc6bb");
  bedGrad.addColorStop(1.00, "#f5ece2");
  ctx.fillStyle = bedGrad;
  ctx.fillRect(cx - hw - 8, topY - 8, geom.nailW + 16, plateLen + geom.nailW * 0.65);

  ctx.fillStyle = "rgba(255, 248, 244, 0.68)";
  ctx.beginPath();
  ctx.ellipse(cx, topY + geom.nailW * 0.14, hw * 0.65, geom.nailW * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();

  // Natural free-edge smile line (Natural mode + Acrylic Cuticles/Tip before bonding)
  if (!isAcrylicMode() || naturalOnly) {
    const freeY = topY + geom.bedLen * 0.79;
    ctx.fillStyle = "rgba(251, 244, 235, 0.78)";
    ctx.beginPath();
    ctx.moveTo(cx - hw - 8, freeY);
    ctx.quadraticCurveTo(cx, freeY + geom.nailW * 0.10, cx + hw + 8, freeY);
    ctx.lineTo(cx + hw + 8, topY + plateLen + geom.nailW * 0.65);
    ctx.lineTo(cx - hw - 8, topY + plateLen + geom.nailW * 0.65);
    ctx.closePath();
    ctx.fill();
  }

  const cCurve = ctx.createLinearGradient(cx - hw, 0, cx + hw, 0);
  cCurve.addColorStop(0.00, "rgba(155, 96, 84, 0.16)");
  cCurve.addColorStop(0.16, "rgba(255, 255, 255, 0.0)");
  cCurve.addColorStop(0.84, "rgba(255, 255, 255, 0.0)");
  cCurve.addColorStop(1.00, "rgba(155, 96, 84, 0.16)");
  ctx.fillStyle = cCurve;
  ctx.fillRect(cx - hw - 4, topY - 4, geom.nailW + 8, plateLen + geom.nailW * 0.6);

  // Bonded translucent plastic tip form (Acrylic mode from Shape/File onward)
  if (isAcrylicMode() && !naturalOnly && geom.extLen > 2) {
    const seamVis = acrylicDone ? 0.14 : 0.72;
    drawPlasticTipSurface(ctx, 0, 0, nailMode, seamVis);
  }

  // Once Acrylic is sculpted & set, drawAcrylicLayer handles the surface texture & Buff reveal
  if (acrylicDone) {
    ctx.restore();
    return;
  }

  // Natural surface oil sheen & ridges (wiped away by Primer on acrylic bed, and by Buff in natural mode)
  if (!nailData.phases.prep.buffDone) {
    const primedAcrylicBed = isAcrylicMode() && nailData.phases.primer.done;

    tempCtx.save();
    tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(tempCtx);

    const oilBand = tempCtx.createLinearGradient(cx - hw * 0.55, topY, cx + hw * 0.25, topY + plateLen);
    oilBand.addColorStop(0.00, "rgba(255, 253, 250, 0.00)");
    oilBand.addColorStop(0.24, "rgba(255, 253, 250, 0.44)");
    oilBand.addColorStop(0.45, "rgba(255, 253, 250, 0.16)");
    oilBand.addColorStop(0.75, "rgba(255, 253, 250, 0.26)");
    oilBand.addColorStop(1.00, "rgba(255, 253, 250, 0.00)");
    tempCtx.fillStyle = oilBand;
    tempCtx.beginPath();
    tempCtx.ellipse(cx - hw * 0.22, topY + plateLen * 0.45, hw * 0.28, plateLen * 0.42, -0.06, 0, Math.PI * 2);
    tempCtx.fill();

    tempCtx.strokeStyle = "rgba(255, 255, 255, 0.42)";
    tempCtx.lineWidth = 3.2;
    tempCtx.beginPath();
    tempCtx.moveTo(cx + hw * 0.26, topY + plateLen * 0.18);
    tempCtx.quadraticCurveTo(cx + hw * 0.36, topY + plateLen * 0.48, cx + hw * 0.22, topY + plateLen * 0.78);
    tempCtx.stroke();

    if (!primedAcrylicBed) {
      tempCtx.save();
      if (isAcrylicMode() && !naturalOnly) {
        tracePrimerZonePath(tempCtx);
        tempCtx.clip();
      }
      tempCtx.lineWidth = 1.05;
      for (let r = -3; r <= 3; r++) {
        const rx = cx + r * (geom.nailW * 0.115);
        tempCtx.strokeStyle = (r % 2 === 0) ? "rgba(176, 124, 112, 0.22)" : "rgba(255, 248, 242, 0.28)";
        tempCtx.beginPath();
        tempCtx.moveTo(rx, topY + geom.nailW * 0.12);
        tempCtx.lineTo(rx, topY + plateLen * 0.92);
        tempCtx.stroke();
      }
      tempCtx.restore();
    }

    if (step === "primer" && app.layerHas.primer) {
      tempCtx.globalCompositeOperation = "destination-out";
      blitPadBox(tempCtx, layers.primerCanvas);
      tempCtx.globalCompositeOperation = "source-over";
    } else if (primedAcrylicBed) {
      tempCtx.globalCompositeOperation = "destination-out";
      tracePrimerZonePath(tempCtx);
      tempCtx.fillStyle = "#ffffff";
      tempCtx.fill();
      tempCtx.globalCompositeOperation = "source-over";
    }

    if (step === "buff") {
      tempCtx.globalCompositeOperation = "destination-out";
      blitPadBox(tempCtx, layers.buffCanvas);
      tempCtx.globalCompositeOperation = "source-over";
    }
    tempCtx.restore();

    blitPadBox(ctx, layers.tempCanvas);

    // Dehydrated primer veil on the exposed natural nail bed
    if (isAcrylicMode() && step === "primer" && app.layerHas.primer) {
      tempCtx.save();
      tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      clearPadBox(tempCtx);
      blitPadBox(tempCtx, layers.primerCanvas);
      tempCtx.globalCompositeOperation = "source-in";
      tempCtx.fillStyle = "rgba(246, 240, 244, 0.34)";
      tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
      if (layers.mattePattern) {
        tempCtx.fillStyle = layers.mattePattern;
        tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
      }
      tempCtx.globalCompositeOperation = "source-over";
      tempCtx.restore();

      blitPadBox(ctx, layers.tempCanvas);
    } else if (primedAcrylicBed && step === "acrylic") {
      ctx.save();
      tracePrimerZonePath(ctx);
      ctx.fillStyle = "rgba(246, 240, 244, 0.24)";
      ctx.fill();
      ctx.restore();
    }

    // Live matte buff reveal during Natural-mode Buff step
    if (step === "buff") {
      tempCtx.save();
      tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      clearPadBox(tempCtx);
      blitPadBox(tempCtx, layers.buffCanvas);
      tempCtx.globalCompositeOperation = "source-in";
      tempCtx.fillStyle = "rgba(250, 245, 241, 0.30)";
      tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

      tempCtx.fillStyle = "rgba(255, 252, 248, 0.38)";
      for (let sp = 0; sp < 28; sp++) {
        const sx = cx - hw * 0.85 + ((sp * 37) % 100) / 100 * (geom.nailW * 0.85);
        const sy = topY + geom.nailW * 0.12 + ((sp * 53) % 100) / 100 * (geom.nailLen * 0.82);
        tempCtx.fillRect(sx, sy, 1.3, 1.3);
      }
      tempCtx.globalCompositeOperation = "source-over";
      tempCtx.restore();

      blitPadBox(ctx, layers.tempCanvas);
    }
  } else {
    ctx.fillStyle = "rgba(250, 245, 241, 0.30)";
    ctx.fillRect(cx - hw - 4, topY - 4, geom.nailW + 8, plateLen + geom.nailW * 0.6);
  }

  ctx.restore();
}

/* Sculpted Acrylic Layer — cohesive wet putty meniscus, crystal Clear Glass & natural frosted haze */
function drawAcrylicLayer() {
  if (!isAcrylicMode()) return;
  const nailData = app.nailData;
  const step = getStep();
  const acrylicDone = nailData.phases.acrylic.done;
  if (step !== "acrylic" && !acrylicDone) return;

  const ctx = dom.ctx;
  const tempCtx = layers.tempCtx;
  const geom = app.geom;
  const dpr = app.dpr;

  ensureAcrylicDomeCache();

  // During live Acrylic sculpting: cap Clear Glass alpha + render wet glossy putty rim
  if (step === "acrylic" && !acrylicDone) {
    if (!app.layerHas.acrylic) return;
    const isClear = (nailData.acrylicPowder === "clear");
    const flooded = nailData.metrics.acrylicFlooded;

    ctx.save();
    ctx.globalAlpha = isClear ? 0.34 : 1.0;
    blitPadBox(ctx, layers.acrylicCanvas);
    ctx.restore();

    // Mask pre-baked 3D dome onto the sculpted acrylic (1 single source-in pass)
    tempCtx.save();
    tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(tempCtx);
    blitPadBox(tempCtx, layers.acrylicCanvas);
    tempCtx.globalCompositeOperation = "source-in";
    blitPadBox(tempCtx, acrylicDomeCanvas);
    if (isClear) {
      tempCtx.fillStyle = "rgba(218, 240, 255, 0.22)";
      tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    }
    tempCtx.globalCompositeOperation = "source-over";
    tempCtx.restore();

    ctx.save();
    ctx.globalAlpha = isClear ? 0.94 : 1.0;
    blitPadBox(ctx, layers.tempCanvas);
    ctx.restore();

    // Wet cohesive putty meniscus rim (crisp liquid-glass on Clear, glossy wet edge on pigmented shades)
    const fxCtx = layers.fxCtx;

    // Top-left bright wet specular edge
    fxCtx.save();
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(fxCtx);
    blitPadBox(fxCtx, layers.acrylicCanvas);
    fxCtx.globalCompositeOperation = "destination-out";
    blitPadBox(fxCtx, layers.acrylicCanvas, 1.6, 1.6);
    fxCtx.globalCompositeOperation = "source-in";
    fxCtx.fillStyle = isClear
      ? "rgba(255, 255, 255, 0.88)"
      : (flooded ? "rgba(255, 255, 255, 0.66)" : "rgba(255, 253, 250, 0.44)");
    fxCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    fxCtx.globalCompositeOperation = "source-over";
    fxCtx.restore();
    blitPadBox(ctx, layers.fxCanvas);

    // Bottom-right subtle thickness shadow so wet putty puddles & skin spills read immediately
    fxCtx.save();
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(fxCtx);
    blitPadBox(fxCtx, layers.acrylicCanvas);
    fxCtx.globalCompositeOperation = "destination-out";
    blitPadBox(fxCtx, layers.acrylicCanvas, -1.5, -1.5);
    fxCtx.globalCompositeOperation = "source-in";
    fxCtx.fillStyle = isClear
      ? "rgba(104, 138, 166, 0.42)"
      : (flooded ? "rgba(116, 62, 54, 0.34)" : "rgba(124, 78, 70, 0.20)");
    fxCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    fxCtx.globalCompositeOperation = "source-over";
    fxCtx.restore();
    blitPadBox(ctx, layers.fxCanvas);
    return;
  }

  // Polymerized Acrylic (Refine, Buff, Coat 1, Coat 2, Top, Oil, Complete)
  const nailMode = getActiveNailMode();
  const powder = getPowderById(nailData.phases.acrylic.powderId || nailData.acrylicPowder);
  const isClear = (powder.id === "clear");
  const rgb = powder.rgb;
  const baseOpacity = isClear ? 0.18 : powder.opacity;

  ctx.save();
  traceNailPath(ctx, nailMode);
  ctx.clip();

  // Polymerized acrylic body (crystal glass for Clear, solid salon cover for pigmented shades)
  ctx.fillStyle = "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + baseOpacity.toFixed(2) + ")";
  ctx.fillRect(geom.padX, geom.padY, geom.padW, geom.padH);

  // Subtle carryover of the user's sculpted strokes
  if (app.layerHas.acrylic) {
    ctx.save();
    ctx.globalAlpha = isClear ? 0.14 : 0.42;
    blitPadBox(ctx, layers.acrylicCanvas);
    ctx.restore();
  }

  // Pre-baked 3D C-curve & apex highlight
  blitPadBox(ctx, acrylicDomeCanvas);

  // Before Buff finishes, freshly filed acrylic shows soft diffused chalky frost (zero stripe artifacts)
  if (!nailData.phases.prep.buffDone) {
    tempCtx.save();
    tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(tempCtx);

    const cx = geom.nailCX;
    const hw = geom.nailW * 0.5;
    const topY = geom.nailTopY;

    const frostGrad = tempCtx.createLinearGradient(cx - hw, topY, cx + hw, topY + geom.nailLen);
    const frostA = isClear ? 0.20 : 0.26;
    frostGrad.addColorStop(0.00, "rgba(252, 248, 245, " + (frostA * 0.88).toFixed(2) + ")");
    frostGrad.addColorStop(0.45, "rgba(255, 252, 250, " + (frostA * 1.12).toFixed(2) + ")");
    frostGrad.addColorStop(1.00, "rgba(248, 243, 240, " + (frostA * 0.90).toFixed(2) + ")");
    tempCtx.fillStyle = frostGrad;
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

    // Subtle uneven chalky filing patches across apex & free edge
    const clouds = [
      { ox: -0.22, oy: 0.28, rx: 0.48, ry: 0.18, a: 0.13 },
      { ox:  0.18, oy: 0.54, rx: 0.52, ry: 0.22, a: 0.14 },
      { ox: -0.10, oy: 0.78, rx: 0.44, ry: 0.17, a: 0.12 }
    ];
    for (let k = 0; k < clouds.length; k++) {
      const cl = clouds[k];
      const gx = cx + cl.ox * hw;
      const gy = topY + cl.oy * geom.nailLen;
      const rad = Math.max(geom.nailW * cl.rx, geom.nailLen * cl.ry);
      const cg = tempCtx.createRadialGradient(gx, gy, rad * 0.10, gx, gy, rad);
      cg.addColorStop(0.0, "rgba(255, 253, 250, " + cl.a.toFixed(2) + ")");
      cg.addColorStop(1.0, "rgba(255, 253, 250, 0)");
      tempCtx.fillStyle = cg;
      tempCtx.beginPath();
      tempCtx.arc(gx, gy, rad, 0, Math.PI * 2);
      tempCtx.fill();
    }

    if (layers.mattePattern) {
      tempCtx.fillStyle = layers.mattePattern;
      tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    }

    if (step === "buff") {
      tempCtx.globalCompositeOperation = "destination-out";
      blitPadBox(tempCtx, layers.buffCanvas);
      tempCtx.globalCompositeOperation = "source-over";
    }
    tempCtx.restore();

    blitPadBox(ctx, layers.tempCanvas);

    // Satin-smooth buff reveal over the acrylic dome during Buff
    if (step === "buff") {
      tempCtx.save();
      tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      clearPadBox(tempCtx);
      blitPadBox(tempCtx, layers.buffCanvas);
      tempCtx.globalCompositeOperation = "source-in";
      tempCtx.fillStyle = isClear ? "rgba(240, 248, 255, 0.12)" : "rgba(255, 252, 249, 0.16)";
      tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
      blitPadBox(tempCtx, acrylicDomeCanvas);
      tempCtx.globalCompositeOperation = "source-over";
      tempCtx.restore();

      ctx.save();
      ctx.globalAlpha = 0.55;
      blitPadBox(ctx, layers.tempCanvas);
      ctx.restore();
    }
  } else {
    // Smooth, buffed satin acrylic finish ready for color or direct Top Coat
    ctx.save();
    ctx.globalAlpha = isClear ? 0.55 : 0.35;
    blitPadBox(ctx, acrylicDomeCanvas);
    ctx.restore();
  }

  ctx.restore();
}

/* Active-zone spotlight, warm bare-spot tint (disappears under putty), target dot & completion glint */
function drawAcrylicZoneOverlay(now) {
  if (getStep() !== "acrylic" || app.acrylic.setAnim.active) return;

  const ctx = dom.ctx;
  const tempCtx = layers.tempCtx;
  const geom = app.geom;
  const dpr = app.dpr;
  const ac = app.acrylic;

  // 1. Soft pearlescent glint when a zone auto-levels and completes
  if (ac.zoneGlint.active) {
    const dt = Math.min(1, (now - ac.zoneGlint.start) / ZONE_GLINT_MS);
    const wave = Math.sin(dt * Math.PI);

    ctx.save();
    clipToAcrylicZone(ctx, ac.zoneGlint.zoneIndex, 2);
    ctx.fillStyle = "rgba(255, 252, 246, " + (wave * 0.48).toFixed(2) + ")";
    ctx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    ctx.restore();

    ctx.save();
    clipToAcrylicZone(ctx, ac.zoneGlint.zoneIndex, 0);
    traceNailPath(ctx, "target");
    ctx.strokeStyle = "rgba(255, 255, 255, " + (wave * 0.92).toFixed(2) + ")";
    ctx.lineWidth = 3.0;
    ctx.stroke();
    ctx.restore();

    if (dt >= 1) ac.zoneGlint.active = false;
  }

  const zones = getAcrylicZones();
  const az = ac.activeZone;
  if (az < 0 || az >= zones.length) return;

  const b = getAcrylicZoneBounds(az);
  const isClear = (app.nailData.acrylicPowder === "clear" || app.activePowder.id === "clear");

  // 2. Soft warm bare-spot tint strictly inside the active zone (clears away under acrylic)
  tempCtx.save();
  tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  clearPadBox(tempCtx);
  clipToAcrylicZone(tempCtx, az, 0);
  tempCtx.fillStyle = isClear ? "rgba(196, 86, 108, 0.16)" : "rgba(196, 94, 110, 0.11)";
  tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
  if (app.layerHas.acrylic) {
    tempCtx.globalCompositeOperation = "destination-out";
    blitPadBox(tempCtx, layers.acrylicCanvas);
    tempCtx.globalCompositeOperation = "source-over";
  }
  tempCtx.restore();

  ctx.save();
  blitPadBox(ctx, layers.tempCanvas);
  ctx.restore();

  // 3. Delicate dashed zone divider lines inside the nail silhouette
  ctx.save();
  traceNailPath(ctx, "target");
  ctx.clip();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "rgba(176, 68, 86, 0.56)";
  ctx.lineWidth = 1.5;
  if (b.y0 > 0.01) {
    ctx.beginPath();
    ctx.moveTo(geom.boxX, b.yTop);
    ctx.lineTo(geom.boxX + geom.boxW, b.yTop);
    ctx.stroke();
  }
  if (b.y1 < 0.99) {
    ctx.beginPath();
    ctx.moveTo(geom.boxX, b.yBot);
    ctx.lineTo(geom.boxX + geom.boxW, b.yBot);
    ctx.stroke();
  }
  ctx.restore();

  // Subtle dashed edge highlight along the active zone's nail outline
  ctx.save();
  ctx.beginPath();
  ctx.rect(geom.boxX - 4, b.yTop, geom.boxW + 8, b.yBot - b.yTop);
  ctx.clip();
  traceNailPath(ctx, "target");
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "rgba(176, 68, 86, 0.44)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // 4. Pulsing target drop dot when awaiting a bead in this zone
  const hasLiveBead = !!(ac.liveBead && ac.liveBead.volume > 0.04);
  if (!hasLiveBead && (ac.beadSize > 0.05 || ac.zoneCoverage < 0.30)) {
    const drop = getAcrylicZoneDropPoint(az);
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.007);
    const beadLoaded = ac.beadSize > 0.05;
    ctx.save();
    ctx.beginPath();
    ctx.arc(drop.x, drop.y, (beadLoaded ? 12 : 9) + pulse * 4, 0, Math.PI * 2);
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = "rgba(184, 66, 85, " + ((beadLoaded ? 0.68 : 0.36) + pulse * 0.25).toFixed(2) + ")";
    ctx.lineWidth = beadLoaded ? 1.9 : 1.3;
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(drop.x, drop.y, beadLoaded ? 4.0 : 2.8, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(184, 66, 85, " + (beadLoaded ? "0.72" : "0.42") + ")";
    ctx.fill();
    ctx.restore();
  }
}

/* Anchored live 3D acrylic bead that visibly melts completely flat as you glide it across the zone */
function drawLiveAcrylicBead(now) {
  if (getStep() !== "acrylic") return;
  const bead = app.acrylic.liveBead;
  if (!bead) return;

  // Map volume [0.18..1.0] -> visual mound height [0..1] so spread putty merges completely flat
  const moundVis = Math.max(0, Math.min(1, (bead.volume - 0.18) / 0.82));
  if (moundVis <= 0.03) return;

  const ctx = dom.ctx;
  const powder = getPowderById(bead.powderId);
  const rgb = powder.rgb;
  const isClear = (powder.id === "clear");
  const settle = Math.min(1, (now - bead.placedAt) / 220);
  const rx = bead.r * (0.94 + settle * 0.10);
  const ry = bead.r * (0.95 + settle * 0.07);
  const baseA = isClear ? 0.38 : 0.88;
  const alpha = Math.min(0.95, baseA * (0.35 + moundVis * 0.65)) * moundVis;

  ctx.save();
  // Soft warm shadow underneath (fades out as the mound flattens into the nail)
  ctx.fillStyle = "rgba(116, 78, 66, " + ((isClear ? 0.10 : 0.16) * moundVis).toFixed(2) + ")";
  ctx.beginPath();
  ctx.ellipse(bead.x + 1.3, bead.y + 2.0, rx * 1.00, ry * 0.92, 0, 0, Math.PI * 2);
  ctx.fill();

  // Plump self-leveling 3D putty mound with cohesive glossy rim
  const g = ctx.createRadialGradient(
    bead.x - rx * 0.24, bead.y - ry * 0.24, rx * 0.08,
    bead.x, bead.y, Math.max(rx, ry)
  );
  if (isClear) {
    g.addColorStop(0.00, "rgba(255, 255, 255, " + (0.64 * moundVis).toFixed(2) + ")");
    g.addColorStop(0.45, "rgba(226, 242, 252, " + alpha.toFixed(2) + ")");
    g.addColorStop(0.84, "rgba(202, 224, 238, " + (alpha * 0.72).toFixed(2) + ")");
    g.addColorStop(1.00, "rgba(226, 242, 252, 0)");
  } else {
    g.addColorStop(0.00, "rgba(255, 253, 252, " + Math.min(0.96, alpha + 0.08 * moundVis).toFixed(2) + ")");
    g.addColorStop(0.50, "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + alpha.toFixed(2) + ")");
    g.addColorStop(0.86, "rgba(" + Math.max(0, rgb[0] - 20) + "," + Math.max(0, rgb[1] - 18) + "," + Math.max(0, rgb[2] - 16) + "," + (alpha * 0.80).toFixed(2) + ")");
    g.addColorStop(1.00, "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + ",0)");
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(bead.x, bead.y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  // Curved wet monomer specular glint
  ctx.fillStyle = "rgba(255, 255, 255, " + ((isClear ? 0.86 : 0.72) * moundVis).toFixed(2) + ")";
  ctx.beginPath();
  ctx.ellipse(bead.x - rx * 0.26, bead.y - ry * 0.28, rx * 0.28, ry * 0.15, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/* Warm air-set polymerization shimmer (no UV lamp) when Set Acrylic is tapped */
function drawAcrylicSetAnim(now) {
  const anim = app.acrylic.setAnim;
  if (!anim.active) return;

  const ctx = dom.ctx;
  const geom = app.geom;
  const dt = Math.min(1, (now - anim.start) / ACRYLIC_SET_MS);
  const powder = getPowderById(app.nailData.acrylicPowder);
  const isClear = (powder.id === "clear");
  const rgb = powder.rgb;

  ctx.save();
  traceNailPath(ctx, "target");
  ctx.clip();

  const fillA = isClear ? (dt * 0.14) : (dt * powder.opacity * 0.55);
  ctx.fillStyle = "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + fillA.toFixed(2) + ")";
  ctx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

  // Warm pearlescent champagne shimmer sweeping cuticle → tip
  const sweepY = geom.nailTopY - 24 + dt * (geom.nailLen + 56);
  const shim = ctx.createLinearGradient(0, sweepY - 34, 0, sweepY + 34);
  shim.addColorStop(0.0, "rgba(255, 246, 234, 0)");
  shim.addColorStop(0.5, "rgba(255, 248, 236, 0.72)");
  shim.addColorStop(1.0, "rgba(255, 246, 234, 0)");
  ctx.fillStyle = shim;
  ctx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
  ctx.restore();

  if (dt >= 1) hooks.completeAcrylicSet();
}

/* Bottom-corner tactile Monomer Dappen Dish (left) & 1-Tap Acrylic Powder Jar (right) with spotlight dimming */
function drawAcrylicPots(now) {
  if (getStep() !== "acrylic" || app.acrylic.setAnim.active) return;

  const ctx = dom.ctx;
  const mon = app.pots.monomer;
  const pow = app.pots.powder;
  const ac = app.acrylic;
  const activePow = app.activePowder;
  const allZonesDone = ac.activeZone >= ac.zoneCount && app.nailData.metrics.acrylic >= 0.90;
  const hasLiveBead = !!(ac.liveBead && ac.liveBead.volume > 0.04);
  const needsCleanMonomer = allZonesDone && app.nailData.metrics.acrylicFlooded && ac.monomerLevel < 0.10;
  const needsMonomer = needsCleanMonomer || (!allZonesDone && !hasLiveBead && ac.beadSize <= 0.05 && ac.monomerLevel < MONOMER_DIP_MIN);
  const needsBead = !allZonesDone && !hasLiveBead && ac.beadSize <= 0.05 && ac.monomerLevel >= MONOMER_DIP_MIN;

  const monAlpha = needsMonomer ? 1.0 : (ac.potAnim.active && ac.potAnim.pot === "monomer" ? 1.0 : 0.48);
  const powAlpha = needsBead ? 1.0 : (ac.potAnim.active && ac.potAnim.pot === "powder" ? 1.0 : 0.46);
  const pulse = 0.5 + 0.5 * Math.sin(now * 0.007);

  // --- 1. Faceted Violet Glass Monomer Dappen Dish (Bottom-Left) ---
  ctx.save();
  ctx.globalAlpha = monAlpha;
  ctx.translate(mon.x, mon.y);

  if (needsMonomer) {
    ctx.beginPath();
    ctx.arc(0, 0, mon.r + 5 + pulse * 3, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(184, 66, 85, " + (0.28 + pulse * 0.34).toFixed(2) + ")";
    ctx.lineWidth = 2.0;
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(74, 54, 48, 0.16)";
  ctx.beginPath();
  ctx.ellipse(2.5, 4.5, mon.r * 1.04, mon.r * 0.96, 0, 0, Math.PI * 2);
  ctx.fill();

  const sides = 8;
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
    const vx = Math.cos(a) * mon.r;
    const vy = Math.sin(a) * mon.r;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
  const glassGrad = ctx.createLinearGradient(-mon.r, -mon.r, mon.r, mon.r);
  glassGrad.addColorStop(0.00, "rgba(250, 245, 255, 0.94)");
  glassGrad.addColorStop(0.45, "rgba(222, 212, 242, 0.88)");
  glassGrad.addColorStop(1.00, "rgba(178, 162, 206, 0.90)");
  ctx.fillStyle = glassGrad;
  ctx.fill();
  ctx.strokeStyle = needsMonomer
    ? "rgba(184, 66, 85, " + (0.64 + 0.30 * pulse).toFixed(2) + ")"
    : "rgba(132, 114, 164, 0.62)";
  ctx.lineWidth = needsMonomer ? 2.2 : 1.3;
  ctx.stroke();

  const wellR = mon.r * 0.72;
  const liqGrad = ctx.createRadialGradient(-wellR * 0.25, -wellR * 0.25, 2, 0, 0, wellR);
  liqGrad.addColorStop(0.00, "rgba(218, 204, 252, 0.90)");
  liqGrad.addColorStop(0.62, "rgba(166, 144, 224, 0.84)");
  liqGrad.addColorStop(1.00, "rgba(126, 102, 188, 0.90)");
  ctx.fillStyle = liqGrad;
  ctx.beginPath();
  ctx.arc(0, 0, wellR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.78)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 0, wellR * 0.76, -Math.PI * 0.82, -Math.PI * 0.22);
  ctx.stroke();

  if (ac.potAnim.active && ac.potAnim.pot === "monomer") {
    const dt = Math.min(1, (now - ac.potAnim.start) / POT_DIP_MS);
    ctx.strokeStyle = "rgba(255, 255, 255, " + ((1 - dt) * 0.88).toFixed(2) + ")";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, wellR * (0.24 + dt * 0.72), 0, Math.PI * 2);
    ctx.stroke();
    if (dt >= 1) ac.potAnim.active = false;
  }

  ctx.font = "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = needsMonomer ? "#b84255" : "#5a4640";
  ctx.fillText("Monomer", 0, mon.r + 5);
  ctx.restore();

  // --- 2. Open Acrylic Powder Jar (Bottom-Right) ---
  ctx.save();
  ctx.globalAlpha = powAlpha;
  ctx.translate(pow.x, pow.y);

  if (needsBead) {
    ctx.beginPath();
    ctx.arc(0, 0, pow.r + 5 + pulse * 3, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(184, 66, 85, " + (0.28 + pulse * 0.34).toFixed(2) + ")";
    ctx.lineWidth = 2.0;
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(74, 54, 48, 0.16)";
  ctx.beginPath();
  ctx.ellipse(2.5, 4.5, pow.r * 1.04, pow.r * 0.96, 0, 0, Math.PI * 2);
  ctx.fill();

  const jarGrad = ctx.createLinearGradient(-pow.r, -pow.r, pow.r, pow.r);
  jarGrad.addColorStop(0.00, "#FFFDFB");
  jarGrad.addColorStop(0.55, "#ECE1D8");
  jarGrad.addColorStop(1.00, "#CDBAB0");
  ctx.fillStyle = jarGrad;
  ctx.beginPath();
  ctx.arc(0, 0, pow.r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = needsBead
    ? "rgba(184, 66, 85, " + (0.64 + 0.30 * pulse).toFixed(2) + ")"
    : "rgba(148, 124, 114, 0.56)";
  ctx.lineWidth = needsBead ? 2.2 : 1.3;
  ctx.stroke();

  const pWellR = pow.r * 0.77;
  const pGrad = ctx.createRadialGradient(-pWellR * 0.22, -pWellR * 0.24, 2, 0, 0, pWellR);
  pGrad.addColorStop(0.00, "#FFFFFF");
  pGrad.addColorStop(0.45, activePow.powderHex);
  pGrad.addColorStop(1.00, activePow.hex);
  ctx.fillStyle = pGrad;
  ctx.beginPath();
  ctx.arc(0, 0, pWellR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(148, 118, 108, 0.16)";
  for (let d = 0; d < 10; d++) {
    const a = d * 1.9;
    const rr = pWellR * (0.25 + ((d * 17) % 10) * 0.06);
    ctx.fillRect(Math.cos(a) * rr, Math.sin(a) * rr, 1.3, 1.3);
  }

  if (ac.potAnim.active && ac.potAnim.pot === "powder") {
    const dt = Math.min(1, (now - ac.potAnim.start) / POT_DIP_MS);
    ctx.strokeStyle = "rgba(255, 255, 255, " + ((1 - dt) * 0.85).toFixed(2) + ")";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, pWellR * (0.22 + dt * 0.68), 0, Math.PI * 2);
    ctx.stroke();
    if (dt >= 1) ac.potAnim.active = false;
  }

  const shortNames = { clear: "Clear", cover_pink: "Pink", soft_nude: "Nude", milky_white: "Milky" };
  ctx.font = "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = needsBead ? "#b84255" : "#5a4640";
  ctx.fillText(shortNames[activePow.id] || "Powder", 0, pow.r + 5);
  ctx.restore();

  // --- 3. Snappy Animated Kolinsky Dip Feedback in the Tapped Pot ---
  if (ac.potAnim.active && ac.potAnim.pot === "powder") {
    const dt = Math.min(1, (now - ac.potAnim.start) / POT_DIP_MS);
    const dipY = Math.sin(dt * Math.PI) * 7;
    const growingBead = Math.max(0.28, ac.beadSize * Math.min(1, dt * 1.4));
    ctx.save();
    ctx.translate(pow.x - 1, pow.y - 4 + dipY);
    ctx.rotate(0.26);
    drawKolinskyBrushSilhouette(ctx, 72, ac.monomerLevel, growingBead, ac.beadPowderId, 0.25, 0, null);
    ctx.restore();
  } else if (ac.potAnim.active && ac.potAnim.pot === "monomer") {
    const dt = Math.min(1, (now - ac.potAnim.start) / POT_DIP_MS);
    const dipY = Math.sin(dt * Math.PI) * 8;
    ctx.save();
    ctx.translate(mon.x + 2, mon.y - 4 + dipY);
    ctx.rotate(-0.26);
    drawKolinskyBrushSilhouette(ctx, 72, 1.0, 0, activePow.id, 0.20, 0, null);
    ctx.restore();
  }
}

/* Acrylic Step 2 — Clearing dry-zone tint, seamless liquid nail glue with glossy meniscus & draggable tip */
function drawGlueAndTipStep(now) {
  if (!isAcrylicMode() || getStep() !== "tip") return;
  const ctx = dom.ctx;
  const tempCtx = layers.tempCtx;
  const fxCtx = layers.fxCtx;
  const geom = app.geom;
  const dpr = app.dpr;
  const nailData = app.nailData;
  const tipPhase = nailData.phases.tip;
  const tip = nailData.tip;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const well = getTipWellMetrics();

  // 1. Soft dry-spot tint inside the glue zone that disappears wherever glue lands
  if (!tipPhase.placed && (!tipPhase.glueDone || app.activeTool === "glue")) {
    tempCtx.save();
    tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(tempCtx);
    traceGlueZonePath(tempCtx);
    tempCtx.clip();
    tempCtx.fillStyle = tipPhase.glueDone
      ? "rgba(62, 148, 80, 0.10)"
      : "rgba(196, 86, 108, 0.15)";
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    if (app.layerHas.glue) {
      tempCtx.globalCompositeOperation = "destination-out";
      blitPadBox(tempCtx, layers.glueCanvas);
      tempCtx.globalCompositeOperation = "source-over";
    }
    tempCtx.restore();

    ctx.save();
    blitPadBox(ctx, layers.tempCanvas);
    traceGlueZonePath(ctx);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = tipPhase.glueDone
      ? "rgba(62, 148, 80, 0.72)"
      : "rgba(176, 68, 86, 0.62)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  // 2. Seamless glossy liquid glue puddle + crisp wet meniscus rim (zero circle rings)
  if (app.layerHas.glue) {
    tempCtx.save();
    tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(tempCtx);
    blitPadBox(tempCtx, layers.glueCanvas);
    tempCtx.globalCompositeOperation = "source-in";

    const glueGrad = tempCtx.createLinearGradient(cx - hw, well.sideY, cx + hw, geom.nailTopY + geom.bedLen);
    glueGrad.addColorStop(0.00, "rgba(218, 242, 255, 0.34)");
    glueGrad.addColorStop(0.32, "rgba(255, 255, 255, 0.62)");
    glueGrad.addColorStop(0.62, "rgba(214, 240, 255, 0.32)");
    glueGrad.addColorStop(1.00, "rgba(255, 255, 255, 0.54)");
    tempCtx.fillStyle = glueGrad;
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

    // Soft studio reflection streak across the wet glue surface
    tempCtx.fillStyle = "rgba(255, 255, 255, 0.72)";
    tempCtx.beginPath();
    tempCtx.ellipse(
      cx - hw * 0.22,
      geom.nailTopY + geom.bedLen * 0.86,
      hw * 0.34,
      geom.nailW * 0.052,
      -0.08,
      0,
      Math.PI * 2
    );
    tempCtx.fill();

    tempCtx.globalCompositeOperation = "source-over";
    tempCtx.restore();

    ctx.save();
    traceNaturalPlatePath(ctx);
    ctx.clip();
    blitPadBox(ctx, layers.tempCanvas);

    // Top-left bright liquid meniscus rim
    fxCtx.save();
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(fxCtx);
    blitPadBox(fxCtx, layers.glueCanvas);
    fxCtx.globalCompositeOperation = "destination-out";
    blitPadBox(fxCtx, layers.glueCanvas, 1.5, 1.5);
    fxCtx.globalCompositeOperation = "source-in";
    fxCtx.fillStyle = "rgba(255, 255, 255, 0.88)";
    fxCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    fxCtx.globalCompositeOperation = "source-over";
    fxCtx.restore();
    blitPadBox(ctx, layers.fxCanvas);

    // Bottom-right subtle depth edge so the glue spread boundary is unmistakable
    fxCtx.save();
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(fxCtx);
    blitPadBox(fxCtx, layers.glueCanvas);
    fxCtx.globalCompositeOperation = "destination-out";
    blitPadBox(fxCtx, layers.glueCanvas, -1.4, -1.4);
    fxCtx.globalCompositeOperation = "source-in";
    fxCtx.fillStyle = "rgba(108, 140, 168, 0.38)";
    fxCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    fxCtx.globalCompositeOperation = "source-over";
    fxCtx.restore();
    blitPadBox(ctx, layers.fxCanvas);
    ctx.restore();
  }

  if (tipPhase.glueDone && !tipPhase.cured && !app.flashCure.active) {
    const pulse = 0.55 + 0.45 * Math.sin(now * 0.007);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - hw, well.sideY);
    ctx.quadraticCurveTo(cx, well.ctrlY, cx + hw, well.sideY);
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = tip.snapped
      ? "rgba(62, 148, 80, 0.92)"
      : "rgba(176, 68, 86, " + (0.58 + pulse * 0.30).toFixed(2) + ")";
    ctx.lineWidth = tip.snapped ? 2.4 : 1.9;
    ctx.stroke();
    ctx.restore();
  }

  if (tipPhase.glueDone) {
    const ox = tip.offsetX;
    const oy = tip.offsetY;
    const lift = Math.min(1, Math.hypot(ox, oy) / 72);

    ctx.save();
    ctx.translate(6 + lift * 6, 9 + lift * 9);
    traceTipFormPath(ctx, ox, oy, "live");
    ctx.fillStyle = "rgba(92, 66, 52, " + (0.14 - lift * 0.04).toFixed(2) + ")";
    ctx.fill();
    ctx.restore();

    drawPlasticTipSurface(ctx, ox, oy, "live", 0.85);

    if (tip.snapped && !tipPhase.cured && !app.flashCure.active) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx - hw + 2, well.sideY);
      ctx.quadraticCurveTo(cx, well.ctrlY, cx + hw - 2, well.sideY);
      ctx.strokeStyle = "rgba(86, 178, 106, 0.72)";
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }
  }

  if (app.flashCure.active) {
    const dt = Math.min(1, (now - app.flashCure.start) / FLASH_CURE_MS);

    ctx.save();
    traceTipFormPath(ctx, 0, 0, "live");
    ctx.clip();

    const sweepY = well.sideY - 26 + dt * (geom.nailLen * 0.75 + 64);
    const uvGrad = ctx.createLinearGradient(0, sweepY - 34, 0, sweepY + 34);
    uvGrad.addColorStop(0.0, "rgba(128, 152, 255, 0)");
    uvGrad.addColorStop(0.5, "rgba(154, 168, 255, 0.72)");
    uvGrad.addColorStop(1.0, "rgba(128, 152, 255, 0)");
    ctx.fillStyle = uvGrad;
    ctx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - hw, well.sideY);
    ctx.quadraticCurveTo(cx, well.ctrlY, cx + hw, well.sideY);
    ctx.strokeStyle = "rgba(216, 228, 255, " + (Math.sin(dt * Math.PI) * 0.95).toFixed(2) + ")";
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.restore();

    if (dt >= 1) hooks.completeFlashCure();
  }
}

/* Bond Primer target zone outline on the exposed natural bed */
function drawPrimerGuide() {
  if (!isAcrylicMode() || getStep() !== "primer") return;
  const ctx = dom.ctx;
  const ready = app.nailData.metrics.primer >= 0.85;

  ctx.save();
  tracePrimerZonePath(ctx);
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = ready ? "rgba(62, 148, 80, 0.72)" : "rgba(156, 118, 168, 0.62)";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
}

function drawOvergrownCuticle(now) {
  const nailData = app.nailData;
  if (nailData.phases.prep.cuticlesDone) return;

  let segs = nailData.cuticleSegs;
  if (app.cuticleAnim.active) {
    const t = Math.min(1, (now - app.cuticleAnim.start) / CUTICLE_ANIM_MS);
    segs = [];
    for (let s = 0; s < CUTICLE_SEGS; s++) segs.push(app.cuticleAnim.snap[s] * (1 - t));
    if (t >= 1) { hooks.completeCuticles(); return; }
  }

  const ctx = dom.ctx;
  const geom = app.geom;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const topY = geom.nailTopY;
  const archH = geom.nailW * 0.22;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - hw, topY + archH);
  ctx.bezierCurveTo(cx - hw, topY - archH * 0.18, cx + hw, topY - archH * 0.18, cx + hw, topY + archH);

  for (let i = CUTICLE_SEGS - 1; i >= 0; i--) {
    const u = i / (CUTICLE_SEGS - 1);
    const x = (cx - hw) + u * geom.nailW;
    const baseY = topY + archH * (1 - Math.sin(u * Math.PI));
    const y = baseY + segs[i] * geom.nailW * 0.26;
    ctx.lineTo(x, y);
  }
  ctx.closePath();

  ctx.fillStyle = "rgba(244, 224, 212, 0.86)";
  ctx.fill();
  ctx.strokeStyle = "rgba(194, 150, 134, 0.50)";
  ctx.lineWidth = 1.1;
  ctx.stroke();

  if (nailData.metrics.cuticles >= 0.92 || app.cuticleAnim.active) {
    const pulse = 0.45 + 0.45 * Math.sin(now * 0.008);
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.90, topY + archH * 0.85);
    ctx.bezierCurveTo(cx - hw * 0.80, topY - archH * 0.10, cx + hw * 0.80, topY - archH * 0.10, cx + hw * 0.90, topY + archH * 0.85);
    ctx.strokeStyle = "rgba(255, 255, 255, " + (pulse * 0.88).toFixed(2) + ")";
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }
  ctx.restore();
}

function drawFilingGuide(now) {
  const step = getStep();
  if (step !== "file" && step !== "refine") return;
  const ctx = dom.ctx;
  const nailData = app.nailData;
  const prog = (step === "refine") ? nailData.metrics.refine : nailData.metrics.file;

  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < EDGE_POINTS; i++) {
    const t = i / (EDGE_POINTS - 1);
    const pt = getTargetTipPoint(t, nailData.shape);
    if (i === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  }
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = prog >= 0.93 ? "rgba(62, 148, 80, 0.88)" : "rgba(176, 68, 86, 0.80)";
  ctx.lineWidth = 2.0;
  ctx.stroke();

  if (app.fileGlint.active) {
    const dt = Math.min(1, (now - app.fileGlint.start) / 650);
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(255, 255, 255, " + ((1 - dt) * 0.92).toFixed(2) + ")";
    ctx.lineWidth = 3.5;
    ctx.stroke();
    if (dt >= 1) app.fileGlint.active = false;
  }
  ctx.restore();
}

function drawBuffDustBreeze(now) {
  if (!app.buffAnim.active) return;
  const ctx = dom.ctx;
  const geom = app.geom;
  const dt = Math.min(1, (now - app.buffAnim.start) / BUFF_ANIM_MS);

  if (dt < 0.82 && Math.random() < 0.78) {
    const gx = geom.nailCX - geom.nailW * 0.50 + dt * geom.nailW * 0.95;
    const gy = geom.nailTopY + Math.random() * geom.nailLen;
    spawnDust(
      gx,
      gy,
      3.0 + Math.random() * 2.4,
      (Math.random() - 0.5) * 0.8,
      1.3 + Math.random() * 1.8,
      isAcrylicMode() ? "white" : "lilac"
    );
  }

  ctx.save();
  traceNailPath(ctx, "target");
  ctx.clip();
  const bx = geom.nailCX - geom.nailW * 0.65 + dt * (geom.nailW * 1.3);
  const breeze = ctx.createLinearGradient(bx - 28, geom.nailTopY, bx + 28, geom.nailTopY);
  breeze.addColorStop(0.0, "rgba(255, 252, 250, 0)");
  breeze.addColorStop(0.5, "rgba(255, 252, 250, 0.42)");
  breeze.addColorStop(1.0, "rgba(255, 252, 250, 0)");
  ctx.fillStyle = breeze;
  ctx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
  ctx.restore();

  if (dt >= 1) hooks.completeBuff();
}

/* =========================================================================
   2. TOP COAT SHEEN OVERLAYS (BOUNDING-BOX SCOPED)
   ========================================================================= */
function renderShinyFinish(maskCanvasRef, isWet, alphaScale) {
  if (!maskCanvasRef || alphaScale <= 0.01) return;
  const ctx = dom.ctx;
  const tempCtx = layers.tempCtx;
  const fxCtx = layers.fxCtx;
  const geom = app.geom;
  const dpr = app.dpr;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const topY = geom.nailTopY;

  tempCtx.save();
  tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  clearPadBox(tempCtx);
  blitPadBox(tempCtx, maskCanvasRef);
  tempCtx.globalCompositeOperation = "source-in";

  const domeEdge = tempCtx.createLinearGradient(cx - hw, 0, cx + hw, 0);
  domeEdge.addColorStop(0.00, "rgba(24, 12, 14, 0.28)");
  domeEdge.addColorStop(0.16, "rgba(24, 12, 14, 0.00)");
  domeEdge.addColorStop(0.50, "rgba(255, 255, 255, 0.16)");
  domeEdge.addColorStop(0.84, "rgba(24, 12, 14, 0.00)");
  domeEdge.addColorStop(1.00, "rgba(24, 12, 14, 0.28)");
  tempCtx.fillStyle = domeEdge;
  tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

  const diagGlare = tempCtx.createLinearGradient(cx - hw * 0.9, topY, cx + hw * 0.9, topY + geom.nailLen);
  diagGlare.addColorStop(0.00, "rgba(255, 255, 255, 0.04)");
  diagGlare.addColorStop(0.32, "rgba(255, 255, 255, 0.22)");
  diagGlare.addColorStop(0.55, "rgba(255, 255, 255, 0.06)");
  diagGlare.addColorStop(0.82, "rgba(255, 255, 255, 0.18)");
  diagGlare.addColorStop(1.00, "rgba(255, 255, 255, 0.02)");
  tempCtx.fillStyle = diagGlare;
  tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

  if (isWet) {
    tempCtx.fillStyle = "rgba(210, 238, 255, 0.22)";
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
  }

  const softbox = tempCtx.createLinearGradient(cx - hw * 0.42, topY, cx - hw * 0.08, topY + geom.nailLen);
  softbox.addColorStop(0.00, "rgba(255, 255, 255, 0.18)");
  softbox.addColorStop(0.20, "rgba(255, 255, 255, 0.96)");
  softbox.addColorStop(0.56, "rgba(255, 255, 255, 0.46)");
  softbox.addColorStop(1.00, "rgba(255, 255, 255, 0.10)");
  tempCtx.fillStyle = softbox;
  tempCtx.beginPath();
  tempCtx.ellipse(cx - hw * 0.26, topY + geom.nailLen * 0.44, hw * 0.15, geom.nailLen * 0.41, -0.055, 0, Math.PI * 2);
  tempCtx.fill();

  tempCtx.fillStyle = "rgba(255, 255, 255, 1.0)";
  tempCtx.beginPath();
  tempCtx.ellipse(cx - hw * 0.27, topY + geom.nailLen * 0.23, hw * 0.06, geom.nailLen * 0.14, -0.055, 0, Math.PI * 2);
  tempCtx.fill();

  tempCtx.fillStyle = "rgba(255, 255, 255, 0.64)";
  tempCtx.beginPath();
  tempCtx.ellipse(cx + hw * 0.28, topY + geom.nailLen * 0.46, hw * 0.055, geom.nailLen * 0.36, 0.05, 0, Math.PI * 2);
  tempCtx.fill();

  tempCtx.strokeStyle = "rgba(255, 255, 255, 0.48)";
  tempCtx.lineWidth = 2.6;
  tempCtx.beginPath();
  tempCtx.moveTo(cx - hw * 0.56, topY + geom.nailLen * 0.87);
  tempCtx.quadraticCurveTo(cx, topY + geom.nailLen * 0.94, cx + hw * 0.56, topY + geom.nailLen * 0.87);
  tempCtx.stroke();

  tempCtx.globalCompositeOperation = "source-over";
  tempCtx.restore();

  ctx.save();
  traceNailPath(ctx, "target");
  ctx.clip();
  ctx.globalAlpha = alphaScale;
  blitPadBox(ctx, layers.tempCanvas);

  if (isWet) {
    fxCtx.save();
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(fxCtx);
    blitPadBox(fxCtx, maskCanvasRef);
    fxCtx.globalCompositeOperation = "destination-out";
    blitPadBox(fxCtx, maskCanvasRef, 1.5, 1.5);
    fxCtx.globalCompositeOperation = "source-in";
    fxCtx.fillStyle = "rgba(255, 255, 255, 0.72)";
    fxCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    fxCtx.globalCompositeOperation = "source-over";
    fxCtx.restore();

    blitPadBox(ctx, layers.fxCanvas);
  }
  ctx.restore();
}

function renderMatteFinish(maskCanvasRef, isWet, alphaScale) {
  if (!maskCanvasRef || alphaScale <= 0.01) return;
  const ctx = dom.ctx;
  const tempCtx = layers.tempCtx;
  const geom = app.geom;
  const dpr = app.dpr;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const topY = geom.nailTopY;

  tempCtx.save();
  tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  clearPadBox(tempCtx);
  blitPadBox(tempCtx, maskCanvasRef);
  tempCtx.globalCompositeOperation = "source-in";

  tempCtx.fillStyle = isWet ? "rgba(246, 240, 236, 0.34)" : "rgba(246, 240, 236, 0.28)";
  tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

  const lambert = tempCtx.createLinearGradient(cx - hw, 0, cx + hw, 0);
  lambert.addColorStop(0.00, "rgba(58, 40, 34, 0.28)");
  lambert.addColorStop(0.22, "rgba(84, 64, 58, 0.09)");
  lambert.addColorStop(0.50, "rgba(255, 251, 248, 0.18)");
  lambert.addColorStop(0.78, "rgba(84, 64, 58, 0.09)");
  lambert.addColorStop(1.00, "rgba(58, 40, 34, 0.28)");
  tempCtx.fillStyle = lambert;
  tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

  const cutDepth = tempCtx.createLinearGradient(0, topY, 0, topY + geom.nailLen * 0.55);
  cutDepth.addColorStop(0.00, "rgba(68, 48, 42, 0.12)");
  cutDepth.addColorStop(1.00, "rgba(68, 48, 42, 0.00)");
  tempCtx.fillStyle = cutDepth;
  tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

  if (layers.mattePattern) {
    tempCtx.fillStyle = layers.mattePattern;
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
  }

  tempCtx.globalCompositeOperation = "source-over";
  tempCtx.restore();

  ctx.save();
  traceNailPath(ctx, "target");
  ctx.clip();
  ctx.globalAlpha = alphaScale;
  blitPadBox(ctx, layers.tempCanvas);
  ctx.restore();
}

function renderTopCoatSkinFlood(maskCanvasRef, isMatte, alphaScale) {
  if (!maskCanvasRef || alphaScale <= 0.01) return;
  const ctx = dom.ctx;
  const tempCtx = layers.tempCtx;
  const fxCtx = layers.fxCtx;
  const geom = app.geom;
  const dpr = app.dpr;

  fxCtx.save();
  fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  clearPadBox(fxCtx);
  blitPadBox(fxCtx, maskCanvasRef);
  fxCtx.globalCompositeOperation = "destination-out";
  traceNailPath(fxCtx, "target");
  fxCtx.fillStyle = "#ffffff";
  fxCtx.fill();
  fxCtx.globalCompositeOperation = "source-over";
  fxCtx.restore();

  tempCtx.save();
  tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  clearPadBox(tempCtx);
  blitPadBox(tempCtx, layers.fxCanvas);
  tempCtx.globalCompositeOperation = "source-in";

  if (!isMatte) {
    tempCtx.fillStyle = "rgba(138, 76, 62, 0.26)";
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

    tempCtx.fillStyle = "rgba(222, 246, 255, 0.50)";
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

    const sheen = tempCtx.createLinearGradient(geom.boxX, geom.boxY, geom.boxX + geom.boxW, geom.boxY + geom.boxH);
    sheen.addColorStop(0.00, "rgba(255, 255, 255, 0.14)");
    sheen.addColorStop(0.24, "rgba(255, 255, 255, 0.62)");
    sheen.addColorStop(0.42, "rgba(255, 255, 255, 0.12)");
    sheen.addColorStop(0.68, "rgba(255, 255, 255, 0.62)");
    sheen.addColorStop(1.00, "rgba(255, 255, 255, 0.14)");
    tempCtx.fillStyle = sheen;
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
  } else {
    tempCtx.fillStyle = "rgba(255, 252, 249, 0.66)";
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

    tempCtx.fillStyle = "rgba(150, 138, 132, 0.22)";
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

    if (layers.mattePattern) {
      tempCtx.fillStyle = layers.mattePattern;
      tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    }
  }

  tempCtx.globalCompositeOperation = "source-over";
  tempCtx.restore();

  ctx.save();
  ctx.globalAlpha = alphaScale;
  blitPadBox(ctx, layers.tempCanvas);

  const cleanBoost = (app.activeTool === "clean") ? 0.06 : 0;
  const whiteRimAlpha = Math.min(1.0, (isMatte ? 0.76 : 0.94) + cleanBoost);

  tempCtx.save();
  tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  clearPadBox(tempCtx);
  blitPadBox(tempCtx, layers.fxCanvas);
  tempCtx.globalCompositeOperation = "destination-out";
  blitPadBox(tempCtx, layers.fxCanvas, 1.6, 1.6);
  tempCtx.globalCompositeOperation = "source-in";
  tempCtx.fillStyle = "rgba(255, 255, 255, " + whiteRimAlpha.toFixed(2) + ")";
  tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
  tempCtx.globalCompositeOperation = "source-over";
  tempCtx.restore();
  blitPadBox(ctx, layers.tempCanvas);

  tempCtx.save();
  tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  clearPadBox(tempCtx);
  blitPadBox(tempCtx, layers.fxCanvas);
  tempCtx.globalCompositeOperation = "destination-out";
  blitPadBox(tempCtx, layers.fxCanvas, -1.6, -1.6);
  tempCtx.globalCompositeOperation = "source-in";
  tempCtx.fillStyle = isMatte ? "rgba(102, 82, 74, 0.44)" : "rgba(88, 44, 34, 0.48)";
  tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
  tempCtx.globalCompositeOperation = "source-over";
  tempCtx.restore();
  blitPadBox(ctx, layers.tempCanvas);

  ctx.restore();
}

/* =========================================================================
   3. CUTICLE OIL SKIN GLOW & 3D GOLDEN BEADS
   ========================================================================= */
function drawCuticleOil() {
  const step = getStep();
  const nailData = app.nailData;
  if (step !== "oil" && !nailData.phases.oil.done) return;

  const ctx = dom.ctx;
  const tempCtx = layers.tempCtx;
  const geom = app.geom;
  const dpr = app.dpr;

  if (app.layerHas.oil) {
    tempCtx.save();
    tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(tempCtx);
    blitPadBox(tempCtx, layers.oilCanvas);

    tempCtx.globalCompositeOperation = "destination-in";
    traceFingerPath(tempCtx);
    tempCtx.fillStyle = "#ffffff";
    tempCtx.fill();

    tempCtx.globalCompositeOperation = "destination-out";
    traceNailPath(tempCtx, "target");
    tempCtx.fillStyle = "#ffffff";
    tempCtx.fill();

    tempCtx.globalCompositeOperation = "source-in";
    const dewyGrad = tempCtx.createLinearGradient(geom.boxX, geom.boxY, geom.boxX + geom.boxW, geom.boxY + geom.bedLen);
    dewyGrad.addColorStop(0.00, "rgba(255, 224, 152, 0.24)");
    dewyGrad.addColorStop(0.35, "rgba(255, 244, 212, 0.42)");
    dewyGrad.addColorStop(0.65, "rgba(246, 200, 112, 0.26)");
    dewyGrad.addColorStop(1.00, "rgba(255, 246, 220, 0.36)");
    tempCtx.fillStyle = dewyGrad;
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    tempCtx.globalCompositeOperation = "source-over";
    tempCtx.restore();

    ctx.save();
    blitPadBox(ctx, layers.tempCanvas);
    ctx.restore();
  }

  if (nailData.oilBeads.length === 0) return;

  ctx.save();
  for (let i = 0; i < nailData.oilBeads.length; i++) {
    const b = nailData.oilBeads[i];
    if (b.melt >= 0.96) continue;
    const vis = 1 - b.melt;
    const rad = Math.max(1.5, b.maxR * (0.45 + 0.55 * vis));

    ctx.save();
    ctx.globalAlpha = vis;

    ctx.fillStyle = "rgba(130, 74, 28, 0.24)";
    ctx.beginPath();
    ctx.ellipse(b.x + 1.2, b.y + 1.8, rad * 1.04, rad * 0.88, 0, 0, Math.PI * 2);
    ctx.fill();

    const beadGrad = ctx.createRadialGradient(b.x - rad * 0.32, b.y - rad * 0.32, rad * 0.12, b.x, b.y, rad);
    beadGrad.addColorStop(0.00, "rgba(255, 248, 214, 0.96)");
    beadGrad.addColorStop(0.38, "rgba(244, 192, 82, 0.90)");
    beadGrad.addColorStop(0.82, "rgba(208, 138, 34, 0.86)");
    beadGrad.addColorStop(1.00, "rgba(164, 98, 20, 0.72)");
    ctx.fillStyle = beadGrad;
    ctx.beginPath();
    ctx.arc(b.x, b.y, rad, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
    ctx.beginPath();
    ctx.ellipse(b.x - rad * 0.32, b.y - rad * 0.32, rad * 0.28, rad * 0.18, -0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
  ctx.restore();
}

/* =========================================================================
   4. POLISH LAYERS, UV CURE & SMART CLEANUP OUTLINE
   ========================================================================= */
function drawPolishLayers(now, skipCuredBase = false) {
  const ctx = dom.ctx;
  const tempCtx = layers.tempCtx;
  const geom = app.geom;
  const nailData = app.nailData;
  const dpr = app.dpr;
  const step = getStep();
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const topY = geom.nailTopY;

  if (!skipCuredBase && (nailData.phases.base.done || nailData.phases.coat1.done)) {
    ctx.save();
    traceNailPath(ctx, "target");
    ctx.clip();
    blitPadBox(ctx, layers.curedCanvas);
    ctx.restore();
  }

  if ((step === "base" || step === "coat1" || step === "coat2") && app.layerHas.wet) {
    const wetAlpha = (step === "coat1") ? 0.62 : 1.0;
    ctx.save();
    ctx.globalAlpha = wetAlpha;
    blitPadBox(ctx, layers.wetCanvas);
    ctx.restore();

    ctx.save();
    tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(tempCtx);
    blitPadBox(tempCtx, layers.wetCanvas);
    tempCtx.globalCompositeOperation = "source-in";
    const g = tempCtx.createLinearGradient(cx - geom.nailW * 0.35, topY, cx + geom.nailW * 0.25, topY + geom.nailLen);
    g.addColorStop(0.00, "rgba(255, 255, 255, 0.46)");
    g.addColorStop(0.35, "rgba(255, 255, 255, 0.14)");
    g.addColorStop(0.76, "rgba(255, 255, 255, 0.03)");
    g.addColorStop(1.00, "rgba(255, 255, 255, 0.18)");
    tempCtx.fillStyle = g;
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    tempCtx.globalCompositeOperation = "source-over";
    blitPadBox(ctx, layers.tempCanvas);
    ctx.restore();
  }

  if (nailData.phases.base.done && !nailData.phases.coat1.done) {
    ctx.save();
    traceNailPath(ctx, "target");
    ctx.clip();
    const baseShine = ctx.createLinearGradient(cx - hw * 0.45, topY, cx - hw * 0.08, topY + geom.nailLen);
    baseShine.addColorStop(0.00, "rgba(255,255,255,0.03)");
    baseShine.addColorStop(0.24, "rgba(255,255,255,0.24)");
    baseShine.addColorStop(0.68, "rgba(255,255,255,0.06)");
    baseShine.addColorStop(1.00, "rgba(255,255,255,0.00)");
    ctx.fillStyle = baseShine;
    ctx.beginPath();
    ctx.ellipse(cx - hw * 0.30, topY + geom.nailLen * 0.46, hw * 0.16, geom.nailLen * 0.37, -0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (nailData.phases.coat1.done) {
    tempCtx.save();
    tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(tempCtx);
    traceNailPath(tempCtx, "target");
    tempCtx.clip();

    tempCtx.fillStyle = "rgba(240, 232, 228, 0.07)";
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

    const tackySatin = tempCtx.createLinearGradient(cx - hw * 0.60, topY, cx + hw * 0.40, topY + geom.nailLen);
    tackySatin.addColorStop(0.00, "rgba(255,255,255,0.01)");
    tackySatin.addColorStop(0.30, "rgba(255,255,255,0.08)");
    tackySatin.addColorStop(0.72, "rgba(255,255,255,0.03)");
    tackySatin.addColorStop(1.00, "rgba(255,255,255,0.00)");
    tempCtx.fillStyle = tackySatin;
    tempCtx.beginPath();
    tempCtx.ellipse(cx - hw * 0.12, topY + geom.nailLen * 0.48, hw * 0.42, geom.nailLen * 0.40, -0.03, 0, Math.PI * 2);
    tempCtx.fill();

    if (step === "top" && app.layerHas.matte) {
      tempCtx.globalCompositeOperation = "destination-out";
      blitPadBox(tempCtx, layers.matteCanvas);
      tempCtx.globalCompositeOperation = "source-over";
    } else if (nailData.phases.top.done && app.layerHas.curedMatte) {
      tempCtx.globalCompositeOperation = "destination-out";
      blitPadBox(tempCtx, layers.curedMatteCanvas);
      tempCtx.globalCompositeOperation = "source-over";
    }
    tempCtx.restore();
    blitPadBox(ctx, layers.tempCanvas);
  }

  if (step === "top") {
    const wetTopAlpha = (app.uvCure.active && app.uvCure.step === "top")
      ? Math.max(0, 1 - Math.min(1, (now - app.uvCure.start) / UV_CURE_MS))
      : 1.0;
    const checkTopFlood = app.topFloodPending || nailData.metrics.flooded || app.activeTool === "clean";
    if (app.layerHas.matte) {
      renderMatteFinish(layers.matteCanvas, true, wetTopAlpha);
      if (checkTopFlood) renderTopCoatSkinFlood(layers.matteCanvas, true, wetTopAlpha);
    }
    if (app.layerHas.shiny) {
      renderShinyFinish(layers.shinyCanvas, true, wetTopAlpha);
      if (checkTopFlood) renderTopCoatSkinFlood(layers.shinyCanvas, false, wetTopAlpha);
    }
  } else if (nailData.phases.top.done) {
    if (app.layerHas.curedMatte) renderMatteFinish(layers.curedMatteCanvas, false, 1.0);
    if (app.layerHas.curedShiny) renderShinyFinish(layers.curedShinyCanvas, false, 1.0);

    if (step === "complete" && app.layerHas.curedShiny) {
      ctx.save();
      traceNailPath(ctx, "target");
      ctx.clip();
      tempCtx.save();
      tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      clearPadBox(tempCtx);
      blitPadBox(tempCtx, layers.curedShinyCanvas);
      tempCtx.globalCompositeOperation = "source-in";
      const sweep = ((now * 0.00055) % 1.4) - 0.2;
      const sx = cx - hw + sweep * geom.nailW;
      const gleam = tempCtx.createLinearGradient(sx - 24, topY, sx + 24, topY + geom.nailLen);
      gleam.addColorStop(0.0, "rgba(255,255,255,0)");
      gleam.addColorStop(0.5, "rgba(255,255,255,0.40)");
      gleam.addColorStop(1.0, "rgba(255,255,255,0)");
      tempCtx.fillStyle = gleam;
      tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
      tempCtx.globalCompositeOperation = "source-over";
      tempCtx.restore();
      blitPadBox(ctx, layers.tempCanvas);
      ctx.restore();
    }
  }

  if (app.uvCure.active) {
    const dt = Math.min(1, (now - app.uvCure.start) / UV_CURE_MS);

    if (app.uvCure.step === "top") {
      if (app.uvCure.selfLevel) {
        const curedShinyCtx = layers.curedShinyCtx;
        curedShinyCtx.save();
        curedShinyCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        clearPadBox(curedShinyCtx);
        traceNailPath(curedShinyCtx, "target");
        curedShinyCtx.fillStyle = "#ffffff";
        curedShinyCtx.fill();
        curedShinyCtx.restore();

        if (app.uvCure.topMode === "matte") renderMatteFinish(layers.curedShinyCanvas, false, dt);
        else renderShinyFinish(layers.curedShinyCanvas, false, dt);

        clearPadBox(curedShinyCtx);
      } else {
        if (app.layerHas.matte) renderMatteFinish(layers.matteCanvas, false, dt);
        if (app.layerHas.shiny) renderShinyFinish(layers.shinyCanvas, false, dt);
      }
    }

    ctx.save();
    traceNailPath(ctx, "target");
    ctx.clip();

    if (app.uvCure.step !== "top" && app.uvCure.selfLevel) {
      ctx.globalAlpha = dt * app.uvCure.alpha;
      ctx.fillStyle = app.uvCure.fill;
      ctx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    }

    const sweepY = geom.nailTopY - 24 + dt * (geom.nailLen + 56);
    const uvGrad = ctx.createLinearGradient(0, sweepY - 38, 0, sweepY + 38);
    uvGrad.addColorStop(0.0, "rgba(138, 128, 255, 0)");
    uvGrad.addColorStop(0.5, "rgba(160, 148, 255, 0.64)");
    uvGrad.addColorStop(1.0, "rgba(138, 128, 255, 0)");
    ctx.globalAlpha = 1;
    ctx.fillStyle = uvGrad;
    ctx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
    ctx.restore();

    if (dt >= 1) hooks.completeUVCure();
  }
}

function drawSmartCleanupOutline(now) {
  const ctx = dom.ctx;
  const step = getStep();
  const showPolishClean = isPolishStep(step) &&
                          app.activeTool === "clean" &&
                          app.nailData.metrics.flooded &&
                          !app.uvCure.active;
  const showAcrylicClean = (step === "acrylic") &&
                           app.nailData.metrics.acrylicFlooded &&
                           !app.acrylic.setAnim.active &&
                           (app.activeTool === "clean" || (app.acrylic.beadSize <= 0.05 && app.acrylic.monomerLevel >= 0.10));

  app.outlineAlpha += (((showPolishClean || showAcrylicClean) ? 1 : 0) - app.outlineAlpha) * 0.16;

  if (app.outlineAlpha > 0.02) {
    ctx.save();
    ctx.globalAlpha = app.outlineAlpha;
    traceNailPath(ctx, "target");
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = "rgba(38, 26, 22, 0.58)";
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.96)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  if (app.cleanGlint.active) {
    const dt = Math.min(1, (now - app.cleanGlint.start) / GLINT_MS);
    ctx.save();
    traceNailPath(ctx, "target");
    ctx.strokeStyle = "rgba(255, 255, 255, " + (Math.sin(dt * Math.PI) * 0.92).toFixed(2) + ")";
    ctx.lineWidth = 3.0;
    ctx.stroke();
    ctx.restore();
    if (dt >= 1) app.cleanGlint.active = false;
  }
}

function drawParticles() {
  const ctx = dom.ctx;

  for (let a = app.acetoneSheen.length - 1; a >= 0; a--) {
    const s = app.acetoneSheen[a];
    s.life -= 0.05;
    if (s.life <= 0) { app.acetoneSheen.splice(a, 1); continue; }
    ctx.save();
    ctx.fillStyle = "rgba(176, 232, 248, " + (s.life * 0.36).toFixed(2) + ")";
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (let i = app.dustParticles.length - 1; i >= 0; i--) {
    const p = app.dustParticles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.life -= 0.028;
    if (p.life <= 0) { app.dustParticles.splice(i, 1); continue; }
    ctx.save();
    if (p.tint === "white") {
      ctx.fillStyle = "rgba(255, 255, 255, " + (p.life * 0.94).toFixed(2) + ")";
    } else if (p.tint === "lilac") {
      ctx.fillStyle = "rgba(246, 238, 250, " + (p.life * 0.88).toFixed(2) + ")";
    } else {
      ctx.fillStyle = "rgba(255, 250, 244, " + (p.life * 0.86).toFixed(2) + ")";
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (let g = app.gritSparkles.length - 1; g >= 0; g--) {
    const sp = app.gritSparkles[g];
    sp.life -= 0.07;
    if (sp.life <= 0) { app.gritSparkles.splice(g, 1); continue; }
    ctx.save();
    ctx.fillStyle = "rgba(255, 252, 236, " + sp.life.toFixed(2) + ")";
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (let o = app.oilSparkles.length - 1; o >= 0; o--) {
    const os = app.oilSparkles[o];
    os.life -= 0.045;
    if (os.life <= 0) { app.oilSparkles.splice(o, 1); continue; }
    ctx.save();
    ctx.fillStyle = "rgba(255, 236, 174, " + (os.life * 0.88).toFixed(2) + ")";
    ctx.beginPath();
    ctx.arc(os.x, os.y, os.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/* =========================================================================
   5. SHARED TOOL SILHOUETTES & AUTO-IDLE PLACEMENT GUIDANCE
   ========================================================================= */
function drawHoldRing(x, y, now) {
  const ctx = dom.ctx;
  const pulse = 0.5 + 0.5 * Math.sin(now * 0.006);
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 16 + pulse * 5, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(184, 66, 85, " + (0.45 + pulse * 0.35).toFixed(2) + ")";
  ctx.lineWidth = 2.0;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(184, 66, 85, 0.26)";
  ctx.fill();
  ctx.restore();
}

function drawGuidePill(x, y, text) {
  const ctx = dom.ctx;
  ctx.save();
  ctx.font = "600 11.5px -apple-system, BlinkMacSystemFont, sans-serif";
  const w = ctx.measureText(text).width + 22;
  const h = 24;
  const clampedX = Math.max(w * 0.5 + 8, Math.min(app.viewW - w * 0.5 - 8, x));
  ctx.fillStyle = "rgba(255, 251, 247, 0.92)";
  roundRectPath(ctx, clampedX - w * 0.5, y - h * 0.5, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = "rgba(128, 100, 86, 0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#46352e";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, clampedX, y + 0.5);
  ctx.restore();
}

/* Aligned so (0, 0) sits dead-on at the Kolinsky bristle working edge; flattens to match puttyRadius when sculpting */
function drawKolinskyBrushSilhouette(c, handleLen, monomerLevel, beadSize, beadPowderId, splayAmt, bendAmt, puttyRadius) {
  const sp = Math.max(0, Math.min(1, splayAmt || 0));
  const bend = Math.max(-4, Math.min(4, bendAmt || 0));
  const wet = Math.max(0, Math.min(1, monomerLevel || 0));
  const isFlattened = typeof puttyRadius === "number" && puttyRadius > 0 && beadSize <= 0.05;
  const bellyW = isFlattened ? Math.max(6.2, puttyRadius) : (6.4 + sp * 2.4);
  const tipHalfW = isFlattened ? (bellyW * 0.84) : 0;
  const tipY = isFlattened ? -5.8 : -2.2;
  const shoulderY = isFlattened ? -0.8 : 10.5;
  const ferTopY = 22.0;
  const ferBotY = 46.5;
  const handleBotY = Math.max(ferBotY + 54, handleLen + 32);

  const traceBristles = () => {
    c.beginPath();
    if (isFlattened) {
      c.moveTo(-4.8, ferTopY + 0.5);
      c.quadraticCurveTo(-bellyW + bend * 0.45, 7.5, -tipHalfW + bend, shoulderY);
      c.quadraticCurveTo(bend, tipY, tipHalfW + bend, shoulderY);
      c.quadraticCurveTo(bellyW + bend * 0.45, 7.5, 4.8, ferTopY + 0.5);
    } else {
      c.moveTo(-4.7, ferTopY + 0.5);
      c.quadraticCurveTo(-bellyW + bend * 0.4, shoulderY, bend, tipY);
      c.quadraticCurveTo(bellyW + bend * 0.4, shoulderY, 4.7, ferTopY + 0.5);
    }
    c.closePath();
  };

  c.save();
  c.translate(4, 6);
  c.fillStyle = "rgba(56, 36, 28, 0.14)";
  traceBristles();
  c.fill();
  roundRectPath(c, -5.0, ferTopY, 10.0, ferBotY - ferTopY, 2.0);
  c.fill();
  c.beginPath();
  c.moveTo(-4.8, ferBotY);
  c.lineTo(4.8, ferBotY);
  c.lineTo(3.0, handleBotY);
  c.lineTo(-3.0, handleBotY);
  c.closePath();
  c.fill();
  c.restore();

  const woodGrad = c.createLinearGradient(-5.2, 0, 5.2, 0);
  woodGrad.addColorStop(0.00, "#3A201A");
  woodGrad.addColorStop(0.32, "#7C4C3E");
  woodGrad.addColorStop(0.68, "#4E2C24");
  woodGrad.addColorStop(1.00, "#2E1813");
  c.fillStyle = woodGrad;
  c.beginPath();
  c.moveTo(-4.8, ferBotY);
  c.lineTo(4.8, ferBotY);
  c.lineTo(3.0, handleBotY);
  c.quadraticCurveTo(0, handleBotY + 4, -3.0, handleBotY);
  c.closePath();
  c.fill();
  c.strokeStyle = "rgba(38, 18, 14, 0.48)";
  c.lineWidth = 0.75;
  c.stroke();

  c.fillStyle = "rgba(255, 240, 230, 0.22)";
  c.beginPath();
  c.moveTo(-2.4, ferBotY + 4);
  c.lineTo(-1.1, ferBotY + 4);
  c.lineTo(-0.8, handleBotY - 12);
  c.lineTo(-1.8, handleBotY - 12);
  c.closePath();
  c.fill();

  c.fillStyle = "#D8B37C";
  c.fillRect(-4.5, ferBotY + 9, 9.0, 3.2);

  const ferGrad = c.createLinearGradient(-5.2, 0, 5.2, 0);
  ferGrad.addColorStop(0.00, "#8B817C");
  ferGrad.addColorStop(0.34, "#F5EFEA");
  ferGrad.addColorStop(0.72, "#C2B6AF");
  ferGrad.addColorStop(1.00, "#6E6560");
  c.fillStyle = ferGrad;
  roundRectPath(c, -5.0, ferTopY, 10.0, ferBotY - ferTopY + 1, 1.8);
  c.fill();
  c.strokeStyle = "rgba(88, 76, 70, 0.55)";
  c.lineWidth = 0.75;
  c.stroke();

  c.strokeStyle = "rgba(86, 74, 68, 0.42)";
  c.lineWidth = 0.75;
  c.beginPath();
  c.moveTo(-4.8, ferBotY - 4.5);
  c.lineTo(4.8, ferBotY - 4.5);
  c.moveTo(-4.8, ferBotY - 8.0);
  c.lineTo(4.8, ferBotY - 8.0);
  c.stroke();

  c.save();
  traceBristles();

  const brGrad = c.createLinearGradient(0, ferTopY, 0, tipY);
  if (wet > 0.20) {
    brGrad.addColorStop(0.00, "#3A2215");
    brGrad.addColorStop(0.50, "#653E26");
    brGrad.addColorStop(0.84, "#865436");
    brGrad.addColorStop(1.00, "#4B2B18");
  } else {
    brGrad.addColorStop(0.00, "#6F482D");
    brGrad.addColorStop(0.52, "#AE7A52");
    brGrad.addColorStop(0.88, "#CFA078");
    brGrad.addColorStop(1.00, "#8E5E3C");
  }
  c.fillStyle = brGrad;
  c.fill();

  c.save();
  c.clip();
  if (isFlattened) {
    // Subtle splayed sable hair lines so flattened contact width is unmistakable
    c.strokeStyle = "rgba(255, 240, 224, 0.22)";
    c.lineWidth = 0.7;
    const fracs = [-0.72, -0.44, -0.16, 0.16, 0.44, 0.72];
    for (let f = 0; f < fracs.length; f++) {
      const fr = fracs[f];
      c.beginPath();
      c.moveTo(fr * 3.8, ferTopY);
      c.quadraticCurveTo(fr * bellyW * 0.85 + bend * 0.45, 7, fr * tipHalfW * 0.85 + bend, tipY + 1);
      c.stroke();
    }
    // Thin wet acrylic tip glaze showing exact leading spread edge
    const pow = getPowderById(beadPowderId || app.activePowder.id);
    const rgb = pow.rgb;
    c.fillStyle = "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + (pow.id === "clear" ? "0.48" : "0.72") + ")";
    c.beginPath();
    c.ellipse(bend, shoulderY - 1.2, tipHalfW * 0.92, 3.6, 0, 0, Math.PI * 2);
    c.fill();
  }
  if (wet > 0.20) {
    c.fillStyle = "rgba(232, 224, 255, " + (0.28 + wet * 0.28).toFixed(2) + ")";
    c.beginPath();
    c.ellipse(-1.8 + bend * 0.25, 10.0, 1.9, 8.2, -0.10, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();

  c.strokeStyle = "rgba(44, 24, 14, 0.48)";
  c.lineWidth = 0.75;
  c.stroke();
  c.restore();

  // Glossy 3D acrylic bead perched directly at (bend, 0) — exact drop center
  if (beadSize > 0.05) {
    const powder = getPowderById(beadPowderId || app.activePowder.id);
    const rgb = powder.rgb;
    const isClear = (powder.id === "clear");
    const r = 4.5 + Math.min(1, beadSize) * 7.8;
    const bx = bend;
    const by = 0;

    c.save();
    const bGrad = c.createRadialGradient(bx - r * 0.30, by - r * 0.30, r * 0.12, bx, by, r);
    bGrad.addColorStop(0.00, "rgba(255, 254, 252, " + (isClear ? "0.86" : "0.98") + ")");
    bGrad.addColorStop(0.42, "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + (isClear ? "0.52" : "0.95") + ")");
    bGrad.addColorStop(1.00, "rgba(" + Math.max(0, rgb[0] - 28) + "," + Math.max(0, rgb[1] - 26) + "," + Math.max(0, rgb[2] - 22) + "," + (isClear ? "0.46" : "0.92") + ")");
    c.fillStyle = bGrad;
    c.beginPath();
    c.arc(bx, by, r, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "rgba(136, 102, 92, 0.36)";
    c.lineWidth = 0.75;
    c.stroke();

    c.fillStyle = "rgba(255, 255, 255, 0.92)";
    c.beginPath();
    c.ellipse(bx - r * 0.30, by - r * 0.30, r * 0.30, r * 0.18, -0.5, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
}

function drawSlimPusherSilhouette(c, handleLen) {
  const gripTop = Math.max(52, handleLen - 38);
  const gripBot = handleLen + 26;

  const shaftGrad = c.createLinearGradient(-5.5, 0, 5.5, 0);
  shaftGrad.addColorStop(0.00, "#88929C");
  shaftGrad.addColorStop(0.26, "#D9E0E7");
  shaftGrad.addColorStop(0.54, "#F4F7FA");
  shaftGrad.addColorStop(0.82, "#B2BBC4");
  shaftGrad.addColorStop(1.00, "#78828C");
  c.fillStyle = shaftGrad;
  roundRectPath(c, -5.5, 24, 11, gripBot - 24, 5.5);
  c.fill();
  c.strokeStyle = "rgba(82, 92, 102, 0.55)";
  c.lineWidth = 0.85;
  c.stroke();

  c.save();
  c.strokeStyle = "rgba(74, 84, 94, 0.40)";
  c.lineWidth = 0.85;
  for (let gy = gripTop; gy <= gripBot - 8; gy += 4.5) {
    c.beginPath();
    c.moveTo(-4.8, gy);
    c.lineTo(4.8, gy + 1.6);
    c.moveTo(4.8, gy);
    c.lineTo(-4.8, gy + 1.6);
    c.stroke();
  }
  c.restore();

  const neckGrad = c.createLinearGradient(-7, 0, 7, 0);
  neckGrad.addColorStop(0.0, "#96A0AA");
  neckGrad.addColorStop(0.46, "#EEF2F6");
  neckGrad.addColorStop(1.0, "#858F99");
  c.fillStyle = neckGrad;
  c.beginPath();
  c.moveTo(-5.3, 26);
  c.quadraticCurveTo(-5.8, 16, -7.8, 10);
  c.lineTo(7.8, 10);
  c.quadraticCurveTo(5.8, 16, 5.3, 26);
  c.closePath();
  c.fill();
  c.strokeStyle = "rgba(82, 92, 102, 0.48)";
  c.lineWidth = 0.8;
  c.stroke();

  const bladeGrad = c.createLinearGradient(-15, 0, 15, 0);
  bladeGrad.addColorStop(0.00, "#98A2AC");
  bladeGrad.addColorStop(0.24, "#DFE5EB");
  bladeGrad.addColorStop(0.50, "#F7FAFC");
  bladeGrad.addColorStop(0.76, "#D6DDE4");
  bladeGrad.addColorStop(1.00, "#8C96A0");
  c.fillStyle = bladeGrad;
  c.beginPath();
  c.moveTo(-7.8, 10.5);
  c.quadraticCurveTo(-15.2, 6.2, -14.8, 1.4);
  c.quadraticCurveTo(0, -4.4, 14.8, 1.4);
  c.quadraticCurveTo(15.2, 6.2, 7.8, 10.5);
  c.closePath();
  c.fill();
  c.strokeStyle = "rgba(78, 88, 98, 0.65)";
  c.lineWidth = 0.9;
  c.stroke();

  c.beginPath();
  c.moveTo(-13.8, 1.6);
  c.quadraticCurveTo(0, -3.5, 13.8, 1.6);
  c.strokeStyle = "rgba(255, 255, 255, 0.94)";
  c.lineWidth = 1.25;
  c.stroke();

  c.beginPath();
  c.moveTo(-10.5, 3.4);
  c.quadraticCurveTo(0, -0.4, 10.5, 3.4);
  c.quadraticCurveTo(0, 7.2, -10.5, 3.4);
  c.closePath();
  c.fillStyle = "rgba(126, 138, 150, 0.22)";
  c.fill();
}

function drawGlueBrushSilhouette(c, handleLen) {
  const stemJoinY = 14;
  const collarY = 44;
  const capTopY = collarY + 6;
  const capBotY = Math.max(capTopY + 46, handleLen + 30);

  c.save();
  c.translate(4, 6);
  c.fillStyle = "rgba(56, 36, 28, 0.14)";
  c.beginPath();
  c.moveTo(-3.2, stemJoinY);
  c.quadraticCurveTo(-5.8, 4, -4.0, -4);
  c.quadraticCurveTo(0, -9, 4.0, -4);
  c.quadraticCurveTo(5.8, 4, 3.2, stemJoinY);
  c.closePath();
  c.fill();
  roundRectPath(c, -2.4, stemJoinY, 4.8, collarY - stemJoinY, 2);
  c.fill();
  roundRectPath(c, -9.5, capTopY, 19, capBotY - capTopY, 7);
  c.fill();
  c.restore();

  const capGrad = c.createLinearGradient(-9.5, 0, 9.5, 0);
  capGrad.addColorStop(0.00, "#D6CBC4");
  capGrad.addColorStop(0.32, "#FFFBF8");
  capGrad.addColorStop(0.75, "#ECE3DC");
  capGrad.addColorStop(1.00, "#C4B7AF");
  c.fillStyle = capGrad;
  roundRectPath(c, -9.5, capTopY, 19, capBotY - capTopY, 7);
  c.fill();
  c.strokeStyle = "rgba(126, 108, 98, 0.44)";
  c.lineWidth = 0.8;
  c.stroke();

  c.fillStyle = "#D87A8E";
  roundRectPath(c, -9.5, capTopY + 12, 19, 8, 2);
  c.fill();

  c.fillStyle = "#C9A5A0";
  roundRectPath(c, -7.2, collarY, 14.4, 7, 2.2);
  c.fill();

  c.fillStyle = "rgba(244, 240, 236, 0.90)";
  roundRectPath(c, -2.3, stemJoinY, 4.6, collarY - stemJoinY + 1, 2);
  c.fill();
  c.strokeStyle = "rgba(154, 138, 128, 0.40)";
  c.lineWidth = 0.7;
  c.stroke();

  const brGrad = c.createLinearGradient(0, stemJoinY, 0, -9);
  brGrad.addColorStop(0.00, "#8B7D76");
  brGrad.addColorStop(0.45, "#DDD4CE");
  brGrad.addColorStop(0.80, "rgba(226, 244, 255, 0.92)");
  brGrad.addColorStop(1.00, "rgba(255, 255, 255, 0.98)");
  c.fillStyle = brGrad;
  c.beginPath();
  c.moveTo(-3.2, stemJoinY);
  c.quadraticCurveTo(-5.8, 4, -4.0, -4);
  c.quadraticCurveTo(0, -9.5, 4.0, -4);
  c.quadraticCurveTo(5.8, 4, 3.2, stemJoinY);
  c.closePath();
  c.fill();
  c.strokeStyle = "rgba(130, 142, 152, 0.46)";
  c.lineWidth = 0.75;
  c.stroke();

  c.fillStyle = "rgba(255, 255, 255, 0.90)";
  c.beginPath();
  c.ellipse(-1.2, -3.2, 1.8, 3.0, -0.15, 0, Math.PI * 2);
  c.fill();
}

function drawPrimerBrushSilhouette(c, handleLen) {
  const stemJoinY = 14;
  const collarY = 44;
  const capTopY = collarY + 6;
  const capBotY = Math.max(capTopY + 46, handleLen + 30);

  c.save();
  c.translate(4, 6);
  c.fillStyle = "rgba(56, 36, 28, 0.14)";
  c.beginPath();
  c.moveTo(-3.4, stemJoinY);
  c.quadraticCurveTo(-6.4, 4, -4.6, -4);
  c.quadraticCurveTo(0, -8.5, 4.6, -4);
  c.quadraticCurveTo(6.4, 4, 3.4, stemJoinY);
  c.closePath();
  c.fill();
  roundRectPath(c, -2.4, stemJoinY, 4.8, collarY - stemJoinY, 2);
  c.fill();
  roundRectPath(c, -9.5, capTopY, 19, capBotY - capTopY, 7);
  c.fill();
  c.restore();

  const capGrad = c.createLinearGradient(-9.5, 0, 9.5, 0);
  capGrad.addColorStop(0.00, "#A794B5");
  capGrad.addColorStop(0.35, "#E7DCF0");
  capGrad.addColorStop(0.76, "#C6B2D6");
  capGrad.addColorStop(1.00, "#947FA3");
  c.fillStyle = capGrad;
  roundRectPath(c, -9.5, capTopY, 19, capBotY - capTopY, 7);
  c.fill();
  c.strokeStyle = "rgba(104, 84, 120, 0.45)";
  c.lineWidth = 0.8;
  c.stroke();

  const colGrad = c.createLinearGradient(-7.5, 0, 7.5, 0);
  colGrad.addColorStop(0.0, "#8B939C");
  colGrad.addColorStop(0.4, "#F0F4F8");
  colGrad.addColorStop(1.0, "#767E87");
  c.fillStyle = colGrad;
  roundRectPath(c, -7.2, collarY, 14.4, 7, 2.2);
  c.fill();

  c.fillStyle = "#3A3238";
  roundRectPath(c, -2.2, stemJoinY, 4.4, collarY - stemJoinY + 1, 2);
  c.fill();

  const brGrad = c.createLinearGradient(0, stemJoinY, 0, -8.5);
  brGrad.addColorStop(0.00, "#6E6070");
  brGrad.addColorStop(0.50, "#D4C6DA");
  brGrad.addColorStop(1.00, "#F6EFF8");
  c.fillStyle = brGrad;
  c.beginPath();
  c.moveTo(-3.4, stemJoinY);
  c.quadraticCurveTo(-6.4, 4, -4.6, -4);
  c.quadraticCurveTo(0, -8.5, 4.6, -4);
  c.quadraticCurveTo(6.4, 4, 3.4, stemJoinY);
  c.closePath();
  c.fill();
  c.strokeStyle = "rgba(116, 98, 126, 0.46)";
  c.lineWidth = 0.75;
  c.stroke();
}

function drawBufferBlockSilhouette(c, tilt) {
  c.save();
  c.rotate((tilt || 0) - 0.14);

  c.save();
  c.translate(3, 6);
  c.fillStyle = "rgba(56, 36, 28, 0.16)";
  roundRectPath(c, -29, -14, 58, 28, 6);
  c.fill();
  c.restore();

  const botGrad = c.createLinearGradient(0, 4, 0, 14);
  botGrad.addColorStop(0.0, "#D6C5E2");
  botGrad.addColorStop(1.0, "#B8A2C9");
  c.fillStyle = botGrad;
  roundRectPath(c, -29, 4, 58, 10, 4.5);
  c.fill();
  c.strokeStyle = "rgba(132, 106, 152, 0.45)";
  c.lineWidth = 0.8;
  c.stroke();

  c.fillStyle = "#F7F1E8";
  roundRectPath(c, -29, -3.5, 58, 8.2, 2.2);
  c.fill();
  c.strokeStyle = "rgba(186, 170, 154, 0.42)";
  c.lineWidth = 0.65;
  c.stroke();

  const topGrad = c.createLinearGradient(-29, -14, 29, -2);
  topGrad.addColorStop(0.0, "#DCCBE8");
  topGrad.addColorStop(0.5, "#CBB6DE");
  topGrad.addColorStop(1.0, "#B498CE");
  c.fillStyle = topGrad;
  roundRectPath(c, -29, -14, 58, 11.5, 5);
  c.fill();
  c.strokeStyle = "rgba(128, 100, 154, 0.48)";
  c.lineWidth = 0.85;
  c.stroke();

  c.fillStyle = "rgba(255, 255, 255, 0.36)";
  for (let m = -22; m <= 22; m += 7) {
    c.fillRect(m, -9.5 + ((m * 3) % 3), 1.3, 1.3);
  }

  c.strokeStyle = "rgba(255, 255, 255, 0.62)";
  c.lineWidth = 1.3;
  c.beginPath();
  c.moveTo(-23, -11.8);
  c.lineTo(23, -11.8);
  c.stroke();

  c.restore();
}

function drawOilDropperSilhouette(c, handleLen) {
  const collarY = 48;
  const bulbTopY = collarY + 11;
  const bulbBotY = Math.max(bulbTopY + 46, handleLen + 30);

  c.save();
  c.translate(4, 6);
  c.fillStyle = "rgba(56, 36, 28, 0.14)";
  c.beginPath();
  c.moveTo(-1.8, 0);
  c.lineTo(-4.8, 14);
  c.lineTo(-4.8, collarY);
  c.lineTo(4.8, collarY);
  c.lineTo(4.8, 14);
  c.lineTo(1.8, 0);
  c.closePath();
  c.fill();
  roundRectPath(c, -9.5, bulbTopY, 19, bulbBotY - bulbTopY, 9.5);
  c.fill();
  c.restore();

  const bulbGrad = c.createLinearGradient(-9.5, 0, 9.5, 0);
  bulbGrad.addColorStop(0.00, "#1C1716");
  bulbGrad.addColorStop(0.34, "#423936");
  bulbGrad.addColorStop(0.75, "#231E1D");
  bulbGrad.addColorStop(1.00, "#161211");
  c.fillStyle = bulbGrad;
  roundRectPath(c, -9.5, bulbTopY, 19, bulbBotY - bulbTopY, 9.5);
  c.fill();
  c.strokeStyle = "rgba(18, 12, 10, 0.45)";
  c.lineWidth = 0.8;
  c.stroke();

  c.fillStyle = "rgba(255, 255, 255, 0.14)";
  roundRectPath(c, -5.5, bulbTopY + 7, 2.4, Math.max(12, bulbBotY - bulbTopY - 18), 1.2);
  c.fill();

  const colGrad = c.createLinearGradient(-10, 0, 10, 0);
  colGrad.addColorStop(0.00, "#9A7942");
  colGrad.addColorStop(0.35, "#F4DFB0");
  colGrad.addColorStop(0.72, "#C49E5A");
  colGrad.addColorStop(1.00, "#7E5F2C");
  c.fillStyle = colGrad;
  roundRectPath(c, -10, collarY, 20, 11.5, 2.6);
  c.fill();
  c.strokeStyle = "rgba(116, 86, 38, 0.55)";
  c.lineWidth = 0.75;
  c.stroke();

  c.fillStyle = "rgba(255, 252, 245, 0.62)";
  c.beginPath();
  c.moveTo(-1.8, 0);
  c.lineTo(-4.8, 13);
  c.lineTo(-4.8, collarY);
  c.lineTo(4.8, collarY);
  c.lineTo(4.8, 13);
  c.lineTo(1.8, 0);
  c.closePath();
  c.fill();

  const oilGrad = c.createLinearGradient(-3.8, 0, 3.8, 0);
  oilGrad.addColorStop(0.00, "rgba(208, 140, 32, 0.88)");
  oilGrad.addColorStop(0.45, "rgba(252, 206, 98, 0.94)");
  oilGrad.addColorStop(1.00, "rgba(196, 126, 26, 0.88)");
  c.fillStyle = oilGrad;
  c.beginPath();
  c.moveTo(-1.3, 2);
  c.lineTo(-3.6, 13.5);
  c.lineTo(-3.6, 34);
  c.lineTo(3.6, 34);
  c.lineTo(3.6, 13.5);
  c.lineTo(1.3, 2);
  c.closePath();
  c.fill();

  c.strokeStyle = "rgba(164, 146, 126, 0.62)";
  c.lineWidth = 0.85;
  c.beginPath();
  c.moveTo(-1.8, 0);
  c.lineTo(-4.8, 13);
  c.lineTo(-4.8, collarY);
  c.lineTo(4.8, collarY);
  c.lineTo(4.8, 13);
  c.lineTo(1.8, 0);
  c.closePath();
  c.stroke();

  c.strokeStyle = "rgba(255, 255, 255, 0.86)";
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(-2.6, 14);
  c.lineTo(-2.6, collarY - 4);
  c.stroke();
}

function drawMassageCursor(c, now) {
  const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
  c.save();
  const grad = c.createRadialGradient(0, 0, 2, 0, 0, 18);
  grad.addColorStop(0.0, "rgba(255, 246, 224, 0.68)");
  grad.addColorStop(0.55, "rgba(246, 206, 128, 0.34)");
  grad.addColorStop(1.0, "rgba(246, 206, 128, 0)");
  c.fillStyle = grad;
  c.beginPath();
  c.arc(0, 0, 18, 0, Math.PI * 2);
  c.fill();

  c.strokeStyle = "rgba(224, 168, 56, " + (0.55 + pulse * 0.30).toFixed(2) + ")";
  c.lineWidth = 1.6;
  c.beginPath();
  c.arc(0, 0, 11 + pulse * 2.5, 0, Math.PI * 2);
  c.stroke();
  c.restore();
}

function drawPolishBrushSilhouette(c, polishFill, brushStyle, splayAmt, bendAmt, handleLen) {
  const geom = app.geom;
  const isBase = (brushStyle === "base");
  const isShiny = (brushStyle === "top_shiny");
  const isMatte = (brushStyle === "top_matte");
  const sp = Math.max(0, Math.min(1, splayAmt));
  const bend = Math.max(-5, Math.min(5, bendAmt || 0));
  const fanHalfW = geom.nailW * (0.18 + sp * 0.035);
  const tipTopY = -geom.nailW * 0.115;
  const shoulderY = -geom.nailW * 0.04;
  const stemJoinY = Math.max(15, geom.nailW * 0.13);
  const ferruleY = stemJoinY + 32;
  const capTopY = ferruleY + 5;
  const capBotY = Math.max(capTopY + 52, handleLen + 34);

  c.save();
  c.translate(5, 7);
  c.fillStyle = "rgba(56, 36, 28, 0.14)";
  c.beginPath();
  c.moveTo(-4.0, stemJoinY);
  c.quadraticCurveTo(-fanHalfW + bend * 0.45, 3, -fanHalfW * 0.88 + bend, shoulderY);
  c.quadraticCurveTo(bend, tipTopY, fanHalfW * 0.88 + bend, shoulderY);
  c.quadraticCurveTo(fanHalfW + bend * 0.45, 3, 4.0, stemJoinY);
  c.closePath();
  c.fill();
  roundRectPath(c, -2.7, stemJoinY - 1, 5.4, 34, 2.5);
  c.fill();
  roundRectPath(c, -11.5, capTopY, 23, capBotY - capTopY, 7.5);
  c.fill();
  c.restore();

  const capGrad = c.createLinearGradient(-11.5, 0, 11.5, 0);
  if (isMatte) {
    capGrad.addColorStop(0.00, "#3A3432");
    capGrad.addColorStop(0.38, "#564F4C");
    capGrad.addColorStop(0.75, "#3E3836");
    capGrad.addColorStop(1.00, "#322D2B");
  } else {
    capGrad.addColorStop(0.00, "#141110");
    capGrad.addColorStop(0.32, "#3c3431");
    capGrad.addColorStop(0.68, "#1b1716");
    capGrad.addColorStop(1.00, "#292321");
  }
  c.fillStyle = capGrad;
  roundRectPath(c, -11.5, capTopY, 23, capBotY - capTopY, 7.5);
  c.fill();
  c.strokeStyle = "rgba(18, 12, 10, 0.45)";
  c.lineWidth = 0.8;
  c.stroke();

  c.fillStyle = isMatte ? "rgba(255, 255, 255, 0.07)" : "rgba(255, 255, 255, 0.16)";
  roundRectPath(c, -6.8, capTopY + 7, 2.8, Math.max(12, capBotY - capTopY - 20), 1.4);
  c.fill();

  c.strokeStyle = "rgba(255, 255, 255, 0.12)";
  c.lineWidth = 1.0;
  c.beginPath();
  c.moveTo(-9.5, capBotY - 9);
  c.lineTo(9.5, capBotY - 9);
  c.stroke();

  const ferGrad = c.createLinearGradient(-10.5, 0, 10.5, 0);
  ferGrad.addColorStop(0.00, "#6E6660");
  ferGrad.addColorStop(0.35, "#E2D9D0");
  ferGrad.addColorStop(0.72, "#8F8680");
  ferGrad.addColorStop(1.00, "#4F4844");
  c.fillStyle = ferGrad;
  c.beginPath();
  c.moveTo(-7.2, ferruleY);
  c.lineTo(7.2, ferruleY);
  c.lineTo(10.8, capTopY + 0.5);
  c.lineTo(-10.8, capTopY + 0.5);
  c.closePath();
  c.fill();

  const stemGrad = c.createLinearGradient(-2.7, 0, 2.7, 0);
  stemGrad.addColorStop(0.00, "#141110");
  stemGrad.addColorStop(0.34, "#4A413E");
  stemGrad.addColorStop(0.78, "#1E1918");
  stemGrad.addColorStop(1.00, "#100D0C");
  c.fillStyle = stemGrad;
  roundRectPath(c, -2.7, stemJoinY - 1, 5.4, 33, 2.2);
  c.fill();

  c.fillStyle = "rgba(255, 255, 255, 0.22)";
  roundRectPath(c, -1.5, stemJoinY + 2, 1.0, 27, 0.5);
  c.fill();

  c.fillStyle = isBase ? "rgba(250, 243, 238, 0.90)"
              : isShiny ? "rgba(220, 242, 255, 0.88)"
              : isMatte ? "rgba(232, 224, 218, 0.90)"
              : polishFill;
  c.beginPath();
  c.ellipse(0, stemJoinY - 0.5, 4.5, 2.3, 0, 0, Math.PI * 2);
  c.fill();

  c.save();
  c.beginPath();
  c.moveTo(-4.0, stemJoinY);
  c.quadraticCurveTo(-fanHalfW + bend * 0.45, 3, -fanHalfW * 0.88 + bend, shoulderY);
  c.quadraticCurveTo(bend, tipTopY, fanHalfW * 0.88 + bend, shoulderY);
  c.quadraticCurveTo(fanHalfW + bend * 0.45, 3, 4.0, stemJoinY);
  c.closePath();

  const bristleGrad = c.createLinearGradient(0, stemJoinY, 0, tipTopY);
  if (isBase) {
    bristleGrad.addColorStop(0.00, "#7D6B60");
    bristleGrad.addColorStop(0.32, "#D7C6BA");
    bristleGrad.addColorStop(0.70, "rgba(248, 240, 235, 0.90)");
    bristleGrad.addColorStop(1.00, "rgba(255, 251, 248, 0.97)");
  } else if (isShiny) {
    bristleGrad.addColorStop(0.00, "#465868");
    bristleGrad.addColorStop(0.34, "#B5D5E8");
    bristleGrad.addColorStop(0.72, "rgba(228, 244, 255, 0.90)");
    bristleGrad.addColorStop(1.00, "rgba(252, 254, 255, 0.98)");
  } else if (isMatte) {
    bristleGrad.addColorStop(0.00, "#6E645E");
    bristleGrad.addColorStop(0.34, "#C6BCB4");
    bristleGrad.addColorStop(0.74, "rgba(238, 232, 226, 0.92)");
    bristleGrad.addColorStop(1.00, "rgba(248, 244, 240, 0.96)");
  } else {
    bristleGrad.addColorStop(0.00, "#201514");
    bristleGrad.addColorStop(0.26, polishFill);
    bristleGrad.addColorStop(1.00, polishFill);
  }
  c.fillStyle = bristleGrad;
  c.fill();

  c.save();
  c.clip();

  c.strokeStyle = (isBase || isShiny || isMatte) ? "rgba(118, 98, 88, 0.30)" : "rgba(255, 255, 255, 0.17)";
  c.lineWidth = 0.72;
  const fracs = [-0.82, -0.58, -0.35, -0.12, 0.12, 0.35, 0.58, 0.82];
  for (let f = 0; f < fracs.length; f++) {
    const fr = fracs[f];
    c.beginPath();
    c.moveTo(fr * 3.6, stemJoinY);
    c.quadraticCurveTo(fr * fanHalfW * 0.88 + bend * 0.45, 2, fr * fanHalfW * 0.78 + bend, tipTopY + 1);
    c.stroke();
  }

  if (!isMatte) {
    const beadGrad = c.createRadialGradient(-fanHalfW * 0.22 + bend, shoulderY - 1.5, 1.0, bend, shoulderY, fanHalfW * 0.92);
    beadGrad.addColorStop(0.0, isShiny ? "rgba(255, 255, 255, 0.82)" : "rgba(255, 255, 255, 0.62)");
    beadGrad.addColorStop(0.5, "rgba(255, 255, 255, 0.18)");
    beadGrad.addColorStop(1.0, "rgba(255, 255, 255, 0)");
    c.fillStyle = beadGrad;
    c.beginPath();
    c.ellipse(bend, shoulderY, fanHalfW * 0.86, 6.8, 0, 0, Math.PI * 2);
    c.fill();
  }

  c.restore();

  c.strokeStyle = (isBase || isShiny || isMatte) ? "rgba(138, 120, 110, 0.42)" : "rgba(26, 12, 14, 0.30)";
  c.lineWidth = 0.8;
  c.stroke();
  c.restore();
}

function drawCleanBrushSilhouette(c, handleLen) {
  const handleBotY = Math.max(handleLen + 30, 118);

  c.save();
  c.translate(3, 5);
  c.fillStyle = "rgba(56, 36, 28, 0.12)";
  c.beginPath();
  c.moveTo(-3.0, 2.2);
  c.lineTo(2.6, -1.8);
  c.lineTo(2.9, 9.5);
  c.lineTo(-2.9, 9.5);
  c.closePath();
  c.fill();
  roundRectPath(c, -2.7, 9.5, 5.4, 12.7, 1.0);
  c.fill();
  c.beginPath();
  c.moveTo(-2.5, 22);
  c.lineTo(2.5, 22);
  c.lineTo(1.5, handleBotY);
  c.lineTo(-1.5, handleBotY);
  c.closePath();
  c.fill();
  c.restore();

  const handleGrad = c.createLinearGradient(-2.5, 0, 2.5, 0);
  handleGrad.addColorStop(0.00, "#CDBEA8");
  handleGrad.addColorStop(0.35, "#FAF4EC");
  handleGrad.addColorStop(0.75, "#E8DDD0");
  handleGrad.addColorStop(1.00, "#B8A692");
  c.fillStyle = handleGrad;
  c.beginPath();
  c.moveTo(-2.5, 22);
  c.lineTo(2.5, 22);
  c.lineTo(1.5, handleBotY);
  c.quadraticCurveTo(0, handleBotY + 3.0, -1.5, handleBotY);
  c.closePath();
  c.fill();
  c.strokeStyle = "rgba(128, 108, 94, 0.42)";
  c.lineWidth = 0.7;
  c.stroke();

  const ferGrad = c.createLinearGradient(-2.7, 0, 2.7, 0);
  ferGrad.addColorStop(0.00, "#8B959F");
  ferGrad.addColorStop(0.38, "#EEF3F7");
  ferGrad.addColorStop(0.78, "#B6C0CA");
  ferGrad.addColorStop(1.00, "#757F89");
  c.fillStyle = ferGrad;
  roundRectPath(c, -2.7, 9.5, 5.4, 12.7, 1.0);
  c.fill();
  c.strokeStyle = "rgba(84, 94, 104, 0.50)";
  c.lineWidth = 0.7;
  c.stroke();

  c.strokeStyle = "rgba(74, 84, 94, 0.36)";
  c.lineWidth = 0.65;
  c.beginPath();
  c.moveTo(-2.5, 19.2);
  c.lineTo(2.5, 19.2);
  c.stroke();

  const brGrad = c.createLinearGradient(0, 9.5, 0, -1.8);
  brGrad.addColorStop(0.00, "#243542");
  brGrad.addColorStop(0.55, "#3E6D84");
  brGrad.addColorStop(0.84, "#6EC6E2");
  brGrad.addColorStop(1.00, "#B8F0FF");
  c.fillStyle = brGrad;
  c.beginPath();
  c.moveTo(-3.0, 2.2);
  c.lineTo(2.6, -1.8);
  c.lineTo(2.9, 9.5);
  c.lineTo(-2.9, 9.5);
  c.closePath();
  c.fill();
  c.strokeStyle = "rgba(32, 54, 68, 0.55)";
  c.lineWidth = 0.65;
  c.stroke();

  c.beginPath();
  c.moveTo(-2.9, 2.1);
  c.lineTo(2.5, -1.7);
  c.strokeStyle = "rgba(218, 250, 255, 0.94)";
  c.lineWidth = 1.15;
  c.stroke();
}

function drawAutoIdleGuidance(now) {
  const ctx = dom.ctx;
  const geom = app.geom;
  const nailData = app.nailData;
  const targets = app.targets;
  const step = getStep();
  const ok = !app.ptr.down && !isBusy() && step !== "complete";

  if (ok && (now - app.idleSince) >= app.idleDelay) {
    app.idleAlpha = Math.min(1, app.idleAlpha + 0.06);
  } else {
    app.idleAlpha = Math.max(0, app.idleAlpha - 0.14);
  }
  if (app.idleAlpha <= 0.02) return;

  ctx.save();
  ctx.globalAlpha = app.idleAlpha;

  if (step === "cuticles" && nailData.metrics.cuticles < 0.92) {
    let bestIdx = 16;
    let bestVal = -1;
    for (let i = 0; i < CUTICLE_SEGS; i++) {
      if (nailData.cuticleSegs[i] > bestVal) { bestVal = nailData.cuticleSegs[i]; bestIdx = i; }
    }
    const t = bestIdx / (CUTICLE_SEGS - 1);
    const tx = (geom.nailCX - geom.nailW * 0.5) + t * geom.nailW;
    const archY = geom.nailTopY + geom.nailW * 0.22 * (1 - Math.sin(t * Math.PI));
    const ty = archY + bestVal * geom.nailW * 0.26;
    const animY = ty + 4 - ((now * 0.024) % 18);
    const off = getToolOffset();

    ctx.strokeStyle = "rgba(176, 68, 86, 0.80)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tx, ty + 6);
    ctx.lineTo(tx, ty - 14);
    ctx.moveTo(tx - 5, ty - 9);
    ctx.lineTo(tx, ty - 14);
    ctx.lineTo(tx + 5, ty - 9);
    ctx.stroke();

    ctx.save();
    ctx.globalAlpha = app.idleAlpha * 0.56;
    ctx.translate(tx, animY);
    drawSlimPusherSilhouette(ctx, Math.abs(off.y));
    ctx.restore();

    const ringY1 = Math.min(app.viewH - 36, animY - off.y);
    drawHoldRing(tx - off.x, ringY1, now);
    drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringY1 + 42), "Hold handle & push up");
    ctx.restore();
    return;
  }

  if (step === "tip") {
    const tipPhase = nailData.phases.tip;
    if (!tipPhase.glueDone && app.activeTool === "glue") {
      const gx = targets.hasGlue ? targets.glueX : geom.nailCX;
      const gy = targets.hasGlue ? targets.glueY : geom.nailTopY + geom.bedLen * 0.85;
      const sweepX = gx + Math.sin(now * 0.0065) * (geom.nailW * 0.22);
      const gOff = getToolOffset();

      ctx.save();
      ctx.globalAlpha = app.idleAlpha * 0.58;
      ctx.translate(sweepX, gy);
      drawGlueBrushSilhouette(ctx, Math.abs(gOff.y));
      ctx.restore();

      const ringYg = Math.min(app.viewH - 36, gy - gOff.y);
      drawHoldRing(sweepX - gOff.x, ringYg, now);
      drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringYg + 40), "Brush glue on free edge");
      ctx.restore();
      return;
    }

    if (tipPhase.glueDone && !tipPhase.placed && app.activeTool === "tip") {
      const tip = nailData.tip;
      const tipMidY = (geom.seamY + geom.nailTopY + geom.nailLen) * 0.5 + tip.offsetY;
      const dragX = geom.nailCX + tip.offsetX;
      const baseY = Math.min(app.viewH - 58, tipMidY);
      const slideUp = (now * 0.032) % 28;

      ctx.strokeStyle = "rgba(176, 68, 86, 0.82)";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(dragX, baseY + 6);
      ctx.lineTo(dragX, baseY - 24);
      ctx.moveTo(dragX - 6, baseY - 17);
      ctx.lineTo(dragX, baseY - 24);
      ctx.lineTo(dragX + 6, baseY - 17);
      ctx.stroke();

      drawHoldRing(dragX, baseY - slideUp * 0.45, now);
      drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, baseY + 42), "Drag tip onto seam");
      ctx.restore();
      return;
    }

    if (tipPhase.placed && !tipPhase.cured) {
      drawGuidePill(geom.nailCX, Math.min(app.viewH - 22, geom.nailTopY + geom.nailLen + Math.max(36, geom.nailW * 0.28)), "Tap Flash Cure to bond");
      ctx.restore();
      return;
    }

    ctx.restore();
    return;
  }

  if (step === "file" && nailData.metrics.file < 0.93) {
    let fIdx = Math.floor(EDGE_POINTS * 0.5);
    let fMax = -1;
    for (let j = 0; j < EDGE_POINTS; j++) {
      const ex = getFilePointExcess(j);
      if (ex > fMax) { fMax = ex; fIdx = j; }
    }
    const ft = fIdx / (EDGE_POINTS - 1);
    const fPt = getLiveTipPoint(ft);
    const acrylic = isAcrylicMode();

    let fAng = 0;
    if (acrylic) {
      const p0 = getLiveTipPoint(Math.max(0, fIdx - 2) / (EDGE_POINTS - 1));
      const p1 = getLiveTipPoint(Math.min(EDGE_POINTS - 1, fIdx + 2) / (EDGE_POINTS - 1));
      fAng = Math.max(-1.38, Math.min(1.38, Math.atan2(p1.y - p0.y, p1.x - p0.x)));
    }

    const slide = Math.sin(now * 0.006) * 18;
    const sweepX = fPt.x + Math.cos(fAng) * slide;
    const sweepY = fPt.y + Math.sin(fAng) * slide;
    const fOff = getToolOffset();

    ctx.save();
    ctx.globalAlpha = app.idleAlpha * 0.48;
    ctx.translate(sweepX, sweepY + (acrylic ? 0 : 6));
    ctx.rotate(fAng);
    ctx.fillStyle = "#7D6961";
    roundRectPath(ctx, -44, -7, 88, 14, 7);
    ctx.fill();
    ctx.restore();

    const ringY2 = Math.min(app.viewH - 36, sweepY - fOff.y);
    drawHoldRing(sweepX - fOff.x, ringY2, now);
    drawGuidePill(
      geom.nailCX,
      Math.min(app.viewH - 16, ringY2 + 40),
      acrylic ? "File sides & tip to shape" : "Sweep across edge"
    );
    ctx.restore();
    return;
  }

  if (step === "primer" && nailData.metrics.primer < 0.85) {
    const px = targets.hasPrimer ? targets.primerX : geom.nailCX;
    const py = targets.hasPrimer ? targets.primerY : geom.nailTopY + geom.bedLen * 0.42;
    const swayX = px + Math.sin(now * 0.0065) * 14;
    const prOff = getToolOffset();

    ctx.save();
    ctx.globalAlpha = app.idleAlpha * 0.58;
    ctx.translate(swayX, py);
    drawPrimerBrushSilhouette(ctx, Math.abs(prOff.y));
    ctx.restore();

    const ringYp = Math.min(app.viewH - 36, py - prOff.y);
    drawHoldRing(swayX - prOff.x, ringYp, now);
    drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringYp + 40), "Prime natural nail bed");
    ctx.restore();
    return;
  }

  /* Guided-Zone Idle Coaching for Acrylic Bead Sculpting */
  if (step === "acrylic") {
    const ac = app.acrylic;
    const mon = app.pots.monomer;
    const pow = app.pots.powder;
    const zones = getAcrylicZones();
    const az = ac.activeZone;
    const curZone = (az >= 0 && az < zones.length) ? zones[az] : null;
    const zoneLabel = curZone ? curZone.shortName : "zone";

    // Cuticle spill cleanup guide
    if (app.activeTool === "clean" && targets.hasAcrylicFlood) {
      const fx = targets.acrylicFloodX;
      const fy = targets.acrylicFloodY;
      const wipeX = fx + Math.sin(now * 0.007) * 8;
      const cOff = getToolOffset();

      ctx.save();
      ctx.globalAlpha = app.idleAlpha * 0.58;
      ctx.translate(wipeX, fy);
      drawCleanBrushSilhouette(ctx, Math.abs(cOff.y));
      ctx.restore();

      const ringYc = Math.min(app.viewH - 36, fy - cOff.y);
      drawHoldRing(wipeX - cOff.x, ringYc, now);
      drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringYc + 40), "Wipe flooded cuticle");
      ctx.restore();
      return;
    }

    if (nailData.metrics.acrylic >= 0.90 && nailData.metrics.acrylicFlooded && targets.hasAcrylicFlood) {
      if (ac.monomerLevel < 0.10) {
        drawHoldRing(mon.x, mon.y, now);
        drawGuidePill(mon.x + 26, mon.y - mon.r - 22, "Tap monomer to clean cuticle");
      } else {
        const fx = targets.acrylicFloodX;
        const fy = targets.acrylicFloodY;
        const wipeX = fx + Math.sin(now * 0.007) * 8;
        const kOff = getToolOffset();

        ctx.save();
        ctx.globalAlpha = app.idleAlpha * 0.58;
        ctx.translate(wipeX, fy);
        drawKolinskyBrushSilhouette(ctx, Math.abs(kOff.y), ac.monomerLevel, 0, app.activePowder.id, 0.22, 0, null);
        ctx.restore();

        const ringYf = Math.min(app.viewH - 36, fy - kOff.y);
        drawHoldRing(wipeX - kOff.x, ringYf, now);
        drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringYf + 40), "Swipe cuticle clean");
      }
      ctx.restore();
      return;
    }

    // All zones sculpted and clean
    if (nailData.metrics.acrylic >= 0.90 && !nailData.metrics.acrylicFlooded && ac.beadSize <= 0.05) {
      drawGuidePill(geom.nailCX, Math.min(app.viewH - 22, geom.nailTopY + geom.nailLen + Math.max(32, geom.nailW * 0.24)), "Tap Set Acrylic to harden");
      ctx.restore();
      return;
    }

    // Beat 4: Active zone bead ready to glide across uncovered spots
    if (ac.liveBead && ac.liveBead.volume > 0.04) {
      const b = ac.liveBead;
      const pullProg = (now * 0.0011) % 1;
      let vx = 0;
      let vy = Math.min(30, geom.nailLen * 0.18);
      if (targets.hasAcrylic) {
        const dx = targets.acrylicX - b.x;
        const dy = targets.acrylicY - b.y;
        const d = Math.hypot(dx, dy);
        if (d > 10) {
          const span = Math.min(32, d);
          vx = (dx / d) * span;
          vy = (dy / d) * span;
        }
      }

      const animX = b.x + vx * pullProg;
      const animY = b.y + vy * pullProg;
      const kOff = getToolOffset();

      const ang = Math.atan2(vy, vx);
      const ex = b.x + vx;
      const ey = b.y + vy;
      ctx.strokeStyle = "rgba(176, 68, 86, 0.78)";
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(ex, ey);
      ctx.moveTo(ex - Math.cos(ang - 0.55) * 7, ey - Math.sin(ang - 0.55) * 7);
      ctx.lineTo(ex, ey);
      ctx.lineTo(ex - Math.cos(ang + 0.55) * 7, ey - Math.sin(ang + 0.55) * 7);
      ctx.stroke();

      ctx.save();
      ctx.globalAlpha = app.idleAlpha * 0.56;
      ctx.translate(animX, animY);
      drawKolinskyBrushSilhouette(
        ctx,
        Math.abs(kOff.y),
        ac.monomerLevel,
        0,
        b.powderId,
        0.55,
        0,
        getAcrylicBrushRadius(animY, 0.55)
      );
      ctx.restore();

      const ringYb = Math.min(app.viewH - 36, animY - kOff.y);
      drawHoldRing(animX - kOff.x, ringYb, now);
      drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringYb + 40), "Spread to fill " + zoneLabel);
      ctx.restore();
      return;
    }

    // Beat 3: Bead loaded on brush — tap & glide onto active zone target
    if (ac.beadSize > 0.05) {
      const drop = curZone ? getAcrylicZoneDropPoint(az) : { x: geom.nailCX, y: geom.seamY };
      const tx = (ac.zoneCoverage < 0.30 || !targets.hasAcrylic) ? drop.x : targets.acrylicX;
      const ty = (ac.zoneCoverage < 0.30 || !targets.hasAcrylic) ? drop.y : targets.acrylicY;
      const bobY = ty + Math.sin(now * 0.0065) * 4;
      const kOff = getToolOffset();

      ctx.save();
      ctx.globalAlpha = app.idleAlpha * 0.62;
      ctx.translate(tx, bobY);
      drawKolinskyBrushSilhouette(ctx, Math.abs(kOff.y), ac.monomerLevel, ac.beadSize, ac.beadPowderId, 0.25, 0, null);
      ctx.restore();

      const ringYp = Math.min(app.viewH - 36, bobY - kOff.y);
      drawHoldRing(tx - kOff.x, ringYp, now);
      drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringYp + 40), "Tap & drag on " + zoneLabel);
      ctx.restore();
      return;
    }

    // Beat 1: Dry/spent brush — tap monomer dish
    if (ac.monomerLevel < MONOMER_DIP_MIN) {
      drawHoldRing(mon.x, mon.y, now);
      drawGuidePill(mon.x + 34, mon.y - mon.r - 22, "Tap monomer for " + zoneLabel);
      ctx.restore();
      return;
    }

    // Beat 2: Freshly monomer-dipped brush — 1-tap powder jar
    drawHoldRing(pow.x, pow.y, now);
    drawGuidePill(pow.x - 36, pow.y - pow.r - 22, "Tap powder for " + zoneLabel);
    ctx.restore();
    return;
  }

  /* File 2: Refine hardened acrylic overhangs */
  if (step === "refine" && nailData.metrics.refine < 0.93) {
    let rIdx = Math.floor(EDGE_POINTS * 0.5);
    let rMax = -1;
    for (let j = 0; j < EDGE_POINTS; j++) {
      const ex = getRefinePointExcess(j);
      if (ex > rMax) { rMax = ex; rIdx = j; }
    }
    const rt = rIdx / (EDGE_POINTS - 1);
    const rPt = getRefineTipPoint(rt);
    const p0 = getRefineTipPoint(Math.max(0, rIdx - 2) / (EDGE_POINTS - 1));
    const p1 = getRefineTipPoint(Math.min(EDGE_POINTS - 1, rIdx + 2) / (EDGE_POINTS - 1));
    const rAng = Math.max(-1.38, Math.min(1.38, Math.atan2(p1.y - p0.y, p1.x - p0.x)));

    const slide = Math.sin(now * 0.006) * 18;
    const sweepX = rPt.x + Math.cos(rAng) * slide;
    const sweepY = rPt.y + Math.sin(rAng) * slide;
    const rOff = getToolOffset();

    ctx.save();
    ctx.globalAlpha = app.idleAlpha * 0.48;
    ctx.translate(sweepX, sweepY);
    ctx.rotate(rAng);
    ctx.fillStyle = "#7D6961";
    roundRectPath(ctx, -44, -7, 88, 14, 7);
    ctx.fill();
    ctx.restore();

    const ringYr = Math.min(app.viewH - 36, sweepY - rOff.y);
    drawHoldRing(sweepX - rOff.x, ringYr, now);
    drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringYr + 40), "Refine acrylic sidewalls & tip");
    ctx.restore();
    return;
  }

  if (step === "buff" && nailData.metrics.buff < 0.90) {
    const bx = targets.hasBuff ? targets.buffX : geom.nailCX;
    const by = targets.hasBuff ? targets.buffY : geom.nailTopY + geom.nailLen * 0.48;
    const rubX = bx + Math.sin(now * 0.007) * 16;
    const bOff = getToolOffset();

    ctx.save();
    ctx.globalAlpha = app.idleAlpha * 0.56;
    ctx.translate(rubX, by);
    drawBufferBlockSilhouette(ctx, Math.sin(now * 0.007) * 0.06);
    ctx.restore();

    const ringYb = Math.min(app.viewH - 36, by - bOff.y);
    drawHoldRing(rubX - bOff.x, ringYb, now);
    drawGuidePill(
      geom.nailCX,
      Math.min(app.viewH - 16, ringYb + 40),
      isAcrylicMode() ? "Buff acrylic smooth" : "Rub to matte finish"
    );
    ctx.restore();
    return;
  }

  if (step === "oil" && nailData.metrics.oil < 0.85) {
    const oOff = getToolOffset();
    if (app.activeTool === "oil_dropper") {
      if (nailData.oilBeads.length >= 16) {
        drawGuidePill(geom.nailCX, Math.min(app.viewH - 22, geom.nailTopY + geom.nailLen + 36), "Tap Massage to rub oil in");
      } else {
        const ox = targets.hasOil ? targets.oilX : geom.nailCX;
        const oy = targets.hasOil ? targets.oilY : (geom.nailTopY - 8);
        const bobY = oy + Math.sin(now * 0.006) * 4;

        ctx.save();
        ctx.globalAlpha = app.idleAlpha * 0.62;
        ctx.translate(ox, bobY);
        drawOilDropperSilhouette(ctx, Math.abs(oOff.y));
        ctx.restore();

        const ringYo = Math.min(app.viewH - 36, bobY - oOff.y);
        drawHoldRing(ox - oOff.x, ringYo, now);
        drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringYo + 40), "Tap/drag to drop oil");
      }
    } else {
      const mx = targets.hasOil ? targets.oilX : geom.nailCX;
      const my = targets.hasOil ? targets.oilY : (geom.nailTopY - 6);
      const circX = mx + Math.cos(now * 0.007) * 12;
      const circY = my + Math.sin(now * 0.007) * 7;

      ctx.save();
      ctx.globalAlpha = app.idleAlpha * 0.72;
      ctx.translate(circX, circY);
      drawMassageCursor(ctx, now);
      ctx.restore();

      const ringYm = Math.min(app.viewH - 36, circY - oOff.y);
      drawHoldRing(circX - oOff.x, ringYm, now);
      drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringYm + 40), "Rub along cuticle");
    }
    ctx.restore();
    return;
  }

  if (isPolishStep(step) && app.activeTool === "clean" && targets.hasFlood) {
    const cx = targets.floodX;
    const cy = targets.floodY;
    const wipeX = cx + Math.sin(now * 0.007) * 8;
    const cOff = getToolOffset();

    ctx.save();
    ctx.globalAlpha = app.idleAlpha * 0.58;
    ctx.translate(wipeX, cy);
    drawCleanBrushSilhouette(ctx, Math.abs(cOff.y));
    ctx.restore();

    const ringY3 = Math.min(app.viewH - 36, cy - cOff.y);
    drawHoldRing(wipeX - cOff.x, ringY3, now);
    drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringY3 + 40), "Wipe flooded edge");
    ctx.restore();
    return;
  }

  if (isPolishStep(step) && app.activeTool !== "clean") {
    const targetCov = (step === "base") ? 0.90 : 0.92;
    if (nailData.metrics.coverage < targetCov) {
      const lx = targets.hasPolish ? targets.polishX : geom.nailCX;
      const sy = targets.hasPolish ? targets.polishStartY : geom.nailTopY + geom.nailW * 0.24;
      const ey = targets.hasPolish ? targets.polishEndY : geom.nailTopY + geom.nailLen - 6;
      const prog = (now * 0.00085) % 1;
      const curY = sy + (ey - sy) * prog;
      const pOff = getToolOffset();
      const guideStyle = app.activeTool;
      const guideFill = (guideStyle === "base") ? BASE_COAT.hex
                      : (guideStyle === "top_shiny") ? TOP_COATS.top_shiny.hex
                      : (guideStyle === "top_matte") ? TOP_COATS.top_matte.hex
                      : app.activePolish.hex;

      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = "rgba(92, 72, 64, 0.58)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(lx, curY, geom.nailW * 0.19, geom.nailW * 0.105, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = app.idleAlpha * 0.54;
      ctx.translate(lx, curY);
      drawPolishBrushSilhouette(
        ctx,
        guideFill,
        guideStyle,
        0.30,
        0,
        Math.abs(pOff.y)
      );
      ctx.restore();

      const ringY4 = Math.min(app.viewH - 36, curY - pOff.y);
      drawHoldRing(lx - pOff.x, ringY4, now);
      drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringY4 + 40), "Hold cap & pull down");
    }
  }
  ctx.restore();
}

/* =========================================================================
   6. LIVE TOOL RENDERING, COTTON-PAD RESET & MAIN 60FPS LOOP
   ========================================================================= */
function drawLiveTool(now) {
  const ptr = app.ptr;
  if (!ptr.visible || app.activeTool === "tip") return;
  const ctx = dom.ctx;
  const tx = ptr.tipX;
  const ty = ptr.tipY;

  ctx.save();

  if (app.activeTool === "pusher") {
    const pOff = getToolOffset();
    ctx.translate(tx, ty);
    ctx.rotate(ptr.angle * 0.35);
    drawSlimPusherSilhouette(ctx, Math.abs(pOff.y));
    ctx.restore();
    return;
  }

  if (app.activeTool === "glue") {
    const gOff = getToolOffset();
    ctx.translate(tx, ty);
    ctx.rotate(ptr.angle * 0.30);
    drawGlueBrushSilhouette(ctx, Math.abs(gOff.y));
    ctx.restore();
    return;
  }

  if (app.activeTool === "primer") {
    const prOff = getToolOffset();
    ctx.translate(tx, ty);
    ctx.rotate(ptr.angle * 0.30);
    drawPrimerBrushSilhouette(ctx, Math.abs(prOff.y));
    ctx.restore();
    return;
  }

  if (app.activeTool === "kolinsky") {
    const kOff = getToolOffset();
    const ac = app.acrylic;
    const isSculpting = ac.beadSize <= 0.05 && !!(ac.liveBead && ac.liveBead.volume > 0.04);
    const puttyR = isSculpting ? getAcrylicBrushRadius(ty, ptr.splay) : null;
    ctx.translate(tx, ty);
    ctx.rotate(ptr.angle * 0.32);
    drawKolinskyBrushSilhouette(
      ctx,
      Math.abs(kOff.y),
      ac.monomerLevel,
      ac.beadSize,
      ac.beadPowderId,
      ptr.splay,
      ptr.bend,
      puttyR
    );
    ctx.restore();
    return;
  }

  if (app.activeTool === "file") {
    const step = getStep();
    ctx.translate(tx, ty);
    ctx.rotate((isAcrylicMode() || step === "refine") ? ptr.angle : (ptr.angle * 0.55));
    ctx.fillStyle = "#7D6961";
    roundRectPath(ctx, -56, -9, 112, 18, 9);
    ctx.fill();
    ctx.fillStyle = "#F2E2D9";
    roundRectPath(ctx, -52, -2.5, 104, 5, 2.5);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (app.activeTool === "buffer") {
    ctx.translate(tx, ty);
    drawBufferBlockSilhouette(ctx, ptr.angle * 0.25);
    ctx.restore();
    return;
  }

  if (app.activeTool === "oil_dropper") {
    const dOff = getToolOffset();
    ctx.translate(tx, ty);
    ctx.rotate(ptr.angle * 0.25);
    drawOilDropperSilhouette(ctx, Math.abs(dOff.y));
    ctx.restore();
    return;
  }

  if (app.activeTool === "oil_massage") {
    ctx.translate(tx, ty);
    drawMassageCursor(ctx, now);
    ctx.restore();
    return;
  }

  if (app.activeTool === "clean") {
    const cOff = getToolOffset();

    ctx.beginPath();
    ctx.arc(tx, ty, 2.6, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(204, 246, 255, 0.86)";
    ctx.lineWidth = 1.15;
    ctx.stroke();

    ctx.translate(tx, ty);
    ctx.rotate(ptr.angle * 0.25);
    drawCleanBrushSilhouette(ctx, Math.abs(cOff.y));
    ctx.restore();
    return;
  }

  if (!isBrushTool(app.activeTool)) {
    ctx.restore();
    return;
  }

  const bOff = getToolOffset();
  const liveStyle = app.activeTool;
  const liveFill = (liveStyle === "base") ? BASE_COAT.hex
                 : (liveStyle === "top_shiny") ? TOP_COATS.top_shiny.hex
                 : (liveStyle === "top_matte") ? TOP_COATS.top_matte.hex
                 : app.activePolish.hex;

  ctx.beginPath();
  ctx.arc(tx, ty, 3.2, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.translate(tx, ty);
  ctx.rotate(ptr.angle * 0.38);
  drawPolishBrushSilhouette(
    ctx,
    liveFill,
    liveStyle,
    ptr.splay,
    ptr.bend,
    Math.abs(bOff.y)
  );
  ctx.restore();
}

function drawResetPad(now) {
  if (!app.resetAnim.active) return;
  const dt = Math.min(1, (now - app.resetAnim.start) / RESET_ANIM_MS);

  if (dt >= 0.45 && !app.resetAnim.cleared) {
    app.resetAnim.cleared = true;
    hooks.clearAllForReset();
  }

  const ctx = dom.ctx;
  const geom = app.geom;
  const padX = geom.nailCX + (-1.2 + dt * 2.4) * geom.nailW;
  const padY = geom.nailTopY + geom.nailLen * 0.45;
  ctx.save();
  ctx.fillStyle = "rgba(255, 252, 248, 0.95)";
  ctx.shadowColor = "rgba(88, 62, 52, 0.18)";
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.arc(padX, padY, geom.nailW * 0.54, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (dt >= 1) {
    app.resetAnim.active = false;
    resetIdle(300);
    hooks.updateUI();
  }
}

/* Caches unchanging base layers (finger + static primed nail on acrylic + finalized acrylic & cured polish on later steps) */
function ensureUnderlayCache(step, includePolishAndOil) {
  const mainCanvas = dom.canvas;
  if (!underlayCacheCanvas) {
    underlayCacheCanvas = document.createElement("canvas");
    underlayCacheCtx = underlayCacheCanvas.getContext("2d");
  }
  if (underlayCacheCanvas.width !== mainCanvas.width || underlayCacheCanvas.height !== mainCanvas.height) {
    underlayCacheCanvas.width = mainCanvas.width;
    underlayCacheCanvas.height = mainCanvas.height;
    lastUnderlayCacheKey = "";
  }

  const nailData = app.nailData;
  const p = nailData.phases;
  const bakeNaturalOnly = (step === "acrylic");
  const uKey = app.viewW + "x" + app.viewH + "x" + app.dpr + "|" +
               nailData.mode + "|" + nailData.length + "|" + nailData.shape + "|" +
               nailData.acrylicPowder + "|" + nailData.stepIndex + "|" +
               (includePolishAndOil ? 1 : 0) + "|" + (bakeNaturalOnly ? 1 : 0) + "|" +
               (p.prep.buffDone ? 1 : 0) + (p.primer.done ? 1 : 0) +
               (p.acrylic.done ? 1 : 0) + (p.base.done ? 1 : 0) +
               (p.coat1.done ? 1 : 0) + (p.coat2.done ? 1 : 0) + (p.top.done ? 1 : 0);

  if (uKey !== lastUnderlayCacheKey) {
    lastUnderlayCacheKey = uKey;
    const prevCtx = dom.ctx;
    underlayCacheCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
    underlayCacheCtx.clearRect(0, 0, app.viewW, app.viewH);
    dom.ctx = underlayCacheCtx;
    try {
      drawFingerAndAnatomy();
      if (bakeNaturalOnly) {
        drawNaturalNail();
      } else if (includePolishAndOil) {
        drawNaturalNail();
        drawAcrylicLayer();
        if (p.base.done || p.coat1.done) {
          underlayCacheCtx.save();
          traceNailPath(underlayCacheCtx, "target");
          underlayCacheCtx.clip();
          blitPadBox(underlayCacheCtx, layers.curedCanvas);
          underlayCacheCtx.restore();
        }
      }
    } finally {
      dom.ctx = prevCtx;
    }
  }
}

/* Rebuilds the offscreen static layer cache only when geometry, step, or painted layers change */
function renderStaticLayers(now, step, includePolishAndOil) {
  const mainCanvas = dom.canvas;
  if (!staticCacheCanvas) {
    staticCacheCanvas = document.createElement("canvas");
    staticCacheCtx = staticCacheCanvas.getContext("2d");
  }
  if (staticCacheCanvas.width !== mainCanvas.width || staticCacheCanvas.height !== mainCanvas.height) {
    staticCacheCanvas.width = mainCanvas.width;
    staticCacheCanvas.height = mainCanvas.height;
    lastStaticCacheKey = "";
  }

  const nailData = app.nailData;
  const p = nailData.phases;
  const h = app.layerHas;
  const key = app.renderVer + "|" +
              app.viewW + "x" + app.viewH + "x" + app.dpr + "|" +
              nailData.mode + "|" + nailData.length + "|" + nailData.shape + "|" +
              nailData.acrylicPowder + "|" + nailData.stepIndex + "|" +
              app.acrylic.activeZone + "|" +
              (includePolishAndOil ? 1 : 0) + "|" +
              (app.activeTool === "clean" ? 1 : 0) + "|" +
              (app.topFloodPending ? 1 : 0) + (nailData.metrics.flooded ? 1 : 0) +
              (nailData.metrics.acrylicFlooded ? 1 : 0) + "|" +
              (p.prep.buffDone ? 1 : 0) + (p.primer.done ? 1 : 0) +
              (p.acrylic.done ? 1 : 0) + (p.prep.refineDone ? 1 : 0) +
              (p.base.done ? 1 : 0) + (p.coat1.done ? 1 : 0) +
              (p.top.done ? 1 : 0) + (p.oil.done ? 1 : 0) + "|" +
              (h.primer ? 1 : 0) + (h.acrylic ? 1 : 0) + (h.wet ? 1 : 0) +
              (h.shiny ? 1 : 0) + (h.matte ? 1 : 0) +
              (h.curedShiny ? 1 : 0) + (h.curedMatte ? 1 : 0) + (h.oil ? 1 : 0) + "|" +
              nailData.oilBeads.length;

  if (key !== lastStaticCacheKey) {
    lastStaticCacheKey = key;
    const useUnderlay = (step !== "file" && step !== "refine");
    if (useUnderlay) ensureUnderlayCache(step, includePolishAndOil);

    const prevCtx = dom.ctx;
    staticCacheCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
    staticCacheCtx.clearRect(0, 0, app.viewW, app.viewH);
    dom.ctx = staticCacheCtx;
    try {
      if (useUnderlay) {
        staticCacheCtx.drawImage(underlayCacheCanvas, 0, 0, app.viewW, app.viewH);
        if (includePolishAndOil) {
          drawPolishLayers(now, true);
          drawCuticleOil();
        } else if (step === "acrylic") {
          drawAcrylicLayer();
        } else {
          drawNaturalNail();
          drawAcrylicLayer();
        }
      } else {
        drawFingerAndAnatomy();
        drawNaturalNail();
        drawAcrylicLayer();
      }
    } finally {
      dom.ctx = prevCtx;
    }
  }

  dom.ctx.drawImage(staticCacheCanvas, 0, 0, app.viewW, app.viewH);
}

export function renderFrame(now) {
  try {
    updateAcrylicHold(now);

    const ctx = dom.ctx;
    const step = getStep();
    const isPrepStep = (step === "cuticles" || step === "tip" || step === "file" ||
                        step === "primer" || step === "acrylic" || step === "refine" || step === "buff");
    const bypassCache = app.uvCure.active || app.acrylic.setAnim.active ||
                        (step === "complete" && app.layerHas.curedShiny);

    ctx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
    ctx.clearRect(0, 0, app.viewW, app.viewH);

    if (bypassCache) {
      drawFingerAndAnatomy();
      drawNaturalNail();
      drawAcrylicLayer();
      drawGlueAndTipStep(now);
      drawPrimerGuide();
      drawOvergrownCuticle(now);
      drawFilingGuide(now);
      drawAcrylicSetAnim(now);
      drawBuffDustBreeze(now);
      drawPolishLayers(now, false);
      drawCuticleOil();
    } else if (isPrepStep) {
      renderStaticLayers(now, step, false);
      drawGlueAndTipStep(now);
      drawPrimerGuide();
      drawOvergrownCuticle(now);
      drawFilingGuide(now);
      drawAcrylicZoneOverlay(now);
      drawLiveAcrylicBead(now);
      drawAcrylicPots(now);
      drawBuffDustBreeze(now);
    } else {
      renderStaticLayers(now, step, true);
    }

    drawSmartCleanupOutline(now);
    drawParticles();
    drawAutoIdleGuidance(now);
    drawLiveTool(now);
    drawResetPad(now);
  } catch (err) {}

  window.requestAnimationFrame(renderFrame);
}
