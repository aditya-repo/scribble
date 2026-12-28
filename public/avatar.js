// Players pick a colour, eyes, a mouth and something for their head.
const BODY = [
  ['#ff6b57', '#e04a38'], ['#ffa63d', '#e5841a'], ['#ffe04a', '#efbf1c'], ['#5fd36f', '#3bb14e'], ['#2fcdbd', '#14a698'],
  ['#4bb4ff', '#258fe0'], ['#5b74f5', '#3c52d1'], ['#b06cf0', '#8d46d3'], ['#ff8fc0', '#ea669f'], ['#b98563', '#976545'],
];
const INK = '#15182b';
const dot = (x, y, r = 4.5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}"/>`;
const white = (x, y, r = 9) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`;
const pen = (d, w = 4) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

const EYES = [
  white(38, 50) + white(62, 50) + dot(40, 51) + dot(60, 51),
  dot(38, 50, 5) + dot(62, 50, 5),
  white(50, 48, 14) + dot(51, 49, 7) + `<circle cx="54" cy="45" r="2.5" fill="#fff"/>`,
  pen('M31 51q7-9 14 0M55 51q7-9 14 0'),
  white(38, 50, 11) + white(63, 50, 7) + dot(39, 48) + dot(63, 51, 3.5),
  `<path d="M26 43h22v7q0 9-11 9t-11-9zM52 43h22v7q0 9-11 9t-11-9z" fill="${INK}"/>` + pen('M46 45h8') + `<path d="M30 46l6 0-4 6z" fill="#fff" opacity=".6"/><path d="M56 46l6 0-4 6z" fill="#fff" opacity=".6"/>`,
  white(38, 51) + white(62, 51) + dot(38, 53) + dot(62, 53) + pen('M28 40l16 5M72 40l-16 5'),
  dot(38, 50, 5) + pen('M55 50h14'),
];
const MOUTHS = [
  pen('M40 68q10 9 20 0'),
  `<path d="M36 65h28q-1 16-14 16t-14-16z" fill="${INK}"/><path d="M43 77q7-6 14 0-3 4-7 4t-7-4z" fill="#ff6b7d"/>`,
  pen('M42 71h16'),
  `<ellipse cx="50" cy="71" rx="6" ry="7" fill="${INK}"/>`,
  pen('M40 74q10-9 20 0'),
  `<path d="M36 65h28v5q0 9-14 9t-14-9z" fill="#fff" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/><path d="M50 65v14" stroke="${INK}" stroke-width="2.5"/>`,
  pen('M38 70q4-5 8 0t8 0 8 0'),
  pen('M38 66q12 10 24 0') + `<path d="M51 71h10v5a5 5 0 0 1-10 0z" fill="#ff6b7d"/>`,
];
const TOPS = [
  '',
  `<path d="M33 25L29 5l13 9 8-12 8 12 13-9-4 20q-17-6-34 0z" fill="#ffd42e"/><path d="M50 2l8 12 13-9-4 20q-8-3-17-3z" fill="#eeb200"/>`,
  `<path d="M24 28q2-23 26-23t26 23q-26-9-52 0z" fill="#3452e6"/><path d="M50 5q24 0 26 23-12-5-26-5z" fill="#2338b0"/><path d="M60 24q20-2 32 6-14 2-28 1z" fill="#17237a"/>`,
  pen('M50 20Q47 9 53 4') + `<circle cx="54" cy="5" r="5" fill="#ff4b3e"/>`,
  `<path d="M50 20q-15-2-17-14 14-2 17 14zM50 20q2-16 17-15-2 15-17 15z" fill="#35c759"/><path d="M50 20q2-16 17-15-9 6-17 15z" fill="#1f9a41"/>`,
  `<path d="M35 22L53-1l13 24q-15-6-31-1z" fill="#ff7fb6"/><path d="M53-1l13 24q-8-3-13-3z" fill="#e85596"/><circle cx="53" cy="2" r="5" fill="#fff"/>`,
  `<path d="M26 30Q18 6 27 5q10 3 13 17zM74 30Q82 6 73 5q-10 3-13 17z" fill="#ffb199"/>`,
];
export const PARTS = [BODY.length, EYES.length, MOUTHS.length, TOPS.length];
export const randomAvatar = () => PARTS.map((n) => Math.floor(Math.random() * n));

export function avatar(a) {
  const [c, e, m, t] = PARTS.map((n, i) => (a?.[i] ?? 0) % n);
  const box = document.createElement('span');
  box.className = 'avatar';
  // Built only from the constants above: no player text reaches this markup.
  box.innerHTML = `<svg viewBox="0 -6 100 106" aria-hidden="true">
    <path d="M50 17c25 0 35 17 36 38 1 27-12 41-36 41S13 82 14 55c1-21 11-38 36-38z" fill="${BODY[c][0]}"/>
    <path d="M71 23c10 7 14 19 15 32 1 27-12 41-36 41-10 0-18-3-24-7 34 4 53-22 45-66z" fill="${BODY[c][1]}"/>
    <path d="M24 42q4-13 15-17" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="5" stroke-linecap="round"/>
    ${EYES[e]}${MOUTHS[m]}${TOPS[t]}</svg>`;
  return box;
}
