(() => {
  function getWatchKey() {
    const v = new URLSearchParams(location.search).get('v');
    return v ? `/watch?v=${v}` : location.pathname + location.search;
  }

  const root = document.documentElement;
  if (root && location.pathname === '/watch' && root.dataset.studyShieldHold === undefined) {
    root.dataset.studyShieldHold = '1';
  }

  const origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    const r = document.documentElement;
    if (location.pathname === '/watch' && r && r.dataset.studyShieldHold === '1') {
      r.dataset.studyShieldPlayPending = '1';
      try {
        this.autoplay = false;
        this.pause();
      } catch {
        // Ignore
      }
      return Promise.resolve();
    }
    return origPlay.apply(this, args);
  };

  function wrapHistory(methodName) {
    const orig = history[methodName];
    history[methodName] = function (...args) {
      const result = orig.apply(this, args);
      const r = document.documentElement;
      if (r) {
        if (location.pathname === '/watch' && r.dataset.studyShieldFiltering !== '0') {
          if (r.dataset.studyShieldApproved !== getWatchKey()) {
            r.dataset.studyShieldHold = '1';
          }
        } else {
          r.dataset.studyShieldHold = '0';
        }
      }
      window.dispatchEvent(new Event('study-shield-url-change'));
      return result;
    };
  }

  wrapHistory('pushState');
  wrapHistory('replaceState');
})();
