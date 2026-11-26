(function () {
  const projectId = new URLSearchParams(window.location.search).get("project");
  const branchName = new URLSearchParams(window.location.search).get("topic");
  const loadingMessage = document.getElementById("loadingMessage");
  const errorScreen = document.getElementById("errorScreen");
  const errorMessage = document.getElementById("errorMessage");
  const startScreen = document.getElementById("startScreen");
  const questionScreen = document.getElementById("questionScreen");
  const finishedScreen = document.getElementById("finishedScreen");
  const projectTitle = document.getElementById("projectTitle");
  const backToBoard = document.getElementById("backToBoard");
  const questionSummary = document.getElementById("questionSummary");
  const progressSummary = document.getElementById("progressSummary");
  const weakTopics = document.getElementById("weakTopics");
  const progressSaveError = document.getElementById("progressSaveError");
  const reviewDueBtn = document.getElementById("reviewDueBtn");
  const questionTitle = document.getElementById("questionTitle");
  const questionContent = document.getElementById("questionContent");
  const answerArea = document.getElementById("answerArea");
  const answerFeedback = document.getElementById("answerFeedback");
  const questionSaveError = document.getElementById("questionSaveError");
  const checkAnswerBtn = document.getElementById("checkAnswerBtn");
  const continueBtn = document.getElementById("continueBtn");
  const quizProgress = document.getElementById("quizProgress");
  const questionCount = document.getElementById("questionCount");
  const currentModeLabel = document.getElementById("currentModeLabel");
  const finishedTitle = document.getElementById("finishedTitle");
  const finishedSummary = document.getElementById("finishedSummary");
  const sessionWeakTopics = document.getElementById("sessionWeakTopics");

  const modeNames = {
    multiple: "Multiple choice",
    typed: "Type answers",
    labels: "Label diagrams",
    flashcards: "Flashcards",
    blanks: "Fill in the blanks",
    mixed: "Mixed review",
    review: "Review missed",
    branch: "Weakest branch"
  };
  let project = null;
  let questionSets = null;
  let progressRecord = { questions: {} };
  let queue = [];
  let currentQuestion = null;
  let currentMode = "";
  let currentResolved = false;
  let selectedChoice = null;
  let labelState = null;
  let sessionAnswered = 0;
  let sessionCorrect = 0;
  let lastMode = "mixed";
  const repeats = new Map();
  const sessionResults = [];

  function showScreen(screen) {
    loadingMessage.hidden = true;
    errorScreen.hidden = screen !== errorScreen;
    startScreen.hidden = screen !== startScreen;
    questionScreen.hidden = screen !== questionScreen;
    finishedScreen.hidden = screen !== finishedScreen;
  }

  function showError(message) {
    errorMessage.textContent = message;
    showScreen(errorScreen);
  }

  function statFor(question) {
    return progressRecord.questions[question.id] || {
      correct: 0,
      incorrect: 0,
      streak: 0,
      missStreak: 0,
      dueAt: 0
    };
  }

  function missStreakFor(stat) {
    if (Number.isInteger(Number(stat.missStreak)) && stat.missStreak != null) {
      return Number(stat.missStreak);
    }
    return stat.incorrect > 0 && stat.streak === 0 ? 1 : 0;
  }

  function allQuestions() {
    return questionSets ? questionSets.all : [];
  }

  function dueQuestions() {
    const now = Date.now();
    return allQuestions().filter(function (question) {
      const stat = progressRecord.questions[question.id];
      return stat && stat.incorrect > 0 && stat.dueAt <= now;
    });
  }

  function renderWeakTopics(list, source, emptyText) {
    list.replaceChildren();
    const groups = new Map();
    const seen = new Set();
    for (const question of source) {
      if (seen.has(question.id)) continue;
      seen.add(question.id);
      const stat = progressRecord.questions[question.id];
      if (!stat || !stat.correct && !stat.incorrect) continue;
      const name = question.topicLabel || "General notes";
      const group = groups.get(name) || { correct: 0, incorrect: 0 };
      group.correct += stat.correct || 0;
      group.incorrect += stat.incorrect || 0;
      groups.set(name, group);
    }

    const weak = Array.from(groups.entries()).filter(function (entry) {
      return entry[1].incorrect > 0;
    }).sort(function (a, b) {
      const rateA = a[1].incorrect / (a[1].correct + a[1].incorrect);
      const rateB = b[1].incorrect / (b[1].correct + b[1].incorrect);
      return rateB - rateA || b[1].incorrect - a[1].incorrect;
    }).slice(0, 5);

    if (!weak.length) {
      const item = document.createElement("li");
      item.textContent = emptyText;
      list.appendChild(item);
      return;
    }
    for (const [name, result] of weak) {
      const item = document.createElement("li");
      const attempts = result.correct + result.incorrect;
      const percent = Math.round(result.incorrect / attempts * 100);
      item.textContent = name + " — " + result.incorrect + " missed (" + percent + "%)";
      list.appendChild(item);
    }
  }

  function renderProgressSummary() {
    const questions = allQuestions();
    let correct = 0;
    let incorrect = 0;
    for (const question of questions) {
      const stat = progressRecord.questions[question.id];
      if (!stat) continue;
      correct += stat.correct || 0;
      incorrect += stat.incorrect || 0;
    }
    const attempted = correct + incorrect;
    progressSummary.textContent = attempted
      ? correct + " correct · " + incorrect + " missed across " + attempted + " answers."
      : "No quiz results yet. Your results are saved on this device.";
    renderWeakTopics(weakTopics, questions, "Take a quiz to see which topics need review.");

    const due = dueQuestions().length;
    reviewDueBtn.disabled = due === 0;
    reviewDueBtn.textContent = due ? "Review missed (" + due + ")" : "Review missed";
  }

  function questionsFor(mode) {
    if (mode === "review") return dueQuestions();
    if (mode === "branch") {
      return allQuestions().filter(function (question) {
        const label = question.topicLabel || "";
        return branchName && (label === branchName || label.indexOf(branchName + " /") === 0);
      });
    }
    return questionSets[mode] || [];
  }

  function renderModeCounts() {
    for (const button of document.querySelectorAll(".mode-card")) {
      const mode = button.dataset.mode;
      const count = questionsFor(mode).length;
      const countEl = button.querySelector("[data-count]");
      countEl.textContent = count ? count + (count === 1 ? " question" : " questions") : "No questions yet";
      button.disabled = count === 0;
    }
    questionSummary.textContent = questionSets.all.length
      ? questionSets.multiple.length + " multiple-choice, " + questionSets.typed.length + " typed, " +
        questionSets.flashcards.length + " flashcard" + (questionSets.flashcards.length === 1 ? "" : "s") +
        ", " + questionSets.labels.length + " diagram" + (questionSets.labels.length === 1 ? "" : "s") +
        ", and " + questionSets.blanks.length + " blank" + (questionSets.blanks.length === 1 ? "" : "s") + "."
      : "Add linked topics and notes, image pins, or {{blanks}} to make questions.";
    renderProgressSummary();
  }

  function questionPriority(question, now) {
    const stat = progressRecord.questions[question.id];
    if (stat && stat.incorrect > stat.correct && stat.dueAt <= now) return 0;
    if (!stat) return 1;
    return stat.dueAt <= now ? 1 : 2;
  }

  function startQuiz(mode) {
    const questions = questionsFor(mode);
    if (!questions.length) return;
    currentMode = mode;
    lastMode = mode;
    queue = questions.slice().sort(function (a, b) {
      const now = Date.now();
      const priorityDifference = questionPriority(a, now) - questionPriority(b, now);
      if (priorityDifference) return priorityDifference;
      const statA = progressRecord.questions[a.id];
      const statB = progressRecord.questions[b.id];
      const missA = statA ? statA.incorrect / Math.max(1, statA.correct + statA.incorrect) : 0;
      const missB = statB ? statB.incorrect / Math.max(1, statB.correct + statB.incorrect) : 0;
      return missB - missA || a.id.localeCompare(b.id);
    });
    repeats.clear();
    sessionResults.length = 0;
    sessionAnswered = 0;
    sessionCorrect = 0;
    currentQuestion = null;
    showScreen(questionScreen);
    renderNextQuestion();
  }

  function updateQuestionProgress() {
    const remaining = queue.length + (currentQuestion && !currentResolved ? 1 : 0);
    const total = sessionAnswered + remaining;
    questionCount.textContent = total
      ? "Question " + Math.min(sessionAnswered + (currentResolved ? 0 : 1), total) + " of " + total
      : "";
    quizProgress.max = Math.max(1, total);
    quizProgress.value = sessionAnswered;
  }

  function renderTextContext(text, blank) {
    const context = document.createElement("div");
    context.className = "question-context";
    if (!blank) {
      context.textContent = text;
      questionContent.appendChild(context);
      return;
    }
    const marker = "________";
    const index = text.indexOf(marker);
    if (index < 0) {
      context.textContent = text;
    } else {
      context.append(document.createTextNode(text.slice(0, index)));
      const blankSpan = document.createElement("strong");
      blankSpan.textContent = marker;
      context.append(blankSpan, document.createTextNode(text.slice(index + marker.length)));
    }
    questionContent.appendChild(context);
  }

  function renderChoiceQuestion(question) {
    if (question.context) renderTextContext(question.context, false);
    const choices = document.createElement("div");
    choices.className = "choice-list";
    for (const choice of question.choices) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "choice-option";
      button.textContent = choice;
      button.addEventListener("click", function () {
        selectedChoice = choice;
        for (const option of choices.querySelectorAll(".choice-option")) {
          option.classList.toggle("selected", option === button);
        }
      });
      choices.appendChild(button);
    }
    answerArea.appendChild(choices);
  }

  function renderTypedQuestion(question, blank) {
    if (question.context) renderTextContext(question.context, blank);
    const input = document.createElement("input");
    input.type = "text";
    input.className = "answer-input";
    input.autocomplete = "off";
    input.setAttribute("aria-label", "Your answer");
    input.placeholder = "Type your answer";
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") checkAnswerBtn.click();
    });
    answerArea.appendChild(input);
  }

  function renderFlashcard(question) {
    const card = document.createElement("div");
    card.className = "flashcard";
    card.textContent = question.front;
    answerArea.appendChild(card);

    const reveal = document.createElement("button");
    reveal.type = "button";
    reveal.className = "secondary-btn";
    reveal.textContent = "Reveal answer";
    reveal.addEventListener("click", function () {
      card.textContent = question.back;
      reveal.hidden = true;
      for (const result of [["got", "Got it"], ["missed", "Review soon"]]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = (result[0] === "got" ? "primary-btn" : "secondary-btn") + " flashcard-rating";
        button.textContent = result[1];
        button.addEventListener("click", function () {
          markAnswer(result[0] === "got", question.back);
        });
        answerArea.appendChild(button);
      }
    });
    answerArea.appendChild(reveal);
    checkAnswerBtn.hidden = true;
    continueBtn.hidden = true;
  }

  function renderLabelQuestion(question) {
    labelState = { mode: "place", assignments: new Map(), inputs: new Map(), selectedId: null };
    const switcher = document.createElement("div");
    switcher.className = "label-mode-switch";
    const placeButton = document.createElement("button");
    placeButton.type = "button";
    placeButton.textContent = "Place labels";
    const typeButton = document.createElement("button");
    typeButton.type = "button";
    typeButton.textContent = "Type labels";

    const stage = document.createElement("div");
    stage.className = "quiz-image-stage";
    const image = document.createElement("img");
    image.src = question.image;
    image.alt = "Diagram with numbered label points";
    stage.appendChild(image);
    const pointButtons = new Map();
    question.pins.forEach(function (pin, index) {
      const point = document.createElement("button");
      point.type = "button";
      point.className = "quiz-pin-point";
      point.style.left = pin.x * 100 + "%";
      point.style.top = pin.y * 100 + "%";
      point.setAttribute("aria-label", "Label point " + (index + 1));
      const number = document.createElement("span");
      number.textContent = String(index + 1);
      const answer = document.createElement("span");
      answer.className = "quiz-pin-answer";
      point.append(number, answer);
      point.addEventListener("click", function () {
        if (labelState.mode !== "place") return;
        if (labelState.selectedId) {
          for (const [pointId, labelId] of labelState.assignments) {
            if (labelId === labelState.selectedId) labelState.assignments.delete(pointId);
          }
          labelState.assignments.set(pin.id, labelState.selectedId);
          labelState.selectedId = null;
        } else if (labelState.assignments.has(pin.id)) {
          labelState.selectedId = labelState.assignments.get(pin.id);
          labelState.assignments.delete(pin.id);
        }
        updatePlacedLabels();
      });
      pointButtons.set(pin.id, { button: point, answer: answer });
      stage.appendChild(point);
    });

    const controls = document.createElement("div");
    const instructions = document.createElement("p");
    instructions.className = "label-instructions";

    function updatePlacedLabels() {
      for (const pin of question.pins) {
        const item = pointButtons.get(pin.id);
        const assignedId = labelState.assignments.get(pin.id);
        const assigned = question.pins.find(function (entry) { return entry.id === assignedId; });
        item.answer.textContent = assigned ? assigned.label : "";
        item.button.classList.toggle("selected", assignedId === labelState.selectedId);
      }
      for (const chip of controls.querySelectorAll(".label-chip")) {
        const selected = chip.dataset.pinId === labelState.selectedId;
        const used = Array.from(labelState.assignments.values()).includes(chip.dataset.pinId);
        chip.classList.toggle("selected", selected);
        chip.classList.toggle("used", used);
        chip.setAttribute("aria-pressed", String(selected));
      }
    }

    function showPlaceControls() {
      labelState.mode = "place";
      labelState.inputs.clear();
      controls.replaceChildren();
      instructions.textContent = "Click a label, then click its numbered point. Click an assigned point to move its label.";
      const chips = document.createElement("div");
      chips.className = "label-chip-list";
      for (const pin of question.pins) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "label-chip";
        chip.dataset.pinId = pin.id;
        chip.textContent = pin.label;
        chip.addEventListener("click", function () {
          const usedAt = Array.from(labelState.assignments.entries()).find(function (entry) {
            return entry[1] === pin.id;
          });
          if (usedAt) labelState.assignments.delete(usedAt[0]);
          labelState.selectedId = labelState.selectedId === pin.id ? null : pin.id;
          updatePlacedLabels();
        });
        chips.appendChild(chip);
      }
      controls.appendChild(chips);
      updatePlacedLabels();
    }

    function showTypeControls() {
      labelState.mode = "type";
      labelState.selectedId = null;
      labelState.assignments.clear();
      labelState.inputs.clear();
      controls.replaceChildren();
      instructions.textContent = "Type the label for each numbered point.";
      const rows = document.createElement("div");
      rows.className = "label-input-list";
      question.pins.forEach(function (pin, index) {
        const row = document.createElement("label");
        row.className = "label-input-row";
        const number = document.createElement("span");
        number.textContent = (index + 1) + ".";
        const input = document.createElement("input");
        input.type = "text";
        input.className = "answer-input";
        input.autocomplete = "off";
        input.setAttribute("aria-label", "Label point " + (index + 1));
        labelState.inputs.set(pin.id, input);
        row.append(number, input);
        rows.appendChild(row);
      });
      controls.appendChild(rows);
    }

    placeButton.addEventListener("click", showPlaceControls);
    typeButton.addEventListener("click", showTypeControls);
    switcher.append(placeButton, typeButton);
    answerArea.append(switcher, stage, instructions, controls);
    showPlaceControls();
    placeButton.classList.add("active");
    typeButton.addEventListener("click", function () {
      placeButton.classList.remove("active");
      typeButton.classList.add("active");
    });
    placeButton.addEventListener("click", function () {
      typeButton.classList.remove("active");
      placeButton.classList.add("active");
    });
  }

  function renderNextQuestion() {
    if (!queue.length) {
      currentQuestion = null;
      showFinished();
      return;
    }
    currentQuestion = queue.shift();
    currentResolved = false;
    selectedChoice = null;
    labelState = null;
    questionTitle.textContent = currentQuestion.prompt ||
      (currentQuestion.type === "flashcard" ? "Try to recall this note" : "Label the diagram");
    questionContent.replaceChildren();
    answerArea.replaceChildren();
    answerFeedback.textContent = "";
    answerFeedback.className = "answer-feedback";
    questionSaveError.hidden = true;
    checkAnswerBtn.disabled = false;
    checkAnswerBtn.hidden = false;
    continueBtn.hidden = true;
    currentModeLabel.textContent = modeNames[currentMode] || "Quiz";

    if (currentQuestion.type === "flashcard") {
      questionTitle.textContent = currentQuestion.topicLabel || "Flashcard";
      renderFlashcard(currentQuestion);
    } else if (currentQuestion.type === "labels") {
      renderLabelQuestion(currentQuestion);
    } else if (currentQuestion.type === "blank") {
      renderTypedQuestion(currentQuestion, true);
    } else if (currentQuestion.type === "typed" || currentMode === "typed") {
      renderTypedQuestion(currentQuestion, false);
    } else {
      renderChoiceQuestion(currentQuestion);
    }
    updateQuestionProgress();
  }

  function normalise(value) {
    return String(value || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase().replace(/[.!?,;:]+$/g, "").trim();
  }

  function answerForQuestion(question) {
    if (question.type === "labels") {
      if (labelState.mode === "place") {
        return question.pins.map(function (pin) {
          const assignedId = labelState.assignments.get(pin.id);
          const assigned = question.pins.find(function (entry) { return entry.id === assignedId; });
          return assigned ? assigned.label : "";
        });
      }
      return question.pins.map(function (pin) {
        return labelState.inputs.get(pin.id).value;
      });
    }
    if (question.type === "blank" || question.type === "typed" || currentMode === "typed") {
      const input = answerArea.querySelector(".answer-input");
      return input ? input.value : "";
    }
    return selectedChoice;
  }

  function isCorrect(question, answer) {
    if (question.type === "labels") {
      return question.pins.every(function (pin, index) {
        return normalise(answer[index]) === normalise(pin.label);
      });
    }
    return normalise(answer) === normalise(question.correct);
  }

  function answerText(question) {
    if (question.type === "labels") {
      return question.pins.map(function (pin, index) {
        return (index + 1) + ". " + pin.label;
      }).join(" · ");
    }
    return question.correct || question.back || "";
  }

  async function markAnswer(correct, correctAnswer) {
    if (currentResolved) return;
    currentResolved = true;
    sessionAnswered++;
    if (correct) sessionCorrect++;
    sessionResults.push({ question: currentQuestion, correct: correct });
    answerFeedback.textContent = correct ? "Correct!" : "Not quite. The answer is: " + correctAnswer;
    answerFeedback.classList.add(correct ? "correct" : "incorrect");
    checkAnswerBtn.disabled = true;
    checkAnswerBtn.hidden = true;
    continueBtn.hidden = false;
    for (const input of answerArea.querySelectorAll("input, .choice-option, .label-chip, .quiz-pin-point, .flashcard-rating")) {
      input.disabled = true;
    }
    updateQuestionProgress();

    const now = Date.now();
    const stat = statFor(currentQuestion);
    const previousMissStreak = missStreakFor(stat);
    if (correct) {
      stat.correct++;
      stat.streak++;
      stat.missStreak = 0;
      const days = stat.streak === 1 ? 1 : stat.streak === 2 ? 3 : 7;
      stat.dueAt = now + days * 24 * 60 * 60 * 1000;
    } else {
      stat.incorrect++;
      stat.streak = 0;
      stat.missStreak = previousMissStreak + 1;
      stat.dueAt = now;
    }
    progressRecord.questions[currentQuestion.id] = stat;
    if (!correct && !repeats.get(currentQuestion.id)) {
      repeats.set(currentQuestion.id, 1);
      queue.splice(Math.min(2, queue.length), 0, currentQuestion);
    }

    try {
      await BoardStore.saveQuizProgress(projectId, progressRecord);
      renderProgressSummary();
    } catch (err) {
      console.error(err);
      questionSaveError.textContent = "This result couldn't be saved. It will only be available until this quiz tab closes.";
      questionSaveError.hidden = false;
    }
  }

  function checkAnswer() {
    if (!currentQuestion || currentResolved) return;
    const answer = answerForQuestion(currentQuestion);
    const hasAnswer = Array.isArray(answer)
      ? answer.length > 0 && answer.every(function (value) { return String(value).trim() !== ""; })
      : answer != null && String(answer).trim() !== "";
    if (!hasAnswer) {
      answerFeedback.textContent = "Add an answer before checking.";
      answerFeedback.className = "answer-feedback incorrect";
      return;
    }
    markAnswer(isCorrect(currentQuestion, answer), answerText(currentQuestion));
  }

  function showFinished() {
    showScreen(finishedScreen);
    finishedTitle.textContent = sessionCorrect === sessionAnswered
      ? "Nice work!"
      : "Practice complete";
    finishedSummary.textContent = "You answered " + sessionAnswered + " question" +
      (sessionAnswered === 1 ? "" : "s") + " and got " + sessionCorrect + " correct.";
    const misses = sessionResults.filter(function (result) { return !result.correct; })
      .map(function (result) { return result.question; });
    renderWeakTopics(sessionWeakTopics, misses, "No misses this round — great work.");
    renderProgressSummary();
  }

  async function loadQuiz() {
    if (!projectId || !BoardStore.isValidId(projectId)) {
      showError("Open Quiz mode from a saved board to start.");
      return;
    }
    backToBoard.href = "editor.html?project=" + encodeURIComponent(projectId);
    try {
      await BoardStore.open();
      project = await BoardStore.getProject(projectId);
      if (!project) {
        showError("This board is no longer available in this browser.");
        return;
      }
      const layout = await BoardStore.getLayout(projectId);
      if (!layout) {
        showError("This board has no saved content yet. Return to the editor and save it first.");
        return;
      }
      const images = await BoardStore.getImages(projectId);
      progressRecord = await BoardStore.getQuizProgress(projectId);
      if (!progressRecord || !progressRecord.questions || typeof progressRecord.questions !== "object") {
        progressRecord = { questions: {} };
      }
      questionSets = BoardQuiz.build(layout, images);
      projectTitle.textContent = project.name || "Untitled project";
      document.title = (project.name || "Study Board") + " | Quiz";
      loadingMessage.hidden = true;
      startScreen.hidden = false;
      renderModeCounts();
      if (branchName) {
        if (questionsFor("branch").length) startQuiz("branch");
        else showError("This branch no longer has quiz questions. Return to the board and choose another branch.");
      }
    } catch (err) {
      console.error(err);
      showError("The saved board or quiz progress couldn't be loaded. Return to the editor and try again.");
    }
  }

  document.getElementById("quizModes").addEventListener("click", function (e) {
    const button = e.target.closest ? e.target.closest(".mode-card") : null;
    if (button && !button.disabled) startQuiz(button.dataset.mode);
  });
  reviewDueBtn.addEventListener("click", function () { startQuiz("review"); });
  document.getElementById("chooseModeBtn").addEventListener("click", function () {
    showScreen(startScreen);
    renderProgressSummary();
  });
  document.getElementById("finishedChoicesBtn").addEventListener("click", function () {
    showScreen(startScreen);
    renderProgressSummary();
  });
  document.getElementById("practiceAgainBtn").addEventListener("click", function () {
    startQuiz(lastMode);
  });
  checkAnswerBtn.addEventListener("click", checkAnswer);
  continueBtn.addEventListener("click", renderNextQuestion);

  loadQuiz();
})();
