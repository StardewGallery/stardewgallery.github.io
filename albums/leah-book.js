/* Desktop Dual-Page Character Album controller (BATCH-04 Leah Fusion Reference).
 * Shares window.SGWSearch + window.SGW_SEARCH_INDEX with Composable Portal.
 * Uses strict single-registration delegated listeners (zero listener accumulation).
 */
(function () {
  'use strict';

  const DATA = window.SGW_LEAH_BOOK;
  if (!DATA) return;

  const rootEl = document.documentElement;
  const rootPrefix = rootEl.dataset.root || '../../';
  const pageMode = rootEl.dataset.pageMode || 'album';
  const initialEventKey = rootEl.dataset.eventKey || '';

  const originState = new URLSearchParams(location.search);
  const fromPage = originState.get('via');
  function returnUrl(page, fallback) {
    if (page !== fromPage) return fallback;
    const target = new URL(rootPrefix+page,location.href);
    target.searchParams.set('focusLeah','1');
    target.hash = originState.get('filters') || '';
    return target.href;
  }

  const PACKS = window.ALBUM_PACKS || DATA.packs || {};
  const ROLE_PHOTOS = window.SGW_LEAH_ROLE_PHOTOS || { anchor: '', photos: [] };
  const searchEngine = (window.SGWSearch && window.SGW_SEARCH_INDEX)
    ? window.SGWSearch.createEngine(window.SGW_SEARCH_INDEX)
    : null;

  const $ = sel => document.querySelector(sel);
  const all = sel => Array.from(document.querySelectorAll(sel));

  const pageEl = $('#page');
  const leafEl = $('#leaf');
  const tilesEl = $('#tiles');
  const totalEl = $('.album-total-text');
  const inputEl = $('#query');
  const resultsEl = $('#results');
  const hitCountEl = $('#hit-count');
  const lightboxEl = $('#album-lightbox');

  const SEASONS = ['spring', 'summer', 'fall', 'winter'];
  const SEASON_NAMES = ['春', '夏', '秋', '冬'];

  const stories = DATA.stories || [];
  const storyByKey = new Map(stories.map(s => [s.key, s]));
  const storyBySlug = new Map(
    stories.filter(s => s.mod === 'vanilla').map(s => [s.id, s])
  );

  let currentSeason = 0;
  try {
    const savedSeason = sessionStorage.getItem('sgw-scenery') || sessionStorage.getItem('sgw-season');
    if (savedSeason != null) {
      const idx = SEASONS.indexOf(savedSeason);
      if (idx >= 0) currentSeason = idx;
      else if (/^[0-3]$/.test(savedSeason)) currentSeason = Number(savedSeason);
    }
  } catch (_) {}

  let activeMods = new Set(['vanilla']);
  let activeStoryKey = '';
  let activeStepId = '';
  let activeRouteMode = false;
  let activeRouteChoice = 'show';
  let portalFilterState = { pf: '', pq: '', pp: '' };
  let lastCardKey = '';
  let lastLightboxTrigger = null;
  let isImeComposing = false;
  let suppressFocusSearch = false;
  let listenerRegistrations = 0;

  function on(target, type, handler, options) {
    if (!target) return;
    target.addEventListener(type, handler, options);
    listenerRegistrations += 1;
    window.__SGW_LISTENER_COUNT = listenerRegistrations;
  }

  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function iconSvg(name, extraCls = '') {
    const cls = 'pixel ' + name + (extraCls ? ' ' + extraCls : '');
    return `<svg class="${esc(cls)}" viewBox="0 0 16 16" aria-hidden="true"><use href="#i-${esc(name)}"/></svg>`;
  }

  function resolveProfile(keys) {
    const validKeys = Object.keys(PACKS);
    const known = k => Object.prototype.hasOwnProperty.call(PACKS, k);
    const selected = new Set(['vanilla']);
    function add(k) {
      const trimmed = String(k || '').trim();
      if (!known(trimmed) || selected.has(trimmed)) return;
      selected.add(trimmed);
      (PACKS[trimmed].requires || []).forEach(add);
    }
    function remove(k) {
      if (!selected.delete(k)) return;
      for (const d of Array.from(selected)) {
        if ((PACKS[d].requires || []).includes(k)) remove(d);
      }
    }
    (keys || []).forEach(add);
    for (const k of Array.from(selected)) {
      if (PACKS[k]?.supersededBy && selected.has(PACKS[k].supersededBy)) remove(k);
    }
    for (const a of Array.from(selected)) {
      for (const b of Array.from(selected)) {
        if (a !== b && selected.has(a) &&
            ((PACKS[a]?.conflicts || []).includes(b) || (PACKS[b]?.conflicts || []).includes(a))) {
          remove(b);
        }
      }
    }
    const ordered = validKeys.length
      ? validKeys.filter(k => selected.has(k))
      : Array.from(selected);
    return new Set(ordered.length ? ordered : ['vanilla']);
  }

  function modsString(setObj = activeMods) {
    return Array.from(setObj).join(',');
  }

  function exactProfileMatch(profileArr, modSet = activeMods) {
    if (!Array.isArray(profileArr) || profileArr.length !== modSet.size) return false;
    const seen = new Set();
    for (const item of profileArr) {
      if (!item || !modSet.has(item.mod) || seen.has(item.mod)) return false;
      const expectedVer = DATA.modVersions?.[item.mod];
      if (!item.version || (expectedVer && item.version !== expectedVer)) return false;
      seen.add(item.mod);
    }
    return seen.size === modSet.size;
  }

  function isStoryAvailable(story, modSet = activeMods) {
    if (!story) return false;
    if (!modSet.has(story.mod)) return false;
    return (story.requires || []).every(r => modSet.has(r));
  }

  function stepCapturesFor(story, stepId, modSet = activeMods) {
    if (!story || !stepId) return { exact: [], otherProfiles: [] };
    const candidates = (story.media || []).filter(m => {
      if (m.type !== 'image') return false;
      if (m.mod !== story.mod || m.eventId !== story.id) return false;
      if (m.version !== DATA.modVersions?.[story.mod]) return false;
      if (m.stepId !== stepId) return false;
      if (m.variantId) {
        const v = (story.variants || []).find(x => x.id === m.variantId);
        if (!v || (v.stepId && v.stepId !== stepId)) return false;
      }
      return true;
    });
    const exact = candidates.filter(m => exactProfileMatch(m.profile, modSet));
    const otherProfiles = candidates.filter(m => !exactProfileMatch(m.profile, modSet));
    return { exact, otherProfiles };
  }

  function storyHasExactCapture(story, modSet = activeMods) {
    if (!story) return false;
    return (story.media || []).some(m => {
      if (m.type !== 'image') return false;
      if (m.mod !== story.mod || m.eventId !== story.id) return false;
      if (m.version !== DATA.modVersions?.[story.mod]) return false;
      if (m.stepId && !(story.steps || []).some(s => s.id === m.stepId)) return false;
      if (m.variantId) {
        const v = (story.variants || []).find(x => x.id === m.variantId);
        if (!v || (m.stepId && v.stepId && v.stepId !== m.stepId)) return false;
      }
      return exactProfileMatch(m.profile, modSet);
    });
  }

  function buildHash(storyKey, stepId, modSet = activeMods, routeFlag = false) {
    const params = new URLSearchParams();
    params.set('mods', modsString(modSet));
    if (routeFlag) {
      params.set('at', 'route');
    } else if (storyKey) {
      params.set('at', storyKey);
      if (stepId) params.set('step', stepId);
    } else if (pageMode === 'classic-event') {
      params.set('at', 'profile');
    }
    if (portalFilterState.pf && modSet.has(portalFilterState.pf) || portalFilterState.pf.startsWith('@')) {
      params.set('pf', portalFilterState.pf);
    }
    if (portalFilterState.pq) params.set('pq', portalFilterState.pq);
    if (portalFilterState.pp) params.set('pp', portalFilterState.pp);
    return '#' + params.toString();
  }

  function buildStepCopyHref(story, stepId) {
    if (pageMode === 'classic-event' && story.key === initialEventKey && modsString() === 'vanilla') {
      return '#' + encodeURIComponent(stepId);
    }
    return buildHash(story.key, stepId, activeMods, false);
  }

  function parseLocationState() {
    const raw = location.hash.replace(/^#/, '');
    if (!raw) {
      return {
        mods: resolveProfile(['vanilla']),
        storyKey: pageMode === 'classic-event' ? initialEventKey : '',
        stepId: '',
        routeMode: false
      };
    }

    if (raw === 'profile') {
      return { mods: resolveProfile(['vanilla']), storyKey: '', stepId: '', routeMode: false };
    }
    if (raw === 'route') {
      return { mods: resolveProfile(['vanilla']), storyKey: '', stepId: '', routeMode: true };
    }

    // Legacy R1 hash: #story/<slug>/<step>
    const legacyMatch = raw.match(/^story\/([a-z0-9_-]+)(?:\/([a-z0-9_-]+))?$/i);
    if (legacyMatch) {
      const st = storyBySlug.get(legacyMatch[1]) || storyByKey.get('vanilla:' + legacyMatch[1]);
      return {
        mods: resolveProfile(['vanilla']),
        storyKey: st ? st.key : '',
        stepId: legacyMatch[2] || '',
        routeMode: false
      };
    }

    // Query-style hash: #mods=vanilla,sve&at=vanilla:leah-art-show&step=invite
    if (raw.includes('=')) {
      const p = new URLSearchParams(raw);
      const mods = resolveProfile(p.has('mods') ? p.get('mods').split(',') : ['vanilla']);
      portalFilterState = {
        pf: p.get('pf') || '',
        pq: p.get('pq') || '',
        pp: p.get('pp') || ''
      };
      const atRaw = p.get('at') || p.get('event') || '';
      if (atRaw === 'route') {
        return { mods, storyKey: '', stepId: '', routeMode: true };
      }
      if (atRaw === 'profile') {
        return { mods, storyKey: '', stepId: '', routeMode: false };
      }
      let resolvedKey = '';
      if (atRaw) {
        if (storyByKey.has(atRaw)) resolvedKey = atRaw;
        else if (storyBySlug.has(atRaw)) resolvedKey = storyBySlug.get(atRaw).key;
        else if (storyByKey.has('vanilla:' + atRaw)) resolvedKey = 'vanilla:' + atRaw;
      } else if (pageMode === 'classic-event' && initialEventKey) {
        resolvedKey = initialEventKey;
      }
      const stObj = resolvedKey ? storyByKey.get(resolvedKey) : null;
      if (stObj && !isStoryAvailable(stObj, mods)) {
        resolvedKey = '';
      }
      return {
        mods,
        storyKey: resolvedKey,
        stepId: resolvedKey ? (p.get('step') || '') : '',
        routeMode: false
      };
    }

    // Bare anchor on classic event page: #invite, #visit, #proposal, #ceremony, #choices
    if (pageMode === 'classic-event' && initialEventKey) {
      return {
        mods: resolveProfile(['vanilla']),
        storyKey: initialEventKey,
        stepId: decodeURIComponent(raw),
        routeMode: false
      };
    }

    // Bare slug or step fallback
    if (storyBySlug.has(raw)) {
      return {
        mods: resolveProfile(['vanilla']),
        storyKey: storyBySlug.get(raw).key,
        stepId: '',
        routeMode: false
      };
    }

    return {
      mods: activeMods,
      storyKey: pageMode === 'classic-event' ? initialEventKey : '',
      stepId: '',
      routeMode: false
    };
  }

  function stageBadgeHtml(story) {
    const hasHeart = (story.hearts != null && Number(story.hearts) > 0) ||
      (story.stage && story.stage.endsWith('心'));
    const mark = story.stage === '婚礼'
      ? '<i class="rings" aria-hidden="true"></i>'
      : (hasHeart ? '<i class="heart" aria-hidden="true"></i>' : '');
    return `<span class="stage">${mark}${esc(story.stage)}</span>`;
  }

  function renderProfileHtml() {
    const leah = DATA.character;
    const seasonKey = SEASONS[currentSeason] || 'spring';
    const seasonBtns = SEASONS.map((s, idx) =>
      `<button type="button" data-season="${idx}" aria-pressed="${idx === currentSeason}" aria-label="${SEASON_NAMES[idx]}季景窗">${iconSvg(s)}${SEASON_NAMES[idx]}</button>`
    ).join('');
    const gifts = (leah.lovedGifts || []).map(g => `<li>${esc(g)}</li>`).join('');

    const scopeSorted = Array.from(activeMods).sort().join(',');
    const matchingRolePhotos = (ROLE_PHOTOS.photos || []).filter(p => p.scope === scopeSorted);
    const totalRolePhotos = (ROLE_PHOTOS.photos || []).length;
    const charAnchorHref = returnUrl('characters.html', `${rootPrefix}characters.html${ROLE_PHOTOS.anchor ? '#' + ROLE_PHOTOS.anchor : ''}`);

    let roleShotsHtml = '';
    if (matchingRolePhotos.length > 0) {
      const items = matchingRolePhotos.map((p, idx) =>
        `<button type="button" class="role-shot-item" data-role-photo-idx="${idx}" ` +
        `data-lazy-src="${esc(rootPrefix + p.src)}" data-lazy-alt="${esc(p.alt)}" ` +
        `data-caption="${esc(p.caption)}" data-kind-label="${esc('人物照 · ' + p.label)}" ` +
        `data-source-label="${esc(p.sourceLabel)}">` +
        `<span class="role-shot-slot"></span>` +
        `<strong>${esc(p.label)}</strong><small>${esc(p.sourceLabel)}</small></button>`
      ).join('');
      roleShotsHtml =
        `<details class="role-shots-fold" data-role-shots="1">` +
        `<summary>人物照 · 本组合已核实入镜（${matchingRolePhotos.length} 张）</summary>` +
        `<div class="role-shots-grid">${items}</div>` +
        `</details>`;
    } else if (totalRolePhotos > 0) {
      roleShotsHtml =
        `<p class="role-shots-none">当前组合无单独核实的人物照；可在 <a href="${esc(charAnchorHref)}">人物影集（${totalRolePhotos} 张记录）</a> 按原拍摄组合查看。</p>`;
    }

    return `<section class="profile" id="profile" aria-label="莉亚的资料">
      <div class="scenery ${esc(seasonKey)}">
        <div class="crest">
          <img class="album-portrait art-portrait" decoding="async" src="${esc(rootPrefix + leah.portrait.src)}" alt="${esc(leah.portrait.alt)}" title="${esc(leah.portrait.credit)}">
        </div>
      </div>
      <div class="seasons" role="group" aria-label="切换景窗季节">${seasonBtns}</div>
      <div class="identity">
        <h2>${esc(leah.name)} <em lang="en">${esc(leah.english || 'Leah')}</em></h2>
        <p>${esc(leah.bio)}</p>
      </div>
      <dl class="facts">
        <div><dt>${iconSvg('house')}住址</dt><dd>${esc(leah.home)}</dd></div>
        <div><dt>${iconSvg('winter')}生日</dt><dd>${esc(leah.birthday)}</dd></div>
      </dl>
      <section class="gifts" aria-label="最爱的礼物">
        <h3><i class="heart" aria-hidden="true"></i>最爱的礼物</h3>
        <ul>${gifts}</ul>
      </section>
      <div class="profile-extras">
        ${roleShotsHtml}
        <details class="coverage-fold">
          <summary>图像分类与收录说明</summary>
          <p>右页十卡展示原创像素<strong>资料插画</strong>（非游戏截图）；<strong>剧情实拍</strong>仅在启用组合、版本、来源、事件、步骤与变体全部匹配时按需加载；<strong>人物照</strong>、<strong>相关地点</strong>与未核实组合的<strong>历史参考</strong>分别独立标注，互不借用。</p>
        </details>
        <div class="profile-links-row">
          <a href="${esc(charAnchorHref)}" data-characters-role="1">人物影集 ›</a>
          <a href="#mods=${esc(modsString())}&amp;at=route" data-open-route="1">二心／八心路线速查 ›</a>
          ${leah.source ? `<a href="${esc(leah.source)}" target="_blank" rel="noopener noreferrer">参考 Wiki ↗</a>` : ''}
        </div>
      </div>
    </section>`;
  }

  function renderRouteHelperHtml() {
    const answers = {
      show: {
        title: '路线一：镇上艺术展（二心建议办展）',
        body: '达到八心后，先在春／夏／秋 06:00–08:00 走出农舍接莉亚的邀请（不限天气）；随后在任意季节 15:00–17:00 进入鹈鹕镇赴约（错过当天可改日）。',
        links: [
          { key: 'vanilla:leah-art-show', step: 'invite', label: '查看第一步 · 农场邀请 (06:00–08:00)' },
          { key: 'vanilla:leah-art-show', step: 'visit', label: '查看第二步 · 进镇赴约 (15:00–17:00)' }
        ]
      },
      shop: {
        title: '路线二：网上艺术商店（二心建议网售）',
        body: '达到八心后，无需等待农场清晨邀请；在 10:00–18:00 趁莉亚在小屋内时直接进屋即可触发。',
        links: [
          { key: 'vanilla:leah-online-shop', step: 'visit', label: '查看 · 网上艺术商店 (10:00–18:00)' }
        ]
      },
      kiss: {
        title: '若二心选了「可以亲你一下吗？」',
        body: '好感 −100 且二心对话提前结束，没有给出办展或网售建议，因此两条八心专属路线都会跳过（不影响后续十心与结婚）。',
        links: [
          { key: 'vanilla:leah-wood-carving', step: 'choices', label: '回看二心选项与分支后果' }
        ]
      },
      new: {
        title: '还没触发二心事件',
        body: '先与莉亚达到二心，在她在小屋时进入莉亚的小屋；首轮选前两项之一，次轮建议「办艺术展」或「开网站网售」。',
        links: [
          { key: 'vanilla:leah-wood-carving', step: 'visit', label: '打开二心 · 雕刻与梦想' }
        ]
      }
    };
    const cur = answers[activeRouteChoice] || answers.show;
    const btns = [
      ['show', '建议办展'],
      ['shop', '建议网售'],
      ['kiss', '选了索吻'],
      ['new', '还没看过']
    ].map(([k, label]) =>
      `<button type="button" data-route-pick="${k}" aria-pressed="${activeRouteChoice === k}">${label}</button>`
    ).join('');
    const linksHtml = cur.links.map(l =>
      `<a class="alternate" href="${esc(buildHash(l.key, l.step))}" data-jump-story="${esc(l.key)}" data-jump-step="${esc(l.step)}">${esc(l.label)} <i class="arrow" aria-hidden="true"></i></a>`
    ).join('');

    return `<section class="route-helper" id="route" tabindex="-1" aria-label="二心与八心分支速查">
      <div class="guide-title">
        ${iconSvg('wood')}
        <div class="guide-heading">
          <div class="guide-title-row">
            <h2>二心分支与八心路线速查</h2>
            <a class="to-profile" href="${esc(buildHash('', ''))}" data-to-profile="1" aria-keyshortcuts="Escape">‹ 莉亚简介</a>
          </div>
          <p class="guide-sub">办展与网售两条八心路线互斥 · 不会读取游戏存档</p>
        </div>
      </div>
      <div class="route-options" role="group" aria-label="二心时的选择">${btns}</div>
      <div class="route-answer">
        <h3>${esc(cur.title)}</h3>
        <p>${esc(cur.body)}</p>
        <div>${linksHtml}</div>
      </div>
    </section>`;
  }

  function renderStepCaptureBlock(story, step, isStepTargeted) {
    const { exact, otherProfiles } = stepCapturesFor(story, step.id, activeMods);
    if (exact.length > 0) {
      const m = exact[0];
      const v = (story.variants || []).find(x => x.id === m.variantId);
      const comboText = m.profile.map(p => `${DATA.modShort?.[p.mod] || p.mod} ${p.version}`).join(' ＋ ');
      const metaText = `剧情实拍 · ${comboText} · ${step.label}${v ? ` (${v.asset.split('/').pop()} / ${v.rawId})` : ''}`;
      const srcUrl = rootPrefix + m.src;
      const openAttr = isStepTargeted ? ' open' : '';
      const imgInner = isStepTargeted
        ? `<img decoding="async" src="${esc(srcUrl)}" alt="${esc(m.alt)}">`
        : `<span class="lazy-img-slot"></span>`;
      return `<details class="step-capture"${openAttr} data-step-capture="${esc(step.id)}" ` +
        `data-lazy-src="${esc(srcUrl)}" data-lazy-alt="${esc(m.alt)}" ` +
        `data-caption="${esc(m.caption)}" data-meta="${esc(metaText)}">` +
        `<summary><span class="badge-real">剧情实拍</span> ${isStepTargeted ? '已匹配本步实拍' : '查看本步实拍与说明'}（${esc(comboText)}）</summary>` +
        `<figure class="capture-box">` +
        `<button type="button" class="capture-zoom-btn" data-zoom-src="${esc(srcUrl)}" data-zoom-alt="${esc(m.alt)}" data-zoom-caption="${esc(m.caption)}" data-zoom-meta="${esc(metaText)}">` +
        `${imgInner}<span class="capture-zoom-hint">点击放大原图</span></button>` +
        `<figcaption><strong>${esc(m.caption)}</strong><br><span>${esc(metaText)}</span></figcaption>` +
        `</figure></details>`;
    }
    if (otherProfiles.length > 0) {
      const first = otherProfiles[0];
      const targetMods = first.profile.map(p => p.mod).join(',');
      const targetLabel = first.profile.map(p => `${DATA.modShort?.[p.mod] || p.mod} ${p.version}`).join(' ＋ ');
      return `<div class="step-capture-mismatch">` +
        `<span>此步另有「${esc(targetLabel)}」核实的剧情实拍，当前组合未借用显示。</span>` +
        `<button type="button" data-switch-capture-mods="${esc(targetMods)}" data-switch-story="${esc(story.key)}" data-switch-step="${esc(step.id)}">切至${esc(DATA.modShort?.[first.profile[0].mod] || '对应组合')}查看</button>` +
        `</div>`;
    }
    return '';
  }

  function renderGuideHtml(story, targetStep) {
    const iconName = story.cardKey || (story.mod === 'vanilla' ? 'star' : 'book');
    const basisLabel = story.basisNote ||
      (story.mod === 'vanilla' ? '原版 1.6.15 静态数据核对' : `${story.modShort} 静态数据候选`);

    // Co-starring characters (e.g. bachelorettes-group-10-heart preserves all 6 bachelorettes)
    let coStarsHtml = '';
    if ((story.coStars || []).length > 1) {
      const chips = story.coStars.map(c =>
        c.key === 'vanilla:Leah'
          ? `<a href="${esc(buildHash('', ''))}" data-to-profile="1">${esc(c.name)}（当前册）</a>`
          : `<a href="${esc(rootPrefix + c.album + '#mods=' + modsString())}">${esc(c.name)}</a>`
      ).join('');
      coStarsHtml = `<nav class="co-stars" aria-label="共同参演角色"><span>共同角色：</span>${chips}</nav>`;
    }

    let prereqHtml = '';
    if (story.prerequisiteNote) {
      const pn = story.prerequisiteNote;
      const targetKey = pn.targetEventId
        ? (pn.targetEventId.includes(':') ? pn.targetEventId : `vanilla:${pn.targetEventId}`)
        : '';
      const targetSec = pn.targetSection || pn.targetStepId || '';
      const linkPart = (targetKey && storyByKey.has(targetKey))
        ? `<a class="inline-link" href="${esc(buildHash(targetKey, targetSec))}" data-jump-story="${esc(targetKey)}" data-jump-step="${esc(targetSec)}">${esc(pn.label)} <i class="arrow" aria-hidden="true"></i></a> `
        : `<strong>${esc(pn.label)}</strong> `;
      const warnPart = pn.warning ? `<p>${esc(pn.warning)}</p>` : '';
      prereqHtml = `<aside class="prereq">${linkPart}${esc(pn.summary)}${warnPart}</aside>`;
    }

    const steps = story.steps || [];
    let jumpHtml = '';
    if (steps.length >= 2) {
      const links = steps.map(st =>
        `<a href="${esc(buildStepCopyHref(story, st.id))}" data-jump-story="${esc(story.key)}" data-jump-step="${esc(st.id)}">${esc(st.label)}</a>`
      ).join('');
      jumpHtml = `<nav class="jump" aria-label="步骤直达">${links}</nav>`;
    }

    let stepsSectionHtml = '';
    if (steps.length > 0) {
      const items = steps.map((st, idx) => {
        const isTargeted = Boolean(targetStep && st.id === targetStep);
        const cls = isTargeted ? ' class="target"' : '';
        const copyHref = buildStepCopyHref(story, st.id);
        const captureBlock = renderStepCaptureBlock(story, st, isTargeted);
        return `<li id="${esc(st.id)}" data-step="${esc(st.id)}"${cls} tabindex="-1">` +
          `<b>${idx + 1}</b>` +
          `<div class="step-head-main"><h4>${esc(st.label)}</h4>${st.when ? `<strong>${esc(st.when)}</strong>` : ''}</div>` +
          `<a class="step-link" href="${esc(copyHref)}" data-copy-step="${esc(st.id)}" title="定位并复制此步骤链接">#链接</a>` +
          `<p>${esc(st.action)}</p>` +
          `${captureBlock}` +
          `</li>`;
      }).join('');
      stepsSectionHtml = `<h3>怎样触发</h3><ol class="steps-list">${items}</ol>`;
    } else {
      // Non-migrated mod story fallback rendered cleanly from catalog.json fields
      const facts = [];
      if (story.when) facts.push(`<p>${esc(story.when)}</p>`);
      if (story.action) facts.push(`<p>${esc(story.action)}</p>`);
      const varItems = (story.variants || []).map((v, i) => {
        const vHead = [v.place || v.asset.split('/').pop(), v.rawId ? `事件 #${v.rawId}` : '', v.label].filter(Boolean).join(' · ');
        const vFacts = (v.facts || []).join('；');
        return `<li><b>${i + 1}</b><div class="step-head-main"><h4>${esc(vHead)}</h4></div><span></span><p>${esc(vFacts || v.asset)}</p></li>`;
      }).join('');
      stepsSectionHtml =
        `<h3>触发条件（${esc(story.modShort)}）</h3>` +
        `${facts.join('')}` +
        (varItems ? `<ol class="steps-list">${varItems}</ol>` : '');
    }

    let choicesHtml = '';
    if (story.choiceItems && story.choiceItems.length > 0) {
      const rows = story.choiceItems.map(ci => {
        const cls = ci.tone ? ` class="${esc(ci.tone)}"` : '';
        const tKey = ci.targetEventId
          ? (ci.targetEventId.includes(':') ? ci.targetEventId : `vanilla:${ci.targetEventId}`)
          : '';
        const tStory = tKey ? storyByKey.get(tKey) : null;
        const tStep = ci.targetStepId || '';
        const tLink = tStory
          ? ` <a class="inline-link" href="${esc(buildHash(tStory.key, tStep))}" data-jump-story="${esc(tStory.key)}" data-jump-step="${esc(tStep)}">${esc(tStory.shortTitle || tStory.title)} <i class="arrow" aria-hidden="true"></i></a>`
          : '';
        return `<div${cls}><dt>${esc(ci.label)}</dt><dd>${esc(ci.result)}${tLink}</dd></div>`;
      }).join('');
      choicesHtml =
        `<section id="choices" tabindex="-1">` +
        `<h3>${esc(story.choicesHeading || '选择与结果')}</h3>` +
        `<dl class="choices-list">${rows}</dl>` +
        `</section>`;
    } else if (story.choices && story.choices.length > 0) {
      const rows = story.choices.map(line => `<div><dd>${esc(line)}</dd></div>`).join('');
      choicesHtml =
        `<section id="choices" tabindex="-1"><h3>选择与影响</h3><dl class="choices-list">${rows}</dl></section>`;
    }

    let altHtml = '';
    if (story.alternateEventId) {
      const altKey = story.alternateEventId.includes(':')
        ? story.alternateEventId
        : `${story.mod}:${story.alternateEventId}`;
      const altStory = storyByKey.get(altKey);
      if (altStory && isStoryAvailable(altStory, activeMods)) {
        altHtml =
          `<a class="alternate" href="${esc(buildHash(altStory.key, ''))}" data-jump-story="${esc(altStory.key)}">` +
          `另一条路线 · ${esc(altStory.shortTitle || altStory.title)} <i class="arrow" aria-hidden="true"></i></a>`;
      }
    }

    const recapList = (story.recap && story.recap.length)
      ? story.recap
      : (story.summary ? [story.summary] : []);
    const recapHtml = recapList.length
      ? `<details class="recap"><summary>剧情回顾（含剧透）</summary><div class="recap-body">${recapList.map(p => `<p>${esc(p)}</p>`).join('')}</div></details>`
      : '';

    const historyNo = story.historyPhotoNo;
    const historyHtml = (Number.isSafeInteger(historyNo) && historyNo > 0)
      ? `<a class="history-ref" href="${esc(rootPrefix + 'media-index.html#photo-' + historyNo)}">历史参考照片（组合与版本未核实 · 含剧透，不作为当前组合实拍） ›</a>`
      : '';

    const artNoteHtml = !storyHasExactCapture(story, activeMods)
      ? `<p class="guide-art-note">图像说明：右页卡片配图为<strong>资料插画</strong>（非游戏实拍）；本篇在当前组合暂无已核实的剧情实拍截图。</p>`
      : '';

    const refs = [];
    const portalHref = `${rootPrefix}index.html#` + new URLSearchParams({
      mods: modsString(),
      t: 'stories',
      event: story.key,
      ...(targetStep ? { step: targetStep } : {}),
      album: 'vanilla:Leah'
    }).toString();
    refs.push(`<a href="${esc(portalHref)}">在组合图鉴核对原始事件键 ›</a>`);
    if (story.source) {
      refs.push(`<a href="${esc(story.source)}" target="_blank" rel="noopener noreferrer">参考资料 ↗</a>`);
    }
    const refsHtml = `<div class="guide-refs">${refs.join('')}</div>`;

    return `<section class="guide ${esc(iconName)}" data-guide-key="${esc(story.key)}" aria-label="${esc(story.shortTitle || story.title)}攻略">
      <div class="guide-title">
        ${iconSvg(iconName)}
        <div class="guide-heading">
          <div class="guide-title-row">
            <h2>${esc(story.shortTitle || story.title)}</h2>
            <a class="to-profile" href="${esc(buildHash('', ''))}" data-to-profile="1" aria-keyshortcuts="Escape">‹ 莉亚简介</a>
          </div>
          <p class="guide-sub">${stageBadgeHtml(story)}${story.place ? `<span>· ${esc(story.place)}</span>` : ''}<span class="basis-pill">${esc(basisLabel)}</span></p>
        </div>
      </div>
      <div class="paper" tabindex="0" role="region" aria-label="阅读攻略">
        ${coStarsHtml}${prereqHtml}${jumpHtml}
        ${stepsSectionHtml}
        ${choicesHtml}
        ${altHtml}
        ${historyHtml}
        ${artNoteHtml}
        ${recapHtml}
        ${refsHtml}
      </div>
    </section>`;
  }

  function applySeasonUi() {
    if (!leafEl) return;
    const scenery = leafEl.querySelector('.scenery');
    if (scenery) scenery.className = 'scenery ' + (SEASONS[currentSeason] || 'spring');
    leafEl.querySelectorAll('[data-season]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.season) === currentSeason));
    });
  }

  function updateComboUi() {
    const curStr = modsString(activeMods);
    all('.combo-pill[data-set-mods]').forEach(btn => {
      const targetStr = modsString(resolveProfile(btn.dataset.setMods.split(',')));
      btn.setAttribute('aria-pressed', String(targetStr === curStr));
    });
    const extraBadge = $('#combo-extra');
    if (extraBadge) {
      const isPreset = curStr === 'vanilla' || curStr === 'vanilla,sve';
      extraBadge.hidden = isPreset;
      if (!isPreset) {
        const names = Array.from(activeMods).map(k => DATA.modShort?.[k] || PACKS[k]?.name || k);
        extraBadge.textContent = names.length <= 3 ? names.join('＋') : `本体＋${activeMods.size - 1}项`;
      }
    }

    // Preserve active mods & portal return filters on top/bookmark navigation links (works on file:// & HTTP)
    const portalParams = new URLSearchParams();
    portalParams.set('mods', curStr);
    if (portalFilterState.pf || portalFilterState.pq || portalFilterState.pp) {
      portalParams.set('t', 'people');
      if (portalFilterState.pf && (activeMods.has(portalFilterState.pf) || portalFilterState.pf.startsWith('@'))) {
        portalParams.set('from', portalFilterState.pf);
      }
      if (portalFilterState.pq) portalParams.set('q', portalFilterState.pq);
      if (portalFilterState.pp) portalParams.set('p', portalFilterState.pp);
    }
    let portalReturnHash = '#' + portalParams.toString();
    try {
      const saved = JSON.parse(sessionStorage.getItem('sgw-portal-return') || 'null');
      if (!portalFilterState.pf && !portalFilterState.pq && saved && saved.mods === curStr &&
          typeof saved.hash === 'string' && saved.hash.startsWith('#')) {
        portalReturnHash = saved.hash;
      }
    } catch (_) {}

    all('[data-portal]').forEach(a => {
      a.href = `${rootPrefix}index.html${portalReturnHash}`;
    });
    all('[data-library]').forEach(a => {
      a.href = returnUrl('albums/index.html', `${rootPrefix}albums/index.html#mods=${encodeURIComponent(curStr)}`);
    });
    all('[data-characters]').forEach(a => {
      a.href = returnUrl('characters.html', `${rootPrefix}characters.html`);
    });

    // Update right-page collectible cards visibility & verified capture badges
    let visibleCount = 0;
    all('.tag[data-story]').forEach(card => {
      const st = storyByKey.get(card.dataset.story);
      const visible = st ? isStoryAvailable(st, activeMods) : false;
      card.hidden = !visible;
      if (visible) {
        visibleCount += 1;
        card.href = buildHash(st.key, '', activeMods, false);
        const chip = card.querySelector('.capture-chip');
        const hasCap = storyHasExactCapture(st, activeMods);
        if (chip) chip.hidden = !hasCap;
      }
    });
    if (tilesEl) {
      tilesEl.classList.toggle('multi-pack', visibleCount > 10);
    }
    if (totalEl) {
      totalEl.textContent = `收录 ${visibleCount} 篇`;
    }
  }

  function focusTargetInLeaf(stepId, keepCardFocus) {
    if (!leafEl) return;
    const paper = leafEl.querySelector('.paper');
    leafEl.querySelectorAll('.target').forEach(el => el.classList.remove('target'));
    if (stepId) {
      const target = Array.from(leafEl.querySelectorAll('[id]')).find(n => n.id === stepId);
      if (target) {
        if (target.tagName === 'LI') target.classList.add('target');
        if (!keepCardFocus) target.focus({ preventScroll: true });
        if (paper && paper.contains(target)) {
          const offset = target.getBoundingClientRect().top - paper.getBoundingClientRect().top + paper.scrollTop - 10;
          paper.scrollTop = Math.max(0, offset);
        }
        return;
      }
    }
    if (paper) paper.scrollTop = 0;
    if (!keepCardFocus) leafEl.focus({ preventScroll: true });
  }

  function syncView(nextStoryKey, nextStepId, opts = {}) {
    if (!leafEl) return;
    const nextMods = opts.mods ? resolveProfile(opts.mods) : activeMods;
    const modsChanged = modsString(nextMods) !== modsString(activeMods);
    activeMods = nextMods;

    const nextRoute = Boolean(opts.routeMode);
    let story = (!nextRoute && nextStoryKey) ? storyByKey.get(nextStoryKey) : null;
    if (story && !isStoryAvailable(story, activeMods)) {
      story = null;
      nextStepId = '';
    }

    const prevStoryKey = activeStoryKey;
    activeRouteMode = nextRoute;
    activeStoryKey = story ? story.key : '';
    activeStepId = story ? (nextStepId || '') : '';
    if (activeStoryKey) lastCardKey = activeStoryKey;

    updateComboUi();

    document.title = (story
      ? `${story.stage} · ${story.shortTitle || story.title} · 莉亚的相册`
      : (activeRouteMode ? '路线速查 · 莉亚的相册' : '莉亚的相册')) + ' · 星露谷画廊 Wiki';

    all('.tag[data-story]').forEach(card => {
      const isCurrent = Boolean(story && card.dataset.story === story.key);
      card.setAttribute('aria-expanded', String(isCurrent));
      if (isCurrent) card.setAttribute('aria-current', 'page');
      else card.removeAttribute('aria-current');
    });

    const mustRender = Boolean(opts.force) || modsChanged ||
      (activeRouteMode
        ? !leafEl.querySelector('#route:not(.static-route)')
        : (story
          ? (leafEl.querySelector('.guide')?.dataset.guideKey !== story.key || prevStoryKey !== story.key || Boolean(activeStepId))
          : !leafEl.querySelector('#profile')));

    if (mustRender) {
      if (activeRouteMode) {
        leafEl.innerHTML = renderRouteHelperHtml();
      } else if (story) {
        leafEl.innerHTML = renderGuideHtml(story, activeStepId);
      } else {
        leafEl.innerHTML = renderProfileHtml();
      }
    }

    if (!story && !activeRouteMode) {
      applySeasonUi();
    }

    if (opts.updateHistory) {
      const targetHash = buildHash(activeStoryKey, activeStepId, activeMods, activeRouteMode);
      if (location.hash !== targetHash) {
        try {
          history.pushState(
            { mods: modsString(activeMods), storyKey: activeStoryKey, stepId: activeStepId, routeMode: activeRouteMode },
            '',
            targetHash
          );
        } catch (_) {
          location.hash = targetHash;
        }
      }
    }

    if (story) {
      focusTargetInLeaf(activeStepId, Boolean(opts.keepCardFocus));
    } else if (opts.restoreCardKey) {
      const cardToFocus = all('.tag[data-story]').find(c => !c.hidden && c.dataset.story === opts.restoreCardKey);
      if (cardToFocus) cardToFocus.focus({ preventScroll: true });
    }

    if (modsChanged && resultsEl && !resultsEl.hidden) {
      runSearch();
    }
  }

  function mountLazyMediaInside(detailsEl) {
    if (!detailsEl || !detailsEl.open) return;
    if (detailsEl.matches('.step-capture')) {
      const btn = detailsEl.querySelector('.capture-zoom-btn');
      if (btn && !btn.querySelector('img')) {
        const img = document.createElement('img');
        img.decoding = 'async';
        img.src = detailsEl.dataset.lazySrc || '';
        img.alt = detailsEl.dataset.lazyAlt || '';
        const slot = btn.querySelector('.lazy-img-slot');
        if (slot) slot.replaceWith(img);
        else btn.prepend(img);
      }
    } else if (detailsEl.matches('.role-shots-fold')) {
      detailsEl.querySelectorAll('.role-shot-item').forEach(item => {
        if (!item.querySelector('img')) {
          const img = document.createElement('img');
          img.decoding = 'async';
          img.loading = 'lazy';
          img.src = item.dataset.lazySrc || '';
          img.alt = item.dataset.lazyAlt || '';
          const slot = item.querySelector('.role-shot-slot');
          if (slot) slot.replaceWith(img);
          else item.prepend(img);
        }
      });
    }
  }

  function openLightbox(src, alt, caption, meta, triggerEl) {
    if (!lightboxEl || !src) return;
    lastLightboxTrigger = triggerEl || document.activeElement;
    const titleNode = $('#lightbox-title');
    const stageNode = $('#lightbox-stage');
    const capNode = $('#lightbox-caption');
    const rawLink = $('#lightbox-raw');
    if (titleNode) titleNode.textContent = meta || '实拍原图';
    if (stageNode) {
      stageNode.innerHTML = `<img decoding="async" src="${esc(src)}" alt="${esc(alt)}">`;
    }
    if (capNode) capNode.textContent = caption || alt || '';
    if (rawLink) rawLink.href = src;
    if (typeof lightboxEl.showModal === 'function') {
      if (!lightboxEl.open) lightboxEl.showModal();
    } else {
      lightboxEl.setAttribute('open', '');
    }
    lightboxEl.querySelector('.lightbox-close')?.focus({ preventScroll: true });
  }

  function closeLightbox() {
    if (!lightboxEl || !lightboxEl.open) return false;
    if (typeof lightboxEl.close === 'function') lightboxEl.close();
    else lightboxEl.removeAttribute('open');
    const stageNode = $('#lightbox-stage');
    if (stageNode) stageNode.innerHTML = '';
    if (lastLightboxTrigger && lastLightboxTrigger.isConnected) {
      lastLightboxTrigger.focus({ preventScroll: true });
    }
    lastLightboxTrigger = null;
    return true;
  }

  function hitHref(hit) {
    const mods = modsString(activeMods);
    if ((hit.type === 'event' || hit.type === 'step') && storyByKey.has(hit.eventKey)) {
      return buildHash(hit.eventKey, hit.stepId || '', activeMods, false);
    }
    if (hit.type === 'character') {
      if (hit.canonicalKey === 'vanilla:Leah') {
        return buildHash('', '', activeMods, false);
      }
      return `${rootPrefix}${hit.album}#mods=${encodeURIComponent(mods)}`;
    }
    if (hit.type === 'mod') {
      return `${rootPrefix}index.html#` + new URLSearchParams({ mods, t: 'mods', mod: hit.key }).toString();
    }
    const params = new URLSearchParams({ mods, t: 'stories', event: hit.eventKey });
    if (hit.stepId) params.set('step', hit.stepId);
    return `${rootPrefix}index.html#${params.toString()}`;
  }

  function runSearch() {
    if (!inputEl || !resultsEl || !searchEngine) return;
    const raw = inputEl.value.trim();
    if (!raw) {
      const examples = ['莉亚网店', '艺术展邀请', '艺术展赴约', '莉亚求婚', '莉亚结婚当天'];
      resultsEl.innerHTML =
        `<div class="suggest">试试搜索（当前组合：${esc(Array.from(activeMods).map(k => DATA.modShort?.[k] || k).join('＋'))}）</div>` +
        `<div class="suggest-list">` +
        examples.map(t => `<button type="button" data-search-example="${esc(t)}">${esc(t)}</button>`).join('') +
        `</div>`;
      if (hitCountEl) hitCountEl.textContent = '';
      resultsEl.hidden = false;
      return;
    }

    const res = searchEngine.query(raw, {
      activeMods,
      focusCharacterKey: 'vanilla:Leah',
      limit: 16
    });

    if (hitCountEl) hitCountEl.textContent = `找到 ${res.hits.length} 项`;

    if (res.hits.length > 0) {
      resultsEl.innerHTML = res.hits.map(hit => {
        const href = hitHref(hit);
        const kindText = hit.type === 'step' ? '步骤' : hit.type === 'character' ? '角色' : hit.type === 'mod' ? '模组' : '剧情';
        const inBook = ((hit.type === 'event' || hit.type === 'step') && storyByKey.has(hit.eventKey)) ||
          (hit.type === 'character' && hit.canonicalKey === 'vanilla:Leah');
        return `<a class="search-hit" href="${esc(href)}" ` +
          `data-hit-type="${esc(hit.type)}" ` +
          `data-hit-event="${esc(hit.eventKey || '')}" ` +
          `data-hit-step="${esc(hit.stepId || '')}" ` +
          `data-hit-inbook="${inBook ? '1' : '0'}">` +
          `<span class="hit-kind kind-${esc(hit.type)}">${esc(kindText)}</span>` +
          `<span class="hit-main"><strong>${esc(hit.title)}</strong><small>${esc(hit.subtitle)}</small></span>` +
          `<i class="arrow" aria-hidden="true"></i></a>`;
      }).join('');
    } else {
      resultsEl.innerHTML =
        `<div class="empty-state"><p role="status">当前组合下没有匹配的结果。</p>` +
        `<button type="button" class="clear-search" data-clear-search="1">清除搜索</button>` +
        `<button type="button" data-search-example="莉亚艺术展">试试：莉亚艺术展</button>` +
        `<button type="button" data-search-example="莉亚网店">试试：莉亚网店</button></div>`;
    }
    resultsEl.hidden = false;
  }

  // --- Single-registration delegated event listeners ---

  if (inputEl && resultsEl) {
    on(inputEl, 'compositionstart', () => { isImeComposing = true; });
    on(inputEl, 'compositionend', () => {
      isImeComposing = false;
      runSearch();
    });
    on(inputEl, 'input', e => {
      if (isImeComposing || e.isComposing) return;
      runSearch();
    });
    on(inputEl, 'focus', () => {
      if (suppressFocusSearch) return;
      runSearch();
    });
    on(inputEl, 'click', () => {
      if (!isImeComposing) runSearch();
    });
    on(resultsEl, 'click', e => {
      const clearBtn = e.target.closest('[data-clear-search]');
      if (clearBtn) {
        inputEl.value = '';
        inputEl.focus();
        runSearch();
        return;
      }
      const exBtn = e.target.closest('[data-search-example]');
      if (exBtn) {
        inputEl.value = exBtn.dataset.searchExample || '';
        inputEl.focus();
        runSearch();
        return;
      }
      const hitLink = e.target.closest('a.search-hit');
      if (!hitLink) return;
      resultsEl.hidden = true;
      if (hitLink.dataset.hitInbook === '1') {
        e.preventDefault();
        inputEl.value = '';
        if (hitLink.dataset.hitType === 'character') {
          syncView('', '', { updateHistory: true });
        } else {
          syncView(hitLink.dataset.hitEvent, hitLink.dataset.hitStep || '', { updateHistory: true });
        }
      }
    });
  }

  // Delegated clicks inside header & book
  on(document, 'click', e => {
    // Dismiss search dropdown on outside click
    if (resultsEl && !resultsEl.hidden && !e.target.closest('.search')) {
      resultsEl.hidden = true;
    }

    const comboBtn = e.target.closest('[data-set-mods]');
    if (comboBtn) {
      e.preventDefault();
      const targetMods = comboBtn.dataset.setMods.split(',');
      syncView(activeStoryKey, activeStepId, {
        mods: targetMods,
        routeMode: activeRouteMode,
        updateHistory: true,
        force: true
      });
      return;
    }

    const seasonBtn = e.target.closest('[data-season]');
    if (seasonBtn) {
      currentSeason = Number(seasonBtn.dataset.season) || 0;
      try {
        sessionStorage.setItem('sgw-scenery', SEASONS[currentSeason]);
        sessionStorage.setItem('sgw-season', String(currentSeason));
      } catch (_) {}
      applySeasonUi();
      return;
    }

    const toProfile = e.target.closest('[data-to-profile]');
    if (toProfile) {
      e.preventDefault();
      const restore = activeStoryKey || lastCardKey;
      syncView('', '', { updateHistory: true, restoreCardKey: restore });
      return;
    }

    const openRoute = e.target.closest('[data-open-route]');
    if (openRoute) {
      e.preventDefault();
      syncView('', '', { routeMode: true, updateHistory: true, force: true });
      return;
    }

    const routePick = e.target.closest('[data-route-pick]');
    if (routePick) {
      activeRouteChoice = routePick.dataset.routePick || 'show';
      syncView('', '', { routeMode: true, updateHistory: false, force: true });
      return;
    }

    const card = e.target.closest('.tag[data-story]');
    if (card) {
      e.preventDefault();
      const key = card.dataset.story;
      if (card.getAttribute('aria-current') === 'page') {
        syncView('', '', { updateHistory: true, keepCardFocus: true, restoreCardKey: key });
      } else {
        syncView(key, '', { updateHistory: true, keepCardFocus: true });
      }
      return;
    }

    const jump = e.target.closest('[data-jump-story]');
    if (jump) {
      e.preventDefault();
      syncView(jump.dataset.jumpStory, jump.dataset.jumpStep || '', { updateHistory: true, force: true });
      return;
    }

    const switchCapBtn = e.target.closest('[data-switch-capture-mods]');
    if (switchCapBtn) {
      e.preventDefault();
      const mods = switchCapBtn.dataset.switchCaptureMods.split(',');
      syncView(switchCapBtn.dataset.switchStory, switchCapBtn.dataset.switchStep || '', {
        mods,
        updateHistory: true,
        force: true
      });
      return;
    }

    const copyStepLink = e.target.closest('[data-copy-step]');
    if (copyStepLink) {
      e.preventDefault();
      const stepId = copyStepLink.dataset.copyStep;
      if (activeStoryKey) {
        syncView(activeStoryKey, stepId, { updateHistory: true, keepCardFocus: true });
      }
      const fullUrl = new URL(copyStepLink.getAttribute('href'), location.href).href;
      // syncView replaces the previous guide and its links.
      const live = leafEl.querySelector('[data-copy-step="'+CSS.escape(stepId)+'"]');
      async function copy() {
        try {
          await navigator.clipboard.writeText(fullUrl);
          if (!live.isConnected) return;
          live.textContent = '已复制';
          setTimeout(() => { live.textContent = '#链接'; }, 1600);
        } catch {
          if (!live.isConnected) return;
          live.textContent = '手动复制';
          const field = document.createElement('input');
          field.className = 'copy-fallback';
          field.readOnly = true;
          field.value = fullUrl;
          field.setAttribute('aria-label','请手动复制步骤链接');
          live.after(field);
          field.select();
        }
      }
      if (live) copy();
      return;
    }

    const zoomBtn = e.target.closest('[data-zoom-src]');
    if (zoomBtn) {
      e.preventDefault();
      openLightbox(
        zoomBtn.dataset.zoomSrc,
        zoomBtn.dataset.zoomAlt,
        zoomBtn.dataset.zoomCaption,
        zoomBtn.dataset.zoomMeta,
        zoomBtn
      );
      return;
    }

    const rolePhotoBtn = e.target.closest('.role-shot-item');
    if (rolePhotoBtn) {
      e.preventDefault();
      openLightbox(
        rolePhotoBtn.dataset.lazySrc,
        rolePhotoBtn.dataset.lazyAlt,
        rolePhotoBtn.dataset.caption,
        `${rolePhotoBtn.dataset.kindLabel} · 摄于 ${rolePhotoBtn.dataset.sourceLabel}`,
        rolePhotoBtn
      );
      return;
    }

    if (lightboxEl && lightboxEl.open) {
      if (e.target.closest('.lightbox-close') || e.target === lightboxEl) {
        e.preventDefault();
        closeLightbox();
      }
    }
  });

  // Capture-phase toggle handler on #leaf for lazy capture/photo mounting & recap auto-scroll
  if (leafEl) {
    on(leafEl, 'toggle', e => {
      const det = e.target;
      if (!(det instanceof HTMLDetailsElement)) return;
      if (det.matches('.step-capture, .role-shots-fold')) {
        mountLazyMediaInside(det);
      } else if (det.matches('details.recap') && det.open) {
        const paper = leafEl.querySelector('.paper');
        if (paper) {
          const extra = det.getBoundingClientRect().bottom - paper.getBoundingClientRect().bottom;
          if (extra > 0) paper.scrollTop += extra + 12;
        }
      }
    }, true);
  }

  on(document, 'focusin', e => {
    if (resultsEl && !resultsEl.hidden && !e.target.closest('.search')) {
      resultsEl.hidden = true;
    }
  });

  // Unified keyboard navigation & strict two-stage Escape priority
  on(document, 'keydown', e => {
    if (isImeComposing || e.isComposing) return;

    if (e.key === 'Escape') {
      // Stage 0: Lightbox modal open -> close lightbox only
      if (lightboxEl && lightboxEl.open) {
        e.preventDefault();
        closeLightbox();
        return;
      }
      // Stage 1: Search results open -> close dropdown and return focus to search input
      if (resultsEl && !resultsEl.hidden) {
        e.preventDefault();
        resultsEl.hidden = true;
        if (inputEl) {
          suppressFocusSearch = true;
          inputEl.focus({ preventScroll: true });
          suppressFocusSearch = false;
        }
        return;
      }
      // Stage 2: Guide or route helper open -> return to Leah's profile & restore card focus
      if (activeStoryKey || activeRouteMode) {
        e.preventDefault();
        const restore = activeStoryKey || lastCardKey;
        syncView('', '', { updateHistory: true, restoreCardKey: restore });
        return;
      }
      // Stage 3: On profile with text in search input -> clear search input
      if (inputEl && document.activeElement === inputEl && inputEl.value) {
        e.preventDefault();
        inputEl.value = '';
      }
      return;
    }

    if (e.ctrlKey || e.altKey || e.metaKey) return;

    // '/' shortcut focuses search input
    if (e.key === '/' && e.target !== inputEl && !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
      if (inputEl) {
        e.preventDefault();
        inputEl.focus({ preventScroll: true });
      }
      return;
    }

    // Search dropdown ArrowUp / ArrowDown / Enter navigation
    if (resultsEl && !resultsEl.hidden && e.target.closest('.search')) {
      if (e.target === inputEl && e.key === 'Enter') {
        const firstHit = resultsEl.querySelector('a.search-hit');
        if (firstHit) {
          e.preventDefault();
          firstHit.click();
        }
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [inputEl, ...resultsEl.querySelectorAll('a.search-hit, button')].filter(Boolean);
        if (items.length > 1) {
          e.preventDefault();
          const idx = Math.max(0, items.indexOf(e.target));
          const next = (idx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
          items[next].focus();
        }
        return;
      }
    }

    // Geometry-aware 2D arrow navigation across visible right-page collectible cards
    const focusedCard = e.target.closest?.('.tag[data-story]');
    if (focusedCard && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      const visibleCards = all('.tag[data-story]').filter(c => !c.hidden);
      const rect = focusedCard.getBoundingClientRect();
      const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
      const dir = (e.key === 'ArrowUp' || e.key === 'ArrowLeft') ? -1 : 1;
      let best = null;
      let bestDist = Infinity;
      for (const cand of visibleCards) {
        if (cand === focusedCard) continue;
        const r = cand.getBoundingClientRect();
        const dx = (r.left + r.width / 2) - (rect.left + rect.width / 2);
        const dy = (r.top + r.height / 2) - (rect.top + rect.height / 2);
        const forward = (vertical ? dy : dx) * dir;
        const perp = Math.abs(vertical ? dx : dy);
        const score = forward + perp * 2.8;
        if (forward > 6 && score < bestDist) {
          bestDist = score;
          best = cand;
        }
      }
      if (best) {
        best.focus({ preventScroll: true });
      }
    }
  });

  function handleHistoryNavigation() {
    const st = parseLocationState();
    const onCard = Boolean(document.activeElement?.closest?.('.tag[data-story]'));
    syncView(st.storyKey, st.stepId, {
      mods: Array.from(st.mods),
      routeMode: st.routeMode,
      updateHistory: false,
      keepCardFocus: onCard,
      force: true
    });
  }

  if (lightboxEl) {
    on(lightboxEl, 'cancel', e => {
      e.preventDefault();
      closeLightbox();
    });
  }

  on(window, 'popstate', handleHistoryNavigation);
  on(window, 'hashchange', handleHistoryNavigation);

  // Initial hydrate from current URL / path / hash
  const init = parseLocationState();
  syncView(init.storyKey, init.stepId, {
    mods: Array.from(init.mods),
    routeMode: init.routeMode,
    updateHistory: false,
    force: true
  });
  rootEl.dataset.ready = '1';
})();
