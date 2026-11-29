import { isRecord } from '@devastion/pi-lib';

import { LOGIN_COMMAND, PROVIDER_ID } from './meta.ts';

export type ErrorKind =
  | 'tos'
  | 'validation'
  | 'rate-limit'
  | 'overflow'
  | 'project'
  | 'auth'
  | 'server'
  | 'http';

export type ClassifiedError = {
  readonly kind: ErrorKind;
  readonly status: number;
  /** Safe to show: secrets are scrubbed and the text is cut. */
  readonly message: string;
};

const REDACTED = '[redacted]';
const MAX_DETAIL = 300;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY = 429;
const HTTP_SERVER_ERROR = 500;
const MIN_KNOWN_SECRET = 8;

const SECRET_PATTERNS: readonly RegExp[] = [
  /Bearer\s+[\w.~+/=-]+/giu,
  /ya29\.[\w.-]+/gu,
  /1\/\/[\w-]{20,}/gu,
  /GOCSPX-[\w-]+/gu,
];

/** `access_token": "…"` and `client_secret=…` forms, as in JSON bodies and form posts. */
const KEY_VALUE_PATTERN =
  /(?<key>["']?(?:access_token|refresh_token|id_token|client_secret|code_verifier)["']?\s*[:=]\s*)["']?[^"'&\s,}]+["']?/giu;

/** Removes bearer tokens, Google token shapes and every literal in `known` from `text`. */
export function scrubSecrets(text: string, known: readonly string[] = []): string {
  let result = text;
  for (const secret of known) {
    if (secret.length >= MIN_KNOWN_SECRET) {
      result = result.split(secret).join(REDACTED);
    }
  }
  for (const pattern of SECRET_PATTERNS) {
    result = result.replaceAll(pattern, REDACTED);
  }
  return result.replaceAll(KEY_VALUE_PATTERN, `$<key>${REDACTED}`);
}

type ErrorBody = {
  readonly message: string;
  readonly status: string;
  readonly reasons: readonly string[];
  readonly validationUrl: string | undefined;
};

function parseDetails(details: unknown): { reasons: string[]; validationUrl: string | undefined } {
  const reasons: string[] = [];
  let validationUrl: string | undefined;
  for (const entry of Array.isArray(details) ? (details as unknown[]) : []) {
    if (isRecord(entry)) {
      if (typeof entry['reason'] === 'string') {
        reasons.push(entry['reason']);
      }
      const { metadata } = entry;
      const url = isRecord(metadata) ? metadata['validation_url'] : undefined;
      if (typeof url === 'string') {
        validationUrl = url;
      }
    }
  }
  return { reasons, validationUrl };
}

function parseBody(body: string): ErrorBody {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { message: body, status: '', reasons: [], validationUrl: undefined };
  }
  const error = isRecord(parsed) && isRecord(parsed['error']) ? parsed['error'] : undefined;
  if (error === undefined) {
    return { message: body, status: '', reasons: [], validationUrl: undefined };
  }
  const { reasons, validationUrl } = parseDetails(error['details']);
  return {
    message: typeof error['message'] === 'string' ? error['message'] : body,
    status: typeof error['status'] === 'string' ? error['status'] : '',
    reasons,
    validationUrl,
  };
}

function detail(text: string): string {
  const flat = scrubSecrets(text).replaceAll(/\s+/gu, ' ').trim();
  return flat.length > MAX_DETAIL ? `${flat.slice(0, MAX_DETAIL)}…` : flat;
}

function trustedValidationUrl(value: string | undefined): string | undefined {
  if (value === undefined || !URL.canParse(value)) {
    return undefined;
  }
  const url = new URL(value);
  const { hostname: host } = url;
  const google = host === 'google.com' || host.endsWith('.google.com');
  return url.protocol === 'https:' && google ? url.href : undefined;
}

const TOS_PATTERN =
  /terms of service|tos[_ ]violation|violat\w* .*(?:policy|terms)|account.*(?:disabled|suspended)/iu;
const OVERFLOW_PATTERN =
  /token count.*exceed|exceeds? the maximum number of (?:input )?tokens|input.*too long|prompt is too long|context (?:length|window)|too many (?:input )?tokens/iu;

function isTos(body: ErrorBody): boolean {
  return body.reasons.includes('TOS_VIOLATION') || TOS_PATTERN.test(body.message);
}

function isValidation(body: ErrorBody): boolean {
  return (
    body.reasons.includes('VALIDATION_REQUIRED') ||
    body.status === 'VALIDATION_REQUIRED' ||
    body.message.includes('VALIDATION_REQUIRED')
  );
}

function forbidden(body: ErrorBody, status: number): ClassifiedError {
  if (isTos(body)) {
    return {
      kind: 'tos',
      status,
      message:
        `${PROVIDER_ID}: Google rejected the account (403, terms of service). ` +
        'Requests stay blocked until /antigravity refresh. The account may be restricted.',
    };
  }
  if (isValidation(body)) {
    const url = trustedValidationUrl(body.validationUrl);
    return {
      kind: 'validation',
      status,
      message: `${PROVIDER_ID}: Google requires account validation (VALIDATION_REQUIRED).${
        url === undefined ? ' Complete it in your Google account.' : ` Open ${url}`
      }`,
    };
  }
  return {
    kind: 'project',
    status,
    message: `${PROVIDER_ID}: project not accessible (${status}); set projectId in antigravity.json or ANTIGRAVITY_PROJECT_ID. ${detail(body.message)}`,
  };
}

/** Maps an HTTP error response to one user-facing message. A 429 is never a context overflow. */
export function classifyHttpError(status: number, bodyText: string): ClassifiedError {
  const body = parseBody(bodyText);
  if (status === HTTP_TOO_MANY) {
    return {
      kind: 'rate-limit',
      status,
      message: `${PROVIDER_ID}: rate limit reached (429); try again later. ${detail(body.message)}`,
    };
  }
  if (status === HTTP_FORBIDDEN) {
    return forbidden(body, status);
  }
  if (isValidation(body)) {
    return forbidden(body, status);
  }
  if (status === HTTP_NOT_FOUND) {
    return {
      kind: 'project',
      status,
      message: `${PROVIDER_ID}: project or model not found (404); check projectId. ${detail(body.message)}`,
    };
  }
  if (status === HTTP_UNAUTHORIZED) {
    return {
      kind: 'auth',
      status,
      message: `${PROVIDER_ID}: unauthorized (401); run ${LOGIN_COMMAND}`,
    };
  }
  if (status === HTTP_BAD_REQUEST && OVERFLOW_PATTERN.test(body.message)) {
    return {
      kind: 'overflow',
      status,
      message: `${PROVIDER_ID}: prompt is too long: input token count exceeds the maximum (400). ${detail(body.message)}`,
    };
  }
  if (status >= HTTP_SERVER_ERROR) {
    return {
      kind: 'server',
      status,
      message: `${PROVIDER_ID}: server error (${status}); try again. ${detail(body.message)}`,
    };
  }
  return {
    kind: 'http',
    status,
    message: `${PROVIDER_ID}: request failed (${status}). ${detail(body.message)}`,
  };
}
