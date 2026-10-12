const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
for (const [example, target] of [
  ['project.config.example.json', 'project.config.json'],
  ['miniprogram/config.example.js', 'miniprogram/config.js'],
]) {
  const destination = path.join(root, target);
  if (fs.existsSync(destination)) {
    console.log(`Kept existing ${target}`);
    continue;
  }
  fs.copyFileSync(path.join(root, example), destination, fs.constants.COPYFILE_EXCL);
  console.log(`Created ${target} from safe demo defaults`);
}
