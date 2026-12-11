export const LOG_FORMAT = '%H%x1f%h%x1f%an%x1f%aI%x1f%P%x1f%s';

export interface Commit {
  hash: string;
  short: string;
  author: string;
  date: string;
  parents: Array<string>;
  subject: string;
}

export function parseLog(output: string): Array<Commit> {
  return output
    .split('\0')
    .filter((record) => record.trim() !== '')
    .map((record) => {
      const [
        hash = '',
        short = '',
        author = '',
        date = '',
        parents = '',
        subject = '',
      ] = record.split('\u001f');
      return {
        hash,
        short,
        author,
        date,
        parents: parents === '' ? [] : parents.split(' '),
        subject,
      };
    });
}
