import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function resolveToolPath(input: string, cwd: string) {
  let path = input
    .replaceAll(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/gu, ' ')
    .replace(/^@/u, '');
  if (path === '~' || path.startsWith('~/')) {
    path = join(homedir(), path.slice(2));
  }
  if (path.startsWith('file://')) {
    path = fileURLToPath(path);
  }
  return resolve(cwd, path);
}

export function privateComponent(part: string) {
  // `.sops.yaml` is the plain SOPS config with no secret values; encrypted `*.sops.*` files stay private.
  return /^(?!\.sops\.ya?ml$)(?:\.env.*|\.ssh|\.aws|\.gnupg|\.kube|\.docker|\.netrc|\.npmrc|\.pypirc|\.configstore|auth\.json|credentials(?:\.json)?|id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?|.*\.(?:pem|key|p12|pfx|keychain(?:-db)?)|keychains|sops|.*\.sops(?:\..*)?|secrets?\.ya?ml)$/iu.test(
    part,
  );
}

export function privatePath(path: string) {
  return (
    path.split(/[\\/]/u).some(privateComponent) ||
    /(?:^|\/)gcloud\/(?:application_default_credentials\.json|credentials\.db)$/iu.test(
      path,
    )
  );
}

export { isPathWithin } from '@devastion/shared/path';
