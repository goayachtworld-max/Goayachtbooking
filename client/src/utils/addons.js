/* Single source of truth for booking add-ons (Create / Update / Edit booking, boarding pass,
   receipt, dashboard, bookings list). The chosen add-ons are saved as text lines in
   booking.extraDetails ("Inclusions / Services:\n- Soft Drink\n- Cake ..."), so every
   place that reads them goes through the helpers below. */

export const INCLUSIONS = ["Soft Drink", "Ice Cube", "Water Bottles", "Bluetooth Speaker", "Captain & Crew", "Snacks"];
export const DEFAULT_INCLUSIONS = INCLUSIONS.slice(0, 5); // Snacks is optional

// name = what is saved on the booking; short = tag on the dashboard / bookings list
export const PAID_ADDONS = [
  { name: "Drone Videography",      icon: "🚁", short: "Drone",       match: "drone" },
  { name: "DSLR Videography",       icon: "🎥", short: "DSLR Video",  match: "dslr videography" },
  { name: "DSLR Photography",       icon: "📷", short: "DSLR Photo",  match: "dslr photography" },
  { name: "Balloon Decoration",     icon: "🎈", short: "Balloon",     match: "ballo" }, // also matches the old "Ballon…" spelling
  { name: "Real flower Deco",       icon: "🌹", short: "Real Flower", match: "real flower" },
  { name: "Artificial flower Deco", icon: "🌸", short: "Art. Flower", match: "artificial flower" },
  { name: "Cake",                   icon: "🎂", short: "Cake",        match: "cake" },
  { name: "Beer",                   icon: "🍺", short: "Beer",        match: "beer" },
  { name: "Champagne",              icon: "🥂", short: "Champagne",   match: "champagne" },
];
export const PAID_NAMES = PAID_ADDONS.map((a) => a.name);

// Older bookings saved these names; they must keep counting as paid add-ons.
const LEGACY_PAID = ["drone - photography & videography", "dslr", "decoration"];
const PAID_KEYWORDS = [...PAID_ADDONS.map((a) => a.match), ...LEGACY_PAID];
const INCLUSION_KEYWORDS = ["soft drink", "ice cube", "water bottle", "bluetooth", "captain", "snacks"];

const clean = (l = "") => l.replace(/^[-*•]\s*/, "").trim();
export const isPaidLine = (line = "") =>
  PAID_KEYWORDS.some((k) => line.toLowerCase().includes(k)) || /\b(dj|food)\b/i.test(line); // Food / DJ: add-ons of older bookings

/** Raw paid add-on lines from extraDetails: only the services block, never the free-text notes. */
export const paidLines = (extraDetails = "") =>
  String(extraDetails || "").split("Notes:")[0].split("\n").map((l) => l.trim()).filter((l) => l && isPaidLine(l));
/* Boarding pass only: friendlier wording for some add-ons (everywhere else keeps the saved name). */
const DRONE_PASS_LABEL = "Drone Videography , Photography + 1 Reel";
export const passAddonLabel = (line = "") =>
  /drone/i.test(line) ? line.replace(/^(\s*[-*•]?\s*).*$/, (_, prefix) => `${prefix}${DRONE_PASS_LABEL}`) : line;
/** paidLines() with boarding-pass wording. Use ONLY for boarding passes. */
export const passPaidLines = (extraDetails = "") => paidLines(extraDetails).map(passAddonLabel);
export const isInclusionLine = (line = "") => INCLUSION_KEYWORDS.some((k) => line.toLowerCase().includes(k));
export const addonIcon = (name = "") => PAID_ADDONS.find((a) => name.toLowerCase().includes(a.match))?.icon || "";

/** extraDetails text -> { inclusions, paid, notes } (only the services block is scanned, never the free-text notes) */
export const splitExtras = (extraDetails = "") => {
  const [services, ...rest] = String(extraDetails || "").split("Notes:");
  const lines = services.split("\n").map(clean).filter((l) => l && !/^inclusions/i.test(l));
  return {
    inclusions: lines.filter((l) => isInclusionLine(l) && !isPaidLine(l)),
    paid: lines.filter(isPaidLine),
    notes: rest.join("Notes:").trim(),
  };
};

/** Selected items that are no longer in the current lists (kept visible so they can be removed). */
export const legacySelected = (selected = []) =>
  selected.filter((s) => !INCLUSIONS.includes(s) && !PAID_NAMES.includes(s));
