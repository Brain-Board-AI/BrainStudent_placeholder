// which project this page is editing comes from the address: editor.html?project=...
const projectId = new URLSearchParams(window.location.search).get("project");

const editorApp = document.getElementById("editorApp");
const notFound = document.getElementById("notFound");
const projectNameInput = document.getElementById("projectName");
const input = document.getElementById("imageInput");
const replaceInput = document.getElementById("replaceInput");
const addTopicBtn = document.getElementById("addTopicBtn");
const addNoteBtn = document.getElementById("addNoteBtn");
const addImageBtn = document.getElementById("addImageBtn");
const board = document.getElementById("board");
const world = document.getElementById("world");
const svg = document.getElementById("lines");
const zoomLabel = document.getElementById("zoomLabel");
const saveStatus = document.getElementById("saveStatus");
const sizeLabel = document.getElementById("sizeLabel");
const openInput = document.getElementById("openInput");

// the text styling bar
const formatBar = document.getElementById("formatBar");
const formatLabel = document.getElementById("formatLabel");
const fontSelect = document.getElementById("fontSelect");
const sizeInput = document.getElementById("sizeInput");
const sizeDownBtn = document.getElementById("sizeDownBtn");
const sizeUpBtn = document.getElementById("sizeUpBtn");
const boldBtn = document.getElementById("boldBtn");
const italicBtn = document.getElementById("italicBtn");

const palette = ["#4f5fd1", "#d14f6b", "#2f9e6e", "#e08a1e", "#8a4fd1", "#1f8fb8"];
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3;
const SIDE_WIDTH_FACTOR = 1.6; // cards get wider when the notes move to the side
const MAX_IMAGE_SIDE = 1600;   // bigger images are shrunk to this when added, so boards stay small
const POSITIONS = ["bottom", "top", "left", "right"];
const DEFAULT_NAME = "Untitled project";
const THUMB_W = 480;           // size of the preview picture shown on the dashboard
const THUMB_H = 300;

// Font stacks use local system fonts with generic fallbacks, so nothing needs downloading.
const FONTS = {
  sans:      { css: "Arial, Helvetica, sans-serif" },
  serif:     { css: "Georgia, \"Times New Roman\", serif" },
  mono:      { css: "\"Courier New\", Courier, monospace" },
  verdana:   { css: "Verdana, Geneva, sans-serif" },
  trebuchet: { css: "\"Trebuchet MS\", Helvetica, sans-serif" },
  tahoma:    { css: "Tahoma, Geneva, sans-serif" },
  palatino:  { css: "\"Palatino Linotype\", \"Book Antiqua\", Palatino, serif" },
  impact:    { css: "Impact, \"Arial Narrow\", sans-serif" }
};
const FONT_KEYS = Object.keys(FONTS);
const MIN_TEXT = 8;
const MAX_TEXT = 96;
const TOPIC_DEFAULT = { font: "sans", size: 20, bold: true, italic: false };
const NOTES_DEFAULT = { font: "sans", size: 14, bold: false, italic: false };
const HEADING_DEFAULT = { font: "sans", size: 15, bold: true, italic: false };

let zoom = 1;
let panX = 0;
let panY = 0;
let topLayer = 1;
let cardCount = 0;
let noteCount = 0;
let topicCount = 0;
let rootCount = 0; // only top-level topics use up a palette colour
let nextTopicId = 1;
let nextCardId = 1;
let nextNoteId = 1;
let loading = false; // true while a saved board is being rebuilt, so we don't save half-built boards
let store = null;    // the shared storage, or null if this browser won't allow it
let canSave = false; // true once this project has loaded safely and autosave is allowed
let saveTimer = null;
let nameTimer = null;
let thumbVersion = 0;     // lets an older preview be thrown away if a newer one is on the way
let lastThumbSig = null;  // what the last preview was drawn from, so we skip redrawing when nothing changed
let replaceTarget = null; // the image card whose picture is being swapped
let activeEl = null;      // the topic, heading or notes box the text styling bar is currently styling
const topics = [];
const cards = [];         // image cards
const textNotes = [];     // free-standing notes
const connections = [];
const selectedItems = new Set();
const pendingBoardLinks = [];
let pendingImageSource = null;
const undoStack = [];
const redoStack = [];
const MAX_HISTORY = 50;
let backgroundStyle = "dots";
let backgroundColor = "#d3d8ea";

// redraws the lines whenever a card or topic changes size
const sizeWatcher = new ResizeObserver(function () { updateLines(); });

// ---------- undo / redo ----------

function historySnapshot() {
  const images = {};
  for (const card of cards) images[card.id] = card.dataUrl;
  return {
    layout: buildLayout(),
    images: images,
    topicAssets: typeof getTopicAssetRecords === "function" ? getTopicAssetRecords() : []
  };
}

function cloneSnapshot(snapshot) {
  return {
    layout: JSON.parse(JSON.stringify(snapshot.layout)),
    images: Object.assign({}, snapshot.images),
    topicAssets: (snapshot.topicAssets || []).slice()
  };
}

function pushHistory() {
  if (loading) return;
  undoStack.push(cloneSnapshot(historySnapshot()));
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  redoStack.length = 0;
  updateHistoryButtons();
}

function updateHistoryButtons() {
  const undoBtn = document.getElementById("undoBtn");
  const redoBtn = document.getElementById("redoBtn");
  if (undoBtn) undoBtn.disabled = undoStack.length === 0;
  if (redoBtn) redoBtn.disabled = redoStack.length === 0;
}

async function undoBoard() {
  if (!undoStack.length || loading) return;
  redoStack.push(cloneSnapshot(historySnapshot()));
  const snapshot = undoStack.pop();
  restoreBoard(snapshot.layout, snapshot.images, snapshot.topicAssets);
  await persistAll();
  updateHistoryButtons();
}

async function redoBoard() {
  if (!redoStack.length || loading) return;
  undoStack.push(cloneSnapshot(historySnapshot()));
  const snapshot = redoStack.pop();
  restoreBoard(snapshot.layout, snapshot.images, snapshot.topicAssets);
  await persistAll();
  updateHistoryButtons();
}

// ---------- background ----------

function applyBackground() {
  board.style.backgroundColor = backgroundStyle === "blank" ? backgroundColor : "#ffffff";
  if (backgroundStyle === "dots") {
    board.style.backgroundImage = "radial-gradient(" + backgroundColor + " 1.2px, transparent 1.2px)";
  } else if (backgroundStyle === "grid") {
    board.style.backgroundImage =
      "linear-gradient(" + backgroundColor + " 1px, transparent 1px)," +
      "linear-gradient(90deg, " + backgroundColor + " 1px, transparent 1px)";
  } else {
    board.style.backgroundImage = "none";
  }
  const grid = zoom < 0.333 ? 24 : 24 * zoom;
  board.style.backgroundSize = backgroundStyle === "grid"
    ? grid + "px " + grid + "px"
    : backgroundStyle === "dots" ? grid + "px " + grid + "px" : "";
  board.style.backgroundPosition = panX + "px " + panY + "px";
}

document.getElementById("undoBtn").addEventListener("click", undoBoard);
document.getElementById("redoBtn").addEventListener("click", redoBoard);

document.getElementById("backgroundStyle").addEventListener("change", function () {
  pushHistory();
  backgroundStyle = this.value;
  applyBackground();
  scheduleSave();
  updateThumbnail(true);
});

document.getElementById("backgroundColor").addEventListener("pointerdown", pushHistory);
document.getElementById("backgroundColor").addEventListener("input", function () {
  backgroundColor = this.value;
  applyBackground();
  scheduleSave();
  updateThumbnail(true);
});

document.addEventListener("keydown", function (e) {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
  if (drawingDialog.open) {
    e.preventDefault();
    if (e.shiftKey) redoDrawing();
    else undoDrawing();
    return;
  }
  const editable = e.target.closest && e.target.closest("[contenteditable='true'], input, textarea");
  if (editable) return;
  e.preventDefault();
  if (e.shiftKey) redoBoard();
  else undoBoard();
});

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
  const bytes = JSON.stringify(buildLayout()).length + imagesBytes() +
    (typeof topicAssetsBytes === "function" ? topicAssetsBytes() : 0);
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
    const bytes = JSON.stringify(layout).length + imagesBytes() + topicAssetsBytes();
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
    version: 3,
    view: { zoom: zoom, panX: panX, panY: panY },
    background: { style: backgroundStyle, color: backgroundColor },
    connections: connections.map(function (c) {
      return {
        id: c.id,
        from: { kind: c.from.kind, id: c.from.id },
        to: { kind: c.to.kind, id: c.to.id },
        labels: (Array.isArray(c.labels) ? c.labels : []).map(function (label) {
          return {
            text: String(label.text || "").slice(0, 120),
            t: clamp(typeof label.t === "number" ? label.t : 0.5, 0, 1)
          };
        }),
        lineStyle: ["solid", "dashed", "dotted", "curved"].indexOf(c.lineStyle) >= 0 ? c.lineStyle : "solid",
        lineWidth: Number.isFinite(c.lineWidth) ? clamp(Math.round(c.lineWidth), 1, 6) : 3,
        lineColor: /^#[0-9a-f]{6}$/i.test(c.lineColor || "") ? c.lineColor : "#64748b",
        arrow: ["none", "start", "end", "both"].indexOf(c.arrow) >= 0 ? c.arrow : "none",
        curveOffset: Number.isFinite(c.curveOffset) ? c.curveOffset : 55,
        fmt: copyFmt(c.fmt)
      };
    }),
    counters: {
      nextTopicId: nextTopicId,
      nextCardId: nextCardId,
      nextNoteId: nextNoteId,
      rootCount: rootCount,
      topicCount: topicCount,
      cardCount: cardCount,
      noteCount: noteCount,
      topLayer: topLayer
    },
    topics: topics.map(function (t) {
      return {
        id: t.id,
        text: t.textEl.innerText,
        html: t.textEl.innerHTML,
        color: t.color,
        shape: t.shape,
        parentId: t.parent ? t.parent.id : null,
        left: t.el.offsetLeft,
        top: t.el.offsetTop,
        width: t.el.offsetWidth,
        fmt: copyFmt(t.fmt),
        info: JSON.parse(JSON.stringify(t.info)),
        z: Number(t.el.style.zIndex) || 1
      };
    }),
    cards: cards.map(function (c) {
      const notesHtml = c.notesEl.cloneNode(true);
      for (const slider of notesHtml.querySelectorAll(".notes-size-slider")) slider.remove();
      return {
        id: c.id,
        topicId: c.topic ? c.topic.id : null,
        drawingOnly: c.drawingOnly,
        notesPos: c.notesPos,
        heading: c.headingEl.textContent,
        headingHtml: c.headingEl.innerHTML,
        headingFmt: copyFmt(c.headingFmt),
        left: c.el.offsetLeft,
        top: c.el.offsetTop,
        width: c.el.offsetWidth,
        notes: c.notesEl.innerText,
        notesHtml: notesHtml.innerHTML,
        fmt: copyFmt(c.fmt),
        notesSize: {
          stacked: c.notesSize.stacked,
          side: c.notesSize.side
        },
        pins: c.pins.map(function (pin) {
          return { id: pin.id, label: pin.label, x: pin.x, y: pin.y };
        }),
        z: Number(c.el.style.zIndex) || 1
      };
    }),
    textNotes: textNotes.map(function (n) {
      return {
        id: n.id,
        topicId: n.topic ? n.topic.id : null,
        left: n.el.offsetLeft,
        top: n.el.offsetTop,
        width: n.el.offsetWidth,
        heading: n.headingEl.textContent,
        body: n.bodyEl.innerText,
        headingHtml: n.headingEl.innerHTML,
        bodyHtml: n.bodyEl.innerHTML,
        headingFmt: copyFmt(n.headingFmt),
        bodyFmt: copyFmt(n.bodyFmt),
        z: Number(n.el.style.zIndex) || 1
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
    const topicAssets = getTopicAssetRecords();
    const bytes = JSON.stringify(layout).length + imagesBytes() + topicAssetsBytes();
    await store.replaceContents(projectId, layout, images, bytes, topicAssets);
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

