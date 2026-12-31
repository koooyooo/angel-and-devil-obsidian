// Plugin code uses window timers for popout-window compatibility. Node tests need the same global.
if (!("window" in globalThis)) {
  Object.defineProperty(globalThis, "window", { value: globalThis, configurable: true });
}
