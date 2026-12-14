// A single soft strike with a short, fading pair of overtones.
async function ring() {
  const audio = new AudioContext();
  try {
    await audio.resume();
    const start = audio.currentTime + 0.02;
    const tones = [[880, 0.14, 1.15], [1764, 0.048, 0.68], [2330, 0.019, 0.34]];
    await Promise.all(tones.map(([frequency, volume, decay]) => {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.00001, start + decay);
      tone.connect(gain).connect(audio.destination);
      const ended = new Promise(resolve => { tone.onended = resolve; });
      tone.start(start);
      tone.stop(start + decay);
      return ended;
    }));
  } finally {
    await audio.close();
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== 'RING_TIMER_BELL' || sender.id !== chrome.runtime.id || sender.tab) return;
  ring().then(() => respond({ ok: true }), error => respond({ error: error.message }));
  return true;
});
