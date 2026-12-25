(() => {
  "use strict";

  const MS = window.MarjinSettings;
  if (!MS) return;
  const { el, els, SECTIONS } = MS;
  const panel = el("#search-panel");
  const results = el("#search-results");
  const input = el("#search");
  const content = el("#content");
  if (!panel || !results || !input || !content) return;

  let searchIndex = [];
  let lastQuery = "";
  const GENERIC_TITLES = new Set(["API key", "Model", "Model catalogue", "Local server", "Installed model", "Reasoning effort"]);

  const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();
  const lower = (value) => clean(value).toLowerCase();

  function pageMeta(node) {
    const page = node.closest(".page[data-page]")?.dataset.page || "general";
    return { page, label: SECTIONS[page]?.title || page };
  }

  function displayTitle(node, page) {
    const title = clean(node.dataset.searchTitle || node.dataset.title || node.querySelector("h2")?.textContent || "");
    if (!title) return "";
    return GENERIC_TITLES.has(title) ? `${SECTIONS[page]?.title || page} · ${title}` : title;
  }

  function displayDescription(node) {
    const explicit = clean(node.dataset.searchDesc || node.dataset.desc || "");
    if (explicit) return explicit;
    const cardHead = node.querySelector(":scope > .card-head p") || node.querySelector(":scope > .provider-hero-top p") || node.querySelector(":scope > .provider-identity p");
    if (cardHead) return clean(cardHead.textContent);
    return clean(node.querySelector("p")?.textContent || "");
  }

  function makeItem(node, page) {
    const label = SECTIONS[page]?.title || page;
    const title = displayTitle(node, page);
    if (!title) return null;
    const description = displayDescription(node);
    const keywords = clean(node.dataset.searchKeywords || node.dataset.keywords || ` ${label} ${page} ${SECTIONS[page]?.group || ""}`);
    const haystack = lower(`${title} ${description} ${keywords} ${label} ${node.textContent || ""}`);
    return { node, page, title, description, haystack, label };
  }

  function buildSearchIndex() {
    const items = [];
    const seen = new Set();
    for (const node of els("[data-search-item]")) {
      if (seen.has(node) || node.closest("[data-search-skip]")) continue;
      seen.add(node);
      const item = makeItem(node, pageMeta(node).page);
      if (item) items.push(item);
    }
    for (const card of els(".page .card")) {
      if (seen.has(card) || card.hasAttribute("data-search-skip")) continue;
      if (card.closest("[data-search-item]")) continue;
      if (card.querySelector("[data-search-item]")) continue;
      if (!card.dataset.searchItem) {
        const page = pageMeta(card).page;
        const rawTitle = clean(card.querySelector("h2")?.textContent || "");
        if (!rawTitle) continue;
        card.dataset.searchTitle = rawTitle;
        const desc = card.querySelector(":scope > .card-head p") || card.querySelector(":scope > .provider-hero-top p");
        card.dataset.searchDesc = clean(desc?.textContent || "");
        const points = els(".setting-copy b, .check-list li", card).map((node) => clean(node.textContent)).join(" ");
        card.dataset.searchKeywords = `${GENERIC_TITLES.has(rawTitle) ? `${SECTIONS[page]?.title || page} ` : ""}${rawTitle} ${points} ${page}`;
      }
      seen.add(card);
      const item = makeItem(card, pageMeta(card).page);
      if (item) items.push(item);
    }
    searchIndex = items;
  }

  function closeSearch({ clear = true } = {}) {
    panel.classList.add("hidden");
    content.classList.remove("searching");
    results.replaceChildren();
    lastQuery = "";
    if (clear) input.value = "";
  }
  MS.closeSearch = closeSearch;

  function jumpToItem(item) {
    const node = item.node;
    const page = item.page;
    closeSearch({ clear: true });
    MS.setSection(page);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      if (!node.isConnected) return;
      node.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
      node.classList.remove("search-hit");
      void node.offsetWidth;
      node.classList.add("search-hit");
      window.setTimeout(() => node.classList.remove("search-hit"), 2100);
      const target = node.matches("input, select, button") ? node : node.querySelector("input:not([type=hidden]), select, button");
      if (target) {
        try { target.focus({ preventScroll: true }); } catch { /* ignore */ }
      }
    }));
  }

  function renderSearch(raw) {
    const query = clean(raw).toLowerCase();
    lastQuery = query;
    if (!query) {
      closeSearch({ clear: false });
      return;
    }
    content.classList.add("searching");
    panel.classList.remove("hidden");
    const tokens = query.split(/\s+/).filter(Boolean);
    const allMatches = searchIndex.filter((item) => tokens.every((token) => item.haystack.includes(token)));
    const matches = allMatches.slice(0, 40);

    const summary = document.createElement("div");
    summary.className = "search-summary";
    const summaryText = document.createElement("span");
    const strong = document.createElement("b");
    strong.textContent = String(allMatches.length);
    summaryText.append("Found ", strong, ` setting${allMatches.length === 1 ? "" : "s"} for “${clean(raw)}” across all pages`);
    const hint = document.createElement("span");
    hint.textContent = matches.length ? "Click or press Enter to jump" : "";
    summary.append(summaryText, hint);
    results.replaceChildren(summary);

    if (!matches.length) {
      const empty = document.createElement("div");
      empty.className = "search-empty";
      const title = document.createElement("b");
      title.textContent = `No settings match “${clean(raw)}”`;
      const desc = document.createElement("p");
      desc.textContent = "Try a shorter word such as theme, voice, model, key, shortcut, or opacity.";
      empty.append(title, desc);
      results.append(empty);
      return;
    }

    const list = document.createElement("div");
    list.className = "search-results-list";
    for (const item of matches) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "search-result";
      const icon = document.createElement("span");
      icon.className = "search-result-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = (item.label || "S").slice(0, 1).toUpperCase();
      const copy = document.createElement("span");
      copy.className = "search-result-copy";
      const title = document.createElement("b");
      title.textContent = item.title;
      const desc = document.createElement("small");
      desc.textContent = item.description || "Open this setting";
      copy.append(title, desc);
      const meta = document.createElement("span");
      meta.className = "search-result-meta";
      meta.textContent = item.label;
      button.append(icon, copy, meta);
      button.addEventListener("click", () => jumpToItem(item));
      list.append(button);
    }
    results.append(list);
  }

  input.addEventListener("input", () => renderSearch(input.value));
  input.addEventListener("focus", () => { if (input.value.trim()) renderSearch(input.value); });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSearch({ clear: true });
      input.blur();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "Enter") {
      const first = el(".search-result", results);
      if (!first) return;
      event.preventDefault();
      if (event.key === "Enter") first.click();
      else first.focus();
    }
  });

  results.addEventListener("keydown", (event) => {
    const buttons = els(".search-result", results);
    const index = buttons.indexOf(document.activeElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      buttons[Math.min(index + 1, buttons.length - 1)]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (index <= 0) input.focus();
      else buttons[index - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeSearch({ clear: true });
      input.focus();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key !== "/") return;
    const target = event.target;
    const typing = target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable);
    if (typing) return;
    event.preventDefault();
    input.focus();
    input.select();
  });

  MS.on("navigate", () => {
    if (lastQuery || !panel.classList.contains("hidden") || input.value) closeSearch({ clear: true });
  });
  MS.on("ready", () => window.setTimeout(() => {
    buildSearchIndex();
    if (input.value.trim()) renderSearch(input.value);
  }, 0));

  buildSearchIndex();
})();
