export function uniqueCustomers(orders) {
  const result = [];
  for (const order of orders) {
    if (!result.some((id) => id === order.customerId)) {
      result.push(order.customerId);
    }
  }
  return result;
}
