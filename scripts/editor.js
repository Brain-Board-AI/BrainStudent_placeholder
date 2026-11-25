// which project this page is editing comes from the address: editor.html?project=...
const projectId = new URLSearchParams(window.location.search).get("project");

const editorApp = document.getElementById("editorApp");
const notFound = document.getElementById("notFound");
const projectNameInput = document.getElementById("projectName");
const input = document.getElementById("imageInput");
const replaceInput = document.getElementById("replaceInput");
const addTopicBtn = document.getElementById("addTopicBtn");
const addNoteBtn = document.getElementById("addNoteBtn");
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

// the three fonts on offer. These are on every Mac and Windows computer, so nothing needs downloading.
const FONTS = {
  sans:  { css: "Arial, Helvetica, sans-serif" },
  serif: { css: "Georgia, \"Times New Roman\", serif" },
  mono:  { css: "\"Courier New\", Courier, monospace" }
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
        text: t.textEl.textContent,
        color: t.color,
        parentId: t.parent ? t.parent.id : null,
        left: t.el.offsetLeft,
        top: t.el.offsetTop,
        width: t.el.offsetWidth,
        fmt: copyFmt(t.fmt),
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
        fmt: copyFmt(c.fmt),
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

function fontString(f) {
  return (f.italic ? "italic " : "") + (f.bold ? "bold " : "") + f.size + "px " + FONTS[f.font].css;
}

// writes text onto the canvas, wrapping it to a width and stopping at a bottom edge. Returns the next y.
function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, bottom) {
  const paragraphs = String(text).split("\n");
  for (const paragraph of paragraphs) {
    const words = paragraph.split(" ");
    let line = "";
    for (const word of words) {
      const test = line ? line + " " + word : word;
      if (line && ctx.measureText(test).width > maxWidth) {
        if (y + lineHeight > bottom) return y;
        ctx.fillText(line, x, y);
        y += lineHeight;
        line = word;
      } else {
        line = test;
      }
    }
    if (y + lineHeight > bottom) return y;
    if (line !== "") ctx.fillText(line, x, y);
    y += lineHeight;
  }
  return y;
}

// draws the whole board onto a small canvas and returns it as a JPEG data URL,
// or null if there's nothing worth previewing yet
async function buildThumbnail() {
  const hasText = topics.some(function (t) { return t.textEl.textContent.trim() !== ""; }) ||
    textNotes.some(function (n) {
      return n.headingEl.textContent.trim() !== "" || n.bodyEl.textContent.trim() !== "";
    });
  if (cards.length === 0 && !hasText) return null;

  // make sure every image has finished loading before we draw it
  await Promise.all(cards.map(function (c) {
    return c.img.decode().catch(function () {});
  }));

  const items = topics.map(function (t) { return t.el; })
    .concat(cards.map(function (c) { return c.el; }))
    .concat(textNotes.map(function (n) { return n.el; }));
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
  for (const note of textNotes) {
    if (note.topic) drawLine(note.topic.el, note.el, note.topic.color, 3);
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

  // free-standing notes
  for (const note of textNotes) {
    const el = note.el;
    const x = el.offsetLeft;
    const y = el.offsetTop;
    const w = el.offsetWidth;
    const h = el.offsetHeight;

    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.25)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = "#fff8d6";
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, x, y, w, h, 8);
    ctx.clip();
    ctx.fillStyle = "#f3e6a3";
    ctx.fillRect(x, y, w, 16);
    ctx.fillStyle = "#222";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    let ty = y + 16 + 8;
    const heading = note.headingEl.textContent.trim();
    if (heading) {
      ctx.font = fontString(note.headingFmt);
      ctx.fillText(heading, x + 10, ty, w - 20);
      ty += note.headingFmt.size * 1.3 + 4;
    }
    const body = note.bodyEl.innerText.trim();
    if (body) {
      ctx.font = fontString(note.bodyFmt);
      drawWrappedText(ctx, body, x + 10, ty, w - 20, note.bodyFmt.size * 1.4, y + h - 6);
    }
    ctx.restore();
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
      const f = topic.fmt;
      ctx.fillStyle = textColorFor(topic.color);
      ctx.font = fontString(f);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x + w / 2, y + 20 + f.size * 0.6, w - 24);
    }
  }

  return canvas.toDataURL("image/jpeg", 0.75);
}

// redraws the preview and stores it with the project. It skips the work when nothing visible has changed
// (for example when you only zoomed or panned), unless force is true.
async function updateThumbnail(force) {
  if (!canSave) return;
  const layout = buildLayout();
  const signature = JSON.stringify([layout.topics, layout.cards, layout.textNotes]);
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

// ---------- text styling (font, size, bold, italic) ----------

function copyFmt(f) {
  return { font: f.font, size: f.size, bold: f.bold, italic: f.italic };
}

// turns saved styling into something safe to use, filling in defaults for anything missing
function cleanFmt(raw, defaults) {
  raw = raw && typeof raw === "object" ? raw : {};
  return {
    font: FONT_KEYS.indexOf(raw.font) >= 0 ? raw.font : defaults.font,
    size: clamp(Math.round(num(raw.size, defaults.size)), MIN_TEXT, MAX_TEXT),
    bold: typeof raw.bold === "boolean" ? raw.bold : defaults.bold,
    italic: typeof raw.italic === "boolean" ? raw.italic : defaults.italic
  };
}

function applyFormat(el) {
  const f = el.fmt;
  el.style.fontFamily = FONTS[f.font].css;
  el.style.fontSize = f.size + "px";
  el.style.fontWeight = f.bold ? "bold" : "normal";
  el.style.fontStyle = f.italic ? "italic" : "normal";
}

function setToolbarEnabled(on) {
  formatBar.classList.toggle("disabled", !on);
  const controls = [fontSelect, sizeInput, sizeDownBtn, sizeUpBtn, boldBtn, italicBtn];
  for (const control of controls) control.disabled = !on;
}

// makes the bar show the styling of whichever box is active
function syncToolbar() {
  if (!activeEl) {
    formatLabel.textContent = "Click a text box to style it";
    setToolbarEnabled(false);
    boldBtn.classList.remove("on");
    italicBtn.classList.remove("on");
    boldBtn.setAttribute("aria-pressed", "false");
    italicBtn.setAttribute("aria-pressed", "false");
    return;
  }
  const f = activeEl.fmt;
  formatLabel.textContent = activeEl.fmtKind === "topic" ? "Styling: topic"
    : activeEl.fmtKind === "heading" ? "Styling: heading"
    : "Styling: notes";
  setToolbarEnabled(true);
  fontSelect.value = f.font;
  sizeInput.value = f.size;
  boldBtn.classList.toggle("on", f.bold);
  italicBtn.classList.toggle("on", f.italic);
  boldBtn.setAttribute("aria-pressed", String(f.bold));
  italicBtn.setAttribute("aria-pressed", String(f.italic));
}

function setActive(el) {
  if (activeEl === el) return;
  if (activeEl) activeEl.classList.remove("fmt-active");
  activeEl = el;
  if (el) el.classList.add("fmt-active");
  syncToolbar();
}

function refocusActive() {
  if (activeEl) activeEl.focus({ preventScroll: true });
}

// changes the active box's styling, then redraws, saves and updates the bar
function changeFormat(change) {
  if (!activeEl) return;
  change(activeEl.fmt);
  applyFormat(activeEl);
  syncToolbar();
  updateLines();
  scheduleSave();
}

// connects a topic, heading or notes box to the styling bar.
// singleLine keeps a box to one line (used for note headings).
function setupTextBox(el, fmt, kind, singleLine) {
  el.fmt = fmt;
  el.fmtKind = kind;
  applyFormat(el);

  // paste as plain text, so text copied from a website or document can't bring its own fonts along
  el.addEventListener("paste", function (e) {
    e.preventDefault();
    let text = (e.clipboardData || window.clipboardData).getData("text/plain");
    if (singleLine) text = text.replace(/\s*[\r\n]+\s*/g, " ");
    document.execCommand("insertText", false, text);
  });

  // Command + B and Command + I style the whole box, the same as the buttons
  el.addEventListener("keydown", function (e) {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key !== "b" && key !== "i") return;
    e.preventDefault();
    setActive(el);
    changeFormat(function (f) {
      if (key === "b") f.bold = !f.bold;
      else f.italic = !f.italic;
    });
  });
}

// whichever text box you click into becomes the one the bar styles
world.addEventListener("focusin", function (e) {
  if (document.body.classList.contains("study-mode")) return;
  const el = e.target.closest ? e.target.closest(".topic-text, .notes, .note-heading") : null;
  if (el && el.fmt) setActive(el);
});

// clicking away from both the text boxes and the bar switches the bar off
function leavingFormatting(e) {
  const next = e.relatedTarget;
  if (next && next.closest && (next.closest("#formatBar") || next.closest(".topic-text, .notes, .note-heading"))) return;
  setActive(null);
}
world.addEventListener("focusout", leavingFormatting);
formatBar.addEventListener("focusout", leavingFormatting);

// clicking the bar's buttons shouldn't pull focus out of the text box you're styling
formatBar.addEventListener("mousedown", function (e) {
  if (!e.target.closest("select, input")) e.preventDefault();
});

fontSelect.addEventListener("change", function () {
  const key = fontSelect.value;
  changeFormat(function (f) { if (FONT_KEYS.indexOf(key) >= 0) f.font = key; });
  refocusActive();
});
sizeDownBtn.addEventListener("click", function () {
  changeFormat(function (f) { f.size = clamp(f.size - 2, MIN_TEXT, MAX_TEXT); });
});
sizeUpBtn.addEventListener("click", function () {
  changeFormat(function (f) { f.size = clamp(f.size + 2, MIN_TEXT, MAX_TEXT); });
});
boldBtn.addEventListener("click", function () {
  changeFormat(function (f) { f.bold = !f.bold; });
});
italicBtn.addEventListener("click", function () {
  changeFormat(function (f) { f.italic = !f.italic; });
});

// typing a size: apply it as soon as it's a sensible number, and tidy up when you finish
sizeInput.addEventListener("input", function () {
  if (!activeEl) return;
  const n = Math.round(Number(sizeInput.value));
  if (!Number.isFinite(n) || n < MIN_TEXT || n > MAX_TEXT) return;
  activeEl.fmt.size = n;
  applyFormat(activeEl);
  updateLines();
  scheduleSave();
});
sizeInput.addEventListener("change", function () {
  if (!activeEl) return;
  const n = Math.round(Number(sizeInput.value));
  activeEl.fmt.size = clamp(Number.isFinite(n) ? n : activeEl.fmt.size, MIN_TEXT, MAX_TEXT);
  applyFormat(activeEl);
  syncToolbar();
  updateLines();
  scheduleSave();
});
sizeInput.addEventListener("keydown", function (e) {
  if (e.key === "Enter") {
    e.preventDefault();
    refocusActive();
  }
});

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
    // older saves stored the text size as "fontSize", so that still works
    fmt: cleanFmt(Object.assign({ size: s.fontSize }, s.fmt), TOPIC_DEFAULT),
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
    fmt: cleanFmt(s.fmt, NOTES_DEFAULT),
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
    headingFmt: cleanFmt(s.headingFmt, HEADING_DEFAULT),
    bodyFmt: cleanFmt(s.bodyFmt, NOTES_DEFAULT),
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
  for (const n of textNotes) {
    sizeWatcher.unobserve(n.el);
    n.el.remove();
    n.line.remove();
  }
  topics.length = 0;
  cards.length = 0;
  textNotes.length = 0;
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
function restoreBoard(data, images) {
  loading = true;
  try {
    clearBoard();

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

// swapping an image: pick a new picture and it takes the old one's place, with the notes kept
replaceInput.addEventListener("change", async function () {
  const file = replaceInput.files[0];
  replaceInput.value = "";
  const target = replaceTarget;
  replaceTarget = null;
  if (!file || !target || cards.indexOf(target) < 0) return;

  try {
    const dataUrl = await downscaleImage(file);
    if (cards.indexOf(target) < 0) return; // it was deleted while the new picture was loading
    replaceCardImage(target, dataUrl);
  } catch (err) {
    console.error(err);
    alert("Sorry, I couldn't read \"" + file.name + "\". Try a JPG or PNG.");
  }
});

function replaceCardImage(card, dataUrl) {
  card.dataUrl = dataUrl;
  card.img.src = dataUrl;
  lastThumbSig = null; // the layout can look identical, so make sure the dashboard preview redraws
  if (canSave) {
    store.setImage(projectId, card.id, dataUrl).catch(function (err) {
      console.error(err);
      setStatus("Couldn't autosave this image. Use Save project to keep a copy.");
    });
  }
  updateLines();
  scheduleSave();
  updateSizeLabel();
}

addTopicBtn.addEventListener("click", function () {
  createTopic(null, null);
});

addNoteBtn.addEventListener("click", function () {
  createTextNote(null);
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
    parent: saved ? null : (parent || null),
    fmt: saved ? saved.fmt : copyFmt(TOPIC_DEFAULT)
  };

  const el = document.createElement("div");
  el.className = "card topic";

  const text = document.createElement("div");
  text.className = "topic-text";
  text.contentEditable = "true";
  text.dataset.placeholder = "Type a topic...";
  if (saved && saved.text) text.textContent = saved.text;
  setupTextBox(text, topic.fmt, "topic", false);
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

  // resizing a topic box scales its text too, relative to where the drag started
  let resizeBase = { width: 200, size: topic.fmt.size };
  makeResizable(el, handle, 120, 600,
    function (width) {
      topic.fmt.size = clamp(Math.round(resizeBase.size * width / resizeBase.width), MIN_TEXT, MAX_TEXT);
      applyFormat(text);
      if (activeEl === text) syncToolbar();
    },
    function (startWidth) {
      resizeBase = { width: startWidth, size: topic.fmt.size };
    }
  );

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
  for (const note of textNotes) {
    if (note.topic === topic) note.topic = null;
  }
  for (const other of topics) {
    if (other.parent === topic) other.parent = null;
  }
  sizeWatcher.unobserve(topic.el);
  topic.el.remove();
  topic.line.remove();
  topics.splice(topics.indexOf(topic), 1);
  if (activeEl && !activeEl.isConnected) setActive(null);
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

  const replaceBtn = document.createElement("button");
  replaceBtn.className = "replace-btn";
  replaceBtn.textContent = "Replace";
  replaceBtn.title = "Swap this picture for a different one. Your notes stay.";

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
  main.append(img, replaceBtn, controls);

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
    fmt: saved ? saved.fmt : copyFmt(NOTES_DEFAULT),
    topic: (!saved && topics.length) ? topics[topics.length - 1] : null
  };

  setupTextBox(notes, card.fmt, "notes", false);

  replaceBtn.addEventListener("click", function () {
    replaceTarget = card;
    replaceInput.click();
  });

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
  if (activeEl && !activeEl.isConnected) setActive(null);
  if (canSave) {
    store.deleteImage(projectId, card.id).catch(function (err) { console.error(err); });
  }
  scheduleSave();
  updateSizeLabel();
}

// a free-standing note: an optional heading, a body, and an optional link to a topic.
// "saved" is only used when rebuilding a saved board.
function createTextNote(saved) {
  const note = {
    id: saved ? saved.id : nextNoteId++,
    headingFmt: saved ? saved.headingFmt : copyFmt(HEADING_DEFAULT),
    bodyFmt: saved ? saved.bodyFmt : copyFmt(NOTES_DEFAULT),
    topic: (!saved && topics.length) ? topics[topics.length - 1] : null
  };

  const el = document.createElement("div");
  el.className = "card note-card";

  if (saved) {
    el.style.left = saved.left + "px";
    el.style.top = saved.top + "px";
    el.style.width = saved.width + "px";
    el.style.zIndex = saved.z;
  } else {
    // new notes appear near the top-right of whatever part of the board you are looking at
    el.style.left = (board.clientWidth - panX) / zoom - 260 + "px";
    el.style.top = -panY / zoom + 20 + (noteCount % 5) * 40 + "px";
    noteCount++;
  }

  const grip = document.createElement("div");
  grip.className = "note-grip";
  grip.title = "Drag to move this note";

  const heading = document.createElement("div");
  heading.className = "note-heading";
  heading.contentEditable = "true";
  heading.dataset.placeholder = "Heading (optional)";
  if (saved && saved.heading) heading.textContent = saved.heading;

  const body = document.createElement("div");
  body.className = "notes note-body";
  body.contentEditable = "true";
  body.dataset.placeholder = "Write your notes...";
  if (saved && saved.body) body.textContent = saved.body;

  setupTextBox(heading, note.headingFmt, "heading", true);
  setupTextBox(body, note.bodyFmt, "notes", false);

  heading.addEventListener("input", function () {
    if (heading.textContent.trim() === "") heading.innerHTML = "";
    updateLines();
    scheduleSave();
  });
  // a heading is one line, so Enter moves on to the notes underneath
  heading.addEventListener("keydown", function (e) {
    if (e.key === "Enter") {
      e.preventDefault();
      body.focus({ preventScroll: true });
    }
  });
  body.addEventListener("input", function () {
    if (body.textContent.trim() === "") body.innerHTML = "";
    updateLines();
    scheduleSave();
  });

  const select = document.createElement("select");
  select.title = "Which topic this note belongs to";
  select.addEventListener("change", function () {
    const topicId = Number(select.value);
    note.topic = topics.find(function (t) { return t.id === topicId; }) || null;
    updateLines();
    scheduleSave();
  });

  const controls = document.createElement("div");
  controls.className = "controls";
  controls.append(select);

  const handle = makeResizeHandle();

  note.el = el;
  note.headingEl = heading;
  note.bodyEl = body;
  note.select = select;

  note.line = document.createElementNS("http://www.w3.org/2000/svg", "line");
  note.line.setAttribute("stroke-width", "3");
  note.line.setAttribute("stroke-linecap", "round");
  svg.appendChild(note.line);

  el.append(grip, heading, body, controls, handle,
    makeDeleteButton(function () { deleteTextNote(note); }));
  world.appendChild(el);
  makeDraggable(el);
  makeResizable(el, handle, 140, 700);
  sizeWatcher.observe(el);
  textNotes.push(note);

  if (!saved) {
    refreshDropdowns();
    updateLines();
    heading.focus({ preventScroll: true });
    scheduleSave();
    updateSizeLabel();
  }
  return note;
}

function deleteTextNote(note) {
  sizeWatcher.unobserve(note.el);
  note.el.remove();
  note.line.remove();
  textNotes.splice(textNotes.indexOf(note), 1);
  if (activeEl && !activeEl.isConnected) setActive(null);
  scheduleSave();
  updateSizeLabel();
}

// fills a "which topic" dropdown and selects the current topic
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
  for (const note of textNotes) {
    if (note.topic) {
      setLine(note.line, note.topic.el, note.el, note.topic.color);
    } else {
      note.line.style.display = "none";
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
    if (e.target.closest(".topic-text, .notes, .note-heading, select, input, button, label, .resize-handle")) return;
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

// onResize runs as the width changes, and onStart runs once when a resize drag begins
function makeResizable(card, handle, minWidth, maxWidth, onResize, onStart) {
  let startX = 0;
  let startWidth = 0;

  handle.addEventListener("pointerdown", function (e) {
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

// ---------- start up ----------

function showNotFound() {
  editorApp.style.display = "none";
  notFound.style.display = "block";
  document.title = "Project not found | Study Board";
}

async function init() {
  applyView();
  syncToolbar();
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