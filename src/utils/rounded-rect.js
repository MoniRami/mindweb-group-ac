// A rounded rectangle as three.js geometry (used for the hint card panels).
const THREE = AFRAME.THREE;

function traceRoundedRect(s, w, h, r) {
  const x = w / 2 - r;
  const y = h / 2 - r;
  s.moveTo(-x, -h / 2);
  s.absarc(x, -y, r, -Math.PI / 2, 0);
  s.absarc(x, y, r, 0, Math.PI / 2);
  s.absarc(-x, y, r, Math.PI / 2, Math.PI);
  s.absarc(-x, -y, r, Math.PI, Math.PI * 1.5);
  return s;
}

export function roundedRect(w, h, r, borderWidth = 0) {
  const shape = traceRoundedRect(new THREE.Shape(), w, h, r);
  if (borderWidth > 0) {
    shape.holes.push(
      traceRoundedRect(new THREE.Path(), w - 2 * borderWidth, h - 2 * borderWidth, r - borderWidth),
    );
  }
  return new THREE.ShapeGeometry(shape);
}
