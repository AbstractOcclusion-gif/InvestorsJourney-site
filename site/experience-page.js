// The "Explore in 3D" page: loads the viewer (experience/index.html) in a frame, in the page's language, with a loader
// until the viewer reports valley:ready, and a fallback if it reports valley:error or never answers.
(function () {
  "use strict";

  const LOAD_TIMEOUT_MS = 30000;
  const SENSE_ROTATE_MS = 2600;
  // ?dev=1 on the page turns on the viewer's dev tools; test flags in the hash (#stats, #low…) are the viewer's too.
  const DEV_PARAM = "dev";
  const LANGUAGE_PARAM = "lang";

  const stage = document.getElementById("stage");
  const overlay = document.getElementById("overlay");
  const loaderView = document.getElementById("loaderView");
  const errorView = document.getElementById("errorView");
  const senseLine = document.getElementById("senseLine");
  const senseLines = JSON.parse(document.getElementById("senseLines").textContent);

  function rotateSenseLines() {
    let index = 0;
    return setInterval(() => {
      index = (index + 1) % senseLines.length;
      senseLine.textContent = senseLines[index];
    }, SENSE_ROTATE_MS);
  }

  function viewerUrl() {
    const url = new URL(stage.dataset.buildUrl, location.href);
    url.searchParams.set(LANGUAGE_PARAM, stage.dataset.language);
    if (new URLSearchParams(location.search).get(DEV_PARAM) === "1") url.searchParams.set(DEV_PARAM, "1");
    url.hash = location.hash;
    return url;
  }

  const url = viewerUrl();
  document.getElementById("openDirect").href = url.href;
  const senseTimer = rotateSenseLines();

  const frame = document.createElement("iframe");
  frame.src = url.href;
  frame.title = stage.dataset.frameTitle;
  frame.allow = "autoplay; fullscreen; xr-spatial-tracking; accelerometer; gyroscope";
  frame.allowFullscreen = true;

  function finish(ready) {
    clearInterval(senseTimer);
    clearTimeout(timeout);
    window.removeEventListener("message", onViewerStatus);
    if (ready) {
      overlay.classList.add("hidden");
      return;
    }
    loaderView.hidden = true;
    errorView.hidden = false;
  }
  function onViewerStatus(event) {
    if (event.source !== frame.contentWindow || event.origin !== url.origin) return;
    if (event.data?.type === "valley:ready") finish(true);
    if (event.data?.type === "valley:error") finish(false);
  }
  const timeout = setTimeout(() => finish(false), LOAD_TIMEOUT_MS);
  window.addEventListener("message", onViewerStatus);
  stage.insertBefore(frame, overlay);
})();
