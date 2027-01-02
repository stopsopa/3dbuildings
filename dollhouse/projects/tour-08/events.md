<!-- dollhouse events guide 1, design-revision: 2b27c7692baf2ac8 -->
<!-- GENERATED from design.json on every save, do not edit -->

# Events of this house

A visitor presses an icon on the house, the viewer tells your page the name of its event. What happens then is up to the
page: open a dialog, go to another address, show a price. The viewer does nothing by itself.

## The events

No icon sends an event yet.

## What arrives

One DOM event for all of them, `dollhouse:event`, sent by the element `<dollhouse-viewer>`. It bubbles. Its `detail`:

```json
{
  "event": "kitchen.open",
  "iconId": "icon-1",
  "label": "Kitchen",
  "entityId": "room-1"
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
    case "kitchen.open": // Kitchen
      break;
  }
});
```

With TypeScript import the names from `events.ts` beside this file: a name which is gone is then an error when you build.

The page can also point at an icon, for a list of rooms beside the house: `viewer.focusIcon("icon-1")` turns the
house so that it is seen.
