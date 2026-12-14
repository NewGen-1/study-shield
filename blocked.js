import { studyRules, isUrlAllowed, getMsUntilReset, getSettings, normalizePeriodHours } from './shared.js';

const statusPill = document.getElementById('statusPill');
const pageTitle = document.getElementById('pageTitle');
const pageDesc = document.getElementById('pageDesc');
const blockedUrlBox = document.getElementById('blockedUrlBox');
const newTabBtn = document.getElementById('newTabBtn');
const openFileBtn = document.getElementById('openFileBtn');
const allowedChips = document.getElementById('allowedChips');

const params = new URLSearchParams(location.search);
const blockedUrl = params.get('url');
const reason = params.get('reason');
const capDomain = params.get('domain');
const periodHours = normalizePeriodHours({
  periodHours: Number(params.get('periodHours')),
  period: params.get('period')
});

function formatResetMessage(hours) {
  const ms = getMsUntilReset(hours, new Date());
  const totalMins = Math.max(1, Math.ceil(ms / 60000));
  if (totalMins < 60) {
    return `${totalMins} min${totalMins === 1 ? '' : 's'}`;
  }
  const hrs = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

if (reason === 'timecap') {
  statusPill.textContent = 'TIME SHIELD REACHED';
  statusPill.style.color = '#cbe0fa';
  statusPill.style.background = '#29384b';
  pageTitle.textContent = capDomain ? `${capDomain} Limit Reached` : 'Time Shield Limit Reached';
  pageDesc.textContent = `Time Shield limit reached — resets in ${formatResetMessage(periodHours)}.`;
}

if (blockedUrl) {
  try {
    const parsed = new URL(blockedUrl);
    blockedUrlBox.textContent = `${parsed.hostname}${parsed.pathname !== '/' ? parsed.pathname : ''}`;
  } catch {
    blockedUrlBox.textContent = blockedUrl;
  }
} else {
  blockedUrlBox.style.display = 'none';
}

newTabBtn.addEventListener('click', () => {
  chrome.tabs.create({});
  window.close();
});

openFileBtn.addEventListener('click', () => {
  location.href = chrome.runtime.getURL('viewer.html');
});

async function renderAllowedSites() {
  const settings = await getSettings();
  const rules = studyRules(settings);
  const allowedSites = rules.allowedSites.filter(site =>
    isUrlAllowed('https://' + site, rules.allowedSites, rules.ytShieldEnabled));
  allowedChips.innerHTML = '';

  if (!allowedSites || allowedSites.length === 0) {
    const msg = document.createElement('span');
    msg.style.color = '#a1aaba';
    msg.style.fontSize = '12px';
    msg.textContent = 'No allowed websites configured yet. Add domains from the Study Shield popup.';
    allowedChips.appendChild(msg);
    return;
  }

  for (const site of allowedSites) {
    const a = document.createElement('a');
    a.className = 'chip';
    a.href = `https://${site}`;
    a.textContent = site;
    allowedChips.appendChild(a);
  }
}

renderAllowedSites();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.focusLock || changes.allowedSites || changes.ytShieldEnabled)) renderAllowedSites();
});
