(() => {
  "use strict";

  const DATA = window.CUTE;
  if (!DATA) return;

  // A shelf with no entries is left out of the page: its tab and its panel are removed.
  const FONTS = Array.isArray(DATA.fonts) ? DATA.fonts : [];
  const CHROME = Array.isArray(DATA.chrome) ? DATA.chrome : [];

  const STORAGE_KEY = "themmey:theme";
  const WIN_FONT_STORAGE_KEY = "themmey:win-font";
  const DEFAULT_FONT_SAMPLE = "The quick brown fox jumps over 0123456789 — cozy screens";

  const themeMap = new Map(DATA.themes.map((t) => [t.slug, t]));

  function themeOs(theme) {
    if (!theme) return null;
    return theme.os || (theme.windows ? "windows" : null);
  }

  function osCursorSpec(theme) {
    switch (theme.slug) {
      case "apple-ii":
      case "classic-mac-os":
      case "ubuntu-human":
      case "cde":
      case "gnome-tango":
      case "commodore-64":
      case "atari-st":
      case "dec-vt220":
      case "haiku":
        return { shape: "block", blink: true };
      case "phosphor-amber":
      case "mac-os-x-pro":
      case "xterm":
      case "mac-os-x-homebrew":
      case "amiga-workbench":
      case "kde-breeze":
        return { shape: "block", blink: false };
      case "ibm-3270":
        return { shape: "underline", blink: false };
      case "campbell":
      case "system-7":
      case "mac-os-x-aqua":
        return { shape: "bar", blink: true };
      default:
        return { shape: "underline", blink: true };
    }
  }

  function resolveDefaultDark() {
    if (DATA.site && DATA.site.defaultDark && themeMap.has(DATA.site.defaultDark)) {
      return DATA.site.defaultDark;
    }
    const firstDark = DATA.themes.find((t) => t.dark);
    return (firstDark || DATA.themes[0]).slug;
  }

  function resolveDefaultLight() {
    if (DATA.site && DATA.site.defaultLight && themeMap.has(DATA.site.defaultLight)) {
      return DATA.site.defaultLight;
    }
    const firstLight = DATA.themes.find((t) => !t.dark);
    return (firstLight || DATA.themes[0]).slug;
  }

  // ---------------- Color & WCAG Contrast Engine ----------------

  function hexToRgb(hex) {
    if (!hex || typeof hex !== "string") return [24, 24, 28];
    let h = hex.trim().replace(/^#/, "");
    if (h.length === 3) {
      h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    }
    if (h.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(h)) return [24, 24, 28];
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToHex([r, g, b]) {
    const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
    return (
      "#" +
      [clamp(r), clamp(g), clamp(b)]
        .map((v) => v.toString(16).padStart(2, "0"))
        .join("")
    );
  }

  function rgbaStr(hex, alpha) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function relativeLuminance(hex) {
    const [r, g, b] = hexToRgb(hex).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function contrastRatio(hexA, hexB) {
    const l1 = relativeLuminance(hexA);
    const l2 = relativeLuminance(hexB);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function mixHex(hexA, hexB, weightB) {
    const a = hexToRgb(hexA);
    const b = hexToRgb(hexB);
    const t = Math.max(0, Math.min(1, weightB));
    return rgbToHex([
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ]);
  }

  function minContrast(fg, backgrounds) {
    let min = Infinity;
    for (const bg of backgrounds) {
      const r = contrastRatio(fg, bg);
      if (r < min) min = r;
    }
    return min;
  }

  function ensureContrast(candidate, backgrounds, target, fallbackTarget) {
    if (minContrast(candidate, backgrounds) >= target) return candidate;
    // Progressively blend toward fallbackTarget (preserving hue as much as possible)
    for (let i = 1; i <= 20; i++) {
      const mixed = mixHex(candidate, fallbackTarget, i / 20);
      if (minContrast(mixed, backgrounds) >= target) return mixed;
    }
    return fallbackTarget;
  }

  function computeThemeTokens(theme) {
    const c = theme.colors;
    const bg = c.bg;
    const bgLum = relativeLuminance(bg);
    const isDark = bgLum < 0.24;

    // 1. Surface ladder: gentle, distinct elevation from bg
    let surface = c.widget || c.frame || bg;
    const surfDist = contrastRatio(surface, bg);
    if (surfDist < 1.06 || surfDist > 1.75) {
      if (isDark) {
        surface = mixHex(bg, "#ffffff", bgLum < 0.02 ? 0.065 : 0.055);
      } else {
        surface = bgLum > 0.85 ? mixHex(bg, "#000000", 0.035) : mixHex(bg, "#ffffff", 0.36);
      }
    }

    let surface2 = c.input || c.frame || surface;
    if (contrastRatio(surface2, surface) < 1.05 || contrastRatio(surface2, bg) > 1.85) {
      if (isDark) {
        surface2 = mixHex(surface, "#ffffff", 0.045);
      } else {
        surface2 = bgLum > 0.85 ? mixHex(bg, "#000000", 0.065) : mixHex(bg, "#000000", 0.04);
      }
    }

    const surfaceHover = isDark
      ? mixHex(surface, "#ffffff", 0.08)
      : mixHex(surface, "#000000", 0.055);

    const surfaces = [bg, surface, surface2];

    // 2. Safe primary ink (--fg): >= 4.5:1 against all surfaces
    const hardInk = isDark ? "#f7f7fa" : "#15161a";
    const fg = ensureContrast(c.fg, surfaces, 4.8, hardInk);

    // 3. Safe muted ink (--muted): tinted from theme's muted hue, >= 4.5:1 on all surfaces
    const mutedSeed = c.muted || mixHex(fg, bg, 0.35);
    const muted = ensureContrast(mutedSeed, surfaces, 4.6, fg);

    // 4. Borders: crisp, subtle, never invisible even on #000000 or #ffffff
    let border = c.border || mixHex(bg, fg, 0.14);
    const bCr = contrastRatio(border, bg);
    if (bCr < 1.18 || bCr > 2.4) {
      border = mixHex(bg, fg, isDark ? 0.15 : 0.14);
    }
    const borderStrong = mixHex(bg, fg, isDark ? 0.28 : 0.26);

    // 5. Accent for readable text/links/badges (--accent-text >= 4.5:1 on all surfaces)
    const rawAccent = c.accent || fg;
    let accentText = ensureContrast(rawAccent, surfaces, 4.6, fg);

    // 5b. The same ink sits on its own soft tint (chips, badges, active filter):
    // keep it >= 4.5:1 there too, first by deepening the ink, then by thinning the tint.
    let softAlpha = isDark ? 0.16 : 0.12;
    const tinted = (ink, a) => surfaces.map((sf) => mixHex(sf, ink, a));
    const inkOnTint = (ink, a) => minContrast(ink, [...surfaces, ...tinted(ink, a)]);
    const accentSeed = accentText;
    findInk: for (const a of [softAlpha, softAlpha * 0.6, softAlpha * 0.3, 0]) {
      for (let i = 0; i <= 20; i++) {
        const ink = mixHex(accentSeed, hardInk, i / 20);
        if (inkOnTint(ink, a) >= 4.6) {
          accentText = ink;
          softAlpha = a;
          break findInk;
        }
      }
    }

    // 6. Solid accent fill (--accent-bg) + readable label on it (--on-accent >= 4.5:1)
    let accentBg = rawAccent;
    if (contrastRatio(accentBg, bg) < 1.5) {
      accentBg = ensureContrast(rawAccent, [bg], 2.4, fg);
    }
    const darkInk = contrastRatio(bg, accentBg) >= 4.6 && isDark ? bg : "#14151a";
    const lightInk = "#fbfbfd";
    let onAccent =
      contrastRatio(darkInk, accentBg) >= contrastRatio(lightInk, accentBg)
        ? darkInk
        : lightInk;

    if (contrastRatio(onAccent, accentBg) < 4.55) {
      // Shift accentBg away from onAccent until contrast passes 4.6:1
      const shiftTarget = onAccent === lightInk ? "#111216" : "#ffffff";
      for (let i = 1; i <= 16; i++) {
        const candidate = mixHex(accentBg, shiftTarget, i / 16);
        if (contrastRatio(onAccent, candidate) >= 4.6) {
          accentBg = candidate;
          break;
        }
      }
      // Final safety fallback
      if (contrastRatio(onAccent, accentBg) < 4.5) {
        accentBg = fg;
        onAccent = contrastRatio(bg, fg) >= 4.5 ? bg : isDark ? "#14151a" : "#fbfbfd";
      }
    }

    // 7. Selection highlight + text (>= 4.5:1 guaranteed)
    let selectionBg = c.selection || mixHex(bg, rawAccent, 0.28);
    let selectionFg =
      contrastRatio(fg, selectionBg) >= 4.5
        ? fg
        : contrastRatio("#14151a", selectionBg) >= contrastRatio("#fbfbfd", selectionBg)
          ? "#14151a"
          : "#fbfbfd";
    if (contrastRatio(selectionFg, selectionBg) < 4.5) {
      const targetBg = selectionFg === "#fbfbfd" ? "#111216" : "#ffffff";
      for (let i = 1; i <= 16; i++) {
        const cand = mixHex(selectionBg, targetBg, i / 16);
        if (contrastRatio(selectionFg, cand) >= 4.6) {
          selectionBg = cand;
          break;
        }
      }
    }

    // 8. Focus ring (>= 3.2:1 against bg and surface)
    const focusRing = minContrast(accentText, [bg, surface]) >= 3.2 ? accentText : fg;

    // 9. Retro desktop frame tokens (solid outline, hard offset shadow, tinted title strip, dot grid)
    const outline = isDark
      ? ensureContrast(mixHex(mixHex(bg, fg, 0.34), rawAccent, 0.22), surfaces, 2.2, fg)
      : ensureContrast(mixHex(fg, rawAccent, 0.22), surfaces, 3.8, fg);

    const shadowHard = isDark
      ? bgLum < 0.018
        ? mixHex(bg, accentText, 0.34)
        : mixHex(bg, "#000000", 0.64)
      : mixHex(bg, outline, 0.44);

    let titlebarBg = mixHex(surface, rawAccent, isDark ? 0.16 : 0.17);
    if (contrastRatio(titlebarBg, surface) < 1.04) {
      titlebarBg = surface2;
    }
    const titlebarFg = ensureContrast(fg, [titlebarBg], 4.8, hardInk);

    const dotPattern = rgbaStr(mixHex(fg, rawAccent, 0.42), isDark ? 0.13 : 0.18);

    return {
      isDark,
      bg,
      surface,
      surface2,
      surfaceHover,
      barBg: surface,
      fg,
      muted,
      border,
      borderStrong,
      outline,
      shadowHard,
      titlebarBg,
      titlebarFg,
      dotPattern,
      accent: rawAccent,
      accentText,
      accentSoft: rgbaStr(accentText, softAlpha),
      accentBg,
      onAccent,
      focusRing,
      selectionBg,
      selectionFg,
      swatch1: rawAccent,
      swatch2: c.green || c.func || rawAccent,
      swatch3: c.blue || c.cyan || rawAccent,
      specular: isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(255, 255, 255, 0.65)",
    };
  }

  // ---------------- Clipboard & Announcements ----------------

  const liveAnnouncer = document.getElementById("live-announcer");
  let announceTimer = null;

  function announce(msg) {
    if (!liveAnnouncer) return;
    liveAnnouncer.textContent = "";
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      liveAnnouncer.textContent = msg;
    }, 30);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {
        // Fall through to execCommand fallback
      }
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (_) {
      return false;
    }
  }

  const copiedTimers = new WeakMap();

  function resetCopied(btn) {
    clearTimeout(copiedTimers.get(btn));
    copiedTimers.delete(btn);
    btn.classList.remove("is-copied");
    btn.style.width = "";
  }

  function flashCopied(btn, labelEl, idleText, ok = true) {
    // Hold the current width so nothing beside the button moves while the label changes
    btn.style.width = `${btn.getBoundingClientRect().width}px`;
    btn.classList.toggle("is-copied", ok);
    if (labelEl) labelEl.textContent = ok ? "Copied" : "Failed";
    clearTimeout(copiedTimers.get(btn));
    copiedTimers.set(
      btn,
      setTimeout(() => {
        resetCopied(btn);
        if (labelEl) labelEl.textContent = idleText;
      }, 1500)
    );
  }

  // ---------------- SVG Icon Helper (Lucide paths only) ----------------

  function svgEl(paths, cls = "icon icon-xs") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", cls);
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = paths;
    return svg;
  }

  const LUCIDE = {
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    arrowUpRight: '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  };

  // ---------------- Populate Site Chrome ----------------

  document.title = DATA.site.title;
  document.getElementById("site-title").textContent = DATA.site.title;
  document.getElementById("site-tagline").textContent = DATA.site.tagline;
  document.getElementById("author-name").textContent = `@${DATA.site.author}`;
  document.getElementById("author-link").href = DATA.site.repo;
  const releaseNote = document.getElementById("release-note");
  if (releaseNote && DATA.site.release && DATA.site.release.version && DATA.site.release.summary) {
    document.getElementById("release-version").textContent = DATA.site.release.version;
    document.getElementById("release-summary").textContent = DATA.site.release.summary;
    releaseNote.href = DATA.site.release.url || `${DATA.site.repo.replace(/\/+$/, "")}/releases`;
    releaseNote.hidden = false;
  }
  document.getElementById("footer-repo").href = DATA.site.repo;
  const footerCredits = document.getElementById("footer-credits");
  if (footerCredits && DATA.site.repo) {
    footerCredits.href = `${DATA.site.repo.replace(/\/+$/, "")}/blob/main/CREDITS.md`;
  }

  // Install commands
  const installList = document.getElementById("install-list");
  DATA.site.install.forEach((cmd, idx) => {
    const row = document.createElement("div");
    row.className = "install-row";

    const code = document.createElement("code");
    code.className = "install-cmd";
    code.textContent = cmd;
    code.title = cmd;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy-btn";
    btn.setAttribute("aria-label", `Copy install command ${idx + 1}`);
    btn.appendChild(svgEl(LUCIDE.copy, "icon icon-xs icon-copy"));
    btn.appendChild(svgEl(LUCIDE.check, "icon icon-xs icon-check"));
    const span = document.createElement("span");
    span.textContent = "Copy";
    btn.appendChild(span);

    btn.addEventListener("click", async () => {
      const ok = await copyText(cmd);
      flashCopied(btn, span, "Copy", ok);
      announce(ok ? `Copied ${cmd}` : "Copy failed");
    });

    row.append(code, btn);
    installList.appendChild(row);
  });

  // Tab counts
  const darkCount = DATA.themes.filter((t) => t.dark).length;
  const lightCount = DATA.themes.length - darkCount;
  const osWindowsCount = DATA.themes.filter((t) => themeOs(t) === "windows").length;
  const osMacCount = DATA.themes.filter((t) => themeOs(t) === "mac").length;
  const osLinuxCount = DATA.themes.filter((t) => themeOs(t) === "linux").length;
  const osCount = osWindowsCount + osMacCount + osLinuxCount;
  document.getElementById("count-tab-themes").textContent = String(DATA.themes.length);
  document.getElementById("count-tab-fonts").textContent = String(FONTS.length);
  document.getElementById("count-tab-chrome").textContent = String(CHROME.length);
  document.getElementById("count-all").textContent = String(DATA.themes.length);
  document.getElementById("count-dark").textContent = String(darkCount);
  document.getElementById("count-light").textContent = String(lightCount);
  document.getElementById("count-os").textContent = String(osCount);
  document.getElementById("count-os-all").textContent = String(osCount);
  document.getElementById("count-os-windows").textContent = String(osWindowsCount);
  document.getElementById("count-os-mac").textContent = String(osMacCount);
  document.getElementById("count-os-linux").textContent = String(osLinuxCount);

  // ---------------- Theme Application State ----------------

  let activeSlug = null;
  const cardBySlug = new Map();
  const activeNameEl = document.getElementById("active-theme-name");
  const activeCopyBtn = document.getElementById("active-copy-btn");
  const activeCopyLabel = document.getElementById("active-copy-label");
  const modeToggleBtn = document.getElementById("mode-toggle");
  const metaThemeColor = document.querySelector('meta[name="theme-color"]');

  function applyTheme(slug, options = {}) {
    const { persist = true, updateUrl = false } = options;
    const theme = themeMap.get(slug);
    if (!theme) return;

    const tokens = computeThemeTokens(theme);
    const root = document.documentElement;
    const s = root.style;

    s.setProperty("--bg", tokens.bg);
    s.setProperty("--surface", tokens.surface);
    s.setProperty("--surface-2", tokens.surface2);
    s.setProperty("--surface-hover", tokens.surfaceHover);
    s.setProperty("--bar-bg", tokens.barBg);
    s.setProperty("--fg", tokens.fg);
    s.setProperty("--muted", tokens.muted);
    s.setProperty("--border", tokens.border);
    s.setProperty("--border-strong", tokens.borderStrong);
    s.setProperty("--outline", tokens.outline);
    s.setProperty("--shadow-hard", tokens.shadowHard);
    s.setProperty("--titlebar-bg", tokens.titlebarBg);
    s.setProperty("--titlebar-fg", tokens.titlebarFg);
    s.setProperty("--dot-pattern", tokens.dotPattern);
    s.setProperty("--accent", tokens.accent);
    s.setProperty("--accent-text", tokens.accentText);
    s.setProperty("--accent-soft", tokens.accentSoft);
    s.setProperty("--accent-bg", tokens.accentBg);
    s.setProperty("--on-accent", tokens.onAccent);
    s.setProperty("--focus-ring", tokens.focusRing);
    s.setProperty("--selection-bg", tokens.selectionBg);
    s.setProperty("--selection-fg", tokens.selectionFg);
    s.setProperty("--swatch-1", tokens.swatch1);
    s.setProperty("--swatch-2", tokens.swatch2);
    s.setProperty("--swatch-3", tokens.swatch3);
    s.setProperty("--specular", tokens.specular);

    const os = themeOs(theme);
    root.style.colorScheme = tokens.isDark ? "dark" : "light";
    root.dataset.mode = tokens.isDark ? "dark" : "light";
    root.dataset.windows = theme.windows ? "true" : "false";
    root.dataset.winSlug = theme.windows ? theme.slug : "";
    root.dataset.os = os || "false";
    root.dataset.osSlug = os ? theme.slug : "";
    if (metaThemeColor) metaThemeColor.setAttribute("content", tokens.bg);
    if (modeToggleBtn) {
      const nextAction = tokens.isDark ? "Switch to light mode" : "Switch to dark mode";
      modeToggleBtn.setAttribute("aria-label", nextAction);
      modeToggleBtn.setAttribute("title", nextAction);
    }

    // Update selected state on theme cards without touching layout
    if (activeSlug && cardBySlug.has(activeSlug)) {
      const prev = cardBySlug.get(activeSlug);
      prev.card.classList.remove("is-selected");
      prev.trigger.setAttribute("aria-pressed", "false");
    }
    activeSlug = theme.slug;
    if (cardBySlug.has(activeSlug)) {
      const next = cardBySlug.get(activeSlug);
      next.card.classList.add("is-selected");
      next.trigger.setAttribute("aria-pressed", "true");
    }

    // Update sticky active-theme bar
    activeNameEl.textContent = theme.label;
    resetCopied(activeCopyBtn);
    activeCopyLabel.textContent = `/themmey ${theme.slug}`;
    activeCopyBtn.setAttribute("aria-label", `Copy /themmey ${theme.slug}`);

    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, theme.slug);
      } catch (_) {}
    }

    if (updateUrl) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("theme", theme.slug);
        window.history.replaceState(null, "", url.toString());
      } catch (_) {}
    }
  }

  activeCopyBtn.addEventListener("click", async () => {
    if (!activeSlug) return;
    const cmd = `/themmey ${activeSlug}`;
    const ok = await copyText(cmd);
    flashCopied(activeCopyBtn, activeCopyLabel, cmd, ok);
    announce(ok ? `Copied ${cmd}` : "Copy failed");
  });

  if (modeToggleBtn) {
    modeToggleBtn.addEventListener("click", () => {
      const currentlyDark = document.documentElement.dataset.mode === "dark";
      const nextSlug = currentlyDark ? resolveDefaultLight() : resolveDefaultDark();
      applyTheme(nextSlug, { persist: true, updateUrl: true });
      announce(currentlyDark ? "Switched to light mode" : "Switched to dark mode");
    });
  }

  // ---------------- SHELF 1: Themes ----------------

  const themesGrid = document.getElementById("themes-grid");
  const osSubfilters = document.getElementById("os-subfilters");
  const osSubfilterBtns = Array.from(document.querySelectorAll(".os-sub-pill"));
  const osSectionsWrap = document.getElementById("os-sections");
  const osSectionEls = {
    windows: document.getElementById("os-section-windows"),
    mac: document.getElementById("os-section-mac"),
    linux: document.getElementById("os-section-linux"),
  };
  const osSectionGrids = {
    windows: document.getElementById("themes-grid-windows"),
    mac: document.getElementById("themes-grid-mac"),
    linux: document.getElementById("themes-grid-linux"),
  };
  const osHeadingCounts = {
    windows: document.getElementById("os-heading-count-windows"),
    mac: document.getElementById("os-heading-count-mac"),
    linux: document.getElementById("os-heading-count-linux"),
  };
  const themesEmpty = document.getElementById("themes-empty");
  const emptyDesc = document.getElementById("empty-desc");
  const themesStatus = document.getElementById("themes-status");
  const searchInput = document.getElementById("theme-search");
  const searchClear = document.getElementById("search-clear");
  const filterBtns = Array.from(document.querySelectorAll(".filter-pill"));
  const winFontToggle = document.getElementById("win-font-toggle");
  const winFontStateEl = document.getElementById("win-font-state");

  let activeFilter = "all";
  let activeOsFilter = "all";
  let searchQuery = "";
  let winFontEnabled = true;
  let inOsLayout = false;
  const themeEntries = [];

  function osChromeColors(theme, os) {
    if (os === "windows") {
      switch (theme.slug) {
        case "campbell": return { bar: "#1f1f1f", fg: "#f2f2f2" };
        case "ms-dos": return { bar: "#000000", fg: "#aaaaaa" };
        case "phosphor-amber": return { bar: "#000000", fg: "#ffb000" };
        case "phosphor-green": return { bar: "#000000", fg: "#00ff7c" };
        case "ibm-3270": return { bar: "#000000", fg: "#00ff00" };
        case "qbasic": return { bar: "#aaaaaa", fg: "#000000" };
        case "windows-95": return { bar: "#000080", fg: "#ffffff" };
        case "windows-98": return { bar: "#0a246a", fg: "#ffffff" };
        case "windows-xp": return { bar: "#0054e3", fg: "#ffffff" };
        case "windows-vista": return { bar: "#102436", fg: "#e6f2fa" };
        case "windows-7": return { bar: "#b9d1ea", fg: "#14202e" };
        default: return { bar: "#000080", fg: "#ffffff" };
      }
    }
    if (os === "mac") {
      switch (theme.slug) {
        case "apple-ii": return { bar: "#0a1f0f", fg: "#38ff6e" };
        case "classic-mac-os": return { bar: "#ffffff", fg: "#000000" };
        case "system-7": return { bar: "#dcdcdc", fg: "#111111" };
        case "mac-os-x-aqua": return { bar: "#e6edf6", fg: "#161b24" };
        case "mac-os-x-pro": return { bar: "#1c2027", fg: "#f2f4f8" };
        case "mac-os-x-homebrew": return { bar: "#1c2027", fg: "#f2f4f8" };
        case "amiga-workbench": return { bar: "#ffffff", fg: "#0055aa" };
        case "commodore-64": return { bar: "#6c5eb5", fg: "#352879" };
        case "bbc-micro": return { bar: "#000000", fg: "#ffff00" };
        case "atari-st": return { bar: "#ffffff", fg: "#000000" };
        default: return { bar: "#dcdcdc", fg: "#111111" };
      }
    }
    switch (theme.slug) {
      case "linux-tty": return { bar: "#121212", fg: "#b8b8b8" };
      case "xterm": return { bar: "#ededed", fg: "#000000" };
      case "cde": return { bar: "#2e4e73", fg: "#ffffff" };
      case "ubuntu-human": return { bar: "#24071b", fg: "#f5efea" };
      case "gnome-tango": return { bar: "#24292b", fg: "#eeeeec" };
      case "dec-vt220": return { bar: "#050607", fg: "#d6dce4" };
      case "kde-breeze": return { bar: "#31363b", fg: "#fcfcfc" };
      case "haiku": return { bar: "#ffcb00", fg: "#000000" };
      default: return { bar: "#24292b", fg: "#eeeeec" };
    }
  }

  function applyWinFontState(enabled, persist = true) {
    winFontEnabled = Boolean(enabled);
    document.documentElement.dataset.winFont = winFontEnabled ? "true" : "false";
    if (winFontToggle) {
      winFontToggle.classList.toggle("is-active", winFontEnabled);
      winFontToggle.setAttribute("aria-pressed", String(winFontEnabled));
    }
    if (winFontStateEl) winFontStateEl.textContent = winFontEnabled ? "ON" : "OFF";
    if (persist) {
      try {
        localStorage.setItem(WIN_FONT_STORAGE_KEY, winFontEnabled ? "1" : "0");
      } catch (_) {}
    }
  }

  if (winFontToggle) {
    winFontToggle.addEventListener("click", () => {
      applyWinFontState(!winFontEnabled, true);
      announce(winFontEnabled ? "OS retro console fonts enabled" : "OS retro console fonts disabled");
    });
  }

  function buildThemesGrid() {
    const frag = document.createDocumentFragment();

    for (const theme of DATA.themes) {
      const c = theme.colors;
      const os = themeOs(theme);
      const isDark = relativeLuminance(c.bg) < 0.24;
      const frameCol = c.frame || c.widget || mixHex(c.bg, isDark ? "#ffffff" : "#000000", 0.06);
      const borderCol = c.border || mixHex(c.bg, c.fg, 0.16);
      const safePreviewMuted = ensureContrast(c.muted || c.fg, [c.bg, frameCol], 3.1, c.fg);

      const card = document.createElement("article");
      card.className = os ? `theme-card is-os is-${os}` : "theme-card";
      card.dataset.slug = theme.slug;
      if (os) {
        card.dataset.os = os;
        card.dataset.osSlug = theme.slug;
        if (theme.windows) card.dataset.winSlug = theme.slug;
        const chromeCol = osChromeColors(theme, os);
        card.style.setProperty("--t-win-bar", chromeCol.bar);
        card.style.setProperty("--t-win-fg", chromeCol.fg);
        const cursorSpec = osCursorSpec(theme);
        card.dataset.cursorShape = cursorSpec.shape;
        card.dataset.cursorBlink = cursorSpec.blink ? "true" : "false";
      }
      card.style.setProperty("--t-bg", c.bg);
      // OS cards show the text color the terminals get: toWtScheme lifts a faint
      // foreground (Commodore 64 light blue on blue) to 4.5:1.
      card.style.setProperty("--t-fg", os ? ensureContrast(c.fg, [c.bg], 4.5, isDark ? "#ffffff" : "#000000") : c.fg);
      card.style.setProperty("--t-frame", frameCol);
      card.style.setProperty("--t-border", borderCol);
      // Preview text keeps the theme's own hue; a color too pale to read on the
      // theme's background moves toward its text color until it reaches 3:1.
      const ink = (col) => ensureContrast(col, [c.bg], 3, c.fg);
      card.style.setProperty("--t-accent", ink(c.accent));
      card.style.setProperty("--t-muted", safePreviewMuted);
      card.style.setProperty("--t-red", c.red || c.error || c.accent);
      card.style.setProperty("--t-yellow", ink(c.yellow || c.cls || c.accent));
      card.style.setProperty("--t-green", ink(c.green || c.constant || c.fg));
      card.style.setProperty("--t-cyan", ink(c.cyan || c.blue || c.fg));
      card.style.setProperty("--t-purple", ink(c.purple || c.magenta || c.accent));
      card.style.setProperty("--t-func", ink(c.func || c.blue || c.accent));
      card.style.setProperty("--t-const", ink(c.constant || c.yellow || c.fg));
      card.style.setProperty("--t-cursor", c.cursor || c.accent);

      // Select button wraps the terminal preview + theme label (zero nested buttons)
      const trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "theme-card-trigger";
      trigger.setAttribute("aria-pressed", "false");
      trigger.setAttribute("aria-label", `Apply ${theme.label} theme`);

      const preview = document.createElement("div");
      preview.className = "term-preview";
      preview.setAttribute("aria-hidden", "true");

      const chrome = document.createElement("div");
      chrome.className = "term-chrome";
      if (os === "windows") {
        const badge = theme.slug === "powershell" ? "PS" : "C:\\";
        chrome.innerHTML =
          `<span class="term-win-left"><span class="term-win-badge">${badge}</span>` +
          `<span class="term-title">windows · ${theme.dark ? "dark" : "light"}</span></span>` +
          '<span class="term-win-btns"><span class="term-win-btn">_</span><span class="term-win-btn">□</span><span class="term-win-btn">×</span></span>';
      } else if (os === "mac") {
        chrome.innerHTML =
          '<span class="term-mac-left"><span class="term-mac-controls"><span class="term-mac-btn term-mac-btn-1"></span><span class="term-mac-btn term-mac-btn-2"></span><span class="term-mac-btn term-mac-btn-3"></span></span>' +
          `<span class="term-title">mac · ${theme.dark ? "dark" : "light"}</span></span>` +
          '<span class="term-mac-tag">tty</span>';
      } else if (os === "linux") {
        chrome.innerHTML =
          `<span class="term-linux-left"><span class="term-linux-badge">$</span>` +
          `<span class="term-title">linux · ${theme.dark ? "dark" : "light"}</span></span>` +
          '<span class="term-linux-btns"><span class="term-linux-btn">_</span><span class="term-linux-btn">□</span><span class="term-linux-btn">×</span></span>';
      } else {
        chrome.innerHTML =
          '<span class="term-dots"><span class="term-dot term-dot-1"></span><span class="term-dot term-dot-2"></span><span class="term-dot term-dot-3"></span></span>' +
          `<span class="term-title">${theme.dark ? "dark" : "light"}</span>`;
      }

      const body = document.createElement("div");
      body.className = "term-body";

      const l1 = document.createElement("div");
      l1.className = "term-line";
      const ERA_PROMPTS = { "amiga-workbench": "1>", "commodore-64": "READY.", "bbc-micro": ">", "ibm-3270": "READY" };
      const promptText = ERA_PROMPTS[theme.slug] ||
        (os === "windows"
          ? theme.slug === "powershell" ? "PS C:\\>" : "C:\\>"
          : os === "mac"
            ? "~ %"
            : os === "linux"
              ? "~/projects $"
              : "~");
      l1.innerHTML = `<span class="t-prompt"></span> <span class="t-cmd">/themmey</span> <span class="t-arg"></span>`;
      l1.querySelector(".t-prompt").textContent = promptText;
      l1.querySelector(".t-arg").textContent = theme.slug;

      const l2 = document.createElement("div");
      l2.className = "term-line";
      l2.innerHTML =
        '<span class="t-kw">const</span> <span class="t-fn">theme</span> = <span class="t-str">"cozy"</span>;';

      const l3 = document.createElement("div");
      l3.className = "term-line";
      l3.innerHTML =
        '<span class="t-muted">// ready</span> <span class="t-const">100%</span><span class="t-cursor"></span>';

      body.append(l1, l2, l3);
      preview.append(chrome, body);
      trigger.appendChild(preview);

      trigger.addEventListener("click", () => {
        applyTheme(theme.slug, { persist: true, updateUrl: true });
        announce(`Applied ${theme.label} theme`);
      });

      const foot = document.createElement("div");
      foot.className = "theme-card-foot";

      const metaBtn = document.createElement("button");
      metaBtn.type = "button";
      metaBtn.className = "theme-meta-btn";
      metaBtn.tabIndex = -1;
      metaBtn.setAttribute("aria-hidden", "true");
      metaBtn.innerHTML = '<span class="theme-accent-dot"></span>';
      const labelSpan = document.createElement("span");
      labelSpan.className = "theme-label";
      labelSpan.textContent = theme.label;
      const selTag = document.createElement("span");
      selTag.className = "theme-selected-tag";
      selTag.textContent = "Active";
      metaBtn.append(labelSpan, selTag);
      metaBtn.addEventListener("click", () => {
        applyTheme(theme.slug, { persist: true, updateUrl: true });
        announce(`Applied ${theme.label} theme`);
      });

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "card-copy-btn";
      copyBtn.setAttribute("aria-label", `Copy /themmey ${theme.slug}`);
      copyBtn.appendChild(svgEl(LUCIDE.copy, "icon icon-xs icon-copy"));
      copyBtn.appendChild(svgEl(LUCIDE.check, "icon icon-xs icon-check"));
      const copySpan = document.createElement("span");
      copySpan.textContent = "Copy";
      copyBtn.appendChild(copySpan);

      copyBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const cmd = `/themmey ${theme.slug}`;
        const ok = await copyText(cmd);
        flashCopied(copyBtn, copySpan, "Copy", ok);
        announce(ok ? `Copied ${cmd}` : "Copy failed");
      });

      foot.append(metaBtn, copyBtn);
      card.append(trigger, foot);
      frag.appendChild(card);

      const entry = {
        theme,
        os,
        card,
        trigger,
        haystack: `${theme.label} ${theme.name} ${theme.slug}`.toLowerCase(),
      };
      themeEntries.push(entry);
      cardBySlug.set(theme.slug, entry);
    }

    themesGrid.appendChild(frag);
  }

  function applyThemeFilters() {
    const q = searchQuery.trim().toLowerCase();
    const isOsView = activeFilter === "os";
    osSubfilters.hidden = !isOsView;

    let visible = 0;
    const osCounts = { windows: 0, mac: 0, linux: 0 };

    if (isOsView) {
      if (!inOsLayout) {
        const grouped = { windows: [], mac: [], linux: [] };
        for (const entry of themeEntries) {
          if (entry.os && grouped[entry.os]) grouped[entry.os].push(entry);
        }
        for (const platform of ["windows", "mac", "linux"]) {
          grouped[platform].sort((a, b) => a.theme.name.localeCompare(b.theme.name));
          const grid = osSectionGrids[platform];
          for (const entry of grouped[platform]) {
            grid.appendChild(entry.card);
          }
        }
        inOsLayout = true;
      }

      for (const entry of themeEntries) {
        if (!entry.os) {
          entry.card.classList.add("is-hidden");
          continue;
        }
        const platformOk = activeOsFilter === "all" || entry.os === activeOsFilter;
        const searchOk = !q || entry.haystack.includes(q);
        const show = platformOk && searchOk;
        entry.card.classList.toggle("is-hidden", !show);
        if (show) {
          visible++;
          osCounts[entry.os]++;
        }
      }

      for (const platform of ["windows", "mac", "linux"]) {
        osSectionEls[platform].hidden = osCounts[platform] === 0;
        osHeadingCounts[platform].textContent = String(osCounts[platform]);
      }
      themesGrid.hidden = true;
      osSectionsWrap.hidden = visible === 0;
    } else {
      if (inOsLayout) {
        for (const entry of themeEntries) {
          themesGrid.appendChild(entry.card);
        }
        inOsLayout = false;
      }

      for (const entry of themeEntries) {
        const modeOk =
          activeFilter === "all" ||
          (activeFilter === "dark" && entry.theme.dark) ||
          (activeFilter === "light" && !entry.theme.dark);
        const searchOk = !q || entry.haystack.includes(q);
        const show = modeOk && searchOk;
        entry.card.classList.toggle("is-hidden", !show);
        if (show) visible++;
      }

      osSectionsWrap.hidden = true;
      themesGrid.hidden = visible === 0;
    }

    searchClear.hidden = searchQuery.length === 0;
    themesEmpty.hidden = visible > 0;

    if (visible === 0) {
      const scope =
        activeFilter === "dark"
          ? "dark themes"
          : activeFilter === "light"
            ? "light themes"
            : activeFilter === "os"
              ? activeOsFilter === "all"
                ? "OS themes"
                : `${activeOsFilter} themes`
              : "all themes";
      emptyDesc.textContent = q
        ? `Nothing matched "${searchQuery.trim()}" in ${scope}.`
        : `No themes found in ${scope}.`;
      themesStatus.textContent = "0 matches";
    } else if (q || activeFilter !== "all") {
      themesStatus.textContent = `${visible} of ${DATA.themes.length}`;
    } else {
      themesStatus.textContent = `${DATA.themes.length} themes`;
    }
  }

  filterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.filter;
      filterBtns.forEach((b) => {
        const isAct = b === btn;
        b.classList.toggle("is-active", isAct);
        b.setAttribute("aria-pressed", String(isAct));
      });
      applyThemeFilters();
    });
  });

  osSubfilterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeOsFilter = btn.dataset.osFilter;
      osSubfilterBtns.forEach((b) => {
        const isAct = b === btn;
        b.classList.toggle("is-active", isAct);
        b.setAttribute("aria-pressed", String(isAct));
      });
      applyThemeFilters();
    });
  });

  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value;
    applyThemeFilters();
  });

  function clearSearchOnly() {
    if (!searchQuery) return false;
    searchQuery = "";
    searchInput.value = "";
    applyThemeFilters();
    return true;
  }

  searchClear.addEventListener("click", () => {
    clearSearchOnly();
    searchInput.focus();
  });

  document.getElementById("empty-reset-btn").addEventListener("click", () => {
    searchQuery = "";
    searchInput.value = "";
    activeFilter = "all";
    activeOsFilter = "all";
    filterBtns.forEach((b) => {
      const isAct = b.dataset.filter === "all";
      b.classList.toggle("is-active", isAct);
      b.setAttribute("aria-pressed", String(isAct));
    });
    osSubfilterBtns.forEach((b) => {
      const isAct = b.dataset.osFilter === "all";
      b.classList.toggle("is-active", isAct);
      b.setAttribute("aria-pressed", String(isAct));
    });
    applyThemeFilters();
    searchInput.focus();
  });

  // Random theme button (respects current Dark/Light/OS filter)
  document.getElementById("random-theme-btn").addEventListener("click", () => {
    const pool = DATA.themes.filter((t) => {
      if (t.slug === activeSlug) return false;
      if (activeFilter === "dark") return t.dark;
      if (activeFilter === "light") return !t.dark;
      if (activeFilter === "os") {
        const os = themeOs(t);
        if (!os) return false;
        return activeOsFilter === "all" || os === activeOsFilter;
      }
      return true;
    });
    if (!pool.length) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    applyTheme(pick.slug, { persist: true, updateUrl: true });
    announce(`Switched to random theme ${pick.label}`);
  });

  // Esc clears search globally when search has text
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && searchQuery) {
      e.preventDefault();
      clearSearchOnly();
      if (document.activeElement === searchInput) {
        searchInput.focus();
      }
      announce("Search cleared");
    }
  });

  // ---------------- SHELF 2: Fonts ----------------

  const fontsGrid = document.getElementById("fonts-grid");
  const fontSampleInput = document.getElementById("font-sample-input");
  const fontSampleReset = document.getElementById("font-sample-reset");
  const fontsStatus = document.getElementById("fonts-status");
  const fontSpecimenEls = [];

  fontSampleInput.value = DEFAULT_FONT_SAMPLE;

  function loadGoogleFonts() {
    const families = FONTS
      .filter((f) => f.source === "google" && f.name !== "Atkinson Hyperlegible Next")
      .map((f) => `family=${encodeURIComponent(f.name).replace(/%20/g, "+")}:wght@400;500;600`);
    if (!families.length) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?${families.join("&")}&display=swap`;
    document.head.appendChild(link);
  }

  // Reliable local font detection via canvas glyph width delta against generic fallbacks
  let measureCtx = null;
  function detectLocalFont(familyCandidates) {
    if (!measureCtx) {
      const canvas = document.createElement("canvas");
      measureCtx = canvas.getContext("2d");
    }
    if (!measureCtx) return null;

    const testStr = "mmmmmmmmmmlli10OQ@W&g0OIl|{}[]()";
    const bases = ["monospace", "serif", "sans-serif"];
    const baseWidths = bases.map((b) => {
      measureCtx.font = `72px ${b}`;
      return measureCtx.measureText(testStr).width;
    });

    for (const candidate of familyCandidates) {
      for (let i = 0; i < bases.length; i++) {
        measureCtx.font = `72px "${candidate}", ${bases[i]}`;
        const w = measureCtx.measureText(testStr).width;
        if (Math.abs(w - baseWidths[i]) > 0.5) {
          return candidate;
        }
      }
    }
    return null;
  }

  function localCandidatesFor(fontName) {
    const compact = fontName.replace(/\s+/g, "");
    const list = [fontName, `${fontName} NF`, `${fontName} Nerd Font`, `${compact} Nerd Font`];
    if (fontName === "Comic Shanns") {
      list.push("ComicShannsMono Nerd Font", "ComicShannsMono Nerd Font Mono", "Comic Shanns 2");
    }
    if (fontName === "Serious Shanns") {
      list.push("SeriousShanns", "SeriousShanns Nerd Font");
    }
    return list;
  }

  function buildFontsGrid() {
    fontsGrid.innerHTML = "";
    fontSpecimenEls.length = 0;
    const frag = document.createDocumentFragment();
    const text = fontSampleInput.value || DEFAULT_FONT_SAMPLE;

    for (const font of FONTS) {
      const card = document.createElement("article");
      card.className = "font-card";

      const head = document.createElement("div");
      head.className = "font-card-head";

      const titleGroup = document.createElement("div");
      titleGroup.className = "font-title-group";

      const nameEl = document.createElement("h2");
      nameEl.className = "font-name";
      nameEl.textContent = font.name;

      const kindEl = document.createElement("span");
      kindEl.className = "kind-badge";
      kindEl.textContent = font.kind;

      titleGroup.append(nameEl, kindEl);

      const link = document.createElement("a");
      link.className = "font-source-link";
      link.href = font.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = font.source === "google" ? "Google Fonts" : "GitHub";
      link.appendChild(svgEl(LUCIDE.arrowUpRight, "icon icon-xs"));

      head.append(titleGroup, link);
      card.appendChild(head);

      const fallbackFamily = font.kind === "mono" ? "monospace" : "sans-serif";

      if (font.source === "google") {
        const specimen = document.createElement("p");
        specimen.className = "font-specimen";
        specimen.style.fontFamily = `"${font.name}", ${fallbackFamily}`;
        specimen.textContent = text;
        fontSpecimenEls.push(specimen);
        card.appendChild(specimen);
      } else {
        const installedFamily = detectLocalFont(localCandidatesFor(font.name));
        if (installedFamily) {
          const localChip = document.createElement("span");
          localChip.className = "font-local-chip";
          localChip.textContent = "installed locally";
          titleGroup.appendChild(localChip);

          const specimen = document.createElement("p");
          specimen.className = "font-specimen";
          specimen.style.fontFamily = `"${installedFamily}", ${fallbackFamily}`;
          specimen.textContent = text;
          fontSpecimenEls.push(specimen);
          card.appendChild(specimen);
        } else {
          const notice = document.createElement("div");
          notice.className = "font-unavailable";

          const msg = document.createElement("span");
          msg.className = "font-unavailable-msg";
          msg.appendChild(svgEl(LUCIDE.info, "icon icon-sm"));
          const msgText = document.createElement("span");
          msgText.textContent = `Preview needs ${font.name} installed locally`;
          msg.appendChild(msgText);

          notice.appendChild(msg);
          card.appendChild(notice);
        }
      }

      frag.appendChild(card);
    }

    fontsGrid.appendChild(frag);
    const monoCount = FONTS.filter((f) => f.kind === "mono").length;
    const sansCount = FONTS.length - monoCount;
    fontsStatus.textContent = `${monoCount} mono · ${sansCount} sans`;
  }

  fontSampleInput.addEventListener("input", () => {
    const val = fontSampleInput.value || DEFAULT_FONT_SAMPLE;
    for (const el of fontSpecimenEls) {
      el.textContent = val;
    }
    fontSampleReset.hidden = fontSampleInput.value === DEFAULT_FONT_SAMPLE;
  });

  fontSampleReset.addEventListener("click", () => {
    fontSampleInput.value = DEFAULT_FONT_SAMPLE;
    for (const el of fontSpecimenEls) {
      el.textContent = DEFAULT_FONT_SAMPLE;
    }
    fontSampleReset.hidden = true;
    fontSampleInput.focus();
  });

  // ---------------- SHELF 3: Chrome Themes ----------------

  const chromeGrid = document.getElementById("chrome-grid");

  function buildChromeGrid() {
    const frag = document.createDocumentFragment();

    for (const entry of CHROME) {
      const theme = themeMap.get(entry.slug);
      if (!theme) continue;
      const c = theme.colors;
      const isDark = relativeLuminance(c.bg) < 0.24;

      const frameCol = c.frame || c.widget || mixHex(c.bg, isDark ? "#000000" : "#000000", 0.08);
      const toolbarCol = c.sidebar || c.bg;
      const inputCol = c.input || c.widget || mixHex(toolbarCol, isDark ? "#ffffff" : "#000000", 0.06);
      const buttonCol = c.button || c.widget || mixHex(c.bg, c.fg, 0.08);
      const borderCol = c.border || mixHex(c.bg, c.fg, 0.16);
      const safeTabFg = ensureContrast(c.fg, [toolbarCol], 4.5, isDark ? "#f7f7fa" : "#15161a");
      const safeMuted = ensureContrast(c.muted || c.fg, [frameCol, inputCol, toolbarCol], 3.4, safeTabFg);

      const card = document.createElement("article");
      card.className = "chrome-card";
      card.style.setProperty("--b-bg", c.bg);
      card.style.setProperty("--b-frame", frameCol);
      card.style.setProperty("--b-toolbar", toolbarCol);
      card.style.setProperty("--b-input", inputCol);
      card.style.setProperty("--b-button", buttonCol);
      card.style.setProperty("--b-border", borderCol);
      card.style.setProperty("--b-fg", safeTabFg);
      card.style.setProperty("--b-muted", safeMuted);
      card.style.setProperty("--b-accent", c.accent);
      card.style.setProperty("--b-red", c.red || c.accent);
      card.style.setProperty("--b-yellow", c.yellow || c.cls || c.accent);
      card.style.setProperty("--b-green", c.green || c.constant || c.accent);

      const trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "chrome-card-trigger";
      trigger.setAttribute("aria-label", `Apply ${entry.name} palette to page`);
      trigger.addEventListener("click", () => {
        applyTheme(entry.slug, { persist: true, updateUrl: true });
        announce(`Applied ${entry.name} colors to page`);
      });

      const mock = document.createElement("div");
      mock.className = "browser-mock";
      mock.setAttribute("aria-hidden", "true");

      const pipColors = [
        c.accent,
        c.green || c.constant || c.accent,
        c.blue || c.cyan || c.accent,
        c.yellow || c.purple || c.accent,
      ];

      mock.innerHTML =
        '<div class="browser-frame">' +
          '<span class="browser-controls">' +
            '<span class="browser-ctrl browser-ctrl-1"></span>' +
            '<span class="browser-ctrl browser-ctrl-2"></span>' +
            '<span class="browser-ctrl browser-ctrl-3"></span>' +
          "</span>" +
          '<div class="browser-tabs">' +
            '<span class="browser-tab browser-tab-active"><span class="browser-tab-dot"></span>New Tab</span>' +
            '<span class="browser-tab browser-tab-inactive">themmey</span>' +
          "</div>" +
          `<span class="browser-mode">${entry.dark ? "dark" : "light"}</span>` +
        "</div>" +
        '<div class="browser-toolbar">' +
          '<span class="browser-nav-dots">&larr; &rarr;</span>' +
          '<div class="browser-omnibox"><span>shelmecha.github.io</span><span class="browser-omnibox-star"></span></div>' +
        "</div>" +
        '<div class="browser-ntp">' +
          '<div class="browser-ntp-search"><span class="browser-ntp-caret"></span></div>' +
          '<div class="browser-ntp-tiles">' +
            pipColors
              .map(
                (col) =>
                  `<span class="browser-ntp-tile"><span class="browser-ntp-pip" style="background:${col}"></span></span>`
              )
              .join("") +
          "</div>" +
        "</div>";

      trigger.appendChild(mock);

      const foot = document.createElement("div");
      foot.className = "chrome-card-foot";

      const title = document.createElement("h2");
      title.className = "chrome-card-name";
      title.textContent = entry.name;

      const soon = document.createElement("span");
      soon.className = "chrome-soon-tag";
      soon.appendChild(svgEl(LUCIDE.clock, "icon icon-xs"));
      const soonText = document.createElement("span");
      soonText.textContent = "Coming soon";
      soon.appendChild(soonText);

      foot.append(title, soon);
      card.append(trigger, foot);
      frag.appendChild(card);
    }

    chromeGrid.appendChild(frag);
  }

  // ---------------- Shelf Switching (Zero Layout Shift) ----------------

  const shelfPanels = {
    themes: document.getElementById("panel-themes"),
    fonts: document.getElementById("panel-fonts"),
    chrome: document.getElementById("panel-chrome"),
  };
  for (const [key, entries] of [["fonts", FONTS], ["chrome", CHROME]]) {
    if (entries.length) continue;
    document.getElementById(`tab-${key}`).remove();
    shelfPanels[key].remove();
    delete shelfPanels[key];
  }
  // Own keys only: a name such as "constructor" from the URL is not a shelf.
  const isShelf = (name) => typeof name === "string" && Object.hasOwn(shelfPanels, name);
  const shelfTabs = Array.from(document.querySelectorAll(".shelf-tab"));
  if (shelfTabs.length < 2) {
    // One shelf only: a tab control with one tab is noise, so the page has no tabs.
    document.querySelector(".shelf-tabs").remove();
    shelfTabs.length = 0;
    document.querySelector(".shelf-bar").classList.add("is-single");
    shelfPanels.themes.removeAttribute("role");
    shelfPanels.themes.removeAttribute("aria-labelledby");
    shelfPanels.themes.setAttribute("aria-label", "Themes");
    document.querySelector(".skip-link").textContent = "Skip to themes";
  }
  let activeShelf = "themes";

  const heroShell = document.querySelector(".hero").parentElement;

  function switchShelf(name, options = {}) {
    const { focusTab = false } = options;
    if (!isShelf(name)) return;
    const changed = name !== activeShelf;
    activeShelf = name;

    shelfTabs.forEach((tab) => {
      const selected = tab.dataset.shelf === name;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focusTab) tab.focus();
    });

    Object.entries(shelfPanels).forEach(([key, panel]) => {
      panel.hidden = key !== name;
    });

    // A new shelf opens at its top. The bar is pinned from this scroll position on,
    // so the tabs do not move under the pointer.
    const pinnedFrom = Math.ceil(heroShell.getBoundingClientRect().bottom + window.scrollY);
    if (changed && window.scrollY > pinnedFrom) {
      window.scrollTo({ top: pinnedFrom, behavior: "instant" });
    }
  }

  shelfTabs.forEach((tab, index) => {
    tab.addEventListener("click", () => {
      switchShelf(tab.dataset.shelf);
    });

    tab.addEventListener("keydown", (e) => {
      let nextIdx = null;
      if (e.key === "ArrowRight") nextIdx = (index + 1) % shelfTabs.length;
      else if (e.key === "ArrowLeft") nextIdx = (index - 1 + shelfTabs.length) % shelfTabs.length;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = shelfTabs.length - 1;

      if (nextIdx !== null) {
        e.preventDefault();
        switchShelf(shelfTabs[nextIdx].dataset.shelf, { focusTab: true });
      }
    });
  });

  // ---------------- Startup ----------------

  function resolveInitialTheme() {
    try {
      const params = new URLSearchParams(window.location.search);
      const qTheme = params.get("theme");
      if (qTheme && themeMap.has(qTheme)) return qTheme;
    } catch (_) {}

    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && themeMap.has(saved)) return saved;
    } catch (_) {}

    const prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    return prefersDark ? resolveDefaultDark() : resolveDefaultLight();
  }

  function resolveInitialShelf() {
    try {
      const params = new URLSearchParams(window.location.search);
      const qShelf = params.get("shelf");
      if (isShelf(qShelf)) return qShelf;
    } catch (_) {}
    const hash = window.location.hash.replace(/^#/, "");
    if (isShelf(hash)) return hash;
    return "themes";
  }

  buildThemesGrid();
  applyThemeFilters();
  if (FONTS.length) {
    loadGoogleFonts();
    buildFontsGrid();
  }
  if (CHROME.length) buildChromeGrid();

  try {
    applyWinFontState(localStorage.getItem(WIN_FONT_STORAGE_KEY) !== "0", false);
  } catch (_) {
    applyWinFontState(true, false);
  }
  applyTheme(resolveInitialTheme(), { persist: false, updateUrl: false });

  // Follow the system light/dark setting live until the visitor picks a theme or a mode themselves.
  if (window.matchMedia) {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = (event) => {
      try {
        if (localStorage.getItem(STORAGE_KEY)) return;
        if (new URLSearchParams(window.location.search).get("theme")) return;
      } catch (_) {}
      applyTheme(event.matches ? resolveDefaultDark() : resolveDefaultLight(), { persist: false, updateUrl: false });
    };
    if (media.addEventListener) media.addEventListener("change", follow);
    else if (media.addListener) media.addListener(follow);
  }
  switchShelf(resolveInitialShelf());
})();
