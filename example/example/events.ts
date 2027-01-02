// dollhouse events 2, design-revision: 260f646019ca6d8f
// GENERATED from design.json on every save, do not edit
export const DOLLHOUSE_EVENTS = ["bathroom.open","bedroom.open","contact.open","garden.open","kitchen.open","living.open","parking.open"] as const;
export type DollhouseEventName = (typeof DOLLHOUSE_EVENTS)[number];
/** id of an icon -> event it sends */
export const DOLLHOUSE_ICONS = {
  "icon-1": "contact.open",
  "icon-2": "parking.open",
  "icon-3": "garden.open",
  "icon-4": "living.open",
  "icon-5": "kitchen.open",
  "icon-6": "bedroom.open",
  "icon-7": "bathroom.open"
} as const;
/** changes when events or icons change, not with the rest of the house */
export const DOLLHOUSE_EVENTS_REVISION = "51fdeeb5";
