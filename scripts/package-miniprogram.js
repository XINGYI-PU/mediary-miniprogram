const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const destination = path.resolve(root, process.argv[2] || 'publish/mediary-miniprogram');
if (!destination.startsWith(root + path.sep) || fs.existsSync(destination))
  throw new Error('Use a new export directory inside this workspace.');
const directories = [
  'miniprogram',
  'cloudfunctions',
  'scripts',
  'tests',
  'docs/miniprogram',
  '.github',
];
const files = [
  'LICENSE',
  'README.md',
  'README.zh-CN.md',
  'CHANGELOG.md',
  'VERSION',
  'package.json',
  'package-lock.json',
  'project.config.example.json',
  '.gitignore',
  '.gitattributes',
  '.editorconfig',
  '.prettierrc.json',
  '.prettierignore',
];
const filter = (source) => {
  const relative = path.relative(root, source).split(path.sep).join('/');
  return (
    !relative.split('/').some((part) => ['node_modules', '.npm-cache', '.git'].includes(part)) &&
    !['miniprogram/config.js', 'project.config.json', 'project.private.config.json'].includes(
      relative,
    ) &&
    !fs.lstatSync(source).isSymbolicLink() &&
    !/(^|\/)\.env(?:\.|$)|\.(log|apk|aab|keystore|jks|pem|key|p12|sqlite|bak|zip)$/i.test(relative)
  );
};
fs.mkdirSync(destination, { recursive: true });
for (const directory of directories)
  if (fs.existsSync(path.join(root, directory)))
    fs.cpSync(path.join(root, directory), path.join(destination, directory), {
      recursive: true,
      filter,
    });
for (const file of files)
  if (fs.existsSync(path.join(root, file)))
    fs.copyFileSync(path.join(root, file), path.join(destination, file));
console.log(
  `Public Mini Program source exported to ${path.relative(root, destination)}. Private configuration, mobile App, dependencies and temporary files excluded.`,
);
