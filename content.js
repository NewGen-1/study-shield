(() => {
  const CLASS_NO_SHORTS = 'study-shield-no-shorts';
  const CLASS_NO_PREVIEWS = 'study-shield-no-previews';
  const PREVIEW_SELECTOR = [
    'ytd-video-preview', 'ytd-moving-thumbnail-renderer', 'ytd-thumbnail-overlay-loading-preview-renderer',
    '#inline-preview-player', '#video-preview-container', 'ytd-thumbnail', 'yt-thumbnail-view-model',
    '.ytThumbnailViewModelHost', '.ytThumbnailViewModelHostWiz'
  ].join(',');
  const OVERLAY_ID = 'study-shield-video-overlay';
  const FEED_CARD_SELECTOR =
    'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ytd-rich-grid-media, ytd-channel-renderer, ytd-playlist-renderer, ytd-reel-item-renderer, yt-lockup-view-model, .yt-lockup-view-model, .yt-lockup-view-model-wiz, ytm-rich-item-renderer, ytm-video-with-context-renderer, ytm-compact-video-renderer, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2';

  let state = {
    ytShieldEnabled: true,
    blockYouTubeShorts: true,
    hideBlockedVideos: true,
    allowedChannels: [],
    blockedChannels: []
  };

  let settingsLoaded = false;
  let lastHref = location.href;
  let lastVideoKey = isWatchPage() ? getCurrentVideoKey() : null;
  let approvedVideoKey = null;
  let mutedByShield = false;
  let heldVideoKey = null;
  let feedScanScheduled = false;
  let bodyObserverAttached = false;

  function channelFilteringEnabled(settings = state) {
    return settings.ytShieldEnabled && settings.hideBlockedVideos;
  }

  function isWatchPage() {
    return location.pathname === '/watch';
  }

  function getCurrentVideoKey() {
    const videoId = new URLSearchParams(location.search).get('v');
    return videoId ? `/watch?v=${videoId}` : location.pathname + location.search;
  }

  function setHoldFlag(hold) {
    const root = document.documentElement;
    if (!root) return;
    root.dataset.studyShieldFiltering = channelFilteringEnabled() ? '1' : '0';
    root.dataset.studyShieldHold = hold ? '1' : '0';
    if (!hold) delete root.dataset.studyShieldPlayPending;
    root.dataset.studyShieldApproved = approvedVideoKey || '';
  }

  function shouldHoldPlayback() {
    if (!isWatchPage()) return false;
    if (!settingsLoaded) return true;
    if (!channelFilteringEnabled()) return false;
    return approvedVideoKey !== getCurrentVideoKey();
  }

  if (isWatchPage()) {
    setHoldFlag(true);
  }

  function applyClasses() {
    const root = document.documentElement;
    if (!root) return;
    const suppress = settingsLoaded && state.ytShieldEnabled;
    if (suppress && !root.classList.contains(CLASS_NO_PREVIEWS)) {
      document.querySelectorAll('video').forEach(stopPreview);
    }
    root.classList.toggle(CLASS_NO_PREVIEWS, suppress);
    root.classList.toggle(CLASS_NO_SHORTS, Boolean(state.ytShieldEnabled && state.blockYouTubeShorts));
  }

  // Preview players can live outside the hovered card. Leave normal players,
  // thumbnail links and their mouse/keyboard events alone.
  function stopPreview(video) {
    if (!video.closest(PREVIEW_SELECTOR)) return false;
    if (!video.paused) video.pause();
    return true;
  }

  function normalizeChannelPath(href) {
    if (!href || typeof href !== 'string') return '';
    try {
      const u = new URL(href, 'https://www.youtube.com');
      const p = u.pathname.replace(/\/+$/, '').toLowerCase();
      if (p.startsWith('/@')) {
        return '/' + p.slice(1).split('/')[0];
      }
      if (p.startsWith('/channel/') || p.startsWith('/c/') || p.startsWith('/user/')) {
        const parts = p.split('/').filter(Boolean);
        return parts.length >= 2 ? `/${parts[0]}/${parts[1]}` : p;
      }
    } catch {
      // Ignore invalid href
    }
    return '';
  }

  function normalizeEntry(input) {
    if (!input) return null;
    if (typeof input === 'object') {
      const path = normalizeChannelPath(input.path || input.handle || '');
      const handle = String(
        input.handle || (path.startsWith('/@') ? path.slice(1) : '')
      )
        .toLowerCase()
        .trim();
      const name = String(input.name || input.handle || path || input.key || '').trim();
      const key = String(input.key || handle || path || name)
        .toLowerCase()
        .replace(/^@/, '')
        .trim();
      if (!key && !path) return null;
      return { key, name, handle, path };
    }
    const raw = String(input).trim();
    if (!raw) return null;
    const path = normalizeChannelPath(raw.startsWith('/@') || raw.startsWith('/channel/') ? raw : '');
    const handle = raw.startsWith('@') ? raw.toLowerCase() : path.startsWith('/@') ? path.slice(1) : '';
    const key = raw.toLowerCase().replace(/^@/, '').trim();
    return { key, name: raw.replace(/^@/, ''), handle, path };
  }

  function isChannelInList(channel, list) {
    if (!channel || !Array.isArray(list) || list.length === 0) return false;
    const cName = cleanText(channel.name).toLowerCase().replace(/^@/, '').trim();
    const cHandle = (channel.handle || '').toLowerCase().replace(/^@/, '').trim();
    const cPath = normalizeChannelPath(channel.path || '');

    for (const raw of list) {
      const entry = normalizeEntry(raw);
      if (!entry) continue;
      const eKey = entry.key;
      const eName = cleanText(entry.name).toLowerCase().replace(/^@/, '').trim();
      const eHandle = entry.handle.replace(/^@/, '').trim();
      const ePath = normalizeChannelPath(entry.path || '');

      if (cHandle && eHandle && cHandle !== eHandle) continue;
      if (cPath && ePath && (cPath === ePath || cPath.startsWith(`${ePath}/`))) {
        return true;
      }
      if (cHandle && (cHandle === eKey || cHandle === eHandle || cHandle === eName || `/${cHandle}` === ePath)) {
        return true;
      }
      if (cName && (cName === eKey || cName === eName || cName === eHandle)) {
        return true;
      }
    }
    return false;
  }

  function getWatchChannelFromDom() {
    const videoId = new URLSearchParams(location.search).get('v');
    const flexy = document.querySelector('ytd-watch-flexy');
    if (flexy && videoId) {
      const flexyVid = flexy.getAttribute('video-id');
      if (flexyVid && flexyVid !== videoId) {
        return null;
      }
    }

    const nameSelectors = [
      'ytd-video-owner-renderer #channel-name a',
      '#owner #channel-name a',
      'ytd-watch-flexy ytd-video-owner-renderer #channel-name a',
      '#upload-info #channel-name a',
      '#owner a.yt-core-attributed-string__link',
      'ytm-slim-owner-renderer a[href]'
    ];
    const pathSelectors = [
      'ytd-video-owner-renderer #channel-name a',
      '#owner #channel-name a',
      '#owner a[href^="/@"]',
      '#owner a[href^="/channel/"]',
      'ytd-video-owner-renderer a[href^="/@"]',
      'ytd-video-owner-renderer a[href^="/channel/"]'
    ];

    let name = '';
    let path = '';

    for (const sel of nameSelectors) {
      const el = document.querySelector(sel);
      const txt = cleanText(el?.textContent);
      if (txt) {
        name = txt;
        path = normalizeChannelPath(el.getAttribute('href') || '');
        break;
      }
    }

    if (!path) {
      for (const sel of pathSelectors) {
        const el = document.querySelector(sel);
        if (el) {
          const candidatePath = normalizeChannelPath(el.getAttribute('href') || '');
          if (candidatePath) {
            path = candidatePath;
            if (!name) {
              name = (el.textContent || '').trim() || candidatePath.replace(/^\/(@|channel\/)/, '');
            }
            break;
          }
        }
      }
    }

    // Wait for the owner link instead of classifying a sidebar recommendation.
    if (!path) return null;

    const handle = path.startsWith('/@') ? path.slice(1) : '';
    const key = (handle || name || path).toLowerCase().replace(/^@/, '').trim();
    return { key, name: name || key, handle, path };
  }

  function cleanText(raw) {
    return String(raw || '')
      .replace(/[\u200B-\u200F\uFEFF]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function doesCardMatchBlockedChannel(card, blockedList) {
    if (!card || !Array.isArray(blockedList) || blockedList.length === 0) return false;

    // Prefer channel links over display names, which can also occur in titles.
    for (const link of card.querySelectorAll('a[href]')) {
      const path = normalizeChannelPath(link.getAttribute('href'));
      if (!path) continue;
      const handle = path.startsWith('/@') ? path.slice(1) : '';
      if (isChannelInList({ path, handle, name: cleanText(link.textContent) }, blockedList)) return true;
    }

    // Some recommendation layouts render the byline as plain text.
    const bylines = card.querySelectorAll(
      'ytd-channel-name, #channel-name, #byline-container, #byline, .ytm-badge-and-byline-item-byline, ' +
      'yt-content-metadata-view-model span, [class*="content-metadata-view-model"] span, ' +
      '[class*="ContentMetadataViewModel"] span, [class*="metadata-row"] span, [aria-label^="Go to channel " i]'
    );
    for (const el of bylines) {
      const aria = cleanText(el.getAttribute('aria-label'));
      const label = /^go to channel /i.test(aria) ? aria.replace(/^go to channel /i, '') : cleanText(el.textContent);
      for (const part of label.split(/[•·]/)) {
        const name = part.trim();
        if (name && isChannelInList({ name }, blockedList)) return true;
      }
    }

    return false;
  }

  function filterFeedCards() {
    feedScanScheduled = false;

    if (!channelFilteringEnabled() || state.blockedChannels.length === 0) {
      document.querySelectorAll('[data-study-shield-hidden="1"]').forEach((el) => {
        delete el.dataset.studyShieldHidden;
      });
      return;
    }

    for (const card of document.querySelectorAll(FEED_CARD_SELECTOR)) {
      // Hide the whole tile once, including its thumbnail and empty grid space.
      if (card.parentElement?.closest(FEED_CARD_SELECTOR)) continue;
      const blocked = doesCardMatchBlockedChannel(card, state.blockedChannels);
      if (blocked && card.dataset.studyShieldHidden !== '1') {
        card.dataset.studyShieldHidden = '1';
      } else if (!blocked && card.dataset.studyShieldHidden === '1') {
        delete card.dataset.studyShieldHidden;
      }
    }
  }

  function scheduleFeedScan() {
    if (feedScanScheduled || !channelFilteringEnabled()) return;
    feedScanScheduled = true;
    requestAnimationFrame(filterFeedCards);
  }

  function enforcePauseOnVideo(video, forceMute = true) {
    if (!(video instanceof HTMLVideoElement)) return;
    try {
      video.autoplay = false;
      if (forceMute && !video.muted) {
        video.muted = true;
        mutedByShield = true;
      }
      video.pause();
    } catch {
      // Ignore media errors
    }
  }

  function pauseAllVideos(forceMute = true) {
    document.querySelectorAll('video').forEach((video) => {
      enforcePauseOnVideo(video, forceMute);
    });
  }

  function resumeMainVideo() {
    setHoldFlag(false);
    document.querySelectorAll('video').forEach((v) => {
      if (mutedByShield) {
        try {
          v.muted = false;
        } catch {
          // Ignore
        }
      }
    });
    mutedByShield = false;

    const mainVideo =
      document.querySelector('#movie_player video') ||
      document.querySelector('ytd-watch-flexy video.html5-main-video') ||
      document.querySelector('video');
    if (mainVideo) {
      try {
        if (mainVideo.paused) {
          mainVideo.play().catch(() => {
            // Ignore autoplay policy rejections
          });
        }
      } catch {
        // Ignore media errors
      }
    }
  }

  function removeOverlay() {
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) existing.remove();
  }

  async function saveChannelDecision(channel, listKey) {
    const latest = await chrome.storage.local.get({
      ytShieldEnabled: true, hideBlockedVideos: true, allowedChannels: [], blockedChannels: []
    });
    if (!channelFilteringEnabled(latest)) return false;
    const withoutChannel = (list) => list.filter(item => !isChannelInList(channel, [item]));
    const lists = {
      allowedChannels: withoutChannel(latest.allowedChannels),
      blockedChannels: withoutChannel(latest.blockedChannels)
    };
    lists[listKey].push(channel);
    await chrome.storage.local.set(lists);
    Object.assign(state, lists);
    filterFeedCards();
    return true;
  }

  function showPrompt(videoKey, channel) {
    setHoldFlag(true);
    pauseAllVideos(true);

    const mountTarget = document.fullscreenElement || document.body;
    if (!mountTarget) return;

    let overlay = document.getElementById(OVERLAY_ID);
    if (
      overlay &&
      overlay.dataset.videoKey === videoKey &&
      overlay.dataset.channelKey === channel.key &&
      overlay.parentElement === mountTarget
    ) {
      return;
    }
    if (overlay) overlay.remove();

    overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.dataset.videoKey = videoKey;
    overlay.dataset.channelKey = channel.key;

    const card = document.createElement('div');
    card.className = 'ss-video-card';

    const badge = document.createElement('div');
    badge.className = 'ss-video-badge';
    badge.textContent = 'YOUTUBE SHIELD';

    const chLabel = document.createElement('div');
    chLabel.className = 'ss-video-channel';
    chLabel.textContent = channel.name;

    const title = document.createElement('h2');
    title.textContent = 'Is this video helping you study?';

    const actions = document.createElement('div');
    actions.className = 'ss-video-actions';

    const productiveBtn = document.createElement('button');
    productiveBtn.type = 'button';
    productiveBtn.className = 'ss-video-btn productive';
    productiveBtn.textContent = 'Productive';
    productiveBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!channelFilteringEnabled() || videoKey !== getCurrentVideoKey()) return;
      approvedVideoKey = videoKey;
      setHoldFlag(false);
      removeOverlay();
      resumeMainVideo();
      saveChannelDecision(channel, 'allowedChannels').catch(console.warn);
    });

    const distractingBtn = document.createElement('button');
    distractingBtn.type = 'button';
    distractingBtn.className = 'ss-video-btn distracting';
    distractingBtn.textContent = 'Distracting';
    distractingBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!channelFilteringEnabled() || videoKey !== getCurrentVideoKey()) return;
      distractingBtn.disabled = productiveBtn.disabled = true;
      setHoldFlag(true);
      pauseAllVideos(true);
      try {
        const saved = await saveChannelDecision(channel, 'blockedChannels');
        if (saved && channelFilteringEnabled() && getCurrentVideoKey() === videoKey) {
          removeOverlay();
          window.location.replace('https://www.youtube.com/');
        }
      } catch {
        title.textContent = 'Could not save the block. Try again or refresh YouTube.';
      } finally {
        distractingBtn.disabled = productiveBtn.disabled = false;
      }
    });

    actions.appendChild(productiveBtn);
    actions.appendChild(distractingBtn);
    card.appendChild(badge);
    card.appendChild(chLabel);
    card.appendChild(title);
    card.appendChild(actions);
    const hint = document.createElement('p');
    hint.className = 'ss-video-hint';
    hint.textContent = 'Productive allows this channel. Distracting blocks it and hides its videos from your feed.';
    card.appendChild(hint);
    overlay.appendChild(card);

    mountTarget.appendChild(overlay);
  }

  function evaluatePage() {
    attachBodyObserver();
    applyClasses();
    scheduleFeedScan();

    if (!settingsLoaded) {
      if (isWatchPage()) {
        setHoldFlag(true);
        pauseAllVideos(true);
      }
      return;
    }

    if (state.ytShieldEnabled && state.blockYouTubeShorts && (location.pathname === '/shorts' || location.pathname.startsWith('/shorts/'))) {
      setHoldFlag(true);
      pauseAllVideos(true);
      window.location.replace('https://www.youtube.com/');
      return;
    }

    if (!channelFilteringEnabled() || !isWatchPage()) {
      const release = isWatchPage() && !approvedVideoKey && (heldVideoKey !== null || mutedByShield ||
        document.documentElement?.dataset.studyShieldPlayPending === '1');
      approvedVideoKey = null;
      heldVideoKey = null;
      setHoldFlag(false);
      removeOverlay();
      if (release) resumeMainVideo();
      return;
    }

    const videoKey = getCurrentVideoKey();
    if (heldVideoKey !== videoKey) {
      heldVideoKey = videoKey;
      removeOverlay();
    }

    if (approvedVideoKey === videoKey) {
      setHoldFlag(false);
      removeOverlay();
      return;
    }

    setHoldFlag(true);
    pauseAllVideos(true);

    const channel = getWatchChannelFromDom();
    if (!channel) return;

    const isAllowed = isChannelInList(channel, state.allowedChannels);
    const isBlocked = isChannelInList(channel, state.blockedChannels);

    if (isBlocked) {
      pauseAllVideos(true);
      removeOverlay();
      window.location.replace('https://www.youtube.com/');
      return;
    }

    if (isAllowed) {
      approvedVideoKey = videoKey;
      removeOverlay();
      resumeMainVideo();
      return;
    }

    showPrompt(videoKey, channel);
  }

  function syncSettings() {
    chrome.storage.local.get(
      {
        ytShieldEnabled: true,
        blockYouTubeShorts: true,
        hideBlockedVideos: true,
        allowedChannels: [],
        blockedChannels: []
      },
      (res) => {
        if (settingsLoaded && channelFilteringEnabled(res) && approvedVideoKey && isChannelInList(getWatchChannelFromDom(), res.blockedChannels)) {
          approvedVideoKey = null;
        }
        settingsLoaded = true;
        state = {
          ytShieldEnabled: Boolean(res.ytShieldEnabled),
          blockYouTubeShorts: Boolean(res.blockYouTubeShorts),
          hideBlockedVideos: res.hideBlockedVideos !== false,
          allowedChannels: Array.isArray(res.allowedChannels) ? res.allowedChannels : [],
          blockedChannels: Array.isArray(res.blockedChannels) ? res.blockedChannels : []
        };
        evaluatePage();
        filterFeedCards();
      }
    );
  }

  function attachBodyObserver() {
    if (bodyObserverAttached || !document.body) return;
    bodyObserverAttached = true;
    const bodyObserver = new MutationObserver(() => {
      if (channelFilteringEnabled()) {
        scheduleFeedScan();
      }
      if (shouldHoldPlayback()) {
        pauseAllVideos(true);
        if (settingsLoaded) {
          evaluatePage();
        }
      }
    });
    bodyObserver.observe(document.body, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'aria-label']
    });
  }

  applyClasses();
  syncSettings();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (
      changes.ytShieldEnabled ||
      changes.blockYouTubeShorts ||
      changes.hideBlockedVideos ||
      changes.allowedChannels ||
      changes.blockedChannels
    ) {
      syncSettings();
    }
  });

  const mediaEvents = ['play', 'playing', 'canplay', 'loadeddata', 'timeupdate'];
  mediaEvents.forEach((evtName) => {
    document.addEventListener(
      evtName,
      (event) => {
        if ((evtName === 'play' || evtName === 'playing') && settingsLoaded &&
            state.ytShieldEnabled && event.target instanceof HTMLVideoElement &&
            stopPreview(event.target)) return;
        if (!shouldHoldPlayback()) return;
        if (event.target instanceof HTMLVideoElement) {
          enforcePauseOnVideo(event.target, true);
          evaluatePage();
        }
      },
      true
    );
  });

  function handleUrlChange() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    const currentKey = isWatchPage() ? getCurrentVideoKey() : null;
    if (currentKey !== lastVideoKey) {
      lastVideoKey = currentKey;
      approvedVideoKey = null;
    }
    evaluatePage();
  }

  window.addEventListener('study-shield-url-change', handleUrlChange);

  window.addEventListener('yt-navigate-start', () => {
    approvedVideoKey = null;
    lastVideoKey = null;
    if (channelFilteringEnabled()) {
      setHoldFlag(true);
      pauseAllVideos(true);
    }
  });

  window.addEventListener('yt-navigate-finish', () => {
    lastHref = location.href;
    lastVideoKey = isWatchPage() ? getCurrentVideoKey() : null;
    evaluatePage();
    filterFeedCards();
  });

  window.addEventListener('yt-page-data-updated', () => {
    lastHref = location.href;
    lastVideoKey = isWatchPage() ? getCurrentVideoKey() : null;
    evaluatePage();
  });

  window.addEventListener('popstate', handleUrlChange);

  document.addEventListener('fullscreenchange', evaluatePage);

  // Fast 150ms playback & URL guard
  setInterval(() => {
    if (location.href !== lastHref) {
      handleUrlChange();
    } else if (shouldHoldPlayback()) {
      setHoldFlag(true);
      pauseAllVideos(true);
      if (settingsLoaded && (document.fullscreenElement || document.body) && !document.getElementById(OVERLAY_ID)) {
        evaluatePage();
      }
    }
  }, 150);

  // 1-second interval check to catch lazy-loaded homepage / feed cards
  setInterval(() => {
    attachBodyObserver();
    if (channelFilteringEnabled() && state.blockedChannels.length > 0) {
      filterFeedCards();
    }
  }, 1000);

  const rootTarget = document.documentElement;
  if (rootTarget) {
    const rootObserver = new MutationObserver(() => {
      attachBodyObserver();
      if (shouldHoldPlayback()) {
        pauseAllVideos(true);
        if (settingsLoaded) {
          evaluatePage();
        }
      }
    });
    rootObserver.observe(rootTarget, { childList: true, subtree: true });
  }

  document.addEventListener('DOMContentLoaded', () => {
    attachBodyObserver();
    evaluatePage();
    filterFeedCards();
  });
})();
