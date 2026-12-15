/* Shared search query processor & index matcher for Albums and Composable Portal.
 * Supports Chinese IME composition, no-space compounds (e.g. 莉亚网店, 网店莉亚,
 * 莉亚艺术展邀请, 艺术展赴约, 莉亚求婚, 莉亚结婚当天), whitespace tokens, aliases,
 * step deep-links, raw event IDs, locations, mods, and active combination isolation.
 */
(function () {
  'use strict';

  const CN_HEARTS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三', '十四'];
  const HEART_TOKEN_RE = /(1[0-4]|[0-9]|十四|十三|十二|十一|十|[零一二三四五六七八九])\s*(?:颗)?(?:心|♥|hearts?)(?:\s*事件)?/gi;

  function toHeartNum(raw) {
    if (/^\d+$/.test(raw)) return Number(raw);
    const idx = CN_HEARTS.indexOf(raw);
    return idx >= 0 ? idx : -1;
  }

  function normalizeText(value) {
    return String(value == null ? '' : value)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/第\s*1\s*年/g, '第一年')
      .replace(/第\s*2\s*年/g, '第二年')
      .replace(HEART_TOKEN_RE, (full, numPart) => {
        const n = toHeartNum(numPart);
        return n >= 0 ? ` ${n}心 ` : full;
      })
      .replace(/[·•｜|/、，,。！？?!：:；;（）()【】\[\]「」『』"'`~]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function flatText(value) {
    return normalizeText(value).replace(/\s+/g, '');
  }

  function hasHeartToken(haystackNorm, heartTok) {
    const escaped = heartTok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^0-9])${escaped}(?:$|[^0-9\\u4e00-\\u9fff]|[\\u4e00-\\u9fff])`).test(haystackNorm);
  }

  function createEngine(rawIndex) {
    if (!rawIndex) return null;

    const modsMap = new Map();
    for (const m of rawIndex.mods || []) {
      const corpus = normalizeText([
        m.id, m.name, m.short, m.title, m.kindLabel,
        ...(m.aliases || []), ...(m.uniqueIds || []), m.nexus
      ].join(' '));
      modsMap.set(m.id, { ...m, corpus, flat: corpus.replace(/\s+/g, '') });
    }

    const charsMap = new Map();
    const canonicalBuckets = new Map();
    for (const c of rawIndex.characters || []) {
      const m = modsMap.get(c.mod);
      const ownNames = [c.name, c.english, ...(c.aliases || [])].filter(Boolean);
      const ownFlat = ownNames.map(flatText).filter(Boolean);
      const corpus = normalizeText([
        c.id, c.name, c.english, ...(c.aliases || []),
        c.home, c.birthday, c.section, ...(c.lovedGifts || []),
        m ? m.name : '', m ? m.short : ''
      ].join(' '));
      const enriched = {
        ...c,
        ownFlat,
        corpus,
        flat: corpus.replace(/\s+/g, '')
      };
      charsMap.set(c.key, enriched);
      if (!canonicalBuckets.has(c.canonicalKey)) canonicalBuckets.set(c.canonicalKey, []);
      canonicalBuckets.get(c.canonicalKey).push(enriched);
    }

    // Build alias -> canonical character keys lookup for compound splitting
    const aliasToCanonMap = new Map();
    for (const c of charsMap.values()) {
      if (c.isRoute) continue;
      for (const rawAlias of [c.name, c.english, ...(c.aliases || [])]) {
        const f = flatText(rawAlias);
        if (!f) continue;
        if (!aliasToCanonMap.has(f)) aliasToCanonMap.set(f, new Set());
        aliasToCanonMap.get(f).add(c.canonicalKey);
      }
    }
    const sortedCharAliases = Array.from(aliasToCanonMap.entries())
      .map(([alias, set]) => ({
        alias,
        canonKeys: Array.from(set),
        isAscii: /^[a-z0-9]+$/.test(alias)
      }))
      .sort((a, b) => b.alias.length - a.alias.length);

    const stepsByEvent = new Map();
    for (const st of rawIndex.steps || []) {
      const exactTerms = [st.label, ...(st.aliases || [])].map(flatText).filter(Boolean);
      const ownCorpus = flatText([
        st.label, st.when, ...(st.aliases || []),
        ...(st.rawIds || []), ...(st.places || [])
      ].join(' '));
      const enrichedStep = { ...st, exactTerms, ownCorpus };
      if (!stepsByEvent.has(st.eventKey)) stepsByEvent.set(st.eventKey, []);
      stepsByEvent.get(st.eventKey).push(enrichedStep);
    }

    const eventsList = [];
    const eventsMap = new Map();
    for (const e of rawIndex.events || []) {
      const steps = stepsByEvent.get(e.key) || [];
      const m = modsMap.get(e.mod);
      const stageNorm = normalizeText([e.stage, e.title].join(' '));
      const heartMatches = stageNorm.match(/\d+心/g) || [];
      const isWedding = e.stage === '婚礼' || /婚礼|结婚/.test(e.title);
      const fallbackHearts = heartMatches.length
        ? heartMatches
        : (isWedding
          ? []
          : (normalizeText((e.facts || []).filter(t => /好感|心数/.test(t)).join(' ')).match(/\d+心/g) ||
             normalizeText(e.when || '').match(/\d+心/g) || []));
      const heartSet = new Set(fallbackHearts);

      const coreFlat = flatText([
        e.title, e.shortTitle, e.enTitle, e.stage,
        ...(e.aliases || []),
        isWedding ? '婚礼 结婚' : ''
      ].join(' '));

      const structFlat = flatText([
        e.id, e.place, e.kindLabel,
        ...(e.rawIds || []), ...(e.assets || []),
        ...(e.places || []), ...(e.tags || []),
        ...(e.facts || []),
        m ? m.name : '', m ? m.short : '', m ? (m.aliases || []).join(' ') : ''
      ].join(' '));

      const stepsFlat = steps.map(s => s.ownCorpus).join('');
      const secondaryFlat = flatText(e.when || '');

      const peopleNamesFlat = (e.people || [])
        .map(pk => charsMap.get(pk))
        .filter(Boolean)
        .map(c => c.ownFlat.join(' '))
        .join('');

      const enrichedEvent = {
        ...e,
        steps,
        heartSet,
        isWedding,
        coreFlat,
        primaryFlat: coreFlat + structFlat + stepsFlat,
        allTextFlat: coreFlat + structFlat + stepsFlat + secondaryFlat + peopleNamesFlat
      };
      eventsList.push(enrichedEvent);
      eventsMap.set(e.key, enrichedEvent);
    }

    function isActiveMod(modId, activeMods) {
      return !activeMods || activeMods.has(modId);
    }

    function isActiveEvent(ev, activeMods) {
      if (!isActiveMod(ev.mod, activeMods)) return false;
      return (ev.requires || []).every(req => isActiveMod(req, activeMods));
    }

    function activeCanonSet(activeMods) {
      const out = new Set();
      for (const c of charsMap.values()) {
        if (isActiveMod(c.mod, activeMods)) out.add(c.canonicalKey);
      }
      return out;
    }

    function parseQuery(rawQuery, activeMods) {
      const norm = normalizeText(rawQuery);
      if (!norm) {
        return { empty: true, rawTokens: [], hearts: [], charConstraints: [], keywords: [], flatWhole: '' };
      }
      const permittedCanons = activeCanonSet(activeMods);
      const activeAliases = sortedCharAliases
        .map(item => ({
          ...item,
          activeCanons: item.canonKeys.filter(k => permittedCanons.has(k))
        }))
        .filter(item => item.activeCanons.length > 0);

      const rawTokens = norm.split(/\s+/).filter(Boolean);
      const hearts = [];
      const charConstraints = [];
      const keywords = [];

      for (const tok of rawTokens) {
        if (/^\d+心$/.test(tok)) {
          if (!hearts.includes(tok)) hearts.push(tok);
          continue;
        }
        const f = tok.replace(/\s+/g, '');
        if (!f || f === '事件' || f === '心事件' || f === '剧情') continue;

        const exactChar = activeAliases.find(a => a.alias === f);
        if (exactChar) {
          charConstraints.push({ canonKeys: exactChar.activeCanons, alias: exactChar.alias });
          continue;
        }

        // Prefix compound split (e.g. 莉亚网店, 莉亚艺术展邀请, 莉亚的艺术展, leah网店)
        let splitDone = false;
        for (const cand of activeAliases) {
          if (cand.alias.length < 2 || f.length <= cand.alias.length) continue;
          if (f.startsWith(cand.alias)) {
            let rest = f.slice(cand.alias.length);
            if (cand.isAscii && /^[a-z0-9]/.test(rest)) continue;
            if (rest.startsWith('的') && rest.length > 1) rest = rest.slice(1);
            charConstraints.push({ canonKeys: cand.activeCanons, alias: cand.alias });
            if (/^\d+心$/.test(rest)) {
              if (!hearts.includes(rest)) hearts.push(rest);
            } else if (rest && rest !== '事件' && rest !== '心事件' && rest !== '剧情') {
              keywords.push(rest);
            }
            splitDone = true;
            break;
          }
        }
        if (splitDone) continue;

        // Suffix compound split (e.g. 网店莉亚, 艺术展莉亚)
        for (const cand of activeAliases) {
          if (cand.alias.length < 2 || f.length <= cand.alias.length) continue;
          if (f.endsWith(cand.alias)) {
            let head = f.slice(0, f.length - cand.alias.length);
            if (cand.isAscii && /[a-z0-9]$/.test(head)) continue;
            if (head.endsWith('的') && head.length > 1) head = head.slice(0, -1);
            charConstraints.push({ canonKeys: cand.activeCanons, alias: cand.alias });
            if (/^\d+心$/.test(head)) {
              if (!hearts.includes(head)) hearts.push(head);
            } else if (head && head !== '事件' && head !== '心事件' && head !== '剧情') {
              keywords.push(head);
            }
            splitDone = true;
            break;
          }
        }
        if (!splitDone) {
          keywords.push(f);
        }
      }

      return {
        empty: false,
        rawTokens,
        hearts,
        charConstraints,
        keywords,
        flatWhole: flatText(rawQuery)
      };
    }

    function matchCompoundStep(kw, coreFlat, stepOwn) {
      if (kw.length < 3) return false;
      for (let cut = 1; cut <= kw.length - 2; cut++) {
        const left = kw.slice(0, cut);
        const right = kw.slice(cut);
        if (left.length >= 2 && right.length >= 2) {
          if ((coreFlat.includes(left) && stepOwn.includes(right)) ||
              (stepOwn.includes(left) && coreFlat.includes(right))) {
            return true;
          }
        }
      }
      return false;
    }

    function evaluateEvent(ev, parsed, focusCharacterKey) {
      // 1. Strict heart stage check (4心 never matches 14心)
      for (const h of parsed.hearts) {
        if (!ev.heartSet.has(h)) return null;
      }

      // 2. Character constraints: satisfied by cast membership OR explicit mention in event text
      for (const cc of parsed.charConstraints) {
        const inCast = cc.canonKeys.some(ck => ev.canonicalPeople.includes(ck));
        const inText = ev.allTextFlat.includes(cc.alias);
        if (!inCast && !inText) return null;
      }

      // 3. Keyword & Step matching
      const kws = parsed.keywords;
      let matchedStep = null;
      let stepRank = 0;

      if (ev.steps.length > 0) {
        const allJudgeTerms = [
          ...kws,
          ...parsed.charConstraints
            .filter(cc => !cc.canonKeys.some(ck => ev.canonicalPeople.includes(ck)))
            .map(cc => cc.alias)
        ];
        if (allJudgeTerms.length > 0) {
          let bestStep = null;
          let bestScore = 0;
          for (const st of ev.steps) {
            let score = 0;
            let hitOwn = false;
            for (const kw of allJudgeTerms) {
              if (st.exactTerms.includes(kw)) {
                score += 100;
                hitOwn = true;
              } else if (matchCompoundStep(kw, ev.coreFlat, st.ownCorpus)) {
                score += 92;
                hitOwn = true;
              } else if (st.ownCorpus.includes(kw) && !ev.coreFlat.includes(kw)) {
                score += 75;
                hitOwn = true;
              }
            }
            const combined = ev.allTextFlat + st.ownCorpus;
            const allSatisfied = kws.every(
              kw => combined.includes(kw) || matchCompoundStep(kw, ev.coreFlat, st.ownCorpus)
            );
            if (hitOwn && allSatisfied && score > bestScore) {
              bestScore = score;
              bestStep = st;
            }
          }
          if (bestStep) {
            matchedStep = bestStep;
            stepRank = bestScore;
          }
        }
      }

      const matchesPrimary = kws.every(kw => ev.primaryFlat.includes(kw));
      const matchesAll = matchesPrimary || kws.every(kw => ev.allTextFlat.includes(kw));
      if (!matchesAll && !matchedStep) return null;

      let rank = 50;
      if (matchedStep && stepRank >= 90) rank = 115 + Math.min(20, stepRank - 90);
      else if (matchedStep) rank = 102;
      else if (kws.length > 0 && kws.every(kw => ev.coreFlat.includes(kw))) {
        const exactTitle = kws.some(kw => kw === flatText(ev.shortTitle) || (ev.aliases || []).map(flatText).includes(kw));
        rank = exactTitle ? 98 : 88;
      } else if (matchesPrimary) {
        const exactRaw = kws.some(kw => /^\d+$/.test(kw) && (ev.rawIds || []).includes(kw));
        rank = exactRaw ? 89 : 74;
      } else {
        rank = 45;
      }

      if (ev.mod === 'vanilla') rank += 2;
      if (focusCharacterKey && ev.canonicalPeople.includes(focusCharacterKey)) {
        rank += 12;
        if (ev.mod === 'vanilla') rank += 2;
      }
      return { event: ev, step: matchedStep, rank };
    }

    function query(rawQuery, options = {}) {
      const activeMods = options.activeMods || null;
      const fromFilter = options.fromFilter || '';
      const focusCharacterKey = options.focusCharacterKey || '';
      const limit = options.limit || 24;

      const inSource = modId => {
        if (!fromFilter) return true;
        if (fromFilter.startsWith('@')) {
          return '@' + (modsMap.get(modId)?.kind || '') === fromFilter;
        }
        return modId === fromFilter;
      };

      const parsed = parseQuery(rawQuery, activeMods);
      if (parsed.empty) {
        return {
          empty: true,
          hits: [],
          eventKeys: new Set(),
          stepByEvent: new Map(),
          canonicalCharKeys: new Set(),
          modKeys: new Set()
        };
      }

      const hits = [];
      const eventKeys = new Set();
      const stepByEvent = new Map();
      const canonicalCharKeys = new Set();
      const modKeys = new Set();

      // 1. Characters (only when no heart stage requested)
      if (parsed.hearts.length === 0) {
        const terms = parsed.rawTokens.map(t => t.replace(/\s+/g, '')).filter(Boolean);
        for (const [canonKey, group] of canonicalBuckets.entries()) {
          const activeProfiles = group.filter(c => isActiveMod(c.mod, activeMods) && inSource(c.mod));
          if (!activeProfiles.length) continue;
          const combinedFlat = activeProfiles
            .map(c => c.flat + (modsMap.get(c.mod)?.flat || ''))
            .join(' ');
          if (terms.every(t => combinedFlat.includes(t))) {
            canonicalCharKeys.add(canonKey);
            const primary = activeProfiles.find(c => c.mod === 'vanilla') || activeProfiles[0];
            const exactName = activeProfiles.some(c => c.ownFlat.includes(parsed.flatWhole));
            let rank = exactName ? 120 : (parsed.keywords.length === 0 && parsed.charConstraints.length > 0 ? 110 : 62);
            if (focusCharacterKey && canonKey === focusCharacterKey && parsed.keywords.length > 0) {
              rank = 40;
            }
            hits.push({
              type: 'character',
              key: primary.key,
              canonicalKey: canonKey,
              mod: primary.mod,
              title: primary.name,
              subtitle: primary.isRoute ? '专题路线册' : `${modsMap.get(primary.mod)?.short || primary.mod} · 角色相册`,
              album: primary.album,
              rank
            });
          }
        }
      }

      // 2. Events & Steps
      const eventResults = [];
      for (const ev of eventsList) {
        if (!isActiveEvent(ev, activeMods) || !inSource(ev.mod)) continue;
        const res = evaluateEvent(ev, parsed, focusCharacterKey);
        if (!res) continue;
        eventResults.push(res);
      }

      // If query has a single compound/step keyword that produced exact step hits (rank >= 115),
      // filter out weak accidental text matches so step queries like 艺术展邀请 stay laser-focused.
      const hasHighStepHit = parsed.keywords.length === 1 && eventResults.some(r => r.step && r.rank >= 115);
      for (const res of eventResults) {
        if (hasHighStepHit && !res.step && res.rank < 85) continue;
        const ev = res.event;
        const st = res.step;
        eventKeys.add(ev.key);
        if (st) stepByEvent.set(ev.key, st);
        const modShort = modsMap.get(ev.mod)?.short || ev.mod;
        hits.push({
          type: st ? 'step' : 'event',
          key: st ? st.key : ev.key,
          eventKey: ev.key,
          stepId: st ? st.stepId : '',
          stepLabel: st ? st.label : '',
          mod: ev.mod,
          cardKey: ev.cardKey || '',
          title: ev.mod === 'vanilla' && ev.shortTitle && ev.canonicalPeople.includes('vanilla:Leah')
            ? ev.shortTitle
            : ev.title,
          fullTitle: ev.title,
          stage: ev.stage,
          subtitle: st
            ? `${ev.stage} · ${st.label}`
            : `${modShort} · ${ev.stage}`,
          url: ev.url || '',
          rank: res.rank
        });
      }

      // 3. Mods
      if (parsed.hearts.length === 0) {
        const terms = parsed.rawTokens.map(t => t.replace(/\s+/g, '')).filter(Boolean);
        for (const m of modsMap.values()) {
          if (!isActiveMod(m.id, activeMods) || !inSource(m.id)) continue;
          if (terms.every(t => m.flat.includes(t))) {
            modKeys.add(m.id);
            const exactMod = [m.id, m.name, m.short, ...(m.aliases || [])].map(flatText).includes(parsed.flatWhole);
            hits.push({
              type: 'mod',
              key: m.id,
              mod: m.id,
              title: m.name,
              subtitle: `${m.kindLabel} · 模组资料`,
              rank: exactMod ? 105 : 52
            });
          }
        }
      }

      hits.sort((a, b) => b.rank - a.rank);
      return {
        empty: false,
        hits: hits.slice(0, limit),
        allHitsCount: hits.length,
        eventKeys,
        stepByEvent,
        canonicalCharKeys,
        modKeys
      };
    }

    return {
      normalizeText,
      flatText,
      hasHeartToken,
      parseQuery,
      query,
      modsMap,
      charsMap,
      eventsMap,
      stepsByEvent
    };
  }

  window.SGWSearch = {
    normalizeText,
    flatText,
    hasHeartToken,
    createEngine
  };
})();
