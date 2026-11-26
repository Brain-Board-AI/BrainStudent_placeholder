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

function showConnectionToolbar(connection, fromEl, toEl) {
  if (connectionToolbar) connectionToolbar.remove();
  selectedConnectionId = connection.id;

  const toolbar = document.createElement("div");
  toolbar.className = "connection-toolbar";

  const labelBtn = document.createElement("button");
  labelBtn.type = "button";
  labelBtn.textContent = "Connection label";
  labelBtn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
  labelBtn.addEventListener("click", function () {
    const label = prompt("Connection label (leave blank for none):", connection.label || "");
    if (label !== null) {
      pushHistory();
      connection.label = label.slice(0, 120);
      scheduleSave();
      updateLines();
    }
  });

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

  toolbar.append(labelBtn, deleteBtn);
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
  connections.push({ id: nextConnectionId, from: from, to: to, label: "", fmt: copyFmt(NOTES_DEFAULT) });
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

function updateLines() {
  for (const line of svg.querySelectorAll(".connection-line")) line.remove();

  for (const connection of connections) {
    const fromEl = getItemElement(connection.from);
    const toEl = getItemElement(connection.to);
    if (!fromEl || !toEl) continue;
    const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
    group.classList.add("connection-line");
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.classList.add("connection-visible");
    line.setAttribute("x1", fromEl.offsetLeft + fromEl.offsetWidth / 2);
    line.setAttribute("y1", fromEl.offsetTop + fromEl.offsetHeight / 2);
    line.setAttribute("x2", toEl.offsetLeft + toEl.offsetWidth / 2);
    line.setAttribute("y2", toEl.offsetTop + toEl.offsetHeight / 2);
    line.setAttribute("stroke", selectedConnectionId === connection.id ? "#4f5fd1" : "#64748b");
    line.setAttribute("stroke-width", selectedConnectionId === connection.id ? "5" : "3");
    line.setAttribute("stroke-linecap", "round");
    line.style.cursor = "pointer";
    const hit = document.createElementNS("http://www.w3.org/2000/svg", "line");
    hit.classList.add("connection-hit");
    hit.setAttribute("x1", line.getAttribute("x1"));
    hit.setAttribute("y1", line.getAttribute("y1"));
    hit.setAttribute("x2", line.getAttribute("x2"));
    hit.setAttribute("y2", line.getAttribute("y2"));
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

    if (connection.label) {
      const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
      text.setAttribute("x", (fromEl.offsetLeft + fromEl.offsetWidth / 2 + toEl.offsetLeft + toEl.offsetWidth / 2) / 2);
      text.setAttribute("y", (fromEl.offsetTop + fromEl.offsetHeight / 2 + toEl.offsetTop + toEl.offsetHeight / 2) / 2 - 8);
      text.setAttribute("text-anchor", "middle");
      text.setAttribute("fill", "#334155");
      text.setAttribute("stroke", "white");
      text.setAttribute("stroke-width", "4");
      text.setAttribute("paint-order", "stroke");
      text.classList.add("connection-label");
      text.dataset.connectionId = String(connection.id);
      text.textContent = connection.label;
      connection.fmt = connection.fmt || copyFmt(NOTES_DEFAULT);
      text.fmt = connection.fmt;
      text.fmtKind = "connection";
      applyFormat(text);
      text.addEventListener("pointerdown", function (e) {
        e.stopPropagation();
        selectedConnectionId = connection.id;
        setActive(text);
        updateLines();
        showConnectionToolbar(connection, fromEl, toEl);
      });
      group.appendChild(text);
    }
    svg.appendChild(group);
  }

  if (activeEl && activeEl.fmtKind === "connection" && !activeEl.isConnected) {
    const refreshed = svg.querySelector(
      '.connection-label[data-connection-id="' + activeEl.dataset.connectionId + '"]'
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

document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && lassoMode) {
    e.preventDefault();
    cancelLasso();
    return;
  }
  if ((e.key === "Delete" || e.key === "Backspace") && selectedConnectionId !== null) {
    if (e.target.closest && e.target.closest("[contenteditable='true'], input, textarea")) return;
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

document.getElementById("saveFileBtn").addEventListener("click", function () {
  const data = buildLayout();
  data.images = {};
  for (const card of cards) {
    data.images[card.id] = card.dataUrl;
  }
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = fileSafe(projectNameInput.value) + "-" + new Date().toISOString().slice(0, 10) + ".json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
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

  restoreBoard(data, data.images);
  if (topics.length === 0) createTopic(null, null);
  await persistAll();
});

document.getElementById("newBoardBtn").addEventListener("click", async function () {
  if (!confirm("Clear this project's board and start again? Use Save project first if you want to keep a copy.")) return;
  loading = true;
  clearBoard();
  zoom = 1;
  panX = 0;
  panY = 0;
  applyView();
  loading = false;
  createTopic(null, null);
  await persistAll();
});
