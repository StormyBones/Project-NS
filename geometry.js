/* =========================================================================
   2-ZONE TAPERED NAIL GEOMETRY, GUIDED ACRYLIC ZONES & ANALYZERS (v1.1b4)
   ========================================================================= */

import {
  POLISHES,
  LENGTHS,
  CUTICLE_SEGS,
  EDGE_POINTS,
  ANALYZE_W,
  ANALYZE_H,
  ZONE_COMPLETE_TARGET,
  createCuticleBaseline,
  createRefineEdge,
  getPowderById,
  getAcrylicZones,
  layers,
  app,
  hooks,
  markRenderDirty,
  getStep,
  isPolishStep,
  isAcrylicMode,
  showToast,
  hideToast
} from "./state.js";

export function computeGeometry() {
  const geom = app.geom;
  const nailData = app.nailData;
  const minDim = Math.min(app.viewW, app.viewH);

  const isAcrylic = nailData.mode === "acrylic";
  const lenCfg = LENGTHS[nailData.length] || LENGTHS.medium;
  const lenMult = isAcrylic ? lenCfg.mult : 1.0;

  const baseNailW = Math.max(96, Math.min(152, minDim * 0.35));
  const baseBedLen = baseNailW * 1.24;
  const desiredNailLen = baseBedLen * lenMult;

  const topMargin = isAcrylic ? Math.max(32, app.viewH * 0.085) : Math.max(54, app.viewH * 0.24);
  const bottomReserve = Math.max(84, app.viewH * 0.21);
  const maxAllowedLen = Math.max(120, app.viewH - topMargin - bottomReserve);

  const camScale = desiredNailLen > maxAllowedLen
    ? Math.max(0.58, maxAllowedLen / desiredNailLen)
    : 1.0;

  geom.camScale = camScale;
  geom.cx = app.viewW * 0.5;
  geom.nailW = baseNailW * camScale;
  geom.bedLen = baseBedLen * camScale;
  geom.nailLen = geom.bedLen * lenMult;
  geom.extLen = Math.max(0, geom.nailLen - geom.bedLen);
  geom.fingerW = geom.nailW * 1.50;
  geom.nailCX = geom.cx;

  const idealTop = (app.viewH - geom.nailLen - bottomReserve * 0.45) * 0.44;
  geom.nailTopY = isAcrylic
    ? Math.max(30, Math.min(topMargin + 20, idealTop))
    : Math.max(54, app.viewH * 0.24);

  // Half-well tip seam sits on the lower third of the natural bed; taper starts at fingertip stress points
  geom.seamY = geom.nailTopY + geom.bedLen * 0.72;
  geom.taperStartY = geom.nailTopY + geom.bedLen * 0.94;

  const extraFilingRoom = geom.nailW * 0.44;
  geom.boxW = geom.nailW * 1.66;
  geom.boxH = geom.nailLen + geom.nailW * 0.36 + extraFilingRoom;
  geom.boxX = Math.max(0, geom.nailCX - geom.boxW * 0.5);
  geom.boxY = Math.max(0, geom.nailTopY - geom.nailW * 0.36);

  const pad = 10;
  const px0 = Math.max(0, Math.floor(geom.boxX - pad));
  const py0 = Math.max(0, Math.floor(geom.boxY - pad));
  const px1 = Math.min(app.viewW, Math.ceil(geom.boxX + geom.boxW + pad));
  const py1 = Math.min(app.viewH, Math.ceil(geom.boxY + geom.boxH + pad));
  geom.padX = px0;
  geom.padY = py0;
  geom.padW = Math.max(1, px1 - px0);
  geom.padH = Math.max(1, py1 - py0);

  // Bottom-corner monomer dappen dish (left) & acrylic powder jar (right)
  const potR = Math.round(Math.max(25, Math.min(34, minDim * 0.082)));
  const potMarginX = Math.round(Math.max(potR + 12, app.viewW * 0.115));
  const potY = Math.round(Math.max(geom.nailTopY + geom.bedLen * 0.55, app.viewH - potR - 26));
  app.pots.monomer.x = potMarginX;
  app.pots.monomer.y = potY;
  app.pots.monomer.r = potR;
  app.pots.powder.x = app.viewW - potMarginX;
  app.pots.powder.y = potY;
  app.pots.powder.r = potR;
}

/* Starting vertical rest offset for the draggable plastic tip in Step 2 */
export function getInitialTipOffsetY() {
  const geom = app.geom;
  const snappedBottom = geom.nailTopY + geom.nailLen + geom.nailW * 0.16;
  const avail = (app.viewH - 14) - snappedBottom;
  return Math.round(Math.max(36, Math.min(82, avail * 0.72)));
}

/* Shared curved half-well contact seam metrics */
export function getTipWellMetrics() {
  const geom = app.geom;
  return {
    sideY: geom.seamY - geom.nailW * 0.05,
    ctrlY: geom.seamY + geom.nailW * 0.11,
    midY:  geom.seamY + geom.nailW * 0.03
  };
}

/* Single shared boundary for cuticle/sidewall skin spills vs. Refine overhangs */
export function getAcrylicCuticleCutoffY() {
  return app.geom.taperStartY + 2;
}

/* =========================================================================
   GUIDED ACRYLIC SCULPTING ZONES (2 ON S, 3 ON M/L, 4 ON XL)
   ========================================================================= */
export function getAcrylicZoneBounds(zoneIndex) {
  const zones = getAcrylicZones();
  const idx = Math.max(0, Math.min(zones.length - 1, zoneIndex || 0));
  const z = zones[idx];
  const topY = app.geom.nailTopY;
  const len = app.geom.nailLen;
  const yTop = topY + z.y0 * len;
  const yBot = topY + z.y1 * len;
  return {
    index: idx,
    id: z.id,
    name: z.name,
    shortName: z.shortName,
    y0: z.y0,
    y1: z.y1,
    yTop,
    yBot,
    yMid: (yTop + yBot) * 0.5
  };
}

export function getAcrylicZoneDropPoint(zoneIndex) {
  const b = getAcrylicZoneBounds(zoneIndex);
  const span = b.yBot - b.yTop;
  let frac = 0.46;
  if (b.id === "cuticle") frac = 0.56;
  else if (b.id === "tip" || b.id === "edge" || b.id === "lower") frac = 0.40;
  return {
    x: app.geom.nailCX,
    y: b.yTop + span * frac
  };
}

/* Clips canvas strictly to the inner nail silhouette intersected with a zone band */
export function clipToAcrylicZone(c, zoneIndex, padY = 0) {
  const geom = app.geom;
  const b = getAcrylicZoneBounds(zoneIndex);
  traceNailPath(c, "target");
  c.clip();
  c.beginPath();
  c.rect(geom.boxX - 4, b.yTop - padY, geom.boxW + 8, (b.yBot - b.yTop) + padY * 2);
  c.clip();
}

/* Self-levels tiny inner pinholes inside a completed zone while leaving outer overhangs intact for Refine */
export function autoLevelAcrylicZone(zoneIndex, powderId) {
  const acrylicCtx = layers.acrylicCtx;
  const geom = app.geom;
  const powder = getPowderById(powderId || app.nailData.acrylicPowder || app.activePowder.id);
  const rgb = powder.rgb;
  const isClear = (powder.id === "clear");
  const fillAlpha = isClear ? 0.42 : 0.88;

  acrylicCtx.save();
  acrylicCtx.setTransform(app.dpr, 0, 0, app.dpr, 0, 0);
  clipToAcrylicZone(acrylicCtx, zoneIndex, 4);
  acrylicCtx.fillStyle = "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + fillAlpha.toFixed(2) + ")";
  acrylicCtx.fillRect(geom.boxX, geom.boxY, geom.boxW, geom.boxH);
  acrylicCtx.restore();

  app.layerHas.acrylic = true;
  markRenderDirty();
}

/* Shared natural-sized finger silhouette anchored to bedLen (never stretches with acrylics) */
export function traceFingerPath(c) {
  const geom = app.geom;
  const cx = geom.cx;
  const hw = geom.fingerW * 0.5;
  const curveStartY = geom.nailTopY + geom.bedLen * 0.54;
  const fingerTipY = geom.nailTopY + geom.bedLen + geom.nailW * 0.24;
  const ctrlDrop = geom.nailW * 0.11;

  c.beginPath();
  c.moveTo(cx - hw * 1.06, -12);
  c.lineTo(cx - hw, curveStartY);
  c.bezierCurveTo(
    cx - hw, fingerTipY + ctrlDrop,
    cx + hw, fingerTipY + ctrlDrop,
    cx + hw, curveStartY
  );
  c.lineTo(cx + hw * 1.06, -12);
  c.closePath();
}

/* Clean trimmed natural nail plate (used in Acrylic Cuticles & Tip/Glue before bonding) */
function getNaturalEdgeY(t) {
  const geom = app.geom;
  const u = (t - 0.5) * 2;
  const absU = Math.abs(u);
  const bottom = geom.nailTopY + geom.bedLen;
  return bottom - Math.pow(absU, 3.2) * geom.nailW * 0.14;
}

export function traceNaturalPlatePath(c) {
  const geom = app.geom;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const topY = geom.nailTopY;
  const archH = geom.nailW * 0.22;

  c.beginPath();
  c.moveTo(cx - hw, topY + archH);
  c.bezierCurveTo(
    cx - hw, topY - archH * 0.18,
    cx + hw, topY - archH * 0.18,
    cx + hw, topY + archH
  );
  c.lineTo(cx + hw, getNaturalEdgeY(1));
  for (let i = EDGE_POINTS - 2; i >= 0; i--) {
    const t = i / (EDGE_POINTS - 1);
    c.lineTo(cx - hw + t * geom.nailW, getNaturalEdgeY(t));
  }
  c.closePath();
}

/* Lower third of the natural nail plate where nail glue is brushed */
export function traceGlueZonePath(c) {
  const geom = app.geom;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const well = getTipWellMetrics();
  const lift = geom.nailW * 0.03;

  c.beginPath();
  c.moveTo(cx - hw, well.sideY - lift);
  c.quadraticCurveTo(cx, well.ctrlY - lift, cx + hw, well.sideY - lift);
  c.lineTo(cx + hw, getNaturalEdgeY(1));
  for (let i = EDGE_POINTS - 2; i >= 0; i--) {
    const t = i / (EDGE_POINTS - 1);
    c.lineTo(cx - hw + t * geom.nailW, getNaturalEdgeY(t));
  }
  c.closePath();
}

/* Exposed natural nail bed strictly above the half-well tip seam (Bond Primer zone) */
export function tracePrimerZonePath(c) {
  const geom = app.geom;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const topY = geom.nailTopY;
  const archH = geom.nailW * 0.22;
  const well = getTipWellMetrics();

  c.beginPath();
  c.moveTo(cx - hw, topY + archH);
  c.bezierCurveTo(
    cx - hw, topY - archH * 0.18,
    cx + hw, topY - archH * 0.18,
    cx + hw, topY + archH
  );
  c.lineTo(cx + hw, well.sideY);
  c.quadraticCurveTo(cx, well.ctrlY, cx - hw, well.sideY);
  c.closePath();
}

/* Smooth continuous cubic Bezier helpers for Almond & Stiletto */
function evalBezier1D(s, p0, p1, p2, p3) {
  const m = 1 - s;
  return m * m * m * p0 + 3 * m * m * s * p1 + 3 * m * s * s * p2 + s * s * s * p3;
}

function getCurveParams(shape) {
  if (shape === "almond") {
    return { a: 0.34, b: 0.30, c: 1.00 };
  }
  return { a: 0.22, b: 0.11, c: 0.82 };
}

function evalSidePoint(s, side, shape) {
  const geom = app.geom;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const stressY = geom.taperStartY;
  const bottom = geom.nailTopY + geom.nailLen;
  const H = Math.max(12, bottom - stressY);
  const { a, b, c } = getCurveParams(shape);

  const u = evalBezier1D(s, 1, 1, b, 0);
  const v = evalBezier1D(s, 0, a, c, 1);
  return {
    x: cx + side * hw * u,
    y: stressY + H * v
  };
}

export function getTipHalfWidth(shape) {
  const geom = app.geom;
  const hw = geom.nailW * 0.5;
  if (shape === "coffin") {
    const H = Math.max(12, (geom.nailTopY + geom.nailLen) - geom.taperStartY);
    const ratio = Math.max(0.50, Math.min(0.67, 0.72 - (H / Math.max(1, geom.nailW)) * 0.12));
    return hw * ratio;
  }
  if (shape === "almond")   return hw * 0.52;
  if (shape === "stiletto") return hw * 0.14;
  return hw;
}

/* Exact target nail half-width at any Y coordinate (lets Kolinsky putty taper naturally on Stiletto/Almond/Coffin) */
export function getNailHalfWidthAtY(y) {
  const geom = app.geom;
  const hw = geom.nailW * 0.5;
  if (!isAcrylicMode()) return hw;

  const stressY = geom.taperStartY;
  if (y <= stressY) return hw;

  const shape = app.nailData.shape;
  const bottom = geom.nailTopY + geom.nailLen;
  const H = Math.max(12, bottom - stressY);
  const vTarget = Math.max(0, Math.min(1, (y - stressY) / H));

  if (shape === "almond" || shape === "stiletto") {
    const { a, b, c } = getCurveParams(shape);
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 7; k++) {
      const mid = (lo + hi) * 0.5;
      const v = evalBezier1D(mid, 0, a, c, 1);
      if (v < vTarget) lo = mid;
      else hi = mid;
    }
    const s = (lo + hi) * 0.5;
    return hw * Math.max(0.14, evalBezier1D(s, 1, 1, b, 0));
  }

  if (shape === "coffin") {
    const tipHW = getTipHalfWidth("coffin");
    const cornerY = bottom - geom.nailW * 0.036;
    const u = Math.max(0, Math.min(1, (y - stressY) / Math.max(12, cornerY - stressY)));
    const ease = u < 0.14 ? (u * u) / 0.28 : (u - 0.07);
    const norm = ease / 0.93;
    return hw - norm * (hw - tipHW);
  }

  if (shape === "squoval" && vTarget > 0.82) {
    const k = (vTarget - 0.82) / 0.18;
    return hw * (1 - k * 0.18);
  }

  return hw;
}

/* Uncut straight-walled factory square plastic tip perimeter (t: 0 left stress -> 0.5 center -> 1 right stress) */
export function getRawAcrylicTipPoint(t) {
  const geom = app.geom;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const stressY = geom.taperStartY;
  const rawBottom = geom.nailTopY + geom.nailLen + geom.nailW * 0.15;

  if (t <= 0.30) {
    const u = t / 0.30;
    return { x: cx - hw, y: stressY + u * (rawBottom - stressY) };
  }
  if (t >= 0.70) {
    const u = (t - 0.70) / 0.30;
    return { x: cx + hw, y: rawBottom - u * (rawBottom - stressY) };
  }
  const u = (t - 0.30) / 0.40;
  return { x: (cx - hw) + u * (hw * 2), y: rawBottom };
}

/* Target acrylic perimeter matching t ∈ [0, 1] of getRawAcrylicTipPoint(t) */
function getTargetAcrylicTipPoint(t, shape) {
  const geom = app.geom;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const stressY = geom.taperStartY;
  const bottom = geom.nailTopY + geom.nailLen;

  if (shape === "almond" || shape === "stiletto") {
    if (t <= 0.50) {
      return evalSidePoint(t / 0.50, -1, shape);
    }
    return evalSidePoint((1 - t) / 0.50, 1, shape);
  }

  if (shape === "coffin") {
    const tipHW = getTipHalfWidth("coffin");
    const cornerY = bottom - geom.nailW * 0.036;

    if (t <= 0.30) {
      const u = t / 0.30;
      const ease = u < 0.14 ? (u * u) / 0.28 : (u - 0.07);
      const norm = ease / 0.93;
      return {
        x: (cx - hw) + norm * (hw - tipHW),
        y: stressY + u * (cornerY - stressY)
      };
    }
    if (t >= 0.70) {
      const u = (1 - t) / 0.30;
      const ease = u < 0.14 ? (u * u) / 0.28 : (u - 0.07);
      const norm = ease / 0.93;
      return {
        x: (cx + hw) - norm * (hw - tipHW),
        y: stressY + u * (cornerY - stressY)
      };
    }
    const u = (t - 0.30) / 0.40;
    const absU = Math.abs((u - 0.5) * 2);
    const bevel = absU > 0.82 ? Math.pow((absU - 0.82) / 0.18, 2) * geom.nailW * 0.036 : 0;
    return {
      x: (cx - tipHW) + u * (tipHW * 2),
      y: bottom - bevel
    };
  }

  // Acrylic Square & Squoval — straight sidewalls above cornerY match raw tip exactly
  const rawBottom = bottom + geom.nailW * 0.15;
  const cornerDrop = (shape === "square") ? geom.nailW * 0.055 : geom.nailW * 0.16;
  const cornerY = bottom - cornerDrop;

  if (t <= 0.30) {
    const rawY = stressY + (t / 0.30) * (rawBottom - stressY);
    return { x: cx - hw, y: Math.min(rawY, cornerY) };
  }
  if (t >= 0.70) {
    const rawY = rawBottom - ((t - 0.70) / 0.30) * (rawBottom - stressY);
    return { x: cx + hw, y: Math.min(rawY, cornerY) };
  }

  const u = (t - 0.30) / 0.40;
  const absU = Math.abs((u - 0.5) * 2);
  let y = bottom;
  if (shape === "square") {
    const sq = absU > 0.86 ? Math.pow((absU - 0.86) / 0.14, 2) * geom.nailW * 0.055 : 0;
    y = bottom - sq;
  } else {
    y = bottom - Math.pow(absU, 3.2) * geom.nailW * 0.16;
  }
  return { x: (cx - hw) + u * (hw * 2), y };
}

export function getTargetTipY(t, shape) {
  const geom = app.geom;
  const u = (t - 0.5) * 2;
  const absU = Math.abs(u);
  const bottom = geom.nailTopY + geom.nailLen;

  if (shape === "round") {
    const curve = Math.sqrt(Math.max(0, 1 - u * u));
    return bottom - geom.nailW * 0.28 * (1 - curve);
  }
  if (shape === "square") {
    const sq = absU > 0.86 ? Math.pow((absU - 0.86) / 0.14, 2) * geom.nailW * 0.055 : 0;
    return bottom - sq;
  }
  // Natural Squoval
  const sqv = Math.pow(absU, 3.2) * geom.nailW * 0.16;
  return bottom - sqv;
}

/* Unified parametric target point along the filing perimeter */
export function getTargetTipPoint(t, shape) {
  if (isAcrylicMode()) {
    return getTargetAcrylicTipPoint(t, shape);
  }
  const geom = app.geom;
  const hw = geom.nailW * 0.5;
  return {
    x: geom.nailCX - hw + t * (hw * 2),
    y: getTargetTipY(t, shape)
  };
}

export function getLiveTipPoint(t) {
  const geom = app.geom;
  const nailData = app.nailData;
  const shape = nailData.shape;

  const idxF = Math.max(0, Math.min(EDGE_POINTS - 1, t * (EDGE_POINTS - 1)));
  const i0 = Math.floor(idxF);
  const i1 = Math.min(EDGE_POINTS - 1, i0 + 1);
  const frac = idxF - i0;
  const extra = nailData.edgeY[i0] * (1 - frac) + nailData.edgeY[i1] * frac;

  if (isAcrylicMode()) {
    const tgt = getTargetAcrylicTipPoint(t, shape);
    const raw = getRawAcrylicTipPoint(t);
    return {
      x: tgt.x + (raw.x - tgt.x) * extra,
      y: tgt.y + (raw.y - tgt.y) * extra
    };
  }

  const base = getTargetTipPoint(t, shape);
  return {
    x: base.x,
    y: base.y + extra * geom.nailW * 0.85
  };
}

export function getLiveTipY(t) {
  return getLiveTipPoint(t).y;
}

/* Remaining visual pixel distance to shave at perimeter index i (File 1: Shape) */
export function getFilePointExcess(i) {
  const nailData = app.nailData;
  const t = i / (EDGE_POINTS - 1);
  if (isAcrylicMode()) {
    const rawPt = getRawAcrylicTipPoint(t);
    const tgtPt = getTargetAcrylicTipPoint(t, nailData.shape);
    const span = Math.hypot(rawPt.x - tgtPt.x, rawPt.y - tgtPt.y);
    return span * nailData.edgeY[i];
  }
  return nailData.edgeY[i] * app.geom.nailW * 0.85;
}

/* =========================================================================
   ACRYLIC OVERHANG & FILE 2 (REFINE) PERIMETER HELPERS
   ========================================================================= */
function getRefineMaxBulgePx() {
  return app.geom.nailW * 0.13;
}

/* Smooth taper at stress-point ends AND at sharp pointed tips (keeps Stiletto razor-sharp) */
function getRefineTaper(t, shape) {
  const endTaper = Math.min(1, t / 0.10, (1 - t) / 0.10);
  if (shape === "stiletto") {
    const tipDist = Math.abs(t - 0.5);
    if (tipDist < 0.10) {
      const k = tipDist / 0.10;
      return endTaper * (0.38 + 0.62 * k * k);
    }
  } else if (shape === "almond") {
    const tipDist = Math.abs(t - 0.5);
    if (tipDist < 0.08) {
      const k = tipDist / 0.08;
      return endTaper * (0.76 + 0.24 * k);
    }
  }
  return endTaper;
}

function getRefineOutwardNormal(t, shape) {
  const dt = 0.032;

  // Keep pointed-tip tangents one-sided so the normal never flips or blunts the apex
  if (shape === "stiletto" || shape === "almond") {
    if (Math.abs(t - 0.5) < 0.004) {
      return { nx: 0, ny: 1 };
    }
    let t0, t1;
    if (t < 0.5) {
      t0 = Math.max(0, t - dt);
      t1 = Math.min(0.5, t + dt);
    } else {
      t0 = Math.max(0.5, t - dt);
      t1 = Math.min(1, t + dt);
    }
    const p0 = getTargetAcrylicTipPoint(t0, shape);
    const p1 = getTargetAcrylicTipPoint(t1, shape);
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy);
    if (len >= 0.5) {
      return { nx: -dy / len, ny: dx / len };
    }
    return { nx: 0, ny: 1 };
  }

  const p0 = getTargetAcrylicTipPoint(Math.max(0, t - dt), shape);
  const p1 = getTargetAcrylicTipPoint(Math.min(1, t + dt), shape);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy);
  if (len >= 0.5) {
    return { nx: -dy / len, ny: dx / len };
  }
  const pt = getTargetAcrylicTipPoint(t, shape);
  const rx = pt.x - app.geom.nailCX;
  const ry = pt.y - (app.geom.taperStartY - app.geom.nailW * 0.2);
  const rLen = Math.max(1, Math.hypot(rx, ry));
  return { nx: rx / rLen, ny: ry / rLen };
}

function getRefineOuterLimitPoint(t, shape) {
  const tgt = getTargetAcrylicTipPoint(t, shape);
  const n = getRefineOutwardNormal(t, shape);
  const d = getRefineMaxBulgePx() * getRefineTaper(t, shape);
  return { x: tgt.x + n.nx * d, y: tgt.y + n.ny * d };
}

export function getRefineTipPoint(t) {
  const nailData = app.nailData;
  const shape = nailData.shape;
  const tgt = getTargetAcrylicTipPoint(t, shape);
  const n = getRefineOutwardNormal(t, shape);

  const idxF = Math.max(0, Math.min(EDGE_POINTS - 1, t * (EDGE_POINTS - 1)));
  const i0 = Math.floor(idxF);
  const i1 = Math.min(EDGE_POINTS - 1, i0 + 1);
  const frac = idxF - i0;
  const extra = nailData.refineEdge[i0] * (1 - frac) + nailData.refineEdge[i1] * frac;
  const d = getRefineMaxBulgePx() * getRefineTaper(t, shape) * extra;

  return { x: tgt.x + n.nx * d, y: tgt.y + n.ny * d };
}

export function getRefinePointExcess(i) {
  const t = i / (EDGE_POINTS - 1);
  return getRefineMaxBulgePx() * getRefineTaper(t, app.nailData.shape) * app.nailData.refineEdge[i];
}

/* Measure where sculpted acrylic actually bulged past sidewalls/tip to drive File 2 (Refine) */
export function buildRefineEdgeFromAcrylic() {
  const nailData = app.nailData;
  const shape = nailData.shape;
  const geom = app.geom;
  const base = createRefineEdge();

  // Subtle organic phase offset so natural minimum roughness varies slightly each set
  const phaseA = Math.random() * Math.PI * 2;
  const phaseB = Math.random() * Math.PI * 2;
  for (let k = 0; k < EDGE_POINTS; k++) {
    const t = k / (EDGE_POINTS - 1);
    const jitter = 0.06 * Math.sin(t * Math.PI * 6.0 + phaseA) + 0.05 * Math.cos(t * Math.PI * 9.5 + phaseB);
    base[k] = Math.max(0.18, Math.min(0.48, base[k] + jitter));
  }

  if (!layers.acrylicCanvas || layers.acrylicCanvas.width < 1 || layers.acrylicCanvas.height < 1) {
    nailData.refineRawEdge = base.slice();
    nailData.refineEdge = base.slice();
    nailData.metrics.refine = 0;
    app.fileGlint.played = false;
    return;
  }

  try {
    const dpr = app.dpr;
    const acrylicCanvas = layers.acrylicCanvas;
    const sx = Math.max(0, Math.floor(geom.boxX * dpr));
    const sy = Math.max(0, Math.floor(geom.boxY * dpr));
    const sw = Math.max(1, Math.min(acrylicCanvas.width - sx, Math.ceil(geom.boxW * dpr)));
    const sh = Math.max(1, Math.min(acrylicCanvas.height - sy, Math.ceil(geom.boxH * dpr)));

    const analyzeCtx = layers.analyzeCtx;
    analyzeCtx.setTransform(1, 0, 0, 1, 0, 0);
    analyzeCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    analyzeCtx.drawImage(acrylicCanvas, sx, sy, sw, sh, 0, 0, ANALYZE_W, ANALYZE_H);
    const px = analyzeCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;

    const maxBulge = getRefineMaxBulgePx();
    const raw = new Array(EDGE_POINTS);

    for (let i = 0; i < EDGE_POINTS; i++) {
      const t = i / (EDGE_POINTS - 1);
      const taper = getRefineTaper(t, shape);
      if (taper < 0.05) {
        raw[i] = 0;
        continue;
      }
      const tgt = getTargetAcrylicTipPoint(t, shape);
      const n = getRefineOutwardNormal(t, shape);
      let measured = 0;

      for (let s = 1; s <= 8; s++) {
        const frac = s / 8;
        const dist = maxBulge * taper * frac;
        const wx = tgt.x + n.nx * dist;
        const wy = tgt.y + n.ny * dist;
        const ax = Math.round(((wx - geom.boxX) / Math.max(1, geom.boxW)) * (ANALYZE_W - 1));
        const ay = Math.round(((wy - geom.boxY) / Math.max(1, geom.boxH)) * (ANALYZE_H - 1));
        if (ax >= 0 && ax < ANALYZE_W && ay >= 0 && ay < ANALYZE_H) {
          const aIdx = (ay * ANALYZE_W + ax) * 4 + 3;
          if (px[aIdx] > 36) measured = frac;
        }
      }
      raw[i] = Math.max(base[i], Math.min(1.0, measured));
    }

    const smoothed = new Array(EDGE_POINTS);
    for (let i = 0; i < EDGE_POINTS; i++) {
      const prev = raw[Math.max(0, i - 1)];
      const cur = raw[i];
      const next = raw[Math.min(EDGE_POINTS - 1, i + 1)];
      smoothed[i] = prev * 0.22 + cur * 0.56 + next * 0.22;
    }

    nailData.refineRawEdge = smoothed.slice();
    nailData.refineEdge = smoothed.slice();
  } catch (err) {
    nailData.refineRawEdge = base.slice();
    nailData.refineEdge = base.slice();
  }

  nailData.metrics.refine = 0;
  app.fileGlint.played = false;
}

/* Sculptable acrylic region: smooth fingertip-skin curve into stress points (no horizontal shelf) + Refine overhangs */
export function traceAcrylicSculptRegion(c) {
  const geom = app.geom;
  const shape = app.nailData.shape;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const fingerHW = geom.fingerW * 0.5;
  const leftEdgeX = cx - hw;
  const rightEdgeX = cx + hw;
  const leftSkinX = cx - fingerHW;
  const rightSkinX = cx + fingerHW;
  const topBoxY = geom.boxY;
  const skinCurveStartY = geom.nailTopY + geom.bedLen * 0.62;
  const stressY = geom.taperStartY;
  const ctrlY = stressY - geom.nailW * 0.06;

  c.beginPath();
  c.moveTo(leftSkinX, topBoxY);
  c.lineTo(rightSkinX, topBoxY);
  c.lineTo(rightSkinX, skinCurveStartY);
  c.quadraticCurveTo(rightSkinX, ctrlY, rightEdgeX, stressY);

  for (let i = EDGE_POINTS - 1; i >= 0; i--) {
    const pt = getRefineOuterLimitPoint(i / (EDGE_POINTS - 1), shape);
    c.lineTo(pt.x, pt.y);
  }

  c.quadraticCurveTo(leftSkinX, ctrlY, leftSkinX, skinCurveStartY);
  c.closePath();
}

/* Draggable translucent half-well plastic tip form (offsetX/Y = 0 when snapped) */
export function traceTipFormPath(c, ox = 0, oy = 0, mode = "live") {
  const geom = app.geom;
  const shape = app.nailData.shape;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const well = getTipWellMetrics();

  c.beginPath();
  c.moveTo(cx - hw + ox, well.sideY + oy);
  c.quadraticCurveTo(cx + ox, well.ctrlY + oy, cx + hw + ox, well.sideY + oy);

  for (let i = EDGE_POINTS - 1; i >= 0; i--) {
    const t = i / (EDGE_POINTS - 1);
    const pt = (mode === "live") ? getLiveTipPoint(t)
             : (mode === "refine") ? getRefineTipPoint(t)
             : getTargetTipPoint(t, shape);
    c.lineTo(pt.x + ox, pt.y + oy);
  }
  c.closePath();
}

export function traceNailPath(c, mode) {
  const geom = app.geom;
  const nailData = app.nailData;
  const shape = nailData.shape;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const topY = geom.nailTopY;
  const archH = geom.nailW * 0.22;

  c.beginPath();
  c.moveTo(cx - hw, topY + archH);
  c.bezierCurveTo(
    cx - hw, topY - archH * 0.18,
    cx + hw, topY - archH * 0.18,
    cx + hw, topY + archH
  );

  for (let i = EDGE_POINTS - 1; i >= 0; i--) {
    const t = i / (EDGE_POINTS - 1);
    const pt = (mode === "live") ? getLiveTipPoint(t)
             : (mode === "refine") ? getRefineTipPoint(t)
             : getTargetTipPoint(t, shape);
    c.lineTo(pt.x, pt.y);
  }
  c.closePath();
}

export function tracePaintableRegion(c) {
  const geom = app.geom;
  const shape = app.nailData.shape;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const fingerHW = geom.fingerW * 0.5;
  const leftEdgeX = cx - hw;
  const rightEdgeX = cx + hw;
  const leftSkinX = cx - fingerHW;
  const rightSkinX = cx + fingerHW;
  const topBoxY = geom.boxY;
  const bedSidewallY = geom.nailTopY + geom.bedLen * 0.92;

  if (isAcrylicMode()) {
    c.beginPath();
    c.moveTo(leftSkinX, topBoxY);
    c.lineTo(rightSkinX, topBoxY);
    c.lineTo(rightSkinX, bedSidewallY);
    c.lineTo(rightEdgeX, bedSidewallY);
    for (let i = EDGE_POINTS - 1; i >= 0; i--) {
      const pt = getTargetTipPoint(i / (EDGE_POINTS - 1), shape);
      c.lineTo(pt.x, pt.y);
    }
    c.lineTo(leftEdgeX, bedSidewallY);
    c.lineTo(leftSkinX, bedSidewallY);
    c.closePath();
    return;
  }

  const leftCorner = getTargetTipPoint(0, shape);
  const rightCorner = getTargetTipPoint(1, shape);
  const leftSidewallBottomY = Math.min(leftCorner.y, bedSidewallY);
  const rightSidewallBottomY = Math.min(rightCorner.y, bedSidewallY);

  c.beginPath();
  c.moveTo(leftSkinX, topBoxY);
  c.lineTo(rightSkinX, topBoxY);
  c.lineTo(rightSkinX, rightSidewallBottomY);
  c.lineTo(rightEdgeX, rightSidewallBottomY);
  c.lineTo(rightCorner.x, rightCorner.y);
  for (let i = EDGE_POINTS - 2; i >= 0; i--) {
    const pt = getTargetTipPoint(i / (EDGE_POINTS - 1), shape);
    c.lineTo(pt.x, pt.y);
  }
  c.lineTo(leftEdgeX, leftSidewallBottomY);
  c.lineTo(leftSkinX, leftSidewallBottomY);
  c.closePath();
}

export function buildMasks() {
  try {
    const maskCtx = layers.maskCtx;
    const geom = app.geom;

    maskCtx.setTransform(1, 0, 0, 1, 0, 0);
    maskCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);

    const sx = ANALYZE_W / Math.max(1, geom.boxW);
    const sy = ANALYZE_H / Math.max(1, geom.boxH);

    // 1. Exact nail interior
    maskCtx.save();
    maskCtx.scale(sx, sy);
    maskCtx.translate(-geom.boxX, -geom.boxY);
    traceNailPath(maskCtx, "target");
    maskCtx.fillStyle = "#ffffff";
    maskCtx.fill();
    maskCtx.restore();
    const innerPx = maskCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;

    // 2. Slightly dilated nail (border tolerance for flood)
    maskCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    maskCtx.save();
    maskCtx.scale(sx, sy);
    maskCtx.translate(-geom.boxX, -geom.boxY);
    traceNailPath(maskCtx, "target");
    maskCtx.fillStyle = "#ffffff";
    maskCtx.fill();
    maskCtx.lineWidth = 5.2;
    maskCtx.strokeStyle = "#ffffff";
    maskCtx.stroke();
    maskCtx.restore();
    const dilatedPx = maskCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;

    // 3. Actual finger skin silhouette (anchored to bedLen)
    maskCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    maskCtx.save();
    maskCtx.scale(sx, sy);
    maskCtx.translate(-geom.boxX, -geom.boxY);
    traceFingerPath(maskCtx);
    maskCtx.fillStyle = "#ffffff";
    maskCtx.fill();
    maskCtx.restore();
    const fingerPx = maskCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;

    // 4. Cuticle & bed-sidewall oil border ring (strictly above natural free-edge line)
    maskCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    maskCtx.save();
    maskCtx.scale(sx, sy);
    maskCtx.translate(-geom.boxX, -geom.boxY);
    maskCtx.beginPath();
    maskCtx.rect(geom.boxX, geom.boxY, geom.boxW, (geom.nailTopY + geom.bedLen * 0.86) - geom.boxY);
    maskCtx.clip();
    traceNailPath(maskCtx, "target");
    maskCtx.lineWidth = Math.max(22, geom.nailW * 0.22);
    maskCtx.strokeStyle = "#ffffff";
    maskCtx.stroke();
    maskCtx.restore();
    const oilRingPx = maskCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;

    // 5. Acrylic tip glue zone (lower third of natural nail plate) & Bond primer zone
    let gluePx = null;
    let primerPx = null;
    const acrylicMode = isAcrylicMode();
    const zones = acrylicMode ? getAcrylicZones() : [];
    app.acrylicZoneMaskIndices = zones.map(() => []);

    if (acrylicMode) {
      maskCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
      maskCtx.save();
      maskCtx.scale(sx, sy);
      maskCtx.translate(-geom.boxX, -geom.boxY);
      traceGlueZonePath(maskCtx);
      maskCtx.fillStyle = "#ffffff";
      maskCtx.fill();
      maskCtx.restore();
      gluePx = maskCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;

      maskCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
      maskCtx.save();
      maskCtx.scale(sx, sy);
      maskCtx.translate(-geom.boxX, -geom.boxY);
      tracePrimerZonePath(maskCtx);
      maskCtx.fillStyle = "#ffffff";
      maskCtx.fill();
      maskCtx.restore();
      primerPx = maskCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;
    }

    app.nailMaskIndices = [];
    app.skinMaskIndices = [];
    app.cuticleBorderMaskIndices = [];
    app.glueZoneMaskIndices = [];
    app.primerZoneMaskIndices = [];

    for (let p = 0; p < ANALYZE_W * ANALYZE_H; p++) {
      const aIdx = p * 4 + 3;
      if (innerPx[aIdx] > 128) {
        app.nailMaskIndices.push(aIdx);
        if (acrylicMode && zones.length > 0) {
          const gy = Math.floor(p / ANALYZE_W);
          const wy = geom.boxY + (gy / ANALYZE_H) * geom.boxH;
          const normY = Math.max(0, Math.min(1, (wy - geom.nailTopY) / Math.max(1, geom.nailLen)));
          let assigned = zones.length - 1;
          for (let z = 0; z < zones.length; z++) {
            if (normY >= zones[z].y0 && normY <= zones[z].y1) {
              assigned = z;
              break;
            }
          }
          app.acrylicZoneMaskIndices[assigned].push(aIdx);
        }
      } else if (fingerPx[aIdx] > 128) {
        if (dilatedPx[aIdx] < 64) app.skinMaskIndices.push(aIdx);
        if (oilRingPx[aIdx] > 128) app.cuticleBorderMaskIndices.push(aIdx);
      }
      if (gluePx && gluePx[aIdx] > 128) app.glueZoneMaskIndices.push(aIdx);
      if (primerPx && primerPx[aIdx] > 128) app.primerZoneMaskIndices.push(aIdx);
    }
  } catch (err) {}
}

export function recalcCuticles() {
  const base = createCuticleBaseline();
  let sumBase = 0;
  let sumCur = 0;
  for (let i = 0; i < CUTICLE_SEGS; i++) {
    sumBase += base[i];
    sumCur += app.nailData.cuticleSegs[i];
  }
  app.nailData.metrics.cuticles = sumBase > 0 ? Math.max(0, Math.min(1, 1 - sumCur / sumBase)) : 1;
  return app.nailData.metrics.cuticles;
}

export function recalcFile() {
  const nailData = app.nailData;
  let sumRaw = 0;
  let sumCur = 0;

  if (isAcrylicMode()) {
    const shape = nailData.shape;
    for (let i = 0; i < EDGE_POINTS; i++) {
      const t = i / (EDGE_POINTS - 1);
      const rawPt = getRawAcrylicTipPoint(t);
      const tgtPt = getTargetAcrylicTipPoint(t, shape);
      const span = Math.hypot(rawPt.x - tgtPt.x, rawPt.y - tgtPt.y);
      if (span < 0.75) continue;
      sumRaw += span * nailData.rawEdgeY[i];
      sumCur += span * nailData.edgeY[i];
    }
  } else {
    for (let i = 0; i < EDGE_POINTS; i++) {
      sumRaw += nailData.rawEdgeY[i];
      sumCur += nailData.edgeY[i];
    }
  }

  const prog = sumRaw > 0 ? Math.max(0, Math.min(1, 1 - sumCur / sumRaw)) : 1;
  nailData.metrics.file = prog;
  if (prog >= 0.93 && !app.fileGlint.played && getStep() === "file") {
    app.fileGlint.played = true;
    app.fileGlint.active = true;
    app.fileGlint.start = performance.now();
  }
  return prog;
}

export function recalcRefine() {
  const nailData = app.nailData;
  const maxBulge = getRefineMaxBulgePx();
  const shape = nailData.shape;
  let sumRaw = 0;
  let sumCur = 0;

  for (let i = 0; i < EDGE_POINTS; i++) {
    const t = i / (EDGE_POINTS - 1);
    const span = maxBulge * getRefineTaper(t, shape);
    if (span < 0.75) continue;
    sumRaw += span * nailData.refineRawEdge[i];
    sumCur += span * nailData.refineEdge[i];
  }

  const prog = sumRaw > 0 ? Math.max(0, Math.min(1, 1 - sumCur / sumRaw)) : 1;
  nailData.metrics.refine = prog;
  if (prog >= 0.93 && !app.fileGlint.played && getStep() === "refine") {
    app.fileGlint.played = true;
    app.fileGlint.active = true;
    app.fileGlint.start = performance.now();
  }
  return prog;
}

export function analyzeGlue() {
  try {
    if (getStep() !== "tip") return;
    const glueCanvas = layers.glueCanvas;
    if (glueCanvas.width < 1 || glueCanvas.height < 1) return;

    const geom = app.geom;
    const dpr = app.dpr;
    const sx = Math.max(0, Math.floor(geom.boxX * dpr));
    const sy = Math.max(0, Math.floor(geom.boxY * dpr));
    const sw = Math.max(1, Math.min(glueCanvas.width - sx, Math.ceil(geom.boxW * dpr)));
    const sh = Math.max(1, Math.min(glueCanvas.height - sy, Math.ceil(geom.boxH * dpr)));

    const analyzeCtx = layers.analyzeCtx;
    analyzeCtx.setTransform(1, 0, 0, 1, 0, 0);
    analyzeCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    analyzeCtx.drawImage(glueCanvas, sx, sy, sw, sh, 0, 0, ANALYZE_W, ANALYZE_H);

    const px = analyzeCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;
    const total = app.glueZoneMaskIndices.length;
    let covered = 0;
    let missN = 0;
    let missX = 0;
    let missY = 0;

    for (let i = 0; i < total; i++) {
      const aIdx = app.glueZoneMaskIndices[i];
      if (px[aIdx] > 42) {
        covered++;
      } else {
        const pIdx = aIdx >> 2;
        missN++;
        missX += pIdx % ANALYZE_W;
        missY += Math.floor(pIdx / ANALYZE_W);
      }
    }

    const prog = total > 0 ? Math.min(1, covered / total) : 0;
    app.nailData.metrics.glue = prog;
    if (!app.ptr.down) {
      app.nailData.phases.tip.glueDone = (prog >= 0.78) || app.nailData.phases.tip.placed;
    }

    if (missN > 8) {
      app.targets.glueX = geom.boxX + ((missX / missN) / ANALYZE_W) * geom.boxW;
      app.targets.glueY = geom.boxY + ((missY / missN) / ANALYZE_H) * geom.boxH;
      app.targets.hasGlue = true;
    } else {
      app.targets.hasGlue = false;
    }
    hooks.updateUI();
  } catch (err) {}
}

export function analyzePrimer() {
  try {
    if (getStep() !== "primer") return;
    const primerCanvas = layers.primerCanvas;
    if (primerCanvas.width < 1 || primerCanvas.height < 1) return;

    const geom = app.geom;
    const dpr = app.dpr;
    const sx = Math.max(0, Math.floor(geom.boxX * dpr));
    const sy = Math.max(0, Math.floor(geom.boxY * dpr));
    const sw = Math.max(1, Math.min(primerCanvas.width - sx, Math.ceil(geom.boxW * dpr)));
    const sh = Math.max(1, Math.min(primerCanvas.height - sy, Math.ceil(geom.boxH * dpr)));

    const analyzeCtx = layers.analyzeCtx;
    analyzeCtx.setTransform(1, 0, 0, 1, 0, 0);
    analyzeCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    analyzeCtx.drawImage(primerCanvas, sx, sy, sw, sh, 0, 0, ANALYZE_W, ANALYZE_H);

    const px = analyzeCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;
    const total = app.primerZoneMaskIndices.length;
    let covered = 0;
    let missN = 0;
    let missX = 0;
    let missY = 0;

    for (let i = 0; i < total; i++) {
      const aIdx = app.primerZoneMaskIndices[i];
      if (px[aIdx] > 42) {
        covered++;
      } else {
        const pIdx = aIdx >> 2;
        missN++;
        missX += pIdx % ANALYZE_W;
        missY += Math.floor(pIdx / ANALYZE_W);
      }
    }

    app.nailData.metrics.primer = total > 0 ? Math.min(1, covered / total) : 0;
    if (missN > 10) {
      app.targets.primerX = geom.boxX + ((missX / missN) / ANALYZE_W) * geom.boxW;
      app.targets.primerY = geom.boxY + ((missY / missN) / ANALYZE_H) * geom.boxH;
      app.targets.hasPrimer = true;
    } else {
      app.targets.hasPrimer = false;
    }
    hooks.updateUI();
  } catch (err) {}
}

export function analyzeAcrylic(wasCleaning = false) {
  try {
    if (getStep() !== "acrylic") return;
    const acrylicCanvas = layers.acrylicCanvas;
    if (!acrylicCanvas || acrylicCanvas.width < 1 || acrylicCanvas.height < 1) return;

    const geom = app.geom;
    const dpr = app.dpr;
    const sx = Math.max(0, Math.floor(geom.boxX * dpr));
    const sy = Math.max(0, Math.floor(geom.boxY * dpr));
    const sw = Math.max(1, Math.min(acrylicCanvas.width - sx, Math.ceil(geom.boxW * dpr)));
    const sh = Math.max(1, Math.min(acrylicCanvas.height - sy, Math.ceil(geom.boxH * dpr)));

    const analyzeCtx = layers.analyzeCtx;
    analyzeCtx.setTransform(1, 0, 0, 1, 0, 0);
    analyzeCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    analyzeCtx.drawImage(acrylicCanvas, sx, sy, sw, sh, 0, 0, ANALYZE_W, ANALYZE_H);

    const px = analyzeCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;
    const prevFlooded = app.nailData.metrics.acrylicFlooded;

    // 1. Cuticle & bed-sidewall skin flood check (aligned identically with monomer wipe boundary)
    const cuticleCutoffY = getAcrylicCuticleCutoffY();
    let floodN = 0;
    let floodX = 0;
    let floodY = 0;
    for (let j = 0; j < app.skinMaskIndices.length; j++) {
      const sIdx = app.skinMaskIndices[j];
      if (px[sIdx] > 36) {
        const sp = sIdx >> 2;
        const gx = sp % ANALYZE_W;
        const gy = Math.floor(sp / ANALYZE_W);
        const wy = geom.boxY + (gy / ANALYZE_H) * geom.boxH;
        if (wy <= cuticleCutoffY) {
          floodN++;
          floodX += gx;
          floodY += gy;
        }
      }
    }

    const nowFlooded = floodN >= 10;
    app.nailData.metrics.acrylicFlooded = nowFlooded;

    if (wasCleaning && prevFlooded && !nowFlooded) {
      app.cleanGlint.active = true;
      app.cleanGlint.start = performance.now();
    }

    if (nowFlooded) {
      app.targets.acrylicFloodX = geom.boxX + ((floodX / floodN) / ANALYZE_W) * geom.boxW;
      app.targets.acrylicFloodY = geom.boxY + ((floodY / floodN) / ANALYZE_H) * geom.boxH;
      app.targets.hasAcrylicFlood = true;
    } else {
      app.targets.hasAcrylicFlood = false;
    }

    // 2. Per-zone coverage + active zone auto-level handoff
    const zones = getAcrylicZones();
    const ac = app.acrylic;
    ac.zoneCount = zones.length;
    if (!Array.isArray(ac.zonesDone) || ac.zonesDone.length !== zones.length) {
      ac.zonesDone = zones.map(() => false);
      ac.activeZone = 0;
    }

    const zoneCovs = new Array(zones.length).fill(0);
    const zoneMissInfo = new Array(zones.length);

    for (let z = 0; z < zones.length; z++) {
      const indices = app.acrylicZoneMaskIndices[z] || [];
      let zCov = 0;
      let missN = 0;
      let missX = 0;
      let missY = 0;

      for (let i = 0; i < indices.length; i++) {
        const aIdx = indices[i];
        if (px[aIdx] > 36) {
          zCov++;
        } else {
          const pIdx = aIdx >> 2;
          missN++;
          missX += pIdx % ANALYZE_W;
          missY += Math.floor(pIdx / ANALYZE_W);
        }
      }

      zoneCovs[z] = indices.length > 0 ? (zCov / indices.length) : 1;
      zoneMissInfo[z] = { missN, missX, missY };
    }

    // Ensure activeZone points to the first unfinished zone
    let az = ac.activeZone;
    if (az < 0) az = 0;
    while (az < zones.length && ac.zonesDone[az]) az++;
    ac.activeZone = az;

    if (az < zones.length) {
      ac.zoneCoverage = zoneCovs[az];

      // Auto-level inner pinholes & advance to the next zone once active zone reaches 85%
      if (!wasCleaning && zoneCovs[az] >= ZONE_COMPLETE_TARGET) {
        const beadPow = (ac.liveBead && ac.liveBead.powderId)
          ? ac.liveBead.powderId
          : (app.nailData.acrylicPowder || app.activePowder.id);
        autoLevelAcrylicZone(az, beadPow);
        ac.zonesDone[az] = true;
        ac.zoneGlint = { active: true, zoneIndex: az, start: performance.now() };
        ac.liveBead = null;
        if (ac.beadSize <= 0.05) {
          ac.monomerLevel = 0.12;
        }

        let nextZ = az + 1;
        while (nextZ < zones.length && ac.zonesDone[nextZ]) nextZ++;
        ac.activeZone = nextZ;

        if (nextZ < zones.length) {
          ac.zoneCoverage = zoneCovs[nextZ];
          showToast(zones[az].shortName + " set! Dip monomer for " + zones[nextZ].shortName);
          setTimeout(hideToast, 1800);
        } else {
          ac.zoneCoverage = 1;
          showToast(nowFlooded ? "All zones filled — clean cuticle!" : "Sculpt complete! Tap Set Acrylic");
          setTimeout(hideToast, 1900);
        }
      }
    } else {
      ac.zoneCoverage = 1;
    }

    // 3. Overall nail progress & active-zone target pointer
    const total = app.nailMaskIndices.length;
    let covered = 0;
    for (let i = 0; i < total; i++) {
      if (px[app.nailMaskIndices[i]] > 36) covered++;
    }
    const rawOverall = total > 0 ? Math.min(1, covered / total) : 0;

    let doneCount = 0;
    for (let z = 0; z < zones.length; z++) {
      if (ac.zonesDone[z]) doneCount++;
    }

    if (doneCount >= zones.length) {
      app.nailData.metrics.acrylic = Math.max(rawOverall, 0.96);
      app.targets.hasAcrylic = false;
    } else {
      const zoneProg = (doneCount + Math.min(1, (ac.zoneCoverage || 0) / ZONE_COMPLETE_TARGET)) / zones.length;
      app.nailData.metrics.acrylic = Math.min(0.89, Math.max(rawOverall * 0.92, zoneProg * 0.89));

      const curZ = ac.activeZone;
      const drop = getAcrylicZoneDropPoint(curZ);
      const info = zoneMissInfo[curZ];
      if (ac.zoneCoverage < 0.28 || !info || info.missN < 8) {
        app.targets.acrylicX = drop.x;
        app.targets.acrylicY = drop.y;
      } else {
        app.targets.acrylicX = geom.boxX + ((info.missX / info.missN) / ANALYZE_W) * geom.boxW;
        app.targets.acrylicY = geom.boxY + ((info.missY / info.missN) / ANALYZE_H) * geom.boxH;
      }
      app.targets.hasAcrylic = true;
    }

    hooks.updateUI();
  } catch (err) {}
}

export function analyzeBuff() {
  try {
    if (getStep() !== "buff") return;
    const buffCanvas = layers.buffCanvas;
    if (buffCanvas.width < 1 || buffCanvas.height < 1) return;

    const geom = app.geom;
    const dpr = app.dpr;
    const sx = Math.max(0, Math.floor(geom.boxX * dpr));
    const sy = Math.max(0, Math.floor(geom.boxY * dpr));
    const sw = Math.max(1, Math.min(buffCanvas.width - sx, Math.ceil(geom.boxW * dpr)));
    const sh = Math.max(1, Math.min(buffCanvas.height - sy, Math.ceil(geom.boxH * dpr)));

    const analyzeCtx = layers.analyzeCtx;
    analyzeCtx.setTransform(1, 0, 0, 1, 0, 0);
    analyzeCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    analyzeCtx.drawImage(buffCanvas, sx, sy, sw, sh, 0, 0, ANALYZE_W, ANALYZE_H);

    const px = analyzeCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;
    const total = app.nailMaskIndices.length;
    let buffed = 0;
    let missN = 0;
    let missX = 0;
    let missY = 0;

    for (let i = 0; i < total; i++) {
      const aIdx = app.nailMaskIndices[i];
      if (px[aIdx] > 140) {
        buffed++;
      } else {
        const pIdx = aIdx >> 2;
        missN++;
        missX += pIdx % ANALYZE_W;
        missY += Math.floor(pIdx / ANALYZE_W);
      }
    }

    app.nailData.metrics.buff = total > 0 ? Math.min(1, buffed / total) : 0;
    if (missN > 10) {
      app.targets.buffX = geom.boxX + ((missX / missN) / ANALYZE_W) * geom.boxW;
      app.targets.buffY = geom.boxY + ((missY / missN) / ANALYZE_H) * geom.boxH;
      app.targets.hasBuff = true;
    } else {
      app.targets.hasBuff = false;
    }
    hooks.updateUI();
  } catch (err) {}
}

export function analyzeOil() {
  try {
    if (getStep() !== "oil") return;
    const oilCanvas = layers.oilCanvas;
    if (oilCanvas.width < 1 || oilCanvas.height < 1) return;

    const geom = app.geom;
    const dpr = app.dpr;
    const sx = Math.max(0, Math.floor(geom.boxX * dpr));
    const sy = Math.max(0, Math.floor(geom.boxY * dpr));
    const sw = Math.max(1, Math.min(oilCanvas.width - sx, Math.ceil(geom.boxW * dpr)));
    const sh = Math.max(1, Math.min(oilCanvas.height - sy, Math.ceil(geom.boxH * dpr)));

    const analyzeCtx = layers.analyzeCtx;
    analyzeCtx.setTransform(1, 0, 0, 1, 0, 0);
    analyzeCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    analyzeCtx.drawImage(oilCanvas, sx, sy, sw, sh, 0, 0, ANALYZE_W, ANALYZE_H);

    const px = analyzeCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;
    const total = app.cuticleBorderMaskIndices.length;
    let oiled = 0;
    let missN = 0;
    let missX = 0;
    let missY = 0;

    for (let i = 0; i < total; i++) {
      const aIdx = app.cuticleBorderMaskIndices[i];
      if (px[aIdx] > 42) {
        oiled++;
      } else {
        const pIdx = aIdx >> 2;
        missN++;
        missX += pIdx % ANALYZE_W;
        missY += Math.floor(pIdx / ANALYZE_W);
      }
    }

    app.nailData.metrics.oil = total > 0 ? Math.min(1, oiled / total) : 0;
    if (missN > 10) {
      app.targets.oilX = geom.boxX + ((missX / missN) / ANALYZE_W) * geom.boxW;
      app.targets.oilY = geom.boxY + ((missY / missN) / ANALYZE_H) * geom.boxH;
      app.targets.hasOil = true;
    } else {
      app.targets.hasOil = false;
    }
    hooks.updateUI();
  } catch (err) {}
}

export function analyzeWet(wasCleaning) {
  try {
    const step = getStep();
    if (!isPolishStep(step)) return;
    const wetCanvas = layers.wetCanvas;
    if (wetCanvas.width < 1 || wetCanvas.height < 1) return;

    const geom = app.geom;
    const dpr = app.dpr;
    const sx = Math.max(0, Math.floor(geom.boxX * dpr));
    const sy = Math.max(0, Math.floor(geom.boxY * dpr));
    const sw = Math.max(1, Math.min(wetCanvas.width - sx, Math.ceil(geom.boxW * dpr)));
    const sh = Math.max(1, Math.min(wetCanvas.height - sy, Math.ceil(geom.boxH * dpr)));

    const analyzeCtx = layers.analyzeCtx;
    analyzeCtx.setTransform(1, 0, 0, 1, 0, 0);
    analyzeCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    analyzeCtx.drawImage(wetCanvas, sx, sy, sw, sh, 0, 0, ANALYZE_W, ANALYZE_H);

    const px = analyzeCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;
    const prevFlooded = app.nailData.metrics.flooded;

    const total = app.nailMaskIndices.length;
    let covered = 0;
    const laneMiss = [0, 0, 0];
    const laneX = [0, 0, 0];
    const laneMinY = [ANALYZE_H, ANALYZE_H, ANALYZE_H];
    const laneMaxY = [0, 0, 0];

    for (let i = 0; i < total; i++) {
      const aIdx = app.nailMaskIndices[i];
      if (px[aIdx] > 38) {
        covered++;
      } else {
        const pIdx = aIdx >> 2;
        const gx = pIdx % ANALYZE_W;
        const gy = Math.floor(pIdx / ANALYZE_W);
        const normX = ((geom.boxX + (gx / ANALYZE_W) * geom.boxW) - (geom.nailCX - geom.nailW * 0.5)) / geom.nailW;
        const lane = normX < 0.34 ? 0 : (normX < 0.66 ? 1 : 2);
        laneMiss[lane]++;
        laneX[lane] += gx;
        if (gy < laneMinY[lane]) laneMinY[lane] = gy;
        if (gy > laneMaxY[lane]) laneMaxY[lane] = gy;
      }
    }
    app.nailData.metrics.coverage = total > 0 ? Math.min(1, covered / total) : 0;

    let floodN = 0;
    let floodX = 0;
    let floodY = 0;
    for (let j = 0; j < app.skinMaskIndices.length; j++) {
      const sIdx = app.skinMaskIndices[j];
      if (px[sIdx] > 42) {
        floodN++;
        const sp = sIdx >> 2;
        floodX += sp % ANALYZE_W;
        floodY += Math.floor(sp / ANALYZE_W);
      }
    }

    const floodLimit = (step === "top") ? 12 : 8;
    const nowFlooded = floodN >= floodLimit;
    app.nailData.metrics.flooded = nowFlooded;

    if (wasCleaning && prevFlooded && !nowFlooded) {
      app.cleanGlint.active = true;
      app.cleanGlint.start = performance.now();
    }

    if (nowFlooded) {
      app.targets.floodX = geom.boxX + ((floodX / floodN) / ANALYZE_W) * geom.boxW;
      app.targets.floodY = geom.boxY + ((floodY / floodN) / ANALYZE_H) * geom.boxH;
      app.targets.hasFlood = true;
    } else {
      app.targets.hasFlood = false;
    }

    let bestLane = 1;
    if (laneMiss[0] > laneMiss[bestLane]) bestLane = 0;
    if (laneMiss[2] > laneMiss[bestLane]) bestLane = 2;

    if (laneMiss[bestLane] > 14) {
      app.targets.polishX = geom.boxX + ((laneX[bestLane] / laneMiss[bestLane]) / ANALYZE_W) * geom.boxW;
      app.targets.polishStartY = geom.boxY + (laneMinY[bestLane] / ANALYZE_H) * geom.boxH + 8;
      app.targets.polishEndY = Math.min(geom.nailTopY + geom.nailLen - 4, geom.boxY + (laneMaxY[bestLane] / ANALYZE_H) * geom.boxH);
      app.targets.hasPolish = true;
    } else {
      app.targets.hasPolish = false;
    }

    hooks.updateUI();
  } catch (err) {}
}

export function detectSingleColor() {
  try {
    const geom = app.geom;
    const dpr = app.dpr;
    const wetCanvas = layers.wetCanvas;
    const sx = Math.max(0, Math.floor(geom.boxX * dpr));
    const sy = Math.max(0, Math.floor(geom.boxY * dpr));
    const sw = Math.max(1, Math.min(wetCanvas.width - sx, Math.ceil(geom.boxW * dpr)));
    const sh = Math.max(1, Math.min(wetCanvas.height - sy, Math.ceil(geom.boxH * dpr)));

    const analyzeCtx = layers.analyzeCtx;
    analyzeCtx.setTransform(1, 0, 0, 1, 0, 0);
    analyzeCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    analyzeCtx.drawImage(wetCanvas, sx, sy, sw, sh, 0, 0, ANALYZE_W, ANALYZE_H);

    const px = analyzeCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;
    const counts = [0, 0, 0, 0, 0, 0];
    let total = 0;

    for (let i = 0; i < app.nailMaskIndices.length; i++) {
      const aIdx = app.nailMaskIndices[i];
      if (px[aIdx] > 60) {
        total++;
        const r = px[aIdx - 3];
        const g = px[aIdx - 2];
        const b = px[aIdx - 1];
        let best = 0;
        let bestD = 1e9;
        for (let k = 0; k < POLISHES.length; k++) {
          const rgb = POLISHES[k].rgb;
          const d = (r - rgb[0]) * (r - rgb[0]) + (g - rgb[1]) * (g - rgb[1]) + (b - rgb[2]) * (b - rgb[2]);
          if (d < bestD) { bestD = d; best = k; }
        }
        counts[best]++;
      }
    }

    if (total < 20) return { single: true, hex: app.activePolish.hex };
    let top = 0;
    for (let c = 1; c < counts.length; c++) {
      if (counts[c] > counts[top]) top = c;
    }
    return { single: (counts[top] / total) >= 0.96, hex: POLISHES[top].hex };
  } catch (err) {
    return { single: true, hex: app.activePolish.hex };
  }
}

export function detectTopFinish() {
  try {
    const geom = app.geom;
    const dpr = app.dpr;
    const shinyCanvas = layers.shinyCanvas;
    const matteCanvas = layers.matteCanvas;
    const sx = Math.max(0, Math.floor(geom.boxX * dpr));
    const sy = Math.max(0, Math.floor(geom.boxY * dpr));
    const sw = Math.max(1, Math.min(shinyCanvas.width - sx, Math.ceil(geom.boxW * dpr)));
    const sh = Math.max(1, Math.min(shinyCanvas.height - sy, Math.ceil(geom.boxH * dpr)));

    const analyzeCtx = layers.analyzeCtx;
    analyzeCtx.setTransform(1, 0, 0, 1, 0, 0);
    analyzeCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    analyzeCtx.drawImage(shinyCanvas, sx, sy, sw, sh, 0, 0, ANALYZE_W, ANALYZE_H);
    const shinyPx = analyzeCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;

    analyzeCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    analyzeCtx.drawImage(matteCanvas, sx, sy, sw, sh, 0, 0, ANALYZE_W, ANALYZE_H);
    const mattePx = analyzeCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;

    let shinyCount = 0;
    let matteCount = 0;
    for (let i = 0; i < app.nailMaskIndices.length; i++) {
      const aIdx = app.nailMaskIndices[i];
      if (shinyPx[aIdx] > 60) shinyCount++;
      if (mattePx[aIdx] > 60) matteCount++;
    }

    const total = shinyCount + matteCount;
    if (total < 20) return { mode: (app.activeTool === "top_matte" ? "matte" : "shiny"), selfLevel: true };
    if (shinyCount / total >= 0.96) return { mode: "shiny", selfLevel: true };
    if (matteCount / total >= 0.96) return { mode: "matte", selfLevel: true };
    return { mode: "mixed", selfLevel: false };
  } catch (err) {
    return { mode: (app.activeTool === "top_matte" ? "matte" : "shiny"), selfLevel: true };
  }
}
