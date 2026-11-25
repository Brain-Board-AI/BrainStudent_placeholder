// Study mode (recall mode). It covers the notes on your images, and optionally the names of
// sub-topics, so you can try to remember them before revealing them.
// It reads the board that editor.js builds, and never changes what is saved.
(function () {
  const studyBtn = document.getElementById("studyBtn");
  const progress = document.getElementById("studyProgress");
  const hideNamesBox = document.getElementById("hideNamesBox");

  let studyMode = false;
  let savedCanSave = false; // whether autosave was on before study mode switched it off
  let items = [];           // the boxes being quizzed right now

  function hideItem(el) {
    el.classList.add("recall-hidden");
    el.classList.remove("recall-revealed");
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", "Hidden. Press Enter to reveal.");
    el.tabIndex = 0;
  }

  function revealItem(el) {
    el.classList.remove("recall-hidden");
    el.classList.add("recall-revealed");
    el.removeAttribute("role");
    el.removeAttribute("aria-label");
  }

  function clearItems() {
    for (const el of world.querySelectorAll(".recall-item, .recall-none")) {
      el.classList.remove("recall-item", "recall-hidden", "recall-revealed", "recall-none");
      el.removeAttribute("role");
      el.removeAttribute("aria-label");
      el.removeAttribute("tabindex");
    }
    items = [];
  }

  // decides what gets covered: every note that has text, plus sub-topic names if that box is ticked
  function buildItems() {
    items = [];
    for (const card of cards) {
      const hasText = card.notesEl.textContent.trim() !== "";
      card.notesEl.classList.toggle("recall-none", !hasText); // empty notes have nothing to recall
      if (hasText) items.push(card.notesEl);
    }
    if (hideNamesBox.checked) {
      for (const topic of topics) {
        if (topic.parent && topic.textEl.textContent.trim() !== "") items.push(topic.textEl);
      }
    }
    for (const el of items) {
      el.classList.add("recall-item");
      hideItem(el);
    }
  }

  function updateProgress() {
    if (items.length === 0) {
      progress.textContent = "Nothing to hide yet. Add notes to your images first.";
      return;
    }
    const shown = items.filter(function (el) { return !el.classList.contains("recall-hidden"); }).length;
    progress.textContent = shown === items.length
      ? "All " + items.length + " revealed ✓"
      : "Revealed " + shown + " of " + items.length;
  }

  function enter() {
    if (studyMode) return;

    // save anything still waiting, so nothing is lost
    if (saveTimer && canSave) {
      clearTimeout(saveTimer);
      saveLayout();
    }

    studyMode = true;
    savedCanSave = canSave;
    canSave = false; // read-only: nothing is saved while studying

    setActive(null);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();

    document.body.classList.add("study-mode");
    for (const el of world.querySelectorAll(".topic-text, .notes")) el.contentEditable = "false";
    projectNameInput.readOnly = true;
    studyBtn.textContent = "Back to editing";

    buildItems();
    updateProgress();
  }

  function exit() {
    if (!studyMode) return;

    setActive(null);
    clearItems();
    document.body.classList.remove("study-mode");
    for (const el of world.querySelectorAll(".topic-text, .notes")) el.contentEditable = "true";
    projectNameInput.readOnly = false;
    studyBtn.textContent = "Study mode";

    studyMode = false;
    canSave = savedCanSave || canSave;
    updateLines(); // the editing controls are back, so the cards changed size
  }

  studyBtn.addEventListener("click", function () {
    if (studyMode) exit(); else enter();
  });

  // click a covered box to reveal it
  world.addEventListener("click", function (e) {
    if (!studyMode) return;
    const el = e.target.closest(".recall-hidden");
    if (el) {
      revealItem(el);
      updateProgress();
    }
  });

  // the same with the keyboard: Tab to a covered box, then Enter or Space
  world.addEventListener("keydown", function (e) {
    if (!studyMode || (e.key !== "Enter" && e.key !== " ")) return;
    const el = e.target.closest ? e.target.closest(".recall-hidden") : null;
    if (!el) return;
    e.preventDefault();
    revealItem(el);
    updateProgress();
  });

  // cards and topics can't be dragged while studying
  world.addEventListener("pointerdown", function (e) {
    if (studyMode && e.target.closest(".card")) e.stopPropagation();
  }, true);

  // Command + B and Command + I must not restyle anything while studying
  world.addEventListener("keydown", function (e) {
    if (studyMode && (e.metaKey || e.ctrlKey)) e.stopPropagation();
  }, true);

  document.getElementById("revealAllBtn").addEventListener("click", function () {
    for (const el of items) revealItem(el);
    updateProgress();
  });

  document.getElementById("hideAllBtn").addEventListener("click", function () {
    for (const el of items) hideItem(el);
    updateProgress();
  });

  // ticking or unticking "hide sub-topic names" starts the round again
  hideNamesBox.addEventListener("change", function () {
    if (!studyMode) return;
    clearItems();
    buildItems();
    updateProgress();
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && studyMode) exit();
  });
})();