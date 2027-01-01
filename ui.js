/* =========================================================================
   INLINE SVG DOCK ICONS, MODE/LENGTH BAR, STEP STRIP & BOTTOM DOCK (v1.1b5)
   ========================================================================= */

import {
  POLISHES,
  ACRYLIC_POWDERS,
  BASE_COAT,
  TOP_COATS,
  LENGTHS,
  SHAPES_BY_MODE,
  MONOMER_DIP_MIN,
  getPowderById,
  getAcrylicZones,
  dom,
  app,
  hooks,
  isAcrylicMode,
  getSteps,
  getStepLabels,
  getStep,
  isModeLocked,
  isLengthLocked,
  isShapeLocked,
  isBusy,
  capFirst,
  showToast,
  hideToast,
  resetIdle
} from "./state.js";

import {
  recalcCuticles,
  recalcFile,
  recalcRefine
} from "./geometry.js";

let renderedStripMode = null;

function syncStepStrip() {
  if (!dom.stepStrip) return;
  const labels = getStepLabels();
  if (renderedStripMode === app.nailData.mode && dom.stepPills.length === labels.length) {
    return;
  }

  dom.stepStrip.innerHTML = "";
  dom.stepPills = [];
  for (let i = 0; i < labels.length; i++) {
    const pill = document.createElement("div");
    pill.className = "step-pill";
    pill.id = "step" + i;
    pill.textContent = labels[i];
    dom.stepStrip.appendChild(pill);
    dom.stepPills.push(pill);
  }
  renderedStripMode = app.nailData.mode;
  app.lastCenteredStep = -1;
}

function centerActiveStepPill(idx) {
  if (idx === app.lastCenteredStep) return;
  app.lastCenteredStep = idx;
  try {
    const targetIdx = Math.min(dom.stepPills.length - 1, Math.max(0, idx));
    const stepEl = dom.stepPills[targetIdx];
    if (!stepEl) return;
    if (typeof stepEl.scrollIntoView === "function") {
      stepEl.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    } else if (dom.stepStrip) {
      const targetLeft = stepEl.offsetLeft - (dom.stepStrip.clientWidth * 0.5) + (stepEl.offsetWidth * 0.5);
      dom.stepStrip.scrollLeft = Math.max(0, targetLeft);
    }
  } catch (err) {}
}

/* =========================================================================
   INLINE SVG ICONS FOR BOTTOM DOCK
   ========================================================================= */
function svgPusher() {
  return (
    '<svg viewBox="0 0 32 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<g transform="translate(16, 21) rotate(18)">' +
        '<rect x="-2.6" y="-4" width="5.2" height="22" rx="2.6" fill="#C4CCD4" stroke="#68727C" stroke-width="0.85"/>' +
        '<line x1="-2.3" y1="6" x2="2.3" y2="6" stroke="#78838E" stroke-width="0.75"/>' +
        '<line x1="-2.3" y1="8.5" x2="2.3" y2="8.5" stroke="#78838E" stroke-width="0.75"/>' +
        '<line x1="-2.3" y1="11" x2="2.3" y2="11" stroke="#78838E" stroke-width="0.75"/>' +
        '<line x1="-2.3" y1="13.5" x2="2.3" y2="13.5" stroke="#78838E" stroke-width="0.75"/>' +
        '<path d="M-2.5 -4 L-3.4 -9.5 L3.4 -9.5 L2.5 -4 Z" fill="#DCE2E8" stroke="#68727C" stroke-width="0.8"/>' +
        '<path d="M-3.4 -9.5 Q-6.2 -12.2 -6.0 -14.8 Q0 -17.4 6.0 -14.8 Q6.2 -12.2 3.4 -9.5 Z" fill="#EEF2F6" stroke="#68727C" stroke-width="0.8"/>' +
        '<path d="M-5.2 -14.6 Q0 -16.7 5.2 -14.6" fill="none" stroke="#FFFFFF" stroke-width="0.9"/>' +
      '</g>' +
    '</svg>'
  );
}

function svgGlueBottle() {
  return (
    '<svg viewBox="0 0 28 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<rect x="10.4" y="2.0" width="7.2" height="10.4" rx="2.2" fill="#F6EFEA" stroke="#A6948A" stroke-width="0.85"/>' +
      '<rect x="10.4" y="5.6" width="7.2" height="3.0" rx="0.8" fill="#D87A8E"/>' +
      '<rect x="5.4" y="12.4" width="17.2" height="18.8" rx="4.6" fill="#FFFDFB" stroke="#A8958B" stroke-width="1.05"/>' +
      '<rect x="6.5" y="17.6" width="15.0" height="7.6" rx="1.6" fill="#F2D0D8"/>' +
      '<path d="M14 19.0 Q16.2 21.6 16.2 22.8 A2.2 2.2 0 0 1 11.8 22.8 Q11.8 21.6 14 19.0 Z" fill="#B84255"/>' +
    '</svg>'
  );
}

function svgAcrylicTip() {
  return (
    '<svg viewBox="0 0 28 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<path d="M7.0 7.2 Q14 11.0 21.0 7.2 L20.0 27.6 Q14 30.2 8.0 27.6 Z" fill="#FBF5EE" fill-opacity="0.92" stroke="#A68276" stroke-width="1.2"/>' +
      '<path d="M7.4 9.0 Q14 12.6 20.6 9.0" fill="none" stroke="#C9968A" stroke-width="1.1" stroke-dasharray="2.2 1.8"/>' +
      '<path d="M10.4 12.5 L10.0 25.5" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-opacity="0.85"/>' +
    '</svg>'
  );
}

function svgPrimerBottle() {
  return (
    '<svg viewBox="0 0 28 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<rect x="10.2" y="1.8" width="7.6" height="10.6" rx="2.2" fill="#BFA9CE" stroke="#7E698E" stroke-width="0.85"/>' +
      '<rect x="9.6" y="11.0" width="8.8" height="2.4" rx="0.9" fill="#DCE2E8"/>' +
      '<rect x="5.2" y="13.2" width="17.6" height="18.2" rx="4.8" fill="#EFE7F4" stroke="#8F78A0" stroke-width="1.05"/>' +
      '<rect x="7.4" y="15.4" width="3.6" height="13.4" rx="1.8" fill="#FFFFFF" fill-opacity="0.72"/>' +
      '<circle cx="15.6" cy="22.4" r="3.1" fill="#C9B2DA" fill-opacity="0.82"/>' +
    '</svg>'
  );
}

function svgPowderPot(powder) {
  const isClear = powder.id === "clear";
  return (
    '<svg viewBox="0 0 32 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<rect x="4.5" y="13.2" width="23" height="16.4" rx="5.2" fill="#FAF6F2" stroke="#9F8B80" stroke-width="1.05"/>' +
      '<ellipse cx="16" cy="13.6" rx="11.5" ry="4.6" fill="#E6DBD4" stroke="#9F8B80" stroke-width="1.0"/>' +
      '<ellipse cx="16" cy="13.8" rx="9.2" ry="3.3" fill="' + powder.powderHex + '"/>' +
      '<path d="M9.0 13.8 Q16 10.6 23.0 13.8 Q16 16.4 9.0 13.8 Z" fill="' + powder.hex + '" fill-opacity="' + (isClear ? '0.65' : '0.92') + '"/>' +
      '<rect x="7.4" y="19.6" width="17.2" height="5.4" rx="2.0" fill="' + powder.hex + '" fill-opacity="' + (isClear ? '0.52' : '0.88') + '" stroke="rgba(128,96,86,0.22)" stroke-width="0.6"/>' +
      '<path d="M7.6 18.0 L7.6 27.2" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" stroke-opacity="0.65"/>' +
    '</svg>'
  );
}

function svgSkipToTop() {
  return (
    '<svg viewBox="0 0 28 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<circle cx="14" cy="17" r="10.2" fill="#EFF7FC" stroke="#6E99B6" stroke-width="1.15"/>' +
      '<path d="M10.2 12.6 L15.6 17 L10.2 21.4 Z" fill="#4D7E9F"/>' +
      '<path d="M15.8 12.6 L21.2 17 L15.8 21.4 Z" fill="#4D7E9F"/>' +
      '<path d="M21.0 9.0 L21.6 10.6 L23.2 11.2 L21.6 11.8 L21.0 13.4 L20.4 11.8 L18.8 11.2 L20.4 10.6 Z" fill="#E6AE40"/>' +
    '</svg>'
  );
}

function svgEmery() {
  return (
    '<svg viewBox="0 0 28 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<g transform="translate(14, 20) rotate(14)">' +
        '<rect x="-5.5" y="-18" width="11" height="36" rx="5.5" fill="#7D6961" stroke="#574740" stroke-width="0.9"/>' +
        '<rect x="-1.4" y="-16.5" width="2.8" height="33" rx="1.4" fill="#F2E2D9" fill-opacity="0.90"/>' +
      '</g>' +
    '</svg>'
  );
}

function svgBufferBlock() {
  return (
    '<svg viewBox="0 0 36 36" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<g transform="translate(18, 19) rotate(-14)">' +
        '<rect x="-14" y="-8.5" width="28" height="6.8" rx="2.8" fill="#CEB9E2" stroke="#8E75A8" stroke-width="0.8"/>' +
        '<rect x="-14" y="-2.2" width="28" height="5.2" rx="1.2" fill="#F7F1E8" stroke="#C8BBAE" stroke-width="0.6"/>' +
        '<rect x="-14" y="2.8" width="28" height="5.4" rx="2.4" fill="#D5C6DE" stroke="#9682A6" stroke-width="0.8"/>' +
        '<line x1="-11" y1="-6.2" x2="11" y2="-6.2" stroke="#FFFFFF" stroke-opacity="0.60" stroke-width="1.1" stroke-linecap="round"/>' +
      '</g>' +
    '</svg>'
  );
}

function svgShapeTip(shape) {
  let d = "";
  if (shape === "round") {
    d = "M5 3 C5 1 17 1 17 3 L17 12 C17 18.6 5 18.6 5 12 Z";
  } else if (shape === "squoval") {
    d = "M5 3 C5 1 17 1 17 3 L17 14 C17 17.6 14.4 18.5 11 18.5 C7.6 18.5 5 17.6 5 14 Z";
  } else if (shape === "coffin") {
    d = "M5 3 C5 1 17 1 17 3 L14.8 18.2 L7.2 18.2 Z";
  } else if (shape === "almond") {
    d = "M5 3 C5 1 17 1 17 3 C17 11.5 13.8 18.6 11 18.6 C8.2 18.6 5 11.5 5 3 Z";
  } else if (shape === "stiletto") {
    d = "M5 3 C5 1 17 1 17 3 C16.2 10.5 13.2 15.8 11 19.2 C8.8 15.8 5.8 10.5 5 3 Z";
  } else {
    d = "M5 3 C5 1 17 1 17 3 L17 17.2 C17 18 16.4 18.5 15.5 18.5 L6.5 18.5 C5.6 18.5 5 18 5 17.2 Z";
  }
  return '<svg viewBox="0 0 22 21" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="' + d + '" fill="#F5D7CF" stroke="#9B6C61" stroke-width="1.3"/></svg>';
}

function svgCleanBrush() {
  return (
    '<svg viewBox="0 0 28 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<g transform="translate(14, 17) rotate(24)">' +
        '<path d="M-1.8 -3 L1.8 -3 L1.2 15.5 C1.2 16.4 -1.2 16.4 -1.2 15.5 Z" fill="#F1E7DD" stroke="#9E8B7F" stroke-width="0.75"/>' +
        '<rect x="-2.0" y="-8.2" width="4.0" height="5.4" rx="0.8" fill="#D5DCE3" stroke="#7E8894" stroke-width="0.7"/>' +
        '<path d="M-1.9 -8.2 L1.9 -8.2 L1.5 -15.2 L-1.9 -12.0 Z" fill="#3D5A6C" stroke="#2A4252" stroke-width="0.6"/>' +
        '<path d="M-1.8 -11.9 L1.5 -15.2 L1.6 -13.6 L-1.8 -10.8 Z" fill="#7ED3EC" fill-opacity="0.9"/>' +
      '</g>' +
    '</svg>'
  );
}

function svgBottle(hex, isBase) {
  const fill = isBase ? "#F8F3EE" : hex;
  return (
    '<svg viewBox="0 0 28 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<rect x="10.2" y="1.8" width="7.6" height="11.2" rx="2.2" fill="#2A2220"/>' +
      '<rect x="11.4" y="3" width="1.6" height="8.5" rx="0.8" fill="#FFFFFF" fill-opacity="0.24"/>' +
      '<rect x="4.8" y="12.8" width="18.4" height="18.6" rx="5" fill="' + fill + '" stroke="rgba(64,42,36,0.28)" stroke-width="1.1"/>' +
      '<rect x="7.2" y="15.0" width="3.8" height="13.4" rx="1.9" fill="#FFFFFF" fill-opacity="' + (isBase ? '0.72' : '0.38') + '"/>' +
    '</svg>'
  );
}

function svgTopBottle(isMatte) {
  if (isMatte) {
    return (
      '<svg viewBox="0 0 28 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
        '<rect x="10.2" y="1.8" width="7.6" height="11.2" rx="2.2" fill="#46403E"/>' +
        '<rect x="11.4" y="3" width="1.5" height="8.5" rx="0.7" fill="#FFFFFF" fill-opacity="0.10"/>' +
        '<rect x="4.8" y="12.8" width="18.4" height="18.6" rx="5" fill="#E3DBD3" stroke="rgba(96,82,74,0.36)" stroke-width="1.1"/>' +
        '<rect x="6.8" y="15.0" width="14.4" height="14.2" rx="3.4" fill="#F5F0EA" fill-opacity="0.78"/>' +
        '<rect x="7.6" y="15.8" width="3.4" height="12.4" rx="1.7" fill="#FFFFFF" fill-opacity="0.30"/>' +
      '</svg>'
    );
  }
  return (
    '<svg viewBox="0 0 28 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<rect x="10.2" y="1.8" width="7.6" height="11.2" rx="2.2" fill="#181413"/>' +
      '<rect x="11.4" y="3" width="1.8" height="8.5" rx="0.8" fill="#FFFFFF" fill-opacity="0.42"/>' +
      '<rect x="4.8" y="12.8" width="18.4" height="18.6" rx="5" fill="#E4F4FF" stroke="rgba(72,110,140,0.38)" stroke-width="1.1"/>' +
      '<path d="M7.4 29.2 L15.2 14.4 L18.8 14.4 L11.0 29.2 Z" fill="#FFFFFF" fill-opacity="0.90"/>' +
      '<path d="M19.2 16.5 L19.7 18.0 L21.2 18.5 L19.7 19.0 L19.2 20.5 L18.7 19.0 L17.2 18.5 L18.7 18.0 Z" fill="#FFFFFF"/>' +
    '</svg>'
  );
}

function svgOilDropper() {
  return (
    '<svg viewBox="0 0 28 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<g transform="translate(14, 17) rotate(22)">' +
        '<rect x="-3.4" y="3.5" width="6.8" height="11.5" rx="3.4" fill="#2A2220"/>' +
        '<rect x="-4.0" y="0.5" width="8.0" height="3.6" rx="1.2" fill="#D4AF6A" stroke="#9A7638" stroke-width="0.6"/>' +
        '<path d="M-2.4 0.5 L-2.4 -9.5 L-0.8 -14.2 L0.8 -14.2 L2.4 -9.5 L2.4 0.5 Z" fill="#FFF8E8" fill-opacity="0.85" stroke="#B89B74" stroke-width="0.7"/>' +
        '<path d="M-1.9 -3.5 L1.9 -3.5 L1.8 -9.2 L0.6 -13.0 L-0.6 -13.0 L-1.8 -9.2 Z" fill="#E8A938"/>' +
        '<circle cx="0" cy="-16.2" r="1.7" fill="#F0B94A"/>' +
      '</g>' +
    '</svg>'
  );
}

function svgOilMassage() {
  return (
    '<svg viewBox="0 0 28 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<circle cx="14" cy="17" r="9.5" fill="#FDF1D6" stroke="#D49B2D" stroke-width="1.2" stroke-dasharray="3 2"/>' +
      '<circle cx="14" cy="17" r="5.2" fill="#F3C365" fill-opacity="0.72"/>' +
      '<path d="M14 9.5 L14.9 12.2 L17.6 13.1 L14.9 14.0 L14 16.7 L13.1 14.0 L10.4 13.1 L13.1 12.2 Z" fill="#FFFFFF"/>' +
    '</svg>'
  );
}

export function syncModeUI() {
  const isAcrylic = isAcrylicMode();
  const busy = isBusy();
  const modeLocked = isModeLocked() || busy;
  const lenLocked = isLengthLocked() || busy;

  if (dom.modeNaturalBtn) {
    dom.modeNaturalBtn.classList.toggle("active", !isAcrylic);
    dom.modeNaturalBtn.disabled = modeLocked;
  }
  if (dom.modeAcrylicBtn) {
    dom.modeAcrylicBtn.classList.toggle("active", isAcrylic);
    dom.modeAcrylicBtn.disabled = modeLocked;
  }
  if (dom.lengthGroup) dom.lengthGroup.classList.toggle("hidden", !isAcrylic);

  for (const key of Object.keys(LENGTHS)) {
    const btn = dom.lengthBtns[key];
    if (btn) {
      btn.classList.toggle("active", app.nailData.length === key);
      btn.disabled = lenLocked;
    }
  }
}

/* =========================================================================
   DOCK & HEADER UI UPDATES
   ========================================================================= */
export function buildDock() {
  syncModeUI();
  syncStepStrip();
  const dockRow = dom.dockRow;
  dockRow.innerHTML = "";
  const step = getStep();

  if (step === "cuticles") {
    dockRow.className = "dock-row";
    const card = document.createElement("button");
    card.type = "button";
    card.className = "tool-card";
    card.innerHTML =
      svgPusher() +
      '<span class="tool-card-text">' +
        '<span class="tool-card-title">Cuticle Pusher</span>' +
        '<span class="tool-card-sub">Push upward to reveal lunula</span>' +
      '</span>';
    dockRow.appendChild(card);
    updateUI();
    return;
  }

  if (step === "tip") {
    dockRow.className = "dock-row";
    const lenLabel = LENGTHS[app.nailData.length]?.label || "M";

    const glueBtn = document.createElement("button");
    glueBtn.type = "button";
    glueBtn.id = "glueBtn";
    glueBtn.className = "dock-btn" + (app.activeTool === "glue" ? " active" : "");
    glueBtn.innerHTML = svgGlueBottle() + "<span>Nail Glue</span>";
    glueBtn.addEventListener("click", () => {
      if (isBusy() || app.nailData.phases.tip.cured) return;
      app.activeTool = "glue";
      resetIdle(300);
      buildDock();
    });
    dockRow.appendChild(glueBtn);

    const tipBtn = document.createElement("button");
    tipBtn.type = "button";
    tipBtn.id = "tipBtn";
    tipBtn.className = "dock-btn" + (app.activeTool === "tip" ? " active" : "");
    tipBtn.innerHTML = svgAcrylicTip() + "<span>Tip • " + lenLabel + "</span>";
    tipBtn.addEventListener("click", () => {
      if (isBusy() || app.nailData.phases.tip.cured) return;
      if (!app.nailData.phases.tip.glueDone) {
        showToast("Brush nail glue on the free edge first");
        setTimeout(hideToast, 1600);
        return;
      }
      app.activeTool = "tip";
      resetIdle(300);
      buildDock();
    });
    dockRow.appendChild(tipBtn);

    updateUI();
    return;
  }

  if (step === "file") {
    const isAcrylic = isAcrylicMode();
    dockRow.className = isAcrylic ? "dock-row scrollable" : "dock-row";

    if (!isAcrylic) {
      const emery = document.createElement("div");
      emery.className = "tool-card";
      emery.style.padding = "5.5px 10px";
      emery.style.cursor = "default";
      emery.innerHTML =
        svgEmery() +
        '<span class="tool-card-text">' +
          '<span class="tool-card-title">Emery Board</span>' +
          '<span class="tool-card-sub">Stops at guide</span>' +
        '</span>';
      dockRow.appendChild(emery);
    }

    const group = document.createElement("div");
    group.className = "shape-group";
    const shapes = SHAPES_BY_MODE[app.nailData.mode] || SHAPES_BY_MODE.natural;
    const locked = isShapeLocked();

    for (let i = 0; i < shapes.length; i++) {
      const sh = shapes[i];
      const isSelected = app.nailData.shape === sh;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.shape = sh;
      btn.className = "shape-btn" + (isSelected ? " active" : "");
      if (locked && !isSelected) {
        btn.style.opacity = "0.44";
      }
      btn.innerHTML = svgShapeTip(sh) + "<span>" + capFirst(sh) + "</span>";
      btn.addEventListener("click", () => {
        if (isBusy() || app.nailData.shape === sh) return;
        if (isShapeLocked()) {
          showToast("Undo filing to switch shapes");
          setTimeout(hideToast, 1700);
          return;
        }
        hooks.pushUndo();
        app.nailData.shape = sh;
        app.fileGlint.played = false;
        recalcFile();
        buildDock();
      });
      group.appendChild(btn);
    }
    dockRow.appendChild(group);
    updateUI();
    return;
  }

  if (step === "primer") {
    dockRow.className = "dock-row";
    const primerCard = document.createElement("button");
    primerCard.type = "button";
    primerCard.className = "tool-card";
    primerCard.innerHTML =
      svgPrimerBottle() +
      '<span class="tool-card-text">' +
        '<span class="tool-card-title">Bond Primer</span>' +
        '<span class="tool-card-sub">Brush exposed natural nail bed</span>' +
      '</span>';
    dockRow.appendChild(primerCard);
    updateUI();
    return;
  }

  if (step === "acrylic") {
    dockRow.className = "dock-row scrollable";

    const cleanBtn = document.createElement("button");
    cleanBtn.type = "button";
    cleanBtn.id = "cleanBtn";
    cleanBtn.className = "dock-btn" + (app.activeTool === "clean" ? " active" : "");
    cleanBtn.innerHTML = svgCleanBrush() + "<span>Clean</span>";
    cleanBtn.addEventListener("click", () => {
      if (isBusy()) return;
      app.activeTool = "clean";
      resetIdle(300);
      buildDock();
    });
    dockRow.appendChild(cleanBtn);

    const shortLabels = {
      clear: "Clear",
      cover_pink: "Pink",
      soft_nude: "Nude",
      milky_white: "Milky"
    };

    for (let i = 0; i < ACRYLIC_POWDERS.length; i++) {
      const pow = ACRYLIC_POWDERS[i];
      const pBtn = document.createElement("button");
      pBtn.type = "button";
      const sel = app.activeTool === "kolinsky" && app.activePowder.id === pow.id;
      pBtn.className = "dock-btn" + (sel ? " active" : "");
      pBtn.innerHTML = svgPowderPot(pow) + "<span>" + (shortLabels[pow.id] || pow.name) + "</span>";
      pBtn.addEventListener("click", () => {
        if (isBusy()) return;
        app.activeTool = "kolinsky";
        app.activePowder = pow;
        app.nailData.acrylicPowder = pow.id;
        resetIdle(300);
        buildDock();
      });
      dockRow.appendChild(pBtn);
    }

    updateUI();
    return;
  }

  if (step === "refine") {
    dockRow.className = "dock-row";
    const refineCard = document.createElement("button");
    refineCard.type = "button";
    refineCard.className = "tool-card";
    refineCard.innerHTML =
      svgEmery() +
      '<span class="tool-card-text">' +
        '<span class="tool-card-title">Refine File</span>' +
        '<span class="tool-card-sub">Crisp acrylic sidewalls &amp; tip</span>' +
      '</span>';
    dockRow.appendChild(refineCard);
    updateUI();
    return;
  }

  if (step === "buff") {
    dockRow.className = "dock-row";
    const buffCard = document.createElement("button");
    buffCard.type = "button";
    buffCard.className = "tool-card";
    buffCard.innerHTML =
      svgBufferBlock() +
      '<span class="tool-card-text">' +
        '<span class="tool-card-title">Foam Buffer</span>' +
        '<span class="tool-card-sub">' + (isAcrylicMode() ? "Smooth sculpted acrylic surface" : "Rub to smooth ridges &amp; shine") + '</span>' +
      '</span>';
    dockRow.appendChild(buffCard);
    updateUI();
    return;
  }

  if (step === "base") {
    dockRow.className = "dock-row";
    const cleanBtn = document.createElement("button");
    cleanBtn.type = "button";
    cleanBtn.id = "cleanBtn";
    cleanBtn.className = "dock-btn" + (app.activeTool === "clean" ? " active" : "");
    cleanBtn.innerHTML = svgCleanBrush() + "<span>Clean</span>";
    cleanBtn.addEventListener("click", () => {
      if (isBusy()) return;
      app.activeTool = "clean";
      resetIdle(300);
      buildDock();
    });
    dockRow.appendChild(cleanBtn);

    const baseBtn = document.createElement("button");
    baseBtn.type = "button";
    baseBtn.className = "dock-btn" + (app.activeTool === "base" ? " active" : "");
    baseBtn.innerHTML = svgBottle(BASE_COAT.hex, true) + "<span>Base Coat</span>";
    baseBtn.addEventListener("click", () => {
      if (isBusy()) return;
      app.activeTool = "base";
      resetIdle(300);
      buildDock();
    });
    dockRow.appendChild(baseBtn);
    updateUI();
    return;
  }

  if (step === "coat1" || step === "coat2") {
    dockRow.className = "dock-row scrollable";

    // Pure acrylic sets: one-tap Skip to Top Coat sits right before the color pots
    if (step === "coat1" && isAcrylicMode()) {
      const skipBtn = document.createElement("button");
      skipBtn.type = "button";
      skipBtn.id = "skipTopBtn";
      skipBtn.className = "dock-btn";
      skipBtn.innerHTML = svgSkipToTop() + "<span>Skip → Top</span>";
      skipBtn.style.display = app.layerHas.wet ? "none" : "";
      skipBtn.addEventListener("click", () => {
        if (isBusy() || app.layerHas.wet) return;
        hooks.skipToTopCoat();
      });
      dockRow.appendChild(skipBtn);
    }

    const cBtn = document.createElement("button");
    cBtn.type = "button";
    cBtn.id = "cleanBtn";
    cBtn.className = "dock-btn" + (app.activeTool === "clean" ? " active" : "");
    cBtn.innerHTML = svgCleanBrush() + "<span>Clean</span>";
    cBtn.addEventListener("click", () => {
      if (isBusy()) return;
      app.activeTool = "clean";
      resetIdle(300);
      buildDock();
    });
    dockRow.appendChild(cBtn);

    for (let p = 0; p < POLISHES.length; p++) {
      const pol = POLISHES[p];
      const pBtn = document.createElement("button");
      pBtn.type = "button";
      const sel = app.activeTool === "color" && app.activePolish.id === pol.id;
      pBtn.className = "dock-btn" + (sel ? " active" : "");
      pBtn.innerHTML = svgBottle(pol.hex, false) + "<span>" + pol.name.split(" ")[0] + "</span>";
      pBtn.addEventListener("click", () => {
        if (isBusy()) return;
        app.activeTool = "color";
        app.activePolish = pol;
        resetIdle(300);
        buildDock();
      });
      dockRow.appendChild(pBtn);
    }
    updateUI();
    return;
  }

  if (step === "top") {
    dockRow.className = "dock-row";
    const tCleanBtn = document.createElement("button");
    tCleanBtn.type = "button";
    tCleanBtn.id = "cleanBtn";
    tCleanBtn.className = "dock-btn" + (app.activeTool === "clean" ? " active" : "");
    tCleanBtn.innerHTML = svgCleanBrush() + "<span>Clean</span>";
    tCleanBtn.addEventListener("click", () => {
      if (isBusy()) return;
      app.activeTool = "clean";
      resetIdle(300);
      buildDock();
    });
    dockRow.appendChild(tCleanBtn);

    const shinyBtn = document.createElement("button");
    shinyBtn.type = "button";
    shinyBtn.className = "dock-btn" + (app.activeTool === "top_shiny" ? " active" : "");
    shinyBtn.innerHTML = svgTopBottle(false) + "<span>Shiny</span>";
    shinyBtn.addEventListener("click", () => {
      if (isBusy()) return;
      app.activeTool = "top_shiny";
      resetIdle(300);
      buildDock();
    });
    dockRow.appendChild(shinyBtn);

    const matteBtn = document.createElement("button");
    matteBtn.type = "button";
    matteBtn.className = "dock-btn" + (app.activeTool === "top_matte" ? " active" : "");
    matteBtn.innerHTML = svgTopBottle(true) + "<span>Matte</span>";
    matteBtn.addEventListener("click", () => {
      if (isBusy()) return;
      app.activeTool = "top_matte";
      resetIdle(300);
      buildDock();
    });
    dockRow.appendChild(matteBtn);
    updateUI();
    return;
  }

  if (step === "oil") {
    dockRow.className = "dock-row";
    const dropBtn = document.createElement("button");
    dropBtn.type = "button";
    dropBtn.id = "oilDropBtn";
    dropBtn.className = "dock-btn" + (app.activeTool === "oil_dropper" ? " active" : "");
    dropBtn.innerHTML = svgOilDropper() + "<span>Dropper</span>";
    dropBtn.addEventListener("click", () => {
      if (isBusy()) return;
      app.activeTool = "oil_dropper";
      resetIdle(300);
      buildDock();
    });
    dockRow.appendChild(dropBtn);

    const msgBtn = document.createElement("button");
    msgBtn.type = "button";
    msgBtn.id = "oilMassageBtn";
    msgBtn.className = "dock-btn" + (app.activeTool === "oil_massage" ? " active" : "");
    msgBtn.innerHTML = svgOilMassage() + "<span>Massage</span>";
    msgBtn.addEventListener("click", () => {
      if (isBusy()) return;
      if (app.nailData.oilBeads.length === 0 && app.nailData.metrics.oil < 0.05) {
        showToast("Drop oil along cuticle first");
        setTimeout(hideToast, 1400);
        return;
      }
      app.activeTool = "oil_massage";
      resetIdle(300);
      buildDock();
    });
    dockRow.appendChild(msgBtn);
    updateUI();
    return;
  }

  dockRow.className = "dock-row";
  const bar = document.createElement("div");
  bar.className = "complete-bar";
  bar.innerHTML = '<span class="complete-badge">✦ Manicure Complete</span>';
  const again = document.createElement("button");
  again.type = "button";
  again.className = "new-nail-btn";
  again.textContent = "New Nail";
  again.addEventListener("click", () => hooks.triggerReset());
  bar.appendChild(again);
  dockRow.appendChild(bar);
  updateUI();
}

export function countUnmeltedBeads() {
  let n = 0;
  for (let i = 0; i < app.nailData.oilBeads.length; i++) {
    if (app.nailData.oilBeads[i].melt < 0.85) n++;
  }
  return n;
}

export function updateUI() {
  syncModeUI();
  syncStepStrip();
  const nailData = app.nailData;
  const idx = nailData.stepIndex;
  const step = getStep();
  const busy = isBusy();
  const steps = getSteps();
  const labels = getStepLabels();

  for (let i = 0; i < dom.stepPills.length; i++) {
    const el = dom.stepPills[i];
    const stepKey = steps[i];
    const isSkipped = (stepKey === "coat1" && nailData.phases.coat1.skipped) ||
                      (stepKey === "coat2" && nailData.phases.coat2.skipped);
    if (idx > i) {
      el.className = "step-pill done";
      el.textContent = (isSkipped ? "– " : "✓ ") + labels[i];
    } else if (idx === i) {
      el.className = "step-pill active";
      el.textContent = labels[i];
    } else {
      el.className = "step-pill";
      el.textContent = labels[i];
    }
  }
  centerActiveStepPill(idx);

  dom.undoBtn.disabled = app.undoStack.length === 0 || busy || step === "complete";
  dom.removerBtn.disabled = busy;

  const lenLabel = LENGTHS[nailData.length]?.label || "M";
  const modePrefix = isAcrylicMode() ? (lenLabel + " ") : "";

  if (step === "cuticles") {
    const cp = recalcCuticles();
    const cReady = cp >= 0.92 && !busy;
    dom.pillDot.style.backgroundColor = "#9aa3ad";
    dom.pillLabel.textContent = "Cuticle Pusher";
    dom.progressText.textContent = Math.min(100, Math.round(cp * 100)) + "% cleared";
    dom.barFill.style.width = Math.min(100, (cp / 0.92) * 100) + "%";
    dom.barFill.className = "bar-fill" + (cReady ? " met" : "");
    dom.badgeChip.className = cReady ? "badge-chip ready" : "badge-chip";
    dom.badgeChip.textContent = cReady ? "Ready!" : "";
    dom.nextBtn.textContent = isAcrylicMode() ? "Next: Tip & Glue →" : "Next: File →";
    dom.nextBtn.disabled = !cReady;
    dom.nextBtn.classList.toggle("unlocked", cReady);
    return;
  }

  if (step === "tip") {
    const tipPhase = nailData.phases.tip;
    const gp = nailData.metrics.glue;
    const readyToCure = tipPhase.glueDone && tipPhase.placed && !tipPhase.cured && !busy;

    const tipBtn = document.getElementById("tipBtn");
    if (tipBtn) {
      tipBtn.classList.toggle("gold-pulse", tipPhase.glueDone && !tipPhase.placed && app.activeTool === "glue");
    }

    if (!tipPhase.glueDone) {
      dom.pillDot.style.backgroundColor = "#d87a8e";
      dom.pillLabel.textContent = "Nail Glue";
      dom.progressText.textContent = Math.min(100, Math.round((gp / 0.78) * 100)) + "% glued";
      dom.barFill.style.width = Math.min(50, (gp / 0.78) * 50) + "%";
      dom.barFill.className = "bar-fill";
      dom.badgeChip.className = "badge-chip";
      dom.badgeChip.textContent = "";
    } else if (!tipPhase.placed) {
      dom.pillDot.style.backgroundColor = "#e7d4cb";
      dom.pillLabel.textContent = "Tip • " + lenLabel;
      dom.progressText.textContent = "Align on seam";
      dom.barFill.style.width = "68%";
      dom.barFill.className = "bar-fill gold";
      dom.badgeChip.className = "badge-chip gold";
      dom.badgeChip.textContent = "Drag tip";
    } else {
      dom.pillDot.style.backgroundColor = "#7ec48c";
      dom.pillLabel.textContent = "Tip • " + lenLabel;
      dom.progressText.textContent = "Aligned!";
      dom.barFill.style.width = "100%";
      dom.barFill.className = "bar-fill met";
      dom.badgeChip.className = "badge-chip ready";
      dom.badgeChip.textContent = "Ready!";
    }

    dom.nextBtn.textContent = "Flash Cure →";
    dom.nextBtn.disabled = !readyToCure;
    dom.nextBtn.classList.toggle("unlocked", readyToCure);
    return;
  }

  if (step === "file") {
    const fp = recalcFile();
    const fReady = fp >= 0.93 && !busy;
    const locked = isShapeLocked();

    const shapeBtns = dom.dockRow.querySelectorAll(".shape-btn");
    for (let i = 0; i < shapeBtns.length; i++) {
      const b = shapeBtns[i];
      const isSelected = b.dataset.shape === nailData.shape;
      b.style.opacity = (locked && !isSelected) ? "0.44" : "1";
    }

    dom.pillDot.style.backgroundColor = "#8a6159";
    dom.pillLabel.textContent = (isAcrylicMode() ? "Shape • " : "File • ") + modePrefix + capFirst(nailData.shape);
    dom.progressText.textContent = Math.min(100, Math.round(fp * 100)) + "% shaped";
    dom.barFill.style.width = Math.min(100, (fp / 0.93) * 100) + "%";
    dom.barFill.className = "bar-fill" + (fReady ? " met" : "");
    dom.badgeChip.className = fReady ? "badge-chip ready" : "badge-chip";
    dom.badgeChip.textContent = fReady ? "Ready!" : "";
    dom.nextBtn.textContent = isAcrylicMode() ? "Next: Primer →" : "Next: Buff →";
    dom.nextBtn.disabled = !fReady;
    dom.nextBtn.classList.toggle("unlocked", fReady);
    return;
  }

  if (step === "primer") {
    const pp = nailData.metrics.primer;
    const pReady = pp >= 0.85 && !busy;
    dom.pillDot.style.backgroundColor = "#c6b2d6";
    dom.pillLabel.textContent = "Bond Primer";
    dom.progressText.textContent = Math.min(100, Math.round(pp * 100)) + "% primed";
    dom.barFill.style.width = Math.min(100, (pp / 0.85) * 100) + "%";
    dom.barFill.className = "bar-fill" + (pReady ? " met" : "");
    dom.badgeChip.className = pReady ? "badge-chip ready" : "badge-chip";
    dom.badgeChip.textContent = pReady ? "Ready!" : "";
    dom.nextBtn.textContent = "Next: Acrylic →";
    dom.nextBtn.disabled = !pReady;
    dom.nextBtn.classList.toggle("unlocked", pReady);
    return;
  }

  if (step === "acrylic") {
    const ap = nailData.metrics.acrylic;
    const flooded = nailData.metrics.acrylicFlooded;
    const ac = app.acrylic;
    const zones = getAcrylicZones();
    const totalZones = zones.length;
    const curZoneIdx = ac.activeZone;
    const allZonesDone = curZoneIdx >= totalZones;
    const aReady = ap >= 0.90 && !flooded && !busy;

    if (app.activeTool === "clean") {
      dom.pillDot.style.backgroundColor = "#5ba5c6";
      dom.pillLabel.textContent = "Cuticle Cleanup";
    } else {
      dom.pillDot.style.backgroundColor = app.activePowder.hex;
      if (!allZonesDone && !ac.setAnim.active) {
        const z = zones[curZoneIdx];
        dom.pillLabel.textContent = "Zone " + (curZoneIdx + 1) + "/" + totalZones + " • " + z.shortName;
      } else {
        dom.pillLabel.textContent = "Acrylic • " + app.activePowder.name;
      }
    }

    dom.progressText.textContent = (allZonesDone || ac.setAnim.active)
      ? "100% sculpted"
      : (Math.min(100, Math.round(ap * 100)) + "% sculpted");
    dom.barFill.style.width = ac.setAnim.active
      ? "100%"
      : (Math.min(100, (ap / 0.90) * 100) + "%");

    if (ac.setAnim.active) {
      dom.barFill.className = "bar-fill met";
      dom.badgeChip.className = "badge-chip ready";
      dom.badgeChip.textContent = "Setting...";
    } else if (ap >= 0.90 && flooded) {
      dom.barFill.className = "bar-fill warn";
      dom.badgeChip.className = "badge-chip warn";
      dom.badgeChip.textContent = "Clean cuticle";
    } else if (aReady) {
      dom.barFill.className = "bar-fill met";
      dom.badgeChip.className = "badge-chip ready";
      dom.badgeChip.textContent = "Ready!";
    } else if (flooded) {
      dom.barFill.className = "bar-fill";
      dom.badgeChip.className = "badge-chip warn";
      dom.badgeChip.textContent = "Cuticle spill";
    } else if (ac.beadSize > 0.05) {
      dom.barFill.className = "bar-fill";
      dom.badgeChip.className = "badge-chip gold";
      dom.badgeChip.textContent = "Place bead";
    } else if (ac.liveBead && ac.liveBead.volume > 0.04) {
      dom.barFill.className = "bar-fill";
      dom.badgeChip.className = "badge-chip gold";
      dom.badgeChip.textContent = "Spread & smooth";
    } else if (ac.monomerLevel < MONOMER_DIP_MIN) {
      dom.barFill.className = "bar-fill";
      dom.badgeChip.className = "badge-chip gold";
      dom.badgeChip.textContent = "Tap monomer";
    } else {
      dom.barFill.className = "bar-fill";
      dom.badgeChip.className = "badge-chip gold";
      dom.badgeChip.textContent = "Tap powder";
    }

    const cBtn = document.getElementById("cleanBtn");
    if (cBtn) {
      cBtn.classList.toggle("clean-pulse", ap >= 0.90 && flooded && app.activeTool !== "clean");
    }

    dom.nextBtn.textContent = "Set Acrylic →";
    dom.nextBtn.disabled = !aReady;
    dom.nextBtn.classList.toggle("unlocked", aReady);
    return;
  }

  if (step === "refine") {
    const rp = recalcRefine();
    const rReady = rp >= 0.93 && !busy;
    dom.pillDot.style.backgroundColor = "#8a6159";
    dom.pillLabel.textContent = "Refine • " + modePrefix + capFirst(nailData.shape);
    dom.progressText.textContent = Math.min(100, Math.round(rp * 100)) + "% refined";
    dom.barFill.style.width = Math.min(100, (rp / 0.93) * 100) + "%";
    dom.barFill.className = "bar-fill" + (rReady ? " met" : "");
    dom.badgeChip.className = rReady ? "badge-chip ready" : "badge-chip";
    dom.badgeChip.textContent = rReady ? "Ready!" : "";
    dom.nextBtn.textContent = "Next: Buff →";
    dom.nextBtn.disabled = !rReady;
    dom.nextBtn.classList.toggle("unlocked", rReady);
    return;
  }

  if (step === "buff") {
    const bp = nailData.metrics.buff;
    const bReady = bp >= 0.90 && !busy;
    dom.pillDot.style.backgroundColor = "#b89fd0";
    dom.pillLabel.textContent = "Foam Buffer";
    dom.progressText.textContent = Math.min(100, Math.round(bp * 100)) + "% buffed";
    dom.barFill.style.width = Math.min(100, (bp / 0.90) * 100) + "%";
    dom.barFill.className = "bar-fill" + (bReady ? " met" : "");
    dom.badgeChip.className = bReady ? "badge-chip ready" : "badge-chip";
    dom.badgeChip.textContent = bReady ? "Ready!" : "";
    dom.nextBtn.textContent = isAcrylicMode() ? "Next: Coat 1 →" : "Next: Base →";
    dom.nextBtn.disabled = !bReady;
    dom.nextBtn.classList.toggle("unlocked", bReady);
    return;
  }

  if (step === "oil") {
    const op = nailData.metrics.oil;
    const totalBeads = nailData.oilBeads.length;
    const unmelted = countUnmeltedBeads();
    const oilReady = !busy && (op >= 0.85 || (op >= 0.72 && totalBeads >= 4 && unmelted === 0));

    dom.pillDot.style.backgroundColor = "#e6ae40";
    dom.pillLabel.textContent = (app.activeTool === "oil_massage") ? "Massage Oil" : "Cuticle Oil";

    if (app.activeTool === "oil_dropper" && op < 0.25) {
      dom.progressText.textContent = totalBeads + " oil " + (totalBeads === 1 ? "drop" : "drops");
      dom.barFill.style.width = Math.min(100, (totalBeads / 5) * 45) + "%";
      dom.barFill.className = "bar-fill gold";
      dom.badgeChip.className = totalBeads >= 4 ? "badge-chip gold" : "badge-chip";
      dom.badgeChip.textContent = totalBeads >= 4 ? "Tap Massage" : "";
    } else {
      dom.progressText.textContent = Math.min(100, Math.round(op * 100)) + "% hydrated";
      dom.barFill.style.width = Math.min(100, (op / 0.85) * 100) + "%";
      dom.barFill.className = "bar-fill" + (oilReady ? " met" : " gold");
      dom.badgeChip.className = oilReady ? "badge-chip ready" : "badge-chip";
      dom.badgeChip.textContent = oilReady ? "Dewy!" : "";
    }

    const mBtn = document.getElementById("oilMassageBtn");
    if (mBtn) {
      mBtn.classList.toggle("gold-pulse", app.activeTool === "oil_dropper" && totalBeads >= 4);
    }

    dom.nextBtn.textContent = "Finish Manicure →";
    dom.nextBtn.disabled = !oilReady;
    dom.nextBtn.classList.toggle("unlocked", oilReady);
    return;
  }

  if (step === "complete") {
    const finLabel = nailData.phases.top.finish === "matte" ? "Matte" : (nailData.phases.top.finish === "mixed" ? "Custom" : "Gloss");
    const dotHex = (isAcrylicMode() && nailData.phases.coat1.skipped)
      ? getPowderById(nailData.phases.acrylic.powderId || nailData.acrylicPowder).hex
      : app.activePolish.hex;
    dom.pillDot.style.backgroundColor = dotHex;
    dom.pillLabel.textContent = finLabel + " • " + modePrefix + capFirst(nailData.shape);
    dom.progressText.textContent = "100% salon finish";
    dom.barFill.style.width = "100%";
    dom.barFill.className = "bar-fill met";
    dom.badgeChip.className = "badge-chip ready";
    dom.badgeChip.textContent = "Complete!";
    dom.nextBtn.textContent = "New Nail";
    dom.nextBtn.disabled = busy;
    dom.nextBtn.classList.toggle("unlocked", !busy);
    return;
  }

  const target = (step === "base") ? 0.90 : 0.92;
  const cov = nailData.metrics.coverage;
  const flooded = nailData.metrics.flooded;
  const ready = cov >= target && !flooded && !busy;

  if (step === "coat1" && isAcrylicMode()) {
    const skipBtn = document.getElementById("skipTopBtn");
    if (skipBtn) skipBtn.style.display = app.layerHas.wet ? "none" : "";
  }

  if (app.activeTool === "clean") {
    dom.pillDot.style.backgroundColor = "#5ba5c6";
    dom.pillLabel.textContent = "Acetone Cleanup";
  } else if (step === "base") {
    dom.pillDot.style.backgroundColor = "#f0e5db";
    dom.pillLabel.textContent = "Base Coat";
  } else if (step === "top") {
    const topCfg = TOP_COATS[app.activeTool] || TOP_COATS.top_shiny;
    dom.pillDot.style.backgroundColor = topCfg.hex;
    dom.pillLabel.textContent = topCfg.name;
  } else {
    dom.pillDot.style.backgroundColor = app.activePolish.hex;
    dom.pillLabel.textContent = app.activePolish.name;
  }

  dom.progressText.textContent = Math.min(100, Math.round(cov * 100)) + "%";
  dom.barFill.style.width = Math.min(100, (cov / target) * 100) + "%";

  if (cov >= target && flooded) {
    dom.barFill.className = "bar-fill warn";
    dom.badgeChip.className = "badge-chip warn";
    dom.badgeChip.textContent = "Clean edges";
  } else if (ready) {
    dom.barFill.className = "bar-fill met";
    dom.badgeChip.className = "badge-chip ready";
    dom.badgeChip.textContent = "Ready!";
  } else {
    dom.barFill.className = "bar-fill";
    dom.badgeChip.className = "badge-chip";
    dom.badgeChip.textContent = flooded ? "Flooded" : "";
  }

  const cBtn = document.getElementById("cleanBtn");
  if (cBtn) {
    cBtn.classList.toggle("clean-pulse", cov >= target && flooded && app.activeTool !== "clean");
  }

  if (step === "base") dom.nextBtn.textContent = "Cure Base →";
  else if (step === "coat1") dom.nextBtn.textContent = "Cure Coat 1 →";
  else if (step === "coat2") dom.nextBtn.textContent = "Cure Coat 2 →";
  else dom.nextBtn.textContent = "Cure Top →";

  dom.nextBtn.disabled = !ready;
  dom.nextBtn.classList.toggle("unlocked", ready);
}
