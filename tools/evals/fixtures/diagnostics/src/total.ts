export interface Item {
  name: string;
  price: number;
}

export function total(items: Array<Item>): number {
  return items.reduce((sum, item) => sum + item.price, 0);
}
