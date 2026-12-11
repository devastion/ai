function line(item) {
  return `- ${item.name}`;
}

export function summary(items) {
  return [`${items.length} items`, ...items.map(line)].join('\n');
}
