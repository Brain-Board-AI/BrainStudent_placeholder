// which project this page is editing comes from the address: editor.html?project=...
const projectId = new URLSearchParams(window.location.search).get("project");

const editorApp = document.getElementById("editorApp");
const notFound = document.getElementById("notFound");
const projectNameInput = document.getElementById("projectName");
const input = document.getElementById("imageInput");
const addTopicBtn = document.getElementById("addTopicBtn");
const board = document.getElementById("board");
const world = document.getElementById("world");
const svg = document.getElementById("lines");
const zoomLabel = document.getElementById("zoomLabel");
const saveStatus = document.getElementById("saveStatus");
const sizeLabel = document.getElementById("sizeLabel");
const openInput = document.getElementById("openInput");

const palette = ["#4f5fd1", "#d14f6b", "#2f9e6e", "#e08a1e", "#8a4fd1", "#1f8fb8"];
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3;
const SIDE_WIDTH_FACTOR = 1.6; // cards get wider when the notes move to the side
const MAX_IMAGE_SIDE = 1600;   // bigger images are shrunk to this when added, so boards stay small
const POSITIONS = ["bottom", "top", "left", "right"];
const DEFAULT_NAME = "Untitled project";
const THUMB_W = 480;           // size of the preview picture shown on the dashboard
const THUMB_H = 300;

let zoom = 1;
let panX = 0;
let panY = 0;
let topLayer = 1;
let cardCount = 0;
let topicCount = 0;
let rootCount = 0; // only top-level topics use up a palette colour
let nextTopicId = 1;
let nextCardId = 1;
let loading = false; // true while a saved board is being rebuilt, so we don't save half-built boards
let store = null;    // the shared storage, or null if this browser won't allow it
let canSave = false; // true once this project has loaded safely and autosave is allowed
let saveTimer = null;
let nameTimer = null;
let thumbVersion = 0;     // lets an older preview be thrown away if a newer one is on the way
let lastThumbSig = null;  // what the last preview was drawn from, so we skip redrawing when nothing changed
const topics = [];
const cards = [];

// redraws the lines whenever a card or topic changes size
const sizeWatcher = new ResizeObserver(function () { updateLines(); });

// ---------- saving ----------

function setStatus(text) {
  saveStatus.textContent = text;
}

function formatBytes(n) {
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
}

function imagesBytes() {
  let bytes = 0;
  for (const card of cards) bytes += card.dataUrl.length;
  return bytes;
}

function updateSizeLabel() {
  const bytes = JSON.stringify(buildLayout()).length + imagesBytes();
  sizeLabel.textContent = "Board size: " + formatBytes(bytes);
}

// saves a moment after the last change, so dragging doesn't save on every pixel
function scheduleSave() {
  if (loading || !canSave) return;
  setStatus("Saving...");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveLayout, 500);
}

async function saveLayout() {
  saveTimer = null;
  try {
    const layout = buildLayout();
    const bytes = JSON.stringify(layout).length + imagesBytes();
    await store.saveLayout(projectId, layout, bytes);
    setStatus("Saved ✓");
  } catch (err) {
    console.error(err);
    setStatus("Couldn't autosave. Use Save project to keep a copy.");
  }
  updateSizeLabel();
  updateThumbnail(false); // keeps the dashboard preview up to date
}

// everything about the board except the images (those are stored separately)
function buildLayout() {
  return {
    version: 1,
    view: { zoom: zoom, panX: panX, panY: panY },
    counters: {
      nextTopicId: nextTopicId,
      nextCardId: nextCardId,
      rootCount: rootCount,
      topicCount: topicCount,
      cardCount: cardCount,
      topLayer: topLayer
    },
    topics: topics.map(function (t) {
      return {
        id: t.id,
        text: t.textEl.textContent,
        color: t.color,
        parentId: t.parent ? t.parent.id : null,
        left: t.el.offsetLeft,
        top: t.el.offsetTop,
        width: t.el.offsetWidth,
        fontSize: parseFloat(t.el.style.fontSize) || 20,
        z: Number(t.el.style.zIndex) || 1
      };
    }),
    cards: cards.map(function (c) {
      return {
        id: c.id,
        topicId: c.topic ? c.topic.id : null,
        notesPos: c.notesPos,
        left: c.el.offsetLeft,
        top: c.el.offsetTop,
        width: c.el.offsetWidth,
        notes: c.notesEl.innerText,
        z: Number(c.el.style.zIndex) || 1
      };
    })
  };
}

// writes the whole board (layout and every image) into this project's storage
async function persistAll() {
  if (!canSave) return;
  try {
    const layout = buildLayout();
    const images = {};
    for (const card of cards) {
      images[card.id] = card.dataUrl;
    }
    const bytes = JSON.stringify(layout).length + imagesBytes();
    await store.replaceContents(projectId, layout, images, bytes);
    setStatus("Saved ✓");
  } catch (err) {
    console.error(err);
    setStatus("Couldn't autosave. Use Save project to keep a copy.");
  }
  updateSizeLabel();
  updateThumbnail(true);
}

// saves a last time if you close the tab before the delay was up
window.addEventListener("pagehide", function () {
  if (saveTimer && canSave) {
    clearTimeout(saveTimer);
    saveLayout();
  }
});

// ---------- the preview picture shown on the dashboard ----------

function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// draws the whole board onto a small canvas and returns it as a JPEG data URL,
// or null if there's nothing worth previewing yet
async function buildThumbnail() {
  const hasText = topics.some(function (t) { return t.textEl.textContent.trim() !== ""; });
  if (cards.length === 0 && !hasText) return null;

  // make sure every image has finished loading before we draw it
  await Promise.all(cards.map(function (c) {
    return c.img.decode().catch(function () {});
  }));

  const items = topics.map(function (t) { return t.el; })
    .concat(cards.map(function (c) { return c.el; }));
  if (items.length === 0) return null;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const el of items) {
    minX = Math.min(minX, el.offsetLeft);
    minY = Math.min(minY, el.offsetTop);
    maxX = Math.max(maxX, el.offsetLeft + el.offsetWidth);
    maxY = Math.max(maxY, el.offsetTop + el.offsetHeight);
  }

  const pad = 24;
  const contentW = Math.max(1, maxX - minX);
  const contentH = Math.max(1, maxY - minY);
  const scale = Math.min(1, (THUMB_W - pad * 2) / contentW, (THUMB_H - pad * 2) / contentH);

  const canvas = document.createElement("canvas");
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f7f7fb";
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);

  // from here on we draw in board coordinates, centred and shrunk to fit
  ctx.translate(
    (THUMB_W - contentW * scale) / 2 - minX * scale,
    (THUMB_H - contentH * scale) / 2 - minY * scale
  );
  ctx.scale(scale, scale);

  // lines go underneath everything else
  function centreOf(el) {
    return [el.offsetLeft + el.offsetWidth / 2, el.offsetTop + el.offsetHeight / 2];
  }
  function drawLine(fromEl, toEl, color, width) {
    const a = centreOf(fromEl);
    const b = centreOf(toEl);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(width, 2 / scale); // stays visible even when the board is shrunk a lot
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
  for (const topic of topics) {
    if (topic.parent) drawLine(topic.parent.el, topic.el, topic.color, 4);
  }
  for (const card of cards) {
    if (card.topic) drawLine(card.topic.el, card.el, card.topic.color, 3);
  }

  // image cards
  for (const card of cards) {
    const el = card.el;
    const x = el.offsetLeft;
    const y = el.offsetTop;
    const w = el.offsetWidth;
    const h = el.offsetHeight;

    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.25)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = "#ffffff";
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.restore();

    // the picture sits somewhere inside the card, depending on where the notes are
    const cardRect = el.getBoundingClientRect();
    const imgRect = card.img.getBoundingClientRect();
    const ix = (imgRect.left - cardRect.left) / zoom;
    const iy = (imgRect.top - cardRect.top) / zoom;
    const iw = imgRect.width / zoom;
    const ih = imgRect.height / zoom;
    if (card.img.naturalWidth > 0 && iw > 0 && ih > 0) {
      ctx.save();
      roundRectPath(ctx, x, y, w, h, 8);
      ctx.clip();
      ctx.drawImage(card.img, x + ix, y + iy, iw, ih);
      ctx.restore();
    }
  }

  // topic boxes on top
  for (const topic of topics) {
    const el = topic.el;
    const x = el.offsetLeft;
    const y = el.offsetTop;
    const w = el.offsetWidth;
    const h = el.offsetHeight;

    ctx.fillStyle = topic.color;
    roundRectPath(ctx, x, y, w, h, 14);
    ctx.fill();

    const label = topic.textEl.textContent.trim();
    if (label) {
      const fontSize = parseFloat(el.style.fontSize) || 20;
      ctx.fillStyle = textColorFor(topic.color);
      ctx.font = "bold " + fontSize + "px Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x + w / 2, y + 20 + fontSize * 0.6, w - 24);
    }
  }

  return canvas.toDataURL("image/jpeg", 0.75);
}

// redraws the preview and stores it with the project. It skips the work when nothing visible has changed
// (for example when you only zoomed or panned), unless force is true.
async function updateThumbnail(force) {
  if (!canSave) return;
  const layout = buildLayout();
  const signature = JSON.stringify([layout.topics, layout.cards]);
  if (!force && signature === lastThumbSig) return;

  const version = ++thumbVersion;
  try {
    const thumb = await buildThumbnail();
    if (version !== thumbVersion) return; // a newer preview is already on its way
    await store.setThumbnail(projectId, thumb);
    lastThumbSig = signature;
  } catch (err) {
    console.error(err); // a missing preview isn't worth interrupting anyone for
  }
}

// ---------- the project's name ----------

async function saveName() {
  clearTimeout(nameTimer);
  if (!canSave) return;
  const name = projectNameInput.value.trim().slice(0, 80) || DEFAULT_NAME;
  try {
    await store.renameProject(projectId, name);
  } catch (err) {
    console.error(err);
    setStatus("Couldn't save the project name.");
  }
}

function showTitle() {
  document.title = (projectNameInput.value.trim() || DEFAULT_NAME) + " | Study Board";
}

projectNameInput.addEventListener("input", function () {
  showTitle();
  clearTimeout(nameTimer);
  nameTimer = setTimeout(saveName, 500);
});

projectNameInput.addEventListener("blur", function () {
  if (projectNameInput.value.trim() === "") projectNameInput.value = DEFAULT_NAME;
  showTitle();
  saveName();
});

projectNameInput.addEventListener("keydown", function (e) {
  if (e.key === "Enter") projectNameInput.blur();
});

// makes a safe file name out of the project's name
function fileSafe(name) {
  return (name || "").trim().replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "study-board";
}

// ---------- reading saved data safely ----------

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

function cleanTopic(s) {
  return {
    id: num(s.id, 0),
    text: String(s.text || ""),
    color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : "#4f5fd1",
    parentId: s.parentId == null ? null : num(s.parentId, null),
    left: num(s.left, 0),
    top: num(s.top, 0),
    width: clamp(num(s.width, 200), 120, 600),
    fontSize: clamp(num(s.fontSize, 20), 12, 48),
    z: num(s.z, 1)
  };
}

function cleanCard(s) {
  return {
    id: num(s.id, 0),
    topicId: s.topicId == null ? null : num(s.topicId, null),
    notesPos: POSITIONS.indexOf(s.notesPos) >= 0 ? s.notesPos : "bottom",
    left: num(s.left, 0),
    top: num(s.top, 0),
    width: clamp(num(s.width, 250), 120, 900),
    notes: String(s.notes || ""),
    z: num(s.z, 1)
  };
}

function clearBoard() {
  for (const t of topics) {
    sizeWatcher.unobserve(t.el);
    t.el.remove();
    t.line.remove();
  }
  for (const c of cards) {
    sizeWatcher.unobserve(c.el);
    c.el.remove();
    c.line.remove();
  }
  topics.length = 0;
  cards.length = 0;
  nextTopicId = 1;
  nextCardId = 1;
  rootCount = 0;
  topicCount = 0;
  cardCount = 0;
  topLayer = 1;
}

// rebuilds a board from saved layout data plus a lookup of images by card id
function restoreBoard(data, images) {
  loading = true;
  try {
    clearBoard();

    const topicsById = {};
    let maxTopicId = 0;
    let maxCardId = 0;
    let maxLayer = 1;

    for (const raw of data.topics || []) {
      const saved = cleanTopic(raw);
      const topic = createTopic(null, saved);
      topicsById[saved.id] = topic;
      topic.savedParentId = saved.parentId;
      maxTopicId = Math.max(maxTopicId, saved.id);
      maxLayer = Math.max(maxLayer, saved.z);
    }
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

    const c = data.counters || {};
    nextTopicId = Math.max(num(c.nextTopicId, 1), maxTopicId + 1);
    nextCardId = Math.max(num(c.nextCardId, 1), maxCardId + 1);
    rootCount = num(c.rootCount, 0);
    topicCount = num(c.topicCount, topics.length);
    cardCount = num(c.cardCount, cards.length);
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
  const grid = 24 * zoom;
  board.style.backgroundSize = grid + "px " + grid + "px";
  board.style.backgroundPosition = panX + "px " + panY + "px";
  board.style.backgroundImage = grid < 8 ? "none" : ""; // hide the dots when zoomed far out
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
    .concat(cards.map(function (c) { return c.el; }));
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
function downscaleImage(file) {
  return new Promise(function (resolve, reject) {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = function () {
      const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff"; // see-through images get a white background
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    image.onerror = function () {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read image"));
    };
    image.src = url;
  });
}

input.addEventListener("change", async function () {
  const files = Array.from(input.files);
  input.value = "";
  for (const file of files) {
    try {
      const dataUrl = await downscaleImage(file);
      createCard(dataUrl, null);
    } catch (err) {
      console.error(err);
      alert("Sorry, I couldn't read \"" + file.name + "\". Try a JPG or PNG.");
    }
  }
});

addTopicBtn.addEventListener("click", function () {
  createTopic(null, null);
});

function makeDeleteButton(onClick) {
  const button = document.createElement("button");
  button.className = "delete-btn";
  button.textContent = "×";
  button.title = "Delete";
  button.addEventListener("click", onClick);
  return button;
}

function makeResizeHandle() {
  const handle = document.createElement("div");
  handle.className = "resize-handle";
  handle.title = "Drag to resize";
  return handle;
}

function textColorFor(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const brightness = (r * 299 + g * 587 + b * 114) / 1000;
  return brightness > 160 ? "#222" : "white";
}

// mixes a colour towards white, used to make branch colours from their parent's colour
function lighten(hex, amount) {
  function mix(i) {
    const c = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(c + (255 - c) * amount).toString(16).padStart(2, "0");
  }
  return "#" + mix(1) + mix(3) + mix(5);
}

function topicName(topic) {
  return topic.textEl.textContent.trim() || "Untitled topic";
}

// pass a parent to branch off it, or null for a top-level topic.
// "saved" is only used when rebuilding a saved board.
function createTopic(parent, saved) {
  const topic = {
    id: saved ? saved.id : nextTopicId++,
    color: saved ? saved.color
      : parent ? lighten(parent.color, 0.3)
      : palette[rootCount++ % palette.length],
    parent: saved ? null : (parent || null)
  };

  const el = document.createElement("div");
  el.className = "card topic";

  const text = document.createElement("div");
  text.className = "topic-text";
  text.contentEditable = "true";
  text.dataset.placeholder = "Type a topic...";
  if (saved && saved.text) text.textContent = saved.text;
  text.addEventListener("input", function () {
    if (text.textContent.trim() === "") text.innerHTML = "";
    refreshDropdowns();
    updateLines();
    scheduleSave();
  });

  const row = document.createElement("label");
  row.className = "color-row";
  row.append("Colour");
  const picker = document.createElement("input");
  picker.type = "color";
  picker.value = topic.color;
  picker.addEventListener("input", function () {
    topic.color = picker.value;
    applyTopicColor(topic);
    scheduleSave();
  });
  row.appendChild(picker);

  const parentSelect = document.createElement("select");
  parentSelect.className = "link-select";
  parentSelect.addEventListener("change", function () {
    const id = Number(parentSelect.value);
    topic.parent = topics.find(function (t) { return t.id === id; }) || null;
    updateLines();
    scheduleSave();
  });

  const handle = makeResizeHandle();

  // the + on the right edge adds a new topic branching off this one
  const addChildBtn = document.createElement("button");
  addChildBtn.className = "add-child-btn";
  addChildBtn.textContent = "+";
  addChildBtn.title = "Add a branch";
  addChildBtn.addEventListener("click", function () { createTopic(topic, null); });

  el.append(text, row, parentSelect, handle, addChildBtn,
    makeDeleteButton(function () { deleteTopic(topic); }));

  if (saved) {
    el.style.left = saved.left + "px";
    el.style.top = saved.top + "px";
    el.style.width = saved.width + "px";
    el.style.fontSize = saved.fontSize + "px";
    el.style.zIndex = saved.z;
  } else if (parent) {
    // branches go to the right of the parent, fanning out above and below as more are added
    const i = topics.filter(function (t) { return t.parent === parent; }).length;
    const shift = Math.ceil(i / 2) * (i % 2 === 1 ? 1 : -1) * 150;
    el.style.left = parent.el.offsetLeft + parent.el.offsetWidth + 100 + "px";
    el.style.top = parent.el.offsetTop + shift + "px";
  } else {
    // top-level topics appear in the middle of whatever part of the board you are looking at
    const offset = (topicCount % 6) * 30;
    const centreX = (board.clientWidth / 2 - panX) / zoom;
    const centreY = (board.clientHeight / 2 - panY) / zoom;
    el.style.left = centreX - 100 + offset + "px";
    el.style.top = centreY - 60 + offset + "px";
  }

  topic.el = el;
  topic.textEl = text;
  topic.parentSelect = parentSelect;

  topic.line = document.createElementNS("http://www.w3.org/2000/svg", "line");
  topic.line.setAttribute("stroke-width", "4");
  topic.line.setAttribute("stroke-linecap", "round");
  svg.appendChild(topic.line);

  topics.push(topic);
  topicCount++;

  world.appendChild(el);
  makeDraggable(el);
  // resizing a topic box scales its text too
  makeResizable(el, handle, 120, 600, function (width) {
    el.style.fontSize = Math.min(48, Math.max(12, 20 * width / 200)) + "px";
  });
  sizeWatcher.observe(el);
  applyTopicColor(topic);

  if (!saved) {
    refreshDropdowns();
    text.focus({ preventScroll: true });
    scheduleSave();
    updateSizeLabel();
  }
  return topic;
}

function applyTopicColor(topic) {
  topic.el.style.background = topic.color;
  topic.el.style.color = textColorFor(topic.color);
  updateLines();
}

function deleteTopic(topic) {
  for (const card of cards) {
    if (card.topic === topic) card.topic = null;
  }
  for (const other of topics) {
    if (other.parent === topic) other.parent = null;
  }
  sizeWatcher.unobserve(topic.el);
  topic.el.remove();
  topic.line.remove();
  topics.splice(topics.indexOf(topic), 1);
  refreshDropdowns();
  updateLines();
  scheduleSave();
  updateSizeLabel();
}

// "saved" is only used when rebuilding a saved board
function createCard(dataUrl, saved) {
  const id = saved ? saved.id : nextCardId++;

  const el = document.createElement("div");
  el.className = "card image-card pos-bottom";

  if (saved) {
    el.style.left = saved.left + "px";
    el.style.top = saved.top + "px";
    el.style.width = saved.width + "px";
    el.style.zIndex = saved.z;
  } else {
    // new images appear near the top-left of whatever part of the board you are looking at
    el.style.left = -panX / zoom + 20 + (cardCount % 5) * 40 + "px";
    el.style.top = -panY / zoom + 20 + (cardCount % 5) * 40 + "px";
    cardCount++;
  }

  const img = document.createElement("img");
  img.src = dataUrl;

  const select = document.createElement("select");
  select.title = "Which topic this image belongs to";

  const posSelect = document.createElement("select");
  posSelect.title = "Where the notes sit";
  const positionLabels = [
    ["bottom", "Notes: bottom"],
    ["top", "Notes: top"],
    ["left", "Notes: left"],
    ["right", "Notes: right"]
  ];
  for (const p of positionLabels) {
    posSelect.add(new Option(p[1], p[0]));
  }

  const controls = document.createElement("div");
  controls.className = "controls";
  controls.append(select, posSelect);

  const main = document.createElement("div");
  main.className = "main";
  main.append(img, controls);

  const notes = document.createElement("div");
  notes.className = "notes";
  notes.contentEditable = "true";
  notes.dataset.placeholder = "Click to add notes...";
  if (saved && saved.notes) notes.textContent = saved.notes;
  notes.addEventListener("input", function () {
    if (notes.textContent.trim() === "") notes.innerHTML = "";
    updateLines();
    scheduleSave();
  });

  const handle = makeResizeHandle();

  const card = {
    id: id,
    el: el,
    img: img,
    select: select,
    posSelect: posSelect,
    notesEl: notes,
    notesPos: "bottom",
    dataUrl: dataUrl,
    topic: (!saved && topics.length) ? topics[topics.length - 1] : null
  };

  card.line = document.createElementNS("http://www.w3.org/2000/svg", "line");
  card.line.setAttribute("stroke-width", "3");
  card.line.setAttribute("stroke-linecap", "round");
  svg.appendChild(card.line);

  select.addEventListener("change", function () {
    const topicId = Number(select.value);
    card.topic = topics.find(function (t) { return t.id === topicId; }) || null;
    updateLines();
    scheduleSave();
  });

  posSelect.addEventListener("change", function () {
    setNotesPosition(card, posSelect.value, true);
  });

  el.append(main, notes, handle, makeDeleteButton(function () { deleteCard(card); }));
  world.appendChild(el);
  makeDraggable(el);
  makeResizable(el, handle, 120, 900);
  sizeWatcher.observe(el);
  cards.push(card);

  if (saved) {
    setNotesPosition(card, saved.notesPos, false);
    posSelect.value = saved.notesPos;
  } else {
    // the image is stored once, here, so later saves only need the small layout data
    if (canSave) {
      store.setImage(projectId, card.id, dataUrl).catch(function (err) {
        console.error(err);
        setStatus("Couldn't autosave this image. Use Save project to keep a copy.");
      });
    }
    refreshDropdowns();
    updateLines();
    scheduleSave();
    updateSizeLabel();
  }
  return card;
}

function setNotesPosition(card, pos, adjustWidth) {
  const wasSide = card.notesPos === "left" || card.notesPos === "right";
  const isSide = pos === "left" || pos === "right";
  card.notesPos = pos;

  card.el.classList.remove("pos-bottom", "pos-top", "pos-left", "pos-right");
  card.el.classList.add("pos-" + pos);

  // side notes need room, so widen the card (and shrink it back again afterwards)
  if (adjustWidth) {
    const width = card.el.offsetWidth;
    if (isSide && !wasSide) {
      card.el.style.width = Math.min(900, width * SIDE_WIDTH_FACTOR) + "px";
    } else if (!isSide && wasSide) {
      card.el.style.width = Math.max(120, width / SIDE_WIDTH_FACTOR) + "px";
    }
  }
  updateLines();
  scheduleSave();
}

function deleteCard(card) {
  sizeWatcher.unobserve(card.el);
  card.el.remove();
  card.line.remove();
  cards.splice(cards.indexOf(card), 1);
  if (canSave) {
    store.deleteImage(projectId, card.id).catch(function (err) { console.error(err); });
  }
  scheduleSave();
  updateSizeLabel();
}

function refreshDropdowns() {
  for (const card of cards) {
    const current = card.topic ? String(card.topic.id) : "";
    card.select.innerHTML = "";
    card.select.add(new Option("No topic", ""));
    for (const topic of topics) {
      card.select.add(new Option(topicName(topic), String(topic.id)));
    }
    card.select.value = current;
  }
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

function setLine(line, fromEl, toEl, color) {
  line.style.display = "";
  line.setAttribute("x1", fromEl.offsetLeft + fromEl.offsetWidth / 2);
  line.setAttribute("y1", fromEl.offsetTop + fromEl.offsetHeight / 2);
  line.setAttribute("x2", toEl.offsetLeft + toEl.offsetWidth / 2);
  line.setAttribute("y2", toEl.offsetTop + toEl.offsetHeight / 2);
  line.setAttribute("stroke", color);
}

function updateLines() {
  for (const card of cards) {
    if (card.topic) {
      setLine(card.line, card.topic.el, card.el, card.topic.color);
    } else {
      card.line.style.display = "none";
    }
  }
  for (const topic of topics) {
    if (topic.parent) {
      setLine(topic.line, topic.parent.el, topic.el, topic.color);
    } else {
      topic.line.style.display = "none";
    }
  }
}

// ---------- dragging and resizing ----------

function makeDraggable(card) {
  let startX = 0;
  let startY = 0;
  let startLeft = 0;
  let startTop = 0;

  card.addEventListener("pointerdown", function (e) {
    if (e.target.closest(".topic-text, .notes, select, input, button, label, .resize-handle")) return;
    startX = e.clientX;
    startY = e.clientY;
    startLeft = card.offsetLeft;
    startTop = card.offsetTop;
    card.setPointerCapture(e.pointerId);
    card.style.zIndex = ++topLayer;
    card.style.cursor = "grabbing";
  });

  card.addEventListener("pointermove", function (e) {
    if (!card.hasPointerCapture(e.pointerId)) return;
    // dividing by zoom keeps the card under the cursor at any zoom level
    card.style.left = startLeft + (e.clientX - startX) / zoom + "px";
    card.style.top = startTop + (e.clientY - startY) / zoom + "px";
    updateLines();
  });

  card.addEventListener("pointerup", function (e) {
    if (card.hasPointerCapture(e.pointerId)) {
      card.releasePointerCapture(e.pointerId);
      scheduleSave();
    }
    card.style.cursor = "grab";
  });
}

function makeResizable(card, handle, minWidth, maxWidth, onResize) {
  let startX = 0;
  let startWidth = 0;

  handle.addEventListener("pointerdown", function (e) {
    startX = e.clientX;
    startWidth = card.offsetWidth;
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

// ---------- start up ----------

function showNotFound() {
  editorApp.style.display = "none";
  notFound.style.display = "block";
  document.title = "Project not found | Study Board";
}

async function init() {
  applyView();
  let needsThumb = false;

  try {
    await BoardStore.open();
    store = BoardStore;
  } catch (err) {
    console.error(err);
    store = null;
  }

  if (store) {
    // opened without a project: make a new one, then reload with its id in the address
    if (!projectId) {
      try {
        const project = await store.createProject();
        window.location.replace("editor.html?project=" + encodeURIComponent(project.id));
      } catch (err) {
        console.error(err);
        setStatus("Couldn't create a project. Use Save project to keep a copy.");
        createTopic(null, null);
      }
      return;
    }

    let project = null;
    try {
      if (store.isValidId(projectId)) project = await store.getProject(projectId);
    } catch (err) {
      console.error(err);
    }
    if (!project) {
      showNotFound();
      return;
    }

    projectNameInput.value = project.name;
    showTitle();
    needsThumb = !project.thumb; // projects saved before previews existed get one the first time they're opened

    try {
      const layout = await store.getLayout(projectId);
      if (layout && Array.isArray(layout.topics) && Array.isArray(layout.cards)) {
        const images = await store.getImages(projectId);
        restoreBoard(layout, images);
        setStatus("Loaded ✓");
      } else {
        setStatus("New project");
      }
      canSave = true; // only switched on once loading worked, so a failed load can't overwrite saved work
    } catch (err) {
      console.error(err);
      setStatus("Couldn't load this project, so autosave is off. Refresh to try again.");
    }
  } else {
    setStatus("Autosave isn't available here. Use Save project to keep a copy.");
  }

  if (topics.length === 0) createTopic(null, null);
  updateSizeLabel();
  if (needsThumb) updateThumbnail(false);
}

init();