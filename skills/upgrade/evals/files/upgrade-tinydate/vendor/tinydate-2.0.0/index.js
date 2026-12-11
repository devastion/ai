const pad = (n) => String(n).padStart(2, '0');

export const parse = (text) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) throw new RangeError(`Invalid date: ${text}`);
  const [, y, m, d] = match.map(Number);
  return new Date(y, m - 1, d);
};

export const format = (date, pattern) =>
  pattern
    .replace('YYYY', String(date.getFullYear()))
    .replace('MM', pad(date.getMonth() + 1))
    .replace('DD', pad(date.getDate()));
