# Study Shield (Manifest V3 Extension)

A lightweight focus extension for **Microsoft Edge** and **Google Chrome**.

## Features
- **Study Shield**:
  - **Allowed Websites**: Blocks websites outside your Allowed Websites list by redirecting them to `blocked.html`. Automatically allows `youtube.com` and `youtu.be` while **YouTube Shield** is ON.
  - **Study Timer & Sand Clock**: Countdown and Stopwatch modes with an animated hourglass.
  - **Time Schedule (IST)**: **From – To** (**Everyday** or **Once**) evaluated on Indian Standard Time (`Asia/Kolkata`) via `chrome.alarms` even when the popup is closed.
- **YouTube Shield** (independent of Study Shield):
  - **Block YouTube Shorts**: Hides Shorts shelves/buttons and redirects `/shorts/*` URLs.
  - **Channel Prompt & Feed Filtering**: Pauses unclassified `/watch` videos and asks *"Is this video Productive or Distracting?"* (**Productive** saves to **Allowed Channels** and resumes; **Distracting** saves to **Blocked Channels**, redirects to `https://www.youtube.com/`, and hides that channel's videos from Home, Search, and Up Next). Manage **Allowed Channels** and **Blocked Channels** inside the YouTube Shield panel.
- **Time Shield** (independent of Study Shield):
  - Set active browsing limits per domain with reset intervals of **1h, 2h, 4h, 6h, 12h, or 24h (Daily)** aligned to IST (`Asia/Kolkata`).
  - Choose **Active Days** (`M–S` or `Everyday`) per website and edit (`✎`) or delete (`×`) rules anytime.
  - Displays a subtle floating Shadow DOM countdown pill (`⏳ MM:SS left`) ONLY on websites added to Time Shield when active today (IST), pauses when the tab is hidden or minimized, turns amber/red under 1 minute, and redirects to `blocked.html` (`"Time Shield limit reached — resets in X mins"`) when the limit is reached.
- **Never Blocks Local Files, Internal Pages, or PDFs**:
  - Always ignores `file:///`, `edge://`, `chrome://`, `extension://`, `chrome-extension://`, `about:`, `blob:`, `data:`, and PDF URLs/tabs.
