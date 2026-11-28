// Shared UI behaviour for the prototype pages.
(function () {
  "use strict";

  const SCROLL_THRESHOLD_PX = 40;
  const REVEAL_THRESHOLD = 0.15;
  // Read by the root index.html to send a returning visitor to the language they picked.
  const LANGUAGE_STORAGE_KEY = "site-language";

  document.querySelectorAll("a[data-language]").forEach((link) => {
    link.addEventListener("click", () => {
      try {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, link.dataset.language);
      } catch {
        // Storage blocked: the root page then follows the browser's language.
      }
    });
  });

  // Until the server batch: the contact form opens the visitor's email app with the message ready, addressed to Rose.
  const contactForm = document.getElementById("contactForm");
  if (contactForm) {
    contactForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const field = (id) => document.getElementById(id).value.trim();
      const subject = field("contactTopic") || document.title;
      const body = [field("contactMessage"), "", field("contactName"), field("contactEmail")].join("\n");
      window.location.href = "mailto:" + contactForm.dataset.mailto
        + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
    });
  }

  const header = document.getElementById("hdr");
  if (header && !header.classList.contains("solid")) {
    const syncHeader = () =>
      header.classList.toggle("scrolled", window.scrollY > SCROLL_THRESHOLD_PX);
    syncHeader();
    window.addEventListener("scroll", syncHeader, { passive: true });
  }

  // Test flags in the hash (#stats, #low…) follow the visitor from page to page.
  if (location.hash) {
    document.querySelectorAll('a[href$=".html"]').forEach((link) => { link.hash = location.hash; });
  }

  const menu = document.getElementById("menu");
  const page = document.documentElement;
  const inFullscreenView = window.frameElement?.hasAttribute("data-site-fullscreen-view");
  const fullscreenDocument = inFullscreenView ? window.parent.document : document;
  let fullscreenView;

  if (menu && (inFullscreenView || (document.fullscreenEnabled && page.requestFullscreen))) {
    const fullscreenButton = document.createElement("button");
    fullscreenButton.type = "button";
    fullscreenButton.className = "site-fullscreen";
    const syncFullscreen = () => {
      fullscreenButton.textContent = fullscreenDocument.fullscreenElement ? menu.dataset.fullscreenExit : menu.dataset.fullscreen;
    };
    fullscreenButton.addEventListener("click", async () => {
      try {
        if (fullscreenDocument.fullscreenElement) {
          await fullscreenDocument.exitFullscreen();
          return;
        }

        const shell = document.createElement("div");
        shell.className = "site-fullscreen-shell";
        document.body.append(shell);
        try {
          await shell.requestFullscreen();
        } catch (error) {
          shell.remove();
          throw error;
        }

        if (document.fullscreenElement !== shell) {
          shell.remove();
          return;
        }
        fullscreenView = document.createElement("iframe");
        fullscreenView.dataset.siteFullscreenView = "";
        fullscreenView.title = "Source de la Tranquillité";
        fullscreenView.allowFullscreen = true;
        fullscreenView.src = window.location.href;
        shell.append(fullscreenView);
        for (const child of [...document.body.children]) {
          if (child !== shell) child.remove();
        }
      } catch {
        fullscreenButton.textContent = menu.dataset.fullscreenUnavailable;
      }
    });
    if (!inFullscreenView) document.addEventListener("fullscreenchange", syncFullscreen);
    syncFullscreen();
    menu.append(fullscreenButton);
  }

  if (!inFullscreenView) {
    document.addEventListener("fullscreenchange", () => {
      if (!fullscreenView || document.fullscreenElement) return;
      let returnUrl = fullscreenView.src;
      try {
        const current = fullscreenView.contentWindow.location;
        if (current.origin === window.location.origin) returnUrl = current.href;
      } catch {
        // Cross-origin pages cannot be read from the full-screen view.
      }
      window.location.replace(returnUrl);
    });
  }

  const toggle = document.getElementById("navToggle");
  if (menu && toggle) {
    toggle.addEventListener("click", () => menu.classList.toggle("open"));
    menu.querySelectorAll("a").forEach((link) =>
      link.addEventListener("click", () => menu.classList.remove("open"))
    );
  }

  const revealItems = document.querySelectorAll(".reveal");
  if (revealItems.length) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("in");
          observer.unobserve(entry.target);
        });
      },
      { threshold: REVEAL_THRESHOLD }
    );
    revealItems.forEach((item) => observer.observe(item));
  }
})();
