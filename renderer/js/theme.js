import { rgbToCss } from "./color.js";
import { baseWireColor } from "./preview.js";

// The interface stays neutral with one fixed accent; only the connection dot
// shows the keyboard's own light.
export function applyTheme(lighting) {
  const on = lighting?.isOn && lighting.brightness > 0;
  const led = on ? rgbToCss(baseWireColor({ ...lighting, brightness: 100 })) : "#8a8a90";
  const root = document.documentElement;
  if (root.style.getPropertyValue("--led") !== led) {
    root.style.setProperty("--led", led);
  }
}
