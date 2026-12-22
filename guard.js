// Runs before T3 Code's own scripts. A frontend built for another release can break against the
// installed app, so after T3 Code updates this returns to the official frontend by itself.
(async () => {
  const bridge = window.desktopBridge;
  if (!bridge?.getUpdateState || !bridge.restoreBundledFrontend) return;
  const { currentVersion } = await bridge.getUpdateState();
  if (currentVersion && currentVersion !== "__BUILT_VERSION__") await bridge.restoreBundledFrontend();
})().catch((error) => console.warn("yerba guard", error));
