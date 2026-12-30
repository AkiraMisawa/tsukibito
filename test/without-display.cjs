// Runs before the app on Linux, where the tests have no display. The library that draws the menu of the
// icon would end the app there. test/installed.ts gives the app a display and the real menu.
require("electron").Tray.prototype.setContextMenu = () => {};
