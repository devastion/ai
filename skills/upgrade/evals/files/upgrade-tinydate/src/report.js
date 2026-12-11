import { formatDate, parse } from 'tinydate';

export const reportTitle = (text) => {
  const date = parse(text);
  if (date === null) return 'Invalid date';
  return `Report for ${formatDate(date)}`;
};
