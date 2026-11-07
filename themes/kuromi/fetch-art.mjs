// Downloads the official Kuromi art this pack uses into art/. The art is Sanrio's, so it stays out of git
// (.gitignore: themes/*/art/) and out of releases. Run once per machine: node themes/kuromi/fetch-art.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const KS = 'https://kuromi.sanrio.co.jp/admin/wp-content/themes/kuromi/assets/img/';
const SJ = 'https://www.sanrio.co.jp/wp-content/uploads/2022/06/';
const GIPHY = 'https://media.giphy.com/media/';
const ART = {
  'city.jpg': `${KS}kv_bg_pink.jpg`, // dark shell field: the neon city from the official site
  'kuromi-glow.png': `${KS}kv_krm.png`, // the page corner in both modes: the official 3D key visual
  'kuromi.png': `${SJ}list-kuromi.png`, // the mascot: the classic character art
  'kuromi-screens.png': `${KS}illust_4.png`, // new chat: Kuromi on her beanbag with screens
  'kuromi-rock.png': `${KS}pj/kuromi.png`, // the Canopy mark: her punk pose, holding guitar.svg
  // Animated stickers from Sanrio's and Sanrio Korea's official GIPHY channels, one per thing she does on the bar.
  'kuromi-run.webp': `${GIPHY}oVeUzLxNPkAtxJ5IZ9/giphy.webp`, // runs along the bar: standing wink, tail swishing
  'kuromi-sit.webp': `${GIPHY}l2FSi4zPU5dnLyd7Q4/giphy.webp`, // stops for a rest: sitting
  'kuromi-laugh.webp': `${GIPHY}gkLG3Ki3OTXDwVb4rY/giphy.webp`, // hops: laughing
  'kuromi-fly.webp': `${GIPHY}WVEw43BibLgfjj5caR/giphy.webp`, // flies in and off: with wings and a bow
  'kuromi-hearts.webp': `${GIPHY}vWogB2TzWRruIQzRBt/giphy.webp`, // tool rail steps: her head, heart eyes
  'kuromi-peek.webp': `${GIPHY}olr5oi9bxPVeV30Yye/giphy.webp`, // tool rail steps: her head, peeking
};

const dir = path.join(import.meta.dirname, 'art');
fs.mkdirSync(dir, { recursive: true });
for (const [name, url] of Object.entries(ART)) {
  const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  fs.writeFileSync(path.join(dir, name), Buffer.from(await r.arrayBuffer()));
  console.log(`art/${name}`);
}

// Canopy logos: one Kuromi head per Canopy, cut square from the art and resized with macOS sips to the sizes the theme
// draws (20 and 56 px, each at 1x and 2x). x, y and side are the square in source pixels.
const HEADS = [['kuromi.png', 50, 0, 460], ['kuromi-rock.png', 36, 22, 220], ['kuromi-glow.png', 330, 0, 1280], ['kuromi-screens.png', 88, 4, 180],
  ['kuromi-sit.webp', 40, 20, 400], ['kuromi-laugh.webp', 150, 0, 340], ['kuromi-hearts.webp', 70, 40, 330], ['kuromi-run.webp', 105, 40, 300]];
HEADS.forEach(([name, x, y, side], i) => {
  const cut = path.join(dir, `head-${i}.png`);
  execFileSync('sips', ['-s', 'format', 'png', '-c', `${side}`, `${side}`, '--cropOffset', `${y}`, `${x}`, path.join(dir, name), '--out', cut], { stdio: 'ignore' });
  for (const s of [20, 40, 56, 112]) execFileSync('sips', ['-z', `${s}`, `${s}`, cut, '--out', path.join(dir, `head-${i}-${s}.png`)], { stdio: 'ignore' });
  console.log(`art/head-${i}`);
});
