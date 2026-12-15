const drawingDialog = document.getElementById("drawingDialog");
const drawingCanvas = document.getElementById("drawingCanvas");
const drawingContext = drawingCanvas.getContext("2d");
const drawingPencilBtn = document.getElementById("drawingPencilBtn");
const drawingEraserBtn = document.getElementById("drawingEraserBtn");
const drawingUndoBtn = document.getElementById("drawingUndoBtn");
const drawingRedoBtn = document.getElementById("drawingRedoBtn");
const drawingSizeInput = document.getElementById("drawingSize");
const drawingSizeLabel = document.getElementById("drawingSizeLabel");

let drawingTool = "pencil";
let drawingPointer = null;
let currentDrawingStroke = null;
const drawingHistory = [];
let drawingHistoryIndex = 0;

function clearDrawingCanvas() {
  drawingContext.save();
  drawingContext.globalCompositeOperation = "source-over";
  drawingContext.fillStyle = "#ffffff";
  drawingContext.fillRect(0, 0, drawingCanvas.width, drawingCanvas.height);
  drawingContext.restore();
}

function updateDrawingHistoryButtons() {
  drawingUndoBtn.disabled = drawingHistoryIndex === 0;
  drawingRedoBtn.disabled = drawingHistoryIndex >= drawingHistory.length;
}

function applyDrawingStyle(tool, size) {
  drawingContext.lineWidth = size;
  drawingContext.lineCap = "round";
  drawingContext.lineJoin = "round";
  drawingContext.strokeStyle = tool === "eraser" ? "#ffffff" : "#1f2937";
  drawingContext.fillStyle = drawingContext.strokeStyle;
}

function renderDrawingStroke(stroke) {
  const points = stroke.points;
  if (!points.length) return;
  applyDrawingStyle(stroke.tool, stroke.size);
  drawingContext.beginPath();
  if (points.length === 1) {
    drawingContext.arc(points[0].x, points[0].y, stroke.size / 2, 0, Math.PI * 2);
    drawingContext.fill();
    return;
  }
  drawingContext.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    drawingContext.lineTo(points[i].x, points[i].y);
  }
  drawingContext.stroke();
}

function renderDrawingHistory() {
  clearDrawingCanvas();
  for (let i = 0; i < drawingHistoryIndex; i++) {
    const action = drawingHistory[i];
    if (action.type === "clear") clearDrawingCanvas();
    else renderDrawingStroke(action);
  }
  updateDrawingHistoryButtons();
}

function recordDrawingAction(action) {
  drawingHistory.splice(drawingHistoryIndex);
  drawingHistory.push(action);
  drawingHistoryIndex = drawingHistory.length;
  updateDrawingHistoryButtons();
}

function undoDrawing() {
  if (!drawingHistoryIndex) return;
  drawingHistoryIndex--;
  renderDrawingHistory();
}

function redoDrawing() {
  if (drawingHistoryIndex >= drawingHistory.length) return;
  drawingHistoryIndex++;
  renderDrawingHistory();
}

function resetDrawing() {
  drawingHistory.length = 0;
  drawingHistoryIndex = 0;
  currentDrawingStroke = null;
  drawingPointer = null;
  clearDrawingCanvas();
  updateDrawingHistoryButtons();
}

function updateDrawingCursor() {
  const rect = drawingCanvas.getBoundingClientRect();
  const scale = rect.width ? rect.width / drawingCanvas.width : 1;
  const diameter = Math.max(1, Number(drawingSizeInput.value) * scale);
  const cursorSize = diameter.toFixed(2);
  const strokeWidth = Math.min(2, Math.max(1, diameter * 0.1));
  const radius = Math.max(0, diameter / 2 - strokeWidth / 2);
  const fill = drawingTool === "pencil" ? "#1f2937" : "none";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cursorSize}" height="${cursorSize}" viewBox="0 0 ${cursorSize} ${cursorSize}">` +
    `<circle cx="${diameter / 2}" cy="${diameter / 2}" r="${radius}" fill="${fill}" fill-opacity="0.7" stroke="#111827" stroke-width="${strokeWidth}"/></svg>`;
  const hotspot = Math.floor(diameter / 2);
  drawingCanvas.style.cursor = "url(\"data:image/svg+xml," + encodeURIComponent(svg) +
    "\") " + hotspot + " " + hotspot + ", crosshair";
}

function selectDrawingTool(tool) {
  drawingTool = tool;
  const pencilSelected = tool === "pencil";
  drawingPencilBtn.classList.toggle("on", pencilSelected);
  drawingPencilBtn.setAttribute("aria-pressed", String(pencilSelected));
  drawingEraserBtn.classList.toggle("on", !pencilSelected);
  drawingEraserBtn.setAttribute("aria-pressed", String(!pencilSelected));
  updateDrawingCursor();
}

function drawingPoint(event) {
  const rect = drawingCanvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * drawingCanvas.width / rect.width,
    y: (event.clientY - rect.top) * drawingCanvas.height / rect.height
  };
}

document.getElementById("addDrawingBtn").addEventListener("click", function () {
  resetDrawing();
  drawingSizeInput.value = "4";
  drawingSizeLabel.textContent = "4 px";
  selectDrawingTool("pencil");
  drawingDialog.showModal();
  updateDrawingCursor();
});

document.getElementById("closeDrawingBtn").addEventListener("click", function () {
  drawingDialog.close();
});

drawingPencilBtn.addEventListener("click", function () {
  selectDrawingTool("pencil");
});

drawingEraserBtn.addEventListener("click", function () {
  selectDrawingTool("eraser");
});

drawingUndoBtn.addEventListener("click", undoDrawing);
drawingRedoBtn.addEventListener("click", redoDrawing);

drawingSizeInput.addEventListener("input", function () {
  drawingSizeLabel.textContent = drawingSizeInput.value + " px";
  updateDrawingCursor();
});

document.getElementById("clearDrawingBtn").addEventListener("click", function () {
  if (!drawingHistoryIndex || drawingHistory[drawingHistoryIndex - 1].type === "clear") return;
  recordDrawingAction({ type: "clear" });
  clearDrawingCanvas();
});

drawingCanvas.addEventListener("pointerdown", function (event) {
  if (event.button !== 0 || !drawingDialog.open) return;
  event.preventDefault();
  drawingPointer = event.pointerId;
  drawingCanvas.setPointerCapture(event.pointerId);
  const point = drawingPoint(event);
  currentDrawingStroke = {
    type: "stroke",
    tool: drawingTool,
    size: Number(drawingSizeInput.value),
    points: [point]
  };
  applyDrawingStyle(currentDrawingStroke.tool, currentDrawingStroke.size);
  drawingContext.beginPath();
  drawingContext.arc(point.x, point.y, drawingContext.lineWidth / 2, 0, Math.PI * 2);
  drawingContext.fill();
});

drawingCanvas.addEventListener("pointermove", function (event) {
  if (event.pointerId !== drawingPointer || !currentDrawingStroke) return;
  const points = currentDrawingStroke.points;
  const previous = points[points.length - 1];
  const point = drawingPoint(event);
  points.push(point);
  applyDrawingStyle(currentDrawingStroke.tool, currentDrawingStroke.size);
  drawingContext.beginPath();
  drawingContext.moveTo(previous.x, previous.y);
  drawingContext.lineTo(point.x, point.y);
  drawingContext.stroke();
});

function finishDrawingStroke(event) {
  if (event.pointerId !== drawingPointer) return;
  drawingPointer = null;
  if (currentDrawingStroke) recordDrawingAction(currentDrawingStroke);
  currentDrawingStroke = null;
}

drawingCanvas.addEventListener("pointerup", finishDrawingStroke);
drawingCanvas.addEventListener("pointercancel", finishDrawingStroke);

document.addEventListener("keydown", function (event) {
  if (event.key !== "Escape" || !drawingDialog.open) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  drawingDialog.close();
});

document.getElementById("finishDrawingBtn").addEventListener("click", function () {
  try {
    const dataUrl = drawingCanvas.toDataURL("image/png");
    pendingImageSource = null;
    const card = createCard(dataUrl, null, { drawingOnly: true });
    pendingBoardLinks.push({ kind: "card", id: card.id, el: card.el });
    updatePendingLinkHint();
    drawingDialog.close();
  } catch (err) {
    console.error(err);
    alert("Sorry, I couldn't add this drawing. Please try again.");
  }
});

window.addEventListener("resize", updateDrawingCursor);
new ResizeObserver(updateDrawingCursor).observe(drawingCanvas);
resetDrawing();
