/* Offline, URL-only single-core navigation & local save XML diagnostic inspector.
 * Stage-aware: window.SGW_STAGE = 1 (text-only), 2 (photo+text), 3 (video+photo+text).
 */
(function() {
  "use strict";

  const STAGE = Number(window.SGW_STAGE || 1);
  const DATA = window.SGW_CATALOG;
  if (!DATA || !Array.isArray(DATA.mods)) return;

  const searchEngine = (window.SGWSearch && window.SGW_SEARCH_INDEX)
    ? window.SGWSearch.createEngine(window.SGW_SEARCH_INDEX)
    : null;

  const byId = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const pid = (r) => r.mod + ":" + r.id;

  const modsById = {};
  DATA.mods.forEach((m) => { modsById[m.id] = m; });

  const charsByPid = {};
  DATA.characters.forEach((c) => { charsByPid[pid(c)] = c; });

  const eventsByPid = {};
  DATA.events.forEach((e) => { eventsByPid[pid(e)] = e; });

  const portraits = (DATA.visuals && DATA.visuals.portraits) || {};
  const mediaByEvent = {};
  (DATA.media || []).forEach((m) => {
    const k = m.mod + ":" + m.eventId;
    (mediaByEvent[k] = mediaByEvent[k] || []).push(m);
  });

  function canonicalChar(c) {
    if (!c) return null;
    if (c.mod === "jasper" && c.id === "Jasper" && charsByPid["es:Jasper"]) {
      return charsByPid["es:Jasper"];
    }
    if (c.baseId) {
      const target = c.baseId.includes(":") ? c.baseId : "vanilla:" + c.baseId;
      if (charsByPid[target]) return charsByPid[target];
    }
    return c;
  }

  function defaultAllMods() {
    const set = new Set(["vanilla"]);
    DATA.mods.forEach((m) => {
      if (!m.supersededBy && !m.optInOnly) set.add(m.id);
    });
    return set;
  }

  const KIND_NAMES = {
    base: "星露谷本体",
    core: "大型世界扩展",
    story: "剧情与任务扩展",
    npc: "独立角色模组"
  };

  const state = {
    theme: "light",
    selectedMods: defaultAllMods(),
    tab: "people",          // 'people' | 'stories' | 'compare' | 'mods'
    limitMod: "",
    fromParam: "",
    query: "",
    modSearch: "",
    activeCharKey: "",
    focusEventKey: "",
    focusStep: "",
    charStreamFilter: "all",// 'all' | 'heart' | 'mail' | 'media'
    storiesOnlyMedia: false,
    scenicSeason: "spring",
    scenicTod: "day",
    saveOpen: false,
    saveFilter: "all",      // 'all' | 'ready' | 'gap' | 'seen'
    saveProfile: null,
    seenIds: new Set(),
    blurIds: new Set(),
    mediaIdx: {},
    crispLock: false,
    isComposing: false
  };

  try {
    const savedTheme = localStorage.getItem("sgw_theme_v1");
    if (savedTheme === "dark" || savedTheme === "light") state.theme = savedTheme;
    const savedSeen = localStorage.getItem("sgw_seen_ids_v1");
    if (savedSeen) JSON.parse(savedSeen).forEach((x) => state.seenIds.add(String(x)));
  } catch (e) {}

  function persistSeen() {
    try {
      localStorage.setItem("sgw_seen_ids_v1", JSON.stringify(Array.from(state.seenIds)));
    } catch (e) {}
  }

  function addWithDeps(set, modId) {
    const m = modsById[modId];
    if (!m) return;
    if (!set.has(modId)) {
      set.add(modId);
      (m.requires || []).forEach((req) => addWithDeps(set, req));
    }
    (m.conflicts || []).forEach((conf) => removeWithDependents(set, conf));
    if (m.supersededBy && set.has(m.supersededBy)) {
      removeWithDependents(set, m.supersededBy);
    }
    DATA.mods.forEach((other) => {
      if (other.supersededBy === modId && set.has(other.id)) {
        removeWithDependents(set, other.id);
      }
    });
  }

  function removeWithDependents(set, modId) {
    if (modId === "vanilla" || !set.has(modId)) return;
    set.delete(modId);
    DATA.mods.forEach((m) => {
      if (set.has(m.id) && (m.requires || []).includes(modId)) {
        removeWithDependents(set, m.id);
      }
    });
  }

  function invertSelectedMods() {
    const pool = Array.from(defaultAllMods()).filter((id) => id !== "vanilla");
    const prev = state.selectedMods;
    const desired = pool.filter((id) => !prev.has(id));
    const next = new Set(["vanilla"]);
    desired.forEach((id) => {
      const m = modsById[id];
      if (!m) return;
      // Do not pull back a parent dependency that was explicitly inverted OFF
      const reqBlocked = (m.requires || []).some((r) => r !== "vanilla" && prev.has(r));
      if (!reqBlocked) addWithDeps(next, id);
    });
    state.selectedMods = next;
    if (state.limitMod && state.limitMod !== "__npc__" && !state.selectedMods.has(state.limitMod)) {
      state.limitMod = "";
    }
    state.fromParam = "";
  }

  function sameSet(a, b) {
    if (a.size !== b.size) return false;
    for (const x of a) if (!b.has(x)) return false;
    return true;
  }

  function eventActive(ev) {
    if (!state.selectedMods.has(ev.mod)) return false;
    if (ev.requires && ev.requires.some((r) => !state.selectedMods.has(r))) return false;
    const lim = state.limitMod || state.fromParam;
    if (lim && lim !== "__npc__" && lim !== "@npc") {
      if (ev.mod !== lim) return false;
    } else if (lim === "__npc__" || lim === "@npc") {
      const m = modsById[ev.mod];
      if (!m || m.kind !== "npc") return false;
    }
    return true;
  }

  function matchingMedia(ev, stepFilter) {
    if (STAGE < 2) return [];
    const list = mediaByEvent[pid(ev)] || [];
    return list.filter((m) => {
      if (m.type !== "image" && STAGE < 3) return false;
      if (stepFilter && m.stepId && m.stepId !== stepFilter) return false;
      if (stepFilter && !m.stepId && (ev.steps || []).length > 0) return false;
      const prof = (m.profile || []).map((p) => p.mod);
      return prof.every((id) => state.selectedMods.has(id));
    });
  }

  function getCharacterHeroPhoto(canonKey) {
    if (STAGE < 2) return null;
    const pp = window.SGW_PEOPLE_PHOTOS;
    if (!pp) return null;
    const profileActive = (prof) => Array.isArray(prof) && prof.every((x) => state.selectedMods.has(x.mod));

    const photoKey = (pp.photos && pp.photos[canonKey])
      ? canonKey
      : (pp.aliases && pp.aliases[canonKey]);
    if (photoKey && pp.photos && pp.photos[photoKey]) {
      const pic = pp.photos[photoKey];
      if (profileActive(pic.profile)) {
        const isDaily = !pic.eventKey;
        return {
          src: pic.src,
          alt: pic.alt || "",
          caption: pic.caption || "",
          tag: isDaily ? "日常实景" : "游戏内实拍",
          sourceLabel: pic.sourceLabel || ""
        };
      }
    }

    const placeKey = (pp.places && pp.places[canonKey])
      ? canonKey
      : (pp.placeAliases && pp.placeAliases[canonKey]);
    if (placeKey && pp.places && pp.places[placeKey]) {
      const pl = pp.places[placeKey];
      if (profileActive(pl.profile)) {
        return {
          src: pl.src,
          alt: pl.alt || "",
          caption: pl.caption || pl.title || "",
          tag: "相关地点实拍",
          sourceLabel: pl.sourceLabel || ""
        };
      }
    }
    return null;
  }

  // --------------------------------------------------------------------------
  // URL Hash Routing
  // --------------------------------------------------------------------------
  function readHash() {
    const raw = location.hash.replace(/^#/, "");
    const params = new URLSearchParams(raw);

    if (params.has("mods")) {
      const next = new Set(["vanilla"]);
      params.get("mods").split(",").map((s) => s.trim()).filter(Boolean).forEach((id) => {
        if (modsById[id]) addWithDeps(next, id);
      });
      state.selectedMods = next;
    } else if (!raw) {
      state.selectedMods = defaultAllMods();
    }

    const t = params.get("t");
    if (t && ["people", "stories", "compare", "mods"].includes(t)) {
      state.tab = t;
    } else if (!params.has("event")) {
      state.tab = "people";
    }

    state.query = params.get("q") || "";
    const inp = byId("search");
    if (inp && inp.value !== state.query) inp.value = state.query;

    const lm = params.get("mod") || "";
    state.limitMod = (!lm || modsById[lm] || lm === "__npc__") ? lm : "";
    state.fromParam = params.get("from") || "";
    if (state.fromParam && !state.limitMod && (modsById[state.fromParam] || state.fromParam === "@npc")) {
      state.limitMod = state.fromParam === "@npc" ? "__npc__" : state.fromParam;
    }

    const ck = params.get("char") || "";
    if (ck && charsByPid[ck]) {
      state.activeCharKey = pid(canonicalChar(charsByPid[ck]));
      state.tab = "people";
    } else {
      state.activeCharKey = "";
    }

    const ek = params.get("event") || "";
    if (ek && eventsByPid[ek]) {
      state.focusEventKey = ek;
      const ev = eventsByPid[ek];
      if (!state.selectedMods.has(ev.mod)) addWithDeps(state.selectedMods, ev.mod);
      if (!params.has("t")) state.tab = "stories";
    } else {
      state.focusEventKey = "";
    }

    state.focusStep = params.get("step") || "";
  }

  function buildHashString(overrides) {
    const o = Object.assign({
      selectedMods: state.selectedMods,
      tab: state.tab,
      limitMod: state.limitMod,
      fromParam: state.fromParam,
      query: state.query,
      activeCharKey: state.activeCharKey,
      focusEventKey: state.focusEventKey,
      focusStep: state.focusStep
    }, overrides || {});
    const params = new URLSearchParams();
    if (!sameSet(o.selectedMods, defaultAllMods())) {
      params.set("mods", Array.from(o.selectedMods).join(","));
    }
    if (o.tab !== "people") params.set("t", o.tab);
    if (o.limitMod) params.set("mod", o.limitMod);
    if (o.fromParam) params.set("from", o.fromParam);
    if (o.query && o.query.trim()) params.set("q", o.query.trim());
    if (o.activeCharKey && o.tab === "people") params.set("char", o.activeCharKey);
    if (o.focusEventKey) params.set("event", o.focusEventKey);
    if (o.focusStep) params.set("step", o.focusStep);
    return params.toString() ? "#" + params.toString() : "";
  }

  function writeHash(replace) {
    const nextHash = buildHashString();
    if (location.hash === nextHash) return;
    if (replace) history.replaceState(null, "", location.pathname + location.search + nextHash);
    else history.pushState(null, "", location.pathname + location.search + nextHash);
  }

  // --------------------------------------------------------------------------
  // Unified Search Suggest Dropdown (#search-suggest)
  // --------------------------------------------------------------------------
  function hideSuggest() {
    const box = byId("search-suggest");
    if (box) {
      box.hidden = true;
      box.innerHTML = "";
    }
  }

  function updateSuggest() {
    const box = byId("search-suggest");
    if (!box || !searchEngine) return;
    const q = state.query.trim();
    if (!q) {
      hideSuggest();
      return;
    }
    const res = searchEngine.query(q, {
      activeMods: state.selectedMods,
      fromFilter: state.limitMod === "__npc__" ? "@npc" : state.limitMod,
      focusCharacterKey: state.activeCharKey,
      limit: 10
    });
    if (res.empty || !res.hits.length) {
      hideSuggest();
      return;
    }
    box.innerHTML = res.hits.map((hit) => {
      let href = "";
      let badge = "";
      if (hit.type === "character") {
        href = buildHashString({ tab: "people", activeCharKey: hit.canonicalKey, focusEventKey: "", focusStep: "", query: "" });
        badge = "角色";
      } else if (hit.type === "step" || hit.type === "event") {
        href = buildHashString({ tab: "stories", activeCharKey: "", focusEventKey: hit.eventKey, focusStep: hit.stepId || "", query: "" });
        badge = hit.subtitle || "剧情";
      } else {
        href = buildHashString({ tab: "mods", activeCharKey: "", focusEventKey: "", focusStep: "", limitMod: hit.key, query: "" });
        badge = "模组";
      }
      return (
        '<a class="suggest-hit" href="' + esc(href || "#") + '" data-suggest-type="' + esc(hit.type) + '"' +
          ' data-suggest-char="' + esc(hit.canonicalKey || "") + '"' +
          ' data-suggest-event="' + esc(hit.eventKey || "") + '"' +
          ' data-suggest-step="' + esc(hit.stepId || "") + '"' +
          ' data-suggest-mod="' + esc(hit.type === "mod" ? hit.key : "") + '">' +
          '<span>' + esc(hit.title) + '</span>' +
          '<span class="suggest-sub">' + esc(badge) + '</span>' +
        '</a>'
      );
    }).join("");
    box.hidden = false;
  }

  function activateSuggestLink(a) {
    if (!a) return;
    const typ = a.getAttribute("data-suggest-type");
    state.query = "";
    const inp = byId("search");
    if (inp) inp.value = "";
    hideSuggest();
    if (typ === "character") {
      state.tab = "people";
      state.activeCharKey = a.getAttribute("data-suggest-char") || "";
      state.focusEventKey = "";
      state.focusStep = "";
    } else if (typ === "step" || typ === "event") {
      state.tab = "stories";
      state.activeCharKey = "";
      state.focusEventKey = a.getAttribute("data-suggest-event") || "";
      state.focusStep = a.getAttribute("data-suggest-step") || "";
    } else if (typ === "mod") {
      state.tab = "mods";
      state.limitMod = a.getAttribute("data-suggest-mod") || "";
      state.activeCharKey = "";
      state.focusEventKey = "";
      state.focusStep = "";
    }
    byId("sidebar").classList.remove("open");
    writeHash(false);
    render();
  }

  // --------------------------------------------------------------------------
  // Save File XML Diagnostic Engine
  // --------------------------------------------------------------------------
  function getNpcPoints(npcKeyOrName) {
    if (!state.saveProfile || !npcKeyOrName) return 0;
    const map = state.saveProfile.friendships;
    if (npcKeyOrName in map) return map[npcKeyOrName];
    const low = String(npcKeyOrName).toLowerCase();
    for (const k of Object.keys(map)) {
      if (k.toLowerCase() === low) return map[k];
    }
    return 0;
  }

  function diagnoseEvent(ev, fallbackChar) {
    const rawIds = (ev.variants || []).map((v) => v.rawId).filter(Boolean);
    const isSeen = state.seenIds.has(pid(ev)) || rawIds.some((r) => state.seenIds.has(r));
    if (isSeen) {
      return { status: "seen", label: "✓ 已触发过此篇" };
    }
    if (!state.saveProfile) {
      return { status: "none", label: "" };
    }
    const targetNpc = ev.reqNpc || (fallbackChar && (fallbackChar.npcKey || fallbackChar.id)) || "";
    const curPts = getNpcPoints(targetNpc);
    const reqPts = Number(ev.reqPoints || 0);
    const ptsGap = Math.max(0, reqPts - curPts);
    const missingPrereqs = (ev.prereqRawIds || []).filter((rid) => !state.seenIds.has(rid));

    if (ptsGap === 0 && missingPrereqs.length === 0) {
      return {
        status: "ready",
        label: "✨ 存档好感与前置已满足，符合时段与天气即可直接去触发"
      };
    }
    const reasons = [];
    if (ptsGap > 0) {
      const gifts = Math.max(1, Math.ceil(ptsGap / 80));
      reasons.push("好感还差 " + ptsGap + " 点（当前 " + curPts + " / " + reqPts + " 点，约送 " + gifts + " 次最爱礼物）");
    }
    if (missingPrereqs.length > 0) {
      reasons.push("需先完成前置事件 #" + missingPrereqs[0]);
    }
    return {
      status: "gap",
      label: "🔒 差一步解锁：" + reasons.join("；")
    };
  }

  function renderSavePanel() {
    const panel = byId("save-panel");
    if (!panel) return;
    panel.hidden = !state.saveOpen;
    if (!state.saveOpen) return;

    if (!state.saveProfile) {
      panel.innerHTML =
        '<div class="save-top-row">' +
          '<div>' +
            '<div style="font-weight:600;font-size:15px">核对我的游戏存档进度</div>' +
            '<div style="font-size:12.5px;color:var(--text-muted);margin-top:2px">纯浏览器本地解析星露谷存档文件（位于 <span class="code-token">%APPDATA%/StardewValley/Saves</span>），零上传，自动计算每位村民当前心数与可触发剧情。</div>' +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button type="button" id="btnDemoSave" class="btn-sm primary">载入示例存档体验</button>' +
            '<label class="btn-sm" style="cursor:pointer"><span>选择本地存档文件…</span><input id="saveXmlInput" type="file" hidden></label>' +
          '</div>' +
        '</div>';
    } else {
      const activeEvents = DATA.events.filter(eventActive);
      const counts = { total: activeEvents.length, ready: 0, gap: 0, seen: 0 };
      activeEvents.forEach((ev) => {
        const d = diagnoseEvent(ev, null);
        if (d.status === "ready") counts.ready += 1;
        else if (d.status === "gap") counts.gap += 1;
        else if (d.status === "seen") counts.seen += 1;
      });

      panel.innerHTML =
        '<div class="save-top-row">' +
          '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
            '<strong style="font-size:15px">👨‍🌾 ' + esc(state.saveProfile.farmer) + ' · ' + esc(state.saveProfile.farm) + '</strong>' +
            '<span class="save-world-pill">' + esc(state.saveProfile.dateText) + '</span>' +
          '</div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<label class="btn-sm" style="cursor:pointer"><span>更换存档文件…</span><input id="saveXmlInput" type="file" hidden></label>' +
            '<button type="button" id="btnResetSave" class="btn-sm">退出存档核对</button>' +
          '</div>' +
        '</div>' +
        '<div class="save-kpi-grid">' +
          '<button type="button" class="save-kpi-btn' + (state.saveFilter === "all" ? " active" : "") + '" data-sfilter="all">' +
            '<span class="save-kpi-num">' + counts.total + ' 篇</span><span class="save-kpi-label">当前范围全部剧情</span>' +
          '</button>' +
          '<button type="button" class="save-kpi-btn' + (state.saveFilter === "ready" ? " active" : "") + '" data-sfilter="ready">' +
            '<span class="save-kpi-num" style="color:var(--accent)">✨ ' + counts.ready + ' 篇可触发</span><span class="save-kpi-label">好感与前置已满足</span>' +
          '</button>' +
          '<button type="button" class="save-kpi-btn' + (state.saveFilter === "gap" ? " active" : "") + '" data-sfilter="gap">' +
            '<span class="save-kpi-num" style="color:var(--amber)">🔒 ' + counts.gap + ' 篇差一步</span><span class="save-kpi-label">查看还差多少好感点</span>' +
          '</button>' +
          '<button type="button" class="save-kpi-btn' + (state.saveFilter === "seen" ? " active" : "") + '" data-sfilter="seen">' +
            '<span class="save-kpi-num">' + counts.seen + ' 篇已看过</span><span class="save-kpi-label">存档已记录触发</span>' +
          '</button>' +
        '</div>';
    }

    const demoBtn = byId("btnDemoSave");
    if (demoBtn) {
      demoBtn.addEventListener("click", () => {
        state.saveProfile = {
          farmer: "阿尤（示例档）",
          farm: "星露农场",
          dateText: "第 2 年 · 秋季 16 日",
          friendships: { Leah: 1620, Abigail: 1100, Haley: 1550, Shane: 1600, Pierre: 1520, Aideen: 1150, Claire: 540, Richard: 1300, Juna: 600 }
        };
        ["50", "51", "611944", "57871001", "75160102", "86060001"].forEach((id) => state.seenIds.add(id));
        persistSeen();
        render();
      });
    }
    const resetBtn = byId("btnResetSave");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        state.saveProfile = null;
        state.saveFilter = "all";
        render();
      });
    }
    const xmlInput = byId("saveXmlInput");
    if (xmlInput) {
      xmlInput.addEventListener("change", (ev) => {
        const file = ev.target.files && ev.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const doc = new DOMParser().parseFromString(String(reader.result || ""), "text/xml");
            const seenNodes = doc.querySelectorAll("eventsSeen > int, eventsSeen > string");
            const mailNodes = doc.querySelectorAll("mailReceived > string");
            if (!seenNodes.length && !mailNodes.length) return;
            state.seenIds.clear();
            seenNodes.forEach((n) => { if (n.textContent) state.seenIds.add(n.textContent.trim()); });
            mailNodes.forEach((n) => { if (n.textContent) state.seenIds.add(n.textContent.trim()); });
            const friendships = {};
            doc.querySelectorAll("friendshipData > item").forEach((item) => {
              const k = item.querySelector("key > string");
              const p = item.querySelector("value > Friendship > Points");
              if (k && p && k.textContent) {
                friendships[k.textContent.trim()] = parseInt(p.textContent.trim(), 10) || 0;
              }
            });
            const farmerN = doc.querySelector("SaveGame > player > name, Farmer > name");
            const farmN = doc.querySelector("SaveGame > player > farmName, Farmer > farmName");
            const yrN = doc.querySelector("SaveGame > year");
            const snN = doc.querySelector("SaveGame > currentSeason");
            const dyN = doc.querySelector("SaveGame > dayOfMonth");
            const sMap = { spring: "春季", summer: "夏季", fall: "秋季", winter: "冬季" };
            const sZh = snN ? (sMap[snN.textContent.trim().toLowerCase()] || snN.textContent.trim()) : "";
            state.saveProfile = {
              farmer: (farmerN && farmerN.textContent) ? farmerN.textContent.trim() : file.name,
              farm: (farmN && farmN.textContent) ? farmN.textContent.trim() + "农场" : "本地农场",
              dateText: (yrN ? "第 " + yrN.textContent.trim() + " 年 · " : "") + (sZh ? sZh + " " : "") + (dyN ? dyN.textContent.trim() + " 日" : "已载入"),
              friendships
            };
            persistSeen();
            render();
          } catch (err) {}
        };
        reader.readAsText(file);
      });
    }
  }

  // --------------------------------------------------------------------------
  // 1:1 Square-Pixel Dynamic Scenic Window Banner (336x46 Canvas)
  // --------------------------------------------------------------------------
  let scenicTick = 0;
  function hashHue(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
    const hairs = ["#c9592c", "#6b442a", "#352e47", "#9f5a3c", "#874c9e", "#d49b38", "#2d5a4c"];
    const shirts = ["#386b48", "#355a7a", "#6d4534", "#4c7d6e", "#7a3e48", "#314766"];
    return {
      hair: hairs[Math.abs(h) % hairs.length],
      shirt: shirts[Math.abs(h >> 3) % shirts.length],
      skin: "#f4cfa8"
    };
  }

  function drawScenicBanner(charSeed) {
    const canvas = byId("scenicCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const W = 336, H = 46;
    const season = state.scenicSeason;
    const tod = state.scenicTod;
    const pal = hashHue(charSeed || "Leah");

    const skies = {
      day:   ["#67a3d9", "#93c9e8", "#cdeaf7"],
      dusk:  ["#3a315e", "#874e62", "#e39666"],
      night: ["#11182f", "#1a2647", "#26385e"]
    }[tod] || ["#67a3d9", "#93c9e8", "#cdeaf7"];

    ctx.fillStyle = skies[0]; ctx.fillRect(0, 0, W, 11);
    ctx.fillStyle = skies[1]; ctx.fillRect(0, 11, W, 10);
    ctx.fillStyle = skies[2]; ctx.fillRect(0, 21, W, 9);

    if (tod === "night") {
      ctx.fillStyle = "#fff4cc";
      [[22,5],[58,8],[96,4],[138,7],[176,5],[214,9],[252,6],[296,8]].forEach((pt, idx) => {
        if ((scenicTick + idx * 5) % 20 < 15) ctx.fillRect(pt[0], pt[1], 1, 1);
      });
      ctx.fillStyle = "#f7e9c9"; ctx.fillRect(262, 5, 5, 5);
      ctx.fillStyle = skies[0]; ctx.fillRect(264, 5, 3, 3);
    } else {
      ctx.fillStyle = tod === "dusk" ? "#ffd175" : "#fff7cc";
      ctx.fillRect(256, tod === "dusk" ? 15 : 6, 6, 6);
      ctx.fillStyle = tod === "dusk" ? "rgba(255,222,186,0.5)" : "rgba(255,255,255,0.68)";
      const c1 = (35 + Math.floor(scenicTick * 0.2)) % (W + 30) - 20;
      const c2 = (185 + Math.floor(scenicTick * 0.15)) % (W + 30) - 20;
      ctx.fillRect(c1, 7, 16, 3); ctx.fillRect(c1 + 3, 5, 9, 2);
      ctx.fillRect(c2, 11, 13, 2); ctx.fillRect(c2 + 2, 9, 7, 2);
    }

    const mtnColor = tod === "night" ? "#1f2e4f" : (tod === "dusk" ? "#594664" : "#5e879e");
    ctx.fillStyle = mtnColor;
    for (let x = 0; x < W; x++) {
      const h1 = Math.max(0, 14 - Math.abs(x - 98) * 0.24);
      const h2 = Math.max(0, 17 - Math.abs(x - 196) * 0.22);
      const h3 = Math.max(0, 11 - Math.abs(x - 278) * 0.25);
      const top = Math.floor(29 - Math.max(h1, h2, h3));
      ctx.fillRect(x, top, 1, 29 - top);
    }
    if (season === "winter") {
      ctx.fillStyle = tod === "night" ? "#b6c9e0" : "#ffffff";
      ctx.fillRect(94, 15, 8, 2); ctx.fillRect(191, 12, 10, 3);
    }

    const turf = {
      spring: tod === "night" ? "#244338" : "#62a556",
      summer: tod === "night" ? "#1f4036" : "#4b9249",
      fall:   tod === "night" ? "#45302b" : "#c77d3b",
      winter: tod === "night" ? "#899ebe" : "#edf3f9"
    }[season];
    const pathCol = season === "winter"
      ? (tod === "night" ? "#7186a6" : "#d5e1ee")
      : (tod === "night" ? "#382e2a" : "#dbb881");

    ctx.fillStyle = turf; ctx.fillRect(0, 29, W, 17);
    ctx.fillStyle = pathCol; ctx.fillRect(0, 36, W, 6);

    ctx.fillStyle = "#5c3927"; ctx.fillRect(49, 16, 3, 5);
    if (tod !== "day" || season === "winter") {
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fillRect(50, 12 - (Math.floor(scenicTick / 4) % 3), 2, 2);
    }
    ctx.fillStyle = season === "winter" ? "#f4f8fc" : "#9c3d2c";
    for (let r = 0; r < 5; r++) ctx.fillRect(34 - r, 18 + r, 16 + r * 2, 1);
    ctx.fillStyle = "#7c482b"; ctx.fillRect(32, 23, 20, 9);
    ctx.fillStyle = "#4d2b1a"; ctx.fillRect(40, 26, 4, 6);
    ctx.fillStyle = tod === "day" ? "#9ad0ec" : "#ffd66b";
    ctx.fillRect(34, 25, 4, 4); ctx.fillRect(46, 25, 4, 4);

    ctx.fillStyle = "#8a5636";
    for (let fx = 56; fx <= 76; fx += 5) ctx.fillRect(fx, 28, 2, 4);
    ctx.fillRect(55, 29, 23, 1);

    const foliage = { spring: "#eb8ca8", summer: "#377d43", fall: "#d9622b", winter: "#dfeaf5" }[season];
    const shade = { spring: "#c96a88", summer: "#285c31", fall: "#ab461b", winter: "#b8cadc" }[season];
    [14, 114, 152, 224, 254, 306].forEach((tx) => {
      ctx.fillStyle = "#593522"; ctx.fillRect(tx + 4, 26, 2, 6);
      ctx.fillStyle = tod === "night" ? "#233742" : foliage;
      ctx.fillRect(tx + 1, 19, 8, 7); ctx.fillRect(tx + 2, 17, 6, 2);
      ctx.fillStyle = tod === "night" ? "#192833" : shade;
      ctx.fillRect(tx + 1, 24, 8, 2);
    });

    const vx = (82 + Math.floor(scenicTick * 0.65)) % 210 + 60;
    const bob = Math.floor(scenicTick / 5) % 2;
    ctx.fillStyle = pal.hair; ctx.fillRect(vx, 30 + bob, 4, 3);
    ctx.fillStyle = pal.skin; ctx.fillRect(vx, 33 + bob, 4, 2);
    ctx.fillStyle = pal.shirt; ctx.fillRect(vx, 35 + bob, 4, 3);
    ctx.fillStyle = "#2b232d"; ctx.fillRect(vx, 38, 1, 2); ctx.fillRect(vx + 3, 38, 1, 2);
  }

  setInterval(() => {
    if (!byId("scenicCanvas")) return;
    scenicTick = (scenicTick + 1) % 2400;
    drawScenicBanner(state.activeCharKey);
  }, 160);

  // --------------------------------------------------------------------------
  // Component Renderers
  // --------------------------------------------------------------------------
  function portraitImgHtml(charKey, name) {
    const p = portraits[charKey];
    if (p && p.src) {
      return '<img src="' + esc(p.src) + '" class="pixel" alt="' + esc(p.alt || name) + '" loading="lazy">';
    }
    return '<span style="font-weight:600;color:var(--accent)">' + esc((name || "?").slice(0, 1)) + '</span>';
  }

  function extractStageBadge(ev) {
    if (ev.hearts) return { text: "♥ " + ev.hearts + " 心", quest: false };
    if (ev.stage) return { text: ev.stage, quest: !ev.stage.includes("心") };
    const m = ev.title.match(/^((?:集体)?[零一二三四五六七八九十\d]+\s*心(?:后)?|婚后十四心|婚礼)/);
    if (m) return { text: "♥ " + m[1].replace(/\s+/g, " "), quest: false };
    const kindMap = { mail: "✉️ 来信", order: "📋 特别订单", route: "🧭 路线指引", guide: "📖 攻略", unlock: "🔓 解锁", marker: "📌 进度节点" };
    return { text: kindMap[ev.kind] || "剧情", quest: ev.kind !== "event" };
  }

  function variantTimeLabel(ev, variantId, fallbackIdx) {
    const v = (ev.variants || []).find((x) => x.id === variantId);
    if (v && v.facts) {
      const tf = v.facts.find((f) => /^(?:时间\s*)?\d{1,2}:\d{2}[–-]\d{1,2}:\d{2}/.test(f));
      if (tf) return tf.replace(/^时间\s*/, "");
    }
    return "画面 " + (fallbackIdx + 1);
  }

  function renderStoryCard(ev, contextChar, showOwnerPrefix) {
    const eKey = pid(ev);
    const activeStep = (state.focusEventKey === eKey && state.focusStep) ? state.focusStep : "";
    const diag = state.saveOpen ? diagnoseEvent(ev, contextChar) : { status: "none", label: "" };
    const isSeen = diag.status === "seen";
    const modName = (modsById[ev.mod] && modsById[ev.mod].name) || ev.mod;

    const stampBtn = state.saveOpen
      ? '<button type="button" class="stamp-btn' + (isSeen ? " recorded" : "") + '" data-toggle-seen="' + esc(eKey) + '">' +
          (isSeen ? "✓ 已触发" : "○ 标为已看") +
        '</button>'
      : "";

    const capsulesHtml = (ev.capsules || []).map((c) =>
      '<span class="cap ' + esc(c.type || "") + '">' + esc(c.text) + '</span>'
    ).join("");

    if (ev.kind === "mail" || ev.kind === "marker") {
      const badgeLabel = ev.kind === "mail" ? "✉️ 来信" : "📌 进度";
      return (
        '<article class="mail-strip" id="entry-' + esc(eKey.replace(/[^a-zA-Z0-9_-]/g, "_")) + '">' +
          '<div class="mail-left">' +
            '<span class="mail-badge">' + badgeLabel + (showOwnerPrefix ? " · " + esc(modName) : "") + '</span>' +
            '<span class="mail-title">' + esc(ev.title) + '</span>' +
            capsulesHtml +
            '<span class="mail-desc">' + esc(ev.action || ev.when || "") + '</span>' +
          '</div>' +
          stampBtn +
        '</article>'
      );
    }

    const matchedPics = matchingMedia(ev, activeStep);
    let mediaHtml = "";
    if (matchedPics.length > 0) {
      const idx = (state.mediaIdx[eKey] || 0) % matchedPics.length;
      const cur = matchedPics[idx];
      const blurred = state.blurIds.has(eKey);
      const sceneTabs = matchedPics.length > 1
        ? '<div class="scene-tabs">' + matchedPics.map((m, i) =>
            '<button type="button" class="scene-tab" data-scene-event="' + esc(eKey) + '" data-scene-idx="' + i + '" aria-pressed="' + String(i === idx) + '">' +
              esc(variantTimeLabel(ev, m.variantId, i)) +
            '</button>'
          ).join("") + '</div>'
        : "";
      mediaHtml =
        '<div class="media-box event-cover">' +
          sceneTabs +
          '<div class="media-mat">' +
            '<div class="media-frame' + (blurred ? " spoiler-blur" : "") + (state.crispLock ? " is-crisp" : "") + '">' +
              '<img class="media-img art-scene" src="' + esc(cur.src) + '" alt="' + esc(cur.alt || ev.title) + '" loading="lazy">' +
              '<div class="media-overlay-top">' +
                '<span></span>' +
                '<button type="button" class="media-chip" data-blur-media="' + esc(eKey) + '">' + (blurred ? "显示画面" : "隐藏剧透") + '</button>' +
              '</div>' +
              '<button type="button" class="media-zoom-btn" data-zoom-src="' + esc(cur.src) + '" data-zoom-title="' + esc(ev.title) + '" data-zoom-sub="' + esc(cur.caption || "") + '">查看大图</button>' +
            '</div>' +
          '</div>' +
          '<div style="font-size:11.5px;color:var(--text-muted)">' + esc(cur.caption || "") + '</div>' +
        '</div>';
    }

    const badge = extractStageBadge(ev);
    const diagBanner = (state.saveOpen && state.saveProfile && diag.label)
      ? '<div class="save-diagnosis ' + diag.status + '">' + esc(diag.label) + '</div>'
      : "";

    const stepsHtml = (ev.steps && ev.steps.length)
      ? '<div class="step-list">' + ev.steps.map((st, idx) => {
          const isTarget = activeStep && st.id === activeStep;
          return (
            '<div class="step-card' + (isTarget ? " step-target" : "") + '" data-step="' + esc(st.id || "") + '">' +
              '<strong>步骤 ' + (idx + 1) + ' · ' + esc(st.label || "") + '</strong>' +
              (st.when ? '<div style="font-size:12px;color:var(--text-muted)">' + esc(st.when) + '</div>' : '') +
              '<div style="margin-top:2px">' + esc(st.action || "") + '</div>' +
            '</div>'
          );
        }).join("") + '</div>'
      : "";

    let choicesHtml = "";
    const cItems = ev.choiceItems || [];
    if (cItems.length) {
      choicesHtml =
        '<details class="choices-box" open>' +
          '<summary class="choices-summary">' +
            '<span>' + esc(ev.choicesHeading || "对话选项与好感变化") + '</span>' +
            '<span style="font-size:11.5px;color:var(--accent)">收起 / 展开</span>' +
          '</summary>' +
          '<div class="choice-list">' +
            cItems.map((ci) => {
              const res = ci.result || "";
              const isPos = /\+[1-9]|开启|解锁|安全线|学会|获得/.test(res);
              const isNeg = /[−-][1-9]|冷落|逐客/.test(res);
              const dCls = isPos ? "delta-pos" : (isNeg ? "delta-neg" : "delta-neu");
              return (
                '<div class="choice-row">' +
                  '<span>' + esc(ci.label) + '</span>' +
                  '<span class="delta-badge ' + dCls + '">' + esc(res) + '</span>' +
                '</div>'
              );
            }).join("") +
          '</div>' +
        '</details>';
    } else if (ev.choices && ev.choices.length) {
      choicesHtml =
        '<details class="choices-box" open>' +
          '<summary class="choices-summary"><span>选择与结果</span><span style="font-size:11.5px;color:var(--accent)">收起 / 展开</span></summary>' +
          '<div class="choice-list">' +
            ev.choices.map((line) => '<div class="choice-row"><span>' + esc(line) + '</span></div>').join("") +
          '</div>' +
        '</details>';
    }

    const recapParas = (ev.recap && ev.recap.length) ? ev.recap : (ev.summary ? [ev.summary] : []);
    const recapHtml = recapParas.length
      ? '<details class="clean-details"><summary><span class="chev">▸</span><span>剧情回顾与选择（含剧透）</span></summary>' +
          '<div class="prov-box">' + recapParas.map((p) => '<p style="margin:0 0 6px">' + esc(p) + '</p>').join("") + '</div>' +
        '</details>'
      : '<span></span>';

    const v0 = (ev.variants && ev.variants[0]) || null;
    const rawIdLabel = v0 ? v0.rawId : ev.id;
    const provLines = (ev.variants || []).map((v) =>
      esc(v.asset + " · #" + v.rawId + (v.facts && v.facts.length ? "（" + v.facts.join("；") + "）" : ""))
    ).join("<br>");

    const statusCls = diag.status === "ready" ? " status-ready" : (diag.status === "seen" ? " status-seen" : "");
    return (
      '<article class="story-block' + (mediaHtml ? " has-media-slot" : "") + (badge.quest ? " kind-quest" : "") + statusCls + '">' +
        '<div>' +
          diagBanner +
          '<div class="story-head">' +
            '<div class="story-title-group">' +
              '<span class="stage-tag' + (badge.quest ? " quest" : "") + '">' + esc(badge.text) + '</span>' +
              (showOwnerPrefix ? '<span class="mod-tag">' + esc(modName) + '</span>' : '') +
              '<h3 class="story-title">' + esc(ev.title) + '</h3>' +
            '</div>' +
            stampBtn +
          '</div>' +
          (capsulesHtml ? '<div class="capsule-row">' + capsulesHtml + '</div>' : '') +
          (ev.when && !capsulesHtml ? '<p class="story-when-sub">' + esc(ev.when) + '</p>' : '') +
          (ev.action ? '<p class="story-guide">' + esc(ev.action) + '</p>' : '') +
          stepsHtml +
          choicesHtml +
          '<div class="story-foot">' +
            recapHtml +
            (v0
              ? '<details class="clean-details"><summary><span class="chev">▸</span><span>事件 ID #' + esc(rawIdLabel) + '</span></summary><div class="prov-box code-token">' + provLines + '</div></details>'
              : '') +
          '</div>' +
        '</div>' +
        mediaHtml +
      '</article>'
    );
  }

  function getActiveCanonicalPeople() {
    const groups = new Map();
    const lim = state.limitMod || state.fromParam;
    DATA.characters.forEach((c) => {
      if (!state.selectedMods.has(c.mod)) return;
      if (lim && lim !== "__npc__" && lim !== "@npc" && c.mod !== lim) return;
      if (lim === "__npc__" || lim === "@npc") {
        const m = modsById[c.mod];
        if (!m || m.kind !== "npc") return;
      }
      const canon = canonicalChar(c);
      const ck = pid(canon);
      if (!groups.has(ck)) {
        groups.set(ck, { canon, records: [], modIds: new Set() });
      }
      const g = groups.get(ck);
      g.records.push(c);
      g.modIds.add(c.mod);
    });
    return Array.from(groups.values());
  }

  function matchesQuery(textBlob, qTokens) {
    if (!qTokens.length) return true;
    const low = textBlob.toLowerCase();
    return qTokens.every((t) => low.includes(t));
  }

  function getEngineMatches() {
    if (!searchEngine || !state.query.trim()) return null;
    return searchEngine.query(state.query.trim(), {
      activeMods: state.selectedMods,
      fromFilter: state.limitMod === "__npc__" ? "@npc" : state.limitMod,
      focusCharacterKey: state.activeCharKey,
      limit: 60
    });
  }

  function renderCharacterDetail(canonKey) {
    const baseChar = charsByPid[canonKey];
    if (!baseChar) {
      state.activeCharKey = "";
      renderPeopleGrid();
      return;
    }

    const memberRecords = DATA.characters.filter((c) => state.selectedMods.has(c.mod) && pid(canonicalChar(c)) === canonKey);
    const primary = memberRecords[0] || baseChar;
    const charEvents = DATA.events.filter((ev) => {
      if (!eventActive(ev)) return false;
      return (ev.people || []).some((p) => {
        const pk = p.includes(":") ? p : ev.mod + ":" + p;
        const cObj = charsByPid[pk];
        return cObj && pid(canonicalChar(cObj)) === canonKey;
      });
    });

    charEvents.sort((a, b) => {
      const ha = Number(a.reqPoints || (a.hearts ? a.hearts * 250 : 99999));
      const hb = Number(b.reqPoints || (b.hearts ? b.hearts * 250 : 99999));
      if (ha !== hb) return ha - hb;
      return 0;
    });

    const mediaEventCount = STAGE >= 2 ? charEvents.filter((ev) => matchingMedia(ev).length > 0).length : 0;
    const eng = getEngineMatches();
    const qTokens = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const filteredEvents = charEvents.filter((ev) => {
      if (state.charStreamFilter === "heart" && (ev.kind === "mail" || ev.kind === "marker")) return false;
      if (state.charStreamFilter === "mail" && ev.kind !== "mail") return false;
      if (state.charStreamFilter === "media" && matchingMedia(ev).length === 0) return false;
      if (state.saveOpen && state.saveProfile && state.saveFilter !== "all") {
        if (diagnoseEvent(ev, primary).status !== state.saveFilter) return false;
      }
      if (!qTokens.length) return true;
      if (eng && eng.eventKeys.size > 0) return eng.eventKeys.has(pid(ev));
      const blob = [ev.title, ev.when, ev.action, ...(ev.aliases || []), ...((ev.capsules || []).map((x) => x.text)), ...((ev.variants || []).map((v) => v.rawId))].join(" ");
      return matchesQuery(blob, qTokens);
    });

    const modBadges = Array.from(new Set([primary.mod, ...charEvents.map((e) => e.mod)]))
      .map((mid) => '<span class="mod-tag">' + esc((modsById[mid] && modsById[mid].name) || mid) + '</span>')
      .join("");

    const gifts = primary.lovedGifts || baseChar.lovedGifts || [];
    const birthday = primary.birthday || baseChar.birthday || "";
    const home = primary.home || baseChar.home || "";
    const bio = primary.bio || baseChar.bio || "";
    const enName = primary.english || baseChar.english || "";

    let saveHeartHtml = "";
    if (state.saveOpen && state.saveProfile) {
      const pts = getNpcPoints(primary.npcKey || primary.id);
      const hCount = Math.min(14, Math.floor(pts / 250));
      const fullH = "♥".repeat(Math.min(10, hCount));
      const emptyH = "♡".repeat(Math.max(0, 10 - Math.min(10, hCount)));
      saveHeartHtml = '<div class="char-save-meter"><span style="letter-spacing:1px">' + fullH + emptyH + '</span><span>' + hCount + ' 心（' + pts + ' 点）</span></div>';
    }

    const heroPhoto = getCharacterHeroPhoto(canonKey);
    const heroPhotoHtml = heroPhoto
      ? '<div class="hero-real-photo">' +
          '<div class="media-mat">' +
            '<div class="media-frame' + (state.crispLock ? " is-crisp" : "") + '">' +
              '<img class="media-img" src="' + esc(heroPhoto.src) + '" alt="' + esc(heroPhoto.alt || primary.name) + '" loading="lazy">' +
              '<button type="button" class="media-zoom-btn" data-zoom-src="' + esc(heroPhoto.src) + '" data-zoom-title="' + esc(primary.name + " · " + heroPhoto.tag) + '" data-zoom-sub="' + esc(heroPhoto.caption) + '">查看大图</button>' +
            '</div>' +
          '</div>' +
          '<div class="hero-photo-tag"><span>📷 ' + esc(heroPhoto.tag) + '</span></div>' +
        '</div>'
      : "";

    const seasons = [["spring", "春"], ["summer", "夏"], ["fall", "秋"], ["winter", "冬"]];
    const tods = [["day", "昼"], ["dusk", "昏"], ["night", "夜"]];
    const multiSource = new Set(charEvents.map((e) => e.mod)).size > 1;
    const bookHash = buildHashString({ activeCharKey: "", focusEventKey: "", focusStep: "" });

    byId("scope-head").hidden = true;
    byId("results").innerHTML =
      '<section class="hero-card">' +
        '<div class="scenic-strip">' +
          '<canvas id="scenicCanvas" class="scenic-canvas pixel" width="336" height="46"></canvas>' +
          '<button type="button" class="scenic-back-btn" id="btnBackToGrid">← 返回角色列表</button>' +
          '<div class="scenic-controls">' +
            '<div class="scenic-pill-group">' +
              seasons.map((s) => '<button type="button" class="scenic-btn' + (state.scenicSeason === s[0] ? " active" : "") + '" data-scenic-season="' + s[0] + '">' + s[1] + '</button>').join("") +
            '</div>' +
            '<div class="scenic-pill-group">' +
              tods.map((t) => '<button type="button" class="scenic-btn' + (state.scenicTod === t[0] ? " active" : "") + '" data-scenic-tod="' + t[0] + '">' + t[1] + '</button>').join("") +
            '</div>' +
          '</div>' +
          '<div class="scenic-caption">' + esc(home || (modsById[primary.mod] && modsById[primary.mod].name) || "星露谷") + '</div>' +
        '</div>' +
        '<div class="profile-body">' +
          '<div class="hero-portrait-frame">' + portraitImgHtml(pid(primary), primary.name) + '</div>' +
          '<div class="profile-info">' +
            '<div class="profile-title-row">' +
              '<div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap">' +
                '<h1 class="profile-name">' + esc(primary.name) + '</h1>' +
                (enName && enName !== primary.name ? '<span class="person-en" style="font-size:14px">' + esc(enName) + '</span>' : '') +
                modBadges +
              '</div>' +
              saveHeartHtml +
            '</div>' +
            (bio ? '<p class="profile-bio">' + esc(bio) + '</p>' : '') +
            '<div class="profile-facts">' +
              (birthday ? '<span>🎂 生日：' + esc(birthday) + '</span>' : '') +
              (home ? '<span>🏠 住处：' + esc(home) + '</span>' : '') +
              (gifts.length
                ? '<span style="display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap">🎁 最爱礼物：' +
                    gifts.map((g) => '<span class="gift-chip">' + esc(g) + '</span>').join("") +
                  '</span>'
                : '') +
              (canonKey === "vanilla:Leah" ? '<a href="albums/vanilla/leah.html' + esc(bookHash) + '" style="font-size:12px">打开双页手账珍藏版 ›</a>' : '') +
            '</div>' +
          '</div>' +
          heroPhotoHtml +
        '</div>' +
      '</section>' +

      '<div class="stream-toolbar">' +
        '<div class="stream-tabs">' +
          '<button type="button" class="filter-pill' + (state.charStreamFilter === "all" ? " active" : "") + '" data-cfilter="all">全部剧情</button>' +
          '<button type="button" class="filter-pill' + (state.charStreamFilter === "heart" ? " active" : "") + '" data-cfilter="heart">主线与红心</button>' +
          '<button type="button" class="filter-pill' + (state.charStreamFilter === "mail" ? " active" : "") + '" data-cfilter="mail">信件与通知</button>' +
          (STAGE >= 2 && mediaEventCount > 0 ? '<button type="button" class="filter-pill' + (state.charStreamFilter === "media" ? " active" : "") + '" data-cfilter="media">📷 仅看有实拍</button>' : '') +
        '</div>' +
      '</div>' +

      '<div class="story-stream">' +
        (filteredEvents.length
          ? filteredEvents.map((ev) => renderStoryCard(ev, primary, multiSource)).join("")
          : '<div class="story-block">当前筛选条件下暂无匹配的剧情条目。</div>') +
      '</div>';

    drawScenicBanner(canonKey);
    const backBtn = byId("btnBackToGrid");
    if (backBtn) {
      backBtn.addEventListener("click", () => {
        state.activeCharKey = "";
        writeHash(false);
        render();
      });
    }
  }

  function renderPeopleGrid() {
    const eng = getEngineMatches();
    const qTokens = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const people = getActiveCanonicalPeople().filter((g) => {
      if (!qTokens.length) return true;
      const ck = pid(g.canon);
      if (eng && (eng.canonicalCharKeys.size > 0 || eng.eventKeys.size > 0)) {
        if (eng.canonicalCharKeys.has(ck)) return true;
      }
      const c = g.canon;
      const blob = [c.name, c.english, ...(c.aliases || []), c.home, c.birthday, ...(c.lovedGifts || [])].join(" ");
      return matchesQuery(blob, qTokens);
    });

    byId("scope-head").hidden = false;
    byId("title").textContent = "村民与角色攻略";
    byId("stats").textContent = state.query.trim() ? "点击角色查看完整触发路线与对话选项" : "选择角色查看按心数排列的剧情攻略";

    const byGroup = { base: [], core: [], story: [], npc: [], route: [] };
    people.forEach((g) => {
      if (g.canon.isRoute) {
        byGroup.route.push(g);
        return;
      }
      const m = modsById[g.canon.mod];
      const k = (m && m.kind) || "npc";
      (byGroup[k] || byGroup.npc).push(g);
    });

    const sections = [
      ["base", "星露谷原版村民"],
      ["core", "大型扩展村庄居民（SVE ／ 里奇赛德 ／ 东斯卡普 ／ 阳莓村）"],
      ["npc", "独立角色模组"],
      ["story", "剧情扩展登场人物"],
      ["route", "任务与来信专题路线"]
    ];

    let html = "";
    sections.forEach(([key, label]) => {
      const list = byGroup[key];
      if (!list || !list.length) return;
      html +=
        '<section class="section-block">' +
          '<h2 class="section-heading">' + esc(label) + '</h2>' +
          '<div class="people-grid">' +
            list.map((g) => {
              const c = g.canon;
              const ck = pid(c);
              const en = c.english && c.english !== c.name ? c.english : "";
              const modLabel = Array.from(g.modIds).map((id) => (modsById[id] && modsById[id].name) || id).slice(0, 2).join(" ＋ ");
              let heartPill = "";
              if (state.saveOpen && state.saveProfile && !c.isRoute) {
                const pts = getNpcPoints(c.npcKey || c.id);
                heartPill = '<span style="color:var(--heart);font-weight:600;font-size:11.5px;margin-left:auto">♥ ' + Math.floor(pts / 250) + '心</span>';
              }
              return (
                '<button type="button" class="person-card" data-open-char="' + esc(ck) + '">' +
                  '<div class="portrait-well">' + portraitImgHtml(ck, c.name) + '</div>' +
                  '<div class="person-meta">' +
                    '<div class="person-title"><span>' + esc(c.name) + '</span>' +
                      (en ? '<span class="person-en">' + esc(en) + '</span>' : '') +
                      heartPill +
                    '</div>' +
                    '<div class="person-sub">' + esc(modLabel + (c.birthday ? " · " + c.birthday : "")) + '</div>' +
                  '</div>' +
                '</button>'
              );
            }).join("") +
          '</div>' +
        '</section>';
    });

    byId("results").innerHTML = html || '<div class="story-block">没有找到匹配的角色，请尝试清空搜索词或勾选对应模组。</div>';
  }

  function renderStoriesView() {
    byId("scope-head").hidden = false;
    byId("title").textContent = state.focusEventKey ? "指定剧情详情" : "全部剧情检索";
    byId("stats").textContent = "支持按人物、物品（如甜豌豆）、天气、地点或事件编号检索";

    const eng = getEngineMatches();
    const qTokens = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = DATA.events.filter((ev) => {
      if (state.focusEventKey) return pid(ev) === state.focusEventKey;
      if (!eventActive(ev)) return false;
      if (STAGE >= 2 && state.storiesOnlyMedia && matchingMedia(ev).length === 0) return false;
      if (state.saveOpen && state.saveProfile && state.saveFilter !== "all") {
        if (diagnoseEvent(ev, null).status !== state.saveFilter) return false;
      }
      if (!qTokens.length) return true;
      if (eng && (!eng.empty)) {
        if (eng.eventKeys.size > 0) return eng.eventKeys.has(pid(ev));
      }
      const castNames = (ev.people || []).map((p) => {
        const pk = p.includes(":") ? p : ev.mod + ":" + p;
        return charsByPid[pk] ? charsByPid[pk].name + " " + (charsByPid[pk].english || "") : p;
      }).join(" ");
      const blob = [ev.title, ev.when, ev.action, castNames, ...(ev.aliases || []), ...((ev.capsules || []).map((c) => c.text)), ...((ev.variants || []).map((v) => v.rawId + " " + (v.facts || []).join(" ")))].join(" ");
      return matchesQuery(blob, qTokens);
    });

    const capped = list.slice(0, 80);
    const clearFocusBtn = state.focusEventKey
      ? '<div style="margin-bottom:10px"><button type="button" class="btn-sm" id="btnClearFocus">← 查看当前组合全部剧情</button></div>'
      : '';

    const stage2FilterBar = (STAGE >= 2 && !state.focusEventKey)
      ? '<div class="stream-toolbar">' +
          '<div class="stream-tabs">' +
            '<button type="button" class="filter-pill' + (!state.storiesOnlyMedia ? " active" : "") + '" data-smedia="0">全部剧情</button>' +
            '<button type="button" class="filter-pill' + (state.storiesOnlyMedia ? " active" : "") + '" data-smedia="1">📷 仅看已配实拍</button>' +
          '</div>' +
        '</div>'
      : '';

    byId("results").innerHTML =
      clearFocusBtn +
      stage2FilterBar +
      '<div class="story-stream">' +
        (capped.length
          ? capped.map((ev) => renderStoryCard(ev, null, true)).join("")
          : '<div class="story-block">未找到符合筛选条件的剧情记录。</div>') +
      '</div>';

    if (state.focusStep) {
      const targetEl = document.querySelector("#results .step-target");
      if (targetEl && targetEl.scrollIntoView) {
        targetEl.scrollIntoView({ block: "nearest" });
      }
    }

    const cf = byId("btnClearFocus");
    if (cf) {
      cf.addEventListener("click", () => {
        state.focusEventKey = "";
        state.focusStep = "";
        writeHash(false);
        render();
      });
    }
  }

  function renderCompareView() {
    byId("scope-head").hidden = false;
    byId("title").textContent = "多模组同地图事件兼容对照";
    byId("stats").textContent = "同一地点与相同事件编号在多个已选模组中的兼容与改写说明";

    const qTokens = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const buckets = new Map();
    DATA.events.forEach((ev) => {
      if (!eventActive(ev)) return;
      (ev.variants || []).forEach((v) => {
        const normAsset = String(v.asset || "").toLowerCase().replace(/^data\/events\//, "");
        const k = normAsset + "::" + v.rawId;
        if (!buckets.has(k)) buckets.set(k, { asset: v.asset, rawId: v.rawId, mods: new Set(), entries: [] });
        const b = buckets.get(k);
        b.mods.add(ev.mod);
        b.entries.push({ ev, v });
      });
    });

    const multi = Array.from(buckets.values()).filter((b) => {
      if (b.mods.size < 2) return false;
      if (!qTokens.length) return true;
      const blob = [b.asset, b.rawId, ...b.entries.map((x) => x.ev.title + " " + x.ev.action)].join(" ");
      return matchesQuery(blob, qTokens);
    });

    byId("results").innerHTML =
      '<div class="story-stream">' +
        (multi.length
          ? multi.map((b) => {
              const packNames = Array.from(b.mods).map((m) => (modsById[m] && modsById[m].name) || m).join(" ＋ ");
              const rowsHtml = b.entries.map(({ ev, v }) => {
                const mName = (modsById[ev.mod] && modsById[ev.mod].name) || ev.mod;
                const opMap = { set: "新增或重定义剧情", load: "载入基础剧本", delete: "满足条件时移除原事件", fields: "局部修改台词或站位字段" };
                return (
                  '<div class="step-card">' +
                    '<strong>' + esc(mName + " · " + ev.title) + '</strong> ' +
                    '<span class="mod-tag">' + esc(opMap[v.op] || "事件候选") + '</span>' +
                    '<div style="margin-top:4px;font-size:13px">' + esc(ev.action || "") + '</div>' +
                    (v.facts && v.facts.length ? '<div style="margin-top:3px;font-size:12px;color:var(--text-muted)">条件：' + esc(v.facts.join(" · ")) + '</div>' : '') +
                  '</div>'
                );
              }).join("");

              return (
                '<article class="story-block kind-quest">' +
                  '<div>' +
                    '<div class="story-head">' +
                      '<div class="story-title-group">' +
                        '<span class="stage-tag quest">' + esc(packNames) + '</span>' +
                        '<h3 class="story-title">事件 #' + esc(b.rawId) + '（' + esc(b.asset.replace(/^Data\/Events\//i, "")) + '）</h3>' +
                      '</div>' +
                    '</div>' +
                    '<p class="story-when-sub">以下各模组版本均为可能生效的候选分支，游戏内按 Content Patcher 加载与补丁条件决定最终触发版本：</p>' +
                    '<div class="step-list">' + rowsHtml + '</div>' +
                  '</div>' +
                '</article>'
              );
            }).join("")
          : '<div class="story-block">当前已选模组组合下没有同编号跨模组改写（可在左侧「模组筛选」勾选扩展模组后查看）。</div>') +
      '</div>';
  }

  function renderModsView() {
    byId("scope-head").hidden = false;
    byId("title").textContent = "已收录模组说明";
    byId("stats").textContent = "在左侧「模组筛选」可全选、反选或点「仅看」单独聚焦某一资料包";

    const lim = state.limitMod || state.fromParam;
    const activeList = DATA.mods.filter((m) => {
      if (!state.selectedMods.has(m.id)) return false;
      if (lim && lim !== "__npc__" && lim !== "@npc" && m.id !== lim) return false;
      if ((lim === "__npc__" || lim === "@npc") && m.kind !== "npc") return false;
      return true;
    });

    byId("results").innerHTML =
      '<div class="story-stream">' +
        activeList.map((m) => {
          const reqs = (m.requires || []).map((r) => (modsById[r] && modsById[r].name) || r).join("、");
          return (
            '<article class="story-block kind-quest">' +
              '<div>' +
                '<div class="story-head">' +
                  '<div class="story-title-group">' +
                    '<span class="stage-tag quest">' + esc(KIND_NAMES[m.kind] || "模组") + '</span>' +
                    '<h2 class="story-title">' + esc(m.name) + '</h2>' +
                    (m.version ? '<span class="person-en">v' + esc(m.version) + '</span>' : '') +
                  '</div>' +
                  (m.statusTag ? '<span class="mod-tag">' + esc(m.statusTag) + '</span>' : '') +
                '</div>' +
                (m.installedVersion && m.installedVersion !== m.version ? '<p class="story-when-sub">核对版本：' + esc(m.installedVersion) + '</p>' : '') +
                (m.summary ? '<p class="story-guide">' + esc(m.summary) + '</p>' : '') +
                (reqs ? '<p class="story-when-sub">前置依赖模组：' + esc(reqs) + '</p>' : '') +
                '<div style="display:flex;gap:12px;flex-wrap:wrap;font-size:12.5px">' +
                  '<button type="button" class="btn-sm" data-filter-mod="' + esc(m.id) + '">仅看本模组剧情 ›</button>' +
                  (m.url ? '<a href="' + esc(m.url) + '" target="_blank" rel="noopener noreferrer" style="align-self:center">前往模组发布页 ↗</a>' : '') +
                '</div>' +
              '</div>' +
            '</article>'
          );
        }).join("") +
      '</div>';
  }

  // --------------------------------------------------------------------------
  // Controls & Sidebar Sync
  // --------------------------------------------------------------------------
  function renderControls() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const themeBtn = byId("btnThemeToggle");
    const nextLabel = state.theme === "light" ? "切换深色模式" : "切换浅色模式";
    themeBtn.textContent = state.theme === "light" ? "🌙" : "☀";
    themeBtn.setAttribute("aria-label", nextLabel);
    themeBtn.setAttribute("title", nextLabel);
    byId("btnSaveInspector").classList.toggle("active", state.saveOpen);

    const tabDefs = [
      ["people", "角色攻略", "tab-people"],
      ["stories", "全部剧情", "tab-stories"],
      ["compare", "多模组兼容", "tab-compare"],
      ["mods", "收录模组", "tab-mods"]
    ];
    byId("tabs").innerHTML = tabDefs.map(([key, label, idAttr]) =>
      '<button type="button" id="' + idAttr + '" class="nav-tab" data-tab="' + key + '"' +
        (state.tab === key ? ' aria-current="page"' : '') + '><span>' + esc(label) + '</span></button>'
    ).join("");

    // Single-mod spotlight banner (replaces redundant #limit dropdown)
    const limBanner = byId("limitBanner");
    const activeLim = state.limitMod || state.fromParam;
    if (limBanner) {
      if (activeLim) {
        const limName = (activeLim === "__npc__" || activeLim === "@npc")
          ? "独立角色包"
          : ((modsById[activeLim] && modsById[activeLim].name) || activeLim);
        limBanner.hidden = false;
        limBanner.innerHTML =
          '<span>仅看：' + esc(limName) + '</span>' +
          '<button type="button" class="limit-clear-btn" id="btnClearLimit">全部 ×</button>';
      } else {
        limBanner.hidden = true;
        limBanner.innerHTML = "";
      }
    }

    byId("count").textContent = "已选 " + state.selectedMods.size + " 项";
    const mq = state.modSearch.trim().toLowerCase();
    const groups = [["base", "本体"], ["core", "大型扩展"], ["story", "剧情与玩法"], ["npc", "独立角色"]];
    let clHtml = "";
    groups.forEach(([gk, gLabel]) => {
      const items = DATA.mods.filter((m) => {
        if (m.kind !== gk) return false;
        if (!mq) return true;
        return [m.name, m.title, m.id, ...(m.aliases || [])].join(" ").toLowerCase().includes(mq);
      });
      if (!items.length) return;
      clHtml += '<div class="mod-group-head">' + esc(gLabel) + '</div>';
      items.forEach((m) => {
        const checked = state.selectedMods.has(m.id) ? " checked" : "";
        const disabled = m.id === "vanilla" ? " disabled" : "";
        const badge = m.optInOnly ? "（测试版）" : (m.supersededBy ? "（旧独立版）" : "");
        const isOnly = activeLim === m.id;
        clHtml +=
          '<div class="mod-check-item">' +
            '<label class="mod-check-row" for="pick-' + esc(m.id) + '">' +
              '<input type="checkbox" id="pick-' + esc(m.id) + '" data-modcheck="' + esc(m.id) + '"' + checked + disabled + '>' +
              '<span>' + esc(m.name + badge) + '</span>' +
            '</label>' +
            '<button type="button" class="mod-only-btn' + (isOnly ? " active" : "") + '" data-only-mod="' + esc(m.id) + '" title="仅查看该资料包内容">' + (isOnly ? "仅看中" : "仅看") + '</button>' +
          '</div>';
      });
    });
    byId("checklist").innerHTML = clHtml;

    const roster = getActiveCanonicalPeople().filter((g) => !g.canon.isRoute).slice(0, 60);
    byId("quickRoster").innerHTML = roster.map((g) => {
      const c = g.canon;
      const ck = pid(c);
      const act = state.tab === "people" && state.activeCharKey === ck ? " active" : "";
      return (
        '<button type="button" class="quick-char-btn' + act + '" data-open-char="' + esc(ck) + '">' +
          '<span class="mini-avatar">' + portraitImgHtml(ck, c.name) + '</span>' +
          '<span style="font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
            esc(c.name) + (c.english && c.english !== c.name ? ' <small style="color:var(--text-muted)">' + esc(c.english) + '</small>' : '') +
          '</span>' +
        '</button>'
      );
    }).join("");
  }

  function render() {
    renderControls();
    renderSavePanel();
    if (state.tab === "people") {
      if (state.activeCharKey) renderCharacterDetail(state.activeCharKey);
      else renderPeopleGrid();
    } else if (state.tab === "stories") {
      renderStoriesView();
    } else if (state.tab === "compare") {
      renderCompareView();
    } else {
      renderModsView();
    }
  }

  // --------------------------------------------------------------------------
  // Event Delegation & Keyboard Shortcuts
  // --------------------------------------------------------------------------
  document.addEventListener("click", (e) => {
    const sugLink = e.target.closest("a.suggest-hit");
    if (sugLink) {
      e.preventDefault();
      activateSuggestLink(sugLink);
      return;
    }
    if (!e.target.closest(".search-wrap")) {
      hideSuggest();
    }

    const bulkBtn = e.target.closest("[data-mod-bulk]");
    if (bulkBtn) {
      const mode = bulkBtn.getAttribute("data-mod-bulk");
      if (mode === "all") {
        state.selectedMods = defaultAllMods();
        state.limitMod = "";
        state.fromParam = "";
      } else if (mode === "vanilla") {
        state.selectedMods = new Set(["vanilla"]);
        state.limitMod = "";
        state.fromParam = "";
      } else if (mode === "invert") {
        invertSelectedMods();
      }
      writeHash(false);
      render();
      return;
    }

    const onlyBtn = e.target.closest("[data-only-mod]");
    if (onlyBtn) {
      const mid = onlyBtn.getAttribute("data-only-mod") || "";
      if (state.limitMod === mid) {
        state.limitMod = "";
        state.fromParam = "";
      } else {
        if (!state.selectedMods.has(mid)) addWithDeps(state.selectedMods, mid);
        state.limitMod = mid;
        state.fromParam = "";
      }
      writeHash(false);
      render();
      return;
    }

    if (e.target.id === "btnClearLimit") {
      state.limitMod = "";
      state.fromParam = "";
      writeHash(false);
      render();
      return;
    }

    const tabBtn = e.target.closest("[data-tab]");
    if (tabBtn) {
      state.tab = tabBtn.getAttribute("data-tab");
      state.focusEventKey = "";
      state.focusStep = "";
      if (state.tab !== "people") state.activeCharKey = "";
      byId("sidebar").classList.remove("open");
      writeHash(false);
      render();
      return;
    }

    const charBtn = e.target.closest("[data-open-char]");
    if (charBtn) {
      state.activeCharKey = charBtn.getAttribute("data-open-char");
      state.tab = "people";
      state.focusEventKey = "";
      state.focusStep = "";
      state.charStreamFilter = "all";
      byId("sidebar").classList.remove("open");
      writeHash(false);
      render();
      window.scrollTo(0, 0);
      return;
    }

    const fmBtn = e.target.closest("[data-filter-mod]");
    if (fmBtn) {
      const mid = fmBtn.getAttribute("data-filter-mod") || "";
      if (mid && !state.selectedMods.has(mid)) addWithDeps(state.selectedMods, mid);
      state.limitMod = mid;
      state.fromParam = "";
      state.tab = "stories";
      state.focusEventKey = "";
      state.focusStep = "";
      writeHash(false);
      render();
      window.scrollTo(0, 0);
      return;
    }

    const cfBtn = e.target.closest("[data-cfilter]");
    if (cfBtn) {
      state.charStreamFilter = cfBtn.getAttribute("data-cfilter");
      render();
      return;
    }

    const smBtn = e.target.closest("[data-smedia]");
    if (smBtn) {
      state.storiesOnlyMedia = smBtn.getAttribute("data-smedia") === "1";
      render();
      return;
    }

    const sfBtn = e.target.closest("[data-sfilter]");
    if (sfBtn) {
      state.saveFilter = sfBtn.getAttribute("data-sfilter");
      render();
      return;
    }

    const ssBtn = e.target.closest("[data-scenic-season]");
    if (ssBtn) {
      state.scenicSeason = ssBtn.getAttribute("data-scenic-season");
      render();
      return;
    }

    const stBtn = e.target.closest("[data-scenic-tod]");
    if (stBtn) {
      state.scenicTod = stBtn.getAttribute("data-scenic-tod");
      render();
      return;
    }

    const seenBtn = e.target.closest("[data-toggle-seen]");
    if (seenBtn) {
      const ek = seenBtn.getAttribute("data-toggle-seen");
      if (state.seenIds.has(ek)) state.seenIds.delete(ek);
      else state.seenIds.add(ek);
      persistSeen();
      render();
      return;
    }

    const blurBtn = e.target.closest("[data-blur-media]");
    if (blurBtn) {
      const ek = blurBtn.getAttribute("data-blur-media");
      if (state.blurIds.has(ek)) state.blurIds.delete(ek);
      else state.blurIds.add(ek);
      render();
      return;
    }

    const sceneTab = e.target.closest("[data-scene-event]");
    if (sceneTab) {
      const ek = sceneTab.getAttribute("data-scene-event");
      state.mediaIdx[ek] = Number(sceneTab.getAttribute("data-scene-idx") || 0);
      render();
      return;
    }

    const zoomBtn = e.target.closest("[data-zoom-src]");
    if (zoomBtn) {
      const img = byId("lightboxImg");
      img.src = zoomBtn.getAttribute("data-zoom-src");
      img.classList.toggle("is-crisp", state.crispLock);
      byId("lightboxTitle").textContent = zoomBtn.getAttribute("data-zoom-title") || "";
      byId("lightboxSub").textContent = zoomBtn.getAttribute("data-zoom-sub") || "";
      byId("lightboxModal").hidden = false;
      return;
    }
  });

  document.addEventListener("change", (e) => {
    const chk = e.target.closest("[data-modcheck]");
    if (chk) {
      const mid = chk.getAttribute("data-modcheck");
      const next = new Set(state.selectedMods);
      if (chk.checked) addWithDeps(next, mid);
      else removeWithDependents(next, mid);
      state.selectedMods = next;
      if (state.limitMod && state.limitMod !== "__npc__" && !state.selectedMods.has(state.limitMod)) {
        state.limitMod = "";
      }
      writeHash(false);
      render();
    }
  });

  const searchInput = byId("search");
  searchInput.addEventListener("compositionstart", () => { state.isComposing = true; });
  searchInput.addEventListener("compositionend", (e) => {
    state.isComposing = false;
    state.query = e.target.value;
    writeHash(true);
    render();
    updateSuggest();
  });
  searchInput.addEventListener("input", (e) => {
    if (state.isComposing || e.isComposing) return;
    state.query = e.target.value;
    writeHash(true);
    render();
    updateSuggest();
  });
  searchInput.addEventListener("keydown", (e) => {
    if (state.isComposing) return;
    const box = byId("search-suggest");
    if (e.key === "ArrowDown" && box && !box.hidden) {
      const first = box.querySelector("a.suggest-hit");
      if (first) { e.preventDefault(); first.focus(); }
    } else if (e.key === "Enter") {
      if (box && !box.hidden) {
        const first = box.querySelector("a.suggest-hit");
        if (first) { e.preventDefault(); activateSuggestLink(first); return; }
      }
      hideSuggest();
    } else if (e.key === "Escape") {
      if (box && !box.hidden) { e.stopPropagation(); hideSuggest(); }
    }
  });

  byId("search-suggest").addEventListener("keydown", (e) => {
    const hits = Array.from(document.querySelectorAll("#search-suggest a.suggest-hit"));
    const idx = hits.indexOf(document.activeElement);
    if (e.key === "ArrowDown" && idx >= 0 && idx + 1 < hits.length) {
      e.preventDefault(); hits[idx + 1].focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (idx > 0) hits[idx - 1].focus();
      else searchInput.focus();
    } else if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation();
      hideSuggest(); searchInput.focus();
    }
  });

  byId("findmod").addEventListener("input", (e) => {
    state.modSearch = e.target.value;
    renderControls();
  });

  byId("btnThemeToggle").addEventListener("click", () => {
    state.theme = state.theme === "light" ? "dark" : "light";
    state.scenicTod = state.theme === "dark" ? "night" : "day";
    try { localStorage.setItem("sgw_theme_v1", state.theme); } catch (e) {}
    render();
  });

  byId("btnSaveInspector").addEventListener("click", () => {
    state.saveOpen = !state.saveOpen;
    render();
  });

  byId("btnSidebarToggle").addEventListener("click", () => {
    byId("sidebar").classList.toggle("open");
  });

  byId("brandHomeLink").addEventListener("click", (e) => {
    e.preventDefault();
    state.activeCharKey = "";
    state.focusEventKey = "";
    state.focusStep = "";
    state.tab = "people";
    writeHash(false);
    render();
  });

  byId("btnCrispLock").addEventListener("click", () => {
    state.crispLock = !state.crispLock;
    byId("lightboxImg").classList.toggle("is-crisp", state.crispLock);
    byId("btnCrispLock").textContent = state.crispLock ? "当前：1:1 硬边缘像素" : "切换 1:1 整数像素锐化";
    render();
  });

  byId("btnCloseLightbox").addEventListener("click", () => {
    byId("lightboxModal").hidden = true;
  });

  byId("lightboxModal").addEventListener("click", (e) => {
    if (e.target.id === "lightboxModal") byId("lightboxModal").hidden = true;
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== searchInput && document.activeElement !== byId("findmod")) {
      e.preventDefault();
      searchInput.focus();
    } else if (e.key === "Escape") {
      if (!byId("lightboxModal").hidden) {
        byId("lightboxModal").hidden = true;
      } else if (byId("search-suggest") && !byId("search-suggest").hidden) {
        hideSuggest();
      }
    }
  });

  function onUrlChange() {
    hideSuggest();
    readHash();
    render();
  }
  window.addEventListener("popstate", onUrlChange);
  window.addEventListener("hashchange", onUrlChange);

  byId("static").hidden = true;
  byId("portal").hidden = false;
  readHash();
  render();
})();
