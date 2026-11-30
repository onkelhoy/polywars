// GitHub Pages site: the menu is the root page, the training camp under camp/, root assets/ copied in.
//   node bin/site.mjs [--base /polywars/] [--output dist]
// Rough: game code fetches root-absolute "/assets/..." urls, so the site works on a custom domain / user page (base "/"),
// not under a project sub path yet.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const output = path.resolve(arg('output', 'dist')), base = arg('base', '/');
const pages = [
    { package: 'packages/games/menu', target: 'menu', to: '' },
    { package: 'packages/games/camp', target: 'camp', to: 'camp' },
    { package: 'packages/games/explore', target: 'explore', to: 'explore' },
    { package: 'packages/games/hunt', target: 'hunt', to: 'hunt' },
    { package: 'packages/games/warfare', target: 'warfare', to: 'warfare' },
];
fs.rmSync(output, { recursive: true, force: true });
for (const page of pages)
{
    const out = path.join(output, page.to);
    execSync(`npx @papit/static -- --target ${page.target} --output ${out} --base ${base}${page.to ? page.to + '/' : ''} --info`, { cwd: page.package, stdio: 'inherit' });
}
fs.cpSync('assets', path.join(output, 'assets'), { recursive: true, filter: src => !/\.(blend\d?|psd|kra|xcf)$/i.test(src) && !src.includes(`${path.sep}source`) });
console.log(`site: ${output}`);
