import {
  applyDisplayPreferences,
  readDisplayPreferences,
  setDisplayPreference
} from "../settings/display-preferences.js";

export { applyDisplayPreferences, readDisplayPreferences, setDisplayPreference };

export function initialiseReadabilityControls(root = document) {
  const preferences = readDisplayPreferences(root.defaultView?.localStorage);
  applyDisplayPreferences(root, preferences);

  const down = root.querySelector("#text-size-down");
  const up = root.querySelector("#text-size-up");
  const levels = ["normal", "large", "xlarge"];
  const current = () => readDisplayPreferences(root.defaultView?.localStorage).textSize;
  const label = root.querySelector("[data-text-size-label]");
  const syncLabel = () => { if (label) label.textContent = ({ normal: "100%", large: "140%", xlarge: "200%" })[current()]; };

  const onDown = () => {
    const index = levels.indexOf(current());
    setDisplayPreference("textSize", levels[Math.max(0, index - 1)], { root, storage: root.defaultView?.localStorage });
    syncLabel();
  };
  const onUp = () => {
    const index = levels.indexOf(current());
    setDisplayPreference("textSize", levels[Math.min(levels.length - 1, index + 1)], { root, storage: root.defaultView?.localStorage });
    syncLabel();
  };

  syncLabel();
  down?.addEventListener("click", onDown);
  up?.addEventListener("click", onUp);
  return () => {
    down?.removeEventListener("click", onDown);
    up?.removeEventListener("click", onUp);
  };
}
