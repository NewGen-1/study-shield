import {
  DEFAULT_SETTINGS,
  activeFocusLock,
  studyRules,
  findMatchingTimeCap,
  getMsUntilReset,
  getNextIstTimeOccurrenceMs,
  getSettings,
  isExemptUrl,
  isScheduleActiveAt,
  isTimeShieldActiveToday,
  isUrlAllowed,
  normalizeTimeDomain,
  normalizePeriodHours,
  normalizeTimeCapList,
  saveSettings
} from './shared.js';

const BLOCKED_PAGE = chrome.runtime.getURL('blocked.html');
const ALARM_SCHEDULE_TICK = 'studyShieldScheduleTick';
const ALARM_SCHEDULE_START = 'studyShieldScheduleStart';
const ALARM_SCHEDULE_END = 'studyShieldScheduleEnd';
const ALARM_COUNTDOWN_END = 'studyShieldCountdownEnd';
const ALARM_FOCUS_LOCK = 'studyShieldFocusLockEnd';
const ALARM_TIME_SHIELD_LIMIT = 'studyShieldTimeShieldLimit';
const ALARM_TIME_SHIELD_RESET = 'studyShieldTimeShieldReset';
const ALARM_IST_MIDNIGHT = 'studyShieldIstMidnight';

let isReconciling = false;
let reconcilePending = false;


async function createPersistentAlarm(name, info) {
  try {
    await chrome.alarms.create(name, { ...info, persistAcrossSessions: true });
  } catch {
    await chrome.alarms.create(name, info);
  }
}

// Top-level alarm listener so interval resets and IST midnight rollovers always wake the worker
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_FOCUS_LOCK || alarm.name === ALARM_SCHEDULE_TICK) {
    await syncFocusLock();
  }
  if (
    alarm.name === ALARM_SCHEDULE_TICK ||
    alarm.name === ALARM_SCHEDULE_START ||
    alarm.name === ALARM_SCHEDULE_END ||
    alarm.name === ALARM_COUNTDOWN_END ||
    alarm.name === ALARM_IST_MIDNIGHT
  ) {
    await syncScheduleAndTimerAlarms();
  }
  if (
    alarm.name === ALARM_SCHEDULE_TICK ||
    alarm.name === ALARM_TIME_SHIELD_LIMIT ||
    alarm.name === ALARM_TIME_SHIELD_RESET ||
    alarm.name === ALARM_IST_MIDNIGHT
  ) {
    await flushAndRefreshActiveTracker();
    await reconcileBlockedTimeShieldTabs();
  }
});

async function updateBadge(studyModeEnabled) {
  await chrome.action.setBadgeText({ text: studyModeEnabled ? 'ON' : '' });
  if (studyModeEnabled) {
    await chrome.action.setBadgeBackgroundColor({ color: '#10B981' });
  }
}

function buildTimeShieldBlockedUrl(url, cap, now = new Date()) {
  const periodHours = normalizePeriodHours(cap);
  const resetMins = Math.max(1, Math.ceil(getMsUntilReset(periodHours, now) / 60000));
  return `${BLOCKED_PAGE}?url=${encodeURIComponent(url)}&reason=timecap&domain=${encodeURIComponent(cap.domain)}&periodHours=${periodHours}&resetMins=${resetMins}`;
}

async function redirectIfCurrent(tabId, expectedUrl, target) {
  try {
    // The user can leave a page while the worker reads storage or scans tabs.
    const tab = await chrome.tabs.get(tabId);
    if ((tab.pendingUrl || tab.url) !== expectedUrl) return false;
    await chrome.tabs.update(tabId, { url: target });
    return true;
  } catch {
    return false; // Tab closed or replaced during navigation.
  }
}

async function checkAndRedirectTab(tabId, url) {
  if (typeof tabId !== 'number' || tabId < 0 || !url) return false;
  if (url.startsWith(BLOCKED_PAGE)) return false;
  if (isExemptUrl(url)) return false;

  const settings = await getSettings();
  const now = new Date();
  const { normalized: timeCaps } = normalizeTimeCapList(settings.timeCaps, now);

  // 1. Time Shield check (only if today IST is selected for that website)
  const cap = findMatchingTimeCap(url, timeCaps);
  if (cap && isTimeShieldActiveToday(cap, now)) {
    const limitMs = (Number(cap.limitMinutes) || 1) * 60000;
    if ((cap.usedMs || 0) >= limitMs) {
      const target = buildTimeShieldBlockedUrl(url, cap, now);
      return redirectIfCurrent(tabId, url, target);
    }
  }

  // The lock overrides ordinary study mode without changing its saved state.
  if (!activeFocusLock(settings) && !settings.studyModeEnabled) return false;
  const rules = studyRules(settings);

  if (!isUrlAllowed(url, rules.allowedSites, rules.ytShieldEnabled)) {
    const target = `${BLOCKED_PAGE}?url=${encodeURIComponent(url)}`;
    return redirectIfCurrent(tabId, url, target);
  }

  return false;
}

// Static content scripts run on navigation. Recover tabs that predate
// installation, a reload of the unpacked extension, or a site access grant.
async function injectOpenTimers() {
  const { timeCaps } = await getSettings();
  if (!timeCaps.length) return;
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map(async (tab) => {
    if (!tab.id || tab.discarded || !/^https?:\/\//i.test(tab.url) ||
        !findMatchingTimeCap(tab.url, timeCaps)) return;
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['time-shield.js']
      });
    } catch (error) {
      console.warn('Time Shield could not access tab', tab.id, error.message);
    }
  }));
}

chrome.permissions.onAdded.addListener(injectOpenTimers);

async function enforceOnAllTabs() {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    const url = tab.pendingUrl || tab.url;
    if (tab.id && url) {
      await checkAndRedirectTab(tab.id, url);
    }
  }
}

/**
 * If an open tab is sitting on blocked.html?reason=timecap and its cap was edited,
 * turned off for today (IST), or deleted, restore it back to its original URL.
 */
async function reconcileBlockedTimeShieldTabs() {
  const settings = await getSettings();
  const now = new Date();
  const { normalized: caps } = normalizeTimeCapList(settings.timeCaps, now);
  const tabs = await chrome.tabs.query({});

  for (const tab of tabs) {
    const url = tab.url || '';
    if (!tab.id || !url.startsWith(BLOCKED_PAGE)) continue;

    let origUrl = '';
    let reason = '';
    try {
      const parsed = new URL(url);
      reason = parsed.searchParams.get('reason') || '';
      origUrl = parsed.searchParams.get('url') || '';
    } catch {
      continue;
    }

    if (reason !== 'timecap' || !origUrl || isExemptUrl(origUrl)) continue;

    const cap = findMatchingTimeCap(origUrl, caps);
    const activeToday = cap && isTimeShieldActiveToday(cap, now);
    const limitMs = cap ? (Number(cap.limitMinutes) || 1) * 60000 : 0;
    const stillCapped = Boolean(activeToday && (cap.usedMs || 0) >= limitMs);

    if (!stillCapped) {
      await redirectIfCurrent(tab.id, url, origUrl);
    }
  }
}

async function focusedTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab) return null;
    const win = await chrome.windows.get(tab.windowId);
    return win.focused === true ? tab : null;
  } catch {
    return null;
  }
}

async function enforceCappedDomainTabs(cap, now = new Date()) {
  if (!isTimeShieldActiveToday(cap, now)) return;
  const tabs = await chrome.tabs.query({});
  const targetDomain = normalizeTimeDomain(cap.domain);
  for (const tab of tabs) {
    const url = tab.pendingUrl || tab.url;
    if (!tab.id || !url || url.startsWith(BLOCKED_PAGE) || isExemptUrl(url)) continue;
    const match = findMatchingTimeCap(url, [cap]);
    if (match && normalizeTimeDomain(match.domain) === targetDomain) {
      const redirectUrl = buildTimeShieldBlockedUrl(url, cap, now);
      await redirectIfCurrent(tab.id, url, redirectUrl);
    }
  }
}

// Serialize focus transitions so a blur during a storage write is never dropped.
let pendingFlush = Promise.resolve();
let blurredTabId = null;
function flushAndRefreshActiveTracker(event = {}) {
  const task = pendingFlush.then(() => refreshTracker(event));
  pendingFlush = task.catch(() => {});
  return task;
}

async function refreshTracker({ tabId, focused, tick, reset } = {}) {
  const now = new Date();
  const nowMs = now.getTime();
  const settings = await getSettings();
  const { normalized: caps, changed: windowResetChanged } = normalizeTimeCapList(settings.timeCaps, now);
  let capsUpdated = windowResetChanged;

  const tab = caps.length ? await focusedTab() : null;
  if (tabId != null && tabId === tab?.id) {
    blurredTabId = focused ? null : tabId;
  }
  const matched = tab && tab.id !== blurredTabId
    ? findMatchingTimeCap(tab.url || tab.pendingUrl || '', caps)
    : null;
  let nextTracker = null;
  let nextLimitAlarmWhen = null;
  const previous = settings.activeTracker;
  if (matched && isTimeShieldActiveToday(matched, now)) {
    const limitMs = (Number(matched.limitMinutes) || 1) * 60000;
    const continuing = !reset && previous?.tabId === tab.id &&
      previous.windowKey === matched.windowKey &&
      normalizeTimeDomain(previous.domain) === normalizeTimeDomain(matched.domain);
    if (continuing && previous.lastTickAt < nowMs) {
      matched.usedMs = Math.min(limitMs, (matched.usedMs || 0) + (nowMs - previous.lastTickAt));
      capsUpdated = true;
    }
    const remainingMs = limitMs - (matched.usedMs || 0);
    if (remainingMs > 0) {
      nextTracker = { domain: matched.domain, tabId: tab.id, windowKey: matched.windowKey, lastTickAt: nowMs };
      nextLimitAlarmWhen = nowMs + remainingMs + 150;
    }
  }

  const trackerChanged =
    JSON.stringify(settings.activeTracker || null) !== JSON.stringify(nextTracker);

  if (capsUpdated || trackerChanged) {
    const patch = { activeTracker: nextTracker };
    if (capsUpdated) patch.timeCaps = caps;
    await chrome.storage.local.set(patch);
  }

  // A regular foreground tick leaves the absolute alarm deadlines unchanged.
  if (tick && nextTracker && previous?.tabId === nextTracker.tabId &&
      previous.windowKey === nextTracker.windowKey && previous.domain === nextTracker.domain &&
      !windowResetChanged) return;

  if (nextLimitAlarmWhen) {
    await createPersistentAlarm(ALARM_TIME_SHIELD_LIMIT, { when: nextLimitAlarmWhen });
  } else {
    await chrome.alarms.clear(ALARM_TIME_SHIELD_LIMIT);
  }

  // Schedule earliest IST interval reset and IST midnight day rollover
  const istMidnightMs = nowMs + getMsUntilReset(24, now) + 250;
  await createPersistentAlarm(ALARM_IST_MIDNIGHT, { when: istMidnightMs });

  if (caps.length > 0) {
    let minResetMs = Infinity;
    for (const cap of caps) {
      const ms = getMsUntilReset(normalizePeriodHours(cap), now);
      if (ms < minResetMs) minResetMs = ms;
    }
    if (Number.isFinite(minResetMs)) {
      await createPersistentAlarm(ALARM_TIME_SHIELD_RESET, { when: nowMs + minResetMs + 250 });
    }
  } else {
    await chrome.alarms.clear(ALARM_TIME_SHIELD_RESET);
  }

  for (const cap of caps) {
    if (!isTimeShieldActiveToday(cap, now)) continue;
    const limitMs = (Number(cap.limitMinutes) || 1) * 60000;
    if ((cap.usedMs || 0) >= limitMs) {
      await enforceCappedDomainTabs(cap, now);
    }
  }
}

async function ringTimerBell(endAt) {
  // Skip stale completions when Edge reopens long after the session ended.
  if (Date.now() - endAt > 60000) return;
  try {
    if (!await chrome.offscreen.hasDocument()) {
      await chrome.offscreen.createDocument({
        url: 'bell.html',
        reasons: ['AUDIO_PLAYBACK'],
        justification: 'Play a brief bell at the end of a study countdown or Focus Lock.'
      });
    }
    const result = await chrome.runtime.sendMessage({ type: 'RING_TIMER_BELL' });
    if (!result?.ok) throw new Error(result?.error || 'Bell did not respond');
  } catch (error) {
    console.warn('Timer bell unavailable', error);
  }
}

// Both countdown modes yield to an active daily schedule.
function shouldEndStudyMode(schedule, now) {
  return schedule.repeat !== 'everyday' || !isScheduleActiveAt(schedule, now);
}

// Serialize simultaneous popups, restart recovery and expiry in the worker.
let lockQueue = Promise.resolve();
function syncFocusLock(minutes, recovering = false) {
  const task = lockQueue.then(async () => {
    let settings = await getSettings();
    let lock = activeFocusLock(settings);
    if (minutes !== undefined) {
      if (lock) throw new Error('Focus Lock is already running.');
      if (settings.timer.mode === 'countdown' && settings.timer.running) {
        throw new Error('Pause the normal countdown first.');
      }
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 360) {
        throw new Error('Choose 1 to 360 whole minutes.');
      }
      lock = {
        durationMinutes: minutes,
        endAt: Date.now() + minutes * 60000,
        allowedSites: [...settings.allowedSites],
        ytShieldEnabled: settings.ytShieldEnabled
      };
      await createPersistentAlarm(ALARM_FOCUS_LOCK, { when: lock.endAt });
      await chrome.storage.local.set({ focusLock: lock });
    } else if (lock && recovering) {
      await createPersistentAlarm(ALARM_FOCUS_LOCK, { when: lock.endAt });
    } else if (!lock && settings.focusLock) {
      const endAt = settings.focusLock.endAt;
      // Clear both in one write so the popup never restores a pre-lock ON switch.
      const patch = { focusLock: null };
      if (shouldEndStudyMode(settings.schedule, new Date())) {
        patch.studyModeEnabled = false;
      }
      settings = await saveSettings(patch);
      void ringTimerBell(endAt);
      await chrome.alarms.clear(ALARM_FOCUS_LOCK);
    } else {
      return;
    }
    await updateBadge(Boolean(lock || settings.studyModeEnabled));
    if (lock || settings.studyModeEnabled) await enforceOnAllTabs();
  });
  lockQueue = task.catch(() => {});
  return task;
}

async function syncScheduleAndTimerAlarms() {
  if (isReconciling) {
    // A countdown can expire while a schedule update is still in flight.
    reconcilePending = true;
    return;
  }
  isReconciling = true;

  try {
    const now = new Date();
    const nowMs = now.getTime();
    let settings = await getSettings();
    let studyModeChangedTo = null;
    const patch = {};

    const sched = { ...settings.schedule };
    let schedChanged = false;

    if (sched.enabled) {
      const activeNow = isScheduleActiveAt(sched, now);

      if (activeNow && !sched.wasActive) {
        sched.wasActive = true;
        schedChanged = true;
        if (!settings.studyModeEnabled) {
          studyModeChangedTo = true;
        }
      } else if (!activeNow && sched.wasActive) {
        sched.wasActive = false;
        schedChanged = true;
        if (sched.repeat === 'once') {
          sched.enabled = false;
        }
        if (settings.studyModeEnabled) {
          studyModeChangedTo = false;
        }
      }

      if (sched.enabled) {
        const nextStartMs = getNextIstTimeOccurrenceMs(sched.startTime, now);
        const nextEndMs = getNextIstTimeOccurrenceMs(sched.endTime, now);
        if (nextStartMs) {
          await createPersistentAlarm(ALARM_SCHEDULE_START, { when: nextStartMs + 250 });
        }
        if (nextEndMs) {
          await createPersistentAlarm(ALARM_SCHEDULE_END, { when: nextEndMs + 250 });
        }
      } else {
        await chrome.alarms.clear(ALARM_SCHEDULE_START);
        await chrome.alarms.clear(ALARM_SCHEDULE_END);
      }
    } else {
      if (sched.wasActive) {
        sched.wasActive = false;
        schedChanged = true;
      }
      await chrome.alarms.clear(ALARM_SCHEDULE_START);
      await chrome.alarms.clear(ALARM_SCHEDULE_END);
    }

    if (schedChanged) {
      patch.schedule = sched;
    }

    const timer = { ...settings.timer };
    if (timer.mode === 'countdown' && timer.running && timer.endAt) {
      if (nowMs >= timer.endAt) {
        timer.running = false;
        timer.startedAt = null;
        timer.endAt = null;
        timer.elapsedBeforePauseMs = 0;
        patch.timer = timer;
        await chrome.alarms.clear(ALARM_COUNTDOWN_END);

        if (shouldEndStudyMode(sched, now)) {
          studyModeChangedTo = false;
        }
      } else {
        await createPersistentAlarm(ALARM_COUNTDOWN_END, { when: timer.endAt });
      }
    } else {
      await chrome.alarms.clear(ALARM_COUNTDOWN_END);
    }

    if (studyModeChangedTo !== null) {
      patch.studyModeEnabled = studyModeChangedTo;
    }

    if (Object.keys(patch).length > 0) {
      const endAt = settings.timer.endAt;
      settings = await saveSettings(patch);
      if (patch.timer) void ringTimerBell(endAt);
    }

    await updateBadge(Boolean(activeFocusLock(settings) || settings.studyModeEnabled));
    if (settings.studyModeEnabled && studyModeChangedTo === true) {
      await enforceOnAllTabs();
    }
  } finally {
    isReconciling = false;
    if (reconcilePending) {
      reconcilePending = false;
      await syncScheduleAndTimerAlarms();
    }
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(null);
  const { normalized: normalizedCaps } = normalizeTimeCapList(
    Array.isArray(existing.timeCaps) ? existing.timeCaps : DEFAULT_SETTINGS.timeCaps,
    new Date()
  );

  const initial = {
    studyModeEnabled: existing.studyModeEnabled ?? DEFAULT_SETTINGS.studyModeEnabled,
    allowedSites: Array.isArray(existing.allowedSites) ? existing.allowedSites : DEFAULT_SETTINGS.allowedSites,
    ytShieldEnabled: existing.ytShieldEnabled ?? DEFAULT_SETTINGS.ytShieldEnabled,
    blockYouTubeShorts: existing.blockYouTubeShorts ?? DEFAULT_SETTINGS.blockYouTubeShorts,
    allowedChannels: Array.isArray(existing.allowedChannels) ? existing.allowedChannels : DEFAULT_SETTINGS.allowedChannels,
    blockedChannels: Array.isArray(existing.blockedChannels) ? existing.blockedChannels : DEFAULT_SETTINGS.blockedChannels,
    timeCaps: normalizedCaps,
    activeTracker: null,
    timer: { ...DEFAULT_SETTINGS.timer, ...(existing.timer || {}) },
    schedule: { ...DEFAULT_SETTINGS.schedule, ...(existing.schedule || {}) }
  };
  await chrome.storage.local.set(initial);
  await syncFocusLock(undefined, true);
  await injectOpenTimers();
  await createPersistentAlarm(ALARM_SCHEDULE_TICK, { periodInMinutes: 1 });
  await syncScheduleAndTimerAlarms();
  await flushAndRefreshActiveTracker();
});

chrome.runtime.onStartup.addListener(async () => {
  await syncFocusLock(undefined, true);
  await createPersistentAlarm(ALARM_SCHEDULE_TICK, { periodInMinutes: 1 });
  await syncScheduleAndTimerAlarms();
  await flushAndRefreshActiveTracker({ reset: true });
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local') return;

  const settings = await getSettings();
  if (changes.studyModeEnabled) {
    await updateBadge(Boolean(activeFocusLock(settings) || settings.studyModeEnabled));
  }
  if ((changes.studyModeEnabled || changes.allowedSites || changes.ytShieldEnabled) &&
      (settings.studyModeEnabled || activeFocusLock(settings))) {
    await enforceOnAllTabs();
  }

  if (changes.schedule || changes.timer) {
    await syncScheduleAndTimerAlarms();
  }

  // Ignore usage-only writes, including events delivered after the flush completes.
  const rules = (caps = []) => JSON.stringify(caps.map(({ domain, periodHours, period, limitMinutes, activeDays }) =>
    [domain, periodHours, period, limitMinutes, activeDays]));
  if (changes.timeCaps && rules(changes.timeCaps.oldValue) !== rules(changes.timeCaps.newValue)) {
    await injectOpenTimers();
    await enforceOnAllTabs();
    await reconcileBlockedTimeShieldTabs();
    await flushAndRefreshActiveTracker();
  }
});

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId !== 0) return;
  checkAndRedirectTab(details.tabId, details.url);
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  // During loading, tab.url may still belong to the previous page.
  const url = changeInfo.url || (changeInfo.status === 'loading' ? tab.pendingUrl :
    changeInfo.status === 'complete' ? tab.url : '');
  if (url) {
    await checkAndRedirectTab(tabId, url);
  }
  if (tab.active && (changeInfo.url || changeInfo.status === 'complete')) {
    await flushAndRefreshActiveTracker();
  }
});

chrome.tabs.onActivated.addListener(async () => {
  await flushAndRefreshActiveTracker({ reset: true });
});

if (chrome.windows && chrome.windows.onFocusChanged) {
  chrome.windows.onFocusChanged.addListener(async () => {
    await flushAndRefreshActiveTracker({ reset: true });
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'START_FOCUS_LOCK' && sender.url === chrome.runtime.getURL('popup.html')) {
    syncFocusLock(message.minutes)
      .then(() => sendResponse({ ok: true }))
      .catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type === 'FLUSH_TIME_CAPS') {
    flushAndRefreshActiveTracker()
      .then(() => getSettings())
      .then((settings) => sendResponse({ ok: true, settings }))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }

  if (message?.type === 'REFRESH_TIME_SHIELD_TABS') {
    (async () => {
      await enforceOnAllTabs();
      await reconcileBlockedTimeShieldTabs();
      await flushAndRefreshActiveTracker();
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message?.type === 'TIME_SHIELD_ACTIVITY' && sender.tab) {
    flushAndRefreshActiveTracker({
      tabId: sender.tab.id,
      focused: message.focused,
      tick: message.tick
    }).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  }
});
