const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');
const acorn = require('acorn');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'miniprogram');
const output = path.join(root, 'miniprogram-build');
const check = process.argv.includes('--check');
let count = 0;
function walk(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}
const routes = JSON.parse(fs.readFileSync(path.join(source, 'app.json'), 'utf8')).pages;
for (const route of routes) {
  for (const extension of ['.js', '.json', '.wxml']) {
    const file = path.join(source, route + extension);
    if (!fs.existsSync(file)) throw Error('Missing page asset: ' + route + extension);
    if (extension === '.json') JSON.parse(fs.readFileSync(file, 'utf8'));
  }
}
const expected = new Set();
for (const file of walk(source)) {
  const relative = path.relative(source, file);
  expected.add(relative);
  let data = fs.readFileSync(file);
  if (file.endsWith('.js')) {
    const code =
      babel.transformSync(data.toString('utf8'), {
        filename: file,
        configFile: false,
        babelrc: false,
        sourceType: 'script',
        comments: false,
        presets: [
          [
            require.resolve('@babel/preset-env'),
            {
              targets: { ie: '11' },
              modules: false,
              useBuiltIns: false,
            },
          ],
        ],
      }).code + '\n';
    acorn.parse(code, { ecmaVersion: 5, sourceType: 'script' });
    if (/require\(["'](?:@swc|@babel|regenerator-runtime)/.test(code))
      throw Error('External compiler runtime in ' + relative);
    data = Buffer.from(code);
    count++;
  }
  const target = path.join(output, relative);
  if (check) {
    if (!fs.existsSync(target) || !fs.readFileSync(target).equals(data))
      throw Error('Stale release output: run npm run build (' + relative + ')');
  } else {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
}
if (fs.existsSync(output))
  for (const file of walk(output)) {
    if (!expected.has(path.relative(output, file))) {
      if (check) throw Error('Unexpected release file: ' + file);
      fs.unlinkSync(file); // Only files inside the fixed generated output directory.
    }
  }
console.log(
  'Release ' +
    (check ? 'verified' : 'built') +
    ': ' +
    count +
    ' ES5 modules; inline compiler helpers.',
);
