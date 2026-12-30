/* =========================================================================
   2-ZONE TAPERED NAIL GEOMETRY, ADAPTIVE CAMERA & 128x168 PIXEL ANALYZERS (v1.0)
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
  isPolishStep
} from "./state.js";

export function computeGeometry() {
  const geom = app.geom;
  const nailData = app.nailData;
  const minDim = Math.min(app.viewW, app.viewH);

  const isAcrylic = nailData.mode === "acrylic";
  const lenCfg = LENGTHS[nailData.length] || LENGTHS.medium;
  const lenMult = isAcrylic ? lenCfg.mult : 1.0;

  // Base nail width before adaptive camera scaling
  const baseNailW = Math.max(96, Math.min(152, minDim * 0.35));
  const baseBedLen = baseNailW * 1.24;
  const desiredNailLen = baseBedLen * lenMult;

  // Adaptive mobile camera: ensure room at top for cuticle + bottom for "hold cap" thumb offset
  const topMargin = isAcrylic ? Math.max(36, app.viewH * 0.10) : Math.max(54, app.viewH * 0.24);
  const bottomReserve = Math.max(78, app.viewH * 0.20);
  const maxAllowedLen = Math.max(120, app.viewH - topMargin - bottomReserve);

  const camScale = desiredNailLen > maxAllowedLen
    ? Math.max(0.62, maxAllowedLen / desiredNailLen)
    : 1.0;

  geom.camScale = camScale;
  geom.cx = app.viewW * 0.5;
  geom.nailW = baseNailW * camScale;
  geom.bedLen = baseBedLen * camScale;
  geom.nailLen = geom.bedLen * lenMult;
  geom.extLen = Math.max(0, geom.nailLen - geom.bedLen);
  geom.fingerW = geom.nailW * 1.50;
  geom.nailCX = geom.cx;

  // Shift nail slightly upward for longer acrylics so the whole silhouette stays centered
  const idealTop = (app.viewH - geom.nailLen - bottomReserve * 0.45) * 0.46;
  geom.nailTopY = isAcrylic
    ? Math.max(34, Math.min(topMargin + 22, idealTop))
    : Math.max(54, app.viewH * 0.24);

  // Zone 1 -> Zone 2 transition (where sidewalls begin tapering into the extension)
  geom.taperStartY = geom.nailTopY + geom.bedLen * 0.78;

  // Bounding box encloses cuticle skin, sidewalls, and full overgrown extension tip
  const extraFilingRoom = geom.nailW * 0.42;
  geom.boxW = geom.nailW * 1.66;
  geom.boxH = geom.nailLen + geom.nailW * 0.36 + extraFilingRoom;
  geom.boxX = Math.max(0, geom.nailCX - geom.boxW * 0.5);
  geom.boxY = Math.max(0, geom.nailTopY - geom.nailW * 0.36);

  // Padded bounding box (+10px margin, clamped to viewport)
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

/* Half-width of the free-edge tip based on shape */
export function getTipHalfWidth(shape) {
  const hw = app.geom.nailW * 0.5;
  if (shape === "coffin")   return hw * 0.62;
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
    const cf = absU > 0.82 ? Math.pow((absU - 0.82) / 0.18, 2) * geom.nailW * 0.04 : 0;
    return bottom - cf;
  }
  if (shape === "almond") {
    return bottom - Math.pow(absU, 1.85) * geom.nailW * 0.26;
  }
  if (shape === "stiletto") {
    return bottom - Math.pow(absU, 1.15) * geom.nailW * 0.16;
  }
  // squoval default
  const sqv = Math.pow(absU, 3.2) * geom.nailW * 0.16;
  return bottom - sqv;
}

export function getLiveTipY(t) {
  const geom = app.geom;
  const nailData = app.nailData;
  const idxF = Math.max(0, Math.min(EDGE_POINTS - 1, t * (EDGE_POINTS - 1)));
  const i0 = Math.floor(idxF);
  const i1 = Math.min(EDGE_POINTS - 1, i0 + 1);
  const frac = idxF - i0;
  const extra = nailData.edgeY[i0] * (1 - frac) + nailData.edgeY[i1] * frac;
  return getTargetTipY(t, nailData.shape) + extra * geom.nailW * 0.85;
}

/* 2-Zone Tapered Nail Path: Zone 1 (parallel nail bed) + Zone 2 (tapered extension) */
export function traceNailPath(c, mode) {
  const geom = app.geom;
  const nailData = app.nailData;
  const shape = nailData.shape;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const tipHW = getTipHalfWidth(shape);
  const topY = geom.nailTopY;
  const archH = geom.nailW * 0.22;
  const taperY = geom.taperStartY;

  const rightTipY = (mode === "live") ? getLiveTipY(1) : getTargetTipY(1, shape);
  const leftTipY  = (mode === "live") ? getLiveTipY(0) : getTargetTipY(0, shape);

  c.beginPath();
  // Cuticle arch
  c.moveTo(cx - hw, topY + archH);
  c.bezierCurveTo(
    cx - hw, topY - archH * 0.18,
    cx + hw, topY - archH * 0.18,
    cx + hw, topY + archH
  );

  // Right Zone 1 (parallel natural sidewall)
  c.lineTo(cx + hw, Math.min(taperY, rightTipY));

  // Right Zone 2 (tapered extension sidewall)
  if (shape === "almond") {
    c.quadraticCurveTo(cx + hw * 0.96, (taperY + rightTipY) * 0.55, cx + tipHW, rightTipY);
  } else {
    c.lineTo(cx + tipHW, rightTipY);
  }

  // Free edge across tapered tip width
  for (let i = EDGE_POINTS - 2; i >= 0; i--) {
    const t = i / (EDGE_POINTS - 1);
    const x = cx - tipHW + t * (tipHW * 2);
    const y = (mode === "live") ? getLiveTipY(t) : getTargetTipY(t, shape);
    c.lineTo(x, y);
  }

  // Left Zone 2 (tapered extension sidewall back up to Zone 1)
  if (shape === "almond") {
    c.quadraticCurveTo(cx - hw * 0.96, (taperY + leftTipY) * 0.55, cx - hw, Math.min(taperY, leftTipY));
  } else {
    c.lineTo(cx - hw, Math.min(taperY, leftTipY));
  }

  c.closePath();
}

/* 2-Zone Paintable Region: allows skin flooding around cuticle/bed sidewalls,
   clips cleanly to tapered free-hanging extension below the fingertip */
export function tracePaintableRegion(c) {
  const geom = app.geom;
  const shape = app.nailData.shape;
  const cx = geom.nailCX;
  const hw = geom.nailW * 0.5;
  const tipHW = getTipHalfWidth(shape);
  const leftEdgeX = cx - hw;
  const rightEdgeX = cx + hw;
  const leftBoxX = geom.boxX;
  const rightBoxX = geom.boxX + geom.boxW;
  const topBoxY = geom.boxY;

  const leftCornerY = getTargetTipY(0, shape);
  const rightCornerY = getTargetTipY(1, shape);
  const bedSidewallY = geom.nailTopY + geom.bedLen * 0.85;
  const leftSidewallBottomY = Math.min(leftCornerY, bedSidewallY);
  const rightSidewallBottomY = Math.min(rightCornerY, bedSidewallY);
  const taperY = geom.taperStartY;

  c.beginPath();
  c.moveTo(leftBoxX, topBoxY);
  c.lineTo(rightBoxX, topBoxY);
  c.lineTo(rightBoxX, rightSidewallBottomY);
  c.lineTo(rightEdgeX, rightSidewallBottomY);

  // Follow right Zone 2 extension edge
  if (shape === "almond") {
    c.quadraticCurveTo(cx + hw * 0.96, (taperY + rightCornerY) * 0.55, cx + tipHW, rightCornerY);
  } else {
    c.lineTo(cx + tipHW, rightCornerY);
  }

  // Follow free edge
  for (let i = EDGE_POINTS - 2; i >= 0; i--) {
    const t = i / (EDGE_POINTS - 1);
    const x = cx - tipHW + t * (tipHW * 2);
    const y = getTargetTipY(t, shape);
    c.lineTo(x, y);
  }

  // Follow left Zone 2 extension edge back up
  if (shape === "almond") {
    c.quadraticCurveTo(cx - hw * 0.96, (taperY + leftCornerY) * 0.55, leftEdgeX, leftSidewallBottomY);
  } else {
    c.lineTo(leftEdgeX, leftSidewallBottomY);
  }

  c.lineTo(leftBoxX, leftSidewallBottomY);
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

    // 3. Paintable region (cuticle + sidewalls + nail; excludes outside free-hanging extension)
    maskCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    maskCtx.save();
    maskCtx.scale(sx, sy);
    maskCtx.translate(-geom.boxX, -geom.boxY);
    tracePaintableRegion(maskCtx);
    maskCtx.fillStyle = "#ffffff";
    maskCtx.fill();
    maskCtx.restore();
    const paintablePx = maskCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;

    // 4. Cuticle & sidewall oil border ring (~22px outside nail plate, above free-edge line)
    maskCtx.clearRect(0, 0, ANALYZE_W, ANALYZE_H);
    maskCtx.save();
    maskCtx.scale(sx, sy);
    maskCtx.translate(-geom.boxX, -geom.boxY);
    traceNailPath(maskCtx, "target");
    maskCtx.lineWidth = Math.max(22, geom.nailW * 0.22);
    maskCtx.strokeStyle = "#ffffff";
    maskCtx.stroke();
    maskCtx.restore();
    const oilRingPx = maskCtx.getImageData(0, 0, ANALYZE_W, ANALYZE_H).data;

    app.nailMaskIndices = [];
    app.skinMaskIndices = [];
    app.cuticleBorderMaskIndices = [];
    for (let p = 0; p < ANALYZE_W * ANALYZE_H; p++) {
      const aIdx = p * 4 + 3;
      if (innerPx[aIdx] > 128) {
        app.nailMaskIndices.push(aIdx);
      } else if (paintablePx[aIdx] > 128) {
        if (dilatedPx[aIdx] < 64) app.skinMaskIndices.push(aIdx);
        if (oilRingPx[aIdx] > 128) app.cuticleBorderMaskIndices.push(aIdx);
      }
    }
  } catch (err) {}
}

/* =========================================================================
   PROGRESS METRICS & 128x168 PIXEL ANALYZERS
   ========================================================================= */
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
