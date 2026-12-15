function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

function cleanTopicInfoStyle(value) {
  const declarations = [];
  for (const part of String(value || "").split(";")) {
    const separator = part.indexOf(":");
    if (separator < 0) continue;
    const property = part.slice(0, separator).trim().toLowerCase();
    const styleValue = part.slice(separator + 1).trim();
    if ((property === "color" || property === "background-color") &&
        /^(#[0-9a-f]{3,8}|rgba?\([\d., %]+\)|[a-z]+)$/i.test(styleValue)) {
      declarations.push(property + ": " + styleValue);
    } else if (property === "text-align" && /^(left|right|center|justify)$/i.test(styleValue)) {
      declarations.push(property + ": " + styleValue);
    }
  }
  return declarations.join("; ");
}

function cleanTopicInfoHtml(value) {
  const template = document.createElement("template");
  template.innerHTML = String(value || "").slice(0, 200000);
  const allowed = new Set(["A", "B", "BLOCKQUOTE", "BR", "DIV", "EM", "FONT", "H2", "H3", "I", "LI", "OL", "P", "SPAN", "STRONG", "U", "UL"]);
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_ELEMENT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    if (!allowed.has(node.tagName)) {
      node.replaceWith(...node.childNodes);
      continue;
    }
    for (const attr of Array.from(node.attributes)) {
      if (node.tagName === "FONT" && attr.name === "color" &&
          /^(#[0-9a-f]{3,8}|rgba?\([\d., %]+\)|[a-z]+)$/i.test(attr.value.trim())) {
        node.style.color = attr.value.trim();
        node.removeAttribute(attr.name);
        continue;
      }
      if (attr.name === "style") {
        const style = cleanTopicInfoStyle(attr.value);
        if (style) {
          node.setAttribute("style", style);
          continue;
        }
      }
      if (node.tagName === "A" && attr.name === "href") {
        try {
          const url = new URL(attr.value);
          if (url.protocol === "https:" || url.protocol === "http:" || url.protocol === "mailto:") continue;
        } catch (err) {}
      }
      node.removeAttribute(attr.name);
    }
    if (node.tagName === "A" && node.hasAttribute("href")) {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
  }
  return template.innerHTML;
}

function cleanTopicInfo(s) {
  s = s && typeof s === "object" ? s : {};
  const cleanAssets = function (items) {
    return Array.isArray(items) ? items.slice(0, 200).filter(function (item) {
      return item && /^[a-zA-Z0-9_-]{1,128}$/.test(String(item.id || ""));
    }).map(function (item) {
      return {
        id: String(item.id),
        name: String(item.name || "Untitled file").slice(0, 255),
        type: String(item.type || "application/octet-stream").slice(0, 128),
        size: clamp(num(item.size, 0), 0, Number.MAX_SAFE_INTEGER),
        caption: String(item.caption || "").slice(0, 1000)
      };
    }) : [];
  };
  const links = Array.isArray(s.links) ? s.links.slice(0, 200).filter(function (link) {
    if (!link || typeof link.url !== "string") return false;
    try {
      const url = new URL(link.url);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch (err) { return false; }
  }).map(function (link, index) {
    return {
      id: /^[a-zA-Z0-9_-]{1,128}$/.test(String(link.id || "")) ? String(link.id) : "link-" + index,
      url: link.url.slice(0, 2048),
      title: String(link.title || "").slice(0, 255)
    };
  }) : [];
  const checklist = Array.isArray(s.checklist) ? s.checklist.slice(0, 500).map(function (item, index) {
    return {
      id: item && /^[a-zA-Z0-9_-]{1,128}$/.test(String(item.id || "")) ? String(item.id) : "task-" + index,
      text: String(item && item.text || "").slice(0, 1000),
      checked: !!(item && item.checked)
    };
  }) : [];
  const equations = Array.isArray(s.equations) ? s.equations.slice(0, 100).map(function (item, index) {
    return {
      id: item && /^[a-zA-Z0-9_-]{1,128}$/.test(String(item.id || "")) ? String(item.id) : "equation-" + index,
      source: String(item && item.source || "").slice(0, 2000)
    };
  }) : [];
  const tables = Array.isArray(s.tables) ? s.tables.slice(0, 50).map(function (table, index) {
    const rows = Array.isArray(table && table.rows) ? table.rows.slice(0, 40) : [];
    return {
      id: table && /^[a-zA-Z0-9_-]{1,128}$/.test(String(table.id || "")) ? String(table.id) : "table-" + index,
      title: String(table && table.title || "").slice(0, 255),
      rows: rows.map(function (row) {
        return (Array.isArray(row) ? row.slice(0, 12) : []).map(function (cell) {
          return String(cell == null ? "" : cell).slice(0, 2000);
        });
      })
    };
  }) : [];
  return {
    notesHtml: cleanTopicInfoHtml(s.notesHtml),
    images: cleanAssets(s.images),
    files: cleanAssets(s.files),
    links: links,
    checklist: checklist,
    equations: equations,
    tables: tables
  };
}

function cleanTopic(s) {
  return {
    id: num(s.id, 0),
    text: String(s.text || ""),
    html: typeof s.html === "string" ? s.html : "",
    color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : "#4f5fd1",
    shape: ["rounded", "pill", "rectangle", "ellipse"].indexOf(s.shape) >= 0 ? s.shape : "rounded", // NEW
    parentId: s.parentId == null ? null : num(s.parentId, null),
    left: num(s.left, 0),
    top: num(s.top, 0),
    width: clamp(num(s.width, 200), 120, 600),
    info: cleanTopicInfo(s.info),
    // older saves stored the text size as "fontSize", so that still works
    fmt: cleanFmt(Object.assign({ size: s.fontSize }, s.fmt), TOPIC_DEFAULT),
    z: num(s.z, 1)
  };
}

function cleanCard(s) {
  const notesSize = s.notesSize && typeof s.notesSize === "object" ? s.notesSize : {};
  return {
    id: num(s.id, 0),
    topicId: s.topicId == null ? null : num(s.topicId, null),
    drawingOnly: s.drawingOnly === true,
    notesPos: POSITIONS.indexOf(s.notesPos) >= 0 ? s.notesPos : "bottom",
    left: num(s.left, 0),
    top: num(s.top, 0),
    width: clamp(num(s.width, 250), 120, 900),
    heading: String(s.heading || "").slice(0, 200),
    headingHtml: typeof s.headingHtml === "string" ? s.headingHtml : "",
    headingFmt: cleanFmt(s.headingFmt, HEADING_DEFAULT),
    notes: String(s.notes || ""),
    notesHtml: typeof s.notesHtml === "string" ? s.notesHtml : "",
    fmt: cleanFmt(s.fmt, NOTES_DEFAULT),
    notesSize: {
      stacked: num(notesSize.stacked, 0) >= 60 ? clamp(num(notesSize.stacked, 0), 60, 600) : null,
      side: num(notesSize.side, 0) >= 20 ? clamp(num(notesSize.side, 0), 20, 70) : null
    },
    pins: Array.isArray(s.pins) ? s.pins.filter(function (pin) {
      return pin && typeof pin.label === "string" && pin.label.trim();
    }).map(function (pin, index) {
      return {
        id: String(pin.id == null ? index + 1 : pin.id),
        label: pin.label.trim().slice(0, 120),
        x: clamp(num(pin.x, 0), 0, 1),
        y: clamp(num(pin.y, 0), 0, 1)
      };
    }) : [],
    z: num(s.z, 1)
  };
}

function cleanTextNote(s) {
  return {
    id: num(s.id, 0),
    topicId: s.topicId == null ? null : num(s.topicId, null),
    left: num(s.left, 0),
    top: num(s.top, 0),
    width: clamp(num(s.width, 240), 140, 700),
    heading: String(s.heading || "").slice(0, 200),
    body: String(s.body || "").slice(0, 20000),
    headingHtml: typeof s.headingHtml === "string" ? s.headingHtml : "",
    bodyHtml: typeof s.bodyHtml === "string" ? s.bodyHtml : "",
    headingFmt: cleanFmt(s.headingFmt, HEADING_DEFAULT),
    bodyFmt: cleanFmt(s.bodyFmt, NOTES_DEFAULT),
    z: num(s.z, 1)
  };
}

function clearBoard() {
  if (typeof closeTopicInfo === "function") closeTopicInfo();
  pendingBoardLinks.length = 0;
  updatePendingLinkHint();
  for (const t of topics) {
    sizeWatcher.unobserve(t.el);
    t.el.remove();
  }
  for (const c of cards) {
    sizeWatcher.unobserve(c.el);
    c.el.remove();
  }
  for (const n of textNotes) {
    sizeWatcher.unobserve(n.el);
    n.el.remove();
  }
  topics.length = 0;
  cards.length = 0;
  textNotes.length = 0;
  connections.length = 0;
  selectedItems.clear();
  nextTopicId = 1;
  nextCardId = 1;
  nextNoteId = 1;
  rootCount = 0;
  topicCount = 0;
  cardCount = 0;
  noteCount = 0;
  topLayer = 1;
  setActive(null);
}

// rebuilds a board from saved layout data plus a lookup of images by card id
function restoreBoard(data, images, topicAssets) {
  loading = true;
  try {
    clearBoard();

    const background = data.background || {};
    backgroundStyle = ["blank", "dots", "grid"].indexOf(background.style) >= 0 ? background.style : "dots";
    backgroundColor = /^#[0-9a-f]{6}$/i.test(background.color) ? background.color : "#d3d8ea";
    const backgroundStyleInput = document.getElementById("backgroundStyle");
    const backgroundColorInput = document.getElementById("backgroundColor");
    if (backgroundStyleInput) backgroundStyleInput.value = backgroundStyle;
    if (backgroundColorInput) backgroundColorInput.value = backgroundColor;

    const topicsById = {};
    let maxTopicId = 0;
    let maxCardId = 0;
    let maxNoteId = 0;
    let maxLayer = 1;

    for (const raw of data.topics || []) {
      const saved = cleanTopic(raw);
      const topic = createTopic(null, saved);
      topicsById[saved.id] = topic;
      topic.savedParentId = saved.parentId;
      maxTopicId = Math.max(maxTopicId, saved.id);
      maxLayer = Math.max(maxLayer, saved.z);
    }
    if (typeof restoreTopicAssets === "function") restoreTopicAssets(topicAssets || []);
    for (const topic of topics) {
      const parent = topicsById[topic.savedParentId];
      topic.parent = parent && parent !== topic ? parent : null;
    }

    for (const raw of data.cards || []) {
      const saved = cleanCard(raw);
      const dataUrl = images[saved.id];
      // skip any card whose image is missing or isn't really an image
      if (typeof dataUrl !== "string" || dataUrl.indexOf("data:image/") !== 0) continue;
      const card = createCard(dataUrl, saved);
      card.topic = topicsById[saved.topicId] || null;
      maxCardId = Math.max(maxCardId, saved.id);
      maxLayer = Math.max(maxLayer, saved.z);
    }

    // boards saved before notes existed simply have none
    if (Array.isArray(data.textNotes)) {
      for (const raw of data.textNotes) {
        const saved = cleanTextNote(raw);
        const note = createTextNote(saved);
        note.topic = topicsById[saved.topicId] || null;
        maxNoteId = Math.max(maxNoteId, saved.id);
        maxLayer = Math.max(maxLayer, saved.z);
      }
    }

    let nextConnectionId = 1;
    if (Array.isArray(data.connections)) {
      for (const raw of data.connections) {
        if (!raw || !raw.from || !raw.to) continue;
        const from = { kind: raw.from.kind, id: num(raw.from.id, 0) };
        const to = { kind: raw.to.kind, id: num(raw.to.id, 0) };
        if (connectionExists(from, to)) continue;
        const labels = Array.isArray(raw.labels)
          ? raw.labels.filter(function (label) {
            return label && typeof label.text === "string" && label.text.trim();
          }).map(function (label) {
            return {
              text: label.text.slice(0, 120),
              t: clamp(typeof label.t === "number" ? label.t : 0.5, 0, 1)
            };
          })
          : typeof raw.label === "string" && raw.label.trim()
            ? [{ text: raw.label.slice(0, 120), t: clamp(typeof raw.labelT === "number" ? raw.labelT : 0.5, 0, 1) }]
            : [];
        connections.push({
          id: num(raw.id, nextConnectionId++),
          from: from,
          to: to,
          labels: labels,
          lineStyle: ["solid", "dashed", "dotted", "curved"].indexOf(raw.lineStyle) >= 0 ? raw.lineStyle : "solid",
          lineWidth: Number.isFinite(raw.lineWidth) ? clamp(Math.round(raw.lineWidth), 1, 6) : 3,
          lineColor: /^#[0-9a-f]{6}$/i.test(raw.lineColor || "") ? raw.lineColor : "#64748b",
          arrow: ["none", "start", "end", "both"].indexOf(raw.arrow) >= 0 ? raw.arrow : "none",
          curveOffset: Number.isFinite(raw.curveOffset) ? raw.curveOffset : 55,
          fmt: cleanFmt(raw.fmt, NOTES_DEFAULT)
        });
      }
    } else {
      for (const topic of topics) {
        if (topic.parent) {
          connections.push({ id: nextConnectionId++, from: { kind: "topic", id: topic.parent.id }, to: { kind: "topic", id: topic.id }, labels: [], lineStyle: "solid", fmt: copyFmt(NOTES_DEFAULT) });
        }
      }
      for (const card of cards) {
        if (card.topic) {
          connections.push({ id: nextConnectionId++, from: { kind: "topic", id: card.topic.id }, to: { kind: "card", id: card.id }, labels: [], lineStyle: "solid", fmt: copyFmt(NOTES_DEFAULT) });
        }
      }
      for (const note of textNotes) {
        if (note.topic) {
          connections.push({ id: nextConnectionId++, from: { kind: "topic", id: note.topic.id }, to: { kind: "note", id: note.id }, labels: [], lineStyle: "solid", fmt: copyFmt(NOTES_DEFAULT) });
        }
      }
    }

    const c = data.counters || {};
    nextTopicId = Math.max(num(c.nextTopicId, 1), maxTopicId + 1);
    nextCardId = Math.max(num(c.nextCardId, 1), maxCardId + 1);
    nextNoteId = Math.max(num(c.nextNoteId, 1), maxNoteId + 1);
    rootCount = num(c.rootCount, 0);
    topicCount = num(c.topicCount, topics.length);
    cardCount = num(c.cardCount, cards.length);
    noteCount = num(c.noteCount, textNotes.length);
    topLayer = Math.max(num(c.topLayer, 1), maxLayer);

    const v = data.view || {};
    zoom = clamp(num(v.zoom, 1), MIN_ZOOM, MAX_ZOOM);
    panX = num(v.panX, 0);
    panY = num(v.panY, 0);

    refreshDropdowns();
    applyView();
    updateLines();
  } finally {
    loading = false;
  }
  updateSizeLabel();
}

// ---------- zoom and pan ----------

function applyView() {
  world.style.transform = "translate(" + panX + "px, " + panY + "px) scale(" + zoom + ")";
  applyBackground();
  zoomLabel.textContent = Math.round(zoom * 100) + "%";
  scheduleSave();
}

// zooms while keeping the point under the cursor in the same place
function zoomAt(clientX, clientY, newZoom) {
  newZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, newZoom));
  const rect = board.getBoundingClientRect();
  const px = clientX - rect.left - board.clientLeft;
  const py = clientY - rect.top - board.clientTop;
  const worldX = (px - panX) / zoom;
  const worldY = (py - panY) / zoom;
  zoom = newZoom;
  panX = px - worldX * zoom;
  panY = py - worldY * zoom;
  applyView();
}

function zoomAtCentre(newZoom) {
  const rect = board.getBoundingClientRect();
  zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, newZoom);
}

function resetView() {
  zoom = 1;
  panX = 0;
  panY = 0;
  applyView();
}

function fitAll() {
  const items = topics.map(function (t) { return t.el; })
    .concat(cards.map(function (c) { return c.el; }))
    .concat(textNotes.map(function (n) { return n.el; }));
  if (items.length === 0) { resetView(); return; }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of items) {
    minX = Math.min(minX, el.offsetLeft);
    minY = Math.min(minY, el.offsetTop);
    maxX = Math.max(maxX, el.offsetLeft + el.offsetWidth);
    maxY = Math.max(maxY, el.offsetTop + el.offsetHeight);
  }
  const pad = 40;
  const fit = Math.min(
    board.clientWidth / (maxX - minX + pad * 2),
    board.clientHeight / (maxY - minY + pad * 2)
  );
  zoom = Math.min(1, Math.max(MIN_ZOOM, fit));
  panX = (board.clientWidth - (maxX - minX) * zoom) / 2 - minX * zoom;
  panY = (board.clientHeight - (maxY - minY) * zoom) / 2 - minY * zoom;
  applyView();
}

document.getElementById("zoomInBtn").addEventListener("click", function () { zoomAtCentre(zoom * 1.25); });
document.getElementById("zoomOutBtn").addEventListener("click", function () { zoomAtCentre(zoom / 1.25); });
document.getElementById("fitBtn").addEventListener("click", fitAll);
document.getElementById("resetBtn").addEventListener("click", resetView);

// trackpad pinch (and Command + scroll) zooms, a two-finger swipe moves around
board.addEventListener("wheel", function (e) {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) {
    const delta = Math.max(-30, Math.min(30, e.deltaY));
    zoomAt(e.clientX, e.clientY, zoom * Math.exp(-delta * 0.01));
  } else {
    panX -= e.deltaX;
    panY -= e.deltaY;
    applyView();
  }
}, { passive: false });

// Safari reports trackpad pinch as "gesture" events instead
let gestureStartZoom = 1;
board.addEventListener("gesturestart", function (e) {
  e.preventDefault();
  gestureStartZoom = zoom;
});
board.addEventListener("gesturechange", function (e) {
  e.preventDefault();
  const rect = board.getBoundingClientRect();
  const x = e.clientX !== undefined ? e.clientX : rect.left + rect.width / 2;
  const y = e.clientY !== undefined ? e.clientY : rect.top + rect.height / 2;
  zoomAt(x, y, gestureStartZoom * e.scale);
});
board.addEventListener("gestureend", function (e) { e.preventDefault(); });

// drag the empty background to move around the board
let panning = false;
let panStartX = 0;
let panStartY = 0;
let panOriginX = 0;
let panOriginY = 0;

board.addEventListener("pointerdown", function (e) {
  if (e.target.closest(".card")) return; // cards handle their own dragging
  if (e.target.closest("#progressMapPanel")) return;
  if (isInsidePendingLinkHint(e)) return;
  // leave the board's own resize corner alone
  const rect = board.getBoundingClientRect();
  if (e.clientX > rect.right - 24 && e.clientY > rect.bottom - 24) return;

  panning = true;
  panStartX = e.clientX;
  panStartY = e.clientY;
  panOriginX = panX;
  panOriginY = panY;
  board.setPointerCapture(e.pointerId);
  board.classList.add("panning");
});

board.addEventListener("pointermove", function (e) {
  if (!panning) return;
  panX = panOriginX + (e.clientX - panStartX);
  panY = panOriginY + (e.clientY - panStartY);
  applyView();
});

function stopPanning(e) {
  if (!panning) return;
  panning = false;
  board.classList.remove("panning");
  if (board.hasPointerCapture(e.pointerId)) board.releasePointerCapture(e.pointerId);
}
board.addEventListener("pointerup", stopPanning);
board.addEventListener("pointercancel", stopPanning);

// ---------- adding things ----------

// shrinks big photos and scans so a board with lots of diagrams stays a sensible size
