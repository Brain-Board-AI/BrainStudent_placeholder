(function () {
  const projectId = new URLSearchParams(window.location.search).get("project");
  const mapButton = document.getElementById("progressMapBtn");
  const mapPanel = document.getElementById("progressMapPanel");
  const mapStatus = document.getElementById("progressMapStatus");
  const weakestButton = document.getElementById("studyWeakestBranchBtn");
  const mapClasses = [
    "map-status-not-tested",
    "map-status-needs-review",
    "map-status-learning",
    "map-status-strong"
  ];
  let enabled = false;
  let weakestBranch = null;
  let refreshTimer = null;

  function branchName(topic) {
    const names = [];
    const seen = new Set();
    let current = topic;
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      names.unshift(String(current.textEl.textContent || "").trim() || "Untitled topic");
      current = current.parent;
    }
    return names.join(" / ");
  }

  function clearMap() {
    world.classList.remove("progress-map-active");
    for (const topic of topics) {
      topic.el.classList.remove.apply(topic.el.classList, mapClasses);
      const badge = topic.el.querySelector(".topic-progress-badge");
      if (badge) badge.remove();
    }
  }

  function missStreakFor(stat) {
    if (!stat) return 0;
    if (Number.isInteger(Number(stat.missStreak)) && stat.missStreak != null) {
      return Number(stat.missStreak);
    }
    return Number(stat.incorrect) > 0 && Number(stat.streak) === 0 ? 1 : 0;
  }

  function classify(stat, now) {
    const correct = Number(stat && stat.correct) || 0;
    const incorrect = Number(stat && stat.incorrect) || 0;
    const streak = Number(stat && stat.streak) || 0;
    const missStreak = missStreakFor(stat);
    if (correct + incorrect === 0) return "not-tested";
    if (missStreak >= 2) return "needs-review";
    if (missStreak === 1) return "learning";
    if (Number(stat && stat.dueAt) <= now) return "learning";
    if (correct === 1 && incorrect === 0) return "strong";
    return streak >= 3 ? "strong" : "learning";
  }

  function renderMap(questions, progress) {
    const now = Date.now();
    const stats = progress.questions || {};
    const records = topics.map(function (topic) {
      const name = branchName(topic);
      const matching = questions.filter(function (question) {
        const label = question.topicLabel || "";
        return label === name || label.indexOf(name + " /") === 0;
      });
      let tested = 0;
      let missed = 0;
      let due = 0;
      let streakTotal = 0;
      let allStrong = true;
      let hasMiss = false;

      for (const question of matching) {
        const stat = stats[question.id];
        const kind = classify(stat, now);
        const attempts = (Number(stat && stat.correct) || 0) + (Number(stat && stat.incorrect) || 0);
        if (attempts) {
          tested++;
          streakTotal += Number(stat.streak) || 0;
          if (kind !== "strong") allStrong = false;
        }
        if (missStreakFor(stat) > 0) missed++;
        if (kind === "needs-review") {
          hasMiss = true;
        } else if (kind === "learning") {
          if (stat && attempts && Number(stat.dueAt) <= now) due++;
        }
      }

      const status = !tested
        ? "not-tested"
        : hasMiss ? "needs-review"
          : allStrong ? "strong"
            : "learning";
      const attempts = matching.reduce(function (sum, question) {
        const stat = stats[question.id];
        return sum + (Number(stat && stat.correct) || 0) + (Number(stat && stat.incorrect) || 0);
      }, 0);
      const incorrect = matching.reduce(function (sum, question) {
        return sum + (Number(stats[question.id] && stats[question.id].incorrect) || 0);
      }, 0);

      return {
        topic: topic,
        name: name,
        total: matching.length,
        tested: tested,
        missed: missed,
        due: due,
        attempts: attempts,
        incorrect: incorrect,
        streakAverage: tested ? streakTotal / tested : 0,
        status: status
      };
    });

    world.classList.add("progress-map-active");
    for (const record of records) {
      const topic = record.topic;
      topic.el.classList.remove.apply(topic.el.classList, mapClasses);
      topic.el.classList.add("map-status-" + record.status);
      let badge = topic.el.querySelector(".topic-progress-badge");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "topic-progress-badge";
        topic.el.appendChild(badge);
      }
      badge.className = "topic-progress-badge status-" + record.status;
      const labels = {
        "not-tested": "Not tested",
        "needs-review": "Missed twice",
        learning: "Learning / one miss",
        strong: "Strong"
      };
      badge.textContent = record.total
        ? labels[record.status] + " · " + record.tested + "/" + record.total
        : "No quiz questions";
      badge.title = record.total
        ? labels[record.status] + ": " + record.tested + " of " + record.total + " questions tested" +
          (record.missed ? ", " + record.missed + " currently missed" : "") +
          (record.due ? ", " + record.due + " due for review" : "")
        : "Add linked notes, cards or topic content to create quiz questions.";
      badge.setAttribute("aria-label", badge.title);
    }

    const candidates = records.filter(function (record) {
      return record.total > 0 && record.tested > 0;
    }).sort(function (a, b) {
      const rateA = a.incorrect / Math.max(1, a.attempts);
      const rateB = b.incorrect / Math.max(1, b.attempts);
      return rateB - rateA || b.due - a.due || a.streakAverage - b.streakAverage ||
        a.tested / a.total - b.tested / b.total || a.name.localeCompare(b.name);
    });
    weakestBranch = candidates.length ? candidates[0].name : null;
    weakestButton.disabled = !weakestBranch;
    weakestButton.title = weakestBranch
      ? "Practise questions from " + weakestBranch
      : "Take a quiz to find a branch that needs more practice.";

    if (!questions.length) {
      mapStatus.textContent = "Add linked notes, cards, image labels or blanks to create quiz questions.";
    } else if (!weakestBranch) {
      mapStatus.textContent = "No quiz results yet. Grey branches have not been tested.";
    } else {
      const target = candidates[0];
      mapStatus.textContent = target.name + " is your weakest tested branch. " +
        target.tested + " of " + target.total + " questions tested" +
        (target.missed ? "; " + target.missed + " currently missed" : "") +
        (target.due ? "; " + target.due + " due for review" : "") + ".";
    }
  }

  async function refreshMap() {
    mapStatus.textContent = "Loading quiz progress…";
    weakestButton.disabled = true;
    try {
      const images = {};
      for (const card of cards) images[card.id] = card.dataUrl;
      const questions = BoardQuiz.build(buildLayout(), images).all;
      const progress = await BoardStore.getQuizProgress(projectId);
      renderMap(questions, progress);
    } catch (err) {
      console.error(err);
      mapStatus.textContent = "Quiz progress couldn't be loaded. Try again.";
      weakestButton.disabled = true;
    }
  }

  function setEnabled(value) {
    enabled = value;
    mapPanel.hidden = !enabled;
    mapButton.setAttribute("aria-pressed", String(enabled));
    mapButton.textContent = enabled ? "Hide progress map" : "What's stuck?";
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
    if (enabled) {
      refreshMap();
      refreshTimer = setInterval(function () {
        if (enabled) refreshMap();
      }, 60000);
    } else {
      weakestBranch = null;
      weakestButton.disabled = true;
      clearMap();
    }
  }

  mapButton.addEventListener("click", function () { setEnabled(!enabled); });
  weakestButton.addEventListener("click", function () {
    if (!weakestBranch) return;
    const params = new URLSearchParams({
      project: projectId,
      topic: weakestBranch
    });
    window.location.href = "quiz.html?" + params.toString();
  });
  document.getElementById("studyBtn").addEventListener("click", function () {
    if (enabled) setEnabled(false);
  });
  window.addEventListener("focus", function () {
    if (enabled) refreshMap();
  });
})();
