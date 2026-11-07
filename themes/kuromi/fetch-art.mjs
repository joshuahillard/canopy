// Downloads the official Kuromi art this pack uses into art/. The art is Sanrio's, so it stays out of git
// (.gitignore: themes/*/art/) and out of releases. Run once per machine: node themes/kuromi/fetch-art.mjs
import fs from 'node:fs';
import path from 'node:path';

const KS = 'https://kuromi.sanrio.co.jp/admin/wp-content/themes/kuromi/assets/img/';
const SJ = 'https://www.sanrio.co.jp/wp-content/uploads/2022/06/';
const ART = {
  'city.jpg': `${KS}kv_bg_pink.jpg`, // dark shell field: the neon city from the official site
  'kuromi-glow.png': `${KS}kv_krm.png`, // dark corner: the official 3D key visual
  'kuromi.png': `${SJ}list-kuromi.png`, // light corner and the mascot: the classic character art
  'kuromi-screens.png': `${KS}illust_4.png`, // new chat: Kuromi on her beanbag with screens
  'kuromi-rock.png': `${KS}pj/kuromi.png`, // the Canopy mark: her punk pose, holding guitar.svg
  'skulls.png': `${SJ}mvbg-kuromi.png`, // light shell field pattern
  'bolt.png': `${KS}artist/mv_thunder_2.png`, // chrome lightning: rails, step markers, working sparks (used as a mask)
};

const dir = path.join(import.meta.dirname, 'art');
fs.mkdirSync(dir, { recursive: true });
for (const [name, url] of Object.entries(ART)) {
  const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  fs.writeFileSync(path.join(dir, name), Buffer.from(await r.arrayBuffer()));
  console.log(`art/${name}`);
}
