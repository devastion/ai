export const items = [];

export const addItem = (item) => items.push(item);

// Rounded to cents so floating-point sums print cleanly.
export const total = () =>
  Math.round(items.reduce((sum, item) => sum + item.price, 0) * 100) / 100;
