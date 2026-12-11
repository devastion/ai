export function greet(name: string): string {
  return `Hello, ${name}`;
}

function helper(): number {
  return 1;
}

export class Counter {
  count = 0;

  constructor(start: number) {
    this.count = start;
  }

  increment(): number {
    this.count += helper();
    return this.count;
  }

  get double(): number {
    return this.count * 2;
  }
}

export const total = (a: number, b: number): number => a + b;

export interface Shape {
  area(): number;
}

export type Id = string | number;

export interface Palette {
  red: string;
  green: string;
}

export { helper as assist };
export * from './other.ts';
