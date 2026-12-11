function line(item) {
  return `- ${item.name}`;
}

export function summary(items) {
  const total = items.reduce((sum, item) => sum + item.price, 0);
  return [`${items.length} items`, ...items.map(line), `Total: ${total}`].join(
    '\n',
  );
}
