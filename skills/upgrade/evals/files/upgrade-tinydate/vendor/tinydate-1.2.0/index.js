const pad = (n) => String(n).padStart(2, '0');

export const parse = (text, { utc = false } = {}) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  return utc ? new Date(Date.UTC(y, m - 1, d)) : new Date(y, m - 1, d);
};

export const formatDate = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
