export function summary(items) {
  const lines = ['Summary', `${items.length} items`];
  for (const item of items) {
    lines.push(`- ${item.name}`);
  }
  return lines.join('\n');
}
