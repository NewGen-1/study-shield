(() => {
  // Manifest injection and recovery for already-open tabs share the isolated world.
  if (globalThis.__studyShieldTimerLoaded) return;
  globalThis.__studyShieldTimerLoaded = true;
  const HOST_ID = 'time-shield-pill-host';
  const IST_FORMATTER = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });

  const IST_WEEKDAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short'
  });

  let currentCap = null;
  let remainingMsAtSync = 0;
  let lastSyncTime = Date.now();
  let tickTimerId = null;
  let revision = 0;
  let pillEl = null;
  let textEl = null;

  function isPdfDocument() {
    if (document.contentType === 'application/pdf') return true;
    const lower = location.href.toLowerCase();
    return /\.pdf($|[?#&])/i.test(lower) || location.pathname.toLowerCase().includes('/pdf/');
  }

  function normalizeTimeDomain(input) {
    if (typeof input !== 'string' || !input.trim()) return '';
    try {
      const value = input.trim().replace(/^https?:\/\//i, '');
      return new URL('https://' + value).hostname.replace(/^www\./, '').replace(/\.$/, '');
    } catch {
      return '';
    }
  }

  function getIstWindowKey(periodHours, now = new Date()) {
    const hours = [1, 2, 4, 6, 12, 24].includes(Number(periodHours)) ? Number(periodHours) : 1;
    const parts = IST_FORMATTER.formatToParts(now);
    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const dateStr = `${map.year}-${map.month}-${map.day}`;
    const istHour = Number(map.hour) % 24;
    const bucket = Math.floor(istHour / hours);
    return `${dateStr}#${hours}h#${bucket}`;
  }

  function isCapActiveToday(cap, now = new Date()) {
    if (!cap) return false;
    if (!Array.isArray(cap.activeDays) || cap.activeDays.length === 0) {
      return true;
    }
    const todayIst = IST_WEEKDAY_FORMATTER.format(now);
    return cap.activeDays.includes(todayIst);
  }

  function findMatchingCap(timeCaps) {
    if (!Array.isArray(timeCaps) || timeCaps.length === 0) return null;
    if (isPdfDocument()) return null;
    const hostname = normalizeTimeDomain(window.location.hostname);
    for (const cap of timeCaps) {
      if (!cap || !cap.domain) continue;
      const rule = normalizeTimeDomain(cap.domain);
      if (rule && (hostname === rule || hostname.endsWith('.' + rule))) {
        return cap;
      }
    }
    return null;
  }

  function formatCountdown(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const mm = String(mins).padStart(2, '0');
    const ss = String(secs).padStart(2, '0');
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${mm}:${ss}`;
    }
    return `${mm}:${ss}`;
  }

  function removePill() {
    stopTicker();
    const existing = document.getElementById(HOST_ID);
    if (existing) existing.remove();
    pillEl = null;
    textEl = null;
  }

  function ensurePillMounted() {
    if (!document.documentElement) return false;
    let host = document.getElementById(HOST_ID);
    if (host && pillEl && textEl) return true;
    if (host) host.remove();

    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText =
      'all: initial !important; display: block !important; position: fixed !important; top: 16px !important; left: 16px !important; z-index: 2147483647 !important; pointer-events: none !important;';

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      .pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 12px;
        border-radius: 999px;
        background: #101b30;
        backdrop-filter: blur(12px) saturate(140%);
        -webkit-backdrop-filter: blur(12px) saturate(140%);
        border: 1px solid #43857d;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
        color: #b4f9ec;
        font-family: Consolas, monospace;
        font-size: 12.5px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        letter-spacing: 0.02em;
        user-select: none;
        transition: border-color 0.2s ease, background 0.2s ease, color 0.2s ease;
      }
      .pill.warning {
        background: #39242c;
        border-color: #82515e;
        color: #ffccd7;
        box-shadow: 0 8px 24px rgba(32, 15, 0, 0.3);
      }
    `;

    pillEl = document.createElement('div');
    pillEl.className = 'pill';
    textEl = document.createElement('span');
    pillEl.appendChild(textEl);

    shadow.appendChild(style);
    shadow.appendChild(pillEl);
    document.documentElement.appendChild(host);
    return true;
  }

  function isFocused() {
    return document.visibilityState === 'visible' && document.hasFocus();
  }

  function reportActivity(tick = false) {
    chrome.runtime.sendMessage({
      type: 'TIME_SHIELD_ACTIVITY', focused: isFocused(), tick
    }).catch(() => {});
  }

  function render() {
    if (!currentCap || !ensurePillMounted()) return;
    const remaining = Math.max(0, remainingMsAtSync - (isFocused() ? Date.now() - lastSyncTime : 0));
    textEl.textContent = '⏳ ' + formatCountdown(remaining) + ' left';
    pillEl.classList.toggle('warning', remaining < 60000);
  }

  function stopTicker() {
    clearInterval(tickTimerId);
    tickTimerId = null;
  }

  function syncFromStorage() {
    const request = ++revision;
    chrome.storage.local.get({ timeCaps: [], activeTracker: null }, (res) => {
      if (request !== revision) return;
      const now = new Date();
      const cap = findMatchingCap(res.timeCaps);
      if (!isCapActiveToday(cap, now)) {
        currentCap = null;
        removePill();
        return;
      }
      const hours = cap.periodHours || (cap.period === 'day' ? 24 : 1);
      const key = getIstWindowKey(hours, now);
      const used = cap.windowKey === key ? cap.usedMs || 0 : 0;
      const tracker = res.activeTracker;
      const tracking = tracker?.windowKey === key &&
        normalizeTimeDomain(tracker.domain) === normalizeTimeDomain(cap.domain);
      currentCap = cap;
      remainingMsAtSync = Math.max(0, (Number(cap.limitMinutes) || 1) * 60000 - used);
      lastSyncTime = tracking ? tracker.lastTickAt : now.getTime();
      if (!remainingMsAtSync) {
        removePill();
        return;
      }
      render();
      if (isFocused() && tickTimerId === null) {
        reportActivity();
        // Commit foreground seconds before a tab switch invalidates the tracker.
        tickTimerId = setInterval(() => {
          if (!isFocused()) return handleFocusChange();
          render();
          reportActivity(true);
        }, 1000);
      }
    });
  }

  function handleFocusChange() {
    stopTicker();
    if (currentCap) reportActivity();
    syncFromStorage();
  }

  document.addEventListener('visibilitychange', handleFocusChange);
  window.addEventListener('blur', handleFocusChange);
  window.addEventListener('focus', handleFocusChange);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.timeCaps || changes.activeTracker)) {
      syncFromStorage();
    }
  });

  syncFromStorage();
})();
