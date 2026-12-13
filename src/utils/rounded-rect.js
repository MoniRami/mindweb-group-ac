// A rounded rectangle as three.js geometry (used for the hint card panels).
const THREE = AFRAME.THREE;

function traceRoundedRect(s, w, h, r) {
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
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
