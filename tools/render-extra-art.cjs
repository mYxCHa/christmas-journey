// Paints extra watercolour icons (same filters as the rest of the artwork) to PNG.
// Usage: PLAYWRIGHT=<path> node render-extra-art.cjs <source.html at commit 20dfa12> <png dir>
const pw = require(process.env.PLAYWRIGHT || 'playwright'), fs = require('fs');
const [src, dir] = process.argv.slice(2);
const W = 'filter="url(#wc2)"', I = 'filter="url(#ink)"';
const wash = c => `<ellipse cx="30" cy="27" rx="27" ry="18" fill="${c}" opacity=".7" filter="url(#wc)"/>`;
const holly = (x, y) => `<ellipse cx="${x - 4}" cy="${y}" rx="5" ry="2.2" transform="rotate(-25 ${x - 4} ${y})" fill="#4a7a63" ${W}/><ellipse cx="${x + 4}" cy="${y}" rx="5" ry="2.2" transform="rotate(25 ${x + 4} ${y})" fill="#6f9a83" ${W}/><circle cx="${x - 1}" cy="${y + 2}" r="1.8" fill="#b8323f"/><circle cx="${x + 2}" cy="${y + 2.6}" r="1.8" fill="#c43a4a"/>`;
const flecks = '<circle cx="9" cy="16" r=".9" fill="#d4a845"/><circle cx="52" cy="12" r=".8" fill="#d4a845"/><circle cx="50" cy="40" r=".9" fill="#d4a845"/>';
const pip = (x, y, c) => `<circle cx="${x}" cy="${y}" r="1.5" fill="${c}"/>`;
const ART = {
  'x-gift': wash('#f2dcd2') + flecks +
    `<rect x="17" y="22" width="26" height="18" fill="#c0463a" opacity=".85" ${W}/><rect x="15" y="16.5" width="30" height="6.5" fill="#a52a37" opacity=".9" ${W}/>` +
    `<rect x="28" y="16.5" width="4" height="23.5" fill="#e3c26a" ${W}/><path d="M30 16.5q-10-9-11-1.5q2 3 11 1.5zM30 16.5q10-9 11-1.5q-2 3-11 1.5z" fill="#e3c26a" ${W}/>` +
    `<path d="M17 23V40H43V23M15 16.5H45V23H15Z" fill="none" stroke="#5a2a1a" stroke-width=".9" ${I}/><path d="M30 16.5q-10-9-11-1.5q2 3 11 1.5zM30 16.5q10-9 11-1.5q-2 3-11 1.5z" fill="none" stroke="#9c7a2e" stroke-width=".6" ${I}/>`,
  'x-games': wash('#dfe7ea') + flecks +
    `<g transform="rotate(-14 21 30)"><rect x="12" y="21" width="18" height="18" rx="3.5" fill="#fbf6ec" ${W}/><rect x="12" y="21" width="18" height="18" rx="3.5" fill="none" stroke="#43535f" stroke-width=".9" ${I}/>${pip(16.5, 25.5, '#b23a48')}${pip(21, 30, '#b23a48')}${pip(25.5, 34.5, '#b23a48')}</g>` +
    `<g transform="rotate(12 40 28)"><rect x="31" y="19" width="18" height="18" rx="3.5" fill="#c0463a" opacity=".88" ${W}/><rect x="31" y="19" width="18" height="18" rx="3.5" fill="none" stroke="#5a2a1a" stroke-width=".9" ${I}/>${pip(35.5, 23.5, '#fbf6ec')}${pip(44.5, 23.5, '#fbf6ec')}${pip(35.5, 32.5, '#fbf6ec')}${pip(44.5, 32.5, '#fbf6ec')}</g>` +
    holly(44, 15),
};
(async () => {
  const s = fs.readFileSync(src, 'utf8'), defs = s.match(/<defs><filter id="wc"[\s\S]*?<\/defs>/)[0];
  const b = await pw.chromium.launch(), p = await b.newPage({ deviceScaleFactor: 3 });
  await p.setContent(`<body style="margin:0;background:transparent"><svg width="0" height="0" style="position:absolute">${defs}</svg><div id="x"></div></body>`);
  for (const [n, inner] of Object.entries(ART)) {
    await p.evaluate(i => { document.getElementById('x').innerHTML = `<svg style="display:block" viewBox="0 0 60 48" width="130" height="104">${i}</svg>`; }, inner);
    await p.locator('#x > svg').screenshot({ path: `${dir}/${n}.png`, omitBackground: true });
  }
  await b.close();
})();
