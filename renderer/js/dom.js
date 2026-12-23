export const $ = (id) => document.getElementById(id);

// The one remove control used by every list row.
export function removeButton(label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn--icon";
  button.setAttribute("aria-label", label);
  button.title = label;
  button.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>';
  return button;
}
