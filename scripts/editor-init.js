// ---------- start up ----------

function showNotFound() {
  editorApp.style.display = "none";
  notFound.style.display = "block";
  document.title = "Project not found | Study Board";
}

const quizBtn = document.getElementById("quizBtn");
if (projectId) {
  quizBtn.href = "quiz.html?project=" + encodeURIComponent(projectId);
} else {
  quizBtn.hidden = true;
}

function navigateToSearchMatch() {
  const params = new URLSearchParams(window.location.search);
  const kind = params.get("findKind");
  const id = Number(params.get("findId"));
  if (["topic", "card", "note"].indexOf(kind) < 0 || !Number.isFinite(id)) return;
  const item = getItemElement({ kind: kind, id: id });
  if (!item) return;

  panX = board.clientWidth / 2 - (item.offsetLeft + item.offsetWidth / 2) * zoom;
  panY = board.clientHeight / 2 - (item.offsetTop + item.offsetHeight / 2) * zoom;
  applyView();
  item.classList.add("search-target");
  setTimeout(function () { item.classList.remove("search-target"); }, 4000);
}

async function init() {
  applyView();
  syncToolbar();
  let needsThumb = false;
  let hasSavedLayout = false;
  let startedFromTemplate = false;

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
        const topicAssets = await store.getTopicAssets(projectId);
        restoreBoard(layout, images, topicAssets);
        hasSavedLayout = true;
        setStatus("Loaded ✓");
      } else {
        setStatus("New project");
        // a brand-new project starts from the template for its type, if there is one
        if (await loadStarterTemplate(project.kind)) {
          startedFromTemplate = true;
          hasSavedLayout = true; // so an empty-topic template doesn't get a stray topic added
          setStatus("Started from a template");
        }
      }
      canSave = true; // only switched on once loading worked, so a failed load can't overwrite saved work
    } catch (err) {
      console.error(err);
      setStatus("Couldn't load this project, so autosave is off. Refresh to try again.");
    }
  } else {
    setStatus("Autosave isn't available here. Use Save project to keep a copy.");
  }

  if (startedFromTemplate) await persistAll(); // saves the template as this project's own board
  if (topics.length === 0 && !hasSavedLayout) createTopic(null, null);
  updateSizeLabel();
  if (needsThumb) updateThumbnail(false);
  navigateToSearchMatch();
}

init();