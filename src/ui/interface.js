import { icon, labelButton } from "./icons.js";
import { destinations } from "./shell.js";
import { getAppearance, setAppearance, toggleTheme, resolvedTheme } from "./appearance.js";
import { profileName, avatarUrl } from "../services/profiles.js";
import { avatarAllowed } from "../services/privacy.js";

// Views whose contextual panel would have nothing to say: Orbit collapses instead of filling.
const NO_ORBIT = new Set(["messages", "settings", "relays", "nwc"]);
const WIDE = new Set(["messages"]);
// Detail views get a back arrow in the header (history.back when the app opened them).
const BACK_VIEWS = new Set(["thread", "profile", "article", "poll", "community"]);
// Views that restore their own scroll position (thread back-navigation); set by main.js.
export const pageSkipScroll = new Set();

export function createInterface({ getIdentity, getProfile, getProfileData = () => null, onBack = () => {} }) {
  const content = document.querySelector("#content");
  const orbit = document.querySelector("#orbit-dialog");
  const layout = document.querySelector(".layout");
  const header = document.querySelector(".app-header");
  let current = null;
  let currentView = "global";
  const reduced = () =>
    getAppearance().motion === "reduced" ||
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
      duration: 210,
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
      if (!pageSkipScroll.size)
        window.scrollTo?.({ top: 0, behavior: reduced() ? "instant" : "smooth" });
    });
  }
  function openComposer() {
    afterOrbit(() => {
      // "Scrivi una nota" always starts a standalone note. Inside a conversation the only box on the page is the
      // reply box, so go to the home composer first instead of turning the note into a comment.
      if (document.querySelector("#thread-composer") || !document.querySelector("#note")) go("global", false);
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
  function closeComposing() {
    delete document.body.dataset.composing;
    const input = document.querySelector("#note");
    if (input && document.activeElement === input) input.blur();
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
    if (event.target.closest("[data-palette]"))
      window.dispatchEvent(new CustomEvent("outkast-palette"));
    if (event.target.closest("[data-compose]")) openComposer();
    if (event.target.closest(".composer-close")) closeComposing();
    // Native details keeps keyboard semantics; close menus after a choice, backdrop click or outside click.
    document.querySelectorAll(".note-more[open], .feed-config[open]").forEach((menu) => {
      if (
        !menu.contains(event.target) ||
        event.target === menu ||
        event.target.closest(".note-menu button")
      )
        menu.open = false;
    });
    const button = event.target.closest("button");
    if (
      button &&
      !button.disabled &&
      !button.closest(".sensitive-media, .new-notes")
    )
      animate(button, [{ transform: "scale(.96)" }, { transform: "scale(1)" }], { duration: 140 });
  });

  // --- Keyboard: N compose, Ctrl/Cmd+K search, Escape dismiss ----------------------------------
  const typing = (target) =>
    target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || "");
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
      event.preventDefault();
      window.dispatchEvent(new CustomEvent("outkast-palette"));
      return;
    }
    if (event.key === "Escape") {
      const open = document.querySelectorAll(".note-more[open], .feed-config[open]");
      open.forEach((menu) => {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      });
      if (!open.length && document.body.dataset.composing) closeComposing();
      else if (!open.length && document.activeElement?.id === "note") document.activeElement.blur();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (typing(event.target) || document.querySelector("dialog[open]")) return;
    if (event.key.toLowerCase() === "n") {
      event.preventDefault();
      openComposer();
    }
  });

  document.querySelector("#open-orbit").onclick = () => orbit.showModal();
  document.querySelector("#header-back").onclick = () => onBack();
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

  // --- Theme toggles (rail + sheet). Full appearance lives in Settings. -----------------------------
  function paintThemeToggles() {
    const light = ["light", "pixel-light"].includes(resolvedTheme());
    document.querySelectorAll(".theme-toggle").forEach((button) => {
      button.setAttribute("aria-label", light ? "Attiva tema scuro" : "Attiva tema chiaro");
      button.title = button.getAttribute("aria-label");
      if (button.classList.contains("icon-button")) button.innerHTML = icon(light ? "moon" : "sun");
      else labelButton(button, light ? "moon" : "sun", light ? "Tema scuro" : "Tema chiaro");
    });
  }
  paintThemeToggles();
  document.querySelectorAll(".theme-toggle").forEach((button) => (button.onclick = toggleTheme));
  window.addEventListener("outkast-appearance", () => {
    paintThemeToggles();
    syncLayout();
  });

  // --- Layout: rail + Orbit mirror viewport, view and user preference ------------------------------------
  const railToggle = document.querySelector(".rail-toggle");
  const reopen = document.querySelector("#orbit-reopen");
  const mqWide = window.matchMedia?.("(min-width: 1200px)");
  const mqDesktop = window.matchMedia?.("(min-width: 900px)");
  function syncLayout(view = currentView) {
    currentView = view;
    const pref = getAppearance();
    const wide = mqWide ? mqWide.matches : true;
    const rail = pref.rail === "auto" ? (wide ? "expanded" : "collapsed") : pref.rail;
    layout.dataset.rail = rail;
    const wants = !NO_ORBIT.has(view);
    layout.dataset.orbit = wide && wants && pref.orbit === "on" ? "on" : "off";
    layout.dataset.wide = String(WIDE.has(view));
    if (reopen) reopen.hidden = !(wide && wants && pref.orbit === "off");
    if (railToggle) {
      const collapsed = rail === "collapsed";
      const label = collapsed ? "Espandi navigazione" : "Comprimi navigazione";
      railToggle.setAttribute("aria-expanded", String(!collapsed));
      railToggle.setAttribute("aria-label", label);
      railToggle.title = label;
      if (railToggle.dataset.state !== rail) {
        railToggle.dataset.state = rail;
        railToggle.innerHTML = icon(collapsed ? "panelOpen" : "panelClose", 20);
      }
    }
  }
  mqWide?.addEventListener?.("change", () => syncLayout());
  mqDesktop?.addEventListener?.("change", () => syncLayout());
  railToggle?.addEventListener("click", () =>
    setAppearance({ rail: layout.dataset.rail === "collapsed" ? "expanded" : "collapsed" }),
  );
  document.querySelector(".orbit-hide")?.addEventListener("click", () => setAppearance({ orbit: "off" }));
  reopen?.addEventListener("click", () => setAppearance({ orbit: "on" }));

  // Sticky header: expose its height (anchors, new-notes pill) and mark when content scrolls under it.
  if (header && window.ResizeObserver) {
    new ResizeObserver(() =>
      document.documentElement.style.setProperty("--header-sticky", Math.ceil(header.getBoundingClientRect().height) + "px"),
    ).observe(header);
  }
  let scrollFrame = 0;
  window.addEventListener(
    "scroll",
    () => {
      if (scrollFrame) return;
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        header.toggleAttribute("data-stuck", window.scrollY > 8);
      });
    },
    { passive: true },
  );

  // --- Feed tab indicator: one element glides under the active tab ----------------------------------
  function placeIndicator() {
    const tabs = document.querySelector(".feed-tabs");
    const indicator = tabs?.querySelector(".tab-indicator");
    if (!tabs || !indicator) return;
    const active = tabs.querySelector('button[aria-pressed="true"]');
    if (!active) {
      indicator.style.opacity = "0";
      return;
    }
    indicator.style.opacity = "1";
    indicator.style.setProperty("--tab-x", active.offsetLeft + 14 + "px");
    indicator.style.setProperty("--tab-w", String(Math.max(0, active.offsetWidth - 28)));
  }
  window.addEventListener("resize", () => requestAnimationFrame(placeIndicator));

  // --- Account chip ------------------------------------------------------------------------------------
  function syncAccount() {
    const key = getIdentity();
    const name = document.querySelector("#account-name");
    const status = document.querySelector("#account-status");
    const dot = document.querySelector("#account-dot");
    const holder = document.querySelector("#account-avatar");
    if (!name) return;
    const profile = key ? getProfileData(key) : null;
    const label = key ? profileName(key, profile) : "Ospite";
    if (name.textContent !== label) name.textContent = label;
    name.toggleAttribute("data-user-content", !!key);
    const state = key ? "Connesso" : "Non connesso";
    if (status.textContent !== state) status.textContent = state;
    dot.classList.toggle("on", !!key);
    const picture = key && avatarAllowed(key) ? avatarUrl(profile?.picture) : "";
    const signature = key + "|" + label + "|" + picture;
    if (holder.dataset.signature !== signature) {
      holder.dataset.signature = signature;
      holder.textContent = "";
      const letter = document.createElement("span");
      letter.textContent = key ? label.slice(0, 1).toUpperCase() : "?";
      holder.append(letter);
      if (picture) {
        const img = document.createElement("img");
        img.dataset.avatarSrc = picture;
        img.alt = "";
        img.loading = "lazy";
        img.referrerPolicy = "no-referrer";
        holder.append(img);
      }
    }
  }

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
    if (composer && !composer.querySelector(".composer-plus")) {
      const plus = document.createElement("button");
      plus.type = "button";
      plus.className = "composer-plus";
      plus.dataset.compose = "";
      plus.setAttribute("aria-label", "Scrivi una nota");
      plus.innerHTML = icon("plus", 20);
      const close = document.createElement("button");
      close.type = "button";
      close.className = "icon-button composer-close";
      close.setAttribute("aria-label", "Chiudi");
      close.innerHTML = icon("close", 22);
      composer.append(plus, close);
    }
    find("#content button, dialog:not(#orbit-dialog) button").forEach(
      (button) => {
        if (
          button.closest(".note-actions, .note-menu, .feed-tabs, .chat-tabs, .conversation, .choice-row, .settings-tabs, .feed-mode-tabs, .swatches, [role=tab], [role=radio]") ||
          button.classList.contains("profile-link") ||
          button.querySelector("svg, [data-user-content]")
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
      getIdentity() ? "profile" : "login",
      login.textContent.trim(),
    );
    login.dataset.signed = String(!!getIdentity());
    // Signed in, the button opens the account menu (switch, add account, log out); signed out it connects.
    const loginTitle = getIdentity()
      ? "Account: cambia, aggiungi o esci"
      : "Connetti con un’estensione Nostr";
    if (login.title !== loginTitle) login.title = loginTitle;
    if (getIdentity()) {
      login.setAttribute("aria-haspopup", "menu");
      if (!login.hasAttribute("aria-expanded")) login.setAttribute("aria-expanded", "false");
    } else {
      login.removeAttribute("aria-haspopup");
      login.removeAttribute("aria-expanded");
    }
    // On narrow screens the signed-in button shrinks to its icon; its name stays available to AT.
    const loginName = getIdentity() ? loginTitle + ": " + login.textContent.trim() : "";
    if (loginName) login.setAttribute("aria-label", loginName);
    else login.removeAttribute("aria-label");
    document.querySelectorAll("[data-badge]").forEach((badge) => {
      const text =
        document.getElementById(badge.dataset.badge)?.textContent || "";
      if (badge.textContent !== text) badge.textContent = text;
    });
    // Reserve media space from declared dimensions (inline styles are blocked by the CSP).
    find(".media-frame[data-ar]").forEach((frame) => {
      if (frame.dataset.arApplied) return;
      frame.dataset.arApplied = "true";
      frame.style.setProperty("--ar", frame.dataset.ar);
    });
    syncAccount();
    if (
      root === document ||
      root.matches?.(".feed-tabs, #header-tabs") ||
      root.closest?.(".feed-tabs") ||
      root.querySelector?.(".feed-tabs")
    )
      placeIndicator();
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
      dialog.addEventListener(
        "close",
        () => {
          delete dialog.dataset.uiOpen;
        },
        { once: true },
      );
    });
  }
  // Full-screen composing on phones follows focus; draft text is saved by the composer on every input.
  document.addEventListener("focusin", (event) => {
    if (event.target.id === "note" && !(mqDesktop?.matches ?? true))
      document.body.dataset.composing = "true";
  });
  document.addEventListener("focusout", (event) => {
    if (event.target.id !== "note") return;
    setTimeout(() => {
      if (!document.activeElement?.closest?.(".composer")) delete document.body.dataset.composing;
    }, 60);
  });

  const observe = () =>
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open", "aria-pressed"],
    });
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
      observer.disconnect();
      try {
        // Only the outermost roots: walking up each node's ancestors is linear, where comparing every pair was not
        // (a list rendered at once adds hundreds of rows).
        const pending = new Set(batch);
        const covered = (node) => {
          for (let parent = node.parentNode; parent; parent = parent.parentNode) if (pending.has(parent)) return true;
          return false;
        };
        for (const node of batch)
          if (!covered(node))
            enhance(node);
      } finally {
        observe();
      }
    });
  });
  observe();
  syncLayout();
  return {
    page(view) {
      delete document.body.dataset.composing;
      const parent =
        {
          following: "global",
          wot: "global",
          trending: "global",
          article: "articles",
          poll: "articles",
          community: "communities",
          profile: getProfile?.() === getIdentity() ? "me" : "discover",
          thread: "global",
        }[view] || view;
      const destination =
        destinations.find((d) => d[0] === parent) || destinations[0];
      const title =
        {
          wot: "Web of Trust",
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
      syncLayout(view);
      document.querySelector("#header-back").hidden = !BACK_VIEWS.has(view);
      document
        .querySelectorAll(".nav, .mobile-dock [data-go], .orbit-destination")
        .forEach((button) => {
          const active = (button.dataset.view || button.dataset.go) === parent;
          button.classList.toggle("active", active);
          if (active) button.setAttribute("aria-current", "page");
          else button.removeAttribute("aria-current");
        });
      // The ambient lamp follows the active destination (desktop rail only).
      const activeNav = document.querySelector(".sidebar .nav.active");
      if (activeNav) {
        activeNav.scrollIntoView?.({ block: "nearest" });
        const rect = activeNav.getBoundingClientRect();
        if (rect.height)
          document.documentElement.style.setProperty("--nav-glow-y", Math.round(rect.top + rect.height / 2) + "px");
      }
      if (current !== view) {
        if (current !== null && !pageSkipScroll.has(view))
          window.scrollTo?.({
            top: 0,
            behavior: reduced() ? "instant" : "smooth",
          });
        current = view;
        animate(document.querySelector("#page-title"), [
          { opacity: 0.35, transform: "translateY(6px)" },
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
    animate,
    syncLayout,
    syncAccount,
    placeIndicator,
    closeComposing,
  };
}
