const fs = require('node:fs');
const path = require('node:path');
const prettier = require('prettier');
const root = path.resolve(__dirname, '..');
const check = process.argv.includes('--check');
const extensions = new Set(['.js', '.json', '.wxss', '.wxml', '.md']);
function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (['node_modules', '.npm-cache'].includes(entry.name) || entry.name === 'package-lock.json')
      return [];
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(file) : extensions.has(path.extname(file)) ? [file] : [];
  });
}
function templateSignature(source) {
  const tokens = source.match(/<!--[\s\S]*?-->|<(?:"[^"]*"|'[^']*'|[^>])*>|[^<]+/g) || [];
  return tokens
    .filter((token) => token.trim())
    .map((token) => {
      if (!token.startsWith('<')) return token;
      return token
        .replace(/"[^"]*"|'[^']*'|[^"']+/g, (part) =>
          /^['"]/.test(part) ? part : part.replace(/\s+/g, ' '),
        )
        .trim()
        .replace(/\s+(\/?>)$/, '$1');
    })
    .join('\u0000');
}
async function formatTemplate(source, options) {
  source = source.replace(/\r\n/g, '\n');
  const emptyElements = [];
  source = source.replace(
    /<([\w:-]+)((?:"[^"]*"|'[^']*'|[^>"'])*)><\/\1>/g,
    (element, name, attributes) => {
      const token = 'WXML_EMPTY_TOKEN_' + emptyElements.length + '_END';
      if (source.includes(token)) throw new Error('Template placeholder collision');
      emptyElements.push(token);
      return '<' + name + attributes + '>' + token + '</' + name + '>';
    },
  );
  const expressions = [];
  let masked = source.replace(/\{\{[\s\S]*?\}\}/g, (expression) => {
    const token = `WXML_BINDING_TOKEN_${expressions.length}_END`;
    if (source.includes(token)) throw new Error('Template placeholder collision');
    expressions.push({ token, expression });
    return token;
  });
  const booleans = [];
  masked = masked.replace(/\swx:else(?=\s|\/?>)/g, (attribute) => {
    const token = 'WXML_BOOLEAN_TOKEN_' + booleans.length + '_END';
    if (source.includes(token)) throw new Error('Template placeholder collision');
    booleans.push({ token, attribute });
    return attribute + '="' + token + '"';
  });
  const wrapped = await prettier.format('<wxml-format-root>\n' + masked + '\n</wxml-format-root>', {
    ...options,
    parser: 'xml',
    plugins: ['@prettier/plugin-xml'],
  });
  const formatted = wrapped
    .replace(/^<wxml-format-root>\n/, '')
    .replace(/\n<\/wxml-format-root>\s*$/, '\n')
    .replace(/^  /gm, '');
  if (templateSignature(masked) !== templateSignature(formatted))
    throw new Error('Formatting changed template tokens: ' + path.relative(root, options.filepath));
  let restored = formatted;
  for (const { token, expression } of expressions) {
    if (restored.split(token).length !== 2) throw new Error('Template expression was altered');
    restored = restored.replace(token, expression);
  }
  for (const { token } of booleans) {
    const assignment = '="' + token + '"';
    if (restored.split(assignment).length !== 2)
      throw new Error('Template boolean attribute was altered');
    restored = restored.replace(assignment, '');
  }
  for (const token of emptyElements) {
    if (restored.split(token).length !== 2) throw new Error('Empty template element was altered');
    restored = restored.replace(token, '');
  }
  return restored;
}
async function main() {
  const files = ['miniprogram', 'cloudfunctions', 'scripts', 'tests', 'docs/miniprogram'].flatMap(
    (directory) => walk(path.join(root, directory)),
  );
  for (const name of [
    'package.json',
    'project.config.json',
    'project.config.example.json',
    '.prettierrc.json',
    'README.md',
    'README.zh-CN.md',
    'CHANGELOG.md',
  ]) {
    const file = path.join(root, name);
    if (fs.existsSync(file)) files.push(file);
  }
  let changes = 0;
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    const options = { ...(await prettier.resolveConfig(file)), filepath: file };
    const formatted = file.endsWith('.wxml')
      ? await formatTemplate(source, options)
      : await prettier.format(
          source,
          file.endsWith('.wxss') ? { ...options, parser: 'css' } : options,
        );
    if (source !== formatted) {
      changes++;
      if (check) console.error(`Needs formatting: ${path.relative(root, file)}`);
      else fs.writeFileSync(file, formatted);
    }
  }
  console.log(
    `${check ? 'Checked' : 'Formatted'} ${files.length} files (${changes} ${check ? 'differences' : 'updated'}).`,
  );
  if (check && changes) process.exitCode = 1;
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
