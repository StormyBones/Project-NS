/* =========================================================================
   TACTILE TOOL PHYSICS, PARTICLES & POINTER HANDLING (v1.1a3)
   ========================================================================= */

import {
  BASE_COAT,
  CUTICLE_SEGS,
  EDGE_POINTS,
  ANALYZE_MS,
  dom,
  layers,
  app,
  hooks,
  getStep,
  isAcrylicMode,
  isPolishStep,
  isBrushTool,
  isBusy,
  showToast,
  hideToast,
  resetIdle
} from "./state.js";

import {
  getInitialTipOffsetY,
  getTipWellMetrics,
  getLiveTipPoint,
  getFilePointExcess,
  traceFingerPath,
  traceNaturalPlatePath,
  tracePrimerZonePath,
  traceNailPath,
  tracePaintableRegion,
  recalcCuticles,
  recalcFile,
  analyzeGlue,
  analyzePrimer,
  analyzeBuff,
  analyzeOil,
  analyzeWet
} from "./geometry.js";

let glueWasDoneAtStrokeStart = false;

/* =========================================================================
   PARTICLES
   ========================================================================= */
export function spawnDust(x, y, vx, vy, r, tint) {
  if (app.dustParticles.length > 76) app.dustParticles.shift();
  app.dustParticles.push({ x, y, vx, vy, r, life: 1.0, tint: tint || "cream" });
}

export function spawnGrit(x, y) {
  if (app.gritSparkles.length > 26) app.gritSparkles.shift();
  app.gritSparkles.push({ x, y, life: 1.0 });
}

export function spawnOilSparkle(x, y) {
  if (app.oilSparkles.length > 28) app.oilSparkles.shift();
  app.oilSparkles.push({ x, y, r: 1.4 + Math.random() * 1.6, life: 1.0 });
}

/* =========================================================================
   TOOL INTERACTIONS
   ========================================================================= */
function applyCuticlePush(x, y, dx, dy) {
  if (dy > 1.5) return;
  const geom = app.geom;
  const nailData = app.nailData;
  const hw = geom.nailW * 0.5;
  const leftX = geom.nailCX - hw;
  const archH = geom.nailW * 0.22;
  let changed = false;

  const bladeHalfW = Math.max(15, Math.min(20, geom.nailW * 0.145));
  const contactY = Math.max(18, geom.nailW * 0.18);

  for (let i = 0; i < CUTICLE_SEGS; i++) {
    const t = i / (CUTICLE_SEGS - 1);
    const sx = leftX + t * geom.nailW;
    const archY = geom.nailTopY + archH * (1 - Math.sin(t * Math.PI));
    const segBottom = archY + nailData.cuticleSegs[i] * geom.nailW * 0.26;
    const distX = Math.abs(x - sx);
    const distY = Math.abs(y - segBottom);

    if (distX < bladeHalfW * 1.45 && distY < contactY && nailData.cuticleSegs[i] > 0.01) {
      const nx = distX / (bladeHalfW * 1.45);
      const ny = distY / contactY;
      const bellX = Math.cos(nx * Math.PI * 0.5);
      const falloff = bellX * bellX * (1 - ny * 0.65);
      const amt = Math.min(0.22, (Math.max(1.2, -dy) * 0.022 + 0.018) * falloff);
      nailData.cuticleSegs[i] = Math.max(0, nailData.cuticleSegs[i] - amt);
      changed = true;
    }
  }

  if (changed) {
    if (Math.random() < 0.44) {
      spawnDust(
        x + (Math.random() - 0.5) * (bladeHalfW * 1.3),
        y - 3,
        (Math.random() - 0.5) * 0.9,
        -0.7 - Math.random() * 0.8,
        1.3 + Math.random() * 1.4,
        "cream"
      );
    }
    recalcCuticles();
    hooks.updateUI();
  }
}

/* Acrylic Step 2 Beat 1 — Brush nail glue onto the lower natural free edge */
function applyGlue(x0, y0, x1, y1) {
  const geom = app.geom;
  const glueCtx = layers.glueCtx;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const rx = geom.nailW * 0.145;
  const ry = geom.nailW * 0.090;
  const steps = Math.max(1, Math.ceil(dist / 2.6));

  glueCtx.save();
  glueCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  traceNaturalPlatePath(glueCtx);
  glueCtx.clip();
  glueCtx.fillStyle = "rgba(255, 255, 255, 0.36)";

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    glueCtx.beginPath();
    glueCtx.ellipse(px, py, rx, ry, app.ptr.angle * 0.28, 0, Math.PI * 2);
    glueCtx.fill();
  }
  glueCtx.restore();

  app.layerHas.glue = true;

  const now = performance.now();
  if (now - app.lastAnalyzeAt >= ANALYZE_MS) {
    app.lastAnalyzeAt = now;
    analyzeGlue();
  }
}

/* Acrylic Step 2 Beat 2 — Drag and snap the translucent half-well plastic tip */
function beginTipDrag(pt) {
  const tipPhase = app.nailData.phases.tip;
  if (tipPhase.cured) return false;
  if (!tipPhase.glueDone) {
    showToast("Brush nail glue on the free edge first");
    setTimeout(hideToast, 1700);
    return false;
  }

  const tip = app.nailData.tip;
  app.tipDrag.active = true;
  app.tipDrag.grabOffsetX = pt.x - tip.offsetX;
  app.tipDrag.grabOffsetY = pt.y - tip.offsetY;
  return true;
}

function moveTipDrag(pt) {
  if (!app.tipDrag.active) return;
  const geom = app.geom;
  const tip = app.nailData.tip;

  const maxX = geom.nailW * 0.85;
  const minY = -geom.nailW * 0.22;
  const maxY = Math.max(getInitialTipOffsetY() + 34, 118);

  const rawOX = Math.max(-maxX, Math.min(maxX, pt.x - app.tipDrag.grabOffsetX));
  const rawOY = Math.max(minY, Math.min(maxY, pt.y - app.tipDrag.grabOffsetY));

  const dist = Math.hypot(rawOX, rawOY);
  const pullDist = Math.max(22, geom.nailW * 0.20);
  const snapDist = Math.max(14, geom.nailW * 0.13);

  if (dist < pullDist) {
    const pull = 1 - dist / pullDist;
    tip.offsetX = rawOX * (1 - pull * 0.74);
    tip.offsetY = rawOY * (1 - pull * 0.74);
    tip.snapped = dist < snapDist;
  } else {
    tip.offsetX = rawOX;
    tip.offsetY = rawOY;
    tip.snapped = false;
  }

  app.nailData.phases.tip.placed = tip.snapped;
  hooks.updateUI();
}

function endTipDrag() {
  if (!app.tipDrag.active) return;
  app.tipDrag.active = false;

  const geom = app.geom;
  const tip = app.nailData.tip;
  const snapDist = Math.max(22, geom.nailW * 0.20);

  if (tip.snapped || Math.hypot(tip.offsetX, tip.offsetY) < snapDist) {
    tip.offsetX = 0;
    tip.offsetY = 0;
    tip.snapped = true;
    app.nailData.phases.tip.placed = true;

    const well = getTipWellMetrics();
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.5) / 6;
      const sx = (geom.nailCX - geom.nailW * 0.44) + t * (geom.nailW * 0.88);
      const sy = well.sideY + Math.sin(t * Math.PI) * (well.midY - well.sideY);
      spawnOilSparkle(sx, sy);
    }

    showToast("Tip aligned! Tap Flash Cure");
    setTimeout(hideToast, 1800);
  } else {
    tip.snapped = false;
    app.nailData.phases.tip.placed = false;
  }

  hooks.updateUI();
}

/* Acrylic Step 3 — Brush acid-free Bond Primer onto exposed natural nail bed */
function applyPrimer(x0, y0, x1, y1) {
  const geom = app.geom;
  const primerCtx = layers.primerCtx;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const rx = geom.nailW * 0.165;
  const ry = geom.nailW * 0.115;
  const steps = Math.max(1, Math.ceil(dist / 2.8));

  primerCtx.save();
  primerCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  tracePrimerZonePath(primerCtx);
  primerCtx.clip();
  primerCtx.fillStyle = "rgba(255, 255, 255, 0.36)";

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    primerCtx.beginPath();
    primerCtx.ellipse(px, py, rx, ry, app.ptr.angle * 0.28, 0, Math.PI * 2);
    primerCtx.fill();
  }
  primerCtx.restore();

  app.layerHas.primer = true;

  const now = performance.now();
  if (now - app.lastAnalyzeAt >= ANALYZE_MS) {
    app.lastAnalyzeAt = now;
    analyzePrimer();
  }
}

/* Tangent angle of the nearest live acrylic perimeter edge so the emery board hugs sidewalls & corners */
function getFileEdgeAngle(x, y) {
  const geom = app.geom;
  let bestI = -1;
  let bestDist = Infinity;

  for (let i = 0; i < EDGE_POINTS; i++) {
    const pt = getLiveTipPoint(i / (EDGE_POINTS - 1));
    const d = Math.hypot(x - pt.x, y - pt.y);
    if (d < bestDist) {
      bestDist = d;
      bestI = i;
    }
  }

  if (bestI < 0 || bestDist > geom.nailW * 0.78) return 0;

  const iPrev = Math.max(0, bestI - 2);
  const iNext = Math.min(EDGE_POINTS - 1, bestI + 2);
  const p0 = getLiveTipPoint(iPrev / (EDGE_POINTS - 1));
  const p1 = getLiveTipPoint(iNext / (EDGE_POINTS - 1));
  const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
  return Math.max(-1.38, Math.min(1.38, ang));
}

function applyFiling(x, y, dx, dy) {
  const speed = Math.hypot(dx, dy);
  if (speed < 0.6) return;
  const geom = app.geom;
  const nailData = app.nailData;
  const acrylic = isAcrylicMode();
  const hitRadius = acrylic ? (geom.nailW * 0.27) : (geom.nailW * 0.24);
  const cappedSpeed = Math.min(speed, 26);
  let changed = false;

  for (let i = 0; i < EDGE_POINTS; i++) {
    if (nailData.edgeY[i] <= 0.001) continue;

    if (acrylic) {
      const excess = getFilePointExcess(i);
      if (excess < 0.5) continue;

      const t = i / (EDGE_POINTS - 1);
      const pt = getLiveTipPoint(t);
      const dist = Math.hypot(x - pt.x, y - pt.y);

      if (dist < hitRadius) {
        const w = Math.cos((dist / hitRadius) * Math.PI * 0.5);
        const falloff = w * w;
        const span = excess / nailData.edgeY[i];
        const pxShave = (1.8 + cappedSpeed * 0.36) * falloff;
        const shave = Math.min(nailData.edgeY[i], pxShave / Math.max(4, span));
        let nextVal = Math.max(0, nailData.edgeY[i] - shave);
        if (nextVal * span < 0.75) nextVal = 0;
        nailData.edgeY[i] = nextVal;
        changed = true;
      }
    } else {
      const t = i / (EDGE_POINTS - 1);
      const pt = getLiveTipPoint(t);
      const dist = Math.hypot(x - pt.x, y - pt.y);
      if (dist < hitRadius) {
        const falloff = 1 - dist / hitRadius;
        const shave = Math.min(nailData.edgeY[i], (0.010 + speed * 0.0022) * falloff);
        nailData.edgeY[i] = Math.max(0, nailData.edgeY[i] - shave);
        changed = true;
      }
    }
  }

  if (changed) {
    if (Math.random() < 0.48) {
      spawnDust(
        x,
        y + 3,
        dx * 0.14 + (Math.random() - 0.5) * 1.4,
        dy * 0.08 + 0.45 + Math.random() * 1.0,
        1.3 + Math.random() * 1.6,
        "cream"
      );
    }
    if (Math.random() < 0.30) {
      spawnGrit(x + (Math.random() - 0.5) * 14, y + (Math.random() - 0.5) * 6);
    }
    recalcFile();
    hooks.updateUI();
  }
}

function applyBuff(x0, y0, x1, y1) {
  const geom = app.geom;
  const buffCtx = layers.buffCtx;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const rx = geom.nailW * 0.22;
  const ry = geom.nailW * 0.14;
  const steps = Math.max(1, Math.ceil(dist / 3.0));

  buffCtx.save();
  buffCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  traceNailPath(buffCtx, "target");
  buffCtx.clip();
  buffCtx.fillStyle = "rgba(255, 255, 255, 0.44)";

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    buffCtx.beginPath();
    buffCtx.ellipse(px, py, rx, ry, app.ptr.angle * 0.28, 0, Math.PI * 2);
    buffCtx.fill();
  }
  buffCtx.restore();

  if (dist > 1.0 && Math.abs(x1 - geom.nailCX) < geom.nailW * 0.56 &&
      y1 > geom.nailTopY - 4 && y1 < geom.nailTopY + geom.nailLen + 8) {
    if (Math.random() < 0.48) {
      spawnDust(
        x1 + (Math.random() - 0.5) * (geom.nailW * 0.24),
        y1 + (Math.random() - 0.5) * 10,
        dx * 0.09 + (Math.random() - 0.5) * 1.1,
        dy * 0.09 + (Math.random() - 0.5) * 0.9,
        1.1 + Math.random() * 1.5,
        "lilac"
