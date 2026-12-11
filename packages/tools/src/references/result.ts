export interface Location {
  file: string;
  line: number;
  column: number;
  text: string;
}

export interface Definition extends Location {
  kind: string;
}

export interface Reference extends Location {
  write: boolean;
  definition: boolean;
  import: boolean;
}

export interface ReferencesResult {
  symbol: string;
  searched: string;
  definitions: Array<Definition>;
  references: Array<Reference>;
}
