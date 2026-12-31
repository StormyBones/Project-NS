/* =========================================================================
   HIGH-CRAFT SALON RENDERING, TOOL SILHOUETTES & 60FPS RENDER LOOP (v1.1a5)
   ========================================================================= */

import {
  BASE_COAT,
  TOP_COATS,
  CUTICLE_SEGS,
  EDGE_POINTS,
  CUTICLE_ANIM_MS,
  FLASH_CURE_MS,
  BUFF_ANIM_MS,
  UV_CURE_MS,
  GLINT_MS,
  RESET_ANIM_MS,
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
  getTargetTipPoint,
  getLiveTipPoint,
  getFilePointExcess,
  traceFingerPath,
  traceNaturalPlatePath,
  traceGlueZonePath,
  tracePrimerZonePath,
  traceTipFormPath,
  traceNailPath
} from "./geometry.js";

import {
  spawnDust,
  getToolOffset
} from "./tools.js";

/* Offscreen caches:
   - underlayCacheCanvas: static finger + (on polish/top/oil) buffed nail + cured polish
   - staticCacheCanvas:   full static composite including active wet/buff/top/oil layer */
let underlayCacheCanvas = null;
let underlayCacheCtx = null;
let lastUnderlayCacheKey = "";

let staticCacheCanvas = null;
let staticCacheCtx = null;
let lastStaticCacheKey = "";

export function buildMattePattern() {
  try {
    const pCan = document.createElement("canvas");
    pCan.width = 48;
    pCan.height = 48;
    const pCtx = pCan.getContext("2d");
    for (let i = 0; i < 64; i++) {
      const x = (i * 19 + 7) % 48;
      const y = (i * 31 + 11) % 48;
      pCtx.fillStyle = (i % 2 === 0) ? "rgba(255, 252, 250, 0.34)" : "rgba(92, 72, 66, 0.18)";
      pCtx.fillRect(x, y, 1.2, 1.2);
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

/* Helper: "live" while raw filing edge is active, "target" once filed/buffed */
function getActiveNailMode() {
  const step = getStep();
  if (step === "cuticles" || step === "tip" || step === "primer" || step === "file") {
    return "live";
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

/* =========================================================================
   1. FINGER, NATURAL NAIL, TIP/GLUE/PRIMER & PREP OVERLAYS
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

  // Bonded translucent plastic tip form (Acrylic mode from Primer onward)
  if (isAcrylicMode() && !naturalOnly && geom.extLen > 2) {
    const seamVis = nailData.phases.prep.buffDone ? 0.36 : 0.72;
    drawPlasticTipSurface(ctx, 0, 0, nailMode, seamVis);
  }

  // Natural surface oil sheen & ridges (wiped away by Primer on bed, and by Buff across full nail)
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

    // Skip drawing natural bed ridges once Primer has dehydrated the acrylic bed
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
      // Keep natural bed dehydrated matte after Primer (including during Buff) while plastic tip stays glossy until buffed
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

    // Dehydrated primer veil on the natural bed (live during Primer, persistent subtle matte during File & Buff)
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
    } else if (primedAcrylicBed && (step === "file" || step === "buff")) {
      ctx.save();
      tracePrimerZonePath(ctx);
      ctx.fillStyle = "rgba(246, 240, 244, 0.24)";
      ctx.fill();
      ctx.restore();
    }

    // Live matte buff reveal during Buff step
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

/* Acrylic Step 2 — Glossy nail glue, seam guide, draggable plastic tip & Flash Cure */
function drawGlueAndTipStep(now) {
  if (!isAcrylicMode() || getStep() !== "tip") return;
  const ctx = dom.ctx;
  const tempCtx = layers.tempCtx;
  const geom = app.geom;
  const dpr = app.dpr;
  const nailData = app.nailData;
  const tipPhase = nailData.phases.tip;
  const tip = nailData.tip;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const well = getTipWellMetrics();

  // 1. Free-edge glue target zone guide (before tip is snapped)
  if (!tipPhase.placed && (!tipPhase.glueDone || app.activeTool === "glue")) {
    ctx.save();
    traceGlueZonePath(ctx);
    ctx.fillStyle = tipPhase.glueDone
      ? "rgba(62, 148, 80, 0.08)"
      : "rgba(184, 66, 85, 0.07)";
    ctx.fill();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = tipPhase.glueDone
      ? "rgba(62, 148, 80, 0.72)"
      : "rgba(176, 68, 86, 0.62)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  // 2. Painted wet glossy nail glue band on the natural plate
  if (app.layerHas.glue) {
    tempCtx.save();
    tempCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    clearPadBox(tempCtx);
    blitPadBox(tempCtx, layers.glueCanvas);
    tempCtx.globalCompositeOperation = "source-in";

    const glueGrad = tempCtx.createLinearGradient(cx - hw, well.sideY, cx + hw, geom.nailTopY + geom.bedLen);
    glueGrad.addColorStop(0.00, "rgba(222, 244, 255, 0.42)");
    glueGrad.addColorStop(0.35, "rgba(255, 255, 255, 0.72)");
    glueGrad.addColorStop(0.65, "rgba(214, 240, 255, 0.36)");
    glueGrad.addColorStop(1.00, "rgba(255, 255, 255, 0.64)");
    tempCtx.fillStyle = glueGrad;
    tempCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);

    // Specular wet glue glint streak
    tempCtx.fillStyle = "rgba(255, 255, 255, 0.76)";
    tempCtx.beginPath();
    tempCtx.ellipse(
      cx - hw * 0.24,
      geom.nailTopY + geom.bedLen * 0.86,
      hw * 0.34,
      geom.nailW * 0.055,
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
    ctx.restore();
  }

  // 3. Curved half-well seam alignment target (once glue is ready)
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

  // 4. Draggable translucent plastic tip form (appears once glue is ready)
  if (tipPhase.glueDone) {
    const ox = tip.offsetX;
    const oy = tip.offsetY;
    const lift = Math.min(1, Math.hypot(ox, oy) / 72);

    // Dynamic shadow: soft floating shadow while dragging, snug desk overhang shadow when snapped
    ctx.save();
    ctx.translate(6 + lift * 6, 9 + lift * 9);
    traceTipFormPath(ctx, ox, oy, "live");
    ctx.fillStyle = "rgba(92, 66, 52, " + (0.14 - lift * 0.04).toFixed(2) + ")";
    ctx.fill();
    ctx.restore();

    drawPlasticTipSurface(ctx, ox, oy, "live", 0.85);

    // Subtle green alignment glint ring while snapped and awaiting Flash Cure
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

  // 5. Flash Cure UV sweep locking the tip onto the glue seam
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

    // Seam bond flash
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

/* Acrylic Step 3 — Bond Primer target zone outline on the exposed natural bed */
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
  if (getStep() !== "file") return;
  const ctx = dom.ctx;
  const nailData = app.nailData;

  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < EDGE_POINTS; i++) {
    const t = i / (EDGE_POINTS - 1);
    const pt = getTargetTipPoint(t, nailData.shape);
    if (i === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  }
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = nailData.metrics.file >= 0.93 ? "rgba(62, 148, 80, 0.88)" : "rgba(176, 68, 86, 0.80)";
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
    spawnDust(gx, gy, 3.0 + Math.random() * 2.4, (Math.random() - 0.5) * 0.8, 1.3 + Math.random() * 1.8, "lilac");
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
  const show = isPolishStep(step) &&
               app.activeTool === "clean" &&
               app.nailData.metrics.flooded &&
               !app.uvCure.active;

  app.outlineAlpha += ((show ? 1 : 0) - app.outlineAlpha) * 0.16;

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
    if (p.tint === "lilac") {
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
  ctx.fillStyle = "rgba(255, 251, 247, 0.90)";
  roundRectPath(ctx, x - w * 0.5, y - h * 0.5, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = "rgba(128, 100, 86, 0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#46352e";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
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

  // Pearl-white brush-on nail glue cap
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

  // Rose-pink band on cap
  c.fillStyle = "#D87A8E";
  roundRectPath(c, -9.5, capTopY + 12, 19, 8, 2);
  c.fill();

  // Collar
  c.fillStyle = "#C9A5A0";
  roundRectPath(c, -7.2, collarY, 14.4, 7, 2.2);
  c.fill();

  // Translucent glue stem
  c.fillStyle = "rgba(244, 240, 236, 0.90)";
  roundRectPath(c, -2.3, stemJoinY, 4.6, collarY - stemJoinY + 1, 2);
  c.fill();
  c.strokeStyle = "rgba(154, 138, 128, 0.40)";
  c.lineWidth = 0.7;
  c.stroke();

  // Tapered glue bristle tip + clear glossy droplet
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

  // Frosted lilac-pearl acid-free primer cap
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

  // Metallic silver collar
  const colGrad = c.createLinearGradient(-7.5, 0, 7.5, 0);
  colGrad.addColorStop(0.0, "#8B939C");
  colGrad.addColorStop(0.4, "#F0F4F8");
  colGrad.addColorStop(1.0, "#767E87");
  c.fillStyle = colGrad;
  roundRectPath(c, -7.2, collarY, 14.4, 7, 2.2);
  c.fill();

  // Stem
  c.fillStyle = "#3A3238";
  roundRectPath(c, -2.2, stemJoinY, 4.4, collarY - stemJoinY + 1, 2);
  c.fill();

  // Delicate matte-damped primer bristles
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
    drawGuidePill(geom.nailCX, Math.min(app.viewH - 16, ringYb + 40), "Rub to matte finish");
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

  if (app.activeTool === "file") {
    ctx.translate(tx, ty);
    ctx.rotate(isAcrylicMode() ? ptr.angle : (ptr.angle * 0.55));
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

/* Caches the static base layer (finger, plus buffed nail & cured polish on polish/top/oil steps)
   so active brush/buffer strokes never redraw gradients, shadows, or cured coats every frame */
function ensureUnderlayCache(includeNailAndCured) {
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
  const uKey = app.viewW + "x" + app.viewH + "x" + app.dpr + "|" +
               nailData.mode + "|" + nailData.length + "|" + nailData.shape + "|" +
               nailData.stepIndex + "|" + (includeNailAndCured ? 1 : 0) + "|" +
               (p.prep.buffDone ? 1 : 0) + (p.primer.done ? 1 : 0) +
               (p.base.done ? 1 : 0) + (p.coat1.done ? 1 : 0) +
               (p.coat2.done ? 1 : 0) + (p.top.done ? 1 : 0);

  if (uKey !== lastUnderlayCacheKey) {
    lastUnderlayCacheKey = uKey;
    const prevCtx = dom.ctx;
    underlayCacheCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
    underlayCacheCtx.clearRect(0, 0, app.viewW, app.viewH);
    dom.ctx = underlayCacheCtx;
    try {
      drawFingerAndAnatomy();
      if (includeNailAndCured) {
        drawNaturalNail();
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
              nailData.stepIndex + "|" + (includePolishAndOil ? 1 : 0) + "|" +
              (app.activeTool === "clean" ? 1 : 0) + "|" +
              (app.topFloodPending ? 1 : 0) + (nailData.metrics.flooded ? 1 : 0) + "|" +
              (p.prep.buffDone ? 1 : 0) + (p.primer.done ? 1 : 0) +
              (p.base.done ? 1 : 0) + (p.coat1.done ? 1 : 0) +
              (p.top.done ? 1 : 0) + (p.oil.done ? 1 : 0) + "|" +
              (h.primer ? 1 : 0) + (h.wet ? 1 : 0) + (h.shiny ? 1 : 0) +
              (h.matte ? 1 : 0) + (h.curedShiny ? 1 : 0) +
              (h.curedMatte ? 1 : 0) + (h.oil ? 1 : 0) + "|" +
              nailData.oilBeads.length;

  if (key !== lastStaticCacheKey) {
    lastStaticCacheKey = key;
    const useUnderlay = (step !== "file");
    if (useUnderlay) ensureUnderlayCache(includePolishAndOil);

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
        } else {
          drawNaturalNail();
        }
      } else {
        drawFingerAndAnatomy();
        drawNaturalNail();
      }
    } finally {
      dom.ctx = prevCtx;
    }
  }

  dom.ctx.drawImage(staticCacheCanvas, 0, 0, app.viewW, app.viewH);
}

export function renderFrame(now) {
  try {
    const ctx = dom.ctx;
    const step = getStep();
    const isPrepStep = (step === "cuticles" || step === "tip" || step === "primer" || step === "file" || step === "buff");
    const bypassCache = app.uvCure.active || (step === "complete" && app.layerHas.curedShiny);

    ctx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
    ctx.clearRect(0, 0, app.viewW, app.viewH);

    if (bypassCache) {
      drawFingerAndAnatomy();
      drawNaturalNail();
      drawGlueAndTipStep(now);
      drawPrimerGuide();
      drawOvergrownCuticle(now);
      drawFilingGuide(now);
      drawBuffDustBreeze(now);
      drawPolishLayers(now, false);
      drawCuticleOil();
    } else if (isPrepStep) {
      renderStaticLayers(now, step, false);
      drawGlueAndTipStep(now);
      drawPrimerGuide();
      drawOvergrownCuticle(now);
      drawFilingGuide(now);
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
