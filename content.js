/* Activities list + accessible photo slider, and Projects tabs + list + embeds. */
(() => {
  "use strict";

  function ui() {
    return window.VodaUI;
  }

  /* ---------------------------------------------------------------- Activities */

  function createPhotoSlider(title, photos) {
    const { el } = ui();
    let index = 0;

    const stage = el("div", { className: "activity-stage" });
    const slides = photos.map((photo, i) => {
      const img = el("img", {
        src: photo.url,
        alt: `${title} 사진 ${i + 1}/${photos.length}`,
        loading: i === 0 ? "eager" : "lazy"
      });
      const slide = el("figure", { className: "activity-slide", hidden: i !== 0 }, img);
      stage.append(slide);
      return slide;
    });

    const slider = el("div", {
      className: "activity-slider",
      role: "region",
      "aria-roledescription": "carousel",
      "aria-label": `${title} 사진`,
      tabindex: "0"
    }, stage);

    if (photos.length <= 1) return slider;

    const counter = el("span", {
      className: "slider-counter",
      "aria-live": "polite",
      text: `1 / ${photos.length}`
    });

    function show(nextIndex) {
      index = ((nextIndex % photos.length) + photos.length) % photos.length;
      for (let i = 0; i < slides.length; i += 1) {
        slides[i].hidden = i !== index;
      }
      counter.textContent = `${index + 1} / ${photos.length}`;
    }

    const prevBtn = el("button", {
      type: "button",
      className: "slider-btn activity-prev",
      "aria-label": "이전 사진",
      text: "이전",
      onClick: () => show(index - 1)
    });

    const nextBtn = el("button", {
      type: "button",
      className: "slider-btn activity-next",
      "aria-label": "다음 사진",
      text: "다음",
      onClick: () => show(index + 1)
    });

    slider.addEventListener("keydown", event => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        show(index - 1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        show(index + 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        show(0);
      } else if (event.key === "End") {
        event.preventDefault();
        show(photos.length - 1);
      }
    });

    let touchStartX = null;
    let touchStartY = null;

    stage.addEventListener("touchstart", event => {
      if (event.touches.length !== 1) return;
      touchStartX = event.touches[0].clientX;
      touchStartY = event.touches[0].clientY;
    }, { passive: true });

    stage.addEventListener("touchend", event => {
      if (touchStartX === null || !event.changedTouches.length) return;
      const dx = event.changedTouches[0].clientX - touchStartX;
      const dy = event.changedTouches[0].clientY - touchStartY;
      touchStartX = null;
      touchStartY = null;
      if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
        show(dx < 0 ? index + 1 : index - 1);
      }
    }, { passive: true });

    const bar = el("div", { className: "slider-bar" },
      el("div", { className: "slider-controls" }, prevBtn, nextBtn),
      counter
    );
    slider.append(bar);
    return slider;
  }

  function highlightHashTarget() {
    const hash = window.location.hash;
    for (const prev of document.querySelectorAll(".activity-row.is-targeted")) {
      prev.classList.remove("is-targeted");
    }
    if (!hash || hash.length <= 1) return;
    let id;
    try {
      id = decodeURIComponent(hash.slice(1));
    } catch {
      id = hash.slice(1);
    }
    const target = document.getElementById(id);
    if (!target || !target.classList.contains("activity-row")) return;
    target.classList.add("is-targeted");
    target.scrollIntoView({ block: "start" });
  }

  function initActivitiesPage() {
    const container = document.getElementById("activities-list");
    if (!container) return;
    const { el, clear, formatDate, renderState } = ui();

    async function load() {
      renderState(container, { type: "loading", message: "활동 기록을 불러오는 중입니다..." });
      try {
        const items = await window.VodaAPI.list("activities");
        if (!items || !items.length) {
          renderState(container, { type: "empty", message: "등록된 활동이 없습니다." });
          return;
        }
        clear(container);
        const list = el("div", { className: "activity-list" });
        for (const item of items) {
          const title = item.title || "";
          const article = el("article", {
            className: "activity-row",
            id: `activity-${item.id}`
          },
            el("p", { className: "activity-meta", text: formatDate(item.createdAt) }),
            el("h2", { className: "activity-title", text: title }),
            el("div", { className: "activity-copy", text: item.description || "" })
          );
          const photos = Array.isArray(item.photos) ? item.photos.slice(0, 20) : [];
          if (photos.length) {
            article.append(createPhotoSlider(title, photos));
          }
          list.append(article);
        }
        container.append(list);
        highlightHashTarget();
      } catch (error) {
        renderState(container, {
          type: "error",
          message: error.message || "활동 기록을 불러오지 못했습니다.",
          onRetry: load
        });
      }
    }

    window.addEventListener("hashchange", highlightHashTarget);
    load();
  }

  /* ---------------------------------------------------------------- Projects */

  function classifyLink(rawLink) {
    const link = String(rawLink || "").trim();
    if (!link) return null;
    if (link.startsWith("/") && !link.startsWith("//") && !link.includes("\\")) {
      return { href: link, external: false };
    }
    try {
      const parsed = new URL(link, window.location.origin);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      return {
        href: parsed.href,
        external: parsed.origin !== window.location.origin
      };
    } catch {
      return null;
    }
  }

  const ANDONG_REPORT_PATH = "/analysis/reports/andong/";
  const ANDONG_REPORT_DOCX = "/analysis/reports/andong/report.docx";

  function isAndongReportLink(linkInfo) {
    if (!linkInfo || linkInfo.external) return false;
    try {
      const parsed = new URL(linkInfo.href, window.location.origin);
      const pathname = parsed.pathname.replace(/\/index\.html$/, "/");
      return pathname === ANDONG_REPORT_PATH || pathname === "/analysis/reports/andong";
    } catch {
      return false;
    }
  }

  function initProjectsPage() {
    const root = document.getElementById("projects-page");
    if (!root) return;
    const { el, clear, renderState } = ui();

    const tabs = Array.from(root.querySelectorAll("[data-project-tab]"));
    const panels = {
      list: document.getElementById("panel-list"),
      analysis: document.getElementById("panel-analysis"),
      minigame: document.getElementById("panel-minigame")
    };
    const listContainer = document.getElementById("projects-list");
    const reportSection = root.querySelector(".report-section");
    const analysisFrame = root.querySelector(".project-analysis-frame");
    const minigameFrame = document.getElementById("minigame-frame");

    let activeTab = "list";

    function notifyMinigameVisibility() {
      if (!minigameFrame || !minigameFrame.getAttribute("src") || !minigameFrame.contentWindow) return;
      const visible = activeTab === "minigame" && !document.hidden;
      const payload = { type: "voda-game-visibility", visible };
      try {
        const FrameMessageEvent = minigameFrame.contentWindow.MessageEvent || MessageEvent;
        minigameFrame.contentWindow.dispatchEvent(new FrameMessageEvent("message", {
          data: payload,
          origin: window.location.origin,
          source: window
        }));
      } catch {
        minigameFrame.contentWindow.postMessage(payload, window.location.origin);
      }
    }

    function activateTab(name, moveFocus = false) {
      if (!panels[name]) return;
      activeTab = name;

      for (const tab of tabs) {
        const selected = tab.dataset.projectTab === name;
        tab.setAttribute("aria-selected", String(selected));
        tab.setAttribute("tabindex", selected ? "0" : "-1");
        if (selected && moveFocus) tab.focus();
      }

      for (const [key, panel] of Object.entries(panels)) {
        if (panel) panel.hidden = key !== name;
      }

      if (name === "analysis" && analysisFrame && !analysisFrame.getAttribute("src")) {
        analysisFrame.setAttribute("src", "/analysis/");
      }

      if (name === "minigame" && minigameFrame && !minigameFrame.getAttribute("src")) {
        minigameFrame.setAttribute("src", "/analysis/minigame/");
      }

      notifyMinigameVisibility();
    }

    if (minigameFrame) {
      minigameFrame.addEventListener("load", notifyMinigameVisibility);
    }
    document.addEventListener("visibilitychange", notifyMinigameVisibility);

    for (let i = 0; i < tabs.length; i += 1) {
      const tab = tabs[i];
      tab.addEventListener("click", () => activateTab(tab.dataset.projectTab));
      tab.addEventListener("keydown", event => {
        if (event.key === "ArrowRight") {
          event.preventDefault();
          const next = tabs[(i + 1) % tabs.length];
          activateTab(next.dataset.projectTab, true);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          const prev = tabs[(i - 1 + tabs.length) % tabs.length];
          activateTab(prev.dataset.projectTab, true);
        } else if (event.key === "Home") {
          event.preventDefault();
          activateTab(tabs[0].dataset.projectTab, true);
        } else if (event.key === "End") {
          event.preventDefault();
          activateTab(tabs[tabs.length - 1].dataset.projectTab, true);
        }
      });
    }

    async function loadProjects() {
      if (!listContainer) return;
      renderState(listContainer, { type: "loading", message: "프로젝트를 불러오는 중입니다..." });
      try {
        const items = await window.VodaAPI.list("projects");
        if (!items || !items.length) {
          if (reportSection) reportSection.hidden = false;
          renderState(listContainer, { type: "empty", message: "등록된 프로젝트가 없습니다." });
          return;
        }
        clear(listContainer);
        const list = el("div", { className: "project-list" });
        let hasAndongReport = false;
        for (const item of items) {
          const photo = Array.isArray(item.photos) && item.photos.length ? item.photos[0] : null;
          const linkInfo = classifyLink(item.link);
          const isAndongReport = isAndongReportLink(linkInfo);
          if (isAndongReport) hasAndongReport = true;

          const bodyCol = el("div", { className: "project-body" });
          if (item.projectCategory) {
            bodyCol.append(el("div", { className: "project-header" },
              el("span", { className: "tag project-category", text: item.projectCategory })
            ));
          }
          bodyCol.append(
            el("h2", { className: "project-title", text: item.title || "" }),
            el("p", { className: "project-desc", text: item.description || "" })
          );
          if (isAndongReport) {
            bodyCol.append(el("div", { className: "btn-row" },
              el("a", {
                href: linkInfo.href,
                className: "btn btn-primary",
                text: "보고서 읽기"
              }),
              el("a", {
                href: ANDONG_REPORT_DOCX,
                className: "btn",
                download: true,
                text: "Word 다운로드"
              })
            ));
          } else if (linkInfo) {
            const linkAttrs = {
              href: linkInfo.href,
              className: "managed-project-link",
              text: linkInfo.external ? "바로가기 (새 탭)" : "자세히 보기"
            };
            if (linkInfo.external) {
              linkAttrs.target = "_blank";
              linkAttrs.rel = "noopener noreferrer";
            }
            bodyCol.append(el("a", linkAttrs));
          }

          const entry = el("article", {
            className: photo ? "project-entry has-photo" : "project-entry"
          }, bodyCol);

          if (photo) {
            entry.append(el("img", {
              src: photo.url,
              alt: item.title || "프로젝트 대표 사진",
              className: "project-photo",
              loading: "lazy"
            }));
          }

          list.append(entry);
        }
        if (reportSection) reportSection.hidden = hasAndongReport;
        listContainer.append(list);
      } catch (error) {
        if (reportSection) reportSection.hidden = false;
        renderState(listContainer, {
          type: "error",
          message: error.message || "프로젝트를 불러오지 못했습니다.",
          onRetry: loadProjects
        });
      }
    }

    activateTab("list");
    loadProjects();
  }

  document.addEventListener("DOMContentLoaded", () => {
    initActivitiesPage();
    initProjectsPage();
  });
})();
