// Study mode (recall mode). It covers the notes on your images and free-standing notes,
// and optionally the names of sub-topics, so you can try to remember them before revealing them.
// After revealing something you mark it "Got it" or "Missed".
// It reads the board that editor.js builds, and never changes what is saved.
(function () {
  const studyBtn = document.getElementById("studyBtn");
  const progress = document.getElementById("studyProgress");
  const hideNamesBox = document.getElementById("hideNamesBox");
  const retryBtn = document.getElementById("retryBtn");

  let studyMode = false;
  let savedCanSave = false; // whether autosave was on before study mode switched it off
  let items = [];           // the boxes being quizzed right now
  const marks = new Map();  // box -> "got" or "missed" (only for this study session)
  const pills = new Map();  // box -> the floating Got it / Missed buttons beside it

  function isHidden(el) {
    return el.classList.contains("recall-hidden");
  }

  function removePill(el) {
    const pill = pills.get(el);
    if (pill) {
      pill.remove();
      pills.delete(el);
    }
  }

  // shows the current mark on the box and on its buttons
  function paintMark(el) {
    const mark = marks.get(el);
    el.classList.toggle("recall-got", mark === "got");
    el.classList.toggle("recall-missed", mark === "missed");

    const pill = pills.get(el);
    if (!pill) return;
    const gotBtn = pill.querySelector(".got");
    const missedBtn = pill.querySelector(".missed");
    gotBtn.classList.toggle("active", mark === "got");
    missedBtn.classList.toggle("active", mark === "missed");
    gotBtn.setAttribute("aria-pressed", String(mark === "got"));
    missedBtn.setAttribute("aria-pressed", String(mark === "missed"));
  }

  // the buttons sit on the bottom-right corner of the revealed box, inside the zooming board
  function placePill(el) {
    const pill = pills.get(el);
    if (!pill) return;
    const origin = world.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    pill.style.left = (rect.right - origin.left) / zoom + "px";
    pill.style.top = (rect.bottom - origin.top) / zoom + "px";
  }

  function showPill(el) {
    removePill(el);

    const pill = document.createElement("div");
    pill.className = "recall-actions";

    const gotBtn = document.createElement("button");
    gotBtn.type = "button";
    gotBtn.className = "recall-btn got";
    gotBtn.textContent = "✓ Got it";

    const missedBtn = document.createElement("button");
    missedBtn.type = "button";
    missedBtn.className = "recall-btn missed";
    missedBtn.textContent = "✗ Missed";

    pill.append(gotBtn, missedBtn);

    // stops a click on the buttons being treated as a drag of the board background
    pill.addEventListener("pointerdown", function (e) { e.stopPropagation(); });

    // a click with no mouse position (detail 0) came from the keyboard
    gotBtn.addEventListener("click", function (e) { mark(el, "got", e.detail === 0); });
    missedBtn.addEventListener("click", function (e) { mark(el, "missed", e.detail === 0); });

    world.appendChild(pill);
    pills.set(el, pill);
    placePill(el);
    paintMark(el);
  }

  function hideItem(el) {
    el.classList.add("recall-hidden");
    el.classList.remove("recall-revealed", "recall-got", "recall-missed");
    marks.delete(el);
    removePill(el);
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", "Hidden. Press Enter to reveal.");
    el.tabIndex = 0;
  }

  function revealItem(el, fromKeyboard) {
    el.classList.remove("recall-hidden");
    el.classList.add("recall-revealed");
    el.removeAttribute("role");
    el.removeAttribute("aria-label");
    el.removeAttribute("tabindex");
    showPill(el);
    if (fromKeyboard) {
      pills.get(el).querySelector(".got").focus({ preventScroll: true });
    }
  }

  function mark(el, result, fromKeyboard) {
    marks.set(el, result);
    paintMark(el);
    updateProgress();
    if (fromKeyboard) focusNextHidden(el);
  }

  // after marking with the keyboard, jump to the next covered box
  function focusNextHidden(from) {
    const start = items.indexOf(from);
    for (let i = 1; i <= items.length; i++) {
      const next = items[(start + i) % items.length];
      if (isHidden(next)) {
        next.focus({ preventScroll: true });
        return;
      }
    }
  }

  function clearItems() {
    for (const pill of pills.values()) pill.remove();
    pills.clear();
    marks.clear();
    for (const el of world.querySelectorAll(".recall-item, .recall-none")) {
      el.classList.remove("recall-item", "recall-hidden", "recall-revealed", "recall-got", "recall-missed", "recall-none");
      el.removeAttribute("role");
      el.removeAttribute("aria-label");
      el.removeAttribute("tabindex");
    }
    items = [];
  }

  // decides what gets covered: every note that has text, plus sub-topic names if that box is ticked
  function buildItems() {
    items = [];
    const focusedIds = topicFocus ? directlyConnectedItems(topicFocus.topic) : null;
    for (const card of cards) {
      if (focusedIds && !focusedIds.has("card:" + card.id)) continue;
      const hasText = card.notesEl.textContent.trim() !== "";
      card.notesEl.classList.toggle("recall-none", !hasText); // empty notes have nothing to recall
      if (hasText) items.push(card.notesEl);
    }
    // free-standing notes: the heading stays visible as the prompt, and the body is covered
    for (const note of textNotes) {
      if (focusedIds && !focusedIds.has("note:" + note.id)) continue;
      const hasText = note.bodyEl.textContent.trim() !== "";
      note.bodyEl.classList.toggle("recall-none", !hasText);
      if (hasText) items.push(note.bodyEl);
    }
    if (hideNamesBox.checked) {
      for (const topic of topics) {
        if (focusedIds && !focusedIds.has("topic:" + topic.id)) continue;
        if (topic.parent && topic.textEl.textContent.trim() !== "") items.push(topic.textEl);
      }
    }
    for (const el of items) {
      el.classList.add("recall-item");
      hideItem(el);
    }
  }

  function updateProgress() {
    let got = 0;
    let missed = 0;
    for (const el of items) {
      const result = marks.get(el);
      if (result === "got") got++;
      else if (result === "missed") missed++;
    }
    const left = items.length - got - missed;
    retryBtn.disabled = missed === 0;

    if (items.length === 0) {
      progress.textContent = "Nothing to hide yet. Add some notes first.";
    } else if (left === 0) {
      progress.textContent = missed === 0
        ? "All " + got + " got it 🎉"
        : "Round done: " + got + " got it, " + missed + " missed";
    } else {
      progress.textContent = "Got it " + got + " · Missed " + missed + " · " + left + " left";
    }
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
    for (const el of world.querySelectorAll(".topic-text, .notes, .note-heading")) el.contentEditable = "false";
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
    for (const el of world.querySelectorAll(".topic-text, .notes, .note-heading")) el.contentEditable = "true";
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
      revealItem(el, false);
      updateProgress();
    }
  });

  // the same with the keyboard: Tab to a covered box, then Enter or Space
  world.addEventListener("keydown", function (e) {
    if (!studyMode || (e.key !== "Enter" && e.key !== " ")) return;
    const el = e.target.closest ? e.target.closest(".recall-hidden") : null;
    if (!el) return;
    e.preventDefault();
    revealItem(el, true);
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

  // start the round again, with everything covered and every mark cleared
  document.getElementById("hideAllBtn").addEventListener("click", function () {
    for (const el of items) hideItem(el);
    updateProgress();
  });

  // cover only the ones you missed. The ones you got stay revealed.
  retryBtn.addEventListener("click", function () {
    for (const el of items) {
      if (marks.get(el) === "missed") hideItem(el);
    }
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