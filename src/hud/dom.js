// CARIOCA HUD — tiny DOM helpers. No framework, no per-frame allocations.

export function el(tag, cls, parent, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  if (parent) parent.appendChild(n);
  return n;
}

let _nf = null;
function nf() {
  if (!_nf) {
    try { _nf = new Intl.NumberFormat('pt-BR'); }
    catch (e) { _nf = { format: (v) => String(v) }; }
  }
  return _nf;
}

export function fmtBRL(v) { return 'R$ ' + nf().format(Math.round(v)); }
export function fmtNum(v) { return nf().format(Math.round(v)); }

// Web Animations wrapper that never throws (older engines, detached nodes...)
export function animate(node, keyframes, opts) {
  try { if (node && node.animate) return node.animate(keyframes, opts); } catch (e) {}
  return null;
}
