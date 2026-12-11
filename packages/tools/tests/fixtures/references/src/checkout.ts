import { count, total } from './cart.ts';

export function checkout(prices: Array<number>): string {
  return `${count}: ${total(prices)}`;
}
