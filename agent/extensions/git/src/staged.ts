export type StagedRecord = {
  id: string;
  status: 'A' | 'D' | 'M' | 'T' | 'R' | 'C';
  score?: number;
  sourcePath: Buffer | null;
  destinationPath: Buffer | null;
  oldMode: string;
  newMode: string;
  oldOid: string;
  newOid: string;
};

const headerPattern =
  /^:(?<oldMode>000000|100644|100755|120000|160000) (?<newMode>000000|100644|100755|120000|160000) (?<oldOid>[0-9a-f]{40}|[0-9a-f]{64}) (?<newOid>[0-9a-f]{40}|[0-9a-f]{64}) (?<status>[ADMTRC])(?<score>[0-9]*)$/u;
const maxAscii = 127;
const maxScore = 100;
const maxScoreDigits = 3;

type Metadata = Pick<
  StagedRecord,
  'status' | 'score' | 'oldMode' | 'newMode' | 'oldOid' | 'newOid'
>;

// oxlint-disable-next-line eslint/complexity -- Validate the independent raw header invariants together.
function parseHeader(header: Buffer): Metadata {
  if (header.some((byte) => byte > maxAscii)) {
    throw new Error('Invalid raw diff header');
  }
  const groups = headerPattern.exec(header.toString('ascii'))?.groups;
  const { oldMode, newMode, oldOid, newOid, status, score: scoreText } = groups ?? {};
  if (
    oldMode === undefined ||
    newMode === undefined ||
    oldOid === undefined ||
    newOid === undefined ||
    scoreText === undefined ||
    (status !== 'A' &&
      status !== 'D' &&
      status !== 'M' &&
      status !== 'T' &&
      status !== 'R' &&
      status !== 'C')
  ) {
    throw new Error('Invalid raw diff header');
  }
  const oldZero = /^0+$/u.test(oldOid);
  const newZero = /^0+$/u.test(newOid);
  const score = scoreText === '' ? undefined : Number(scoreText);
  if (
    oldOid.length !== newOid.length ||
    (oldMode === '000000') !== oldZero ||
    (newMode === '000000') !== newZero ||
    oldZero !== (status === 'A') ||
    newZero !== (status === 'D') ||
    ((status === 'R' || status === 'C') && score === undefined) ||
    (score !== undefined &&
      (!['R', 'C', 'M'].includes(status) || score > maxScore || scoreText.length > maxScoreDigits))
  ) {
    throw new Error('Invalid raw diff metadata');
  }
  return { status, ...(score === undefined ? {} : { score }), oldMode, newMode, oldOid, newOid };
}

export function parseStagedRaw(input: Buffer): StagedRecord[] {
  const records: StagedRecord[] = [];
  let offset = 0;
  function field(): Buffer {
    const end = input.indexOf(0, offset);
    if (end === -1 || end === offset) {
      throw new Error('Malformed or truncated raw diff');
    }
    const value = input.subarray(offset, end);
    offset = end + 1;
    return value;
  }
  while (offset < input.length) {
    const metadata = parseHeader(field());
    const first = Buffer.from(field());
    const second =
      metadata.status === 'R' || metadata.status === 'C' ? Buffer.from(field()) : first;
    records.push({
      id: String(records.length),
      ...metadata,
      sourcePath: metadata.status === 'A' ? null : first,
      destinationPath: metadata.status === 'D' ? null : second,
    });
  }
  return records;
}
