// Small synthesised sounds, so there are no audio files to load.
let ctx;
let muted = localStorage.getItem('muted') === '1';
const NOTES = {
  join: [[520, 0, .08], [700, .07, .1]],
  leave: [[420, 0, .08], [300, .07, .12]],
  good: [[660, 0, .09], [880, .08, .16]],
  mine: [[523, 0, .1], [659, .09, .1], [784, .18, .1], [1047, .27, .25]],
  close: [[440, 0, .08], [466, .08, .12]],
  turn: [[392, 0, .1], [587, .1, .18]],
  tick: [[900, 0, .035]],
  end: [[494, 0, .12], [392, .12, .22]],
  win: [[523, 0, .12], [659, .12, .12], [784, .24, .12], [1047, .36, .4]],
};
export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('muted', muted ? '1' : '0');
  return muted;
}
export function play(name) {
  if (muted || !navigator.userActivation?.hasBeenActive) return;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume();
  for (const [freq, at, len] of NOTES[name]) {
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(.12, t + .01);
    gain.gain.exponentialRampToValueAtTime(.001, t + len);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + len + .02);
  }
}
