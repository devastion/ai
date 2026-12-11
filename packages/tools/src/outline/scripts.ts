// The outline scripts, as source text: the extension writes them into its data dir and runs them with the project's own
// node (which loads the project's `typescript`) or `uv run python`. `typescript` is deliberately not compiled into the
// agent (9 MB). Both print {"files": [{"file", "symbols": [{"name", "kind", "exported", "start", "end", "children"?}],
// "error"?}]} for the files named on the command line.

export const TS_OUTLINE = String.raw`import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(join(process.cwd(), 'outline-resolve.js'));
let ts;
try {
  ts = require('typescript');
} catch (error) {
  console.log(JSON.stringify({ error: 'typescript could not be loaded from ' + process.cwd() + ': ' + error.message }));
  process.exit(0);
}

const lineOf = (sf, pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
const rangeOf = (sf, node) => ({ start: lineOf(sf, node.getStart(sf)), end: lineOf(sf, node.getEnd()) });
const hasModifier = (node, kind) => (node.modifiers || []).some((m) => m.kind === kind);
const nameOf = (sf, node, fallback) => (node.name ? node.name.getText(sf) : fallback);
const isFunctionLike = (node) => node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

function classMembers(sf, node) {
  const members = [];
  for (const member of node.members) {
    let kind;
    let name;
    if (ts.isConstructorDeclaration(member)) {
      kind = 'constructor';
      name = 'constructor';
    } else if (ts.isMethodDeclaration(member)) {
      kind = 'method';
    } else if (ts.isGetAccessorDeclaration(member)) {
      kind = 'getter';
    } else if (ts.isSetAccessorDeclaration(member)) {
      kind = 'setter';
    } else if (ts.isPropertyDeclaration(member) && isFunctionLike(member.initializer)) {
      kind = 'method';
    } else {
      continue;
    }
    members.push({ name: name || nameOf(sf, member, '<computed>'), kind, exported: false, ...rangeOf(sf, member) });
  }
  return members;
}

function statementSymbols(sf, statements, exportedNames, out) {
  for (const st of statements) {
    const exported = hasModifier(st, ts.SyntaxKind.ExportKeyword);
    const base = (name, kind, extra) => ({
      name,
      kind,
      exported: exported || exportedNames.has(name),
      ...rangeOf(sf, st),
      ...extra,
    });
    if (ts.isFunctionDeclaration(st)) {
      out.push(base(nameOf(sf, st, 'default'), 'function'));
    } else if (ts.isClassDeclaration(st)) {
      out.push(base(nameOf(sf, st, 'default'), 'class', { children: classMembers(sf, st) }));
    } else if (ts.isInterfaceDeclaration(st)) {
      out.push(base(st.name.text, 'interface'));
    } else if (ts.isTypeAliasDeclaration(st)) {
      out.push(base(st.name.text, 'type'));
    } else if (ts.isEnumDeclaration(st)) {
      out.push(base(st.name.text, 'enum'));
    } else if (ts.isModuleDeclaration(st)) {
      const children = [];
      if (st.body && ts.isModuleBlock(st.body)) {
        statementSymbols(sf, st.body.statements, new Set(), children);
      }
      out.push(base(st.name.getText(sf), 'namespace', { children }));
    } else if (ts.isVariableStatement(st)) {
      const single = st.declarationList.declarations.length === 1;
      for (const decl of st.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) {
          continue;
        }
        const init = decl.initializer;
        const kind = isFunctionLike(init)
          ? 'function'
          : init && ts.isClassExpression(init)
            ? 'class'
            : st.declarationList.flags & ts.NodeFlags.Const
              ? 'const'
              : 'variable';
        out.push({
          ...base(decl.name.text, kind),
          ...(single ? {} : rangeOf(sf, decl)),
        });
      }
    } else if (ts.isExportAssignment(st)) {
      out.push({ name: 'default', kind: 'default', exported: true, ...rangeOf(sf, st) });
    } else if (ts.isExportDeclaration(st) && st.moduleSpecifier) {
      const source = st.moduleSpecifier.text;
      if (st.exportClause && ts.isNamedExports(st.exportClause)) {
        for (const el of st.exportClause.elements) {
          out.push({ name: el.name.text, kind: 'reexport', exported: true, ...rangeOf(sf, el) });
        }
      } else {
        out.push({ name: '* from ' + source, kind: 'reexport', exported: true, ...rangeOf(sf, st) });
      }
    }
  }
}

function outline(file) {
  const text = readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const exportedNames = new Set();
  for (const st of sf.statements) {
    if (ts.isExportDeclaration(st) && !st.moduleSpecifier && st.exportClause && ts.isNamedExports(st.exportClause)) {
      for (const el of st.exportClause.elements) {
        exportedNames.add((el.propertyName || el.name).text);
      }
    }
  }
  const symbols = [];
  statementSymbols(sf, sf.statements, exportedNames, symbols);
  return symbols;
}

const files = [];
for (const file of process.argv.slice(2)) {
  try {
    files.push({ file, symbols: outline(file) });
  } catch (error) {
    files.push({ file, symbols: [], error: String(error && error.message ? error.message : error) });
  }
}
console.log(JSON.stringify({ files }));
`;

export const PY_OUTLINE = String.raw`import ast
import json
import sys


def span(node):
    start = node.lineno
    decorators = getattr(node, "decorator_list", [])
    if decorators:
        start = min(start, decorators[0].lineno)
    return start, getattr(node, "end_lineno", None) or node.lineno


def symbol(name, kind, node, exported, children=None):
    start, end = span(node)
    out = {"name": name, "kind": kind, "exported": exported, "start": start, "end": end}
    if children is not None:
        out["children"] = children
    return out


def members(body):
    out = []
    for node in body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            out.append(symbol(node.name, "method", node, False))
        elif isinstance(node, ast.ClassDef):
            out.append(symbol(node.name, "class", node, False, members(node.body)))
    return out


def declared_all(tree):
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "__all__" for t in node.targets):
            if isinstance(node.value, (ast.List, ast.Tuple)):
                return {e.value for e in node.value.elts if isinstance(e, ast.Constant) and isinstance(e.value, str)}
    return None


def outline(path):
    with open(path, encoding="utf-8", errors="replace") as handle:
        tree = ast.parse(handle.read(), filename=path)
    names = declared_all(tree)

    def exported(name):
        return name in names if names is not None else not name.startswith("_")

    out = []
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            out.append(symbol(node.name, "function", node, exported(node.name)))
        elif isinstance(node, ast.ClassDef):
            out.append(symbol(node.name, "class", node, exported(node.name), members(node.body)))
        elif isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name) and target.id != "__all__":
                    out.append(symbol(target.id, "variable", node, exported(target.id)))
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            out.append(symbol(node.target.id, "variable", node, exported(node.target.id)))
    return out


files = []
for path in sys.argv[1:]:
    try:
        files.append({"file": path, "symbols": outline(path)})
    except Exception as error:
        files.append({"file": path, "symbols": [], "error": str(error)})
print(json.dumps({"files": files}))
`;
