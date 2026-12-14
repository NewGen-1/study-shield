export const TIME_SHIELD_PERIODS = [1, 2, 4, 6, 12, 24];
export const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const DEFAULT_SCHEDULE = {
  enabled: false,
  startTime: '09:00',
  endTime: '12:00',
  repeat: 'everyday', // 'everyday' | 'once'
  onceDate: '',
  wasActive: false
};

export const DEFAULT_TIMER = {
  mode: 'countdown', // 'countdown' | 'stopwatch'
  durationMinutes: 25,
  running: false,
  startedAt: null,
  elapsedBeforePauseMs: 0,
  endAt: null
};

export const DEFAULT_SETTINGS = {
  focusLock: null,
  studyModeEnabled: false,
  allowedSites: [
    'wikipedia.org',
    'scholar.google.com',
    'docs.google.com'
  ],

  // Independent YouTube Shield settings
  ytShieldEnabled: true,
  blockYouTubeShorts: true,
  hideBlockedVideos: true,
  allowedChannels: [],
  blockedChannels: [],

  // Time Shield (Website Time Limits)
  timeCaps: [],
  activeTracker: null,

  // Study Timer & Daily Schedule
  timerMode: "countdown",
  timer: { ...DEFAULT_TIMER },
  stopwatch: { ...DEFAULT_TIMER, mode: "stopwatch" },
  schedule: { ...DEFAULT_SCHEDULE }
};

const EXEMPT_PREFIXES = [
  'file://',
  'view-source:file://',
  'edge://',
  'chrome://',
  'extension://',
  'chrome-extension://',
  'about:',
  'devtools://',
  'brave://',
  'opera://',
  'vivaldi://',
  'chrome-search://',
  'blob:',
  'data:',
  'javascript:'
];

const IST_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
});

const IST_WEEKDAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  weekday: 'short'
});

export function getIstWeekday(date = new Date()) {
  return IST_WEEKDAY_FORMATTER.format(date); // 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun'
}

export function normalizeActiveDays(activeDays) {
  if (!Array.isArray(activeDays) || activeDays.length === 0) {
    return [...DAYS_OF_WEEK];
  }
  const set = new Set(activeDays);
  const ordered = DAYS_OF_WEEK.filter((d) => set.has(d));
  return ordered.length > 0 ? ordered : [...DAYS_OF_WEEK];
}

export function isTimeShieldActiveToday(cap, now = new Date()) {
  if (!cap) return false;
  const days = Array.isArray(cap.activeDays) && cap.activeDays.length > 0
    ? cap.activeDays
    : DAYS_OF_WEEK;
  return days.includes(getIstWeekday(now));
}

export function formatActiveDaysLabel(activeDays) {
  const days = normalizeActiveDays(activeDays);
  if (days.length === 7) return 'Everyday';
  const joined = days.join(',');
  if (joined === 'Mon,Tue,Wed,Thu,Fri') return 'Mon–Fri';
  if (joined === 'Sat,Sun') return 'Sat–Sun';
  return days.join(', ');
}

/**
 * Central IST (Asia/Kolkata, UTC+05:30) date/time breakdown.
 */
export function getIstParts(date = new Date()) {
  const parts = IST_FORMATTER.formatToParts(date);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const second = Number(map.second);
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateStr,
    minutesOfDay: hour * 60 + minute
  };
}

export function formatIstDate(date = new Date()) {
  return getIstParts(date).dateStr;
}

export function getPreviousIstDateStr(date = new Date()) {
  return formatIstDate(new Date(date.getTime() - 24 * 60 * 60 * 1000));
}

export function normalizePeriodHours(cap) {
  if (cap && TIME_SHIELD_PERIODS.includes(Number(cap.periodHours))) {
    return Number(cap.periodHours);
  }
  if (cap && cap.period === 'day') return 24;
  return 1;
}

export function getTimeWindowKey(periodHours = 1, now = new Date()) {
  const hours = TIME_SHIELD_PERIODS.includes(Number(periodHours)) ? Number(periodHours) : 1;
  const ist = getIstParts(now);
  const bucket = Math.floor(ist.hour / hours);
  return `${ist.dateStr}#${hours}h#${bucket}`;
}

export function getMsUntilReset(periodHours = 1, now = new Date()) {
  const hours = TIME_SHIELD_PERIODS.includes(Number(periodHours)) ? Number(periodHours) : 1;
  const ist = getIstParts(now);
  const bucket = Math.floor(ist.hour / hours);
  const nextBoundaryHour = (bucket + 1) * hours;
  const hoursLeft = nextBoundaryHour - ist.hour;
  const ms =
    hoursLeft * 3600000 -
    ist.minute * 60000 -
    ist.second * 1000 -
    now.getMilliseconds();
  return Math.max(1000, ms);
}

/**
 * Normalize a user-entered site/domain string into a clean rule.
 */
export function normalizeDomain(input) {
  if (!input || typeof input !== 'string') return '';
  let value = input.trim().toLowerCase();
  if (!value) return '';
  value = value.replace(/^https?:\/\//, '');
  value = value.replace(/^www\./, '');
  value = value.split('#')[0].split('?')[0];
  value = value.replace(/\/+$/, '');
  return value;
}

/**
 * Normalize a channel name, @handle, or YouTube channel URL for matching.
 */
export function normalizeChannelInput(input) {
  if (!input || typeof input !== 'string') return null;
  const raw = input.trim();
  if (!raw) return null;

  let handle = '';
  let name = raw;

  try {
    if (/^https?:\/\//i.test(raw)) {
      const u = new URL(raw);
      const path = u.pathname.replace(/\/+$/, '');
      if (path.startsWith('/@')) {
        handle = path.slice(1).toLowerCase();
        name = path.slice(2);
      } else if (path.startsWith('/channel/') || path.startsWith('/c/') || path.startsWith('/user/')) {
        handle = path.toLowerCase();
        name = path.split('/').pop() || raw;
      }
    }
  } catch {
    // Plain name or @handle
  }

  if (!handle && raw.startsWith('@')) {
    handle = raw.toLowerCase();
    name = raw.slice(1);
  }

  const key = (handle || name).toLowerCase().replace(/^@/, '').trim();
  if (!key) return null;

  return {
    key,
    name: name.trim() || key,
    handle: handle || (raw.startsWith('@') ? raw.toLowerCase() : '')
  };
}

/**
 * Check if a YouTube channel ({ name, handle }) matches any item in a channel list.
 */
export function isChannelInList(channel, list = []) {
  if (!channel || !Array.isArray(list) || list.length === 0) return false;
  const cName = (channel.name || '').toLowerCase().replace(/^@/, '').trim();
  const cHandle = (channel.handle || '').toLowerCase().replace(/^@/, '').trim();
  const cPath = (channel.path || '').toLowerCase().replace(/\/+$/, '').trim();

  for (const item of list) {
    if (!item) continue;
    const entry = typeof item === 'string' ? normalizeChannelInput(item) : item;
    if (!entry) continue;

    const eKey = (entry.key || '').toLowerCase().replace(/^@/, '').trim();
    const eName = (entry.name || '').toLowerCase().replace(/^@/, '').trim();
    const eHandle = (entry.handle || '').toLowerCase().replace(/^@/, '').trim();
    const ePath = (entry.path || '').toLowerCase().replace(/\/+$/, '').trim();

    if (cPath && ePath && (cPath === ePath || cPath.startsWith(ePath + '/'))) {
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

/**
 * Return true if the URL points to a PDF document or PDF viewer.
 */
export function isPdfUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase();

  if (lower.includes('mhjfbmdgcfjbbpaeojofohoefgiehjai')) {
    return true;
  }

  try {
    const parsed = new URL(url);
    const path = parsed.pathname.toLowerCase();
    if (path.endsWith('.pdf') || path.includes('/pdf/') || path.endsWith('/pdf')) {
      return true;
    }
    for (const [, val] of parsed.searchParams.entries()) {
      if (val.toLowerCase().endsWith('.pdf')) {
        return true;
      }
    }
  } catch {
    if (/\.pdf($|[?#&])/i.test(lower)) {
      return true;
    }
  }

  return false;
}

/**
 * Always ignore and never block local files, internal browser pages, or PDFs.
 */
export function isExemptUrl(url) {
  if (!url || typeof url !== 'string') return true;
  const lower = url.toLowerCase().trim();
  if (!lower) return true;

  for (const prefix of EXEMPT_PREFIXES) {
    if (lower.startsWith(prefix)) {
      return true;
    }
  }

  if (isPdfUrl(url)) {
    return true;
  }

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }

  // Edge reports its built-in New Tab document as an HTTPS navigation
  // while the tab itself still shows edge://newtab/. Keep other MSN pages subject to rules.
  if (parsed.origin === 'https://ntp.msn.com' && /^\/edge\/ntp\/?$/.test(parsed.pathname)) {
    return true;
  }
  return parsed.protocol !== 'http:' && parsed.protocol !== 'https:';
}

export function isYouTubeHost(hostname) {
  const h = (hostname || '').toLowerCase().replace(/\.$/, '');
  return ['youtube.com', 'youtu.be', 'youtube-nocookie.com'].some(
    domain => h === domain || h.endsWith('.' + domain)
  );
}

/**
 * Check whether an http/https URL matches any rule in allowedSites,
 * or is YouTube while YouTube Shield is enabled.
 */
export function isUrlAllowed(url, allowedSites = [], ytShieldEnabled = false) {
  if (isExemptUrl(url)) return true;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
  // A saved site or path must never grant unfiltered YouTube access.
  if (isYouTubeHost(hostname)) return Boolean(ytShieldEnabled);

  const pathname = parsed.pathname.toLowerCase();

  for (const rawRule of allowedSites) {
    const rule = normalizeDomain(rawRule);
    if (!rule) continue;

    if (rule.includes('/')) {
      const slashIndex = rule.indexOf('/');
      const ruleHost = rule.slice(0, slashIndex);
      const rulePath = rule.slice(slashIndex);
      const hostMatches = hostname === ruleHost || hostname.endsWith('.' + ruleHost);
      if (hostMatches && pathname.startsWith(rulePath)) {
        return true;
      }
    } else {
      if (hostname === rule || hostname.endsWith('.' + rule)) {
        return true;
      }
    }
  }

  return false;
}

export function normalizeTimeDomain(input) {
  if (typeof input !== 'string' || !input.trim()) return '';
  try {
    const value = input.trim().replace(/^https?:\/\//i, '');
    return new URL('https://' + value).hostname.replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return '';
  }
}

export function findMatchingTimeCap(url, timeCaps = []) {
  if (!Array.isArray(timeCaps) || timeCaps.length === 0) return null;
  if (isExemptUrl(url)) return null;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  const hostname = normalizeTimeDomain(parsed.hostname);
  for (const cap of timeCaps) {
    if (!cap || !cap.domain) continue;
    const rule = normalizeTimeDomain(cap.domain);
    if (!rule) continue;
    if (hostname === rule || hostname.endsWith('.' + rule)) {
      return cap;
    }
  }
  return null;
}

export function normalizeTimeCapList(timeCaps = [], now = new Date()) {
  let changed = false;
  const normalized = timeCaps.map((cap) => {
    const periodHours = normalizePeriodHours(cap);
    const currentKey = getTimeWindowKey(periodHours, now);
    const activeDays = normalizeActiveDays(cap.activeDays);
    const daysDiffer =
      !Array.isArray(cap.activeDays) ||
      cap.activeDays.length !== activeDays.length ||
      cap.activeDays.some((d, idx) => d !== activeDays[idx]);

    if (cap.windowKey !== currentKey || cap.periodHours !== periodHours || daysDiffer) {
      changed = true;
      return {
        domain: cap.domain,
        limitMinutes: Number(cap.limitMinutes) || 10,
        periodHours,
        activeDays,
        usedMs: cap.windowKey === currentKey ? (cap.usedMs || 0) : 0,
        windowKey: currentKey
      };
    }
    return cap;
  });
  return { normalized, changed };
}

export function parseTimeToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string' || !hhmm.includes(':')) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/**
 * Evaluate Study Shield schedule strictly in IST (Asia/Kolkata).
 */
export function isScheduleActiveAt(schedule, now = new Date()) {
  if (!schedule || !schedule.enabled) return false;
  const startMins = parseTimeToMinutes(schedule.startTime);
  const endMins = parseTimeToMinutes(schedule.endTime);
  if (startMins === null || endMins === null || startMins === endMins) return false;

  const ist = getIstParts(now);
  const currentMins = ist.minutesOfDay;
  const inWindow =
    startMins < endMins
      ? currentMins >= startMins && currentMins < endMins
      : currentMins >= startMins || currentMins < endMins;

  if (!inWindow) return false;

  if (schedule.repeat === 'once' && schedule.onceDate) {
    if (startMins < endMins) {
      return ist.dateStr === schedule.onceDate;
    }
    const yestStr = getPreviousIstDateStr(now);
    if (currentMins >= startMins) return ist.dateStr === schedule.onceDate;
    return yestStr === schedule.onceDate;
  }

  return true;
}

/**
 * Compute the next epoch timestamp (ms) when an IST HH:MM occurs strictly after `now`.
 */
export function getNextIstTimeOccurrenceMs(hhmm, now = new Date()) {
  const targetMins = parseTimeToMinutes(hhmm);
  if (targetMins === null) return null;
  const ist = getIstParts(now);
  let deltaMins = targetMins - ist.minutesOfDay;
  if (deltaMins < 0 || (deltaMins === 0 && ist.second >= 0)) {
    deltaMins += 24 * 60;
  }
  return (
    now.getTime() +
    deltaMins * 60000 -
    ist.second * 1000 -
    now.getMilliseconds()
  );
}

// Use the deadline on every navigation, even if Edge delivers an alarm late.
export function activeFocusLock(settings, now = Date.now()) {
  const lock = settings?.focusLock;
  return lock && lock.endAt > now ? lock : null;
}

export function studyRules(settings) {
  const lock = activeFocusLock(settings);
  if (!lock) return settings;
  // A lock can lose YouTube access when filtering stops, but cannot gain new access.
  return { ...lock, ytShieldEnabled: lock.ytShieldEnabled && settings.ytShieldEnabled };
}

export async function getSettings() {
  const data = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return {
    focusLock: data.focusLock ?? null,
    studyModeEnabled: Boolean(data.studyModeEnabled),
    allowedSites: Array.isArray(data.allowedSites) ? data.allowedSites : [...DEFAULT_SETTINGS.allowedSites],
    ytShieldEnabled: Boolean(data.ytShieldEnabled),
    blockYouTubeShorts: Boolean(data.ytShieldEnabled && data.blockYouTubeShorts),
    hideBlockedVideos: Boolean(data.ytShieldEnabled && data.hideBlockedVideos !== false),
    allowedChannels: Array.isArray(data.allowedChannels) ? data.allowedChannels : [],
    blockedChannels: Array.isArray(data.blockedChannels) ? data.blockedChannels : [],
    timeCaps: Array.isArray(data.timeCaps) ? data.timeCaps : [],
    activeTracker: data.activeTracker || null,
    timerMode: data.timerMode === 'stopwatch' ? 'stopwatch' : 'countdown',
    stopwatch: { ...DEFAULT_SETTINGS.stopwatch, ...data.stopwatch },
    timer: {
      ...DEFAULT_TIMER,
      ...(data.timer || {})
    },
    schedule: {
      ...DEFAULT_SCHEDULE,
      ...(data.schedule || {})
    }
  };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = {
    ...current,
    ...partial,
    stopwatch: partial.stopwatch ? { ...current.stopwatch, ...partial.stopwatch } : current.stopwatch,
    timer: partial.timer ? { ...current.timer, ...partial.timer } : current.timer,
    schedule: partial.schedule ? { ...current.schedule, ...partial.schedule } : current.schedule
  };
  // Unrelated timer or popup updates must not overwrite a new channel decision.
  const patch = { ...partial };
  if (partial.stopwatch) patch.stopwatch = next.stopwatch;
  if (partial.timer) patch.timer = next.timer;
  if (partial.schedule) patch.schedule = next.schedule;
  await chrome.storage.local.set(patch);
  return next;
}
