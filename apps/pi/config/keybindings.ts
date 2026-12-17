import type { KeybindingsConfig } from '@earendil-works/pi-tui';

const keybindings: KeybindingsConfig = {
  'app.model.select': [],
  'app.tree.filter.labeledOnly': [],
  'tui.select.down': ['down', 'j', 'ctrl+n', 'ctrl+j'],
  'tui.select.pageDown': ['pageDown', 'ctrl+d', 'ctrl+f'],
  'tui.select.pageUp': ['pageUp', 'ctrl+u', 'ctrl+b'],
  'tui.select.up': ['up', 'k', 'ctrl+p', 'ctrl+k'],
  'tui.altScreen.halfPageDown': ['ctrl+d'],
  'tui.altScreen.halfPageUp': ['ctrl+u'],
  'tui.altScreen.lineDown': ['alt+j'],
  'tui.altScreen.lineUp': ['alt+k'],
  'tui.altScreen.pageDown': ['pageDown', 'ctrl+f'],
  'tui.altScreen.pageUp': ['pageUp', 'ctrl+b'],
  'tui.altScreen.top': ['ctrl+home', 'alt+g'],
  'tui.altScreen.bottom': ['ctrl+end', 'alt+shift+g'],
};

export default keybindings;
