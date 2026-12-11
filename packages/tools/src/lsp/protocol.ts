import { isObject, list, num, str } from '../json.ts';
import type { Json, JsonObject } from '../json.ts';

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface Location {
  uri: string;
  range: Range;
}

export interface Highlight {
  range: Range;
  kind: number;
}

export interface LspDiagnostic {
  range: Range;
  severity: number;
  code: string;
  source: string;
  message: string;
}

export interface DocumentSymbol {
  name: string;
  detail: string;
  kind: number;
  range: Range;
  children: Array<DocumentSymbol>;
}

function position(value: Json | undefined): Position {
  const object = isObject(value) ? value : {};
  return { line: num(object['line']), character: num(object['character']) };
}

function range(value: Json | undefined): Range {
  const object = isObject(value) ? value : {};
  return { start: position(object['start']), end: position(object['end']) };
}

function location(value: JsonObject): Location | undefined {
  if (typeof value['uri'] === 'string') {
    return { uri: value['uri'], range: range(value['range']) };
  }
  if (typeof value['targetUri'] === 'string') {
    return {
      uri: value['targetUri'],
      range: range(value['targetSelectionRange'] ?? value['targetRange']),
    };
  }
  return undefined;
}

export function decodeLocations(value: Json | undefined): Array<Location> {
  const entries = Array.isArray(value) ? value : [value];
  return entries.flatMap((entry) => {
    const decoded = isObject(entry) ? location(entry) : undefined;
    return decoded === undefined ? [] : [decoded];
  });
}

export function decodeHighlights(value: Json | undefined): Array<Highlight> {
  return list(value)
    .filter(isObject)
    .map((entry) => ({
      range: range(entry['range']),
      kind: num(entry['kind']),
    }));
}

function code(value: Json | undefined): string {
  if (typeof value === 'number') {
    return String(value);
  }
  return str(value);
}

export function decodeDiagnostics(
  value: Json | undefined,
): Array<LspDiagnostic> {
  return list(value)
    .filter(isObject)
    .map((entry) => ({
      range: range(entry['range']),
      severity: num(entry['severity']),
      code: code(entry['code']),
      source: str(entry['source']),
      message: str(entry['message']),
    }));
}

function documentSymbol(entry: JsonObject): DocumentSymbol {
  return {
    name: str(entry['name']),
    detail: str(entry['detail']),
    kind: num(entry['kind']),
    range: range(entry['range']),
    children: list(entry['children']).filter(isObject).map(documentSymbol),
  };
}

function symbolInformation(entry: JsonObject): DocumentSymbol {
  const where = isObject(entry['location']) ? entry['location'] : {};
  return {
    name: str(entry['name']),
    detail: str(entry['containerName']),
    kind: num(entry['kind']),
    range: range(where['range']),
    children: [],
  };
}

export function decodeSymbols(value: Json | undefined): Array<DocumentSymbol> {
  return list(value)
    .filter(isObject)
    .map((entry) =>
      'location' in entry ? symbolInformation(entry) : documentSymbol(entry),
    );
}

function markedText(value: Json | undefined): string {
  if (typeof value === 'string') {
    return value;
  }
  return isObject(value) ? str(value['value']) : '';
}

export function decodeHover(value: Json | undefined): string {
  if (!isObject(value)) {
    return '';
  }
  const contents = value['contents'];
  const parts = Array.isArray(contents) ? contents : [contents];
  return parts.map(markedText).join('\n\n').trim();
}
