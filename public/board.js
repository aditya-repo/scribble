// The shared drawing. Every browser paints the same pixels from the same list of strokes,
// so a fill stops at the same edge for everyone. Shapes are painted hard-edged at double
// size and the browser smooths them when it scales the canvas down.
export const W = 1600;
export const H = 1200;
export const SIZES = [8, 18, 34, 62, 110];
export const COLOURS = [
  '#ffffff', '#c3c9d4', '#ff4b3e', '#ff8a1f', '#ffd42e', '#35c759', '#16c7b7', '#2ea8ff', '#3452e6', '#a24bea', '#ff7fb6',
  '#15182b', '#5e6678', '#a3170f', '#b8500a', '#d99a00', '#0d6b34', '#0b7268', '#0b5fa8', '#17237a', '#5b1c93', '#8a4b2c',
];
export const COLOUR_NAMES = [
  'White', 'Light grey', 'Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Sky blue', 'Blue', 'Purple', 'Pink',
  'Black', 'Grey', 'Dark red', 'Rust', 'Gold', 'Dark green', 'Dark teal', 'Ocean', 'Navy', 'Violet', 'Brown',
];
// Little-endian ABGR, which is how ImageData lays out its bytes.
const INKS = COLOURS.map((c) => {
  const n = parseInt(c.slice(1), 16);
  return (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
});

export class Board {
  constructor(canvas) {
    canvas.width = W;
    canvas.height = H;
    this.ctx = canvas.getContext('2d');
    this.image = this.ctx.createImageData(W, H);
    this.px = new Uint32Array(this.image.data.buffer);
    this.load([]);
  }

  load(ops) {
    this.ops = ops.map((o) => [...o]);
    this.repaint();
  }

  get empty() { return !this.ops.length || this.ops.at(-1)[0] === 'c'; }

  repaint() {
    this.px.fill(INKS[0]);
    let from = 0;
    this.ops.forEach((o, i) => { if (o[0] === 'c') from = i + 1; });
    for (let i = from; i < this.ops.length; i++) {
      const o = this.ops[i];
      if (o[0] === 'f') this.fill(INKS[o[1]], o[2], o[3]);
      else {
        this.line(o[1], o[2], o[3], o[4], o[3], o[4]);
        for (let k = 5; k < o.length; k += 2) this.line(o[1], o[2], o[k - 2], o[k - 1], o[k], o[k + 1]);
      }
    }
    this.dirty = null;
    this.ctx.putImageData(this.image, 0, 0);
  }

  /** Apply new operations, from the local pen or from the server. */
  apply(ops) {
    for (const o of ops) {
      const last = this.ops.at(-1);
      if (o[0] === 's') {
        this.ops.push([...o]);
        this.line(o[1], o[2], o[3], o[4], o[3], o[4]);
      } else if (o[0] === 'p' && last?.[0] === 's') {
        for (let i = 1; i < o.length; i += 2) {
          const n = last.length;
          this.line(last[1], last[2], last[n - 2], last[n - 1], o[i], o[i + 1]);
          last.push(o[i], o[i + 1]);
        }
      } else if (o[0] === 'f') {
        this.ops.push([...o]);
        this.fill(INKS[o[1]], o[2], o[3]);
      } else if (o[0] === 'c') {
        if (last?.[0] !== 'c') this.ops.push(['c']);
        this.repaint();
      } else if (o[0] === 'u') {
        this.ops.pop();
        this.repaint();
      }
    }
    this.flush();
  }

  mark(x0, y0, x1, y1) {
    const d = this.dirty;
    this.dirty = d
      ? [Math.min(d[0], x0), Math.min(d[1], y0), Math.max(d[2], x1), Math.max(d[3], y1)]
      : [x0, y0, x1, y1];
  }

  flush() {
    if (!this.dirty) return;
    const [x0, y0, x1, y1] = this.dirty;
    this.dirty = null;
    this.ctx.putImageData(this.image, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }

  /** A thick line with round ends, painted one row at a time. */
  line(colour, size, ax, ay, bx, by) {
    const ink = INKS[colour];
    const r = SIZES[size] / 2;
    if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.sqrt(dx * dx + dy * dy);
    const top = Math.max(0, Math.ceil(ay - r));
    const end = Math.min(H - 1, Math.floor(by + r));
    let minX = W;
    let maxX = -1;
    for (let y = top; y <= end; y++) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const [cx, cy] of [[ax, ay], [bx, by]]) {
        const q = r * r - (y - cy) * (y - cy);
        if (q >= 0) { const s = Math.sqrt(q); lo = Math.min(lo, cx - s); hi = Math.max(hi, cx + s); }
      }
      if (len > 0) {
        // The body between the two round ends: a rectangle, clipped to this row.
        const nx = (-dy / len) * r;
        const ny = (dx / len) * r;
        const c = [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]];
        for (let i = 0; i < 4; i++) {
          const [px, py] = c[i];
          const [qx, qy] = c[(i + 1) % 4];
          if (py === qy || y < Math.min(py, qy) || y > Math.max(py, qy)) continue;
          const x = px + ((y - py) / (qy - py)) * (qx - px);
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
      }
      const x0 = Math.max(0, Math.ceil(lo));
      const x1 = Math.min(W - 1, Math.floor(hi));
      if (x0 > x1) continue;
      this.px.fill(ink, y * W + x0, y * W + x1 + 1);
      if (x0 < minX) minX = x0;
      if (x1 > maxX) maxX = x1;
    }
    if (maxX >= 0) this.mark(minX, top, maxX, end);
  }

  fill(ink, sx, sy) {
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return;
    const { px } = this;
    const from = px[sy * W + sx];
    if (from === ink) return;
    const stack = [sx, sy];
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    while (stack.length) {
      const y = stack.pop();
      const x = stack.pop();
      const row = y * W;
      if (px[row + x] !== from) continue;
      let l = x;
      let r = x;
      while (l > 0 && px[row + l - 1] === from) l--;
      while (r < W - 1 && px[row + r + 1] === from) r++;
      px.fill(ink, row + l, row + r + 1);
      if (l < x0) x0 = l;
      if (r > x1) x1 = r;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const ny of [y - 1, y + 1]) {
        if (ny < 0 || ny >= H) continue;
        const n = ny * W;
        for (let i = l; i <= r; i++) {
          if (px[n + i] === from && (i === l || px[n + i - 1] !== from)) stack.push(i, ny);
        }
      }
    }
    this.mark(x0, y0, x1, y1);
  }
}
