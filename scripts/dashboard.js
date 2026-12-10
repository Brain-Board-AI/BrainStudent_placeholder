// The free storage amount is a placeholder for now. Nothing enforces it yet.
const FREE_LIMIT_BYTES = 50 * 1024 * 1024;
const DEFAULT_NAME = "Untitled project";
const ICONS = ["🧠", "🌱", "📚"];

// The project types shown in the "Create a new project" pop-up.
// To rename a type or change its description, edit it here. The key (mindmap, study...) is what gets saved.
const KINDS = {
  mindmap: { label: "Mind map",     icon: "🧠", desc: "Branch a topic into connected ideas." },
  study:   { label: "Study board",  icon: "📚", desc: "Pull diagrams, notes and key terms together to revise." },
  plan:    { label: "Project plan", icon: "🗓️", desc: "Lay out tasks, steps and deadlines for an assignment." },
  blank:   { label: "Blank canvas", icon: "📄", desc: "Start from nothing and build it your way." }
};
const DEFAULT_KIND = "mindmap"; // projects made before types existed count as mind maps

// Slides that aren't the user's own boards, such as example boards. Add them here later.
// Each one looks like:
// { badge: "Example", title: "Cell division", caption: "A worked example", image: "images/examples/cells.jpg", href: "editor.html?example=cells", openText: "Open example" }
const EXAMPLE_SLIDES = [];

const SLIDE_INTERVAL_MS = 5000;
const MAX_BOARD_SLIDES = 8;

const grid = document.getElementById("projectGrid");
const searchInput = document.getElementById("searchInput");
const searchResults = document.getElementById("searchResults");
const newProjectBtn = document.getElementById("newProjectBtn");
const emptyState = document.getElementById("emptyState");
const emptyText = document.getElementById("emptyText");
const emptyCreateBtn = document.getElementById("emptyCreateBtn");
const storageText = document.getElementById("storageText");
const storageFill = document.getElementById("storageFill");

const modal = document.getElementById("newProjectModal");
const modalClose = document.getElementById("modalClose");
const kindGrid = document.getElementById("kindGrid");

const slideshowEl = document.getElementById("slideshow");
const slideEl = document.getElementById("slide");
const slideEmpty = document.getElementById("slideEmpty");
const slideBadge = document.getElementById("slideBadge");
const slideTitle = document.getElementById("slideTitle");
const slideCaption = document.getElementById("slideCaption");
const slideOpen = document.getElementById("slideOpen");
const slideImageLink = document.getElementById("slideImageLink");
const slideImage = document.getElementById("slideImage");
const slideDots = document.getElementById("slideDots");
const slidePrev = document.getElementById("slidePrev");
const slideNext = document.getElementById("slideNext");
const slidePause = document.getElementById("slidePause");

let store = null;
let projects = [];
let loadFailed = false;
let contentSearchTimer = null;
let contentSearchRequest = 0;

let slides = [];
let slideIndex = 0;
let slideTimer = null;
let slidesPaused = false;      // the user pressed Pause
let slideHoverPaused = false;  // the mouse or keyboard focus is on the slideshow
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let lastFocused = null;

// ---------- helpers ----------

function formatBytes(n) {
  if (!n) return "0 KB";
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
}

function formatWhen(ts) {
  const diff = Date.now() - ts;
  if (!(diff >= 60000)) return "Just now";
  if (diff < 3600000) return Math.floor(diff / 60000) + " min ago";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return "Today";
  if (ts >= startOfToday - 86400000) return "Yesterday";
  return new Date(ts).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

// gives each project the same colour and icon every time, based on its id
function styleFor(id) {
  let sum = 0;
  for (let i = 0; i < id.length; i++) sum += id.charCodeAt(i);
  return sum % 3;
}

// only accept a preview picture if it really is a JPEG data URL made by the editor
function isValidThumb(value) {
  return typeof value === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value);
}

// turns whatever is saved on a project into one of the known types
function kindOf(value) {
  return Object.prototype.hasOwnProperty.call(KINDS, value) ? value : DEFAULT_KIND;
}

// ---------- drawing the page ----------

function renderStorage() {
  let total = 0;
  for (const project of projects) total += project.bytes || 0;

  storageText.textContent = formatBytes(total) + " / " + formatBytes(FREE_LIMIT_BYTES);
  const percent = Math.min(100, (total / FREE_LIMIT_BYTES) * 100);
  storageFill.style.width = (total > 0 ? Math.max(2, percent) : 0) + "%";
  storageFill.classList.toggle("near-full", percent >= 80);
}

function buildCard(project) {
  const style = styleFor(project.id);

  const card = document.createElement("article");
  card.className = "project-card";
  card.dataset.id = project.id;

  // the whole card is a real link, so it works with the keyboard and "open in new tab"
  const link = document.createElement("a");
  link.className = "project-link";
  link.href = "editor.html?project=" + encodeURIComponent(project.id);

  const preview = document.createElement("div");
  preview.className = "project-preview preview-" + style;

  if (isValidThumb(project.thumb)) {
    // a picture of the actual board. These styles can move into dashboard.css when the design settles.
    preview.style.display = "block";
    preview.style.background = "#f7f7fb";
    const picture = document.createElement("img");
    picture.src = project.thumb;
    picture.alt = "";
    picture.style.cssText = "display:block;width:100%;height:100%;object-fit:contain;";
    preview.appendChild(picture);
  } else {
    // no picture yet (empty board, or not opened since previews were added), so show the icon
    const icon = document.createElement("span");
    icon.className = "preview-icon";
    icon.textContent = ICONS[style];
    preview.appendChild(icon);
  }

  const details = document.createElement("div");
  details.className = "project-details";

  const title = document.createElement("h3");
  title.textContent = project.name || DEFAULT_NAME; // textContent, so a name can never run as code

  const kind = document.createElement("p");
  kind.textContent = KINDS[kindOf(project.kind)].label;

  const footer = document.createElement("div");
  footer.className = "project-footer";

  const tag = document.createElement("span");
  tag.className = "project-tag";
  tag.textContent = project.bytes ? formatBytes(project.bytes) : "Empty";

  const date = document.createElement("span");
  date.className = "project-date";
  date.textContent = formatWhen(project.updated);

  footer.append(tag, date);
  details.append(title, kind, footer);
  link.append(preview, details);

  const actions = document.createElement("div");
  actions.className = "card-actions";

  const renameBtn = document.createElement("button");
  renameBtn.className = "action-btn";
  renameBtn.dataset.action = "rename";
  renameBtn.textContent = "Rename";

  const deleteBtn = document.createElement("button");
  deleteBtn.className = "action-btn danger";
  deleteBtn.dataset.action = "delete";
  deleteBtn.textContent = "Delete";

  actions.append(renameBtn, deleteBtn);
  card.append(link, actions);
  return card;
}

function render() {
  const query = searchInput.value.trim().toLowerCase();
  const shown = projects.filter(function (p) {
    return (p.name || DEFAULT_NAME).toLowerCase().includes(query); // project-name matches remain in the card grid
  });

  grid.replaceChildren();
  for (const project of shown) {
    grid.appendChild(buildCard(project));
  }

  if (loadFailed) {
    emptyText.textContent = "Saving isn't available in this browser, so projects can't be listed here.";
    emptyCreateBtn.style.display = "none";
    emptyState.style.display = "block";
  } else if (projects.length === 0) {
    emptyText.textContent = "You don't have any projects yet.";
    emptyCreateBtn.style.display = "";
    emptyState.style.display = "block";
  } else if (shown.length === 0) {
    emptyText.textContent = "No project names match your search. Check the board-content results above.";
    emptyCreateBtn.style.display = "none";
    emptyState.style.display = "block";
  } else {
    emptyState.style.display = "none";
  }

  renderStorage();
}

async function loadProjects() {
  if (store) {
    try {
      projects = await store.listProjects();
      loadFailed = false;
    } catch (err) {
      console.error(err);
      projects = [];
      loadFailed = true;
    }
  } else {
    projects = [];
    loadFailed = true;
  }
  render();
  renderSlideshow();
  scheduleContentSearch();
}

function getContentFields(layout) {
  const fields = [];
  for (const topic of Array.isArray(layout.topics) ? layout.topics : []) {
    if (topic && typeof topic.text === "string" && topic.text.trim()) {
      fields.push({ kind: "topic", id: topic.id, label: "Topic", text: topic.text });
    }
  }
  for (const card of Array.isArray(layout.cards) ? layout.cards : []) {
    if (!card) continue;
    if (typeof card.heading === "string" && card.heading.trim()) {
      fields.push({ kind: "card", id: card.id, label: "Image note heading", text: card.heading });
    }
    if (typeof card.notes === "string" && card.notes.trim()) {
      fields.push({ kind: "card", id: card.id, label: "Image notes", text: card.notes });
    }
    for (const pin of Array.isArray(card.pins) ? card.pins : []) {
      if (pin && typeof pin.label === "string" && pin.label.trim()) {
        fields.push({ kind: "card", id: card.id, label: "Image label", text: pin.label });
      }
    }
  }
  for (const note of Array.isArray(layout.textNotes) ? layout.textNotes : []) {
    if (!note) continue;
    if (typeof note.heading === "string" && note.heading.trim()) {
      fields.push({ kind: "note", id: note.id, label: "Note heading", text: note.heading });
    }
    if (typeof note.body === "string" && note.body.trim()) {
      fields.push({ kind: "note", id: note.id, label: "Note text", text: note.body });
    }
  }
  for (const connection of Array.isArray(layout.connections) ? layout.connections : []) {
    if (!connection || !connection.from || !connection.to) continue;
    const target = connection.to;
    if (["topic", "card", "note"].indexOf(target.kind) < 0 || target.id == null) continue;
    const labels = Array.isArray(connection.labels)
      ? connection.labels
      : typeof connection.label === "string" ? [{ text: connection.label }] : [];
    for (const label of labels) {
      if (!label || typeof label.text !== "string" || !label.text.trim()) continue;
      fields.push({
        kind: target.kind,
        id: target.id,
        label: "Connection label",
        text: label.text
      });
    }
  }
  return fields;
}

function makeSearchResult(project, field) {
  const result = document.createElement("a");
  result.className = "search-result";
  result.href = "editor.html?project=" + encodeURIComponent(project.id) +
    "&findKind=" + encodeURIComponent(field.kind) +
    "&findId=" + encodeURIComponent(field.id);

  const heading = document.createElement("strong");
  heading.textContent = project.name || DEFAULT_NAME;
  const context = document.createElement("span");
  const snippet = field.text.replace(/\s+/g, " ").trim();
  context.textContent = field.label + ": " + (snippet.length > 140 ? snippet.slice(0, 137) + "…" : snippet);
  result.append(heading, context);
  return result;
}

function renderSearchResults(query, results, errors) {
  searchResults.replaceChildren();
  if (!query) return;

  const heading = document.createElement("h3");
  heading.textContent = "Matches in board content";
  searchResults.appendChild(heading);

  if (errors.length) {
    const warning = document.createElement("p");
    warning.className = "search-warning";
    warning.textContent = "Some boards couldn't be searched because their saved data could not be read. Please try again.";
    searchResults.appendChild(warning);
  }

  if (results.length === 0) {
    const empty = document.createElement("p");
    empty.className = "search-empty";
    empty.textContent = errors.length ? "No matches were found in the boards that could be searched." : "No board content matches this search.";
    searchResults.appendChild(empty);
    return;
  }

  const list = document.createElement("div");
  list.className = "search-result-list";
  for (const match of results.slice(0, 50)) {
    list.appendChild(makeSearchResult(match.project, match.field));
  }
  searchResults.appendChild(list);

  if (results.length > 50) {
    const more = document.createElement("p");
    more.className = "search-more";
    more.textContent = "Showing the first 50 matches.";
    searchResults.appendChild(more);
  }
}

function scheduleContentSearch() {
  clearTimeout(contentSearchTimer);
  const query = searchInput.value.trim();
  const request = ++contentSearchRequest;
  if (!query) {
    searchResults.replaceChildren();
    return;
  }
  contentSearchTimer = setTimeout(function () { searchBoardContent(query, request); }, 180);
}

async function searchBoardContent(query, request) {
  if (!store) {
    renderSearchResults(query, [], projects.map(function (project) { return project.id; }));
    return;
  }
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const results = [];
  const errors = [];
  await Promise.all(projects.map(async function (project) {
    try {
      const layout = await store.getLayout(project.id);
      if (!layout) return;
      const fields = getContentFields(layout);
      for (const field of fields) {
        const content = field.text.toLowerCase();
        if (terms.every(function (term) { return content.includes(term); })) {
          results.push({ project: project, field: field });
        }
      }
    } catch (err) {
      console.error("Couldn't search board content for project " + project.id, err);
      errors.push(project.id);
    }
  }));
  if (request !== contentSearchRequest) return;
  results.sort(function (a, b) {
    return (a.project.name || DEFAULT_NAME).localeCompare(b.project.name || DEFAULT_NAME);
  });
  renderSearchResults(query, results, errors);
}

// ---------- slideshow ----------

// the boards that have a preview picture (newest first), then any example slides
function getSlides() {
  const boardSlides = projects
    .filter(function (p) { return isValidThumb(p.thumb); })
    .slice(0, MAX_BOARD_SLIDES)
    .map(function (p) {
      return {
        badge: KINDS[kindOf(p.kind)].label,
        title: p.name || DEFAULT_NAME,
        caption: "Last edited: " + formatWhen(p.updated),
        image: p.thumb,
        href: "editor.html?project=" + encodeURIComponent(p.id),
        openText: "Open board"
      };
    });
  return boardSlides.concat(EXAMPLE_SLIDES);
}

function drawSlide() {
  const slide = slides[slideIndex];
  if (!slide) return;

  slideBadge.textContent = slide.badge;
  slideTitle.textContent = slide.title;
  slideCaption.textContent = slide.caption;
  slideOpen.textContent = slide.openText || "Open board";
  slideOpen.href = slide.href;
  slideImageLink.href = slide.href;
  slideImage.src = slide.image;
  slideImage.alt = "Preview of " + slide.title;
  slideEl.setAttribute("aria-label", (slideIndex + 1) + " of " + slides.length);

  Array.from(slideDots.children).forEach(function (dot, i) {
    dot.classList.toggle("active", i === slideIndex);
    if (i === slideIndex) dot.setAttribute("aria-current", "true");
    else dot.removeAttribute("aria-current");
  });
}

function goToSlide(index, byUser) {
  if (slides.length === 0) return;
  slideIndex = (index + slides.length) % slides.length;
  drawSlide();
  if (byUser) startAutoplay(); // restart the timer so the slide doesn't change right after a click
}

function stopAutoplay() {
  if (slideTimer) {
    clearInterval(slideTimer);
    slideTimer = null;
  }
}

function startAutoplay() {
  stopAutoplay();
  if (slides.length < 2 || slidesPaused || slideHoverPaused || reduceMotion.matches) return;
  slideTimer = setInterval(function () {
    goToSlide(slideIndex + 1, false);
  }, SLIDE_INTERVAL_MS);
}

function updatePauseButton() {
  // people who ask their device for less motion never get autoplay, so there's nothing to pause
  slidePause.hidden = slides.length < 2 || reduceMotion.matches;
  slidePause.textContent = slidesPaused ? "Play" : "Pause";
  slidePause.setAttribute("aria-label", slidesPaused ? "Play slideshow" : "Pause slideshow");
}

function renderSlideshow() {
  slides = getSlides();
  if (slideIndex >= slides.length) slideIndex = 0;

  const hasSlides = slides.length > 0;
  slideEl.hidden = !hasSlides;
  slideEmpty.hidden = hasSlides;
  slideshowEl.classList.toggle("has-multiple", slides.length > 1);

  slideDots.replaceChildren();
  slides.forEach(function (slide, i) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "slide-dot";
    dot.setAttribute("aria-label", "Show slide " + (i + 1) + ": " + slide.title);
    dot.addEventListener("click", function () { goToSlide(i, true); });
    slideDots.appendChild(dot);
  });

  drawSlide();
  updatePauseButton();
  startAutoplay();
}

slidePrev.addEventListener("click", function () { goToSlide(slideIndex - 1, true); });
slideNext.addEventListener("click", function () { goToSlide(slideIndex + 1, true); });

slidePause.addEventListener("click", function () {
  slidesPaused = !slidesPaused;
  updatePauseButton();
  startAutoplay();
});

// hold still while someone is looking at or using the slideshow
slideshowEl.addEventListener("mouseenter", function () { slideHoverPaused = true; stopAutoplay(); });
slideshowEl.addEventListener("mouseleave", function () { slideHoverPaused = false; startAutoplay(); });
slideshowEl.addEventListener("focusin", function () { slideHoverPaused = true; stopAutoplay(); });
slideshowEl.addEventListener("focusout", function (e) {
  if (slideshowEl.contains(e.relatedTarget)) return;
  slideHoverPaused = false;
  startAutoplay();
});

// ---------- "Create a new project" pop-up ----------

// builds the four type cards from KINDS, so there is only one list to keep up to date
function buildKindCards() {
  kindGrid.replaceChildren();
  for (const key of Object.keys(KINDS)) {
    const kind = KINDS[key];

    const button = document.createElement("button");
    button.type = "button";
    button.className = "kind-card";
    button.dataset.kind = key;

    const icon = document.createElement("span");
    icon.className = "kind-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = kind.icon;

    const name = document.createElement("span");
    name.className = "kind-name";
    name.textContent = kind.label;

    const desc = document.createElement("span");
    desc.className = "kind-desc";
    desc.textContent = kind.desc;

    button.append(icon, name, desc);
    kindGrid.appendChild(button);
  }
}

function openNewProjectModal() {
  if (!store) {
    alert("Saving isn't available in this browser, so projects can't be created here.");
    return;
  }
  lastFocused = document.activeElement;
  modal.hidden = false;
  document.body.classList.add("modal-open");
  const first = kindGrid.querySelector(".kind-card");
  if (first) first.focus();
}

function closeNewProjectModal() {
  modal.hidden = true;
  document.body.classList.remove("modal-open");
  if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
  lastFocused = null;
}

function setCreating(busy) {
  newProjectBtn.disabled = busy;
  emptyCreateBtn.disabled = busy;
  for (const button of kindGrid.querySelectorAll(".kind-card")) button.disabled = busy;
}

kindGrid.addEventListener("click", function (e) {
  const card = e.target.closest(".kind-card");
  if (!card) return;
  createProject(card.dataset.kind);
});

modalClose.addEventListener("click", closeNewProjectModal);

// clicking the dark area outside the box closes it
modal.addEventListener("click", function (e) {
  if (e.target === modal) closeNewProjectModal();
});

// Escape closes it, and Tab stays inside the box
modal.addEventListener("keydown", function (e) {
  if (e.key === "Escape") {
    closeNewProjectModal();
    return;
  }
  if (e.key !== "Tab") return;

  const focusable = Array.from(modal.querySelectorAll("button:not(:disabled)"));
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
});

// ---------- actions ----------

async function createProject(kind) {
  if (!store) {
    alert("Saving isn't available in this browser, so projects can't be created here.");
    return;
  }
  setCreating(true);
  try {
    const project = await store.createProject(null, kindOf(kind));
    window.location.href = "editor.html?project=" + encodeURIComponent(project.id);
  } catch (err) {
    console.error(err);
    alert("Sorry, I couldn't create a project. Please try again.");
    setCreating(false);
  }
}

async function renameProject(project) {
  const answer = prompt("Rename this project:", project.name || DEFAULT_NAME);
  if (answer === null) return; // cancelled
  const name = answer.trim().slice(0, 80) || DEFAULT_NAME;
  try {
    await store.renameProject(project.id, name);
  } catch (err) {
    console.error(err);
    alert("Sorry, I couldn't rename that project.");
  }
  await loadProjects();
}

async function deleteProject(project) {
  const name = project.name || DEFAULT_NAME;
  if (!confirm("Delete \"" + name + "\" and everything in it? This can't be undone.")) return;
  try {
    await store.deleteProject(project.id);
  } catch (err) {
    console.error(err);
    alert("Sorry, I couldn't delete that project.");
  }
  await loadProjects();
}

// one listener handles the Rename and Delete buttons on every card
grid.addEventListener("click", function (e) {
  const button = e.target.closest("button[data-action]");
  if (!button) return;
  const card = button.closest(".project-card");
  const project = projects.find(function (p) { return p.id === card.dataset.id; });
  if (!project) return;

  if (button.dataset.action === "rename") renameProject(project);
  if (button.dataset.action === "delete") deleteProject(project);
});

newProjectBtn.addEventListener("click", openNewProjectModal);
emptyCreateBtn.addEventListener("click", openNewProjectModal);
searchInput.addEventListener("input", function () {
  render();
  scheduleContentSearch();
});

document.getElementById("navProjects").addEventListener("click", function () {
  document.getElementById("projects").scrollIntoView({ behavior: "smooth" });
});
document.getElementById("navTemplates").addEventListener("click", function () {
  alert("Templates coming soon!");
});
document.getElementById("exploreProBtn").addEventListener("click", function () {
  alert("Subscription options coming soon!");
});

// when you come back with the browser's Back button, refresh the list
window.addEventListener("pageshow", function (e) {
  if (e.persisted && store) {
    setCreating(false);
    if (!modal.hidden) closeNewProjectModal();
    loadProjects();
  }
});

// ---------- start up ----------

async function init() {
  buildKindCards();
  try {
    await BoardStore.open();
    store = BoardStore;
  } catch (err) {
    console.error(err);
    store = null;
  }
  await loadProjects();
}

init();