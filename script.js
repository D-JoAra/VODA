/*
 * VODA 방문자 페이지 기능
 *
 * 담당 기능
 * 1. 공통 Header / Footer / 모바일 메뉴
 * 2. Home 공지 목록과 분류
 * 3. Projects 내부 탭
 * 4. Board 고정 공지 / 검색 / 분류 / 페이지 이동 / 상세 조회
 *
 * 다른 파일의 담당 기능
 * - admin.js: 콘텐츠 등록·수정·삭제
 * - content.js: 프로젝트·활동 표시와 사진 슬라이더
 *
 * 게시글은 /api/content/board 서버 API에서 불러옵니다.
 */

(() => {
  "use strict";

  /* ========================================
     1. 공통 설정
     ======================================== */

  // 메뉴를 추가하거나 순서를 바꿀 때 이 배열을 수정하세요.
  const NAV_ITEMS = [
    ["/", "Home"],
    ["about", "About"],
    ["activities", "Activities"],
    ["projects", "Projects"],
    ["board", "Board"],
    ["apply", "Apply"]
  ];

  const CATEGORY_LABELS = {
    notice: "공지",
    activity: "활동",
    recruit: "모집"
  };

  const HOME_POST_LIMIT = 6;
  const BOARD_PAGE_SIZE = 6;

  /* ========================================
     2. 공통 도우미
     ======================================== */

  // 사용자 입력은 innerHTML 대신 textContent로 표시합니다.
  function createElement(tag, className, text) {
    const element = document.createElement(tag);

    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;

    return element;
  }

  let serverPosts = [];
  function readPosts() { return serverPosts; }

  function categoryLabel(category) {
    return CATEGORY_LABELS[category] || "공지";
  }

  /* ========================================
     3. 공통 Header / Footer
     ======================================== */

  function setupLayout() {
    const header = document.querySelector("#site-header");
    const footer = document.querySelector("#site-footer");

    const currentPage =
      location.pathname.split("/").pop() || "/";

    if (header) {
      // Static navigation and brand markup only.
      header.innerHTML = `
        <div class="wrap header-inner">
          <a class="logo" href="/" aria-label="VODA 홈">
            <img src="images/logo.webp" alt="VODA" width="788" height="190">
          </a>

          <button
            class="menu-button"
            type="button"
            aria-label="메뉴 열기"
            aria-expanded="false"
            aria-controls="site-navigation"
          >메뉴</button>

          <nav
            id="site-navigation"
            class="nav"
            aria-label="주 메뉴"
          >
            ${NAV_ITEMS.map(([file, label]) => {
              const active = file === currentPage;
              const classes = [
                active ? "active" : "",
                label === "Apply" ? "apply-nav" : ""
              ].filter(Boolean).join(" ");

              return `
                <a
                  href="${file}"
                  class="${classes}"
                  ${active ? 'aria-current="page"' : ""}
                >${label}</a>
              `;
            }).join("")}
          </nav>
        </div>
      `;

      const menuButton = header.querySelector(".menu-button");
      const navigation = header.querySelector(".nav");

      function closeMenu() {
        navigation.classList.remove("open");
        menuButton.setAttribute("aria-expanded", "false");
        menuButton.setAttribute("aria-label", "메뉴 열기");
        menuButton.textContent = "메뉴";
      }

      menuButton.addEventListener("click", () => {
        const open = navigation.classList.toggle("open");

        menuButton.setAttribute("aria-expanded", String(open));
        menuButton.setAttribute(
          "aria-label",
          open ? "메뉴 닫기" : "메뉴 열기"
        );
        menuButton.textContent = open ? "닫기" : "메뉴";
      });

      header.addEventListener("keydown", event => {
        if (
          event.key === "Escape" &&
          navigation.classList.contains("open")
        ) {
          closeMenu();
          menuButton.focus();
        }
      });

      // Reset mobile menu state when resizing back to desktop width.
      window.matchMedia("(max-width: 720px)")
        .addEventListener("change", closeMenu);
    }

    if (footer) {
      footer.innerHTML = `
        <div class="wrap footer-inner">
          <div class="footer-brand">
            <a class="logo" href="/" aria-label="VODA 홈">
              <img src="images/logo.webp" alt="VODA" width="788" height="190">
            </a>
            <span class="footer-note">Value-Oriented Data Analysis · 대학문화유니온과 함께합니다</span>
          </div>
          <p class="footer-colophon">제목은 IBM Plex Sans KR, 본문은 Pretendard로 짰습니다.</p>
          <div class="footer-links">
            <a href="https://www.instagram.com/voda_data_ai" target="_blank" rel="noopener noreferrer">인스타그램</a>
            <a href="admin">관리자</a>
          </div>
        </div>
      `;
    }
  }

  /* ========================================
     4. Home 공지 목록
     ======================================== */

  function setupHome() {
    const root = document.querySelector("#home-notices");
    const list = document.querySelector("#home-posts");

    if (!root || !list) return;

    const buttons = root.querySelectorAll("[data-category]");
    let selectedCategory = "all";

    function render() {
      const more = root.querySelector('.home-more');
      if (more) more.href = selectedCategory === 'activity' ? '/activities' : '/board';
      const posts = readPosts().filter(post =>
        selectedCategory === "all" ||
        post.category === selectedCategory
      );

      list.replaceChildren();

      if (posts.length === 0) {
        list.append(
          createElement("li", "empty", "등록된 게시글이 없습니다.")
        );
        return;
      }

      posts.slice(0, HOME_POST_LIMIT).forEach(post => {
        const row = createElement("li", "post-row");

        const link = createElement("a", "post-title");
        const badge = createElement("span", "post-cat", categoryLabel(post.category));
        const text = createElement("span", "post-text", post.title);
        link.append(badge, text);

        link.href = post.source === 'activities'
          ? `/activities#activity-${encodeURIComponent(post.id)}`
          : `/board?id=${encodeURIComponent(post.id)}`;

        const date = createElement("time", "post-date", post.date);

        row.append(link, date);
        list.append(row);
      });
    }

    buttons.forEach(button => {
      // 분류 버튼은 탭이 아니라 선택 버튼으로 처리합니다.
      button.removeAttribute("aria-selected");

      button.setAttribute(
        "aria-pressed",
        String(button.dataset.category === selectedCategory)
      );

      button.addEventListener("click", () => {
        selectedCategory = button.dataset.category;

        buttons.forEach(otherButton => {
          const selected = otherButton === button;

          otherButton.classList.toggle("active", selected);
          otherButton.setAttribute("aria-pressed", String(selected));
        });

        render();
      });
    });

    render();


  }

  /* ========================================
     5. Projects 내부 탭
     ======================================== */

  function setupProjectTabs() {
    const buttons = document.querySelectorAll("[data-project-tab]");
    const panels = document.querySelectorAll("[data-project-panel]");

    if (buttons.length === 0) return;

    const embeddedGame = document.querySelector('#minigame-frame');
    embeddedGame?.addEventListener('load', () => {
      const panel = document.querySelector('[data-project-panel="minigame"]');
      embeddedGame.contentWindow?.postMessage({type:'voda-game-visibility',visible:!panel.hidden}, '*');
    });

    function selectTab(selectedButton) {
      buttons.forEach(button => {
        const selected = button === selectedButton;

        button.classList.toggle("active", selected);
        button.setAttribute("aria-pressed", String(selected));
      });

      panels.forEach(panel => {
        panel.hidden =
          panel.dataset.projectPanel !==
          selectedButton.dataset.projectTab;
      });
      const gameFrame = document.querySelector('#minigame-frame');
      if (gameFrame) {
        const visible = selectedButton.dataset.projectTab === 'minigame';
        if (visible && !gameFrame.getAttribute('src')) gameFrame.src = gameFrame.dataset.src;
        gameFrame.contentWindow?.postMessage({type:'voda-game-visibility',visible}, '*');
      }
    }

    buttons.forEach(button => {
      button.addEventListener("click", () => selectTab(button));
    });

    selectTab(
      Array.from(buttons).find(button =>
        button.classList.contains("active")
      ) || buttons[0]
    );
  }

  /* ========================================
     6. Board 조회 기능
     ======================================== */

  function setupBoard() {
    const listView = document.querySelector("#voda-board-list");

    if (!listView) return;

    const pinnedArea = document.querySelector("#voda-board-pinned");
    const list = document.querySelector("#voda-board-posts");
    const pagination = document.querySelector("#voda-board-pagination");
    const searchForm = document.querySelector("#voda-board-search");
    const filters = document.querySelectorAll("[data-board-category]");
    const detailView = document.querySelector("#voda-board-detail");
    const backButton = document.querySelector("#voda-board-back");

    let posts = readPosts();
    let selectedCategory = "all";
    let keyword = "";
    let currentPage = 1;

    // Board 목록과 고정 공지는 같은 상세 주소를 사용합니다.
    function detailURL(id) {
      const url = new URL(location.href);

      url.searchParams.delete("id");
      url.hash = `post=${encodeURIComponent(id)}`;

      return url.href;
    }

    /* 고정 공지가 있을 때만 최신 두 개까지 표시합니다. */
    function renderPinned() {
      pinnedArea.replaceChildren();

    const pinnedPosts = posts
      .filter(post => post.pinned)
      .slice(0, 2);

    // 고정 공지가 없으면 영역 전체를 숨깁니다.
    pinnedArea.hidden = pinnedPosts.length === 0;

    for (const post of pinnedPosts) {
      const link = createElement("a", "board-pin");
      link.href = detailURL(post.id);

      link.append(
        createElement("span", "board-pin-label", "고정 공지"),
        createElement("span", "board-pin-title", post.title),
        createElement("span", "board-pin-date", post.date)
      );

      pinnedArea.append(link);
    }
  }

    /* 분류·검색 결과와 페이지 버튼 표시 */
    function renderList() {
      const filtered = posts.filter(post => {
        const categoryMatches =
          selectedCategory === "all" ||
          post.category === selectedCategory;

        const titleMatches = post.title
          .toLocaleLowerCase()
          .includes(keyword.toLocaleLowerCase());

        return categoryMatches && titleMatches;
      });

      const pageCount = Math.max(
        1,
        Math.ceil(filtered.length / BOARD_PAGE_SIZE)
      );

      currentPage = Math.min(currentPage, pageCount);

      const visible = filtered.slice(
        (currentPage - 1) * BOARD_PAGE_SIZE,
        currentPage * BOARD_PAGE_SIZE
      );

      list.replaceChildren();

      if (visible.length === 0) {
        list.append(
          createElement(
            "li",
            "board-empty",
            keyword
              ? "검색 결과가 없습니다."
              : "등록된 게시글이 없습니다."
          )
        );
      }

      visible.forEach(post => {
        const row = createElement("li", "board-post-item");

        const label = createElement(
          "span",
          "board-post-category",
          categoryLabel(post.category)
        );

        const link = createElement(
          "a",
          "board-post-link",
          post.title
        );

        link.href = detailURL(post.id);

        row.append(
          label,
          link,
          createElement("time", "", post.date)
        );

        list.append(row);
      });

      pagination.replaceChildren();

      for (let number = 1; number <= pageCount; number++) {
        const button = createElement("button", "", String(number));

        button.type = "button";
        button.classList.toggle("active", number === currentPage);
        button.setAttribute("aria-label", `${number}페이지`);

        if (number === currentPage) {
          button.setAttribute("aria-current", "page");
        }

        button.addEventListener("click", () => {
          currentPage = number;
          renderList();
        });

        pagination.append(button);
      }
    }

    /* URL에 게시글 ID가 있으면 상세 화면 표시 */
    function renderDetail() {
      const hash = new URLSearchParams(location.hash.slice(1));
      const query = new URLSearchParams(location.search);
      const id = hash.get("post") || query.get("id");

      listView.hidden = Boolean(id);
      detailView.hidden = !id;

      if (!id) return;

      const post = posts.find(item => item.id === id);

      detailView.querySelector("h2").textContent =
        post ? post.title : "게시글을 찾을 수 없습니다.";

      detailView.querySelector(".board-detail-meta").textContent =
        post
          ? `${categoryLabel(post.category)} · ${post.date}`
          : "";

      detailView.querySelector(".board-detail-body").textContent =
        post ? post.content : "";
    }

    filters.forEach(button => {
      button.addEventListener("click", () => {
        selectedCategory = button.dataset.boardCategory;
        currentPage = 1;

        filters.forEach(otherButton => {
          const selected = otherButton === button;

          otherButton.classList.toggle("active", selected);
          otherButton.setAttribute("aria-pressed", String(selected));
        });

        renderList();
      });
    });

    searchForm.addEventListener("submit", event => {
      event.preventDefault();

      keyword = searchForm.elements.keyword.value.trim();
      currentPage = 1;

      renderList();
    });

    backButton.addEventListener("click", () => {
      const url = new URL(location.href);

      url.searchParams.delete("id");
      url.hash = "";

      history.pushState(null, "", url);
      renderDetail();
    });

    window.addEventListener("hashchange", renderDetail);
    window.addEventListener("popstate", renderDetail);


    renderPinned();
    renderList();
    renderDetail();
  }

  /* ========================================
     7. 페이지별 기능 실행
     해당 요소가 없는 페이지에서는 실행하지 않습니다.
     ======================================== */

  setupLayout();

  // Home masthead dateline: today's date in Seoul, like a printed bulletin.
  const frontDate = document.querySelector('#front-date');
  if (frontDate) {
    const now = new Date();
    frontDate.dateTime = now.toLocaleDateString('sv-SE', {timeZone: 'Asia/Seoul'});
    frontDate.textContent = now.toLocaleDateString('ko-KR', {
      timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric', weekday: 'long'
    });
  }

  const secretTrigger = document.querySelector('#secret-quiz-trigger');
  if (secretTrigger) {
    let taps = 0, lastTap = 0;
    secretTrigger.addEventListener('click', () => {
      const now = Date.now();
      taps = now - lastTap > 2000 ? 1 : taps + 1;
      lastTap = now;
      if (taps >= 5) location.assign('/analysis/quiz/');
    });
  }
  setupProjectTabs();
  const postList = document.querySelector('#home-posts, #voda-board-posts');
  if (postList) {
    const isHome = postList.id === 'home-posts';
    let started = false;

    function toActivityPost(item) {
      return {
        ...item,
        source: 'activities',
        category: 'activity',
        date: new Date(item.createdAt).toLocaleDateString('sv-SE', {timeZone: 'Asia/Seoul'}).replaceAll('-', '.')
      };
    }

    async function loadPosts() {
      postList.setAttribute('aria-busy', 'true');
      postList.replaceChildren(createElement('li', 'empty', '불러오는 중입니다.'));
      // allSettled: one failing source (e.g. activities) must not hide the other.
      const [board, activities] = await Promise.allSettled([
        VodaAPI.list('board'),
        isHome ? VodaAPI.list('activities') : Promise.resolve([])
      ]);
      postList.removeAttribute('aria-busy');
      if (board.status === 'rejected' && (!isHome || activities.status === 'rejected')) {
        const row = createElement('li', 'empty', '게시글을 불러오지 못했습니다. ' + board.reason.message + ' ');
        const retry = createElement('button', 'board-button', '다시 시도');
        retry.type = 'button';
        retry.addEventListener('click', loadPosts);
        row.append(retry);
        postList.replaceChildren(row);
        return;
      }
      const posts = board.status === 'fulfilled' ? board.value : [];
      const activityPosts = activities.status === 'fulfilled' ? activities.value.map(toActivityPost) : [];
      serverPosts = isHome
        ? [...posts, ...activityPosts].sort((a, b) => b.createdAt - a.createdAt || String(b.id).localeCompare(String(a.id)))
        : posts;
      if (started) return;  // setup* attach listeners; run them once only
      started = true;
      setupHome();
      setupBoard();
    }

    loadPosts();
  }
})();
