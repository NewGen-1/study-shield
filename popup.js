import {
  DEFAULT_TIMER,
  activeFocusLock,
  DAYS_OF_WEEK,
  formatActiveDaysLabel,
  formatIstDate,
  getIstParts,
  getSettings,
  getTimeWindowKey,
  isChannelInList,
  isExemptUrl,
  isTimeShieldActiveToday,
  normalizeActiveDays,
  normalizeChannelInput,
  normalizeDomain,
  normalizeTimeDomain,
  normalizePeriodHours,
  normalizeTimeCapList,
  parseTimeToMinutes,
  saveSettings
} from './shared.js';

const segmentedSlider = document.getElementById('segmentedSlider');
const tabFocusBtn = document.getElementById('tabFocusBtn');
const tabYtBtn = document.getElementById('tabYtBtn');
const tabTimeCapBtn = document.getElementById('tabTimeCapBtn');
const focusPanel = document.getElementById('focusPanel');
const ytPanel = document.getElementById('ytPanel');
const timeCapPanel = document.getElementById('timeCapPanel');

const studyModeToggle = document.getElementById('studyModeToggle');
const ytFocusToggle = document.getElementById('ytFocusToggle');
const hideBlockedToggle = document.getElementById('hideBlockedToggle');
const shortsToggle = document.getElementById('shortsToggle');

const statusBadge = document.getElementById('statusBadge');
const ytBadge = document.getElementById('ytBadge');

const allowCurrentBtn = document.getElementById('allowCurrentBtn');
const addSiteForm = document.getElementById('addSiteForm');
const siteInput = document.getElementById('siteInput');
const feedbackMsg = document.getElementById('feedbackMsg');

// Timer & Sand Clock elements
const sandClock = document.getElementById('sandClock');
const modeCountdownBtn = document.getElementById('modeCountdownBtn');
const modeStopwatchBtn = document.getElementById('modeStopwatchBtn');
const timerStateLabel = document.getElementById('timerStateLabel');
const timerDisplay = document.getElementById('timerDisplay');
const countdownPresets = document.getElementById('countdownPresets');
const presetButtons = document.querySelectorAll('.preset-btn');
const customMinsInput = document.getElementById('customMinsInput');
const timerStartPauseBtn = document.getElementById('timerStartPauseBtn');
const timerResetBtn = document.getElementById('timerResetBtn');

// Schedule elements (IST-backed)
const scheduleEnabledToggle = document.getElementById('scheduleEnabledToggle');
const scheduleStartInput = document.getElementById('scheduleStartInput');
const scheduleEndInput = document.getElementById('scheduleEndInput');
const repeatEverydayBtn = document.getElementById('repeatEverydayBtn');
const repeatOnceBtn = document.getElementById('repeatOnceBtn');

// Collapsible lists
const siteCount = document.getElementById('siteCount');
const allowedChCount = document.getElementById('allowedChCount');
const blockedChCount = document.getElementById('blockedChCount');
const siteList = document.getElementById('siteList');
const allowedChList = document.getElementById('allowedChList');
const blockedChList = document.getElementById('blockedChList');
const accordionHeaders = document.querySelectorAll('.accordion-header');

// Time Shield elements
const addCapForm = document.getElementById('addCapForm');
const capDomainInput = document.getElementById('capDomainInput');
const capMinutesInput = document.getElementById('capMinutesInput');
const capPeriodSelect = document.getElementById('capPeriodSelect');
const dayPillButtons = document.querySelectorAll('.day-pill');
const capEverydayBtn = document.getElementById('capEverydayBtn');
const capSubmitBtn = document.getElementById('capSubmitBtn');
const capCancelEditBtn = document.getElementById('capCancelEditBtn');
const capFeedbackMsg = document.getElementById('capFeedbackMsg');
const capCount = document.getElementById('capCount');
const capList = document.getElementById('capList');

let currentState = null;
let activeTabDomain = '';
let uiTickInterval = null;
let selectedDays = [...DAYS_OF_WEEK];
let editingCapDomain = null;

const openSections = {
  sites: false,
  allowedChannels: false,
  blockedChannels: false
};

function switchPanel(panelName) {
  segmentedSlider.dataset.active = panelName;

  const isFocus = panelName === 'focus';
  const isYt = panelName === 'youtube';
  const isCap = panelName === 'timecap';

  tabFocusBtn.classList.toggle('active', isFocus);
  tabYtBtn.classList.toggle('active', isYt);
  tabTimeCapBtn.classList.toggle('active', isCap);

  tabFocusBtn.setAttribute('aria-selected', String(isFocus));
  tabYtBtn.setAttribute('aria-selected', String(isYt));
  tabTimeCapBtn.setAttribute('aria-selected', String(isCap));

  focusPanel.hidden = !isFocus;
  ytPanel.hidden = !isYt;
  timeCapPanel.hidden = !isCap;
}

function showFeedback(el, text, isOk = false) {
  el.textContent = text;
  el.classList.toggle('ok', isOk);
  if (text) {
    setTimeout(() => {
      if (el.textContent === text) {
        el.textContent = '';
      }
    }, 2400);
  }
}

function syncDayPillsUI() {
  const activeSet = new Set(selectedDays);
  dayPillButtons.forEach((btn) => {
    btn.classList.toggle('active', activeSet.has(btn.dataset.day));
    btn.setAttribute('aria-pressed', String(activeSet.has(btn.dataset.day)));
  });
  capEverydayBtn.classList.toggle('active', selectedDays.length === 7);
}

function resetCapFormToAddMode() {
  editingCapDomain = null;
  capDomainInput.value = '';
  capMinutesInput.value = '10';
  capPeriodSelect.value = '1';
  selectedDays = [...DAYS_OF_WEEK];
  capSubmitBtn.textContent = 'Add limit';
  capCancelEditBtn.hidden = true;
  syncDayPillsUI();
}

function enterCapEditMode(cap) {
  editingCapDomain = cap.domain;
  capDomainInput.value = cap.domain;
  capMinutesInput.value = String(cap.limitMinutes || 10);
  capPeriodSelect.value = String(normalizePeriodHours(cap));
  selectedDays = normalizeActiveDays(cap.activeDays);
  capSubmitBtn.textContent = 'Save Changes';
  capCancelEditBtn.hidden = false;
  syncDayPillsUI();
  capDomainInput.focus();
}

function formatDurationMs(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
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

function formatRemainingShort(remainingMs) {
  if (remainingMs <= 0) return '0m left (Blocked)';
  const totalSec = Math.ceil(remainingMs / 1000);
  if (totalSec < 60) return `${totalSec}s left`;
  const mins = Math.ceil(totalSec / 60);
  return `${mins}m left`;
}

const finishTime = document.getElementById('finishTime');
const startFocusLock = document.getElementById('startFocusLock');
const lockDialog = document.getElementById('lockDialog');
const lockError = document.getElementById('lockError');
const confirmLock = document.getElementById('confirmLock');
const studyRuleHint = document.getElementById('studyRuleHint');
const ordinaryHint = studyRuleHint.textContent;
let pendingMinutes;
const finishClock = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true
});
const upperSand = document.getElementById('upperSand');
const lowerSand = document.getElementById('lowerSand');

function updateHourglass(timer, displayMs) {
  // The stopwatch starts a new glass each minute. The countdown uses the whole session.
  const countdown = timer.mode === 'countdown';
  const duration = (timer.durationMinutes || 25) * 60000;
  const remaining = countdown ? displayMs / duration : 1 - (displayMs % 60000) / 60000;
  const fraction = Math.max(0, Math.min(1, remaining));
  // Sand levels move faster at the narrow neck and slower near the wide base.
  const upperY = 89 - 46 * Math.sqrt(fraction);
  const lowerY = 149 - 42 * Math.pow(1 - fraction, .7);
  upperSand.style.transform = 'translateY(' + upperY + 'px)';
  lowerSand.style.transform = 'translateY(' + lowerY + 'px)';
  sandClock.classList.toggle('flowing', timer.running && fraction > 0);
}

function selectedTimer() {
  return currentState.timerMode === 'stopwatch' ? currentState.stopwatch : currentState.timer;
}

function updateTimerView() {
  if (!currentState) return;
  const now = Date.now();
  const lock = activeFocusLock(currentState, now);
  const timer = lock ? { ...lock, mode: 'countdown', running: true } : selectedTimer();
  const isCountdown = timer.mode === 'countdown';
  const shieldOn = Boolean(lock || currentState.studyModeEnabled);
  studyModeToggle.checked = shieldOn;
  studyModeToggle.disabled = timerStartPauseBtn.disabled = timerResetBtn.disabled =
    modeStopwatchBtn.disabled = customMinsInput.disabled = Boolean(lock);
  studyRuleHint.textContent = lock ? 'Website edits apply after Focus Lock ends.' : ordinaryHint;
  statusBadge.textContent = lock ? 'Locked' : shieldOn ? 'Study on' : 'Study off';
  statusBadge.className = shieldOn ? 'badge badge-on' : 'badge badge-off';
  startFocusLock.hidden = !isCountdown || timer.running;
  if (lock && lockDialog.open) lockDialog.close();

  modeCountdownBtn.classList.toggle('active', isCountdown);
  modeStopwatchBtn.classList.toggle('active', !isCountdown);
  countdownPresets.hidden = !isCountdown || timer.running;
  finishTime.hidden = !(isCountdown && timer.running && timer.endAt);
  if (!finishTime.hidden) finishTime.textContent = 'Ends at ' + finishClock.format(timer.endAt) + ' IST';

  let displayMs = 0;
  if (isCountdown) {
    if (timer.running && timer.endAt) {
      displayMs = Math.max(0, timer.endAt - now);
    } else if (timer.elapsedBeforePauseMs > 0) {
      const totalMs = (timer.durationMinutes || 25) * 60 * 1000;
      displayMs = Math.max(0, totalMs - timer.elapsedBeforePauseMs);
    } else {
      displayMs = (timer.durationMinutes || 25) * 60 * 1000;
    }
  } else {
    if (timer.running && timer.startedAt) {
      displayMs = (timer.elapsedBeforePauseMs || 0) + (now - timer.startedAt);
    } else {
      displayMs = timer.elapsedBeforePauseMs || 0;
    }
  }

  timerDisplay.textContent = formatDurationMs(lock ? Math.ceil(displayMs / 1000) * 1000 : displayMs);
  timerDisplay.classList.toggle('long', timerDisplay.textContent.length > 5);
  timerStartPauseBtn.textContent = timer.running ? 'Pause' : timer.elapsedBeforePauseMs ? 'Resume' : 'Start';

  updateHourglass(timer, displayMs);
  presetButtons.forEach(btn => btn.setAttribute('aria-pressed', String(Number(btn.dataset.mins) === timer.durationMinutes)));

  if (timer.running) {
    timerStateLabel.textContent = lock ? 'Focus Lock' : isCountdown ? 'Focusing' : 'Counting Up';
    timerStateLabel.className = 'timer-state running';
  } else if (currentState.studyModeEnabled && !timer.elapsedBeforePauseMs) {
    timerStateLabel.textContent = 'Shield on';
    timerStateLabel.className = 'timer-state running';
  } else {
    timerStateLabel.textContent = timer.elapsedBeforePauseMs ? 'Paused' : 'Ready';
    timerStateLabel.className = 'timer-state';
  }
}

function syncAccordions() {
  accordionHeaders.forEach((btn) => {
    const section = btn.dataset.section;
    const isOpen = Boolean(openSections[section]);
    btn.setAttribute('aria-expanded', String(isOpen));
    const arrow = btn.querySelector('.arrow');
    if (arrow) {
      arrow.textContent = isOpen ? '▾' : '▸';
    }
    const body = document.querySelector(`.accordion-body[data-body="${section}"]`);
    if (body) {
      body.hidden = !isOpen;
    }
  });
}

function renderSiteList(sites) {
  siteList.innerHTML = '';
  if (sites.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty-state';
    empty.textContent = 'No allowed websites yet.';
    siteList.appendChild(empty);
    return;
  }

  for (const domain of sites) {
    const li = document.createElement('li');
    li.className = 'site-item';

    const span = document.createElement('span');
    span.className = 'site-name';
    span.textContent = domain;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'remove-btn';
    btn.title = `Remove ${domain}`;
    btn.textContent = '×';
    btn.addEventListener('click', () => removeSite(domain));

    li.appendChild(span);
    li.appendChild(btn);
    siteList.appendChild(li);
  }
}

function renderChannelList(listEl, channels, listName) {
  listEl.innerHTML = '';
  if (channels.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty-state';
    empty.textContent =
      listName === 'allowedChannels'
        ? 'No allowed channels yet.'
        : 'No blocked channels yet.';
    listEl.appendChild(empty);
    return;
  }

  for (const ch of channels) {
    const entry = typeof ch === 'string' ? normalizeChannelInput(ch) : ch;
    if (!entry) continue;

    const li = document.createElement('li');
    li.className = 'site-item';

    const span = document.createElement('span');
    span.className = 'site-name';
    span.textContent = entry.name || entry.key;

    li.appendChild(span);

    if (listName === 'blockedChannels') {
      const unblockBtn = document.createElement('button');
      unblockBtn.type = 'button';
      unblockBtn.className = 'unblock-btn';
      unblockBtn.title = `Unblock ${entry.name || entry.key}`;
      unblockBtn.textContent = 'Unblock';
      unblockBtn.addEventListener('click', () => removeChannel('blockedChannels', entry));
      li.appendChild(unblockBtn);
    } else {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'remove-btn';
      btn.title = `Remove ${entry.name || entry.key}`;
      btn.textContent = '×';
      btn.addEventListener('click', () => removeChannel('allowedChannels', entry));
      li.appendChild(btn);
    }

    listEl.appendChild(li);
  }
}

function renderTimeShields() {
  if (!currentState) return;
  const now = new Date();
  const nowMs = now.getTime();
  const { normalized: caps } = normalizeTimeCapList(currentState.timeCaps, now);
  const tracker = currentState.activeTracker;

  capCount.textContent = String(caps.length);
  capList.innerHTML = '';

  if (caps.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty-state';
    empty.textContent = 'No websites under Time Shield yet.';
    capList.appendChild(empty);
    return;
  }

  for (const cap of caps) {
    const limitMs = (Number(cap.limitMinutes) || 1) * 60000;
    const periodHours = normalizePeriodHours(cap);
    const activeToday = isTimeShieldActiveToday(cap, now);

    let extraMs = 0;
    if (
      activeToday &&
      tracker &&
      tracker.domain &&
      tracker.lastTickAt &&
      normalizeTimeDomain(tracker.domain) === normalizeTimeDomain(cap.domain)
    ) {
      extraMs = Math.max(0, nowMs - tracker.lastTickAt);
    }
    const usedMs = Math.min(limitMs, (cap.usedMs || 0) + extraMs);
    const remainingMs = Math.max(0, limitMs - usedMs);

    const li = document.createElement('li');
    li.className = 'site-item';

    const infoWrap = document.createElement('div');
    infoWrap.className = 'cap-item-info';

    const topLine = document.createElement('span');
    topLine.className = 'site-name';

    const domainEl = document.createElement('strong');
    domainEl.textContent = cap.domain;
    topLine.appendChild(domainEl);

    if (activeToday) {
      const remEl = document.createElement('span');
      remEl.className = `cap-remaining${remainingMs < 60000 ? ' exhausted' : ''}`;
      remEl.textContent = `${formatRemainingShort(remainingMs)}`;
      topLine.appendChild(remEl);
    } else {
      const remEl = document.createElement('span');
      remEl.className = 'cap-remaining';
      remEl.textContent = `${cap.limitMinutes}m limit`;
      topLine.appendChild(remEl);
    }

    const subLine = document.createElement('div');
    subLine.className = 'cap-item-sub';
    const daysText = document.createElement('span');
    daysText.textContent = formatActiveDaysLabel(cap.activeDays) + " · " + cap.limitMinutes + " min every " + periodHours + "h";
    subLine.appendChild(daysText);

    if (!activeToday) {
      const offTag = document.createElement('span');
      offTag.className = 'off-today-tag';
      offTag.textContent = 'Off today';
      subLine.appendChild(offTag);
    }

    infoWrap.appendChild(topLine);
    infoWrap.appendChild(subLine);
    if (activeToday) {
      const bar = document.createElement('progress');
      bar.max = limitMs;
      bar.value = remainingMs;
      bar.setAttribute('aria-label', 'Time left for ' + cap.domain);
      bar.className = remainingMs < 60000 ? 'low' : '';
      infoWrap.appendChild(bar);
    }

    const actions = document.createElement('div');
    actions.className = 'cap-item-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'edit-btn';
    editBtn.title = `Edit ${cap.domain}`;
    editBtn.textContent = '✎';
    editBtn.addEventListener('click', () => enterCapEditMode(cap));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'remove-btn';
    delBtn.title = `Delete ${cap.domain}`;
    delBtn.textContent = '×';
    delBtn.addEventListener('click', () => removeTimeShield(cap.domain));

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);

    li.appendChild(infoWrap);
    li.appendChild(actions);
    capList.appendChild(li);
  }
}

function renderYouTubeSwitches(settings) {
  const enabled = settings.ytShieldEnabled;
  ytFocusToggle.checked = enabled;
  shortsToggle.checked = enabled && settings.blockYouTubeShorts;
  hideBlockedToggle.checked = enabled && settings.hideBlockedVideos;
  shortsToggle.disabled = hideBlockedToggle.disabled = !enabled;
  document.getElementById('ytSubToggles').classList.toggle('disabled', !enabled);
}

function render(settings) {
  currentState = settings;

  renderYouTubeSwitches(settings);


  ytBadge.textContent = settings.ytShieldEnabled ? 'YouTube on' : 'YouTube off';
  ytBadge.className = `badge ${settings.ytShieldEnabled ? 'badge-yt-on' : 'badge-off'}`;

  if (document.activeElement !== customMinsInput) customMinsInput.value = String(settings.timer.durationMinutes || 25);

  scheduleEnabledToggle.checked = Boolean(settings.schedule.enabled);
  scheduleStartInput.value = settings.schedule.startTime || '09:00';
  scheduleEndInput.value = settings.schedule.endTime || '12:00';
  const isOnce = settings.schedule.repeat === 'once';
  repeatEverydayBtn.classList.toggle('active', !isOnce);
  repeatOnceBtn.classList.toggle('active', isOnce);

  siteCount.textContent = String(settings.allowedSites.length);
  allowedChCount.textContent = String(settings.allowedChannels.length);
  blockedChCount.textContent = String(settings.blockedChannels.length);

  renderSiteList(settings.allowedSites);
  renderChannelList(allowedChList, settings.allowedChannels, 'allowedChannels');
  renderChannelList(blockedChList, settings.blockedChannels, 'blockedChannels');
  renderTimeShields();
  syncAccordions();
  updateAllowCurrentButton();
  updateTimerView();
}

function updateAllowCurrentButton() {
  if (!activeTabDomain) {
    allowCurrentBtn.disabled = true;
    allowCurrentBtn.textContent = '+ Allow current site';
    return;
  }
  const alreadyAllowed = currentState?.allowedSites?.some(
    (d) => normalizeDomain(d) === activeTabDomain
  );
  if (alreadyAllowed) {
    allowCurrentBtn.disabled = true;
    allowCurrentBtn.textContent = '✓ Allowed';
  } else {
    allowCurrentBtn.disabled = false;
    allowCurrentBtn.textContent = `+ Allow ${activeTabDomain}`;
  }
}

async function addDomain(rawValue) {
  const domain = normalizeDomain(rawValue);
  if (!domain || !domain.includes('.')) {
    showFeedback(feedbackMsg, 'Enter a valid domain (e.g. wikipedia.org)');
    return;
  }
  const existing = currentState.allowedSites.map(normalizeDomain);
  if (existing.includes(domain)) {
    showFeedback(feedbackMsg, `${domain} is already allowed`, true);
    return;
  }
  const updated = await saveSettings({
    allowedSites: [...currentState.allowedSites, domain]
  });
  render(updated);
  showFeedback(feedbackMsg, `Added ${domain}`, true);
}

async function removeSite(domain) {
  const nextSites = currentState.allowedSites.filter((item) => item !== domain);
  const updated = await saveSettings({ allowedSites: nextSites });
  render(updated);
}

async function removeChannel(listName, entry) {
  const next = (currentState[listName] || []).filter(
    (item) => !isChannelInList(entry, [item])
  );
  const updated = await saveSettings({ [listName]: next });
  render(updated);
}

async function saveTimeShieldEntry(rawDomain, minutes, periodHoursRaw) {
  const domain = normalizeTimeDomain(rawDomain);
  if (!domain || !domain.includes('.')) {
    showFeedback(capFeedbackMsg, 'Enter a valid domain (e.g. instagram.com)');
    return;
  }

  const activeDays = normalizeActiveDays(selectedDays);
  const limitMinutes = Math.min(1440, Math.max(1, Number(minutes) || 10));
  const periodHours = normalizePeriodHours({ periodHours: Number(periodHoursRaw) });
  const now = new Date();
  const windowKey = getTimeWindowKey(periodHours, now);

  const existingCaps = currentState.timeCaps || [];
  const prevMatch = existingCaps.find(
    (c) => normalizeTimeDomain(c.domain) === (editingCapDomain ? normalizeTimeDomain(editingCapDomain) : domain)
  );

  // Preserve usedMs if same domain and same reset window
  const preserveUsedMs =
    prevMatch &&
    normalizeTimeDomain(prevMatch.domain) === domain &&
    prevMatch.windowKey === windowKey
      ? Math.min(limitMinutes * 60000, prevMatch.usedMs || 0)
      : 0;

  const filtered = existingCaps.filter((c) => {
    const d = normalizeTimeDomain(c.domain);
    if (d === domain) return false;
    if (editingCapDomain && d === normalizeTimeDomain(editingCapDomain)) return false;
    return true;
  });

  const nextCaps = [
    ...filtered,
    {
      domain,
      limitMinutes,
      periodHours,
      activeDays,
      usedMs: preserveUsedMs,
      windowKey
    }
  ];

  const wasEditing = Boolean(editingCapDomain);
  const updated = await saveSettings({ timeCaps: nextCaps });
  resetCapFormToAddMode();
  render(updated);

  try {
    await chrome.runtime.sendMessage({ type: 'REFRESH_TIME_SHIELD_TABS' });
  } catch {
    // Background storage listener also refreshes tabs
  }

  showFeedback(
    capFeedbackMsg,
    `${wasEditing ? 'Updated' : 'Time Shield set:'} ${domain} (${limitMinutes}m / ${periodHours}h)`,
    true
  );
}

async function removeTimeShield(domain) {
  if (editingCapDomain && normalizeTimeDomain(editingCapDomain) === normalizeTimeDomain(domain)) {
    resetCapFormToAddMode();
  }
  const nextCaps = (currentState.timeCaps || []).filter(
    (c) => normalizeTimeDomain(c.domain) !== normalizeTimeDomain(domain)
  );
  const updated = await saveSettings({ timeCaps: nextCaps });
  render(updated);
}

async function detectActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || isExemptUrl(tab.url)) {
      activeTabDomain = '';
    } else {
      const parsed = new URL(tab.url);
      activeTabDomain = parsed.hostname.toLowerCase().replace(/^www\./, '');
    }
  } catch {
    activeTabDomain = '';
  }
  updateAllowCurrentButton();
}

async function updateScheduleFromInputs(overrides = {}) {
  const startTime = scheduleStartInput.value || '09:00';
  const endTime = scheduleEndInput.value || '12:00';
  const repeat = overrides.repeat ?? currentState.schedule.repeat ?? 'everyday';
  const enabled = overrides.enabled ?? scheduleEnabledToggle.checked;

  let onceDate = currentState.schedule.onceDate || '';
  if (repeat === 'once' && enabled) {
    const now = new Date();
    const ist = getIstParts(now);
    const startMins = parseTimeToMinutes(startTime);
    const endMins = parseTimeToMinutes(endTime);
    let targetDate = now;
    if (startMins !== null && endMins !== null && startMins < endMins && ist.minutesOfDay >= endMins) {
      targetDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    }
    onceDate = formatIstDate(targetDate);
  }

  const updated = await saveSettings({
    schedule: {
      enabled,
      startTime,
      endTime,
      repeat,
      onceDate
    }
  });
  render(updated);
}

// Event Listeners
segmentedSlider.addEventListener('keydown', event => {
  const tabs = [tabFocusBtn, tabYtBtn, tabTimeCapBtn];
  const index = tabs.indexOf(event.target);
  if (index < 0 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  next.focus();
  next.click();
});

tabFocusBtn.addEventListener('click', () => switchPanel('focus'));
tabYtBtn.addEventListener('click', () => switchPanel('youtube'));
tabTimeCapBtn.addEventListener('click', () => switchPanel('timecap'));

accordionHeaders.forEach((btn) => {
  btn.addEventListener('click', () => {
    const section = btn.dataset.section;
    openSections[section] = !openSections[section];
    syncAccordions();
  });
});

dayPillButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const day = btn.dataset.day;
    if (selectedDays.includes(day)) {
      if (selectedDays.length === 1) return; // Require at least 1 active day
      selectedDays = selectedDays.filter((d) => d !== day);
    } else {
      selectedDays = DAYS_OF_WEEK.filter((d) => d === day || selectedDays.includes(d));
    }
    syncDayPillsUI();
  });
});

capEverydayBtn.addEventListener('click', () => {
  selectedDays = [...DAYS_OF_WEEK];
  syncDayPillsUI();
});

capCancelEditBtn.addEventListener('click', () => {
  resetCapFormToAddMode();
});

studyModeToggle.addEventListener('change', async () => {
  if (activeFocusLock(currentState)) return updateTimerView();
  const updated = await saveSettings({ studyModeEnabled: studyModeToggle.checked });
  render(updated);
});

ytFocusToggle.addEventListener('change', async () => {
  // Re-enabling the shield unlocks the switches without restoring old filters.
  const patch = {
    ytShieldEnabled: ytFocusToggle.checked,
    blockYouTubeShorts: false,
    hideBlockedVideos: false
  };
  renderYouTubeSwitches(patch);
  render(await saveSettings(patch));
});

hideBlockedToggle.addEventListener('change', async () => {
  if (!ytFocusToggle.checked) return renderYouTubeSwitches({ ytShieldEnabled: false });
  render(await saveSettings({ hideBlockedVideos: hideBlockedToggle.checked }));
});

shortsToggle.addEventListener('change', async () => {
  if (!ytFocusToggle.checked) return renderYouTubeSwitches({ ytShieldEnabled: false });
  const updated = await saveSettings({ blockYouTubeShorts: shortsToggle.checked });
  render(updated);
});

addSiteForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = siteInput.value;
  if (!value.trim()) return;
  await addDomain(value);
  siteInput.value = '';
});

allowCurrentBtn.addEventListener('click', async () => {
  if (activeTabDomain) {
    await addDomain(activeTabDomain);
  }
});

addCapForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const raw = capDomainInput.value;
  if (!raw.trim()) return;
  await saveTimeShieldEntry(raw, capMinutesInput.value, capPeriodSelect.value);
});

// Timer events
startFocusLock.addEventListener('click', () => {
  if (activeFocusLock(currentState) || currentState.timer.running) return;
  if (!customMinsInput.reportValidity()) return;
  pendingMinutes = Number(customMinsInput.value) || currentState.timer.durationMinutes;
  document.getElementById('lockDuration').textContent =
    pendingMinutes + (pendingMinutes === 1 ? ' minute' : ' minutes');
  lockError.textContent = '';
  lockDialog.showModal();
});

confirmLock.addEventListener('click', async () => {
  if (!lockDialog.open || confirmLock.disabled) return;
  confirmLock.disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({ type: 'START_FOCUS_LOCK', minutes: pendingMinutes });
    if (!result?.ok) throw new Error(result?.error || 'Could not start Focus Lock.');
    lockDialog.close();
    render(await getSettings());
  } catch (error) {
    lockError.textContent = error.message;
  } finally {
    confirmLock.disabled = false;
  }
});

async function selectTimerMode(timerMode) {
  if (activeFocusLock(currentState)) return;
  if (currentState.timerMode !== timerMode) render(await saveSettings({ timerMode }));
}

modeCountdownBtn.addEventListener('click', () => selectTimerMode('countdown'));
modeStopwatchBtn.addEventListener('click', () => selectTimerMode('stopwatch'));

presetButtons.forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (activeFocusLock(currentState)) return;
    const mins = Math.max(1, Number(btn.dataset.mins) || 25);
    const updated = await saveSettings({
      timer: {
        durationMinutes: mins,
        elapsedBeforePauseMs: 0
      }
    });
    render(updated);
  });
});

customMinsInput.addEventListener('change', async () => {
  if (activeFocusLock(currentState)) return;
  const mins = Math.min(360, Math.max(1, Number(customMinsInput.value) || 25));
  const updated = await saveSettings({
    timer: {
      durationMinutes: mins,
      elapsedBeforePauseMs: 0
    }
  });
  render(updated);
});

timerStartPauseBtn.addEventListener('click', async () => {
  if (activeFocusLock(currentState)) return;
  const timer = selectedTimer();
  const now = Date.now();

  if (timer.running) {
    const elapsed =
      (timer.elapsedBeforePauseMs || 0) + (timer.startedAt ? now - timer.startedAt : 0);
    const updated = await saveSettings({
      [timer.mode === 'stopwatch' ? 'stopwatch' : 'timer']: {
        running: false,
        startedAt: null,
        endAt: null,
        elapsedBeforePauseMs: elapsed
      }
    });
    render(updated);
    return;
  }

  if (timer.mode === 'countdown') {
    const totalMs = (timer.durationMinutes || 25) * 60 * 1000;
    const remainingMs = Math.max(1000, totalMs - (timer.elapsedBeforePauseMs || 0));
    const updated = await saveSettings({
      studyModeEnabled: true,
      timer: {
        running: true,
        startedAt: now,
        endAt: now + remainingMs
      }
    });
    render(updated);
  } else {
    const updated = await saveSettings({
      stopwatch: {
        running: true,
        startedAt: now,
        endAt: null
      }
    });
    render(updated);
  }
});

timerResetBtn.addEventListener('click', async () => {
  if (activeFocusLock(currentState)) return;
  const updated = await saveSettings({
    [currentState.timerMode === 'stopwatch' ? 'stopwatch' : 'timer']: {
      running: false,
      startedAt: null,
      endAt: null,
      elapsedBeforePauseMs: 0
    }
  });
  render(updated);
});

// Schedule events
scheduleEnabledToggle.addEventListener('change', () => updateScheduleFromInputs());
scheduleStartInput.addEventListener('change', () => updateScheduleFromInputs());
scheduleEndInput.addEventListener('change', () => updateScheduleFromInputs());
repeatEverydayBtn.addEventListener('click', () => updateScheduleFromInputs({ repeat: 'everyday' }));
repeatOnceBtn.addEventListener('click', () => updateScheduleFromInputs({ repeat: 'once' }));

chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'local') {
    getSettings().then(render);
  }
});

async function init() {
  const manifest = chrome.runtime.getManifest();
  document.getElementById('timerVersion').textContent = 'v' + manifest.version;
  chrome.permissions.contains({ origins: manifest.host_permissions }).then((granted) => {
    document.getElementById('timerAccess').hidden = granted;
  });
  switchPanel('focus');
  syncDayPillsUI();
  try {
    await chrome.runtime.sendMessage({ type: 'FLUSH_TIME_CAPS' });
  } catch {
    // Ignore if worker waking up
  }
  let settings = await getSettings();
  // Older versions stored the stopwatch in the countdown slot.
  if (settings.timer.mode === 'stopwatch') {
    settings = await saveSettings({
      timerMode: 'stopwatch',
      stopwatch: settings.timer,
      timer: { ...DEFAULT_TIMER, durationMinutes: settings.timer.durationMinutes }
    });
  }
  render(settings);
  await detectActiveTab();

  if (uiTickInterval) clearInterval(uiTickInterval);
  uiTickInterval = setInterval(() => {
    updateTimerView();
    renderTimeShields();
  }, 500);
}

init();
