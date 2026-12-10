const topicInfoPanel = document.getElementById("topicInfoPanel");
const topicInfoTitle = document.getElementById("topicInfoTitle");
const topicInfoTabs = document.getElementById("topicInfoTabs");
const topicInfoContent = document.getElementById("topicInfoContent");
const topicAssetBlobs = new Map();
const topicAssetUrls = new Map();
const TOPIC_INFO_TABS = [
  ["overview", "Overview"],
  ["notes", "Notes"],
  ["images", "Images"],
  ["files", "Files"],
  ["links", "Links"],
  ["checklist", "Checklist"],
  ["equations", "Equations"],
  ["tables", "Tables"]
];
let activeInfoTopic = null;
let activeInfoTab = "overview";

function topicAssetKey(topicId, assetId) {
  return String(topicId) + ":" + String(assetId);
}

function createTopicAssetId() {
  return window.crypto && crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

function revokeTopicAssetUrls() {
  for (const url of topicAssetUrls.values()) URL.revokeObjectURL(url);
  topicAssetUrls.clear();
}

function restoreTopicAssets(assets) {
  revokeTopicAssetUrls();
  topicAssetBlobs.clear();
  if (!Array.isArray(assets)) return;
  const referenced = new Set();
  for (const topic of topics) {
    for (const item of topic.info.images.concat(topic.info.files)) {
      referenced.add(topicAssetKey(topic.id, item.id));
    }
  }
  for (const asset of assets) {
    if (!asset || asset.topicId == null || !/^[a-zA-Z0-9_-]{1,128}$/.test(String(asset.assetId || "")) ||
        !(asset.blob instanceof Blob)) continue;
    const key = topicAssetKey(asset.topicId, asset.assetId);
    if (referenced.has(key)) topicAssetBlobs.set(key, asset.blob);
  }
}

function clearTopicAssets() {
  revokeTopicAssetUrls();
  topicAssetBlobs.clear();
}

function getTopicAssetRecords() {
  return Array.from(topicAssetBlobs.entries()).map(function (entry) {
    const splitAt = entry[0].indexOf(":");
    return {
      topicId: entry[0].slice(0, splitAt),
      assetId: entry[0].slice(splitAt + 1),
      blob: entry[1]
    };
  });
}

function topicAssetsBytes() {
  let bytes = 0;
  for (const blob of topicAssetBlobs.values()) bytes += blob.size || 0;
  return bytes;
}

function getTopicAssetUrl(topicId, assetId) {
  const key = topicAssetKey(topicId, assetId);
  const blob = topicAssetBlobs.get(key);
  if (!blob) return "";
  if (!topicAssetUrls.has(key)) topicAssetUrls.set(key, URL.createObjectURL(blob));
  return topicAssetUrls.get(key);
}

function removeTopicInfoAssets(topicId) {
  const prefix = String(topicId) + ":";
  for (const key of Array.from(topicAssetBlobs.keys())) {
    if (key.indexOf(prefix) !== 0) continue;
    const url = topicAssetUrls.get(key);
    if (url) URL.revokeObjectURL(url);
    topicAssetUrls.delete(key);
    topicAssetBlobs.delete(key);
  }
  if (store && projectId) store.deleteTopicAssets(projectId, topicId).catch(function (err) {
    console.error(err);
    setStatus("Couldn't remove the topic's stored attachments.");
  });
}

function openTopicInfo(topic) {
  activeInfoTopic = topic;
  activeInfoTab = "overview";
  topicInfoPanel.hidden = false;
  renderTopicInfo();
}

function closeTopicInfo(topicId) {
  if (topicId != null && activeInfoTopic && activeInfoTopic.id !== topicId) return;
  activeInfoTopic = null;
  topicInfoPanel.hidden = true;
}

function refreshTopicInfoTitle(topic) {
  if (activeInfoTopic === topic) topicInfoTitle.textContent = topic.textEl.innerText.trim() || "Untitled topic";
}

document.getElementById("topicInfoClose").addEventListener("click", function () {
  closeTopicInfo();
});

topicInfoTabs.addEventListener("click", function (event) {
  const button = event.target.closest("[data-info-tab]");
  if (!button || !activeInfoTopic) return;
  activeInfoTab = button.dataset.infoTab;
  renderTopicInfo();
});

function renderTopicInfo() {
  if (!activeInfoTopic) return;
  topicInfoTitle.textContent = activeInfoTopic.textEl.innerText.trim() || "Untitled topic";
  topicInfoTabs.replaceChildren();
  for (const tab of TOPIC_INFO_TABS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "topic-info-tab";
    button.dataset.infoTab = tab[0];
    button.textContent = tab[1];
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(activeInfoTab === tab[0]));
    topicInfoTabs.appendChild(button);
  }
  topicInfoContent.replaceChildren();
  const info = activeInfoTopic.info;
  if (activeInfoTab === "overview") renderInfoOverview(info);
  else if (activeInfoTab === "notes") renderInfoNotes(info);
  else if (activeInfoTab === "images") renderInfoImages(info);
  else if (activeInfoTab === "files") renderInfoFiles(info);
  else if (activeInfoTab === "links") renderInfoLinks(info);
  else if (activeInfoTab === "checklist") renderInfoChecklist(info);
  else if (activeInfoTab === "equations") renderInfoEquations(info);
  else if (activeInfoTab === "tables") renderInfoTables(info);
}

function makeInfoElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

function makeInfoButton(text, action, className) {
  const button = makeInfoElement("button", className || "topic-info-action", text);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}

function infoEmpty(message) {
  topicInfoContent.appendChild(makeInfoElement("p", "topic-info-empty", message));
}

function saveTopicInfo() {
  if (!activeInfoTopic) return;
  scheduleSave();
}

function renderInfoOverview(info) {
  const summary = makeInfoElement("p", "topic-info-lead", "Keep supporting information here. It stays attached to this topic as you move it around the board.");
  topicInfoContent.appendChild(summary);
  const stats = makeInfoElement("div", "topic-info-stats");
  [
    ["Notes", info.notesHtml.replace(/<[^>]*>/g, "").trim() ? "Added" : "Empty"],
    ["Images", String(info.images.length)],
    ["Files", String(info.files.length)],
    ["Links", String(info.links.length)],
    ["Checklist", info.checklist.filter(function (item) { return item.checked; }).length + " / " + info.checklist.length]
  ].forEach(function (item) {
    const card = makeInfoElement("div", "topic-info-stat");
    card.append(makeInfoElement("span", "", item[0]), makeInfoElement("strong", "", item[1]));
    stats.appendChild(card);
  });
  topicInfoContent.appendChild(stats);
  topicInfoContent.appendChild(makeInfoElement("p", "topic-info-footnote", "Changes save automatically."));
}

function updateRichNotes(topic, editor) {
  if (!topic) return;
  topic.info.notesHtml = editor.innerHTML;
  scheduleSave();
}

function renderInfoNotes(info) {
  const toolbar = makeInfoElement("div", "topic-rich-toolbar");
  const editor = makeInfoElement("div", "topic-rich-editor");
  editor.contentEditable = "true";
  editor.setAttribute("role", "textbox");
  editor.setAttribute("aria-label", "Topic notes");
  editor.setAttribute("aria-multiline", "true");
  editor.dataset.placeholder = "Write notes for this topic...";
  editor.innerHTML = cleanTopicInfoHtml(info.notesHtml);
  const commands = [
    ["bold", "Bold", "B"],
    ["italic", "Italic", "I"],
    ["underline", "Underline", "U"],
    ["formatBlock|H2", "Heading", "H2"],
    ["formatBlock|H3", "Subheading", "H3"],
    ["insertUnorderedList", "Bullet list", "• List"],
    ["insertOrderedList", "Numbered list", "1. List"],
    ["justifyLeft", "Align left", "Left"],
    ["justifyCenter", "Align centre", "Centre"],
    ["justifyRight", "Align right", "Right"],
    ["justifyFull", "Justify", "Justify"],
    ["undo", "Undo note edit", "↶"],
    ["redo", "Redo note edit", "↷"]
  ];
  commands.forEach(function (entry) {
    const button = makeInfoButton(entry[2], function () {
      editor.focus();
      const parts = entry[0].split("|");
      document.execCommand(parts[0], false, parts[1] || null);
      updateRichNotes(activeInfoTopic, editor);
    }, "topic-rich-tool");
    if (entry[0] === "bold") button.style.fontWeight = "700";
    if (entry[0] === "italic") button.style.fontStyle = "italic";
    if (entry[0] === "underline") button.style.textDecoration = "underline";
    button.title = entry[1];
    button.setAttribute("aria-label", entry[1]);
    button.addEventListener("mousedown", function (event) { event.preventDefault(); });
    toolbar.appendChild(button);
  });
  const textColor = document.createElement("input");
  textColor.type = "color";
  textColor.value = "#253047";
  textColor.title = "Text colour";
  textColor.setAttribute("aria-label", "Text colour");
  let savedRange = null;
  const rememberSelection = function () {
    const selection = window.getSelection();
    if (selection && selection.rangeCount && editor.contains(selection.anchorNode)) {
      savedRange = selection.getRangeAt(0).cloneRange();
    }
  };
  const restoreSelection = function () {
    if (!savedRange) return;
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(savedRange);
  };
  editor.addEventListener("mouseup", rememberSelection);
  editor.addEventListener("keyup", rememberSelection);
  textColor.addEventListener("pointerdown", rememberSelection);
  textColor.addEventListener("change", function () {
    editor.focus();
    restoreSelection();
    document.execCommand("foreColor", false, textColor.value);
    updateRichNotes(activeInfoTopic, editor);
  });
  toolbar.appendChild(textColor);
  const highlight = document.createElement("input");
  highlight.type = "color";
  highlight.value = "#fff2a8";
  highlight.title = "Highlight colour";
  highlight.setAttribute("aria-label", "Highlight colour");
  highlight.addEventListener("pointerdown", rememberSelection);
  highlight.addEventListener("change", function () {
    editor.focus();
    restoreSelection();
    document.execCommand("hiliteColor", false, highlight.value);
    updateRichNotes(activeInfoTopic, editor);
  });
  toolbar.appendChild(highlight);
  const linkButton = makeInfoButton("Link", function () {
    const value = prompt("Website URL (https:// or http://):");
    const url = safeTopicUrl(value);
    if (!url) return;
    editor.focus();
    document.execCommand("createLink", false, url);
    editor.querySelectorAll("a").forEach(function (anchor) {
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
    });
    updateRichNotes(activeInfoTopic, editor);
  }, "topic-rich-tool");
  toolbar.appendChild(linkButton);
  editor.addEventListener("input", function () { updateRichNotes(activeInfoTopic, editor); });
  editor.addEventListener("paste", function (event) {
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain");
    document.execCommand("insertText", false, text);
  });
  editor.addEventListener("click", function (event) {
    if (event.target.closest("a")) event.preventDefault();
  });
  topicInfoContent.append(toolbar, editor);
}

function safeTopicUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch (err) {
    return "";
  }
}

function fileSizeLabel(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

async function optimizeTopicImage(file) {
  if (typeof createImageBitmap !== "function" ||
      !["image/jpeg", "image/png", "image/webp"].includes(file.type)) return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (err) {
    return file;
  }
  const maxSide = 2400;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 2 * 1024 * 1024) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    return file;
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const outputType = file.type === "image/png" ? "image/png" :
    file.type === "image/webp" ? "image/webp" : "image/jpeg";
  const blob = await new Promise(function (resolve) {
    canvas.toBlob(resolve, outputType, 0.9);
  });
  return blob || file;
}

async function addTopicFiles(topic, files, kind, message) {
  let errorMessage = "";
  for (const file of Array.from(files)) {
    try {
      const blob = kind === "image" ? await optimizeTopicImage(file) : file;
      const id = createTopicAssetId();
      const item = { id: id, name: file.name, type: blob.type || file.type || "application/octet-stream", size: blob.size, caption: "" };
      const list = kind === "image" ? topic.info.images : topic.info.files;
      list.push(item);
      topicAssetBlobs.set(topicAssetKey(topic.id, id), blob);
      if (store && projectId) await store.setTopicAsset(projectId, topic.id, id, blob);
    } catch (err) {
      console.error(err);
      errorMessage = "Couldn't add " + file.name + ". Check browser storage and try again.";
    }
  }
  scheduleSave();
  if (errorMessage) setStatus(errorMessage);
  if (activeInfoTopic === topic) {
    renderTopicInfo();
    const status = topicInfoContent.querySelector(".topic-info-status");
    if (status && errorMessage) status.textContent = errorMessage;
  }
}

function openTopicImagePreview(topic, item) {
  let dialog = document.getElementById("topicImagePreview");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "topicImagePreview";
    dialog.className = "topic-image-preview";
    document.body.appendChild(dialog);
  }
  dialog.replaceChildren();
  const close = makeInfoButton("Close", function () { dialog.close(); }, "topic-info-action");
  close.classList.add("topic-preview-close");
  const image = document.createElement("img");
  image.src = getTopicAssetUrl(topic.id, item.id);
  image.alt = item.caption || item.name;
  const caption = makeInfoElement("p", "", item.caption || item.name);
  dialog.append(close, image, caption);
  dialog.showModal();
  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) dialog.close();
  }, { once: true });
}

function reorderTopicImage(topic, index, offset) {
  const target = index + offset;
  if (target < 0 || target >= topic.info.images.length) return;
  const items = topic.info.images;
  [items[index], items[target]] = [items[target], items[index]];
  scheduleSave();
  renderTopicInfo();
}

function removeTopicAsset(topic, kind, item) {
  const list = kind === "image" ? topic.info.images : topic.info.files;
  const index = list.indexOf(item);
  if (index >= 0) list.splice(index, 1);
  const key = topicAssetKey(topic.id, item.id);
  const url = topicAssetUrls.get(key);
  if (url) URL.revokeObjectURL(url);
  topicAssetUrls.delete(key);
  topicAssetBlobs.delete(key);
  if (store && projectId) store.deleteTopicAsset(projectId, topic.id, item.id).catch(function (err) {
    console.error(err);
    setStatus("Couldn't remove the stored attachment.");
  });
  scheduleSave();
  renderTopicInfo();
}

function renderInfoImages(info) {
  const status = makeInfoElement("p", "topic-info-status");
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = "image/*";
  picker.multiple = true;
  picker.hidden = true;
  picker.addEventListener("change", function () {
    addTopicFiles(activeInfoTopic, picker.files, "image", status);
    picker.value = "";
  });
  topicInfoContent.appendChild(makeInfoButton("+ Add images", function () { picker.click(); }));
  topicInfoContent.append(picker, status);
  if (!info.images.length) {
    infoEmpty("Add images to keep visual references with this topic.");
    return;
  }
  const list = makeInfoElement("div", "topic-asset-list topic-image-list");
  info.images.forEach(function (item, index) {
    const card = makeInfoElement("article", "topic-image-item");
    const preview = makeInfoButton("", function () { openTopicImagePreview(activeInfoTopic, item); }, "topic-image-preview-button");
    const imageUrl = getTopicAssetUrl(activeInfoTopic.id, item.id);
    if (imageUrl) {
      const image = document.createElement("img");
      image.src = imageUrl;
      image.alt = item.caption || item.name;
      image.loading = "lazy";
      preview.appendChild(image);
    } else {
      preview.disabled = true;
      preview.textContent = "Unavailable";
    }
    const detail = makeInfoElement("div", "topic-asset-detail");
    const name = makeInfoElement("strong", "topic-asset-name", item.name);
    const caption = document.createElement("input");
    caption.type = "text";
    caption.maxLength = 1000;
    caption.placeholder = "Caption or description";
    caption.value = item.caption;
    caption.addEventListener("input", function () { item.caption = caption.value; scheduleSave(); });
    const controls = makeInfoElement("div", "topic-asset-controls");
    controls.append(
      makeInfoButton("↑", function () { reorderTopicImage(activeInfoTopic, index, -1); }, "topic-info-icon-btn"),
      makeInfoButton("↓", function () { reorderTopicImage(activeInfoTopic, index, 1); }, "topic-info-icon-btn"),
      makeInfoButton("Remove", function () { removeTopicAsset(activeInfoTopic, "image", item); }, "topic-info-remove")
    );
    detail.append(name, makeInfoElement("span", "topic-asset-meta", fileSizeLabel(item.size)), caption, controls);
    card.append(preview, detail);
    list.appendChild(card);
  });
  topicInfoContent.appendChild(list);
}

function renderInfoFiles(info) {
  const status = makeInfoElement("p", "topic-info-status");
  const picker = document.createElement("input");
  picker.type = "file";
  picker.multiple = true;
  picker.accept = ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain";
  picker.hidden = true;
  picker.addEventListener("change", function () {
    addTopicFiles(activeInfoTopic, picker.files, "file", status);
    picker.value = "";
  });
  topicInfoContent.appendChild(makeInfoButton("+ Add files", function () { picker.click(); }));
  topicInfoContent.append(picker, status);
  if (!info.files.length) {
    infoEmpty("Attach PDFs, Office documents, spreadsheets or text files to this topic.");
    return;
  }
  const list = makeInfoElement("div", "topic-asset-list");
  info.files.forEach(function (item) {
    const row = makeInfoElement("article", "topic-file-item");
    const icon = makeInfoElement("span", "topic-file-icon", (item.name.split(".").pop() || "FILE").slice(0, 4).toUpperCase());
    const detail = makeInfoElement("div", "topic-asset-detail");
    const url = getTopicAssetUrl(activeInfoTopic.id, item.id);
    const link = url ? makeInfoElement("a", "topic-file-link", item.name) :
      makeInfoElement("strong", "topic-asset-name", item.name + " (unavailable)");
    if (url) {
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.download = item.name;
    }
    const meta = makeInfoElement("span", "topic-asset-meta", url
      ? (item.type || "File") + " · " + fileSizeLabel(item.size)
      : "Open the project file again to restore this attachment.");
    const remove = makeInfoButton("Remove", function () { removeTopicAsset(activeInfoTopic, "file", item); }, "topic-info-remove");
    detail.append(link, meta);
    row.append(icon, detail, remove);
    list.appendChild(row);
  });
  topicInfoContent.appendChild(list);
}

function renderInfoLinks(info) {
  const form = makeInfoElement("form", "topic-link-form");
  const title = document.createElement("input");
  title.type = "text";
  title.maxLength = 255;
  title.placeholder = "Link title (optional)";
  title.setAttribute("aria-label", "Link title, optional");
  const url = document.createElement("input");
  url.type = "url";
  url.required = true;
  url.placeholder = "https://example.com";
  url.setAttribute("aria-label", "Website URL");
  const error = makeInfoElement("span", "topic-info-status");
  const submit = makeInfoElement("button", "topic-info-action", "Add link");
  submit.type = "submit";
  form.append(title, url, submit, error);
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    const validUrl = safeTopicUrl(url.value);
    if (!validUrl) {
      error.textContent = "Enter a valid http:// or https:// address.";
      return;
    }
    info.links.push({ id: createTopicAssetId(), url: validUrl, title: title.value.trim() });
    scheduleSave();
    renderTopicInfo();
  });
  topicInfoContent.appendChild(form);
  if (!info.links.length) {
    infoEmpty("Add useful websites and references for this topic.");
    return;
  }
  const list = makeInfoElement("div", "topic-asset-list");
  info.links.forEach(function (link) {
    const row = makeInfoElement("article", "topic-link-item");
    const detail = makeInfoElement("div", "topic-asset-detail");
    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.maxLength = 255;
    titleInput.placeholder = "Link title (optional)";
    titleInput.value = link.title;
    titleInput.setAttribute("aria-label", "Edit link title");
    titleInput.addEventListener("input", function () {
      link.title = titleInput.value;
      anchor.textContent = link.title || new URL(link.url).hostname;
      scheduleSave();
    });
    const urlInput = document.createElement("input");
    urlInput.type = "url";
    urlInput.value = link.url;
    urlInput.setAttribute("aria-label", "Edit website URL");
    const anchor = makeInfoElement("a", "topic-file-link", link.title || new URL(link.url).hostname);
    anchor.href = link.url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    const preview = makeInfoElement("span", "topic-asset-meta", new URL(link.url).hostname);
    const error = makeInfoElement("span", "topic-info-status");
    urlInput.addEventListener("change", function () {
      const validUrl = safeTopicUrl(urlInput.value);
      if (!validUrl) {
        error.textContent = "Enter a valid http:// or https:// address.";
        urlInput.value = link.url;
        return;
      }
      link.url = validUrl;
      urlInput.value = validUrl;
      anchor.href = validUrl;
      anchor.textContent = link.title || new URL(validUrl).hostname;
      preview.textContent = new URL(validUrl).hostname;
      error.textContent = "";
      scheduleSave();
    });
    const remove = makeInfoButton("Remove", function () {
      info.links.splice(info.links.indexOf(link), 1);
      scheduleSave();
      renderTopicInfo();
    }, "topic-info-remove");
    detail.append(titleInput, urlInput, anchor, preview, error);
    row.append(detail, remove);
    list.appendChild(row);
  });
  topicInfoContent.appendChild(list);
}

function renderInfoChecklist(info) {
  const completed = info.checklist.filter(function (item) { return item.checked; }).length;
  topicInfoContent.appendChild(makeInfoElement("p", "topic-info-progress", completed + " of " + info.checklist.length + " complete"));
  const list = makeInfoElement("div", "topic-checklist");
  info.checklist.forEach(function (item) {
    const row = makeInfoElement("div", "topic-checklist-row");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = item.checked;
    checkbox.setAttribute("aria-label", "Mark " + (item.text || "checklist item") + " complete");
    checkbox.addEventListener("change", function () {
      item.checked = checkbox.checked;
      scheduleSave();
      renderTopicInfo();
    });
    const text = document.createElement("input");
    text.type = "text";
    text.maxLength = 1000;
    text.placeholder = "Checklist item";
    text.value = item.text;
    text.addEventListener("input", function () { item.text = text.value; scheduleSave(); });
    const remove = makeInfoButton("×", function () {
      info.checklist.splice(info.checklist.indexOf(item), 1);
      scheduleSave();
      renderTopicInfo();
    }, "topic-info-icon-btn");
    remove.setAttribute("aria-label", "Remove checklist item");
    row.append(checkbox, text, remove);
    list.appendChild(row);
  });
  topicInfoContent.appendChild(list);
  topicInfoContent.appendChild(makeInfoButton("+ Add checklist item", function () {
    info.checklist.push({ id: createTopicAssetId(), text: "", checked: false });
    scheduleSave();
    renderTopicInfo();
    const inputs = topicInfoContent.querySelectorAll(".topic-checklist-row input[type='text']");
    if (inputs.length) inputs[inputs.length - 1].focus();
  }));
  if (!info.checklist.length) infoEmpty("Add tasks and track progress for this topic.");
}

const LATEX_SYMBOLS = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", theta: "θ", lambda: "λ", mu: "μ",
  pi: "π", sigma: "σ", omega: "ω", Delta: "Δ", Omega: "Ω", times: "×", cdot: "·",
  pm: "±", le: "≤", ge: "≥", neq: "≠", infty: "∞", degree: "°"
};

function latexGroup(source, start) {
  if (source[start] !== "{") return { value: source[start] || "", next: start + 1 };
  let depth = 1;
  let index = start + 1;
  while (index < source.length && depth) {
    if (source[index] === "{") depth++;
    else if (source[index] === "}") depth--;
    index++;
  }
  return { value: source.slice(start + 1, depth ? source.length : index - 1), next: index };
}

function latexFragment(source) {
  const fragment = document.createDocumentFragment();
  let text = "";
  const flush = function () {
    if (text) fragment.appendChild(document.createTextNode(text));
    text = "";
  };
  for (let i = 0; i < source.length;) {
    if (source.slice(i, i + 5) === "\\frac") {
      flush();
      const numerator = latexGroup(source, i + 5);
      const denominator = latexGroup(source, numerator.next);
      const fraction = makeInfoElement("span", "topic-equation-fraction");
      fraction.append(makeInfoElement("span", "topic-equation-numerator"), makeInfoElement("span", "topic-equation-denominator"));
      fraction.children[0].appendChild(latexFragment(numerator.value));
      fraction.children[1].appendChild(latexFragment(denominator.value));
      fragment.appendChild(fraction);
      i = denominator.next;
      continue;
    }
    if (source.slice(i, i + 5) === "\\sqrt") {
      flush();
      const group = latexGroup(source, i + 5);
      const root = makeInfoElement("span", "topic-equation-root", "√");
      root.appendChild(latexFragment(group.value));
      fragment.appendChild(root);
      i = group.next;
      continue;
    }
    if (source[i] === "^" || source[i] === "_") {
      flush();
      const group = latexGroup(source, i + 1);
      const marker = document.createElement(source[i] === "^" ? "sup" : "sub");
      marker.appendChild(latexFragment(group.value));
      fragment.appendChild(marker);
      i = group.next;
      continue;
    }
    if (source[i] === "\\") {
      const match = source.slice(i + 1).match(/^[A-Za-z]+/);
      if (match) {
        flush();
        const command = match[0];
        text += LATEX_SYMBOLS[command] || command;
        i += command.length + 1;
        continue;
      }
    }
    text += source[i++];
  }
  flush();
  return fragment;
}

function renderEquationPreview(source) {
  const preview = makeInfoElement("div", "topic-equation-preview");
  preview.appendChild(latexFragment(source || "Equation preview"));
  return preview;
}

function renderInfoEquations(info) {
  const add = makeInfoButton("+ Add equation", function () {
    info.equations.push({ id: createTopicAssetId(), source: "" });
    scheduleSave();
    renderTopicInfo();
  });
  topicInfoContent.appendChild(add);
  if (!info.equations.length) infoEmpty("Enter LaTeX-style expressions using fractions, powers and subscripts.");
  info.equations.forEach(function (equation) {
    const card = makeInfoElement("article", "topic-equation-item");
    const input = document.createElement("textarea");
    input.rows = 2;
    input.placeholder = "e.g. \\frac{a}{b} + x^{2}";
    input.value = equation.source;
    const preview = renderEquationPreview(equation.source);
    input.addEventListener("input", function () {
      equation.source = input.value;
      preview.replaceChildren(latexFragment(equation.source || "Equation preview"));
      scheduleSave();
    });
    card.append(input, preview, makeInfoButton("Remove", function () {
      info.equations.splice(info.equations.indexOf(equation), 1);
      scheduleSave();
      renderTopicInfo();
    }, "topic-info-remove"));
    topicInfoContent.appendChild(card);
  });
}

function renderInfoTables(info) {
  topicInfoContent.appendChild(makeInfoButton("+ Add table", function () {
    info.tables.push({
      id: createTopicAssetId(),
      title: "New table",
      rows: [["", ""], ["", ""]]
    });
    scheduleSave();
    renderTopicInfo();
  }));
  if (!info.tables.length) infoEmpty("Create a table for structured topic information.");
  info.tables.forEach(function (table) {
    const card = makeInfoElement("article", "topic-table-card");
    const heading = document.createElement("input");
    heading.type = "text";
    heading.maxLength = 255;
    heading.value = table.title;
    heading.setAttribute("aria-label", "Table title");
    heading.addEventListener("input", function () { table.title = heading.value; scheduleSave(); });
    card.appendChild(heading);
    const tableElement = document.createElement("table");
    tableElement.className = "topic-editable-table";
    const width = Math.max(1, ...table.rows.map(function (row) { return row.length; }));
    table.rows.forEach(function (row, rowIndex) {
      const tr = document.createElement("tr");
      for (let column = 0; column < width; column++) {
        const cell = document.createElement("td");
        const input = document.createElement("input");
        input.type = "text";
        input.maxLength = 2000;
        input.value = row[column] || "";
        input.setAttribute("aria-label", "Row " + (rowIndex + 1) + ", column " + (column + 1));
        input.addEventListener("input", function () {
          while (row.length <= column) row.push("");
          row[column] = input.value;
          scheduleSave();
        });
        cell.appendChild(input);
        tr.appendChild(cell);
      }
      tableElement.appendChild(tr);
    });
    const controls = makeInfoElement("div", "topic-table-controls");
    controls.append(
      makeInfoButton("+ Row", function () {
        table.rows.push(new Array(width).fill(""));
        scheduleSave();
        renderTopicInfo();
      }, "topic-info-action"),
      makeInfoButton("− Row", function () {
        if (table.rows.length > 1) table.rows.pop();
        scheduleSave();
        renderTopicInfo();
      }, "topic-info-action"),
      makeInfoButton("+ Column", function () {
        table.rows.forEach(function (row) { row.push(""); });
        scheduleSave();
        renderTopicInfo();
      }, "topic-info-action"),
      makeInfoButton("− Column", function () {
        if (width > 1) table.rows.forEach(function (row) { row.pop(); });
        scheduleSave();
        renderTopicInfo();
      }, "topic-info-action"),
      makeInfoButton("Remove table", function () {
        info.tables.splice(info.tables.indexOf(table), 1);
        scheduleSave();
        renderTopicInfo();
      }, "topic-info-remove")
    );
    card.append(tableElement, controls);
    topicInfoContent.appendChild(card);
  });
}

function blobToDataUrl(blob) {
  return new Promise(function (resolve, reject) {
    const reader = new FileReader();
    reader.onload = function () { resolve(reader.result); };
    reader.onerror = function () { reject(reader.error || new Error("Couldn't read an attachment")); };
    reader.readAsDataURL(blob);
  });
}

async function exportTopicAssets() {
  const records = getTopicAssetRecords();
  const exported = [];
  for (const record of records) {
    exported.push({
      topicId: record.topicId,
      assetId: record.assetId,
      dataUrl: await blobToDataUrl(record.blob)
    });
  }
  return exported;
}

async function importTopicAssets(items) {
  if (!Array.isArray(items)) throw new Error("Invalid topic assets");
  const records = [];
  for (const item of items) {
    if (!item || item.topicId == null || !/^[a-zA-Z0-9_-]{1,128}$/.test(String(item.assetId || "")) ||
        typeof item.dataUrl !== "string" || !item.dataUrl.startsWith("data:")) {
      throw new Error("Invalid topic attachment data");
    }
    const response = await fetch(item.dataUrl);
    if (!response.ok) throw new Error("Couldn't read an attachment");
    records.push({ topicId: String(item.topicId), assetId: String(item.assetId), blob: await response.blob() });
  }
  return records;
}
