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