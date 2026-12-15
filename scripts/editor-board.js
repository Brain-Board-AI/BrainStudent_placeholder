function fillTopicSelect(select, current) {
  select.innerHTML = "";
  select.add(new Option("No topic", ""));
  for (const topic of topics) {
    select.add(new Option(topicName(topic), String(topic.id)));
  }
  select.value = current ? String(current.id) : "";
}

function refreshDropdowns() {
  for (const card of cards) fillTopicSelect(card.select, card.topic);
  for (const note of textNotes) fillTopicSelect(note.select, note.topic);
  for (const topic of topics) {
    const current = topic.parent ? String(topic.parent.id) : "";
    topic.parentSelect.innerHTML = "";
    topic.parentSelect.add(new Option("Link to: none", ""));
    for (const other of topics) {
      if (other !== topic) {
        topic.parentSelect.add(new Option("Link to: " + topicName(other), String(other.id)));
      }
    }
    topic.parentSelect.value = current;
  }
}

// ---------- lines ----------

function getItemElement(ref) {
  if (!ref) return null;
  if (ref.kind === "topic") return (topics.find(function (t) { return t.id === ref.id; }) || {}).el || null;
  if (ref.kind === "card") return (cards.find(function (c) { return c.id === ref.id; }) || {}).el || null;
  if (ref.kind === "note") return (textNotes.find(function (n) { return n.id === ref.id; }) || {}).el || null;
  return null;
}

function getItemRef(el) {
  for (const topic of topics) if (topic.el === el) return { kind: "topic", id: topic.id };
  for (const card of cards) if (card.el === el) return { kind: "card", id: card.id };
  for (const note of textNotes) if (note.el === el) return { kind: "note", id: note.id };
  return null;
}

const lassoButton = document.getElementById("lassoBtn");
const lassoOverlay = document.getElementById("lassoOverlay");
const lassoTrail = document.getElementById("lassoTrail");
let lassoMode = false;
let lassoPointerId = null;
let lassoPoints = [];
let activeBoardItem = null;

function setLassoMode(enabled) {
  lassoMode = enabled;
  lassoButton.classList.toggle("on", enabled);
  lassoButton.setAttribute("aria-pressed", String(enabled));
  board.classList.toggle("lasso-active", enabled);
  if (!enabled) {
    lassoPointerId = null;
    lassoPoints = [];
    lassoOverlay.setAttribute("hidden", "");
  }
}

function clearLassoSelection() {
  for (const item of selectedItems) item.classList.remove("lasso-selected");
  selectedItems.clear();
  if (activeEl) setActive(null);
  syncToolbar();
}

function lassoPoint(e) {
  const rect = board.getBoundingClientRect();
  return { x: e.clientX - rect.left - board.clientLeft, y: e.clientY - rect.top - board.clientTop };
}

function drawLasso() {
  lassoOverlay.setAttribute("viewBox", "0 0 " + board.clientWidth + " " + board.clientHeight);
  lassoTrail.setAttribute("points", lassoPoints.map(function (point) {
    return point.x + "," + point.y;
  }).join(" "));
}

function pointInLasso(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    const crosses = (a.y > y) !== (b.y > y) &&
      x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

function beginLasso(e) {
  if (!lassoMode || e.button !== 0) return;
  if (e.target.closest("#progressMapPanel")) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (activeEl) setActive(null);
  activeBoardItem = null;
  lassoPointerId = e.pointerId;
  lassoPoints = [lassoPoint(e)];
  lassoOverlay.removeAttribute("hidden");
  drawLasso();
  board.setPointerCapture(e.pointerId);
}

function updateLasso(e) {
  if (!lassoMode || e.pointerId !== lassoPointerId) return;
  const point = lassoPoint(e);
  const previous = lassoPoints[lassoPoints.length - 1];
  if (Math.hypot(point.x - previous.x, point.y - previous.y) < 2) return;
  lassoPoints.push(point);
  drawLasso();
}

function finishLasso(e) {
  if (!lassoMode || e.pointerId !== lassoPointerId) return;
  updateLasso(e);
  const points = lassoPoints.slice();
  if (board.hasPointerCapture(e.pointerId)) board.releasePointerCapture(e.pointerId);
  lassoPointerId = null;
  lassoPoints = [];
  lassoOverlay.setAttribute("hidden", "");

  clearLassoSelection();
  if (points.length >= 3) {
    const area = points.reduce(function (sum, point, index) {
      const next = points[(index + 1) % points.length];
      return sum + point.x * next.y - next.x * point.y;
    }, 0);
    if (Math.abs(area) >= 16) {
      const boardRect = board.getBoundingClientRect();
      for (const item of world.querySelectorAll(".topic, .image-card, .note-card")) {
        const rect = item.getBoundingClientRect();
        const x = (rect.left + rect.right) / 2 - boardRect.left - board.clientLeft;
        const y = (rect.top + rect.bottom) / 2 - boardRect.top - board.clientTop;
        if (pointInLasso(x, y, points)) {
          selectedItems.add(item);
          item.classList.add("lasso-selected");
        }
      }
    }
  }
  syncToolbar();
  setLassoMode(false);
}

function cancelLasso() {
  if (lassoPointerId !== null && board.hasPointerCapture(lassoPointerId)) {
    board.releasePointerCapture(lassoPointerId);
  }
  setLassoMode(false);
}

lassoButton.addEventListener("click", function () {
  if (lassoMode) cancelLasso();
  else setLassoMode(true);
});
board.addEventListener("pointerdown", beginLasso, true);
board.addEventListener("pointermove", updateLasso);
board.addEventListener("pointerup", finishLasso);
board.addEventListener("pointercancel", cancelLasso);
board.addEventListener("pointerdown", function (e) {
  const item = e.target.closest ? e.target.closest(".topic, .image-card, .note-card") : null;
  if (selectedItems.size && item && !selectedItems.has(item)) clearLassoSelection();
  activeBoardItem = item;
}, true);
document.getElementById("studyBtn").addEventListener("click", function () {
  if (lassoMode || selectedItems.size) {
    cancelLasso();
    clearLassoSelection();
  }
});
new MutationObserver(function () {
  if (document.body.classList.contains("study-mode")) {
    cancelLasso();
    clearLassoSelection();
  }
}).observe(document.body, { attributes: true, attributeFilter: ["class"] });

function sameConnectionEndpoints(a, b) {
  return (a.from.kind === b.from.kind && a.from.id === b.from.id &&
      a.to.kind === b.to.kind && a.to.id === b.to.id) ||
    (a.from.kind === b.to.kind && a.from.id === b.to.id &&
      a.to.kind === b.from.kind && a.to.id === b.from.id);
}

function connectionExists(from, to) {
  const candidate = { from: from, to: to };
  return connections.some(function (connection) {
    return sameConnectionEndpoints(connection, candidate);
  });
}

function removeConnection(connection) {
  for (let i = connections.length - 1; i >= 0; i--) {
    if (sameConnectionEndpoints(connections[i], connection)) connections.splice(i, 1);
  }
}

let connectionPreview = null;
let selectedConnectionId = null;
let nextConnectionId = 1;
let connectionToolbar = null;

function hideConnectionToolbar() {
  if (connectionToolbar) connectionToolbar.remove();
  connectionToolbar = null;
  selectedConnectionId = null;
  updateLines();
}

function nextConnectionLabelPosition(labels) {
  const positions = labels.map(function (label) {
    return clamp(typeof label.t === "number" ? label.t : 0.5, 0, 1);
  }).sort(function (a, b) { return a - b; });
  let gapStart = 0;
  let largestGap = positions.length ? positions[0] : 1;
  for (let i = 1; i <= positions.length; i++) {
    const start = positions[i - 1];
    const end = i < positions.length ? positions[i] : 1;
    if (end - start > largestGap) {
      gapStart = start;
      largestGap = end - start;
    }
  }
  return gapStart + largestGap / 2;
}

function showConnectionToolbar(connection, fromEl, toEl) {
  if (connectionToolbar) connectionToolbar.remove();
  selectedConnectionId = connection.id;

  const toolbar = document.createElement("div");
  toolbar.className = "connection-toolbar";

  connection.labels = Array.isArray(connection.labels) ? connection.labels : [];
  connection.labels.forEach(function (item, index) {
    const editLabelBtn = document.createElement("button");
    editLabelBtn.type = "button";
    editLabelBtn.textContent = "Label " + (index + 1);
    editLabelBtn.title = item.text;
    editLabelBtn.setAttribute("aria-label", "Edit connection label " + (index + 1));
    editLabelBtn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    editLabelBtn.addEventListener("click", function () {
      const label = prompt("Edit connection label (leave blank to remove):", item.text);
      if (label !== null) {
        pushHistory();
        if (label.trim()) {
          item.text = label.slice(0, 120);
        } else {
          connection.labels.splice(index, 1);
        }
        scheduleSave();
        updateLines();
        showConnectionToolbar(connection, fromEl, toEl);
      }
    });
    toolbar.appendChild(editLabelBtn);
  });

  const addLabelBtn = document.createElement("button");
  addLabelBtn.type = "button";
  addLabelBtn.textContent = "Add label";
  addLabelBtn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
  addLabelBtn.addEventListener("click", function () {
    const label = prompt("Connection label:");
    if (label !== null && label.trim()) {
      pushHistory();
      connection.labels.push({
        text: label.slice(0, 120),
        t: nextConnectionLabelPosition(connection.labels)
      });
      scheduleSave();
      updateLines();
      showConnectionToolbar(connection, fromEl, toEl);
    }
  });
  toolbar.appendChild(addLabelBtn);

  const styleSelect = document.createElement("select");
  styleSelect.title = "Connection line style";
  styleSelect.add(new Option("Solid", "solid"));
  styleSelect.add(new Option("Dashed", "dashed"));
  styleSelect.add(new Option("Dotted", "dotted"));
  styleSelect.add(new Option("Curved", "curved"));
  styleSelect.value = connection.lineStyle || "solid";
  styleSelect.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
  styleSelect.addEventListener("change", function () {
    pushHistory();
    connection.lineStyle = styleSelect.value;
    scheduleSave();
    updateLines();
  });

  // NEW: arrow chooser
  const arrowSelect = document.createElement("select");
  arrowSelect.title = "Connection arrowheads";
  arrowSelect.add(new Option("No arrows", "none"));
  arrowSelect.add(new Option("Arrow at end", "end"));
  arrowSelect.add(new Option("Arrow at start", "start"));
  arrowSelect.add(new Option("Both ends", "both"));
  arrowSelect.value = connection.arrow || "none";
  arrowSelect.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
  arrowSelect.addEventListener("change", function () {
    pushHistory();
    connection.arrow = arrowSelect.value;
    scheduleSave();
    updateLines();
  });

  if (document.body.dataset.kind === "mindmap") {
    const lineWidthSelect = document.createElement("select");
    lineWidthSelect.title = "Connection line thickness";
    lineWidthSelect.setAttribute("aria-label", "Connection line thickness");
    for (let width = 1; width <= 6; width++) {
      lineWidthSelect.add(new Option(width + " px", String(width)));
    }
    lineWidthSelect.value = String(
      Number.isFinite(connection.lineWidth) ? clamp(Math.round(connection.lineWidth), 1, 6) : 3
    );
    lineWidthSelect.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    lineWidthSelect.addEventListener("change", function () {
      pushHistory();
      connection.lineWidth = Number(lineWidthSelect.value);
      scheduleSave();
      updateLines();
    });

    const lineColorInput = document.createElement("input");
    lineColorInput.type = "color";
    lineColorInput.className = "connection-color";
    lineColorInput.title = "Connection line colour";
    lineColorInput.setAttribute("aria-label", "Connection line colour");
    lineColorInput.value = /^#[0-9a-f]{6}$/i.test(connection.lineColor || "")
      ? connection.lineColor
      : "#64748b";
    lineColorInput.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    lineColorInput.addEventListener("change", function () {
      pushHistory();
      connection.lineColor = lineColorInput.value;
      scheduleSave();
      updateLines();
    });

    toolbar.append(lineWidthSelect, lineColorInput);
  }

  const deleteBtn = document.createElement("button");
  deleteBtn.type = "button";
  deleteBtn.className = "connection-delete";
  deleteBtn.textContent = "Delete";
  deleteBtn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
  deleteBtn.addEventListener("click", function () {
    pushHistory();
    removeConnection(connection);
    hideConnectionToolbar();
    scheduleSave();
  });

  toolbar.append(styleSelect, arrowSelect, deleteBtn);
  world.appendChild(toolbar);
  connectionToolbar = toolbar;
  const x1 = fromEl.offsetLeft + fromEl.offsetWidth / 2;
  const y1 = fromEl.offsetTop + fromEl.offsetHeight / 2;
  const x2 = toEl.offsetLeft + toEl.offsetWidth / 2;
  const y2 = toEl.offsetTop + toEl.offsetHeight / 2;
  toolbar.style.left = (x1 + x2) / 2 - toolbar.offsetWidth / 2 + "px";
  toolbar.style.top = (y1 + y2) / 2 - toolbar.offsetHeight - 12 + "px";
}

function addConnection(from, to) {
  if (!from || !to || (from.kind === to.kind && from.id === to.id)) return;
  if (connectionExists(from, to)) return;
  nextConnectionId = Math.max(nextConnectionId, ...connections.map(function (c) { return c.id; }).concat([0])) + 1;
  connections.push({
    id: nextConnectionId,
    from: from,
    to: to,
    labels: [],
    lineStyle: "solid",
    lineWidth: 3,
    lineColor: "#64748b",
    curveOffset: 55,
    fmt: copyFmt(NOTES_DEFAULT)
  });
}

function makeConnectorDot(el) {
  const dot = document.createElement("button");
  dot.type = "button";
  dot.className = "connector-dot";
  dot.title = "Drag to connect";
  el.appendChild(dot);

  dot.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    e.stopPropagation();
    dot.setPointerCapture(e.pointerId);
    const rect = el.getBoundingClientRect();
    connectionPreview = document.createElementNS("http://www.w3.org/2000/svg", "line");
    connectionPreview.setAttribute("stroke", "#4f5fd1");
    connectionPreview.setAttribute("stroke-width", "3");
    connectionPreview.setAttribute("stroke-dasharray", "7 5");
    connectionPreview.setAttribute("stroke-linecap", "round");
    connectionPreview.setAttribute("pointer-events", "none");
    svg.appendChild(connectionPreview);
    connectionPreview.setAttribute("x1", el.offsetLeft + el.offsetWidth / 2);
    connectionPreview.setAttribute("y1", el.offsetTop + el.offsetHeight / 2);
  });

  dot.addEventListener("pointermove", function (e) {
    if (!connectionPreview) return;
    const rect = board.getBoundingClientRect();
    connectionPreview.setAttribute("x2", (e.clientX - rect.left - panX) / zoom);
    connectionPreview.setAttribute("y2", (e.clientY - rect.top - panY) / zoom);
  });

  dot.addEventListener("pointerup", function (e) {
    if (!connectionPreview) return;
    dot.releasePointerCapture(e.pointerId);
    connectionPreview.remove();
    connectionPreview = null;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const targetEl = target && target.closest ? target.closest(".topic, .image-card, .note-card") : null;
    if (!targetEl || targetEl === el) return;
    const from = getItemRef(el);
    const to = getItemRef(targetEl);
    if (!from || !to) return;
    pushHistory();
    addConnection(from, to);
    updateLines();
    scheduleSave();
  });
}

function boundaryPoint(fromEl, toEl) {
  const x = fromEl.offsetLeft + fromEl.offsetWidth / 2;
  const y = fromEl.offsetTop + fromEl.offsetHeight / 2;
  const tx = toEl.offsetLeft + toEl.offsetWidth / 2;
  const ty = toEl.offsetTop + toEl.offsetHeight / 2;
  const dx = tx - x;
  const dy = ty - y;
  if (!dx && !dy) return { x: x, y: y };

  const halfWidth = fromEl.offsetWidth / 2;
  const halfHeight = fromEl.offsetHeight / 2;
  const scaleX = Math.abs(dx) > 0 ? halfWidth / Math.abs(dx) : Infinity;
  const scaleY = Math.abs(dy) > 0 ? halfHeight / Math.abs(dy) : Infinity;
  const scale = Math.min(scaleX, scaleY);
  return { x: x + dx * scale, y: y + dy * scale };
}

function moveArrowTipClearOfControls(itemEl, tipX, tipY, fromX, fromY) {
  const controls = itemEl.querySelectorAll(
    ".add-child-btn, .topic-info-btn, .delete-btn, .focus-topic-btn"
  );
  if (!controls.length) return { x: tipX, y: tipY };
  const dx = tipX - fromX;
  const dy = tipY - fromY;
  const length = Math.sqrt(dx * dx + dy * dy);
  if (!length) return { x: tipX, y: tipY };

  const ux = dx / length;
  const uy = dy / length;
  const itemRect = itemEl.getBoundingClientRect();
  const scaleX = itemRect.width / itemEl.offsetWidth;
  const scaleY = itemRect.height / itemEl.offsetHeight;
  if (!scaleX || !scaleY) return { x: tipX, y: tipY };

  for (let pass = 0; pass < controls.length; pass++) {
    let moved = false;
    for (const control of controls) {
      const rect = control.getBoundingClientRect();
      const centerX = itemEl.offsetLeft + (rect.left + rect.width / 2 - itemRect.left) / scaleX;
      const centerY = itemEl.offsetTop + (rect.top + rect.height / 2 - itemRect.top) / scaleY;
      const radius = Math.min(rect.width / scaleX, rect.height / scaleY) / 2;
      const rx = tipX - centerX;
      const ry = tipY - centerY;
      const radiusSquared = radius * radius;
      const offsetSquared = rx * rx + ry * ry;
      if (offsetSquared >= radiusSquared) continue;

      const projection = rx * ux + ry * uy;
      const distance = projection + Math.sqrt(projection * projection + radiusSquared - offsetSquared);
      tipX -= ux * distance;
      tipY -= uy * distance;
      moved = true;
    }
    if (!moved) break;
  }
  return { x: tipX, y: tipY };
}

function makeArrowHead(tipX, tipY, fromX, fromY, color, size) {
  const angle = Math.atan2(tipY - fromY, tipX - fromX);
  size = Number.isFinite(size) ? size : 16;
  const spread = 0.45;
  const p1x = tipX - size * Math.cos(angle - spread);
  const p1y = tipY - size * Math.sin(angle - spread);
  const p2x = tipX - size * Math.cos(angle + spread);
  const p2y = tipY - size * Math.sin(angle + spread);
  const head = document.createElementNS("http://www.w3.org/2000/svg", "path");
  head.setAttribute("d", "M " + tipX + " " + tipY + " L " + p1x + " " + p1y + " L " + p2x + " " + p2y + " Z");
  head.setAttribute("fill", color);
  head.setAttribute("stroke", color);
  head.setAttribute("stroke-linejoin", "round");
  head.style.pointerEvents = "none";
  return head;
}

function updateLines() {
  for (const line of svg.querySelectorAll(".connection-line")) line.remove();
  for (const handle of world.querySelectorAll(".curve-handle")) handle.remove();

  for (const connection of connections) {
    const fromEl = getItemElement(connection.from);
    const toEl = getItemElement(connection.to);
    if (!fromEl || !toEl) continue;
    const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
    group.classList.add("connection-line");
    const start = boundaryPoint(fromEl, toEl);
    const end = boundaryPoint(toEl, fromEl);
    const x1 = start.x;
    const y1 = start.y;
    const x2 = end.x;
    const y2 = end.y;
    connection.labels = Array.isArray(connection.labels) ? connection.labels : [];
    connection.lineStyle = connection.lineStyle || "solid";
    connection.arrow = connection.arrow || "none";

    let d = "M " + x1 + " " + y1 + " L " + x2 + " " + y2;
    let cx = (x1 + x2) / 2;
    let cy = (y1 + y2) / 2;
    if (connection.lineStyle === "curved") {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const length = Math.sqrt(dx * dx + dy * dy) || 1;
      const curveOffset = Number.isFinite(connection.curveOffset) ? connection.curveOffset : 55;
      cx += -dy / length * curveOffset;
      cy += dx / length * curveOffset;
      d = "M " + x1 + " " + y1 + " Q " + cx + " " + cy + " " + x2 + " " + y2;
    }

    const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
    line.classList.add("connection-visible");
    line.setAttribute("d", d);
    const isMindMap = document.body.dataset.kind === "mindmap";
    const isSelected = selectedConnectionId === connection.id;
    const lineWidth = isMindMap
      ? Number.isFinite(connection.lineWidth) ? clamp(Math.round(connection.lineWidth), 1, 6) : 3
      : isSelected ? 5 : 3;
    const defaultColor = isSelected && !isMindMap ? "#4f5fd1" : "#64748b";
    const lineColor = isMindMap && /^#[0-9a-f]{6}$/i.test(connection.lineColor || "")
      ? connection.lineColor
      : defaultColor;
    line.setAttribute("stroke", lineColor);
    line.setAttribute("stroke-width", lineWidth);
    if (isMindMap) {
      line.style.strokeWidth = String(lineWidth);
      if (isSelected) group.classList.add("connection-selected");
    }
    line.setAttribute("stroke-linecap", "round");
    line.setAttribute("fill", "none");
    if (connection.lineStyle === "dashed") line.setAttribute("stroke-dasharray", "12 8");
    if (connection.lineStyle === "dotted") line.setAttribute("stroke-dasharray", "2 8");
    line.style.cursor = "pointer";
    const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
    hit.classList.add("connection-hit");
    hit.setAttribute("d", d);
    hit.setAttribute("fill", "none");
    hit.setAttribute("stroke-linecap", "round");
    hit.style.cursor = "pointer";
    hit.addEventListener("pointerdown", function (e) {
      e.stopPropagation();
      if (activeEl && activeEl.fmtKind === "connection") setActive(null);
      selectedConnectionId = connection.id;
      updateLines();
      showConnectionToolbar(connection, fromEl, toEl);
    });
    group.append(line, hit);

    // NEW: arrowheads
    const arrowColor = lineColor;
    const arrowSize = isMindMap ? 16 * Math.sqrt(lineWidth / 3) : 16;
    const curved = connection.lineStyle === "curved";
    if (connection.arrow === "end" || connection.arrow === "both") {
      const tip = moveArrowTipClearOfControls(
        toEl, x2, y2, curved ? cx : x1, curved ? cy : y1
      );
      group.appendChild(makeArrowHead(
        tip.x, tip.y, curved ? cx : x1, curved ? cy : y1, arrowColor, arrowSize
      ));
    }
    if (connection.arrow === "start" || connection.arrow === "both") {
      const tip = moveArrowTipClearOfControls(
        fromEl, x1, y1, curved ? cx : x2, curved ? cy : y2
      );
      group.appendChild(makeArrowHead(
        tip.x, tip.y, curved ? cx : x2, curved ? cy : y2, arrowColor, arrowSize
      ));
    }

    for (let labelIndex = 0; labelIndex < connection.labels.length; labelIndex++) {
      const label = connection.labels[labelIndex];
      if (!label || typeof label.text !== "string" || !label.text.trim()) continue;
      label.t = clamp(typeof label.t === "number" ? label.t : 0.5, 0, 1);
      const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
      let lx;
      let ly;
      if (connection.lineStyle === "curved") {
        lx = (1 - label.t) * (1 - label.t) * x1 +
          2 * (1 - label.t) * label.t * cx +
          label.t * label.t * x2;
        ly = (1 - label.t) * (1 - label.t) * y1 +
          2 * (1 - label.t) * label.t * cy +
          label.t * label.t * y2;
      } else {
        lx = x1 + (x2 - x1) * label.t;
        ly = y1 + (y2 - y1) * label.t;
      }
      text.setAttribute("x", lx);
      text.setAttribute("y", ly - 8);
      text.setAttribute("text-anchor", "middle");
      text.setAttribute("fill", "#334155");
      text.setAttribute("stroke", "white");
      text.setAttribute("stroke-width", "4");
      text.setAttribute("paint-order", "stroke");
      text.classList.add("connection-label");
      text.dataset.connectionId = String(connection.id);
      text.dataset.labelIndex = String(labelIndex);
      text.textContent = label.text;
      connection.fmt = connection.fmt || copyFmt(NOTES_DEFAULT);
      text.fmt = connection.fmt;
      text.fmtKind = "connection";
      applyFormat(text);
      text.addEventListener("pointerdown", function (e) {
        e.stopPropagation();
        pushHistory();
        text.setPointerCapture(e.pointerId);
        selectedConnectionId = connection.id;
        setActive(text);
        showConnectionToolbar(connection, fromEl, toEl);
      });
      text.addEventListener("pointermove", function (e) {
        if (!text.hasPointerCapture(e.pointerId)) return;
        const rect = board.getBoundingClientRect();
        const px = (e.clientX - rect.left - panX) / zoom;
        const py = (e.clientY - rect.top - panY) / zoom;
        let bestT = 0.5;
        let bestDistance = Infinity;
        const steps = connection.lineStyle === "curved" ? 40 : 1;
        for (let i = 0; i <= steps * 10; i++) {
          const t = i / (steps * 10);
          let qx;
          let qy;
          if (connection.lineStyle === "curved") {
            qx = (1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * cx + t * t * x2;
            qy = (1 - t) * (1 - t) * y1 + 2 * (1 - t) * t * cy + t * t * y2;
          } else {
            qx = x1 + (x2 - x1) * t;
            qy = y1 + (y2 - y1) * t;
          }
          const distance = (px - qx) * (px - qx) + (py - qy) * (py - qy);
          if (distance < bestDistance) {
            bestDistance = distance;
            bestT = t;
          }
        }
        label.t = clamp(bestT, 0, 1);
        text.setAttribute("x", (function () {
          if (connection.lineStyle === "curved") {
            return (1 - bestT) * (1 - bestT) * x1 +
              2 * (1 - bestT) * bestT * cx + bestT * bestT * x2;
          }
          return x1 + (x2 - x1) * bestT;
        })());
        text.setAttribute("y", (function () {
          let qy;
          if (connection.lineStyle === "curved") {
            qy = (1 - bestT) * (1 - bestT) * y1 +
              2 * (1 - bestT) * bestT * cy + bestT * bestT * y2;
          } else {
            qy = y1 + (y2 - y1) * bestT;
          }
          return qy - 8;
        })());
      });
      text.addEventListener("pointerup", function (e) {
        if (text.hasPointerCapture(e.pointerId)) text.releasePointerCapture(e.pointerId);
        scheduleSave();
      });
      group.appendChild(text);
    }

    if (connection.lineStyle === "curved") {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.classList.add("curve-handle");
      handle.title = "Drag to adjust curve";
      handle.setAttribute("aria-label", "Drag to adjust curve");
      handle.style.left = (x1 + 2 * cx + x2) / 4 + "px";
      handle.style.top = (y1 + 2 * cy + y2) / 4 + "px";
      handle.addEventListener("pointerdown", function (e) {
        e.preventDefault();
        e.stopPropagation();
        const dx = x2 - x1;
        const dy = y2 - y1;
        const length = Math.sqrt(dx * dx + dy * dy) || 1;
        pushHistory();
        selectedConnectionId = connection.id;
        curveDrag = {
          connection: connection,
          pointerId: e.pointerId,
          midX: (x1 + x2) / 2,
          midY: (y1 + y2) / 2,
          normalX: -dy / length,
          normalY: dx / length
        };
        board.setPointerCapture(e.pointerId);
        updateLines();
      });
      world.appendChild(handle);
    }
    svg.appendChild(group);
  }

  if (activeEl && activeEl.fmtKind === "connection" && !activeEl.isConnected) {
    const refreshed = svg.querySelector(
      '.connection-label[data-connection-id="' + activeEl.dataset.connectionId +
      '"][data-label-index="' + activeEl.dataset.labelIndex + '"]'
    );
    if (refreshed) {
      activeEl.classList.remove("fmt-active");
      activeEl = refreshed;
      activeEl.classList.add("fmt-active");
      syncToolbar();
    } else {
      setActive(null);
    }
  }
}

let curveDrag = null;

board.addEventListener("pointermove", function (e) {
  if (!curveDrag || e.pointerId !== curveDrag.pointerId) return;
  const rect = board.getBoundingClientRect();
  const x = (e.clientX - rect.left - panX) / zoom;
  const y = (e.clientY - rect.top - panY) / zoom;
  curveDrag.connection.curveOffset =
    2 * ((x - curveDrag.midX) * curveDrag.normalX + (y - curveDrag.midY) * curveDrag.normalY);
  updateLines();
});

function finishCurveDrag(e) {
  if (!curveDrag || e.pointerId !== curveDrag.pointerId) return;
  const connection = curveDrag.connection;
  curveDrag = null;
  if (board.hasPointerCapture(e.pointerId)) board.releasePointerCapture(e.pointerId);
  const fromEl = getItemElement(connection.from);
  const toEl = getItemElement(connection.to);
  if (fromEl && toEl) showConnectionToolbar(connection, fromEl, toEl);
  updateLines();
  scheduleSave();
}

board.addEventListener("pointerup", finishCurveDrag);
board.addEventListener("pointercancel", finishCurveDrag);

document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && lassoMode) {
    e.preventDefault();
    cancelLasso();
    return;
  }
  if (e.key !== "Delete" && e.key !== "Backspace") return;
  if (e.target.closest && e.target.closest("[contenteditable='true'], input, textarea, select")) return;

  const targets = selectedItems.size
    ? Array.from(selectedItems)
    : activeBoardItem ? [activeBoardItem] : [];
  const refs = targets.filter(function (item) { return item.isConnected; })
    .map(getItemRef)
    .filter(Boolean);
  if (refs.length) {
    e.preventDefault();
    pushHistory();
    for (const ref of refs) {
      if (ref.kind === "topic") deleteTopic(topics.find(function (item) { return item.id === ref.id; }), true);
      else if (ref.kind === "card") deleteCard(cards.find(function (item) { return item.id === ref.id; }), true);
      else if (ref.kind === "note") deleteTextNote(textNotes.find(function (item) { return item.id === ref.id; }), true);
    }
    activeBoardItem = null;
    clearLassoSelection();
    return;
  }

  if (selectedConnectionId !== null) {
    e.preventDefault();
    pushHistory();
    const connection = connections.find(function (c) { return c.id === selectedConnectionId; });
    if (connection) removeConnection(connection);
    hideConnectionToolbar();
    scheduleSave();
  }
});

let topicFocus = null;

function directlyConnectedItems(item) {
  const selected = (item.kind || "topic") + ":" + item.id;
  const ids = new Set([selected]);
  for (const connection of connections) {
    const from = connection.from.kind + ":" + connection.from.id;
    const to = connection.to.kind + ":" + connection.to.id;
    if (from === selected) ids.add(to);
    else if (to === selected) ids.add(from);
  }
  return ids;
}

function focusItem(item) {
  if (topicFocus) exitTopicFocus();
  const itemRef = getItemRef(item);
  if (!itemRef) return;
  topicFocus = { topic: itemRef, zoom: zoom, panX: panX, panY: panY };
  const ids = directlyConnectedItems(itemRef);
  world.classList.add("topic-focus-mode");
  updatePendingLinkHint();
  for (const el of world.querySelectorAll(".topic, .image-card, .note-card")) {
    const ref = getItemRef(el);
    el.classList.toggle("topic-focus-dim", !!ref && !ids.has(ref.kind + ":" + ref.id));
  }

  const items = [];
  for (const id of ids) {
    const parts = id.split(":");
    const ref = { kind: parts[0], id: Number(parts.slice(1).join(":")) };
    const el = getItemElement(ref);
    if (el) items.push(el);
  }
  if (!items.length) return;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of items) {
    minX = Math.min(minX, el.offsetLeft);
    minY = Math.min(minY, el.offsetTop);
    maxX = Math.max(maxX, el.offsetLeft + el.offsetWidth);
    maxY = Math.max(maxY, el.offsetTop + el.offsetHeight);
  }
  const pad = 60;
  zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min(
    board.clientWidth / (maxX - minX + pad * 2),
    board.clientHeight / (maxY - minY + pad * 2)
  )));
  panX = (board.clientWidth - (maxX - minX) * zoom) / 2 - minX * zoom;
  panY = (board.clientHeight - (maxY - minY) * zoom) / 2 - minY * zoom;
  applyView();
}

function focusTopic(topic) {
  focusItem(topic.el);
}

function exitTopicFocus() {
  if (!topicFocus) return;
  world.classList.remove("topic-focus-mode");
  updatePendingLinkHint();
  for (const el of world.querySelectorAll(".topic-focus-dim")) el.classList.remove("topic-focus-dim");
  zoom = topicFocus.zoom;
  panX = topicFocus.panX;
  panY = topicFocus.panY;
  topicFocus = null;
  applyView();
}

document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && topicFocus) {
    e.preventDefault();
    exitTopicFocus();
  }
});

document.addEventListener("pointerdown", function (e) {
  if (!connectionToolbar) return;
  if (connectionToolbar.contains(e.target)) return;
  if (e.target.closest && e.target.closest(".connection-line")) return;
  hideConnectionToolbar();
});

// ---------- dragging and resizing ----------

function makeDraggable(card) {
  let startX = 0;
  let startY = 0;
  let dragItems = [];

  card.addEventListener("pointerdown", function (e) {
    if (e.target.closest(".topic-text, .notes, .note-heading, select, input, button, label, .resize-handle")) return;
    if (selectedItems.size && !selectedItems.has(card)) clearLassoSelection();
    dragItems = (selectedItems.has(card) ? Array.from(selectedItems) : [card])
      .filter(function (item) { return item.isConnected; })
      .map(function (item) {
        return { element: item, left: item.offsetLeft, top: item.offsetTop };
      });
    pushHistory();
    startX = e.clientX;
    startY = e.clientY;
    card.setPointerCapture(e.pointerId);
    card.style.zIndex = ++topLayer;
    card.style.cursor = "grabbing";
  });

  card.addEventListener("pointermove", function (e) {
    if (!card.hasPointerCapture(e.pointerId)) return;
    const dx = (e.clientX - startX) / zoom;
    const dy = (e.clientY - startY) / zoom;
    for (const item of dragItems) {
      item.element.style.left = item.left + dx + "px";
      item.element.style.top = item.top + dy + "px";
    }
    updateLines();
  });

  function finishDrag(e) {
    if (card.hasPointerCapture(e.pointerId)) {
      card.releasePointerCapture(e.pointerId);
      scheduleSave();
    }
    dragItems = [];
    card.style.cursor = "grab";
  }
  card.addEventListener("pointerup", finishDrag);
  card.addEventListener("pointercancel", finishDrag);
}

// onResize runs as the width changes, and onStart runs once when a resize drag begins
function makeResizable(card, handle, minWidth, maxWidth, onResize, onStart) {
  let startX = 0;
  let startWidth = 0;

  handle.addEventListener("pointerdown", function (e) {
    pushHistory();
    startX = e.clientX;
    startWidth = card.offsetWidth;
    if (onStart) onStart(startWidth);
    handle.setPointerCapture(e.pointerId);
    card.style.zIndex = ++topLayer;
    e.preventDefault();
  });

  handle.addEventListener("pointermove", function (e) {
    if (!handle.hasPointerCapture(e.pointerId)) return;
    const width = Math.min(maxWidth, Math.max(minWidth, startWidth + (e.clientX - startX) / zoom));
    card.style.width = width + "px";
    if (onResize) onResize(width);
  });

  handle.addEventListener("pointerup", function (e) {
    if (handle.hasPointerCapture(e.pointerId)) {
      handle.releasePointerCapture(e.pointerId);
      scheduleSave();
    }
  });
}

// ---------- save to a file, open a file, new board ----------

document.getElementById("saveFileBtn").addEventListener("click", async function () {
  try {
    const data = buildLayout();
    data.images = {};
    for (const card of cards) {
      data.images[card.id] = card.dataUrl;
    }
    data.topicAssets = await exportTopicAssets();
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = fileSafe(projectNameInput.value) + "-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  } catch (err) {
    console.error(err);
    setStatus("Couldn't create a project file. Check available storage and try again.");
  }
});

document.getElementById("openFileBtn").addEventListener("click", function () {
  openInput.click();
});

openInput.addEventListener("change", async function () {
  const file = openInput.files[0];
  openInput.value = "";
  if (!file) return;

  let data;
  try {
    data = JSON.parse(await file.text());
    if (!data || !Array.isArray(data.topics) || !Array.isArray(data.cards) ||
        typeof data.images !== "object" || data.images === null) {
      throw new Error("Not a Study Board file");
    }
  } catch (err) {
    console.error(err);
    alert("Sorry, that doesn't look like a Study Board project file.");
    return;
  }

  if (!confirm("Open this file? It will replace the board in this project.")) return;

  let topicAssets = [];
  try {
    topicAssets = await importTopicAssets(data.topicAssets || []);
  } catch (err) {
    console.error(err);
    alert("This project contains an attachment that couldn't be restored.");
    return;
  }
  restoreBoard(data, data.images, topicAssets);
  await persistAll();
});

document.getElementById("newBoardBtn").addEventListener("click", async function () {
  if (!confirm("Clear this project's board? This removes all notes, images, topics and connections. Use Save project first if you want to keep a copy.")) return;
  pushHistory();
  hideConnectionToolbar();
  loading = true;
  clearBoard();
  clearTopicAssets();
  zoom = 1;
  panX = 0;
  panY = 0;
  applyView();
  loading = false;
  updateLines();
  await persistAll();
});
