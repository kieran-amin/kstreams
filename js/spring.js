// Spring curves as CSS linear(), so the graphics chip can play them. The same sums as Motion's springs (motion.dev, MIT):
// `seconds` is roughly when it looks finished, `bounce` 0 is none, `speed` is how fast it is already going (distances per second).
export function spring(seconds, bounce = 0, speed = 0) {
  const w = 2 * Math.PI / (seconds * 1.2), z = Math.max(.2, 1 - bounce), v = Math.max(-12, Math.min(12, speed)), d = w * Math.sqrt(Math.max(0, 1 - z * z));
  const at = t => 1 - Math.exp(-z * w * t) * (d ? Math.cos(d * t) + (z * w - v) / d * Math.sin(d * t) : 1 + (w - v) * t);
  let end = .1; while (end < .5 && (Math.abs(1 - at(end)) > .004 || Math.abs(1 - at(end + .02)) > .004)) end += .02;
  const n = Math.round(end * 60), p = Array.from({ length: n + 1 }, (_, i) => i === n ? 1 : +at(i / n * end).toFixed(4));
  return { duration: Math.round(end * 1000), easing: `linear(${p.join(',')})` };
}
