// The free storage amount is a placeholder for now. Nothing enforces it yet.
const FREE_LIMIT_BYTES = 50 * 1024 * 1024;
const DEFAULT_NAME = "Untitled project";
const ICONS = ["🧠", "🌱", "📚"];

const grid = document.getElementById("projectGrid");
const searchInput = document.getElementById("searchInput");
const newProjectBtn = document.getElementById("newProjectBtn");
const emptyState = document.getElementById("emptyState");
const emptyText = document.getElementById("emptyText");
const emptyCreateBtn = document.getElementById("emptyCreateBtn");
const storageText = document.getElementById("storageText");
const storageFill = document.getElementById("storageFill");

let store = null;
let projects = [];
let loadFailed = false;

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
  kind.textContent = "Mind map";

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
    return (p.name || DEFAULT_NAME).toLowerCase().includes(query); // searches names only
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
    emptyText.textContent = "No projects match your search.";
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
}

// ---------- actions ----------

async function createProject() {
  if (!store) {
    alert("Saving isn't available in this browser, so projects can't be created here.");
    return;
  }
  newProjectBtn.disabled = true;
  emptyCreateBtn.disabled = true;
  try {
    const project = await store.createProject();
    window.location.href = "editor.html?project=" + encodeURIComponent(project.id);
  } catch (err) {
    console.error(err);
    alert("Sorry, I couldn't create a project. Please try again.");
    newProjectBtn.disabled = false;
    emptyCreateBtn.disabled = false;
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

newProjectBtn.addEventListener("click", createProject);
emptyCreateBtn.addEventListener("click", createProject);
searchInput.addEventListener("input", render);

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
    newProjectBtn.disabled = false;
    emptyCreateBtn.disabled = false;
    loadProjects();
  }
});

// ---------- start up ----------

async function init() {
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