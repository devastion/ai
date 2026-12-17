import { isRecord } from '@devastion/shared/json';
import { truncateHead } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { createParser } from 'eventsource-parser';
import { Type } from 'typebox';
import type { Static } from 'typebox';
import { Check } from 'typebox/value';

import { overflowEvent } from '../../../apps/pi/lib/overflow.ts';
import { sessionMask } from '../../../apps/pi/lib/secrets.ts';
import { cleanText } from '../../../apps/pi/lib/text.ts';

const timeout = 30_000;
const maxResponseBytes = 1024 * 1024;
const outputLimits = { maxBytes: 40 * 1024, maxLines: 1000 };
const outputNote = 'Output is capped at 40 KiB or 1,000 lines.';
const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: true,
};
const question = Type.String({ maxLength: 2000, pattern: String.raw`\S` });
const repoName = /^[A-Za-z\d][A-Za-z\d-]*\/(?!\.{1,2}$)[A-Za-z\d_.-]+$/;
const clean = cleanText;

function textResult(pi: ExtensionAPI, id: string, text: string) {
  const value = sessionMask(pi.events).mask(clean(text).trimEnd());
  const preview = truncateHead(value, outputLimits);
  if (preview.truncated || Buffer.byteLength(value) >= 12 * 1024) {
    pi.events.emit(overflowEvent, { id, text: value });
  }
  const content = preview.firstLineExceedsLimit
    ? new TextDecoder().decode(
        new TextEncoder().encode(value).subarray(0, outputLimits.maxBytes),
        { stream: true },
      )
    : preview.content;
  return {
    content: [
      {
        type: 'text' as const,
        text: preview.truncated
          ? `${content}\n\n[Output truncated. Open the source for the rest.]`
          : content || 'No content returned.',
      },
    ],
    details: undefined,
  };
}

async function request(
  service: string,
  url: string | URL,
  init: RequestInit,
  signal?: AbortSignal,
) {
  const deadline = AbortSignal.timeout(timeout);
  const response: Response = await fetch(url, {
    ...init,
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    const hint =
      service === 'Exa' && [403, 429].includes(response.status)
        ? ' Set EXA_API_KEY if keyless access is blocked or rate-limited.'
        : '';
    throw new Error(`${service} returned HTTP ${response.status}.${hint}`);
  }
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  const contentType = response.headers.get('content-type') ?? '';
  const sse = contentType.startsWith('text/event-stream');
  const events: Array<string> = [];
  const parser = sse
    ? createParser({
        maxBufferSize: maxResponseBytes,
        onEvent: ({ data }) => events.push(data),
      })
    : undefined;
  let body = '';
  let bytes = 0;
  if (reader) {
    try {
      while (true) {
        const result: unknown = await reader.read();
        if (!isRecord(result)) {
          throw new Error(`${service} returned an invalid response stream.`);
        }
        if (result.done === true) {
          break;
        }
        if (!(result.value instanceof Uint8Array)) {
          throw new Error(`${service} returned an invalid response stream.`);
        }
        const value = result.value;
        bytes += value.byteLength;
        if (bytes > maxResponseBytes) {
          throw new Error(`${service} response exceeded 1 MiB.`);
        }
        const chunk = decoder.decode(value, { stream: true });
        if (parser) {
          parser.feed(chunk);
        } else {
          body += chunk;
        }
      }
      const final = decoder.decode();
      if (parser) {
        parser.feed(final);
        parser.reset({ consume: true });
      } else {
        body += final;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }
  return { body, events: parser ? events : [body] };
}

const exaReplySchema = Type.Union([
  Type.Null(),
  Type.Object(
    {
      id: Type.Optional(Type.Number()),
      error: Type.Optional(
        Type.Object(
          { message: Type.Optional(Type.String()) },
          { additionalProperties: true },
        ),
      ),
      result: Type.Optional(
        Type.Object(
          {
            isError: Type.Optional(Type.Boolean()),
            _meta: Type.Optional(
              Type.Object(
                { 'ai.exa/rateLimited': Type.Optional(Type.Boolean()) },
                { additionalProperties: true },
              ),
            ),
            content: Type.Optional(
              Type.Array(
                Type.Object(
                  { type: Type.String(), text: Type.Optional(Type.String()) },
                  { additionalProperties: true },
                ),
              ),
            ),
          },
          { additionalProperties: true },
        ),
      ),
    },
    { additionalProperties: true },
  ),
]);
type ExaReply = Static<typeof exaReplySchema>;

function isExaReply(value: unknown): value is ExaReply {
  return Check(exaReplySchema, value);
}

async function exa(
  name: 'web_search_exa' | 'web_fetch_exa',
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<string> {
  const key = process.env.EXA_API_KEY?.trim();
  const { events } = await request(
    'Exa',
    `https://mcp.exa.ai/mcp?tools=${name}`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json',
        ...(key && { 'x-api-key': key }),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    },
    signal,
  );
  for (const event of events) {
    if (!event.trim()) {
      continue;
    }
    const parsed: unknown = JSON.parse(event);
    if (!isExaReply(parsed)) {
      continue;
    }
    const reply = parsed;
    if (reply?.id !== 1) {
      continue;
    }
    if (reply.error) {
      throw new Error(
        clean(reply.error.message || 'Exa request failed.').slice(0, 1000),
      );
    }
    if (reply.result?._meta?.['ai.exa/rateLimited']) {
      throw new Error(
        'Exa rate limit reached. Set EXA_API_KEY for higher limits.',
      );
    }
    const blocks = reply.result?.content;
    const text = Array.isArray(blocks)
      ? blocks
          .flatMap((block) =>
            block?.type === 'text' && typeof block.text === 'string'
              ? [block.text]
              : [],
          )
          .join('\n\n')
      : '';
    if (reply.result?.isError) {
      throw new Error(clean(text).slice(0, 1000) || 'Exa tool failed.');
    }
    if (text.trim()) {
      return text;
    }
  }
  throw new Error('Exa returned no text result.');
}

function pageUrl(value: string): string {
  const url = URL.parse(value);
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error('Provide public HTTP(S) URLs without credentials.');
  }
  url.hash = '';
  return url.href;
}

export default function web(pi: ExtensionAPI): void {
  pi.registerTool({
    name: 'web_search',
    label: 'Web Search',
    description: `Search the public web with Exa. Returns source URLs and excerpts. ${outputNote}`,
    annotations: readOnly,
    parameters: Type.Object({
      query: question,
      objective: Type.Optional(
        Type.String({
          maxLength: 4096,
          pattern: String.raw`\S`,
          description:
            'Which sources and facts to prioritize. Defaults to the query.',
        }),
      ),
      numResults: Type.Optional(Type.Integer({ minimum: 1, maximum: 10 })),
    }),
    async execute(_id, { query, objective = query, numResults = 5 }, signal) {
      return textResult(
        pi,
        _id,
        await exa('web_search_exa', { query, objective, numResults }, signal),
      );
    },
  });

  pi.registerTool({
    name: 'web_fetch',
    label: 'Web Fetch',
    description: `Fetch readable text from up to four public HTTP(S) pages via Exa. Do not send private or signed URLs. ${outputNote}`,
    annotations: readOnly,
    parameters: Type.Object({
      urls: Type.Array(Type.String({ maxLength: 2048 }), {
        minItems: 1,
        maxItems: 4,
      }),
      offset: Type.Optional(
        Type.Integer({
          minimum: 0,
          description:
            'Use the offset Exa returned to continue reading one URL.',
        }),
      ),
    }),
    async execute(_id, { urls, offset }, signal) {
      const pages = [...new Set(urls.map(pageUrl))];
      if (offset !== undefined && pages.length !== 1) {
        throw new Error('Pass one URL when continuing from an offset.');
      }
      return textResult(
        pi,
        _id,
        await exa(
          'web_fetch_exa',
          {
            urls: pages,
            offset,
            maxCharacters: Math.floor(16_000 / pages.length),
          },
          signal,
        ),
      );
    },
  });

  const context7Key = process.env.CONTEXT7_API_KEY?.trim();
  if (context7Key) {
    pi.registerTool({
      name: 'docs_fetch',
      label: 'Documentation Fetch',
      description: `Find library documentation and code examples with Context7. Specify a version if known. ${outputNote}`,
      annotations: readOnly,
      parameters: Type.Object({
        query: question,
        library: Type.Optional(
          Type.String({
            minLength: 1,
            maxLength: 120,
            description: 'Library name or Context7 ID, e.g. /vercel/next.js.',
          }),
        ),
        version: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
        language: Type.Optional(Type.String({ minLength: 1, maxLength: 40 })),
      }),
      async execute(_id, { query, library, version, language }, signal) {
        const url = new URL('https://context7.com/api/v3/search');
        url.search = new URLSearchParams({
          query,
          type: 'txt',
          ...(library && { library }),
          ...(version && { version }),
          ...(language && { language }),
        }).toString();
        const { body } = await request(
          'Context7',
          url,
          { headers: { Authorization: `Bearer ${context7Key}` } },
          signal,
        );
        return textResult(pi, _id, body);
      },
    });
  }

  pi.registerTool({
    name: 'github',
    label: 'GitHub',
    description: `Read a GitHub repository, issue, pull request, or PR diff with the local gh CLI. Issue and PR views include comments. ${outputNote}`,
    annotations: readOnly,
    parameters: Type.Object(
      {
        action: Type.Union([
          Type.Literal('repo'),
          Type.Literal('issue'),
          Type.Literal('pr'),
          Type.Literal('diff'),
        ]),
        repo: Type.String({
          maxLength: 140,
          pattern: repoName.source,
          description: 'GitHub repository in owner/name form.',
        }),
        number: Type.Optional(
          Type.Integer({
            minimum: 1,
            maximum: 2_147_483_647,
            description:
              'Issue or pull request number. Required unless action is repo.',
          }),
        ),
      },
      { additionalProperties: false },
    ),
    async execute(_id, { action, repo, number }, signal, _update, ctx) {
      if (!repoName.test(repo)) {
        throw new Error('Use an owner/name repository.');
      }
      const repository = `github.com/${repo}`;
      let args: Array<string>;
      if (action === 'repo') {
        args = ['repo', 'view', `https://${repository}`];
      } else {
        if (!number || !Number.isSafeInteger(number) || number < 1) {
          throw new Error('Provide a positive issue or pull request number.');
        }
        const target = [String(number), '--repo', repository];
        const fields = 'number,title,url,state,author,body,comments';
        switch (action) {
          case 'issue':
            args = ['issue', 'view', ...target, '--json', fields];
            break;
          case 'pr':
            args = [
              'pr',
              'view',
              ...target,
              '--json',
              `${fields},reviews,files`,
            ];
            break;
          case 'diff':
            args = ['pr', 'diff', ...target, '--color', 'never'];
            break;
          default:
            throw new Error('Unsupported GitHub action.');
        }
      }
      signal?.throwIfAborted();
      const result = await pi.exec('gh', args, {
        cwd: ctx.cwd,
        signal,
        timeout,
        maxBuffer: maxResponseBytes,
      });
      signal?.throwIfAborted();
      if (result.truncated) {
        throw new Error('gh output exceeded 1 MiB.');
      }
      if (result.killed) {
        throw new Error('gh timed out.');
      }
      if (result.code !== 0) {
        const error = result.stderr.includes('ENOENT')
          ? 'Install the GitHub CLI (gh) and sign in with gh auth login.'
          : clean(result.stderr).trim().slice(0, 2000);
        throw new Error(error || `gh exited with code ${result.code}.`);
      }
      return textResult(pi, _id, result.stdout);
    },
  });
}
