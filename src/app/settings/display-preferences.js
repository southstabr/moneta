const STORAGE_KEYS = Object.freeze({
  theme: "southstar.moneta.display.theme.v2",
  textSize: "spantial.readability-size.v1",
  density: "southstar.moneta.display.density.v1",
  motion: "southstar.moneta.display.motion.v1"
});

const DEFAULTS = Object.freeze({
  theme: "light",
  textSize: "normal",
  density: "comfortable",
  motion: "system"
});

const ALLOWED = Object.freeze({
  theme: ["system", "dark", "light"],
  textSize: ["normal", "large", "xlarge"],
  density: ["comfortable", "compact"],
  motion: ["system", "reduced"]
});

function safeRead(storage, preferenceKey, storageKey, fallback) {
  try {
    const value = storage?.getItem?.(storageKey);
    return ALLOWED[preferenceKey].includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function getStorage(explicit) {
  if (explicit) return explicit;
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function readDisplayPreferences(storage) {
  const target = getStorage(storage);
  return Object.freeze(Object.fromEntries(Object.entries(DEFAULTS).map(([key, fallback]) => [
    key,
    safeRead(target, key, STORAGE_KEYS[key], fallback)
  ])));
}

export function applyDisplayPreferences(root = document, preferences = readDisplayPreferences()) {
  const element = root.documentElement ?? root;
  const normalised = Object.fromEntries(Object.entries(DEFAULTS).map(([key, fallback]) => [
    key,
    ALLOWED[key].includes(preferences?.[key]) ? preferences[key] : fallback
  ]));
  element.dataset.theme = normalised.theme;
  element.dataset.textSize = normalised.textSize;
  element.dataset.density = normalised.density;
  element.dataset.motion = normalised.motion;
  return Object.freeze(normalised);
}

export function setDisplayPreference(key, value, options = {}) {
  if (!Object.hasOwn(ALLOWED, key) || !ALLOWED[key].includes(value)) {
    throw new TypeError("Unsupported display preference: " + key);
  }
  const target = getStorage(options.storage);
  try {
    target?.setItem?.(STORAGE_KEYS[key], value);
  } catch {
    // The preference remains active for this page view even when storage is unavailable.
  }
  const preferences = { ...readDisplayPreferences(target), [key]: value };
  applyDisplayPreferences(options.root ?? document, preferences);
  return Object.freeze(preferences);
}

export const DISPLAY_PREFERENCE_OPTIONS = Object.freeze({
  theme: Object.freeze([
    Object.freeze({ value: "system", label: "Use device setting", description: "Follow the appearance selected on this device." }),
    Object.freeze({ value: "dark", label: "Dark", description: "A restrained, low-light workspace." }),
    Object.freeze({ value: "light", label: "Light", description: "A bright, high-contrast workspace." })
  ]),
  textSize: Object.freeze([
    Object.freeze({ value: "normal", label: "Standard", description: "The intended MONETA reading size." }),
    Object.freeze({ value: "large", label: "Large", description: "A more spacious reading scale." }),
    Object.freeze({ value: "xlarge", label: "Up to 200% text", description: "Enlarges the interface text to twice its standard scale." })
  ]),
  density: Object.freeze([
    Object.freeze({ value: "comfortable", label: "Comfortable", description: "More breathing room between information." }),
    Object.freeze({ value: "compact", label: "Compact", description: "More information within the same space." })
  ]),
  motion: Object.freeze([
    Object.freeze({ value: "system", label: "Use device setting", description: "Respect the device reduced-motion preference." }),
    Object.freeze({ value: "reduced", label: "Reduce motion", description: "Use restrained or no interface animation." })
  ])
});
