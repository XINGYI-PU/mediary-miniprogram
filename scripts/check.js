const fs = require('node:fs'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process');
function walk(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      ['node_modules', '.npm-cache'].includes(e.name)
        ? []
        : e.isDirectory()
          ? walk(path.join(dir, e.name))
          : [path.join(dir, e.name)],
    );
}
let count = 0;
for (const f of ['miniprogram', 'cloudfunctions', 'scripts', 'tests'].flatMap(walk)) {
  if (f.endsWith('.json')) JSON.parse(fs.readFileSync(f, 'utf8'));
  if (f.endsWith('.js')) execFileSync(process.execPath, ['--check', f]);
  // Upload validation rejects optional chaining when native JS compilation is used.
  if (f.startsWith('miniprogram') && f.endsWith('.js')) {
    const source = fs.readFileSync(f, 'utf8');
    if (/\?\.|\?\?/.test(source))
      throw Error('Use explicit null checks instead of optional chaining/nullish operators: ' + f);
  }

  if (f.endsWith('.wxml')) {
    for (const match of fs.readFileSync(f, 'utf8').matchAll(/wx:(if|elif|for)="([^"]*)"/g)) {
      if (!match[2].startsWith('{{') || !match[2].endsWith('}}'))
        throw Error('Unbound WXML directive in ' + f + ': ' + match[0]);
    }
  }
  count++;
}
for (const f of ['miniprogram/utils/domain.js', 'cloudfunctions/remind/domain.js'])
  if (fs.readFileSync(f, 'utf8') !== fs.readFileSync('cloudfunctions/api/domain.js', 'utf8'))
    throw Error('Domain copy differs: ' + f);
const app = JSON.parse(fs.readFileSync('miniprogram/app.json'));
for (const p of app.pages)
  for (const ext of ['.js', '.json', '.wxml'])
    if (!fs.existsSync('miniprogram/' + p + ext)) throw Error('Missing page ' + p);
console.log('Syntax, JSON, routes and shared domain consistency passed (' + count + ' files).');

const release = require('../miniprogram/version');
const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'));
if (
  release.version !== manifest.version ||
  fs.readFileSync('VERSION', 'utf8').trim() !== release.version
)
  throw Error('Mini Program source versions differ');
for (const name of ['api', 'remind', 'prescription'])
  if (
    JSON.parse(fs.readFileSync('cloudfunctions/' + name + '/package.json', 'utf8')).version !==
    release.version
  )
    throw Error('Cloud function source version differs: ' + name);
const projectFile = fs.existsSync('project.config.json')
  ? 'project.config.json'
  : 'project.config.example.json';
const project = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
const privateProject = fs.existsSync('project.private.config.json')
  ? JSON.parse(fs.readFileSync('project.private.config.json', 'utf8'))
  : {};
const effectiveSettings = { ...project.setting, ...privateProject.setting };
for (const settings of [
  project.setting,
  effectiveSettings,
  JSON.parse(fs.readFileSync('project.config.example.json', 'utf8')).setting,
]) {
  if (settings.es6 !== false || settings.enhance !== false)
    throw Error(
      'Disable ES6 and enhanced compilation to avoid missing SWC helpers with lazy loading',
    );
}
if (app.lazyCodeLoading !== 'requiredComponents')
  throw Error('Component lazy code loading must be enabled');
console.log('Release version and compiler guard checks passed (' + release.version + ').');

if (project.miniprogramRoot !== 'miniprogram-build/') throw Error('Use compiled release directory');
execFileSync(process.execPath, ['scripts/build-miniprogram.js', '--check'], { stdio: 'inherit' });
