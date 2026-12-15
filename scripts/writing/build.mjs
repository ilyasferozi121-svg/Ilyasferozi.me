import { build } from 'esbuild';
import { readFile, writeFile, readdir } from 'node:fs/promises';

// GitHub Pages serves these files directly. Only maintainers rebuilding the
// locally hosted editor need npm. Collect licenses for all embedded packages.
const outdir = '../../assets/js/writing';
const { metafile } = await build({
  entryPoints: ['engine.js', 'markdown.js'], outdir, bundle: true, splitting: true,
  format: 'esm', target: 'es2022', minify: true, metafile: true, legalComments: 'inline',
  banner: { js: '/* Built from scripts/writing. See THIRD-PARTY.txt for licenses. */' }
});
const packages = new Set(Object.keys(metafile.inputs).map(path => path.match(/^node_modules\/([^/]+)/)?.[1]).filter(Boolean));
const licenses = [];
for (const name of [...packages].sort()) {
  const folder = 'node_modules/' + name;
  const license = (await readdir(folder)).find(file => /^licen[cs]e/i.test(file));
  if (!license) throw new Error('Missing license for ' + name);
  licenses.push(name + '\n' + (await readFile(folder + '/' + license, 'utf8')).trim());
}
await writeFile(outdir + '/THIRD-PARTY.txt', licenses.join('\n\n').replace(/[ \t]+$/gm, '') + '\n');
