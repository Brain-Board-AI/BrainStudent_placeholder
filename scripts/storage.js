// Shared storage for projects. The editor and the dashboard both use it.
// Everything lives in the browser's built-in IndexedDB database.
const BoardStore = (function () {
  const DB_NAME = "study-board-v2";
  const DB_VERSION = 3;
  let db = null;

  function open() {
    if (db) return Promise.resolve(db);
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error("IndexedDB not available")); return; }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        const d = req.result;
        if (!d.objectStoreNames.contains("projects")) {
          d.createObjectStore("projects", { keyPath: "id" }); // name, dates, size and preview of each project
        }
        if (!d.objectStoreNames.contains("layouts")) {
          d.createObjectStore("layouts"); // each project's board layout, keyed by project id
        }
        if (!d.objectStoreNames.contains("images")) {
          d.createObjectStore("images"); // each project's images, keyed by "projectId:cardId"
        }
        if (!d.objectStoreNames.contains("quizProgress")) {
          d.createObjectStore("quizProgress", { keyPath: "projectId" });
        }
        if (!d.objectStoreNames.contains("topicAssets")) {
          d.createObjectStore("topicAssets"); // image/file blobs, keyed by "projectId:topicId:assetId"
        }
      };
      req.onsuccess = function () { db = req.result; resolve(db); };
      req.onerror = function () { reject(req.error); };
    });
  }

  // runs some work inside one transaction and resolves once it has fully completed
  function run(storeNames, mode, work) {
    return open().then(function (d) {
      return new Promise(function (resolve, reject) {
        const tx = d.transaction(storeNames, mode);
        let result;
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error); };
        work(tx, function (value) { result = value; });
      });
    });
  }

  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  // project ids only ever contain letters, numbers and dashes
  function isValidId(id) {
    return typeof id === "string" && /^[a-z0-9-]{1,64}$/i.test(id);
  }

  function imageRange(id) {
    return IDBKeyRange.bound(id + ":", id + ":\uffff");
  }

  function topicAssetRange(id) {
    return IDBKeyRange.bound(id + ":", id + ":\uffff");
  }

  function singleTopicAssetRange(id, topicId) {
    const prefix = id + ":" + topicId + ":";
    return IDBKeyRange.bound(prefix, prefix + "\uffff");
  }

  // marks a project as just edited and records its size
  function touch(store, id, bytes) {
    store.get(id).onsuccess = function (e) {
      const project = e.target.result;
      if (!project) return;
      project.updated = Date.now();
      if (typeof bytes === "number") project.bytes = bytes;
      store.put(project);
    };
  }

  function listProjects() {
    return run("projects", "readonly", function (tx, done) {
      tx.objectStore("projects").getAll().onsuccess = function (e) {
        done(e.target.result.sort(function (a, b) { return b.updated - a.updated; }));
      };
    });
  }

  function getProject(id) {
    return run("projects", "readonly", function (tx, done) {
      tx.objectStore("projects").get(id).onsuccess = function (e) {
        done(e.target.result || null);
      };
    });
  }

  // kind is the type of project the user picked: "mindmap", "study", "plan" or "blank"
  function createProject(name, kind) {
    const now = Date.now();
    const project = {
      id: newId(),
      name: name || "Untitled project",
      kind: kind || "mindmap",
      created: now,
      updated: now,
      bytes: 0
    };
    return run("projects", "readwrite", function (tx, done) {
      tx.objectStore("projects").put(project);
      done(project);
    });
  }

  function renameProject(id, name) {
    return run("projects", "readwrite", function (tx) {
      const store = tx.objectStore("projects");
      store.get(id).onsuccess = function (e) {
        const project = e.target.result;
        if (!project) return;
        project.name = name;
        project.updated = Date.now();
        store.put(project);
      };
    });
  }

  function deleteProject(id) {
    return run(["projects", "layouts", "images", "quizProgress", "topicAssets"], "readwrite", function (tx) {
      tx.objectStore("projects").delete(id);
      tx.objectStore("layouts").delete(id);
      tx.objectStore("images").delete(imageRange(id));
      tx.objectStore("quizProgress").delete(id);
      tx.objectStore("topicAssets").delete(imageRange(id));
    });
  }

  function saveLayout(id, layout, bytes, topicAssets) {
    return run(["projects", "layouts", "topicAssets"], "readwrite", function (tx) {
      tx.objectStore("layouts").put(layout, id);
      if (Array.isArray(topicAssets)) {
        const assets = tx.objectStore("topicAssets");
        assets.delete(topicAssetRange(id));
        for (const asset of topicAssets) {
          assets.put(asset.blob, id + ":" + asset.topicId + ":" + asset.assetId);
        }
      }
      touch(tx.objectStore("projects"), id, bytes);
    });
  }

  // saves (or clears) the small preview picture shown on the dashboard.
  // Pass a data URL to save one, or null to remove it. This doesn't change the "last edited" time.
  function setThumbnail(id, thumb) {
    return run("projects", "readwrite", function (tx) {
      const store = tx.objectStore("projects");
      store.get(id).onsuccess = function (e) {
        const project = e.target.result;
        if (!project) return;
        if (typeof thumb === "string") {
          project.thumb = thumb;
        } else {
          delete project.thumb;
        }
        store.put(project);
      };
    });
  }

  function getLayout(id) {
    return run("layouts", "readonly", function (tx, done) {
      tx.objectStore("layouts").get(id).onsuccess = function (e) {
        done(e.target.result || null);
      };
    });
  }

  function getQuizProgress(id) {
    return run("quizProgress", "readonly", function (tx, done) {
      tx.objectStore("quizProgress").get(id).onsuccess = function (e) {
        done(e.target.result || { projectId: id, questions: {} });
      };
    });
  }

  function saveQuizProgress(id, progress) {
    return run("quizProgress", "readwrite", function (tx) {
      tx.objectStore("quizProgress").put({
        projectId: id,
        questions: progress.questions || {},
        updated: Date.now()
      });
    });
  }

  // returns an object of { cardId: imageDataUrl } for one project
  function getImages(id) {
    return run("images", "readonly", function (tx, done) {
      const images = {};
      tx.objectStore("images").openCursor(imageRange(id)).onsuccess = function (e) {
        const cursor = e.target.result;
        if (cursor) {
          images[cursor.key.slice(id.length + 1)] = cursor.value;
          cursor.continue();
        } else {
          done(images);
        }
      };
    });
  }

  function setImage(id, cardId, dataUrl) {
    return run("images", "readwrite", function (tx) {
      tx.objectStore("images").put(dataUrl, id + ":" + cardId);
    });
  }

  function deleteImage(id, cardId) {
    return run("images", "readwrite", function (tx) {
      tx.objectStore("images").delete(id + ":" + cardId);
    });
  }

  function getTopicAssets(id) {
    return run("topicAssets", "readonly", function (tx, done) {
      const assets = [];
      tx.objectStore("topicAssets").openCursor(topicAssetRange(id)).onsuccess = function (e) {
        const cursor = e.target.result;
        if (cursor) {
          const parts = cursor.key.slice(id.length + 1).split(":");
          if (parts.length >= 2) {
            assets.push({
              topicId: parts.shift(),
              assetId: parts.join(":"),
              blob: cursor.value
            });
          }
          cursor.continue();
        } else {
          done(assets);
        }
      };
    });
  }

  function setTopicAsset(id, topicId, assetId, blob) {
    return run("topicAssets", "readwrite", function (tx) {
      tx.objectStore("topicAssets").put(blob, id + ":" + topicId + ":" + assetId);
    });
  }

  function deleteTopicAsset(id, topicId, assetId) {
    return run("topicAssets", "readwrite", function (tx) {
      tx.objectStore("topicAssets").delete(id + ":" + topicId + ":" + assetId);
    });
  }

  function deleteTopicAssets(id, topicId) {
    return run("topicAssets", "readwrite", function (tx) {
      tx.objectStore("topicAssets").delete(singleTopicAssetRange(id, topicId));
    });
  }

  // replaces a project's layout and all of its images in one go
  function replaceContents(id, layout, images, bytes, topicAssets) {
    return run(["projects", "layouts", "images", "topicAssets"], "readwrite", function (tx) {
      const imageStore = tx.objectStore("images");
      imageStore.delete(imageRange(id));
      for (const cardId in images) {
        imageStore.put(images[cardId], id + ":" + cardId);
      }
      if (Array.isArray(topicAssets)) {
        const assetStore = tx.objectStore("topicAssets");
        assetStore.delete(topicAssetRange(id));
        for (const asset of topicAssets) {
          assetStore.put(asset.blob, id + ":" + asset.topicId + ":" + asset.assetId);
        }
      }
      tx.objectStore("layouts").put(layout, id);
      touch(tx.objectStore("projects"), id, bytes);
    });
  }

  return {
    open: open,
    isValidId: isValidId,
    listProjects: listProjects,
    getProject: getProject,
    createProject: createProject,
    renameProject: renameProject,
    deleteProject: deleteProject,
    saveLayout: saveLayout,
    setThumbnail: setThumbnail,
    getLayout: getLayout,
    getQuizProgress: getQuizProgress,
    saveQuizProgress: saveQuizProgress,
    getImages: getImages,
    setImage: setImage,
    deleteImage: deleteImage,
    getTopicAssets: getTopicAssets,
    setTopicAsset: setTopicAsset,
    deleteTopicAsset: deleteTopicAsset,
    deleteTopicAssets: deleteTopicAssets,
    replaceContents: replaceContents
  };
})();