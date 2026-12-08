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

function getFormatTargets() {
  if (selectedItems.size) {
    const targets = [];
    for (const item of selectedItems) {
      if (!item.isConnected) continue;
      targets.push(...item.querySelectorAll(".topic-text, .notes, .note-heading"));
    }
    return targets.filter(function (el) { return el.fmt; });
  }
  return activeEl && activeEl.fmt ? [activeEl] : [];
}

// makes the bar show the styling of whichever box is active
function syncToolbar() {
  const targets = getFormatTargets();
  if (targets.length === 0) {
    formatLabel.textContent = "Click a text box to style it";
    setToolbarEnabled(false);
    boldBtn.classList.remove("on");
    italicBtn.classList.remove("on");
    boldBtn.setAttribute("aria-pressed", "false");
    italicBtn.setAttribute("aria-pressed", "false");
    return;
  }
  const f = targets[0].fmt;
  formatLabel.textContent = selectedItems.size ? "Styling: " + selectedItems.size +
    (selectedItems.size === 1 ? " selected item" : " selected items")
    : activeEl.fmtKind === "topic" ? "Styling: topic"
    : activeEl.fmtKind === "heading" ? "Styling: heading"
    : activeEl.fmtKind === "connection" ? "Styling: connection label"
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
  if (el && selectedItems.size) {
    for (const item of selectedItems) item.classList.remove("lasso-selected");
    selectedItems.clear();
  }
  if (activeEl) activeEl.classList.remove("fmt-active");
  activeEl = el;
  if (el) el.classList.add("fmt-active");
  syncToolbar();
}

function refocusActive() {
  if (!selectedItems.size && activeEl && activeEl.fmtKind !== "connection") activeEl.focus({ preventScroll: true });
}

// changes the active box's styling, then redraws, saves and updates the bar
function changeFormat(change) {
  const targets = getFormatTargets();
  if (!targets.length) return;
  pushHistory();
  for (const el of targets) {
    const selection = getActiveTextSelection(el);
    if (selection) {
      applySelectionFormat(selection, el, change);
    } else {
      change(el.fmt);
      applyFormat(el);
    }
  }
  syncToolbar();
  updateLines();
  scheduleSave();
}

function getActiveTextSelection(el) {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null;
  return range;
}

function selectionUsesStyle(el, style, selectedValue) {
  const range = getActiveTextSelection(el);
  if (!range) return null;
  let node = range.startContainer.nodeType === Node.TEXT_NODE
    ? range.startContainer.parentElement
    : range.startContainer;
  if (!node || !el.contains(node)) node = el;
  const value = window.getComputedStyle(node)[style];
  return selectedValue.test(value);
}

function applySelectionFormat(range, el, change) {
  const f = copyFmt(el.fmt);
  change(f);
  const fragment = range.extractContents();
  const span = document.createElement("span");
  span.style.fontFamily = FONTS[f.font].css;
  span.style.fontSize = f.size + "px";
  span.style.fontWeight = f.bold ? "bold" : "normal";
  span.style.fontStyle = f.italic ? "italic" : "normal";
  span.appendChild(fragment);
  range.insertNode(span);

  const selection = window.getSelection();
  selection.removeAllRanges();
  const nextRange = document.createRange();
  nextRange.selectNodeContents(span);
  selection.addRange(nextRange);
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
    const selectedBold = key === "b" ? selectionUsesStyle(el, "fontWeight", /^(bold|700)$/) : null;
    const selectedItalic = key === "i" ? selectionUsesStyle(el, "fontStyle", /^italic$/) : null;
    changeFormat(function (f) {
      if (key === "b") f.bold = selectedBold == null ? !f.bold : !selectedBold;
      else f.italic = selectedItalic == null ? !f.italic : !selectedItalic;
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
  const targets = getFormatTargets();
  if (!targets.length) return;
  const size = clamp(targets[0].fmt.size - 2, MIN_TEXT, MAX_TEXT);
  changeFormat(function (f) { f.size = size; });
});
sizeUpBtn.addEventListener("click", function () {
  const targets = getFormatTargets();
  if (!targets.length) return;
  const size = clamp(targets[0].fmt.size + 2, MIN_TEXT, MAX_TEXT);
  changeFormat(function (f) { f.size = size; });
});
boldBtn.addEventListener("click", function () {
  const targets = getFormatTargets();
  if (!targets.length) return;
  const selectionBold = selectionUsesStyle(targets[0], "fontWeight", /^(bold|700)$/);
  const bold = selectionBold == null ? !targets[0].fmt.bold : !selectionBold;
  changeFormat(function (f) { f.bold = bold; });
});
italicBtn.addEventListener("click", function () {
  const targets = getFormatTargets();
  if (!targets.length) return;
  const selectionItalic = selectionUsesStyle(targets[0], "fontStyle", /^italic$/);
  const italic = selectionItalic == null ? !targets[0].fmt.italic : !selectionItalic;
  changeFormat(function (f) { f.italic = italic; });
});

// typing a size: apply it as soon as it's a sensible number, and tidy up when you finish
let sizeChangeHistoryPushed = false;
sizeInput.addEventListener("input", function () {
  const targets = getFormatTargets();
  if (!targets.length) return;
  const n = Math.round(Number(sizeInput.value));
  if (!Number.isFinite(n) || n < MIN_TEXT || n > MAX_TEXT) return;
  if (!sizeChangeHistoryPushed) {
    pushHistory();
    sizeChangeHistoryPushed = true;
  }
  for (const el of targets) {
    const range = getActiveTextSelection(el);
    if (range) applySelectionFormat(range, el, function (f) { f.size = n; });
    else {
      el.fmt.size = n;
      applyFormat(el);
    }
  }
  updateLines();
  scheduleSave();
});
sizeInput.addEventListener("change", function () {
  const targets = getFormatTargets();
  if (!targets.length) return;
  if (!sizeChangeHistoryPushed) pushHistory();
  sizeChangeHistoryPushed = false;
  const n = Math.round(Number(sizeInput.value));
  for (const el of targets) {
    const range = getActiveTextSelection(el);
    if (range) applySelectionFormat(range, el, function (f) {
      f.size = clamp(Number.isFinite(n) ? n : f.size, MIN_TEXT, MAX_TEXT);
    });
    else {
      el.fmt.size = clamp(Number.isFinite(n) ? n : el.fmt.size, MIN_TEXT, MAX_TEXT);
      applyFormat(el);
    }
  }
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

