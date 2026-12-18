function graphHtml(dot) {
  // TeXLab emits escaped file URIs. Shorten only labels for the preview, keeping
  // the original DOT (including all paths) intact for inspection and download.
  const labels = /\blabel="file:\/\/\/([^"\\\r\n]+)"/g;
  let common;
  for (const [, uri] of dot.matchAll(labels)) {
    const parts = uri.split('/').slice(0, -1);
    if (!common) common = parts;
    while (common.length && common.some((part, i) => parts[i] !== part)) common.pop();
  }
  const preview = dot.replace(labels, (original, uri) => {
    try {
      const path = decodeURIComponent(uri.split('/').slice(common.length).join('/'));
      return 'label="' + path.replace(/[\u0000-\u001f]/g, ' ').replace(/["\\]/g, '\\$&') + '"';
    } catch { return original; }
  });
  const result = spawnSync('dot', [
    '-Tsvg', '-Gpad=0.25', '-Gbgcolor=transparent', '-Nfontname=Helvetica',
    '-Ncolor=#467c83', '-Nfontcolor=#143544', '-Nstyle=filled',
    '-Nfillcolor=#f2faf9', '-Ecolor=#62808c'
  ], { input: preview, env: childEnvironment(), shell: false, timeout: 12000, maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  const svg = result.status === 0 && result.stdout?.toString('utf8').match(/<svg\b[\s\S]*<\/svg>/)?.[0];
  const data = svg && Buffer.from(svg).toString('base64');
  const source = dot.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const message = result.error?.code === 'ENOENT'
    ? 'Install Graphviz (dot) and run this command again to preview the graph.'
    : 'Graphviz could not render this graph. The original DOT is available below.';

  // Keep Graphviz output in an image context. Never inject SVG as document markup.
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>TeXLab · LaTeX dependency graph</title>
<style>
* { box-sizing:border-box }
body { margin:0; height:100vh; height:100dvh; display:flex; flex-direction:column; color:#143544; font:14px system-ui,sans-serif }
header,nav { display:flex; align-items:center; flex-wrap:wrap; gap:8px }
header { padding:14px 20px; border-bottom:1px solid #d7e2e7; background:#f6f9fa }
h1 { margin:0 auto 0 0; padding-right:16px; font-size:16px; font-weight:600 }
strong { margin-right:12px; color:#087265 }
button,a { border:1px solid #c7d7dd; border-radius:7px; padding:7px 12px; font:inherit; color:inherit; background:white; text-decoration:none; cursor:pointer }
button:hover,a:hover { background:#e7f3f3 }
button:focus-visible,a:focus-visible { outline:2px solid #087265 }
a { background:#087265; color:white; border-color:#087265 }
a:hover { background:#065c53 }
output { text-align:center; min-width:6ch; font-variant-numeric:tabular-nums }
main,pre { flex:1; min-height:0; margin:0 }
main { overflow:hidden; cursor:grab; touch-action:none; user-select:none }
main:active { cursor:grabbing }
img { width:100%; height:100%; display:block; object-fit:contain; pointer-events:none }
p { margin:0; padding:12px 20px; background:#fff6df; color:#6d4908 }
pre { padding:20px; overflow:auto; font:14px/1.6 ui-monospace,monospace }
footer { padding:10px 20px; border-top:1px solid #d7e2e7; color:#496470 }
[hidden] { display:none }
</style>
<header>
<h1><strong>TeXLab</strong>LaTeX dependency graph</h1>
${data ? `<nav id="zoom" aria-label="Zoom controls">
<button id="minus" aria-label="Zoom out">−</button><output id="scale">100%</output>
<button id="plus" aria-label="Zoom in">+</button><button id="fit">Fit</button>
</nav><button id="toggle">View DOT</button>` : ''}
<a download="texlab-dependencies.dot" href="data:text/vnd.graphviz;charset=utf-8;base64,${Buffer.from(dot).toString('base64')}">Save DOT</a>
</header>
${data ? `<main><img alt="Dependency graph" src="data:image/svg+xml;base64,${data}"></main>
<footer>Drag to pan · Scroll or use + and − to zoom · Double-click or press 0 to fit</footer>`
    : `<p>${message}</p>`}
<pre${data ? ' hidden' : ''}><code>${source}</code></pre>
${data ? `<script>
const el = selector => document.querySelector(selector);
const view = el('main'), graph = el('img'), source = el('pre');
let x = 0, y = 0, scale = 1, drag;
function redraw() {
  graph.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
  el('#scale').textContent = Math.round(scale * 100) + '%';
}
function fit() { x = y = 0; scale = 1; redraw(); }
function zoom(factor, px = 0, py = 0) {
  const next = Math.max(0.1, Math.min(64, scale * factor));
  x = px + (x - px) * next / scale;
  y = py + (y - py) * next / scale;
  scale = next;
  redraw();
}
view.onpointerdown = e => {
  if (e.button !== 0 || !e.isPrimary) return;
  view.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, x: e.clientX - x, y: e.clientY - y };
};
view.onpointermove = e => {
  if (drag?.id !== e.pointerId) return;
  x = e.clientX - drag.x;
  y = e.clientY - drag.y;
  redraw();
};
view.onlostpointercapture = () => { drag = null; };
view.addEventListener('wheel', e => {
  e.preventDefault();
  const r = view.getBoundingClientRect();
  const delta = e.deltaY * (e.deltaMode === 0 ? 1 : 16);
  zoom(Math.exp(-delta * 0.002), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
}, { passive: false });
el('#plus').onclick = () => zoom(1.25);
el('#minus').onclick = () => zoom(0.8);
el('#fit').onclick = view.ondblclick = fit;
document.onkeydown = e => {
  if (view.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '+' || e.key === '=') zoom(1.25);
  if (e.key === '-') zoom(0.8);
  if (e.key === '0') fit();
};
el('#toggle').onclick = () => {
  view.hidden = el('footer').hidden = el('#zoom').hidden = !view.hidden;
  source.hidden = !view.hidden;
  el('#toggle').textContent = view.hidden ? 'View graph' : 'View DOT';
};
</script>` : ''}
</html>`;
}
