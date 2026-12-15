// Turns the live SVG-filter artwork into picture files: Safari drops pieces of it when drawn live.
// Usage: PLAYWRIGHT=<path> node render-art.cjs <source.html> <out.html> <png dir>   (source = site/index.html at commit 20dfa12)
const pw = require(process.env.PLAYWRIGHT || 'playwright'), fs = require('fs'), crypto = require('crypto');
const [src, out, dir] = process.argv.slice(2);
(async () => {
  const s = fs.readFileSync(src, 'utf8');
  const a = s.indexOf('const DA=(()=>{'), e = s.indexOf('})();', a) + 5, daSrc = s.slice(a, e);
  const jobs = new Map();
  const swap = t => t.replace(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/g, (all, attrs, inner) => {
    if (!/url\(#/.test(inner)) return all;
    const [, , w, h] = attrs.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
    const name = 'a-' + crypto.createHash('sha1').update(inner).digest('hex').slice(0, 10);
    jobs.set(name, { inner, w, h, px: { 400: 640, 760: 760, 140: 160 }[w] || 140 });
    return `<svg${attrs}><image href="art/${name}.webp" width="${w}" height="${h}"/></svg>`;
  });
  const before = swap(s.slice(0, a)), after = swap(s.slice(e));
  const b = await pw.chromium.launch(), p = await b.newPage({ viewport: { width: 1000, height: 800 }, deviceScaleFactor: 3 });
  await p.route(/supabase|config\.js|backend\.js/, r => r.abort());
  await p.goto('file://' + src);
  await p.evaluate(() => document.fonts.load('40px Allura', 'Menu'));
  // Every dish on every course background.
  const dishes = await p.evaluate(code => {
    const body = code.replace('const DA=', 'return ').replace(/return p=>\{[\s\S]*$/, 'return T})()');
    const T = new Function(body)(), wash = { entree: '#efe2c9', main: '#f2dcd2', dessert: '#f3e6d6', drinks: '#dfe7ea' }, o = [];
    for (const k in T) for (const c in wash) o.push([`d-${k}-${c}`, `<ellipse cx="30" cy="27" rx="27" ry="18" fill="${wash[c]}" opacity=".7" filter="url(#wc)"/>${T[k]()}`]);
    return o;
  }, daSrc);
  dishes.forEach(([n, inner]) => jobs.set(n, { inner, w: 60, h: 48, px: 130 }));
  const defs = s.match(/<defs><filter id="wc"[\s\S]*?<\/defs>/)[0];
  await p.evaluate(d => {
    document.body.innerHTML = `<svg width="0" height="0" style="position:absolute">${d}</svg><div id="x" style="position:absolute;left:0;top:0"></div>`;
    document.documentElement.style.background = document.body.style.background = 'transparent';
  }, defs);
  for (const [n, j] of jobs) {
    await p.evaluate(j => { document.getElementById('x').innerHTML = `<svg style="display:block" viewBox="0 0 ${j.w} ${j.h}" width="${j.px}" height="${j.px * j.h / j.w}">${j.inner}</svg>`; }, j);
    await p.locator('#x > svg').screenshot({ path: `${dir}/${n}.png`, omitBackground: true });
  }
  await b.close();
  const K = daSrc.slice(daSrc.indexOf('const K=['), daSrc.indexOf(' const wash='));
  const da = "const DA=(()=>{\n" + K + " const c=FB[p.course]?p.course:'entree';\n return `<svg class=\"da\" viewBox=\"0 0 60 48\" aria-hidden=\"true\"><image href=\"art/d-${k}-${c}.webp\" width=\"60\" height=\"48\"/></svg>`}\n})();";
  fs.writeFileSync(out, before + da + after);
  console.log(jobs.size, 'pictures');
})();
