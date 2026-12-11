export const REFERENCES_SCRIPT = String.raw`import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const fail = (error) => {
  console.log(JSON.stringify({ error }));
  process.exit(0);
};

const require = createRequire(join(process.cwd(), 'references-resolve.js'));
let ts;
try {
  ts = require('typescript');
} catch (error) {
  fail('typescript could not be loaded from ' + process.cwd() + ': ' + error.message);
}

const [fileArg, symbolArg, lineArg] = process.argv.slice(2);
const target = resolve(fileArg);
const parts = symbolArg.split('.');
const symbol = parts.pop();
const qualifier = parts.pop();
const wantedLine = lineArg ? Number(lineArg) : undefined;
const inNodeModules = (file) => file.split(/[\\/]/).includes('node_modules');

function projectFiles(configPath, seen, out) {
  if (seen.has(configPath)) {
    return undefined;
  }
  seen.add(configPath);
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  if (read.error) {
    return undefined;
  }
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dirname(configPath));
  for (const name of parsed.fileNames) {
    out.add(resolve(name));
  }
  for (const ref of parsed.projectReferences || []) {
    const refPath = ts.resolveProjectReferencePath(ref);
    if (ts.sys.fileExists(refPath)) {
      projectFiles(refPath, seen, out);
    }
  }
  return parsed.options;
}

const configPath = ts.findConfigFile(dirname(target), ts.sys.fileExists, 'tsconfig.json') ||
  ts.findConfigFile(dirname(target), ts.sys.fileExists, 'jsconfig.json');
const files = new Set();
let options;
if (configPath) {
  options = projectFiles(resolve(configPath), new Set(), files);
}
if (!options) {
  options = { allowJs: true, checkJs: false, noEmit: true };
  for (const name of ts.sys.readDirectory(process.cwd(), ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'], ['**/node_modules', '**/dist', '**/build'])) {
    files.add(resolve(name));
  }
}
options = { ...options, allowJs: options.allowJs ?? true, noEmit: true };
files.add(target);
const fileNames = [...files];

const host = {
  getScriptFileNames: () => fileNames,
  getScriptVersion: () => '0',
  getScriptSnapshot: (name) => {
    const text = ts.sys.readFile(name);
    return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
  },
  getCurrentDirectory: () => process.cwd(),
  getCompilationSettings: () => options,
  getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
  fileExists: ts.sys.fileExists,
  readFile: ts.sys.readFile,
  readDirectory: ts.sys.readDirectory,
  directoryExists: ts.sys.directoryExists,
  getDirectories: ts.sys.getDirectories,
  realpath: ts.sys.realpath,
};
const service = ts.createLanguageService(host, ts.createDocumentRegistry());
const program = service.getProgram();
const source = program && program.getSourceFile(target);
if (!source) {
  fail('could not load ' + target);
}

const ownerName = (node) => {
  if (node.name && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))) {
    return node.name.text;
  }
  if (ts.isObjectLiteralExpression(node) && node.parent && ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) {
    return node.parent.name.text;
  }
  return undefined;
};
const insideQualifier = (node) => {
  for (let owner = node.parent && node.parent.parent; owner; owner = owner.parent) {
    if (ownerName(owner) === qualifier) {
      return true;
    }
  }
  return false;
};
const candidates = [];
const visit = (node) => {
  if ((ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) && node.text === symbol) {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    const declares = node.parent && node.parent.name === node;
    candidates.push({ node, line, declares, qualified: qualifier !== undefined && insideQualifier(node) });
  }
  ts.forEachChild(node, visit);
};
visit(source);
if (candidates.length === 0) {
  fail('no identifier named ' + symbol + ' in ' + fileArg);
}
const onLine = wantedLine === undefined ? [] : candidates.filter((c) => c.line === wantedLine);
if (wantedLine !== undefined && onLine.length === 0) {
  fail('no identifier named ' + symbol + ' on line ' + wantedLine + ' of ' + fileArg + '; it appears on line ' + [...new Set(candidates.map((c) => c.line))].slice(0, 20).join(', '));
}
const qualified = candidates.filter((c) => c.qualified);
if (qualifier !== undefined && onLine.length === 0 && qualified.length === 0) {
  fail('no ' + symbol + ' inside ' + qualifier + ' in ' + fileArg + '; pass line to pick an occurrence');
}
const pool = onLine.length > 0 ? onLine : qualifier !== undefined ? qualified : candidates;
const chosen = pool.find((c) => c.declares) || pool[0];

const location = (fileName, start) => {
  const sf = program.getSourceFile(fileName);
  if (!sf) {
    return { file: fileName, line: 0, column: 0, text: '' };
  }
  const pos = sf.getLineAndCharacterOfPosition(start);
  const lineStart = sf.getPositionOfLineAndCharacter(pos.line, 0);
  const lineEnd = sf.getLineEndOfPosition(start);
  return { file: fileName, line: pos.line + 1, column: pos.character + 1, text: sf.text.slice(lineStart, lineEnd).trim().slice(0, 200) };
};

const importSite = (fileName, start) => {
  const sf = program.getSourceFile(fileName);
  if (!sf || typeof ts.getTokenAtPosition !== 'function') {
    return false;
  }
  for (let node = ts.getTokenAtPosition(sf, start); node; node = node.parent) {
    if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node) || ts.isExportDeclaration(node)) {
      return true;
    }
    if (ts.isStatement(node)) {
      return false;
    }
  }
  return false;
};

const keep = (fileName) => inNodeModules(target) || !inNodeModules(fileName);
const referenced = service.findReferences(target, chosen.node.getStart(source)) || [];
const definitions = [];
const references = [];
const seen = new Set();
for (const group of referenced) {
  const def = group.definition;
  if (keep(def.fileName) && def.kind !== 'alias') {
    definitions.push({ ...location(def.fileName, def.textSpan.start), kind: def.kind, name: def.name });
  }
  for (const ref of group.references) {
    const key = ref.fileName + ':' + ref.textSpan.start;
    if (seen.has(key) || !keep(ref.fileName)) {
      continue;
    }
    seen.add(key);
    const imported = importSite(ref.fileName, ref.textSpan.start);
    references.push({ ...location(ref.fileName, ref.textSpan.start), write: ref.isWriteAccess === true && !imported, definition: ref.isDefinition === true, import: imported });
  }
}
console.log(JSON.stringify({ symbol, line: chosen.line, config: configPath || null, searched: fileNames.length, definitions, references }));
`;
