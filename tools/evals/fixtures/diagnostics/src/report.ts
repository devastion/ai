import { total } from './total.ts';

export function report(): string {
  return `Total: ${total([{ name: 'tea', price: '3' }])}`;
}
