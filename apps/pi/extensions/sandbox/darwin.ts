import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

import type { Policy } from './policy.ts';

function insensitive(pattern: string) {
  return pattern.replaceAll(
    /[a-z]/gu,
    (letter) => `[${letter}${letter.toUpperCase()}]`,
  );
}

const protectedNames = insensitive(String.raw`/\.(git|pi)(/|$)`);
const privateNames = insensitive(
  String.raw`/(\.env[^/]*|\.(ssh|aws|gnupg|kube|docker|netrc|npmrc|pypirc|configstore)|auth\.json|credentials(\.json)?|id_(rsa|dsa|ecdsa|ed25519)(_sk)?|[^/]*\.(pem|key|p12|pfx|keychain(-db)?)|keychains|sops|[^/]*\.sops(\.[^/]*)?|secrets?\.ya?ml|gcloud/(application_default_credentials\.json|credentials\.db))(/|$)`,
);

export function darwin({ root, mode, scratch, shell }: Policy) {
  const strict = mode === 'strict';
  const profile = String.raw`(version 1)
(deny default)
(allow process-fork sysctl-read)
(allow file-read-metadata (subpath "/Library/Apple")
  (path-ancestors (param "ROOT") (param "SCRATCH") "/nix/store"))
(allow file-read* (literal "/" "/dev/random" "/dev/urandom" "/dev/zero"))
(allow file-read* file-write-data (literal "/dev/null") (subpath "/dev/fd"))
(allow file-read* file-map-executable process-exec
  (subpath "/bin" "/usr/bin" "/usr/lib" "/usr/share" "/System/Library"
           "/System/Volumes/Preboot/Cryptexes/OS" "/private/var/db/timezone")
  ${strict && !shell.startsWith('/nix/store/') ? '' : '(subpath "/nix/store")'}
  ${strict ? '' : '(subpath "/Library/Developer/CommandLineTools" "/opt/homebrew")'}
  (subpath (param "ROOT")) (subpath (param "SCRATCH")))
(allow file-write* (subpath (param "SCRATCH")))
${mode === 'readonly' ? '' : '(allow file-write* (subpath (param "ROOT")))'}
(deny file-write* (literal (param "ROOT")) (regex #"${protectedNames}"))
${strict ? '(deny file-write* (subpath (param "AGENT")))' : ''}
(deny file-read* file-write* file-map-executable process-exec
  (regex #"${privateNames}"))`;
  return {
    executable: '/usr/bin/sandbox-exec',
    args: [
      '-D',
      `ROOT=${root}`,
      '-D',
      `SCRATCH=${scratch}`,
      '-D',
      `AGENT=${realpathSync(resolve(import.meta.dirname, '../..'))}`,
      '-p',
      profile,
      shell,
      '-c',
    ],
  };
}
