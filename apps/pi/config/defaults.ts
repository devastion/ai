import keybindings from './keybindings.ts';
import settings from './settings.ts';

export function configDefaults(): Map<string, object> {
  return new Map<string, object>([
    ['settings.json', settings],
    ['keybindings.json', keybindings],
  ]);
}
