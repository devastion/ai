// Hammerspoon config, ported from my old Lua setup.
const hyper = ["cmd", "alt", "ctrl"];

hs.hotkey.bind(hyper, "h", function () {
  hs.alert.show("Hello from Hammerspoon");
});

hs.hotkey.bind(hyper, "i", function () {
  const ip = hs.execute("ipconfig getifaddr en0");
  hs.alert.show("IP: " + ip);
});

const log = hs.logger.new("init", "info");
hs.hotkey.bind(hyper, "l", function () {
  log.i("reloading");
  hs.reload();
});

hs.hotkey.bind(hyper, "k", function () {
  const win = hs.window.focusedWindow();
  win.moveToUnit(hs.geometry.rect(0, 0, 0.5, 1));
});

const saved = hs.settings.get("lastRun");
hs.settings.set("lastRun", Date.now());
