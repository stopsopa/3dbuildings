<!-- dollhouse events guide 1, design-revision: d19c3ef4e66bedf4 -->
<!-- GENERATED from design.json on every save, do not edit -->

# Events of this house

A visitor presses an icon on the house, the viewer tells your page the name of its event. What happens then is up to the
page: open a dialog, go to another address, show a price. The viewer does nothing by itself.

## The events

| event | what the visitor pressed | id of the icon | where it is |
| ----- | ------------------------ | -------------- | ----------- |
| `bathroom.open` | Bathroom | `icon-7` | bath in Bathroom |
| `bedroom.open` | Bedroom | `icon-6` | bed in Bedroom |
| `contact.open` | Arrange a visit | `icon-1` | Hall |
| `garden.open` | Garden for children | `icon-3` | swing in the garden |
| `kitchen.open` | Kitchen | `icon-5` | kitchen run in Kitchen |
| `living.open` | Living room, 30 m² | `icon-4` | sofa in Living room |
| `parking.open` | Two parking places | `icon-2` | car in the garden |

## What arrives

One DOM event for all of them, `dollhouse:event`, sent by the element `<dollhouse-viewer>`. It bubbles. Its `detail`:

```json
{
  "event": "bathroom.open",
  "iconId": "icon-7",
  "label": "Bathroom",
  "entityId": "furniture-21"
}
```

- `event`: one of the names above. Several icons may send the same one
- `iconId`: which icon it was, stays the same when the icon is moved or renamed
- `label`: text of the icon, written for people, may change at any time. Do not compare it
- `entityId`: the thing, room or floor the icon is on

## Code to start from

```js
const viewer = document.querySelector("dollhouse-viewer");

viewer.addEventListener("dollhouse:event", ({ detail }) => {
  switch (detail.event) {
    case "bathroom.open": // Bathroom
      break;
    case "bedroom.open": // Bedroom
      break;
    case "contact.open": // Arrange a visit
      break;
    case "garden.open": // Garden for children
      break;
    case "kitchen.open": // Kitchen
      break;
    case "living.open": // Living room, 30 m²
      break;
    case "parking.open": // Two parking places
      break;
  }
});
```

With TypeScript import the names from `events.ts` beside this file: a name which is gone is then an error when you build.

The page can also point at an icon, for a list of rooms beside the house: `viewer.focusIcon("icon-7")` turns the
house so that it is seen.
