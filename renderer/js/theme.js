import { hsvToRgb, rgbToCss } from "./color.js";
import { baseWireColor } from "./preview.js";

// Soft tint of the current lighting colour, kept for callers that want a
// readable UI colour derived from the keyboard.
export function uiAccentFromLighting(lighting) {
  if (!lighting?.isOn || lighting.brightness < 22 || lighting.saturation < 25) {
    return { r: 184, g: 245, b: 200 };
  }
  return hsvToRgb(
    lighting.hue || 0,
    Math.min(30, lighting.saturation),
    94,
  );
}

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
