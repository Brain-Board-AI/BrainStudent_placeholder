(function () {
  function shuffle(items) {
    const result = items.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function uniqueText(values) {
    const seen = new Set();
    return values.filter(function (value) {
      const text = String(value || "").trim();
      const key = text.toLocaleLowerCase();
      if (!text || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map(function (value) { return String(value).trim(); });
  }

  function makeChoices(answer, pool) {
    const distractors = uniqueText(pool).filter(function (value) {
      return value.toLocaleLowerCase() !== answer.toLocaleLowerCase();
    });
    if (!distractors.length) return [];
    return shuffle([answer].concat(shuffle(distractors).slice(0, 3)));
  }

  function build(layout, images) {
    const topics = Array.isArray(layout.topics) ? layout.topics : [];
    const cards = Array.isArray(layout.cards) ? layout.cards : [];
    const notes = Array.isArray(layout.textNotes) ? layout.textNotes : [];
    const connections = Array.isArray(layout.connections) ? layout.connections : [];
    const topicById = new Map(topics.map(function (topic) { return [String(topic.id), topic]; }));
    const topicNames = new Map();
    const adjacency = new Map();

    function key(ref) {
      return ref && ref.kind != null && ref.id != null ? ref.kind + ":" + ref.id : "";
    }

    function labelForTopic(topic, visited) {
      if (!topic) return "";
      const id = String(topic.id);
      if (visited.has(id)) return String(topic.text || "Topic");
      visited.add(id);
      const name = String(topic.text || "").trim() || "Untitled topic";
      const parent = topic.parentId == null ? null : topicById.get(String(topic.parentId));
      return parent ? labelForTopic(parent, visited) + " / " + name : name;
    }

    for (const topic of topics) {
      topicNames.set(String(topic.id), labelForTopic(topic, new Set()));
    }

    function connect(a, b) {
      const aKey = key(a);
      const bKey = key(b);
      if (!aKey || !bKey) return;
      if (!adjacency.has(aKey)) adjacency.set(aKey, new Set());
      if (!adjacency.has(bKey)) adjacency.set(bKey, new Set());
      adjacency.get(aKey).add(bKey);
      adjacency.get(bKey).add(aKey);
    }

    for (const connection of connections) connect(connection.from, connection.to);

    function relatedTopics(kind, id, directTopicId) {
      const seen = new Set([kind + ":" + id]);
      if (directTopicId != null) seen.add("topic:" + directTopicId);
      const queue = Array.from(seen);
      while (queue.length) {
        const current = queue.shift();
        for (const next of adjacency.get(current) || []) {
          if (!seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
      return Array.from(seen).filter(function (ref) {
        return ref.indexOf("topic:") === 0;
      }).map(function (ref) {
        return topicById.get(ref.slice("topic:".length));
      }).filter(Boolean);
    }

    const sources = [];
    for (const card of cards) {
      const text = String(card.notes || "").trim();
      if (text) {
        sources.push({
          kind: "card",
          id: card.id,
          text: text,
          directTopicId: card.topicId,
          heading: String(card.heading || "").trim()
        });
      }
    }
    for (const note of notes) {
      const text = String(note.body || "").trim();
      if (text) {
        sources.push({
          kind: "note",
          id: note.id,
          text: text,
          directTopicId: note.topicId,
          heading: String(note.heading || "").trim()
        });
      }
    }

    const multiple = [];
    const typed = [];
    for (const source of sources) {
      const linked = relatedTopics(source.kind, source.id, source.directTopicId);
      if (linked.length !== 1) continue;
      const answer = topicNames.get(String(linked[0].id));
      const question = {
        id: "topic:" + source.kind + ":" + source.id + ":" + linked[0].id,
        category: "topic",
        prompt: "Which topic does this note belong to?",
        context: source.text,
        correct: answer,
        topicLabel: answer
      };
      typed.push(Object.assign({ type: "typed" }, question));
      const choices = makeChoices(answer, Array.from(topicNames.values()));
      if (choices.length) multiple.push(Object.assign({ choices: choices }, question));
    }

    const headingSources = cards.map(function (card) {
      return {
        kind: "card",
        id: card.id,
        heading: String(card.heading || "").trim(),
        body: String(card.notes || "").trim(),
        directTopicId: card.topicId
      };
    }).concat(notes.map(function (note) {
      return {
        kind: "note",
        id: note.id,
        heading: String(note.heading || "").trim(),
        body: String(note.body || "").trim(),
        directTopicId: note.topicId
      };
    }));
    const headingNames = uniqueText(headingSources.map(function (source) { return source.heading; }));
    for (const note of headingSources) {
      const heading = note.heading;
      const body = note.body;
      if (!heading || !body) continue;
      const linked = relatedTopics(note.kind, note.id, note.directTopicId);
      const headingQuestion = {
        id: note.kind === "note" ? "heading:" + note.id : "heading:card:" + note.id,
        category: "heading",
        prompt: "Which heading matches this text?",
        context: body,
        correct: heading,
        topicLabel: linked.length === 1 ? topicNames.get(String(linked[0].id)) : "General notes"
      };
      typed.push(Object.assign({ type: "typed" }, headingQuestion));
      const choices = makeChoices(heading, headingNames);
      if (!choices.length) continue;
      multiple.push(Object.assign({ choices: choices }, headingQuestion));
    }

    const flashcards = headingSources.filter(function (source) {
      return source.heading && source.body;
    }).map(function (note) {
      const linked = relatedTopics(note.kind, note.id, note.directTopicId);
      return {
        id: note.kind === "note" ? "flashcard:note:" + note.id : "flashcard:card:" + note.id,
        type: "flashcard",
        front: note.heading,
        back: note.body,
        topicLabel: linked.length === 1 ? topicNames.get(String(linked[0].id)) : "General notes"
      };
    });

    const blanks = [];
    for (const source of sources) {
      const matches = Array.from(source.text.matchAll(/\{\{([^{}]+)\}\}/g));
      const linked = relatedTopics(source.kind, source.id, source.directTopicId);
      const topicLabel = linked.length === 1 ? topicNames.get(String(linked[0].id)) : "General notes";
      matches.forEach(function (match, index) {
        const answer = match[1].trim();
        if (!answer) return;
        const display = source.text.replace(/\{\{([^{}]+)\}\}/g, function (full, text, offset) {
          return offset === match.index ? "________" : text;
        });
        blanks.push({
          id: "blank:" + source.kind + ":" + source.id + ":" + index,
          type: "blank",
          prompt: "Fill in the missing word or phrase.",
          context: display,
          correct: answer,
          topicLabel: topicLabel
        });
      });
    }

    const labels = [];
    for (const card of cards) {
      const image = images && images[card.id];
      const pins = Array.isArray(card.pins) ? card.pins.filter(function (pin) {
        return pin && String(pin.label || "").trim();
      }) : [];
      if (typeof image !== "string" || image.indexOf("data:image/") !== 0 || !pins.length) continue;
      const linked = relatedTopics("card", card.id, card.topicId);
      labels.push({
        id: "labels:" + card.id,
        type: "labels",
        image: image,
        pins: pins.map(function (pin, index) {
          return {
            id: String(pin.id == null ? index + 1 : pin.id),
            label: String(pin.label).trim(),
            x: Math.max(0, Math.min(1, Number(pin.x) || 0)),
            y: Math.max(0, Math.min(1, Number(pin.y) || 0))
          };
        }),
        topicLabel: linked.length === 1 ? topicNames.get(String(linked[0].id)) : "Diagram labels"
      });
    }

    const allById = new Map();
    for (const question of multiple.concat(typed, flashcards, blanks, labels)) {
      if (!allById.has(question.id)) allById.set(question.id, question);
    }

    return {
      multiple: multiple,
      typed: typed,
      flashcards: flashcards,
      blanks: blanks,
      labels: labels,
      mixed: multiple.concat(blanks, labels),
      all: Array.from(allById.values())
    };
  }

  window.BoardQuiz = { build: build };
})();
