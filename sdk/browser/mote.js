/*!
 * Mote browser SDK v0.2.0
 * A tiny, dependency-free helper for calling the Mote API and mounting an embed.
 */
(function (global) {
  "use strict";

  var VERSION = "0.2.0";
  var IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
  var defaultOrigin = null;

  function normalizeOrigin(origin) {
    if (!origin) return null;
    var base = global.location && global.location.href ? global.location.href : undefined;
    return new URL(String(origin), base).origin;
  }

  function resolveOrigin(origin) {
    var value = origin || defaultOrigin;
    if (value) return normalizeOrigin(value);
    if (
      global.location &&
      (global.location.protocol === "http:" || global.location.protocol === "https:")
    ) {
      return global.location.origin;
    }
    throw new Error(
      '请提供 Mote 服务地址，例如 { origin: "http://127.0.0.1:4317" }。',
    );
  }

  async function readResponse(response) {
    var payload = null;
    if ((response.headers.get("content-type") || "").indexOf("application/json") !== -1) {
      try {
        payload = await response.json();
      } catch (_error) {
        payload = null;
      }
    }
    if (!response.ok) {
      var error = new Error(
        (payload && payload.error && payload.error.message) ||
          "Mote 请求失败（HTTP " + response.status + "）。",
      );
      error.status = response.status;
      error.code = payload && payload.error ? payload.error.code : "";
      throw error;
    }
    return payload;
  }

  async function requestJson(url, options) {
    var response;
    try {
      response = await fetch(url, options);
    } catch (cause) {
      var error = new Error(
        "无法连接 Mote 服务。请确认它已经启动，并检查 origin 是否填写正确。",
      );
      error.cause = cause;
      throw error;
    }
    return readResponse(response);
  }

  function jsonRequest(method, body) {
    return {
      method: method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body === undefined ? {} : body),
    };
  }

  async function createScene(scene, options) {
    options = options || {};
    var base = resolveOrigin(options.origin);
    var payload = await requestJson(
      base + "/api/v1/scenes",
      jsonRequest("POST", scene || {}),
    );
    return payload.scene;
  }

  async function getScene(sceneId, options) {
    options = options || {};
    var base = resolveOrigin(options.origin);
    var payload = await requestJson(
      base + "/api/v1/scenes/" + encodeURIComponent(sceneId),
      { cache: "no-store" },
    );
    return payload.scene;
  }

  async function updateScene(sceneId, patch, options) {
    options = options || {};
    var base = resolveOrigin(options.origin);
    var payload = await requestJson(
      base + "/api/v1/scenes/" + encodeURIComponent(sceneId),
      jsonRequest("PATCH", patch || {}),
    );
    return payload.scene;
  }

  async function deleteScene(sceneId, options) {
    options = options || {};
    var base = resolveOrigin(options.origin);
    await requestJson(base + "/api/v1/scenes/" + encodeURIComponent(sceneId), {
      method: "DELETE",
    });
  }

  async function uploadImage(image, options) {
    options = options || {};
    if (!(image instanceof Blob)) {
      throw new Error("uploadImage 需要一个 File 或 Blob 图片对象。");
    }
    var type = options.contentType || image.type;
    if (IMAGE_TYPES.indexOf(type) === -1) {
      throw new Error("只支持 PNG、JPEG、WebP 或 GIF 图片。");
    }
    var base = resolveOrigin(options.origin);
    var payload = await requestJson(base + "/api/v1/assets", {
      method: "POST",
      headers: { "Content-Type": type },
      body: await image.arrayBuffer(),
    });
    return payload.asset;
  }

  function cssSize(value) {
    return typeof value === "number" ? value + "px" : String(value);
  }

  /**
   * Mount an embed. `embedUrlOrId` can be the embedUrl returned by createScene
   * or just the sc_... scene id (pass options.origin in that case).
   */
  function mount(target, embedUrlOrId, options) {
    options = options || {};
    var doc = global.document;
    if (!doc) throw new Error("Mote.mount 只能在浏览器页面中使用。");
    var container = typeof target === "string" ? doc.querySelector(target) : target;
    if (!container) throw new Error("找不到要放置画布的页面元素：" + target);
    var win = doc.defaultView || global;

    var embedUrl = String(embedUrlOrId);
    if (/^sc_[a-f0-9]{12}$/.test(embedUrl)) {
      embedUrl = resolveOrigin(options.origin) + "/embed/" + embedUrl;
    } else {
      try {
        embedUrl = new URL(embedUrl, doc.baseURI).href;
      } catch (_error) {
        throw new Error("嵌入地址无效。");
      }
    }
    var expectedOrigin = new URL(embedUrl).origin;
    var postTarget = expectedOrigin && expectedOrigin !== "null" ? expectedOrigin : "*";

    var iframe = doc.createElement("iframe");
    iframe.setAttribute("title", options.title || "Mote 粒子动画");
    iframe.setAttribute("loading", options.lazy === true ? "lazy" : "eager");
    iframe.setAttribute("allowtransparency", "true");
    iframe.style.display = "block";
    iframe.style.width = cssSize(options.width === undefined ? "100%" : options.width);
    iframe.style.border = "0";
    iframe.style.borderRadius = cssSize(
      options.borderRadius === undefined ? "0" : options.borderRadius,
    );
    if (options.height !== undefined) {
      iframe.style.height = cssSize(options.height);
    } else {
      iframe.style.aspectRatio = String(options.aspectRatio || "16 / 9");
    }
    if (options.className) iframe.className = String(options.className);

    var destroyed = false;
    var settled = false;
    var readyResolve;
    var readyReject;
    var requestCounter = 0;
    var pending = new Map();
    var timeoutId = null;

    var ready = new Promise(function (resolve, reject) {
      readyResolve = resolve;
      readyReject = reject;
    });
    // Callers may use mount() without awaiting ready. Mark the rejection as
    // handled so a failed embed does not also surface as an unhandled rejection;
    // awaiting ready still receives the error.
    ready.catch(function () {});

    function settleReady(error, value) {
      if (settled || destroyed) return;
      settled = true;
      if (timeoutId) win.clearTimeout(timeoutId);
      if (error) readyReject(error);
      else readyResolve(value);
    }

    function onMessage(event) {
      if (event.source !== iframe.contentWindow) return;
      if (expectedOrigin && expectedOrigin !== "null" && event.origin !== expectedOrigin) return;
      var data = event.data;
      if (!data || typeof data !== "object") return;

      if (data.type === "mote:ready") {
        settleReady(null, data);
        return;
      }
      if (data.type === "mote:sceneChanged") {
        var changed = pending.get(data.requestId);
        if (changed) {
          pending.delete(data.requestId);
          changed.resolve(data);
        }
        return;
      }
      if (data.type === "mote:error") {
        var error = new Error(data.message || "Mote 场景出错了。");
        error.code = data.code;
        var waiting = pending.get(data.requestId);
        if (waiting) {
          pending.delete(data.requestId);
          waiting.reject(error);
        }
        if (!settled) settleReady(error);
        if (typeof options.onError === "function") options.onError(error, data);
      }
    }

    win.addEventListener("message", onMessage);
    timeoutId = win.setTimeout(function () {
      settleReady(
        new Error(
          "等待 Mote 场景加载超时。请确认嵌入地址可访问，并且 Mote 服务正在运行。",
        ),
      );
    }, options.timeoutMs === undefined ? 20000 : options.timeoutMs);

    iframe.src = embedUrl;
    container.appendChild(iframe);

    function send(type, payload) {
      if (destroyed) return false;
      var frameWindow = iframe.contentWindow;
      if (!frameWindow) return false;
      frameWindow.postMessage(Object.assign({ type: type }, payload || {}), postTarget);
      return true;
    }

    function request(type, payload) {
      return new Promise(function (resolve, reject) {
        var requestId = "mote-" + Date.now() + "-" + ++requestCounter;
        pending.set(requestId, { resolve: resolve, reject: reject });
        if (!send(type, Object.assign({ requestId: requestId }, payload || {}))) {
          pending.delete(requestId);
          reject(new Error("嵌入画布还没有准备好。"));
        }
      });
    }

    var controller = {
      iframe: iframe,
      ready: ready,
      send: send,
      pause: function () {
        return send("mote:pause");
      },
      play: function () {
        return send("mote:play");
      },
      replay: function () {
        return send("mote:replay");
      },
      setScene: async function (scene) {
        await ready;
        return request("mote:setScene", { scene: scene });
      },
      destroy: function () {
        if (destroyed) return;
        if (timeoutId) win.clearTimeout(timeoutId);
        win.removeEventListener("message", onMessage);
        pending.forEach(function (entry) {
          entry.reject(new Error("嵌入画布已被移除。"));
        });
        pending.clear();
        if (!settled) settleReady(new Error("嵌入画布在准备好之前已被移除。"));
        destroyed = true;
        iframe.remove();
      },
    };
    return controller;
  }

  var api = {
    version: VERSION,
    configure: function (options) {
      options = options || {};
      if (options.origin !== undefined) defaultOrigin = normalizeOrigin(options.origin);
      return api;
    },
    createScene: createScene,
    getScene: getScene,
    updateScene: updateScene,
    deleteScene: deleteScene,
    uploadImage: uploadImage,
    mount: mount,
  };

  global.Mote = api;
})(typeof window !== "undefined" ? window : globalThis);
