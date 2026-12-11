const cache = new Map<string, RegExp>();

function toRegExp(glob: string): RegExp {
  const cached = cache.get(glob);
  if (cached) {
    return cached;
  }
  let source = '';
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob[i] ?? '';
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          source += '(?:.*/)?';
          i += 2;
        } else {
          source += '.*';
          i += 1;
        }
      } else {
        source += '[^/]*';
      }
    } else if (c === '?') {
      source += '[^/]';
    } else {
      source += c.replaceAll(/[.+^${}()|[\]\\]/g, String.raw`\$&`);
    }
  }
  const regExp = new RegExp(`^${source}$`);
  cache.set(glob, regExp);
  return regExp;
}

export function matchesGlob(
  glob: string,
  absolute: string,
  relative: string,
): boolean {
  if (!glob.includes('/')) {
    return toRegExp(glob).test(absolute.slice(absolute.lastIndexOf('/') + 1));
  }
  if (glob.startsWith('/')) {
    return toRegExp(glob).test(absolute);
  }
  if (glob.startsWith('**/')) {
    return toRegExp(glob).test(absolute) || toRegExp(glob).test(relative);
  }
  return toRegExp(glob).test(relative);
}
