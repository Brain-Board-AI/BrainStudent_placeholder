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
  const connectedFrom = pendingImageSource;
  pendingImageSource = null;
  for (const file of files) {
    try {
      const dataUrl = await downscaleImage(file);
      const card = createCard(dataUrl, null);
      if (connectedFrom) {
        addConnection(connectedFrom, { kind: "card", id: card.id });
        updateLines();
        scheduleSave();
      } else {
        pendingBoardLinks.push({ kind: "card", id: card.id, el: card.el });
        updatePendingLinkHint();
      }
    } catch (err) {
      console.error(err);
      alert("Sorry, I couldn't read \"" + file.name + "\". Try a JPG or PNG.");
    }
  }
});

input.addEventListener("cancel", function () {
  pendingImageSource = null;
});

addImageBtn.addEventListener("click", function () {
  pendingImageSource = null;
  input.click();
});

function updatePendingLinkHint() {
  const hint = document.getElementById("imageLinkHint");
  if (!hint) return;
  if (world.classList.contains("topic-focus-mode")) {
    hint.hidden = false;
    hint.textContent = "Press Esc to leave magnification.";
    return;
  }
  hint.hidden = pendingBoardLinks.length === 0;
  hint.textContent = pendingBoardLinks.length
    ? "Click a board item to connect it, or click blank space to leave it unconnected."
    : "";
}

function isInsidePendingLinkHint(e) {
  const hint = document.getElementById("imageLinkHint");
  if (!hint || hint.hidden) return false;
  const rect = hint.getBoundingClientRect();
  return e.clientX >= rect.left && e.clientX <= rect.right &&
    e.clientY >= rect.top && e.clientY <= rect.bottom;
}

function forgetPendingBoardLink(kind, id) {
  for (let i = pendingBoardLinks.length - 1; i >= 0; i--) {
    if (pendingBoardLinks[i].kind === kind && pendingBoardLinks[i].id === id) {
      pendingBoardLinks.splice(i, 1);
    }
  }
  updatePendingLinkHint();
}

board.addEventListener("click", function (e) {
  const source = pendingBoardLinks[0];
  if (!source) return;

  const target = e.target.closest ? e.target.closest(".topic, .image-card, .note-card") : null;
  if (!target) {
    if (isInsidePendingLinkHint(e)) return;
    pendingBoardLinks.shift();
    updatePendingLinkHint();
    return;
  }
  if (target === source.el) return;

  const targetRef = getItemRef(target);
  if (!targetRef) return;
  pushHistory();
  addConnection({ kind: source.kind, id: source.id }, targetRef);
  pendingBoardLinks.shift();
  updateLines();
  scheduleSave();
  updatePendingLinkHint();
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
  pushHistory();
  card.dataUrl = dataUrl;
  card.img.src = dataUrl;
  card.pins = [];
  renderImagePins(card);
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
  const note = createTextNote(null);
  pendingBoardLinks.push({ kind: "note", id: note.id, el: note.el });
  updatePendingLinkHint();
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

function addTopicConnectedTo(el, ref) {
  const topic = createTopic(null, null);
  topic.el.style.left = el.offsetLeft + el.offsetWidth + 40 + "px";
  topic.el.style.top = el.offsetTop + "px";
  addConnection(ref, { kind: "topic", id: topic.id });
  updateLines();
  scheduleSave();
  topic.textEl.focus({ preventScroll: true });
}

function makeAddMenuButton(el, ref) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "add-child-btn";
  button.textContent = "+";
  button.title = "Add an item connected to this one";
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");

  const menu = document.createElement("div");
  menu.className = "add-item-menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;

  function closeMenu() {
    menu.hidden = true;
    button.setAttribute("aria-expanded", "false");
  }

  const options = [
    ["Add image", function () {
      pendingImageSource = ref;
      input.click();
    }],
    ["Add topic", function () {
      if (ref.kind === "topic") {
        const parent = topics.find(function (topic) { return topic.id === ref.id; });
        if (parent) createTopic(parent, null);
      } else {
        addTopicConnectedTo(el, ref);
      }
    }],
    ["Add note", function () {
      createTextNote(null, ref);
    }]
  ];

  for (const option of options) {
    const menuButton = document.createElement("button");
    menuButton.type = "button";
    menuButton.textContent = option[0];
    menuButton.setAttribute("role", "menuitem");
    menuButton.addEventListener("click", function (e) {
      e.stopPropagation();
      closeMenu();
      option[1]();
    });
    menu.appendChild(menuButton);
  }

  button.addEventListener("click", function (e) {
    e.stopPropagation();
    const shouldOpen = menu.hidden;
    for (const openMenu of document.querySelectorAll(".add-item-menu")) {
      openMenu.hidden = true;
      const owner = openMenu.parentElement.querySelector(".add-child-btn");
      if (owner) owner.setAttribute("aria-expanded", "false");
    }
    menu.hidden = !shouldOpen;
    button.setAttribute("aria-expanded", String(shouldOpen));
  });

  menu.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
  el.append(button, menu);
  return button;
}

document.addEventListener("pointerdown", function (e) {
  if (e.target.closest && e.target.closest(".add-item-menu, .add-child-btn")) return;
  for (const menu of document.querySelectorAll(".add-item-menu")) {
    menu.hidden = true;
    const owner = menu.parentElement.querySelector(".add-child-btn");
    if (owner) owner.setAttribute("aria-expanded", "false");
  }
});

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
  return topic.textEl.innerText.trim() || "Untitled topic";
}

const TOPIC_SHAPES = ["rounded", "pill", "rectangle", "ellipse"];
const COLOUR_PALETTES = {
  Bold: ["#4f5fd1", "#e0556b", "#2fa37a", "#e8a33d", "#8a5fd1", "#2f9fd1"],
  Pastel: ["#a5b4fc", "#fda4af", "#86efac", "#fde68a", "#d8b4fe", "#7dd3fc"],
  Earth: ["#8c6a4f", "#c08a4a", "#6b8f5e", "#b5533c", "#7a8b99", "#d9c7a0"],
  Ocean: ["#0b3c5d", "#1d6fa5", "#2a9d8f", "#6cc3d5", "#9ad1d4", "#e0f2f1"],
  Sunset: ["#c2410c", "#e8613a", "#f59e0b", "#db2777", "#7c3aed", "#fbbf24"],
  Mono: ["#1e293b", "#334155", "#475569", "#64748b", "#94a3b8", "#cbd5e1"]
};
let currentPaletteName = "Bold";
let colourPopover = null;

function applyTopicShape(topic) {
  for (const s of TOPIC_SHAPES) topic.el.classList.remove("shape-" + s);
  topic.el.classList.add("shape-" + topic.shape);
}

function closeColourPopover() {
  if (colourPopover) colourPopover.remove();
  colourPopover = null;
}

// clicking anywhere outside the popup closes it
document.addEventListener("pointerdown", function (e) {
  if (!colourPopover) return;
  if (colourPopover.contains(e.target) || e.target.closest(".mm-colour-btn")) return;
  closeColourPopover();
}, true);

// themes: every top-level topic gets the next theme colour, branches get lighter versions
function applyTheme(colours) {
  pushHistory();
  const done = new Map();
  let rootIndex = 0;
  function colourOf(t, guard) {
    if (done.has(t)) return done.get(t);
    let c;
    if (!t.parent || guard > 50) c = colours[rootIndex++ % colours.length];
    else c = lighten(colourOf(t.parent, guard + 1), 0.3);
    done.set(t, c);
    return c;
  }
  for (const t of topics) {
    t.color = colourOf(t, 0);
    applyTopicColor(t);
  }
  function topicFor(ref) {
    if (!ref) return null;
    if (ref.kind === "topic") {
      return topics.find(function (topic) { return topic.id === ref.id; }) || null;
    }
    if (ref.kind === "card") {
      const card = cards.find(function (item) { return item.id === ref.id; });
      return card ? card.topic : null;
    }
    if (ref.kind === "note") {
      const note = textNotes.find(function (item) { return item.id === ref.id; });
      return note ? note.topic : null;
    }
    return null;
  }
  connections.forEach(function (connection, index) {
    const topic = topicFor(connection.to) || topicFor(connection.from);
    connection.lineColor = topic ? topic.color : colours[index % colours.length];
  });
  updateLines();
  scheduleSave();
}

function openColourPopover(topic) {
  const wasOpen = colourPopover && colourPopover.dataset.topicId === String(topic.id);
  closeColourPopover();
  if (wasOpen) return;

  const pop = document.createElement("div");
  pop.className = "colour-popover";
  pop.dataset.topicId = String(topic.id);
  pop.addEventListener("pointerdown", function (e) { e.stopPropagation(); });

  const title1 = document.createElement("div");
  title1.className = "colour-popover-title";
  title1.textContent = "Topic shape";

  const shapeSelect = document.createElement("select");
  shapeSelect.title = "Topic shape";
  shapeSelect.setAttribute("aria-label", "Topic shape");
  for (const shape of TOPIC_SHAPES) {
    shapeSelect.add(new Option(shape.charAt(0).toUpperCase() + shape.slice(1), shape));
  }
  shapeSelect.value = topic.shape;
  shapeSelect.addEventListener("change", function () {
    pushHistory();
    topic.shape = shapeSelect.value;
    applyTopicShape(topic);
    scheduleSave();
  });

  const title2 = document.createElement("div");
  title2.className = "colour-popover-title";
  title2.textContent = "Topic colour";

  const paletteSelect = document.createElement("select");
  paletteSelect.title = "Colour palette";
  for (const name in COLOUR_PALETTES) paletteSelect.add(new Option(name, name));
  paletteSelect.value = currentPaletteName;

  const swatches = document.createElement("div");
  swatches.className = "mm-swatches";
  function fillSwatches() {
    swatches.innerHTML = "";
    for (const c of COLOUR_PALETTES[currentPaletteName]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "mm-swatch";
      b.style.background = c;
      b.title = c;
      b.addEventListener("click", function () {
        pushHistory();
        topic.color = c;
        applyTopicColor(topic);
        scheduleSave();
      });
      swatches.appendChild(b);
    }
  }
  paletteSelect.addEventListener("change", function () {
    currentPaletteName = paletteSelect.value;
    fillSwatches();
  });
  fillSwatches();

  const title3 = document.createElement("div");
  title3.className = "colour-popover-title";
  title3.textContent = "Recolour whole map";

  const themes = document.createElement("div");
  themes.className = "mm-themes";
  for (const name in COLOUR_PALETTES) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "mm-theme";
    b.title = "Recolour the whole map with " + name;
    const strip = document.createElement("span");
    strip.className = "mm-theme-strip";
    for (const c of COLOUR_PALETTES[name].slice(0, 4)) {
      const s = document.createElement("span");
      s.style.background = c;
      strip.appendChild(s);
    }
    b.append(strip, name);
    b.addEventListener("click", function () { applyTheme(COLOUR_PALETTES[name]); });
    themes.appendChild(b);
  }

  pop.append(title1, shapeSelect, title2, paletteSelect, swatches, title3, themes);
  pop.style.left = topic.el.offsetLeft + "px";
  pop.style.top = topic.el.offsetTop + topic.el.offsetHeight + 8 + "px";
  world.appendChild(pop);
  colourPopover = pop;
}

// pass a parent to branch off it, or null for a top-level topic.
// "saved" is only used when rebuilding a saved board.
function createTopic(parent, saved) {
  if (!saved) pushHistory();
  const topic = {
    id: saved ? saved.id : nextTopicId++,
    color: saved ? saved.color
      : parent ? lighten(parent.color, 0.3)
      : palette[rootCount++ % palette.length],
    shape: saved && TOPIC_SHAPES.indexOf(saved.shape) >= 0 ? saved.shape : "rounded",
    parent: saved ? null : (parent || null),
    fmt: saved ? saved.fmt : copyFmt(TOPIC_DEFAULT),
    info: saved ? saved.info : cleanTopicInfo({})
  };

  const el = document.createElement("div");
  el.className = "card topic";

  const text = document.createElement("div");
  text.className = "topic-text";
  text.contentEditable = "true";
  text.dataset.placeholder = "Type a topic...";
  if (saved) {
    if (saved.html) text.innerHTML = saved.html;
    else if (saved.text) text.innerText = saved.text;
  }
  setupTextBox(text, topic.fmt, "topic", false);
  text.addEventListener("input", function () {
    if (text.textContent.trim() === "") text.innerHTML = "";
    refreshDropdowns();
    updateLines();
    if (typeof refreshTopicInfoTitle === "function") refreshTopicInfoTitle(topic);
    scheduleSave();
  });

  // Mind-map styling controls are grouped in one topic dropdown.
  const mmTools = document.createElement("div");
  mmTools.className = "mm-tools";

  const colourBtn = document.createElement("button");
  colourBtn.type = "button";
  colourBtn.className = "mm-colour-btn";
  colourBtn.textContent = "Style box ▾";
  colourBtn.title = "Change topic shape and colour";
  colourBtn.setAttribute("aria-haspopup", "true");
  colourBtn.setAttribute("aria-label", "Style box");
  colourBtn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
  colourBtn.addEventListener("click", function () { openColourPopover(topic); });
  mmTools.appendChild(colourBtn);

  const parentSelect = document.createElement("select");
  parentSelect.className = "link-select";
  parentSelect.addEventListener("change", function () {
    const id = Number(parentSelect.value);
    topic.parent = topics.find(function (t) { return t.id === id; }) || null;
    updateLines();
    scheduleSave();
  });

  const handle = makeResizeHandle();

  const focusBtn = document.createElement("button");
  focusBtn.type = "button";
  focusBtn.className = "focus-topic-btn";
  focusBtn.textContent = "⌕";
  focusBtn.title = "Magnify this topic and directly connected items";
  focusBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    focusTopic(topic);
  });

  const infoBtn = document.createElement("button");
  infoBtn.type = "button";
  infoBtn.className = "topic-info-btn";
  infoBtn.textContent = "i";
  infoBtn.title = "Open topic information";
  infoBtn.setAttribute("aria-label", "Open topic information");
  infoBtn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
  infoBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    openTopicInfo(topic);
  });

  el.append(text, mmTools, parentSelect, handle, focusBtn, infoBtn,
    makeDeleteButton(function () { deleteTopic(topic); }));
  makeAddMenuButton(el, { kind: "topic", id: topic.id });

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

  topics.push(topic);
  topicCount++;
  if (!saved && topic.parent) {
    addConnection({ kind: "topic", id: topic.parent.id }, { kind: "topic", id: topic.id });
  }

  world.appendChild(el);
  makeConnectorDot(el);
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
  applyTopicShape(topic);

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

function deleteTopic(topic, skipHistory) {
  if (!topic) return;
  if (!skipHistory) pushHistory();
  if (typeof removeTopicInfoAssets === "function") removeTopicInfoAssets(topic.id);
  if (typeof closeTopicInfo === "function") closeTopicInfo(topic.id);
  for (let i = connections.length - 1; i >= 0; i--) {
    if ((connections[i].from.kind === "topic" && connections[i].from.id === topic.id) ||
        (connections[i].to.kind === "topic" && connections[i].to.id === topic.id)) connections.splice(i, 1);
  }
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
  topics.splice(topics.indexOf(topic), 1);
  selectedItems.delete(topic.el);
  if (activeEl && !activeEl.isConnected) setActive(null);
  syncToolbar();
  refreshDropdowns();
  updateLines();
  scheduleSave();
  updateSizeLabel();
}

function renderImagePins(card) {
  card.pinLayer.replaceChildren();
  for (const [index, pin] of card.pins.entries()) {
    const marker = document.createElement("button");
    marker.type = "button";
    marker.className = "image-pin";
    marker.style.left = pin.x * 100 + "%";
    marker.style.top = pin.y * 100 + "%";
    marker.title = "Edit label: " + pin.label;
    marker.setAttribute("aria-label", "Image label " + pin.label);

    const dot = document.createElement("span");
    dot.className = "image-pin-dot";
    dot.textContent = String(index + 1);
    const label = document.createElement("span");
    label.className = "image-pin-label";
    label.textContent = pin.label;
    if (pin.x <= 0.5) {
      marker.classList.add("pin-label-left");
    }
    marker.append(dot, label);
    marker.addEventListener("click", function (e) {
      e.stopPropagation();
      const value = prompt("Edit label. Leave blank to remove this pin:", pin.label);
      if (value === null) return;
      pushHistory();
      if (value.trim()) {
        pin.label = value.trim().slice(0, 120);
      } else {
        card.pins.splice(index, 1);
      }
      renderImagePins(card);
      scheduleSave();
    });
    card.pinLayer.appendChild(marker);
  }
}

// "saved" is only used when rebuilding a saved board
function createCard(dataUrl, saved, options) {
  if (!saved) pushHistory();
  const id = saved ? saved.id : nextCardId++;
  const drawingOnly = saved ? saved.drawingOnly : !!(options && options.drawingOnly);

  const el = document.createElement("div");
  el.className = "card image-card pos-bottom";
  if (drawingOnly) el.classList.add("drawing-only");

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
  replaceBtn.title = drawingOnly
    ? "Swap this drawing for a different picture."
    : "Swap this picture for a different one. Your notes stay.";

  const select = document.createElement("select");
  select.title = "Which topic this image belongs to";

  const posSelect = document.createElement("select");
  posSelect.className = "notes-position-select";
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
  const pinAddBtn = document.createElement("button");
  pinAddBtn.type = "button";
  pinAddBtn.className = "pin-add-btn";
  pinAddBtn.textContent = "Add label";
  pinAddBtn.title = "Add a labelled point to this image";
  if (!drawingOnly) controls.append(select, posSelect, pinAddBtn);

  const imageArea = document.createElement("div");
  imageArea.className = "image-area";
  const pinLayer = document.createElement("div");
  pinLayer.className = "image-pin-layer";

  const main = document.createElement("div");
  main.className = "main";
  imageArea.append(img, replaceBtn, pinLayer);
  main.append(imageArea, controls);

  const notesContainer = document.createElement("div");
  notesContainer.className = "image-notes";

  const heading = document.createElement("div");
  heading.className = "note-heading image-note-heading";
  heading.contentEditable = "true";
  heading.dataset.placeholder = "Heading (optional)";
  if (saved && !drawingOnly) {
    if (saved.headingHtml) heading.innerHTML = saved.headingHtml;
    else if (saved.heading) heading.textContent = saved.heading;
  }

  const notes = document.createElement("div");
  notes.className = "notes";
  notes.contentEditable = "true";
  notes.dataset.placeholder = "Click to add notes...";
  if (saved && !drawingOnly) {
    if (saved.notesHtml) notes.innerHTML = saved.notesHtml;
    else if (saved.notes) notes.textContent = saved.notes;
  }
  for (const oldSlider of notes.querySelectorAll(".notes-size-slider")) oldSlider.remove();
  notes.classList.toggle("notes-empty", !notes.textContent.trim());

  const headingFmt = saved ? saved.headingFmt : copyFmt(HEADING_DEFAULT);
  setupTextBox(heading, headingFmt, "heading", true);
  heading.addEventListener("input", function () {
    if (heading.textContent.trim() === "") heading.innerHTML = "";
    updateLines();
    scheduleSave();
  });
  heading.addEventListener("keydown", function (e) {
    if (e.key === "Enter") {
      e.preventDefault();
      notes.focus({ preventScroll: true });
    }
  });

  const notesSizeSlider = document.createElement("input");
  notesSizeSlider.type = "range";
  notesSizeSlider.className = "notes-size-slider";
  notesSizeSlider.title = "Resize notes section";
  notesSizeSlider.setAttribute("aria-label", "Notes section size");
  notesSizeSlider.setAttribute("contenteditable", "false");
  notes.addEventListener("input", function () {
    const empty = !notes.textContent.trim();
    notes.classList.toggle("notes-empty", empty);
    if (empty) notes.innerHTML = "";
    updateLines();
    scheduleSave();
  });
  notesContainer.append(heading, notes, notesSizeSlider);

  const handle = makeResizeHandle();

  const card = {
    id: id,
    el: el,
    img: img,
    select: select,
    posSelect: posSelect,
    headingEl: heading,
    headingFmt: headingFmt,
    notesEl: notes,
    notesContainerEl: notesContainer,
    notesPos: "bottom",
    dataUrl: dataUrl,
    fmt: saved ? saved.fmt : copyFmt(NOTES_DEFAULT),
    notesSize: saved ? saved.notesSize : { stacked: null, side: null },
    notesSizeSlider: notesSizeSlider,
    drawingOnly: drawingOnly,
    pins: !drawingOnly && saved && Array.isArray(saved.pins) ? saved.pins : [],
    pinLayer: pinLayer,
    pendingPinLabel: null,
    topic: null
  };

  setupTextBox(notes, card.fmt, "notes", false);
  notesSizeSlider.addEventListener("pointerdown", pushHistory);
  notesSizeSlider.addEventListener("keydown", function (e) {
    if (!e.repeat && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
      pushHistory();
    }
  });
  notesSizeSlider.addEventListener("input", function (e) {
    e.stopPropagation();
    setNotesSize(card, Number(notesSizeSlider.value));
  });

  replaceBtn.addEventListener("click", function () {
    replaceTarget = card;
    replaceInput.click();
  });

  select.addEventListener("change", function () {
    const topicId = Number(select.value);
    card.topic = topics.find(function (t) { return t.id === topicId; }) || null;
    updateLines();
    scheduleSave();
  });

  posSelect.addEventListener("change", function () {
    setNotesPosition(card, posSelect.value, true);
  });

  pinAddBtn.addEventListener("click", function () {
    if (card.pendingPinLabel) {
      card.pendingPinLabel = null;
      imageArea.classList.remove("pin-placement-mode");
      pinAddBtn.classList.remove("on");
      pinAddBtn.textContent = "Add label";
      return;
    }
    const label = prompt("Label for this point:");
    if (label === null || !label.trim()) return;
    card.pendingPinLabel = label.trim().slice(0, 120);
    imageArea.classList.add("pin-placement-mode");
    pinAddBtn.classList.add("on");
    pinAddBtn.textContent = "Click image…";
  });

  imageArea.addEventListener("pointerdown", function (e) {
    if (!card.pendingPinLabel || (e.target.closest && e.target.closest("button"))) return;
    const rect = img.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    e.preventDefault();
    e.stopPropagation();
    pushHistory();
    card.pins.push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      label: card.pendingPinLabel,
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
    });
    card.pendingPinLabel = null;
    imageArea.classList.remove("pin-placement-mode");
    pinAddBtn.classList.remove("on");
    pinAddBtn.textContent = "Add label";
    renderImagePins(card);
    scheduleSave();
  });

  const focusBtn = document.createElement("button");
  focusBtn.type = "button";
  focusBtn.className = "focus-topic-btn";
  focusBtn.textContent = "⌕";
  focusBtn.title = "Magnify this image and directly connected items";
  focusBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    focusItem(el);
  });

  imageArea.appendChild(focusBtn);
  renderImagePins(card);
  el.append(main, notesContainer, handle, makeDeleteButton(function () { deleteCard(card); }));
  makeAddMenuButton(el, { kind: "card", id: card.id });
  world.appendChild(el);
  makeConnectorDot(el);
  makeDraggable(el);
  makeResizable(el, handle, 120, 900);
  sizeWatcher.observe(el);
  cards.push(card);

  if (saved) {
    const notesPos = drawingOnly ? "bottom" : saved.notesPos;
    setNotesPosition(card, notesPos, false);
    posSelect.value = notesPos;
  } else {
    syncNotesSizeControl(card);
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

function syncNotesSizeControl(card) {
  const isSide = card.notesPos === "left" || card.notesPos === "right";
  const dimension = isSide ? "side" : "stacked";
  const min = isSide ? 20 : 60;
  const max = isSide ? 70 : 600;
  const slider = card.notesSizeSlider;

  card.notesEl.style.minHeight = "";
  card.notesEl.style.overflowY = "";
  if (card.notesSize[dimension] == null) {
    card.notesContainerEl.style.flex = "";
    card.notesContainerEl.style.height = "";
    card.notesContainerEl.style.overflowY = "";
  }
  const current = isSide
    ? Math.round(card.notesContainerEl.offsetWidth / Math.max(1, card.el.clientWidth) * 100)
    : card.notesContainerEl.offsetHeight;
  const value = clamp(card.notesSize[dimension] == null ? current : card.notesSize[dimension], min, max);
  slider.min = String(min);
  slider.max = String(max);
  slider.value = String(value);
  slider.classList.toggle("vertical", isSide);
  slider.setAttribute("aria-valuetext", isSide ? value + "% of image width" : value + " pixels high");

  if (card.notesSize[dimension] != null) {
    if (isSide) {
      card.notesContainerEl.style.flex = "0 0 " + value + "%";
      card.notesContainerEl.style.height = "";
      card.notesContainerEl.style.overflowY = "";
    } else {
      card.notesContainerEl.style.flex = "0 0 auto";
      card.notesContainerEl.style.height = value + "px";
      card.notesContainerEl.style.overflowY = "visible";
      card.notesEl.style.minHeight = "0";
      card.notesEl.style.overflowY = "auto";
    }
  }
}

function setNotesSize(card, value) {
  const isSide = card.notesPos === "left" || card.notesPos === "right";
  const dimension = isSide ? "side" : "stacked";
  card.notesSize[dimension] = value;
  syncNotesSizeControl(card);
  updateLines();
  scheduleSave();
}

function setNotesPosition(card, pos, adjustWidth) {
  if (adjustWidth) pushHistory();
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
  syncNotesSizeControl(card);
  updateLines();
  scheduleSave();
}

function deleteCard(card, skipHistory) {
  if (!card) return;
  if (!skipHistory) pushHistory();
  forgetPendingBoardLink("card", card.id);
  for (let i = connections.length - 1; i >= 0; i--) {
    if ((connections[i].from.kind === "card" && connections[i].from.id === card.id) ||
        (connections[i].to.kind === "card" && connections[i].to.id === card.id)) connections.splice(i, 1);
  }
  sizeWatcher.unobserve(card.el);
  card.el.remove();
  cards.splice(cards.indexOf(card), 1);
  selectedItems.delete(card.el);
  if (activeEl && !activeEl.isConnected) setActive(null);
  syncToolbar();
  if (canSave) {
    store.deleteImage(projectId, card.id).catch(function (err) { console.error(err); });
  }
  scheduleSave();
  updateSizeLabel();
}

// a free-standing note: an optional heading, a body, and an optional link to a topic.
// "saved" is only used when rebuilding a saved board.
function createTextNote(saved, connectedFrom) {
  if (!saved) pushHistory();
  const note = {
    id: saved ? saved.id : nextNoteId++,
    headingFmt: saved ? saved.headingFmt : copyFmt(HEADING_DEFAULT),
    bodyFmt: saved ? saved.bodyFmt : copyFmt(NOTES_DEFAULT),
    topic: saved ? null
      : connectedFrom
        ? connectedFrom.kind === "topic" ? topics.find(function (topic) { return topic.id === connectedFrom.id; }) || null : null
        : null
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
  if (saved) {
    if (saved.headingHtml) heading.innerHTML = saved.headingHtml;
    else if (saved.heading) heading.textContent = saved.heading;
  }

  const body = document.createElement("div");
  body.className = "notes note-body";
  body.contentEditable = "true";
  body.dataset.placeholder = "Write your notes...";
  if (saved) {
    if (saved.bodyHtml) body.innerHTML = saved.bodyHtml;
    else if (saved.body) body.textContent = saved.body;
  }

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

  el.append(grip, heading, body, controls, handle,
    makeDeleteButton(function () { deleteTextNote(note); }));
  makeAddMenuButton(el, { kind: "note", id: note.id });
  world.appendChild(el);
  makeConnectorDot(el);
  makeDraggable(el);
  makeResizable(el, handle, 140, 700);
  sizeWatcher.observe(el);
  textNotes.push(note);
  if (!saved && note.topic) {
    addConnection({ kind: "topic", id: note.topic.id }, { kind: "note", id: note.id });
  }
  if (!saved && connectedFrom && connectedFrom.kind !== "topic") {
    addConnection(connectedFrom, { kind: "note", id: note.id });
  }

  if (!saved) {
    refreshDropdowns();
    updateLines();
    heading.focus({ preventScroll: true });
    scheduleSave();
    updateSizeLabel();
  }
  return note;
}

function deleteTextNote(note, skipHistory) {
  if (!note) return;
  if (!skipHistory) pushHistory();
  forgetPendingBoardLink("note", note.id);
  for (let i = connections.length - 1; i >= 0; i--) {
    if ((connections[i].from.kind === "note" && connections[i].from.id === note.id) ||
        (connections[i].to.kind === "note" && connections[i].to.id === note.id)) connections.splice(i, 1);
  }
  sizeWatcher.unobserve(note.el);
  note.el.remove();
  textNotes.splice(textNotes.indexOf(note), 1);
  selectedItems.delete(note.el);
  if (activeEl && !activeEl.isConnected) setActive(null);
  syncToolbar();
  scheduleSave();
  updateSizeLabel();
}

// fills a "which topic" dropdown and selects the current topic
