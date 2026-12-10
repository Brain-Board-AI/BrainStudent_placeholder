// Starter templates.
// When a brand-new project opens for the first time, the board is filled from
// templates/<type>.json (for example templates/study.json). Those files are made with the
// editor's "Save project" button. If a template file is missing or can't be read, the board
// simply starts empty, as it did before.

async function loadStarterTemplate(kind) {
  // the type is one of mindmap, study, plan or blank, so only plain lowercase letters are allowed
  if (typeof kind !== "string" || !/^[a-z]+$/.test(kind)) return false;

  try {
    const response = await fetch("templates/" + kind + ".json", { cache: "no-cache" });
    if (!response.ok) return false;
    const data = await response.json();
    if (!data || !Array.isArray(data.topics) || !Array.isArray(data.cards) ||
        typeof data.images !== "object" || data.images === null) {
      console.warn("templates/" + kind + ".json isn't a Study Board file, so it was skipped.");
      return false;
    }
    restoreBoard(data, data.images, data.topicAssets || []);
    const filled = topics.length + cards.length + textNotes.length > 0;
    if (filled) fitAll(); // show the whole template, whatever size screen it was made on
    return filled;
  } catch (err) {
    console.warn("Couldn't load the " + kind + " template.", err);
    return false;
  }
}