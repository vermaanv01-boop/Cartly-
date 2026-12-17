const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
function walk(dir) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      out = out.concat(walk(p));
    } else if (e.isFile() && p.endsWith('.js')) out.push(p);
  }
  return out;
}
const files = walk(root);
let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { stdio: 'inherit' });
  if (r.status !== 0) bad++;
}
const mixed = [];
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  if (s.includes('middle' + 'Ware')) mixed.push(path.relative(root, f));
}
if (mixed.length) {
  console.error('Found forbidden middleware casing references:');
  mixed.forEach(m => console.error(' - ' + m));
  bad++;
}
if (bad) process.exit(1);
console.log(`OK: ${files.length} JS files syntax-checked; no forbidden middleware casing refs`);
