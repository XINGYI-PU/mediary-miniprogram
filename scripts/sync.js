const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'cloudfunctions/api/domain.js'), 'utf8');
for (const file of ['miniprogram/utils/domain.js', 'cloudfunctions/remind/domain.js'])
  fs.writeFileSync(path.join(root, file), source);
console.log('Shared domain copies synchronized.');
