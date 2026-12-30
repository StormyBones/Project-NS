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
  const hw = geom.nailW * 0.5
