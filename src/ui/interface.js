import { icon, labelButton } from "./icons.js";
import { destinations } from "./shell.js";

export function createInterface({ getIdentity, getProfile }) {
  const content = document.querySelector("#content");
  const orbit = document.querySelector("#orbit-dialog");
  let current = null;
  const reduced = () =>
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const motions = new WeakMap();
  function animate(element, frames, options = {}) {
    if (
      !element?.animate ||
      reduced() ||
      !element.isConnected ||
      (element.checkVisibility && !element.checkVisibility())
    )
      return;
    motions.get(element)?.cancel();
    const animation = element.animate(frames, {
      duration: 230,
      easing: "cubic-bezier(.2,.8,.2,1)",
      ...options,
    });
    motions.set(element, animation);
    // Release compositor effects explicitly, including after a modal closes.
    animation.finished
      .then(() => {
        if (motions.get(element) !== animation) return;
        animation.cancel();
        motions.delete(element);
      })
      .catch(() => {});
    return animation;
  }
  function closeOrbit() {
    motions.get(orbit)?.cancel();
    if (orbit.open) orbit.close();
  }
  function afterOrbit(action) {
    const wasOpen = orbit.open;
    closeOrbit();
    // Let the browser release the modal's inert layer before animating new content.
    if (wasOpen && window.requestAnimationFrame) {
      requestAnimationFrame(() => requestAnimationFrame(action));
    } else action();
  }
  function go(view, focus = true) {
    afterOrbit(() => {
      document.querySelector(`.nav[data-view="${view}"]`)?.click();
      if (focus) content.focus({ preventScroll: true });
      if (view === "discover")
        document.querySelector("#search-input")?.focus({ preventScroll: true });
      window.scrollTo?.({ top: 0, behavior: reduced() ? "instant" : "smooth" });
    });
  }
  document.addEventListener("click", (event) => {
    if (event.target.closest(".skip-link")) {
      event.preventDefault();
      content.focus({ preventScroll: true });
      content.scrollIntoView?.({
        block: "start",
        behavior: reduced() ? "instant" : "smooth",
      });
      return;
    }
    const link = event.target.closest("[data-go]");
    if (link) {
      event.preventDefault();
      go(link.dataset.go);
    }
    if (event.target.closest("[data-compose]")) {
      afterOrbit(() => {
        if (!document.querySelector("#note")) go("global", false);
        const input = document.querySelector("#note");
        const guestComposer = input?.closest(".guest-composer");
        if (guestComposer) guestComposer.open = true;
        input?.focus({ preventScroll: true });
        input?.scrollIntoView?.({
          block: "center",
          behavior: reduced() ? "instant" : "smooth",
        });
      });
    }
    // Native details keeps keyboard semantics; close note menus after a choice/outside click.
    document.querySelectorAll(".note-more[open]").forEach((menu) => {
      if (!menu.contains(event.target) || event.target.closest("button"))
        menu.open = false;
    });
    const button = event.target.closest("button");
    if (button && !button.disabled)
      animate(
        button,
        [{ transform: "scale(.96)" }, { transform: "scale(1)" }],
        { duration: 160 },
      );
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape")
      document.querySelectorAll(".note-more[open]").forEach((menu) => {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      });
  });
  document.querySelector("#open-orbit").onclick = () => orbit.showModal();
  document.querySelector("#close-orbit").onclick = closeOrbit;
  orbit.addEventListener("click", (event) => {
    if (event.target !== orbit) return;
    const bounds = orbit.getBoundingClientRect();
    if (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    )
      closeOrbit();
  });
  let theme = "dark";
  try {
    theme =
      localStorage.getItem("outkast-ui-theme") === "light" ? "light" : "dark";
  } catch {}
  function applyTheme() {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === "light" ? "#F4F2EE" : "#101114";
    document.querySelectorAll(".theme-toggle").forEach((button) => {
      button.setAttribute(
        "aria-label",
        theme === "dark" ? "Attiva tema chiaro" : "Attiva tema scuro",
      );
      button.title = button.getAttribute("aria-label");
      if (button.classList.contains("icon-button"))
        button.innerHTML = icon(theme === "dark" ? "sun" : "moon");
      else
        labelButton(
          button,
          theme === "dark" ? "sun" : "moon",
          theme === "dark" ? "Tema chiaro" : "Tema scuro",
        );
    });
  }
  const ambient = document.querySelector(".intro-art");
  let ambientMotion;
  function syncAmbient() {
    const visible = !document.querySelector(".intro").hidden;
    if (reduced() || !visible) {
      ambientMotion?.cancel();
      ambientMotion = null;
      return;
    }
    if (
      ambient?.animate &&
      (!ambientMotion || ambientMotion.playState === "idle")
    )
      ambientMotion = ambient.animate(
        [
          { translate: "0 -3px" },
          { translate: "0 4px" },
          { translate: "0 -3px" },
        ],
        { duration: 7000, iterations: Infinity, easing: "ease-in-out" },
      );
  }
  window
    .matchMedia?.("(prefers-reduced-motion: reduce)")
    .addEventListener?.("change", syncAmbient);
  applyTheme();
  document.querySelectorAll(".theme-toggle").forEach((button) => {
    button.onclick = () => {
      theme = theme === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("outkast-ui-theme", theme);
      } catch {}
      applyTheme();
    };
  });

  function enhance(root = document) {
    const find = (selector) => [
      ...(root.matches?.(selector) ? [root] : []),
      ...root.querySelectorAll(selector),
    ];
    const composer = content.querySelector(".composer");
    if (composer && !getIdentity() && !composer.closest(".guest-composer")) {
      const wrapper = document.createElement("details");
      wrapper.className = "guest-composer";
      const summary = document.createElement("summary");
      summary.innerHTML =
        icon("pencil") +
        "<span>Scrivi una nota</span><small>La tua voce conta.</small>";
      composer.before(wrapper);
      wrapper.append(summary, composer);
    }
    find("#content button, dialog:not(#orbit-dialog) button").forEach(
      (button) => {
        if (
          button.closest(".note-actions") ||
          button.classList.contains("profile-link") ||
          button.querySelector("svg")
        )
          return;
        const label = button.textContent.trim();
        if (!label) return;
        let name;
        if (/^(Pubblica|Invia|Commenta|Approva|Salva profilo)/.test(label)) {
          button.classList.add("primary");
          name = /Salva/.test(label) ? "check" : "send";
        } else if (/^(Crea|Nuov)/.test(label)) {
          button.classList.add("primary");
          name = "plus";
        } else if (/^(Elimina|Rimuovi|Scollega|Revoca|Ritira)/.test(label)) {
          button.classList.add("danger");
          name = "delete";
        } else if (/^(Annulla|Chiudi)/.test(label)) name = "close";
        else if (/^(Carica|Importa|Riprova|Aggiorna)/.test(label))
          name = "refresh";
        else if (/^(Salva|Rimuovi dai salvati)/.test(label)) name = "bookmarks";
        else if (/^Cerca/.test(label)) {
          button.classList.add("primary");
          name = "search";
        } else if (/^Modifica/.test(label)) name = "pencil";
        else if (/^Copia/.test(label)) name = "copy";
        else if (/^(Connetti|Collega|Genera URI)/.test(label)) name = "key";
        else if (/^Rispondi/.test(label)) name = "messages";
        else if (/^Invia zap|^Paga|^Prepara fattura/.test(label)) name = "zap";
        if (name) labelButton(button, name, label);
      },
    );
    // Existing form labels are kept; supply names to standalone fields.
    find(
      "input:not([aria-label]), textarea:not([aria-label]), select:not([aria-label])",
    ).forEach((input) => {
      if (input.labels?.length) return;
      const labels = {
        note: "Scrivi una nota",
        "search-input": "Cerca su Nostr",
        "relay-input": "Indirizzo del relay",
      };
      input.setAttribute(
        "aria-label",
        labels[input.id] || input.placeholder || input.name || "Contenuto",
      );
    });
    const login = document.querySelector("#login");
    labelButton(
      login,
      getIdentity() ? "logout" : "login",
      login.textContent.trim(),
    );
    const loginTitle = getIdentity()
      ? "Disconnetti questa identità"
      : "Connetti con un’estensione Nostr";
    if (login.title !== loginTitle) login.title = loginTitle;
    document.querySelectorAll("[data-badge]").forEach((badge) => {
      const text =
        document.getElementById(badge.dataset.badge)?.textContent || "";
      if (badge.textContent !== text) badge.textContent = text;
    });
    document.querySelectorAll("dialog[open]").forEach((dialog) => {
      if (dialog.dataset.uiOpen) return;
      dialog.dataset.uiOpen = "true";
      if (
        !dialog.hasAttribute("aria-label") &&
        !dialog.hasAttribute("aria-labelledby")
      ) {
        const heading = dialog.querySelector("h2, h3");
        dialog.setAttribute("aria-label", heading?.textContent || "Opzioni");
      }
      animate(dialog, [
        { opacity: 0, transform: "translateY(12px) scale(.985)" },
        { opacity: 1, transform: "translateY(0) scale(1)" },
      ]);
      dialog.addEventListener(
        "close",
        () => {
          delete dialog.dataset.uiOpen;
        },
        { once: true },
      );
    });
  }
  let queued = false;
  const roots = new Set();
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "attributes") roots.add(record.target);
      else
        for (const node of record.addedNodes)
          if (node.nodeType === 1 && !node.closest("svg")) roots.add(node);
    }
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const batch = [...roots].filter((n) => n.isConnected);
      roots.clear();
      for (const node of batch)
        if (!batch.some((parent) => parent !== node && parent.contains(node)))
          enhance(node);
    });
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["open"],
  });
  return {
    page(view) {
      const parent =
        {
          wot: "global",
          trending: "global",
          article: "articles",
          poll: "polls",
          community: "communities",
          profile: getProfile?.() === getIdentity() ? "me" : "discover",
          thread: "global",
        }[view] || view;
      const destination =
        destinations.find((d) => d[0] === parent) || destinations[0];
      const title =
        {
          wot: "Amici di amici",
          trending: "Tendenze",
          profile: "Profilo",
          thread: "Conversazione",
          article: "Articolo",
          poll: "Sondaggio",
          community: "Community",
        }[view] || destination[2];
      document.querySelector("#page-title").textContent = title;
      document.querySelector("#page-caption").textContent = destination[3];
      document.title = title + " · OUTKAST";
      document.querySelector(".intro").hidden =
        view !== "global" || !!getIdentity();
      document.querySelector("#remote-login").hidden = !!getIdentity();
      syncAmbient();
      document
        .querySelectorAll(".nav, .mobile-dock [data-go], .orbit-destination")
        .forEach((button) => {
          const active = (button.dataset.view || button.dataset.go) === parent;
          button.classList.toggle("active", active);
          if (active) button.setAttribute("aria-current", "page");
          else button.removeAttribute("aria-current");
        });
      if (current !== view) {
        if (current !== null)
          window.scrollTo?.({
            top: 0,
            behavior: reduced() ? "instant" : "smooth",
          });
        current = view;
        // Keep interactive content out of animated layers during modal navigation.
        animate(document.querySelector("#page-title"), [
          { opacity: 0.35, transform: "translateY(7px)" },
          { opacity: 1, transform: "translateY(0)" },
        ]);
      }
    },
    toast() {
      animate(
        document.querySelector("#toast"),
        [
          { opacity: 0, translate: "0 10px" },
          { opacity: 1, translate: "0 0" },
        ],
        { duration: 200 },
      );
    },
    enhance,
  };
}
