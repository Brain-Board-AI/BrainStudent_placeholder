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
  ctx.fillStyle = backgroundStyle === "blank" ? backgroundColor : "#ffffff";
  ctx.fillRect(0, 0, THUMB_W, THUMB_H);
  if (backgroundStyle === "dots") {
    ctx.fillStyle = backgroundColor;
    for (let x = 12; x < THUMB_W; x += 24) {
      for (let y = 12; y < THUMB_H; y += 24) {
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (backgroundStyle === "grid") {
    ctx.strokeStyle = backgroundColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < THUMB_W; x += 24) { ctx.moveTo(x, 0); ctx.lineTo(x, THUMB_H); }
    for (let y = 0; y < THUMB_H; y += 24) { ctx.moveTo(0, y); ctx.lineTo(THUMB_W, y); }
    ctx.stroke();
  }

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

