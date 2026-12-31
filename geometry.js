/* =========================================================================
   2-ZONE TAPERED NAIL GEOMETRY, SMOOTH SALON CURVES & PIXEL ANALYZERS (v1.1a)
   ========================================================================= */

import {
  POLISHES,
  LENGTHS,
  CUTICLE_SEGS,
  EDGE_POINTS,
  ANALYZE_W,
  ANALYZE_H,
  createCuticleBaseline,
  layers,
  app,
  hooks,
  getStep,
  isPolishStep,
  isAcrylicMode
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
}

/* Starting vertical rest offset for the draggable plastic tip in Step 2 */
export function getInitialTipOffsetY() {
  const geom = app.geom;
  const snappedBottom = geom.nailTopY + geom.nailLen + geom.nailW * 0.22;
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
    return { a: 0.34, b: 0.30, c: 1.00, sStart: 0.42 };
  }
  return { a: 0.22, b: 0.11, c: 0.82, sStart: 0.44 };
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
  if (shape === "coffin") {
    const cf = absU > 0.82 ? Math.pow((absU - 0.82) / 0.18, 2) * geom.nailW * 0.036 : 0;
    return bottom - cf;
  }
  if (shape === "almond" || shape === "stiletto") {
    return getTargetTipPoint(t, shape).y;
  }
  // Squoval (Natural & Acrylic)
  const sqv = Math.pow(absU, 3.2) * geom.nailW * 0.16;
  return bottom - sqv;
}

/* Unified parametric target point along the filing edge (t: 0 left -> 1 right) */
export function getTargetTipPoint(t, shape) {
  if (shape === "almond" || shape === "stiletto") {
    const { sStart } = getCurveParams(shape);
    if (t <= 0.5) {
      const s = sStart + (1 - sStart) * (t * 2);
      return evalSidePoint(s, -1, shape);
    }
    const s = 1 - (1 - sStart) * ((t - 0.5) * 2);
    return evalSidePoint(s, 1, shape);
  }

  const geom = app.geom;
  const tipHW = getTipHalfWidth(shape);
  return {
    x: geom.nailCX - tipHW + t * (tipHW * 2),
    y: getTargetTipY(t, shape)
  };
}

export function getLiveTipPoint(t) {
  const geom = app.geom;
  const nailData = app.nailData;
  const shape = nailData.shape;
  const base = getTargetTipPoint(t, shape);

  const idxF = Math.max(0, Math.min(EDGE_POINTS - 1, t * (EDGE_POINTS - 1)));
  const i0 = Math.floor(idxF);
  const i1 = Math.min(EDGE_POINTS - 1, i0 + 1);
  const frac = idxF - i0;
  const extra = nailData.edgeY[i0] * (1 - frac) + nailData.edgeY[i1] * frac;

  if (shape === "almond" || shape === "stiletto") {
    const endFade = Math.pow(Math.max(0, Math.sin(t * Math.PI)), 0.35);
    return {
      x: base.x,
      y: base.y + extra * geom.nailW * 0.72 * endFade
    };
  }

  return {
    x: base.x,
    y: base.y + extra * geom.nailW * 0.85
  };
}

export function getLiveTipY(t) {
  return getLiveTipPoint(t).y;
}

/* Draggable translucent half-well plastic tip form (offsetX/Y = 0 when snapped) */
export function traceTipFormPath(c, ox = 0, oy = 0, mode = "live") {
  const geom = app.geom;
  const shape = app.nailData.shape;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const stressY = geom.taperStartY;
  const well = getTipWellMetrics();

  c.beginPath();
  c.moveTo(cx - hw + ox, well.sideY + oy);
  c.quadraticCurveTo(cx + ox, well.ctrlY + oy, cx + hw + ox, well.sideY + oy);

  if (shape === "almond" || shape === "stiletto") {
    const { sStart } = getCurveParams(shape);
    const sideSteps = 8;

    c.lineTo(cx + hw + ox, stressY + oy);
    for (let k = 1; k <= sideSteps; k++) {
      const pt = evalSidePoint((k / sideSteps) * sStart, 1, shape);
      c.lineTo(pt.x + ox, pt.y + oy);
    }

    for (let i = EDGE_POINTS - 2; i >= 0; i--) {
      const t = i / (EDGE_POINTS - 1);
      const pt = (mode === "live") ? getLiveTipPoint(t) : getTargetTipPoint(t, shape);
      c.lineTo(pt.x + ox, pt.y + oy);
    }

    for (let k = sideSteps - 1; k >= 0; k--) {
      const pt = evalSidePoint((k / sideSteps) * sStart, -1, shape);
      c.lineTo(pt.x + ox, pt.y + oy);
    }

    c.closePath();
    return;
  }

  const rightCorner = (mode === "live") ? getLiveTipPoint(1) : getTargetTipPoint(1, shape);
  const leftCorner  = (mode === "live") ? getLiveTipPoint(0) : getTargetTipPoint(0, shape);

  if (shape === "coffin") {
    const dyR = Math.max(4, rightCorner.y - stressY);
    const blendR = Math.min(geom.nailW * 0.10, dyR * 0.18);
    const fracR = Math.min(0.22, blendR / dyR);
    c.lineTo(cx + hw + ox, stressY - blendR * 0.6 + oy);
    c.quadraticCurveTo(
      cx + hw + ox, stressY + oy,
      cx + hw + (rightCorner.x - (cx + hw)) * fracR + ox,
      stressY + dyR * fracR + oy
    );
    c.lineTo(rightCorner.x + ox, rightCorner.y + oy);

    for (let i = EDGE_POINTS - 2; i >= 0; i--) {
      const t = i / (EDGE_POINTS - 1);
      const pt = (mode === "live") ? getLiveTipPoint(t) : getTargetTipPoint(t, shape);
      c.lineTo(pt.x + ox, pt.y + oy);
    }

    const dyL = Math.max(4, leftCorner.y - stressY);
    const blendL = Math.min(geom.nailW * 0.10, dyL * 0.18);
    const fracL = Math.min(0.22, blendL / dyL);
    c.lineTo(
      cx - hw + (leftCorner.x - (cx - hw)) * fracL + ox,
      stressY + dyL * fracL + oy
    );
    c.quadraticCurveTo(cx - hw + ox, stressY + oy, cx - hw + ox, stressY - blendL * 0.6 + oy);
    c.closePath();
    return;
  }

  // Square, Squoval & Round
  c.lineTo(rightCorner.x + ox, rightCorner.y + oy);
  for (let i = EDGE_POINTS - 2; i >= 0; i--) {
    const t = i / (EDGE_POINTS - 1);
    const pt = (mode === "live") ? getLiveTipPoint(t) : getTargetTipPoint(t, shape);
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
  const stressY = geom.taperStartY;

  c.beginPath();
  c.moveTo(cx - hw, topY + archH);
  c.bezierCurveTo(
    cx - hw, topY - archH * 0.18,
    cx + hw, topY - archH * 0.18,
    cx + hw, topY + archH
  );

  if (shape === "almond" || shape === "stiletto") {
    const { sStart } = getCurveParams(shape);
    const sideSteps = 8;

    c.lineTo(cx + hw, stressY);
    for (let k = 1; k <= sideSteps; k++) {
      const pt = evalSidePoint((k / sideSteps) * sStart, 1, shape);
      c.lineTo(pt.x, pt.y);
    }

    for (let i = EDGE_POINTS - 2; i >= 0; i--) {
      const t = i / (EDGE_POINTS - 1);
      const pt = (mode === "live") ? getLiveTipPoint(t) : getTargetTipPoint(t, shape);
      c.lineTo(pt.x, pt.y);
    }

    for (let k = sideSteps - 1; k >= 0; k--) {
      const pt = evalSidePoint((k / sideSteps) * sStart, -1, shape);
      c.lineTo(pt.x, pt.y);
    }

    c.closePath();
    return;
  }

  const rightCorner = (mode === "live") ? getLiveTipPoint(1) : getTargetTipPoint(1, shape);
  const leftCorner  = (mode === "live") ? getLiveTipPoint(0) : getTargetTipPoint(0, shape);

  if (shape === "coffin") {
    const dyR = Math.max(4, rightCorner.y - stressY);
    const blendR = Math.min(geom.nailW * 0.10, dyR * 0.18);
    const fracR = Math.min(0.22, blendR / dyR);
    c.lineTo(cx + hw, stressY - blendR * 0.6);
    c.quadraticCurveTo(
      cx + hw, stressY,
      cx + hw + (rightCorner.x - (cx + hw)) * fracR,
      stressY + dyR * fracR
    );
    c.lineTo(rightCorner.x, rightCorner.y);

    for (let i = EDGE_POINTS - 2; i >= 0; i--) {
      const t = i / (EDGE_POINTS - 1);
      const pt = (mode === "live") ? getLiveTipPoint(t) : getTargetTipPoint(t, shape);
      c.lineTo(pt.x, pt.y);
    }

    const dyL = Math.max(4, leftCorner.y - stressY);
    const blendL = Math.min(geom.nailW * 0.10, dyL * 0.18);
    const fracL = Math.min(0.22, blendL / dyL);
    c.lineTo(
      cx - hw + (leftCorner.x - (cx - hw)) * fracL,
      stressY + dyL * fracL
    );
    c.quadraticCurveTo(cx - hw, stressY, cx - hw, stressY - blendL * 0.6);
    c.closePath();
    return;
  }

  // Natural shapes (round, squoval, square) and Acrylic square & squoval
  c.lineTo(rightCorner.x, rightCorner.y);
  for (let i = EDGE_POINTS - 2; i >= 0; i--) {
    const t = i / (EDGE_POINTS - 1);
    const pt = (mode === "live") ? getLiveTipPoint(t) : getTargetTipPoint(t, shape);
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
  const stressY = geom.taperStartY;

  const leftCorner = getTargetTipPoint(0, shape);
  const rightCorner = getTargetTipPoint(1, shape);
  const bedSidewallY = geom.nailTopY + geom.bedLen * 0.92;
  const leftSidewallBottomY = Math.min(leftCorner.y, bedSidewallY);
  const rightSidewallBottomY = Math.min(rightCorner.y, bedSidewallY);

  c.beginPath();
  c.moveTo(leftSkinX, topBoxY);
  c.lineTo(rightSkinX, topBoxY);
  c.lineTo(rightSkinX, rightSidewallBottomY);
  c.lineTo(rightEdgeX, rightSidewallBottomY);

  if (shape === "almond" || shape === "stiletto") {
    const { sStart } = getCurveParams(shape);
    const sideSteps = 8;

    c.lineTo(rightEdgeX, stressY);
    for (let k = 1; k <= sideSteps; k++) {
      const pt = evalSidePoint((k / sideSteps) * sStart, 1, shape);
      c.lineTo(pt.x, pt.y);
    }
    for (let i = EDGE_POINTS - 2; i >= 0; i--) {
      const pt = getTargetTipPoint(i / (EDGE_POINTS - 1), shape);
      c.lineTo(pt.x, pt.y);
    }
    for (let k = sideSteps - 1; k >= 0; k--) {
      const pt = evalSidePoint((k / sideSteps) * sStart, -1, shape);
      c.lineTo(pt.x, pt.y);
    }
    c.lineTo(leftEdgeX, leftSidewallBottomY);
    c.lineTo(leftSkinX, leftSidewallBottomY);
    c.closePath();
    return;
  }

  if (shape === "coffin") {
    const dyR = Math.max(4, rightCorner.y - stressY);
    const blendR = Math.min(geom.nailW * 0.10, dyR * 0.18);
    const fracR = Math.min(0.22, blendR / dyR);
    c.lineTo(rightEdgeX, stressY - blendR * 0.6);
    c.quadraticCurveTo(
      rightEdgeX, stressY,
      rightEdgeX + (rightCorner.x - rightEdgeX) * fracR,
      stressY + dyR * fracR
    );
    c.lineTo(rightCorner.x, rightCorner.y);

    for (let i = EDGE_POINTS - 2; i >= 0; i--) {
      const pt = getTargetTipPoint(i / (EDGE_POINTS - 1), shape);
      c.lineTo(pt.x, pt.y);
    }

    const dyL = Math.max(4, leftCorner.y - stressY);
    const blendL = Math.min(geom.nailW * 0.10, dyL * 0.18);
    const fracL = Math.min(0.22, blendL / dyL);
    c.lineTo(
      leftEdgeX + (leftCorner.x - leftEdgeX) * fracL,
      stressY + dyL * fracL
    );
    c.quadraticCurveTo(leftEdgeX, stressY, leftEdgeX, stressY - blendL * 0.6);
    c.lineTo(leftEdgeX, leftSidewallBottomY);
    c.lineTo(leftSkinX, leftSidewallBottomY);
    c.closePath();
    return;
  }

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

    // 5. Acrylic tip glue zone (lower third of natural nail plate)
    let gluePx = null;
    let primerPx = null;
    if (isAcrylicMode()) {
      maskCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
      maskCtx.save();
      maskCtx.scale(sx, sy);
      maskCtx.translate(-geom.boxX, -geom.boxY);
      traceGlueZonePath(maskCtx);
      maskCtx.fillStyle = "#ffffff";
      maskCtx.fill();
      maskCtx.restore();
      gluePx = maskCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;

      // 6. Bond primer zone (exposed natural bed above tip seam)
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
  let sumRaw = 0;
  let sumCur = 0;
  for (let i = 0; i < EDGE_POINTS; i++) {
    sumRaw += app.nailData.rawEdgeY[i];
    sumCur += app.nailData.edgeY[i];
  }
  const prog = sumRaw > 0 ? Math.max(0, Math.min(1, 1 - sumCur / sumRaw)) : 1;
  app.nailData.metrics.file = prog;
  if (prog >= 0.93 && !app.fileGlint.played && getStep() === "file") {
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

    const nowFlooded = floodN >= 8;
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
