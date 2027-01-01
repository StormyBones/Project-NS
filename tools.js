/* =========================================================================
   TACTILE TOOL PHYSICS, CONTINUOUS PUTTY RIBBON & POINTER HANDLING (v1.1b5)
   ========================================================================= */

import {
  BASE_COAT,
  CUTICLE_SEGS,
  EDGE_POINTS,
  ANALYZE_MS,
  UI_THROTTLE_MS,
  MONOMER_DIP_MIN,
  getPowderById,
  getAcrylicZones,
  dom,
  layers,
  app,
  hooks,
  markRenderDirty,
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
  getAcrylicCuticleCutoffY,
  getAcrylicZoneBounds,
  getNailHalfWidthAtY,
  getLiveTipPoint,
  getFilePointExcess,
  getRefineTipPoint,
  getRefinePointExcess,
  traceFingerPath,
  traceNaturalPlatePath,
  tracePrimerZonePath,
  traceNailPath,
  tracePaintableRegion,
  traceAcrylicSculptRegion,
  recalcCuticles,
  recalcFile,
  recalcRefine,
  analyzeGlue,
  analyzePrimer,
  analyzeAcrylic,
  analyzeBuff,
  analyzeOil,
  analyzeWet
} from "./geometry.js";

let glueWasDoneAtStrokeStart = false;
let potGestureActive = false;
let workingLiveBead = false;
let acrylicCleaningStroke = false;
let brushCarry = 0;
let brushCarryPowderId = "cover_pink";

function throttledUpdateUI() {
  const now = performance.now();
  if (now - app.lastUiAt >= UI_THROTTLE_MS) {
    app.lastUiAt = now;
    hooks.updateUI();
  }
}

/* Quick bounds check so clean center top-coat strokes skip the 4-pass skin-flood renderer */
function mayTouchTopSkin(x, y) {
  const geom = app.geom;
  if (y > geom.nailTopY + geom.bedLen * 1.04) return false;
  return y < (geom.nailTopY + geom.nailW * 0.34) ||
         Math.abs(x - geom.nailCX) > (geom.nailW * 0.25);
}

/* True when a point lies on (or just hugging) the cuticle fold or bed-sidewall skin */
function isPointInCuticleSkin(x, y, pad = 0) {
  const geom = app.geom;
  const hw = geom.nailW * 0.5;
  const topY = geom.nailTopY;
  const archH = geom.nailW * 0.22;
  if (y > getAcrylicCuticleCutoffY() + 3) return false;
  const dx = Math.abs(x - geom.nailCX);
  if (dx > hw - pad) return true;
  const t = Math.max(0, Math.min(1, (x - (geom.nailCX - hw)) / geom.nailW));
  const archY = topY + archH * (1 - 0.885 * Math.sin(t * Math.PI));
  return y < archY + pad;
}

/* Exact putty half-width matched 1:1 with the visible flattened Kolinsky sable belly */
export function getAcrylicBrushRadius(y, splay = 0.5) {
  const geom = app.geom;
  const localW = getNailHalfWidthAtY(y) * 2;
  const ratio = localW / Math.max(1, geom.nailW);
  const wScale = Math.max(0.46, Math.min(1.0, ratio * 0.92 + 0.14));
  const sp = Math.max(0, Math.min(1, splay));
  return Math.max(5.5, geom.nailW * (0.105 + sp * 0.025) * wScale);
}

/* Auto-sized bead for the current zone on a single tap of the powder jar */
function getZoneBeadSize(zoneIndex) {
  const zones = getAcrylicZones();
  const idx = Math.max(0, Math.min(zones.length - 1, zoneIndex || 0));
  const id = zones[idx].id;
  if (id === "cuticle") return 0.58;
  if (id === "apex" || id === "mid") return 0.92;
  return 0.82;
}

/* True when a point lies within or just bordering the active sculpting zone */
function isPointInActiveZoneBand(x, y) {
  const zones = getAcrylicZones();
  const az = app.acrylic.activeZone;
  if (az < 0 || az >= zones.length) return false;
  const b = getAcrylicZoneBounds(az);
  const padY = app.geom.nailW * 0.16;
  return y >= (b.yTop - padY) &&
         y <= (b.yBot + padY) &&
         Math.abs(x - app.geom.nailCX) <= (app.geom.nailW * 0.68);
}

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
   ACRYLIC SCULPTING: 1-TAP POTS, CONTINUOUS PUTTY RIBBON & SKIN WIPE
   ========================================================================= */
function hitTestPot(pt) {
  if (getStep() !== "acrylic") return null;
  const mon = app.pots.monomer;
  const pow = app.pots.powder;
  if (Math.hypot(pt.x - mon.x, pt.y - mon.y) <= mon.r + 14) return "monomer";
  if (Math.hypot(pt.x - pow.x, pt.y - pow.y) <= pow.r + 14) return "powder";
  return null;
}

/* Smooth continuous rounded-capsule putty stroke (zero polka-dot stamps or airbrush halo) */
function strokeAcrylicRibbon(x0, y0, x1, y1, radius, powder, strength = 1.0) {
  const acrylicCtx = layers.acrylicCtx;
  const rgb = powder.rgb;
  const isClear = (powder.id === "clear");
  const coreAlpha = Math.max(0.32, Math.min(0.95, (isClear ? 0.56 : 0.90) * strength));
  const softAlpha = coreAlpha * 0.45;
  const coreW = Math.max(7.5, radius * 2.0);
  const softW = coreW + 2.6;

  acrylicCtx.save();
  acrylicCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  traceAcrylicSculptRegion(acrylicCtx);
  acrylicCtx.clip();
  acrylicCtx.lineCap = "round";
  acrylicCtx.lineJoin = "round";

  const dx = x1 - x0;
  const dy = y1 - y0;
  const isDot = Math.hypot(dx, dy) < 0.4;

  // Tight creamy outer shoulder
  acrylicCtx.strokeStyle = "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + softAlpha.toFixed(3) + ")";
  acrylicCtx.lineWidth = softW;
  acrylicCtx.beginPath();
  acrylicCtx.moveTo(x0, y0);
  acrylicCtx.lineTo(isDot ? x0 + 0.1 : x1, isDot ? y0 + 0.1 : y1);
  acrylicCtx.stroke();

  // Dense cohesive putty core matching the visible flattened sable belly
  acrylicCtx.strokeStyle = "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + coreAlpha.toFixed(3) + ")";
  acrylicCtx.lineWidth = coreW;
  acrylicCtx.beginPath();
  acrylicCtx.moveTo(x0, y0);
  acrylicCtx.lineTo(isDot ? x0 + 0.1 : x1, isDot ? y0 + 0.1 : y1);
  acrylicCtx.stroke();

  acrylicCtx.restore();

  app.layerHas.acrylic = true;
  markRenderDirty();
}

/* Settles any remaining live bead smoothly onto the acrylic layer */
export function commitLiveBead() {
  const bead = app.acrylic.liveBead;
  if (!bead) return;
  if (bead.volume > 0.22) {
    const powder = getPowderById(bead.powderId);
    strokeAcrylicRibbon(bead.x, bead.y, bead.x, bead.y, bead.r * 0.96, powder, 0.90);
  }
  app.acrylic.liveBead = null;
  brushCarry = 0;
  markRenderDirty();
}

/* Kept exported for render-loop compatibility (powder is now a snappy 1-tap dip) */
export function updateAcrylicHold() {
  if (app.acrylic.holdingPowder) {
    app.acrylic.holdingPowder = false;
  }
}

function handlePotPress(potName, now) {
  const ac = app.acrylic;
  app.activeTool = "kolinsky";

  if (potName === "monomer") {
    const hadBead = ac.beadSize > 0.05;
    ac.monomerLevel = 1.0;
    ac.beadSize = 0;
    ac.holdingPowder = false;
    ac.potAnim = { active: true, pot: "monomer", start: now };

    const mon = app.pots.monomer;
    for (let i = 0; i < 4; i++) {
      spawnOilSparkle(mon.x + (Math.random() - 0.5) * 18, mon.y - 6 + (Math.random() - 0.5) * 10);
    }

    if (hadBead) {
      showToast("Brush rinsed in monomer");
      setTimeout(hideToast, 1300);
    }
    hooks.buildDock();
    hooks.updateUI();
    return;
  }

  // Powder jar requires a freshly monomer-dipped brush
  if (ac.monomerLevel < MONOMER_DIP_MIN) {
    commitLiveBead();
    ac.monomerLevel = 0.12;
    showToast("Dip brush in monomer first");
    setTimeout(hideToast, 1500);
    resetIdle(180);
    hooks.updateUI();
    return;
  }

  // Snappy 1-tap powder pickup auto-sized to the active zone
  commitLiveBead();
  ac.holdingPowder = false;
  ac.beadPowderId = app.activePowder.id;
  ac.beadSize = getZoneBeadSize(ac.activeZone);
  // Absorbs monomer into the bead (keeps brush damp for this zone, prompts fresh dip for next zone)
  ac.monomerLevel = 0.46;
  ac.potAnim = { active: true, pot: "powder", start: now };

  const pow = app.pots.powder;
  for (let i = 0; i < 5; i++) {
    spawnDust(
      pow.x + (Math.random() - 0.5) * 18,
      pow.y - 8,
      (Math.random() - 0.5) * 0.9,
      -0.6 - Math.random() * 0.8,
      1.3 + Math.random() * 1.4,
      "white"
    );
  }
  hooks.updateUI();
}

function placeAcrylicBead(x, y) {
  const geom = app.geom;
  const ac = app.acrylic;

  if (x < geom.boxX - 16 || x > geom.boxX + geom.boxW + 16 ||
      y < geom.boxY - 12 || y > geom.boxY + geom.boxH + 12) {
    showToast("Place bead onto the nail");
    setTimeout(hideToast, 1400);
    return false;
  }

  commitLiveBead();
  const powder = getPowderById(ac.beadPowderId || app.activePowder.id);
  const size = Math.max(0.45, Math.min(1.0, ac.beadSize));
  const brushR = getAcrylicBrushRadius(y, 0.55);
  const maxR = brushR * (1.02 + size * 0.24);

  // Drop a cohesive initial putty dollop sized cleanly to the brush
  strokeAcrylicRibbon(x, y, x, y, maxR * 0.94, powder, 0.94);

  ac.liveBead = {
    x,
    y,
    r: maxR,
    maxR,
    volume: 1.0,
    workability: 1.0,
    powderId: powder.id,
    zoneIndex: ac.activeZone,
    placedAt: performance.now()
  };

  ac.beadSize = 0;
  ac.monomerLevel = 0.42;
  app.nailData.acrylicPowder = powder.id;
  app.nailData.phases.acrylic.powderId = powder.id;

  // Prime brush belly so dropping + immediately dragging glides smoothly in one fluid motion
  workingLiveBead = true;
  brushCarry = 1.0;
  brushCarryPowderId = powder.id;

  const now = performance.now();
  if (now - app.lastAnalyzeAt >= 280) {
    app.lastAnalyzeAt = now;
    analyzeAcrylic(false);
    if (!app.acrylic.liveBead) {
      workingLiveBead = false;
      brushCarry = 0;
    }
  }
  return true;
}

/* Short tap on/near the bead or inside active zone gently pats & melts the bead outward */
function patLiveBead(x, y) {
  const bead = app.acrylic.liveBead;
  if (!bead) return false;
  const d = Math.hypot(x - bead.x, y - bead.y);
  const inZone = isPointInActiveZoneBand(x, y);
  if (d > bead.r * 2.2 && !inZone) return false;

  const powder = getPowderById(bead.powderId);
  const px = (d <= bead.r * 1.4) ? (bead.x + (x - bead.x) * 0.72) : x;
  const py = (d <= bead.r * 1.4) ? (bead.y + (y - bead.y) * 0.72) : y;
  const patR = getAcrylicBrushRadius(py, 0.75);

  strokeAcrylicRibbon(px, py, px, py, patR, powder, 0.90);

  // Bead visibly flattens down into the nail, staying workable (floor 0.18) until the zone finishes
  if (d <= bead.r * 2.2) {
    bead.x += (px - bead.x) * 0.10;
    bead.y += (py - bead.y) * 0.10;
  }
  bead.volume = Math.max(0.18, bead.volume - 0.14);
  bead.r = Math.max(app.geom.nailW * 0.06, bead.maxR * (0.35 + 0.65 * bead.volume));

  brushCarry = 1.0;
  brushCarryPowderId = bead.powderId;
  return true;
}

/* Continuous gliding putty ribbon under the flattened Kolinsky belly (never starves mid-zone) */
function pullLiveBead(x0, y0, x1, y1) {
  const bead = app.acrylic.liveBead;
  if (!bead) return;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.75) return;

  const inZone = isPointInActiveZoneBand(x1, y1) || isPointInActiveZoneBand(x0, y0);
  const midX = (x0 + x1) * 0.5;
  const midY = (y0 + y1) * 0.5;
  const dBead = Math.min(
    Math.hypot(x1 - bead.x, y1 - bead.y),
    Math.hypot(midX - bead.x, midY - bead.y)
  );
  const nearBead = dBead <= (bead.r * 1.8 + app.geom.nailW * 0.08);

  if (nearBead || inZone) {
    // Melt the 3D bead mound smoothly down into the flat acrylic surface as you glide (floor 0.18)
    const melt = Math.min(0.12, dist * (nearBead ? 0.0055 : 0.0028));
    bead.volume = Math.max(0.18, bead.volume - melt);
    bead.r = Math.max(app.geom.nailW * 0.06, bead.maxR * (0.35 + 0.65 * bead.volume));

    if (nearBead && bead.volume > 0.22) {
      const nudge = Math.min(0.08, dist * 0.0028);
      bead.x += (x1 - bead.x) * nudge;
      bead.y += (y1 - bead.y) * nudge;
    }

    brushCarry = 1.0;
    brushCarryPowderId = bead.powderId;
  } else {
    // Gently taper carry if dragging far outside the active zone band
    brushCarry = Math.max(0, brushCarry - dist * 0.012);
  }

  if (brushCarry <= 0.08) return;

  const powder = getPowderById(brushCarryPowderId);
  const radius = getAcrylicBrushRadius(midY, app.ptr.splay) * (0.72 + 0.28 * brushCarry);
  strokeAcrylicRibbon(x0, y0, x1, y1, radius, powder, 0.78 + 0.20 * brushCarry);

  const now = performance.now();
  if (now - app.lastAnalyzeAt >= 280) {
    app.lastAnalyzeAt = now;
    const prevZone = app.acrylic.activeZone;
    analyzeAcrylic(false);
    // Pause this stroke cleanly the moment the active zone completes & advances
    if (app.acrylic.activeZone !== prevZone) {
      workingLiveBead = false;
      brushCarry = 0;
    }
  }
}

/* Wipe flooded acrylic off cuticle/sidewall skin; skinOnly clips strictly outside the nail arch & sidewalls */
function applyAcrylicCuticleWipe(x0, y0, x1, y1, skinOnly) {
  const geom = app.geom;
  const acrylicCtx = layers.acrylicCtx;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const rx = skinOnly ? Math.max(5.8, geom.nailW * 0.056) : Math.max(4.4, geom.nailW * 0.042);
  const ry = skinOnly ? Math.max(3.6, geom.nailW * 0.036) : Math.max(2.8, geom.nailW * 0.026);
  const ang = -0.48 + app.ptr.angle * 0.25;
  const steps = Math.max(1, Math.ceil(dist / 2.0));

  acrylicCtx.save();
  acrylicCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);

  if (skinOnly) {
    // Exact exterior clip around cuticle arch & both bed sidewalls down to cutoffY (protects nail interior 100%)
    const leftBox = geom.boxX - 20;
    const rightBox = geom.boxX + geom.boxW + 20;
    const topBox = geom.boxY - 20;
    const cutoffY = getAcrylicCuticleCutoffY() + 3;
    const cx = geom.nailCX;
    const hw = geom.nailW * 0.5;
    const topY = geom.nailTopY;
    const archH = geom.nailW * 0.22;

    acrylicCtx.beginPath();
    acrylicCtx.moveTo(leftBox, cutoffY);
    acrylicCtx.lineTo(leftBox, topBox);
    acrylicCtx.lineTo(rightBox, topBox);
    acrylicCtx.lineTo(rightBox, cutoffY);
    acrylicCtx.lineTo(cx + hw, cutoffY);
    acrylicCtx.lineTo(cx + hw, topY + archH);
    acrylicCtx.bezierCurveTo(
      cx + hw, topY - archH * 0.18,
      cx - hw, topY - archH * 0.18,
      cx - hw, topY + archH
    );
    acrylicCtx.lineTo(cx - hw, cutoffY);
    acrylicCtx.closePath();
    acrylicCtx.clip();
  }

  acrylicCtx.globalCompositeOperation = "destination-out";
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    acrylicCtx.beginPath();
    acrylicCtx.ellipse(px, py, rx, ry, ang, 0, Math.PI * 2);
    acrylicCtx.fill();
  }
  acrylicCtx.restore();

  markRenderDirty();
  if (app.acetoneSheen.length > 26) app.acetoneSheen.shift();
  app.acetoneSheen.push({ x: x1, y: y1, r: rx * 0.85, life: 1.0 });

  const now = performance.now();
  if (now - app.lastAnalyzeAt >= 280) {
    app.lastAnalyzeAt = now;
    analyzeAcrylic(true);
  }
}

/* =========================================================================
   EXISTING SALON TOOL INTERACTIONS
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
    throttledUpdateUI();
  }
}

/* Acrylic Step 2 Beat 1 — Seamless continuous liquid nail-glue brush stroke (zero overlapping circles) */
function applyGlue(x0, y0, x1, y1) {
  const geom = app.geom;
  const glueCtx = layers.glueCtx;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const isDot = Math.hypot(dx, dy) < 0.4;
  const strokeW = Math.max(16, geom.nailW * 0.23);

  glueCtx.save();
  glueCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  traceNaturalPlatePath(glueCtx);
  glueCtx.clip();
  glueCtx.lineCap = "round";
  glueCtx.lineJoin = "round";
  glueCtx.strokeStyle = "#ffffff";
  glueCtx.lineWidth = strokeW;
  glueCtx.beginPath();
  glueCtx.moveTo(x0, y0);
  glueCtx.lineTo(isDot ? x0 + 0.1 : x1, isDot ? y0 + 0.1 : y1);
  glueCtx.stroke();
  glueCtx.restore();

  app.layerHas.glue = true;
  markRenderDirty();

  const now = performance.now();
  if (now - app.lastAnalyzeAt >= 300) {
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
  throttledUpdateUI();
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

/* Acrylic Bond Primer on exposed natural nail bed */
function applyPrimer(x0, y0, x1, y1) {
  const geom = app.geom;
  const primerCtx = layers.primerCtx;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const rx = geom.nailW * 0.165;
  const ry = geom.nailW * 0.115;
  const steps = Math.max(1, Math.ceil(dist / 4.5));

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
  markRenderDirty();

  const now = performance.now();
  if (now - app.lastAnalyzeAt >= ANALYZE_MS) {
    app.lastAnalyzeAt = now;
    analyzePrimer();
  }
}

/* Tangent angle of nearest live perimeter edge (Shape or Refine) so emery board hugs sidewalls & tip */
function getFileEdgeAngle(x, y) {
  const geom = app.geom;
  const isRefine = (getStep() === "refine");
  const getPt = isRefine ? getRefineTipPoint : getLiveTipPoint;
  let bestI = -1;
  let bestDist = Infinity;

  for (let i = 0; i < EDGE_POINTS; i++) {
    const pt = getPt(i / (EDGE_POINTS - 1));
    const d = Math.hypot(x - pt.x, y - pt.y);
    if (d < bestDist) {
      bestDist = d;
      bestI = i;
    }
  }

  if (bestI < 0 || bestDist > geom.nailW * 0.78) return 0;

  const iPrev = Math.max(0, bestI - 2);
  const iNext = Math.min(EDGE_POINTS - 1, bestI + 2);
  const p0 = getPt(iPrev / (EDGE_POINTS - 1));
  const p1 = getPt(iNext / (EDGE_POINTS - 1));
  const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
  return Math.max(-1.38, Math.min(1.38, ang));
}

function applyFiling(x, y, dx, dy) {
  const speed = Math.hypot(dx, dy);
  if (speed < 0.6) return;
  const geom = app.geom;
  const nailData = app.nailData;
  const step = getStep();
  const isRefine = (step === "refine");
  const acrylic = isAcrylicMode();
  const hitRadius = (acrylic || isRefine) ? (geom.nailW * 0.27) : (geom.nailW * 0.24);
  const cappedSpeed = Math.min(speed, 26);
  let changed = false;

  if (isRefine) {
    for (let i = 0; i < EDGE_POINTS; i++) {
      if (nailData.refineEdge[i] <= 0.001) continue;
      const excess = getRefinePointExcess(i);
      if (excess < 0.45) continue;

      const t = i / (EDGE_POINTS - 1);
      const pt = getRefineTipPoint(t);
      const dist = Math.hypot(x - pt.x, y - pt.y);

      if (dist < hitRadius) {
        const w = Math.cos((dist / hitRadius) * Math.PI * 0.5);
        const falloff = w * w;
        const span = excess / nailData.refineEdge[i];
        const pxShave = (1.55 + cappedSpeed * 0.30) * falloff;
        const shave = Math.min(nailData.refineEdge[i], pxShave / Math.max(4, span));
        let nextVal = Math.max(0, nailData.refineEdge[i] - shave);
        if (nextVal * span < 0.65) nextVal = 0;
        nailData.refineEdge[i] = nextVal;
        changed = true;
      }
    }

    if (changed) {
      markRenderDirty();
      // Heavier bright-white acrylic filing dust
      if (Math.random() < 0.72) {
        spawnDust(
          x + (Math.random() - 0.5) * 8,
          y + 3,
          dx * 0.16 + (Math.random() - 0.5) * 1.8,
          dy * 0.10 + 0.55 + Math.random() * 1.2,
          1.5 + Math.random() * 1.9,
          "white"
        );
      }
      if (Math.random() < 0.34) {
        spawnGrit(x + (Math.random() - 0.5) * 14, y + (Math.random() - 0.5) * 6);
      }
      recalcRefine();
      throttledUpdateUI();
    }
    return;
  }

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
    markRenderDirty();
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
    throttledUpdateUI();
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
  const steps = Math.max(1, Math.ceil(dist / 6.0));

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

  markRenderDirty();

  if (dist > 1.0 && Math.abs(x1 - geom.nailCX) < geom.nailW * 0.56 &&
      y1 > geom.nailTopY - 4 && y1 < geom.nailTopY + geom.nailLen + 8) {
    if (Math.random() < 0.48) {
      spawnDust(
        x1 + (Math.random() - 0.5) * (geom.nailW * 0.24),
        y1 + (Math.random() - 0.5) * 10,
        dx * 0.09 + (Math.random() - 0.5) * 1.1,
        dy * 0.09 + (Math.random() - 0.5) * 0.9,
        1.1 + Math.random() * 1.5,
        isAcrylicMode() ? "white" : "lilac"
      );
    }
  }

  const now = performance.now();
  if (now - app.lastAnalyzeAt >= ANALYZE_MS) {
    app.lastAnalyzeAt = now;
    analyzeBuff();
  }
}

/* Cuticle Oil Beat 1 — Clamp oil drop naturally onto cuticle arch / sidewall skin */
function clampToCuticleBorder(x, y) {
  const geom = app.geom;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const topY = geom.nailTopY;
  const archH = geom.nailW * 0.22;
  const maxSideY = topY + geom.bedLen * 0.78;

  const maxFingerHW = geom.fingerW * 0.46;
  let px = Math.max(cx - maxFingerHW, Math.min(cx + maxFingerHW, x));
  let py = Math.max(topY - geom.nailW * 0.26, Math.min(maxSideY, y));

  const relX = px - cx;
  if (Math.abs(relX) < hw + 5) {
    const t = Math.max(0, Math.min(1, (px - (cx - hw)) / geom.nailW));
    const archY = topY + archH * (1 - Math.sin(t * Math.PI));
    if (py >= archY - 4) {
      const distTop = Math.abs(py - (archY - 7));
      const distSide = (hw + 7) - Math.abs(relX);
      if (distTop <= distSide) {
        py = archY - 7;
      } else {
        px = cx + (relX < 0 ? -(hw + 7) : (hw + 7));
      }
    }
  }
  return { x: px, y: py };
}

function paintOilSheen(x0, y0, x1, y1, radius, alpha) {
  const oilCtx = layers.oilCtx;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(dist / 5.0));

  oilCtx.save();
  oilCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  traceFingerPath(oilCtx);
  oilCtx.clip();

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    const radGrad = oilCtx.createRadialGradient(px, py, radius * 0.15, px, py, radius);
    radGrad.addColorStop(0.0, "rgba(255, 255, 255, " + alpha.toFixed(2) + ")");
    radGrad.addColorStop(0.6, "rgba(255, 255, 255, " + (alpha * 0.55).toFixed(2) + ")");
    radGrad.addColorStop(1.0, "rgba(255, 255, 255, 0)");
    oilCtx.fillStyle = radGrad;
    oilCtx.beginPath();
    oilCtx.arc(px, py, radius, 0, Math.PI * 2);
    oilCtx.fill();
  }

  // Strictly punch out the nail interior so cuticle oil NEVER touches Matte or Shiny top coat
  oilCtx.globalCompositeOperation = "destination-out";
  traceNailPath(oilCtx, "target");
  oilCtx.fillStyle = "#ffffff";
  oilCtx.fill();
  oilCtx.globalCompositeOperation = "source-over";
  oilCtx.restore();

  app.layerHas.oil = true;
  markRenderDirty();
}

function applyOilDrop(x, y) {
  const geom = app.geom;
  const nailData = app.nailData;
  const pt = clampToCuticleBorder(x, y);
  const minSpacing = Math.max(13, geom.nailW * 0.12);

  for (let i = 0; i < nailData.oilBeads.length; i++) {
    const b = nailData.oilBeads[i];
    if (b.melt < 0.85 && Math.hypot(b.x - pt.x, b.y - pt.y) < minSpacing) {
      return;
    }
  }
  if (nailData.oilBeads.length >= 16) return;

  const r = 4.8 + Math.random() * 2.2;
  nailData.oilBeads.push({ x: pt.x, y: pt.y, r, maxR: r, melt: 0 });
  paintOilSheen(pt.x, pt.y, pt.x, pt.y, r * 1.45, 0.24);
  spawnOilSparkle(pt.x, pt.y - 2);

  if (nailData.oilBeads.length === 4) {
    showToast("Tap Massage to rub oil in");
    setTimeout(hideToast, 1800);
  }
  analyzeOil();
}

function applyOilMassage(x0, y0, x1, y1) {
  const geom = app.geom;
  const nailData = app.nailData;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const hitRadius = geom.nailW * 0.24;
  let meltedAny = false;

  for (let i = 0; i < nailData.oilBeads.length; i++) {
    const b = nailData.oilBeads[i];
    if (b.melt >= 1) continue;
    const d = Math.hypot(x1 - b.x, y1 - b.y);
    if (d < hitRadius) {
      const factor = (1 - d / hitRadius) * (0.14 + Math.min(0.28, dist * 0.025));
      b.melt = Math.min(1, b.melt + factor);
      meltedAny = true;
      paintOilSheen(b.x, b.y, x1, y1, geom.nailW * 0.145, 0.32);
    }
  }

  if (nailData.oilBeads.length > 0 || nailData.metrics.oil > 0.02) {
    paintOilSheen(x0, y0, x1, y1, geom.nailW * 0.14, meltedAny ? 0.34 : 0.22);
    if (dist > 1.2 && Math.random() < 0.36) {
      spawnOilSparkle(x1 + (Math.random() - 0.5) * 14, y1 + (Math.random() - 0.5) * 14);
    }
  }

  const now = performance.now();
  if (now - app.lastAnalyzeAt >= ANALYZE_MS) {
    app.lastAnalyzeAt = now;
    analyzeOil();
  }
}

function stampPaddleStroke(targetCtx, x0, y0, x1, y1, fillStyle, compositeOp) {
  const geom = app.geom;
  const ptr = app.ptr;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const splay = Math.max(0, Math.min(1, ptr.splay));
  const halfW = geom.nailW * (0.18 + splay * 0.035);
  const stampLen = geom.nailW * 0.20;
  const topH = stampLen * 0.48;
  const botH = stampLen * 0.52;
  const steps = Math.max(1, Math.ceil(dist / 4.5));
  const rot = ptr.angle * 0.30;

  targetCtx.save();
  targetCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  tracePaintableRegion(targetCtx);
  targetCtx.clip();
  targetCtx.globalCompositeOperation = compositeOp || "source-over";
  targetCtx.fillStyle = fillStyle;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    targetCtx.save();
    targetCtx.translate(px, py);
    targetCtx.rotate(rot);
    targetCtx.beginPath();
    targetCtx.moveTo(-halfW * 0.72, botH * 0.78);
    targetCtx.quadraticCurveTo(-halfW * 1.02, 0, -halfW * 0.88, -topH * 0.42);
    targetCtx.quadraticCurveTo(0, -topH * 1.24, halfW * 0.88, -topH * 0.42);
    targetCtx.quadraticCurveTo(halfW * 1.02, 0, halfW * 0.72, botH * 0.78);
    targetCtx.quadraticCurveTo(0, botH * 1.06, -halfW * 0.72, botH * 0.78);
    targetCtx.closePath();
    targetCtx.fill();
    targetCtx.restore();
  }
  targetCtx.restore();
}

function applyPolish(x0, y0, x1, y1) {
  if (app.activeTool === "top_shiny" || app.activeTool === "top_matte") {
    if (!app.layerHas.shiny && !app.layerHas.matte) {
      app.topFloodPending = false;
    }
    if (!app.topFloodPending && (mayTouchTopSkin(x0, y0) || mayTouchTopSkin(x1, y1))) {
      app.topFloodPending = true;
    }

    stampPaddleStroke(layers.wetCtx, x0, y0, x1, y1, "#ffffff", "source-over");
    app.layerHas.wet = true;
    if (app.activeTool === "top_shiny") {
      stampPaddleStroke(layers.shinyCtx, x0, y0, x1, y1, "#ffffff", "source-over");
      app.layerHas.shiny = true;
      if (app.layerHas.matte) {
        stampPaddleStroke(layers.matteCtx, x0, y0, x1, y1, "#ffffff", "destination-out");
      }
    } else {
      stampPaddleStroke(layers.matteCtx, x0, y0, x1, y1, "#ffffff", "source-over");
      app.layerHas.matte = true;
      if (app.layerHas.shiny) {
        stampPaddleStroke(layers.shinyCtx, x0, y0, x1, y1, "#ffffff", "destination-out");
      }
    }
  } else {
    const fill = (app.activeTool === "base") ? BASE_COAT.rgba : app.activePolish.hex;
    stampPaddleStroke(layers.wetCtx, x0, y0, x1, y1, fill, "source-over");
    app.layerHas.wet = true;
  }

  markRenderDirty();

  const now = performance.now();
  if (now - app.lastAnalyzeAt >= ANALYZE_MS) {
    app.lastAnalyzeAt = now;
    analyzeWet(false);
    if (getStep() === "top") app.topFloodPending = app.nailData.metrics.flooded;
  }
}

function eraseChiselStroke(targetCtx, x0, y0, x1, y1, rx, ry, chiselAngle, steps) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  targetCtx.save();
  targetCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  targetCtx.globalCompositeOperation = "destination-out";
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    targetCtx.beginPath();
    targetCtx.ellipse(px, py, rx, ry, chiselAngle, 0, Math.PI * 2);
    targetCtx.fill();
  }
  targetCtx.restore();
}

function applyAcetone(x0, y0, x1, y1) {
  if (getStep() === "acrylic") {
    applyAcrylicCuticleWipe(x0, y0, x1, y1, false);
    return;
  }

  const geom = app.geom;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const rx = Math.max(3.8, geom.nailW * 0.032);
  const ry = Math.max(2.1, geom.nailW * 0.018);
  const chiselAngle = -0.62 + app.ptr.angle * 0.25;
  const steps = Math.max(1, Math.ceil(dist / 1.4));

  if (app.layerHas.wet) {
    eraseChiselStroke(layers.wetCtx, x0, y0, x1, y1, rx, ry, chiselAngle, steps);
  }

  if (getStep() === "top") {
    if (app.layerHas.shiny) eraseChiselStroke(layers.shinyCtx, x0, y0, x1, y1, rx, ry, chiselAngle, steps);
    if (app.layerHas.matte) eraseChiselStroke(layers.matteCtx, x0, y0, x1, y1, rx, ry, chiselAngle, steps);
  }

  markRenderDirty();

  if (app.acetoneSheen.length > 26) app.acetoneSheen.shift();
  app.acetoneSheen.push({ x: x1, y: y1, r: rx * 0.95, life: 1.0 });

  const now = performance.now();
  if (now - app.lastAnalyzeAt >= ANALYZE_MS) {
    app.lastAnalyzeAt = now;
    analyzeWet(true);
    if (getStep() === "top") app.topFloodPending = app.nailData.metrics.flooded;
  }
}

/* =========================================================================
   POINTER EVENTS ("HOLD CAP" VERTICAL OFFSET + DIRECT POT TAPS)
   ========================================================================= */
export function getToolOffset() {
  const nw = app.geom.nailW;
  const tool = app.activeTool;
  if (tool === "tip") {
    return { x: 0, y: 0 };
  }
  if (tool === "pusher") {
    return { x: 0, y: -Math.round(Math.max(95, Math.min(115, nw * 0.88))) };
  }
  if (tool === "file") {
    return { x: 0, y: -Math.round(nw * 0.42) };
  }
  if (tool === "buffer") {
    return { x: 0, y: -Math.round(Math.max(76, Math.min(92, nw * 0.68))) };
  }
  if (tool === "kolinsky") {
    return { x: 0, y: -Math.round(Math.max(92, Math.min(114, nw * 0.86))) };
  }
  if (tool === "glue" || tool === "primer" || tool === "clean" || tool === "oil_dropper") {
    return { x: 0, y: -Math.round(Math.max(88, Math.min(108, nw * 0.82))) };
  }
  if (tool === "oil_massage") {
    return { x: 0, y: -Math.round(Math.max(65, Math.min(80, nw * 0.58))) };
  }
  return {
    x: 0,
    y: -Math.round(Math.max(98, Math.min(118, nw * 0.90)))
  };
}

function getPoint(e) {
  const rect = dom.canvas.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

export function onPointerDown(e) {
  if (isBusy() || getStep() === "complete") return;
  const ptr = app.ptr;
  if (ptr.down && ptr.id !== e.pointerId) return;

  const pt = getPoint(e);
  const step = getStep();

  // Direct-tap corner pots during Acrylic sculpting (zero vertical offset)
  if (step === "acrylic") {
    const potHit = hitTestPot(pt);
    if (potHit) {
      potGestureActive = true;
      ptr.down = true;
      ptr.visible = false;
      ptr.id = e.pointerId;
      ptr.rawX = pt.x;
      ptr.rawY = pt.y;
      app.idleAlpha = 0;
      try { dom.canvas.setPointerCapture(e.pointerId); } catch (err) {}
      handlePotPress(potHit, performance.now());
      return;
    }
  }

  if (app.activeTool === "tip") {
    if (!beginTipDrag(pt)) return;
    ptr.down = true;
    ptr.visible = false;
    ptr.id = e.pointerId;
    ptr.rawX = pt.x;
    ptr.rawY = pt.y;
    app.idleAlpha = 0;
    try { dom.canvas.setPointerCapture(e.pointerId); } catch (err) {}
    hooks.pushUndo();
    return;
  }

  const off = getToolOffset();

  ptr.down = true;
  ptr.visible = true;
  ptr.id = e.pointerId;
  ptr.rawX = pt.x;
  ptr.rawY = pt.y;
  ptr.tipX = pt.x + off.x;
  ptr.tipY = pt.y + off.y;
  ptr.lastX = ptr.tipX;
  ptr.lastY = ptr.tipY;
  ptr.vx = 0;
  ptr.vy = 0;
  ptr.angle = (app.activeTool === "file" && (isAcrylicMode() || step === "refine"))
    ? getFileEdgeAngle(ptr.tipX, ptr.tipY)
    : 0;
  ptr.splay = (app.activeTool === "kolinsky") ? 0.45 : (isBrushTool(app.activeTool) ? 0.20 : 0);
  ptr.bend = 0;
  app.idleAlpha = 0;

  try { dom.canvas.setPointerCapture(e.pointerId); } catch (err) {}

  if (step === "acrylic" && app.activeTool === "kolinsky") {
    const ac = app.acrylic;
    const allZonesDone = ac.activeZone >= ac.zoneCount && app.nailData.metrics.acrylic >= 0.90;
    const hasLiveBead = !!(ac.liveBead && ac.liveBead.volume > 0.04);
    workingLiveBead = false;
    acrylicCleaningStroke = false;
    brushCarry = 0;

    if (ac.beadSize > 0.05) {
      hooks.pushUndo();
      placeAcrylicBead(ptr.tipX, ptr.tipY);
      return;
    }

    // Damp Kolinsky swipe cleans flooded cuticle/sidewall skin (with 100% interior nail protection)
    const onFloodSkin = isPointInCuticleSkin(ptr.tipX, ptr.tipY, hasLiveBead ? 0 : 8);
    if (ac.monomerLevel >= 0.10 && app.nailData.metrics.acrylicFlooded && (allZonesDone || onFloodSkin)) {
      hooks.pushUndo();
      acrylicCleaningStroke = true;
      applyAcrylicCuticleWipe(ptr.tipX, ptr.tipY, ptr.tipX, ptr.tipY, true);
      return;
    }

    // Pat or glide across the active zone bead
    if (hasLiveBead) {
      hooks.pushUndo();
      patLiveBead(ptr.tipX, ptr.tipY);
      workingLiveBead = true;
      return;
    }

    // All zones already done and clean
    if (allZonesDone) {
      showToast("Ready! Tap Set Acrylic");
      setTimeout(hideToast, 1500);
      resetIdle(180);
      hooks.updateUI();
      return;
    }

    // No bead on brush and no live bead on nail — coach clearly
    if (ac.monomerLevel < MONOMER_DIP_MIN) {
      ac.monomerLevel = 0.12;
      showToast("Tap monomer, then tap powder");
      setTimeout(hideToast, 1550);
    } else {
      showToast("Tap the powder jar to pick up a bead");
      setTimeout(hideToast, 1500);
    }
    resetIdle(180);
    hooks.updateUI();
    return;
  }

  hooks.pushUndo();

  if (app.activeTool === "glue") {
    glueWasDoneAtStrokeStart = app.nailData.phases.tip.glueDone;
    applyGlue(ptr.tipX, ptr.tipY, ptr.tipX, ptr.tipY);
  }
  else if (app.activeTool === "primer") applyPrimer(ptr.tipX, ptr.tipY, ptr.tipX, ptr.tipY);
  else if (app.activeTool === "buffer") applyBuff(ptr.tipX, ptr.tipY, ptr.tipX, ptr.tipY);
  else if (app.activeTool === "clean") applyAcetone(ptr.tipX, ptr.tipY, ptr.tipX, ptr.tipY);
  else if (app.activeTool === "oil_dropper") applyOilDrop(ptr.tipX, ptr.tipY);
  else if (app.activeTool === "oil_massage") applyOilMassage(ptr.tipX, ptr.tipY, ptr.tipX, ptr.tipY);
  else if (isBrushTool(app.activeTool)) applyPolish(ptr.tipX, ptr.tipY, ptr.tipX, ptr.tipY);
}

export function onPointerMove(e) {
  const ptr = app.ptr;
  if (isBusy() || getStep() === "complete") { ptr.visible = false; return; }
  if (!ptr.down || ptr.id !== e.pointerId) return;

  if (potGestureActive) return;

  const pt = getPoint(e);

  if (app.activeTool === "tip") {
    ptr.rawX = pt.x;
    ptr.rawY = pt.y;
    moveTipDrag(pt);
    return;
  }

  const off = getToolOffset();
  const targetX = pt.x + off.x;
  const targetY = pt.y + off.y;
  const isKolinsky = (app.activeTool === "kolinsky");
  const isPolish = isBrushTool(app.activeTool);
  const lerp = isKolinsky ? 0.86 : (isPolish ? 0.58 : 1.0);

  const nx = (lerp < 1) ? (ptr.tipX + (targetX - ptr.tipX) * lerp) : targetX;
  const ny = (lerp < 1) ? (ptr.tipY + (targetY - ptr.tipY) * lerp) : targetY;
  const dx = nx - ptr.tipX;
  const dy = ny - ptr.tipY;
  const spd = Math.hypot(dx, dy);

  ptr.rawX = pt.x;
  ptr.rawY = pt.y;
  ptr.lastX = ptr.tipX;
  ptr.lastY = ptr.tipY;
  ptr.tipX = nx;
  ptr.tipY = ny;
  ptr.vx = ptr.vx * 0.6 + dx * 0.4;
  ptr.vy = ptr.vy * 0.6 + dy * 0.4;

  const step = getStep();
  if (app.activeTool === "file" && (isAcrylicMode() || step === "refine")) {
    const edgeAngle = getFileEdgeAngle(nx, ny);
    ptr.angle += (edgeAngle - ptr.angle) * 0.22;
  } else {
    ptr.angle = Math.max(-0.45, Math.min(0.45, ptr.angle * 0.72 + dx * 0.016));
  }

  if (isPolish || isKolinsky) {
    const targetBend = Math.max(-5, Math.min(5, -ptr.vx * 0.42));
    ptr.bend = ptr.bend * 0.72 + targetBend * 0.28;
    const baseSplay = isKolinsky ? 0.45 : 0.20;
    const pullBoost = Math.max(0, dy) * 0.045 + spd * 0.032;
    const targetSplay = Math.max(baseSplay, Math.min(1.0, baseSplay + pullBoost));
    ptr.splay = ptr.splay * 0.74 + targetSplay * 0.26;
  } else {
    ptr.bend = 0;
    ptr.splay = ptr.splay * 0.75 + Math.min(1, spd / 16) * 0.25;
  }

  if (step === "acrylic" && isKolinsky) {
    if (acrylicCleaningStroke) {
      applyAcrylicCuticleWipe(ptr.lastX, ptr.lastY, ptr.tipX, ptr.tipY, true);
    } else if (workingLiveBead) {
      pullLiveBead(ptr.lastX, ptr.lastY, ptr.tipX, ptr.tipY);
    }
    return;
  }

  if (app.activeTool === "pusher") applyCuticlePush(ptr.tipX, ptr.tipY, dx, dy);
  else if (app.activeTool === "glue") applyGlue(ptr.lastX, ptr.lastY, ptr.tipX, ptr.tipY);
  else if (app.activeTool === "primer") applyPrimer(ptr.lastX, ptr.lastY, ptr.tipX, ptr.tipY);
  else if (app.activeTool === "file") applyFiling(ptr.tipX, ptr.tipY, dx, dy);
  else if (app.activeTool === "buffer") applyBuff(ptr.lastX, ptr.lastY, ptr.tipX, ptr.tipY);
  else if (app.activeTool === "clean") applyAcetone(ptr.lastX, ptr.lastY, ptr.tipX, ptr.tipY);
  else if (app.activeTool === "oil_dropper") applyOilDrop(ptr.tipX, ptr.tipY);
  else if (app.activeTool === "oil_massage") applyOilMassage(ptr.lastX, ptr.lastY, ptr.tipX, ptr.tipY);
  else if (isBrushTool(app.activeTool)) applyPolish(ptr.lastX, ptr.lastY, ptr.tipX, ptr.tipY);
}

export function onPointerUp(e) {
  const ptr = app.ptr;
  if (!ptr.down || ptr.id !== e.pointerId) return;

  if (potGestureActive) {
    potGestureActive = false;
    ptr.down = false;
    ptr.visible = false;
    ptr.id = null;
    resetIdle(420);
    return;
  }

  if (app.activeTool === "tip") {
    endTipDrag();
    ptr.down = false;
    ptr.visible = false;
    ptr.id = null;
    resetIdle(750);
    return;
  }

  if (isBrushTool(app.activeTool)) {
    const pt = getPoint(e);
    const off = getToolOffset();
    const liftX = pt.x + off.x;
    const liftY = pt.y + off.y;
    if (Math.hypot(liftX - ptr.tipX, liftY - ptr.tipY) > 0.5) {
      applyPolish(ptr.tipX, ptr.tipY, liftX, liftY);
    }
  }

  const wasAcrylicCleaning = acrylicCleaningStroke || app.activeTool === "clean";
  workingLiveBead = false;
  acrylicCleaningStroke = false;
  brushCarry = 0;

  ptr.down = false;
  ptr.visible = false;
  ptr.id = null;
  ptr.bend = 0;
  resetIdle(750);

  // Immediate final analysis on lift
  const step = getStep();
  if (step === "tip" && app.activeTool === "glue") {
    analyzeGlue();
    if (!glueWasDoneAtStrokeStart && app.nailData.phases.tip.glueDone && !app.nailData.phases.tip.placed) {
      app.activeTool = "tip";
      hooks.buildDock();
      hooks.updateUI();
      showToast("Glue ready — drag the tip onto the seam!");
      setTimeout(hideToast, 1900);
    }
  }
  else if (step === "primer") analyzePrimer();
  else if (step === "acrylic") {
    analyzeAcrylic(wasAcrylicCleaning);
  }
  else if (step === "buff") analyzeBuff();
  else if (step === "oil") analyzeOil();
  else if (isPolishStep(step)) {
    analyzeWet(app.activeTool === "clean");
    if (step === "top") app.topFloodPending = app.nailData.metrics.flooded;
  }
  else hooks.updateUI();
}
