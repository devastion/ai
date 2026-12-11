export const items = [];

export const addItem = (item) => items.push(item);

export const total = () => items.reduce((sum, item) => sum + item.price, 0);
