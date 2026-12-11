import { total as sum } from './cart.ts';

export function report(): number {
  const total = 3;
  return total + sum([1, 2]);
}
