export const items = [];

export const addItem = (item) => {
  if (item) {
    if (item.price !== undefined) {
      if (item.price >= 0) {
        items.push(item);
        return true;
      } else {
        return false;
      }
    } else {
      return false;
    }
  } else {
    return false;
  }
};

export const count = () => items.length;

export const total = () => {
  let sum = 0;
  for (let i = 0; i < items.length; i++) {
    sum = sum + items[i].price;
  }
  return sum;
};

export const totalWithShipping = () => {
  let sum = 0;
  for (let i = 0; i < items.length; i++) {
    sum = sum + items[i].price;
  }
  return sum + 5;
};
