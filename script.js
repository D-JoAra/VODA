/* Shared layout, utilities, Home feed + hidden quiz entry, and Board views. */
(() => {
  "use strict";

  const NAV_ITEMS = [
    { id: "home", label: "Home", href: "/" },
    { id: "about", label: "About", href: "/about" },
    { id: "activities", label: "Activities", href: "/activities" },
    { id: "projects", label: "Projects", href: "/projects" },
    { id: "board", label: "Board", href: "/board" },
    { id: "apply", label: "Apply", href: "/apply" }
  ];

  const CATEGORY_LABELS = {
    notice: "공지",
    activity: "활동",
    recruit: "모집"
  };

  const INSTAGRAM_URL = "https://www.instagram.com/voda_data_ai";
  const BOARD_PAGE_SIZE = 6;
  const HOME_FEED_LIMIT = 6;

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        if (value === null || value === undefined || value === false) continue;
        if (key === "className") node.className = value;
        else if (key === "text") node.textContent = value;
        else if (key === "dataset") {
          for (const [dk, dv] of Object.entries(value)) node.dataset[dk] = dv;
        } else if (key.startsWith("on") && typeof value === "function") {
          node.addEventListener(key.slice(2).toLowerCase(), value);
        } else if (value === true) {
          node.setAttribute(key, "");
        } else {
          node.setAttribute(key, String(value));
        }
      }
    }
    for (const child of children) {
      if (child === null || child === undefined || child === false) continue;
      node.append(typeof child === "string" ? document.createTextNode(child) : child);
    }
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function formatDate(timestamp) {
    if (!timestamp) return "";
    const date = new Date(Number(timestamp));
    if (Number.isNaN(date.getTime())) return "";
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Seoul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).formatToParts(date);
      const get = type => parts.find(p => p.type === type)?.value || "";
      return `${get("year")}.${get("month")}.${get("day")}`;
    } catch {
      const y = date.getFullYear();
      const m = String(date.getMonth() + 1).padStart(2, "0");
      const d = String(date.getDate()).padStart(2, "0");
      return `${y}.${m}.${d}`;
    }
  }

  function categoryLabel(category) {
    return CATEGORY_LABELS[category] || "공지";
  }

  function renderState(container, { type, message, onRetry }) {
    clear(container);
    const box = el("div", {
      className: type === "error" ? "state-box state-box-error" : "state-box",
      role: type === "error" ? "alert" : "status"
    }, el("p", { text: message }));
    if (type === "error" && typeof onRetry === "function") {
      box.append(el("button", {
        type: "button",
        className: "btn",
        text: "다시 시도",
        onClick: onRetry
      }));
    }
    container.append(box);
  }

  function isPlainClick(event) {
    return !event.defaultPrevented &&
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey;
  }

  window.VodaUI = { el, clear, formatDate, categoryLabel, renderState, isPlainClick };

  /* ---------------------------------------------------------------- Shell */

  function currentPageId() {
    if (document.body.dataset.page) return document.body.dataset.page;
    const path = window.location.pathname.replace(/\/+$/, "") || "/";
    if (path === "/") return "home";
    return path.slice(1).split("/")[0];
  }

  function mountHeader() {
    const header = document.getElementById("site-header");
    if (!header) return;
    header.className = "site-header";
    clear(header);

    const active = currentPageId();
    const logo = el("img", {
      src: "/images/logo.webp",
      alt: "VODA",
      width: "788",
      height: "190",
      className: "brand-logo"
    });
    const brandLink = el("a", {
      href: "/",
      className: "brand-link",
      "aria-label": "VODA 홈"
    }, logo);

    const nav = el("nav", {
      id: "site-nav",
      className: "nav",
      "aria-label": "주 메뉴"
    });

    for (const item of NAV_ITEMS) {
      const attrs = {
        href: item.href,
        className: "nav-link",
        text: item.label
      };
      if (item.id === active) attrs["aria-current"] = "page";
      nav.append(el("a", attrs));
    }

    const menuBtn = el("button", {
      type: "button",
      className: "menu-button",
      "aria-expanded": "false",
      "aria-controls": "site-nav",
      "aria-label": "메뉴 열기",
      text: "메뉴"
    });

    function setMenuOpen(open) {
      nav.classList.toggle("is-open", open);
      menuBtn.setAttribute("aria-expanded", String(open));
      menuBtn.setAttribute("aria-label", open ? "메뉴 닫기" : "메뉴 열기");
      menuBtn.textContent = open ? "닫기" : "메뉴";
    }

    menuBtn.addEventListener("click", () => {
      setMenuOpen(!nav.classList.contains("is-open"));
    });

    nav.addEventListener("click", event => {
      if (event.target.closest("a") && nav.classList.contains("is-open")) {
        setMenuOpen(false);
      }
    });

    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && nav.classList.contains("is-open")) {
        setMenuOpen(false);
        menuBtn.focus();
      }
    });

    header.append(el("div", { className: "container header-inner" }, brandLink, menuBtn, nav));
  }

  function mountFooter() {
    const footer = document.getElementById("site-footer");
    if (!footer) return;
    footer.className = "site-footer";
    clear(footer);

    const brand = el("p", {
      className: "footer-brand",
      text: "VODA · Value-Oriented Data Analysis"
    });

    const links = el("div", { className: "footer-links" },
      el("a", {
        href: INSTAGRAM_URL,
        target: "_blank",
        rel: "noopener noreferrer",
        className: "footer-link",
        text: "Instagram (@voda_data_ai)"
      }),
      el("a", {
        href: "/admin",
        className: "footer-link footer-admin-link",
        text: "관리자"
      })
    );

    footer.append(el("div", { className: "container footer-inner" }, brand, links));
  }

  /* ---------------------------------------------------------------- Home */

  function initHiddenQuizTrigger() {
    const trigger = document.getElementById("secret-quiz-trigger");
    if (!trigger) return;
    let clicks = 0;
    let lastClick = 0;
    const WINDOW_MS = 2000;

    trigger.addEventListener("click", () => {
      const now = Date.now();
      if (now - lastClick > WINDOW_MS) clicks = 0;
      lastClick = now;
      clicks += 1;
      if (clicks >= 5) {
        clicks = 0;
        window.location.href = "/analysis/quiz/";
      }
    });
  }

  function initHomeFeed() {
    const section = document.getElementById("home-notices");
    const listContainer = document.getElementById("home-posts");
    if (!section || !listContainer) return;

    const filterButtons = Array.from(section.querySelectorAll("[data-category]"));
    const moreLink = section.querySelector(".home-more");

    const MORE_TARGETS = {
      all: { href: "/board", label: "더보기" },
      notice: { href: "/board?category=notice", label: "공지 더보기" },
      activity: { href: "/activities", label: "활동 더보기" },
      recruit: { href: "/board?category=recruit", label: "모집 더보기" }
    };

    let currentCategory = "all";
    let combinedItems = [];
    let loaded = false;

    function updateControls() {
      for (const btn of filterButtons) {
        const active = btn.dataset.category === currentCategory;
        btn.setAttribute("aria-pressed", String(active));
        btn.classList.toggle("is-active", active);
      }
      if (moreLink) {
        const target = MORE_TARGETS[currentCategory] || MORE_TARGETS.all;
        moreLink.setAttribute("href", target.href);
        moreLink.textContent = target.label;
      }
    }

    function renderList() {
      const filtered = currentCategory === "all"
        ? combinedItems
        : combinedItems.filter(item => item.category === currentCategory);
      const visible = filtered.slice(0, HOME_FEED_LIMIT);

      if (!visible.length) {
        renderState(listContainer, {
          type: "empty",
          message: "등록된 소식이 없습니다."
        });
        return;
      }

      clear(listContainer);
      const ul = el("ul", { className: "feed-list" });
      for (const item of visible) {
        const tagClass = item.pinned ? "tag tag-accent" : "tag";
        const link = el("a", { href: item.href, className: "feed-link" },
          el("span", { className: tagClass, text: categoryLabel(item.category) }),
          el("span", { className: "feed-title", text: item.title }),
          el("span", { className: "feed-date", text: item.date })
        );
        ul.append(el("li", { className: "feed-item" }, link));
      }
      listContainer.append(ul);
    }

    async function load() {
      renderState(listContainer, { type: "loading", message: "소식을 불러오는 중입니다..." });
      try {
        const [boardPosts, activities] = await Promise.all([
          window.VodaAPI.list("board"),
          window.VodaAPI.list("activities")
        ]);
        const normalizedBoard = (boardPosts || []).map(post => ({
          id: post.id,
          kind: "board",
          category: post.category || "notice",
          pinned: Boolean(post.pinned),
          title: post.title || "",
          date: post.date || formatDate(post.createdAt),
          createdAt: Number(post.createdAt || 0),
          href: `/board?id=${encodeURIComponent(post.id)}`
        }));
        const normalizedActivities = (activities || []).map(act => ({
          id: act.id,
          kind: "activities",
          category: "activity",
          pinned: false,
          title: act.title || "",
          date: formatDate(act.createdAt),
          createdAt: Number(act.createdAt || 0),
          href: `/activities#activity-${encodeURIComponent(act.id)}`
        }));
        combinedItems = [...normalizedBoard, ...normalizedActivities].sort((a, b) => {
          if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
          return String(b.id).localeCompare(String(a.id));
        });
        loaded = true;
        renderList();
      } catch (error) {
        renderState(listContainer, {
          type: "error",
          message: error.message || "소식을 불러오지 못했습니다.",
          onRetry: load
        });
      }
    }

    for (const btn of filterButtons) {
      btn.addEventListener("click", () => {
        currentCategory = btn.dataset.category || "all";
        updateControls();
        if (loaded) renderList();
      });
    }

    updateControls();
    load();
  }

  /* ---------------------------------------------------------------- Board */

  function initBoardPage() {
    const listView = document.getElementById("voda-board-list");
    const detailView = document.getElementById("voda-board-detail");
    const pinnedContainer = document.getElementById("voda-board-pinned");
    const postsContainer = document.getElementById("voda-board-posts");
    const paginationContainer = document.getElementById("voda-board-pagination");
    const searchForm = document.getElementById("voda-board-search");
    const backLink = document.getElementById("voda-board-back");
    const detailContent = document.getElementById("voda-board-detail-content");
    if (!listView || !detailView || !postsContainer) return;

    const categoryButtons = Array.from(listView.querySelectorAll("[data-board-category]"));
    const searchInput = searchForm ? searchForm.querySelector("[name=keyword]") : null;

    let allPosts = null;
    let state = { category: "all", keyword: "", page: 1 };
    let lastListUrl = "/board";

    function readUrlState() {
      const params = new URLSearchParams(window.location.search);
      const id = params.get("id");
      const rawCat = params.get("category") || "all";
      const category = ["all", "notice", "activity", "recruit"].includes(rawCat) ? rawCat : "all";
      const keyword = (params.get("q") || "").trim();
      const rawPage = parseInt(params.get("page") || "1", 10);
      const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
      return { id, category, keyword, page };
    }

    function buildListUrl(next) {
      const params = new URLSearchParams();
      if (next.category && next.category !== "all") params.set("category", next.category);
      if (next.keyword) params.set("q", next.keyword);
      if (next.page && next.page > 1) params.set("page", String(next.page));
      const qs = params.toString();
      return qs ? `/board?${qs}` : "/board";
    }

    function updateFilterUi() {
      for (const btn of categoryButtons) {
        const active = btn.dataset.boardCategory === state.category;
        btn.setAttribute("aria-pressed", String(active));
        btn.classList.toggle("is-active", active);
      }
      if (searchInput && searchInput.value !== state.keyword) {
        searchInput.value = state.keyword;
      }
    }

    function openDetailUrl(id) {
      const url = `/board?id=${encodeURIComponent(id)}`;
      window.history.pushState(null, "", url);
      syncFromLocation();
    }

    function bindPostLink(link, id) {
      link.addEventListener("click", event => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        openDetailUrl(id);
      });
    }

    function renderPinned() {
      clear(pinnedContainer);
      const pinned = (allPosts || []).filter(post => post.pinned).slice(0, 2);
      if (!pinned.length) {
        pinnedContainer.hidden = true;
        return;
      }
      pinnedContainer.hidden = false;
      const ul = el("ul", { className: "board-pinned-list" });
      for (const post of pinned) {
        const href = `/board?id=${encodeURIComponent(post.id)}`;
        const link = el("a", { href, className: "board-pinned-link" },
          el("span", { className: "tag tag-accent", text: "고정" }),
          el("span", { className: "feed-title", text: post.title }),
          el("span", { className: "feed-date", text: post.date || formatDate(post.createdAt) })
        );
        bindPostLink(link, post.id);
        ul.append(el("li", { className: "board-pinned-item" }, link));
      }
      pinnedContainer.append(
        el("p", { className: "board-pinned-label", text: "고정 공지" }),
        ul
      );
    }

    function renderListContents() {
      updateFilterUi();
      renderPinned();

      const lowerKeyword = state.keyword.toLowerCase();
      const filtered = (allPosts || []).filter(post => {
        if (state.category !== "all" && post.category !== state.category) return false;
        if (lowerKeyword && !String(post.title || "").toLowerCase().includes(lowerKeyword)) return false;
        return true;
      });

      const totalPages = Math.max(1, Math.ceil(filtered.length / BOARD_PAGE_SIZE));
      if (state.page > totalPages) state.page = totalPages;

      clear(paginationContainer);

      if (!filtered.length) {
        renderState(postsContainer, {
          type: "empty",
          message: state.keyword ? "검색 결과가 없습니다." : "등록된 게시물이 없습니다."
        });
        return;
      }

      const start = (state.page - 1) * BOARD_PAGE_SIZE;
      const pageItems = filtered.slice(start, start + BOARD_PAGE_SIZE);

      clear(postsContainer);
      const ul = el("ul", { className: "board-posts" });
      for (const post of pageItems) {
        const href = `/board?id=${encodeURIComponent(post.id)}`;
        const link = el("a", { href, className: "feed-link" },
          el("span", { className: post.pinned ? "tag tag-accent" : "tag", text: categoryLabel(post.category) }),
          el("span", { className: "feed-title", text: post.title }),
          el("span", { className: "feed-date", text: post.date || formatDate(post.createdAt) })
        );
        bindPostLink(link, post.id);
        ul.append(el("li", { className: "board-post-item" }, link));
      }
      postsContainer.append(ul);

      if (totalPages > 1) {
        const prevBtn = el("button", {
          type: "button",
          className: "page-btn",
          text: "이전",
          disabled: state.page <= 1,
          "aria-label": "이전 페이지",
          onClick: () => navigateList({ ...state, page: state.page - 1 })
        });
        paginationContainer.append(prevBtn);

        for (let p = 1; p <= totalPages; p += 1) {
          const btnAttrs = {
            type: "button",
            className: "page-btn",
            text: String(p),
            onClick: () => navigateList({ ...state, page: p })
          };
          if (p === state.page) btnAttrs["aria-current"] = "page";
          paginationContainer.append(el("button", btnAttrs));
        }

        const nextBtn = el("button", {
          type: "button",
          className: "page-btn",
          text: "다음",
          disabled: state.page >= totalPages,
          "aria-label": "다음 페이지",
          onClick: () => navigateList({ ...state, page: state.page + 1 })
        });
        paginationContainer.append(nextBtn);
      }
    }

    async function loadList() {
      pinnedContainer.hidden = true;
      clear(paginationContainer);
      renderState(postsContainer, { type: "loading", message: "게시물을 불러오는 중입니다..." });
      try {
        allPosts = await window.VodaAPI.list("board");
        renderListContents();
      } catch (error) {
        allPosts = null;
        renderState(postsContainer, {
          type: "error",
          message: error.message || "게시물을 불러오지 못했습니다.",
          onRetry: loadList
        });
      }
    }

    async function loadDetail(id) {
      renderState(detailContent, { type: "loading", message: "게시물을 불러오는 중입니다..." });
      try {
        const post = await window.VodaAPI.get("board", id);
        clear(detailContent);
        const header = el("div", { className: "board-detail-header" },
          el("div", { className: "board-detail-meta" },
            el("span", { className: post.pinned ? "tag tag-accent" : "tag", text: categoryLabel(post.category) }),
            post.pinned ? el("span", { className: "tag tag-accent", text: "고정" }) : null,
            el("span", { text: post.date || formatDate(post.createdAt) })
          ),
          el("h2", { className: "board-detail-title", text: post.title || "" })
        );
        const body = el("div", { className: "board-detail-body", text: post.content || "" });
        detailContent.append(header, body);
      } catch (error) {
        renderState(detailContent, {
          type: "error",
          message: error.status === 404
            ? "게시물을 찾을 수 없습니다."
            : (error.message || "게시물을 불러오지 못했습니다."),
          onRetry: error.status === 404 ? null : () => loadDetail(id)
        });
      }
    }

    function navigateList(next) {
      state = { category: next.category, keyword: next.keyword, page: next.page };
      const url = buildListUrl(state);
      lastListUrl = url;
      window.history.pushState(null, "", url);
      if (allPosts === null) loadList();
      else renderListContents();
    }

    function syncFromLocation() {
      const urlState = readUrlState();
      if (urlState.id) {
        listView.hidden = true;
        detailView.hidden = false;
        if (backLink) backLink.setAttribute("href", lastListUrl);
        loadDetail(urlState.id);
      } else {
        detailView.hidden = true;
        listView.hidden = false;
        state = {
          category: urlState.category,
          keyword: urlState.keyword,
          page: urlState.page
        };
        lastListUrl = buildListUrl(state);
        if (allPosts === null) loadList();
        else renderListContents();
      }
    }

    for (const btn of categoryButtons) {
      btn.addEventListener("click", () => {
        navigateList({ ...state, category: btn.dataset.boardCategory || "all", page: 1 });
      });
    }

    if (searchForm) {
      searchForm.addEventListener("submit", event => {
        event.preventDefault();
        const keyword = searchInput ? searchInput.value.trim() : "";
        navigateList({ ...state, keyword, page: 1 });
      });
    }

    if (backLink) {
      backLink.addEventListener("click", event => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        window.history.pushState(null, "", lastListUrl);
        syncFromLocation();
      });
    }

    window.addEventListener("popstate", syncFromLocation);
    syncFromLocation();
  }

  /* ---------------------------------------------------------------- Init */

  document.addEventListener("DOMContentLoaded", () => {
    mountHeader();
    mountFooter();
    initHiddenQuizTrigger();
    initHomeFeed();
    initBoardPage();
  });
})();
