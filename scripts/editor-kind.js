// Project types: the editor knows which type of project is open (mindmap, study, plan or blank)
// and sets <body data-kind="..."> so tools can be shown or hidden to suit it.
// Mind maps and project plans don't show study tools; mind maps also hide the progress map.
(function () {
  const style = document.createElement("style");
  style.textContent =
    "body[data-kind='mindmap'] #studyBtn, body[data-kind='mindmap'] #quizBtn, " +
    "body[data-kind='mindmap'] #progressMapBtn, body[data-kind='mindmap'] #progressMapPanel, " +
    "body[data-kind='mindmap'] #progressMapTip, body[data-kind='plan'] #studyBtn, " +
    "body[data-kind='plan'] #quizBtn { display: none !important; }";
  document.head.appendChild(style);

  async function showKind() {
    let kind = "study"; // projects made before types existed keep every tool
    try {
      if (projectId && BoardStore.isValidId(projectId)) {
        await BoardStore.open();
        const project = await BoardStore.getProject(projectId);
        if (project && /^[a-z]+$/.test(project.kind || "")) kind = project.kind;
      }
    } catch (err) {
      console.warn("Couldn't read the project type.", err);
    }
    document.body.dataset.kind = kind;
    if (typeof updateLines === "function") updateLines();
  }

  showKind();
})();