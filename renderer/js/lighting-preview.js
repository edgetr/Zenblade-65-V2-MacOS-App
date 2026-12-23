import { rgbToCss } from "./color.js";
import { CODE_TO_MATRIX_INDEX, keyGridColumn, LAYOUT_KEY_COUNT, ROWS } from "./layout.js";
import { keyDisplayColor } from "./preview.js";

const KEYBOARD_UNITS = 16;
export function effectPreviewKeys(lighting, phase = null) {
  return ROWS.flatMap((row, rowIndex) => {
    let x = 0;
    return row.map((key) => {
      const width = key.w;
      const previewKey = {
        ...key,
        index: CODE_TO_MATRIX_INDEX[key.code],
        row: rowIndex,
        x,
        width,
        rgb: keyDisplayColor(lighting, {
          col: x + width / 2,
          row: rowIndex,
          colCount: KEYBOARD_UNITS,
          rowCount: ROWS.length,
        }, phase),
      };
      x += width;
      return previewKey;
    });
  });
}

export function effectPreviewDescription(lighting, mode) {
  const effect = mode?.name || "selected effect";
  const colorMeaning = mode?.id === 1
    ? "Each key shows the selected base colour."
    : "Key colours show the selected pattern across the keyboard.";
  const power = lighting?.isOn ? "Lighting on." : "Lighting off.";
  return `${effect} keyboard preview. ${colorMeaning} ${power}`;
}

const previewNodes = new WeakMap();

export function paintEffectPreview(root, lighting, mode, phase = null) {
  if (!root) return;
  const previewKeys = effectPreviewKeys(lighting, phase);
  root.setAttribute("aria-label", effectPreviewDescription(lighting, mode));

  // Build the key nodes once; each repaint only updates their colours.
  let nodes = previewNodes.get(root);
  if (!nodes) {
    root.replaceChildren();
    nodes = new Map();
    const rows = ROWS.map(() => {
      const row = document.createElement("div");
      row.className = "effect-preview__row";
      root.append(row);
      return row;
    });
    previewKeys.forEach((previewKey) => {
      const key = document.createElement("span");
      key.className = "effect-preview__key";
      key.dataset.code = previewKey.code;
      key.setAttribute("aria-hidden", "true");
      key.textContent = previewKey.label;
      key.style.gridColumn = keyGridColumn(previewKey.width);
      rows[previewKey.row].append(key);
      nodes.set(previewKey.code, key);
    });
    previewNodes.set(root, nodes);
  }

  previewKeys.forEach((previewKey) => {
    const key = nodes.get(previewKey.code);
    key.style.setProperty("--preview-rgb", rgbToCss(previewKey.rgb));
  });

  if (previewKeys.length !== LAYOUT_KEY_COUNT) {
    throw new Error("Lighting preview must include every Zenblade key");
  }
}
