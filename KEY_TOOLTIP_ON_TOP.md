# Shortcut tooltip above the help tooltip

How the small tooltip with the keyboard shortcut (`⌘ S`) is kept on top of the bigger help card of the same button.

Code: `dollhouse/src/ui/controls.ts` (`tooltip`, `raiseKeyTips`, `explainDisabled`, `withKeybinding`),
`dollhouse/src/ui/dom.ts` (`openPopover`, `closePopover`), `dollhouse/src/ui/ui.css` (`.dh-key`, `.keybinding-tip`).

## Problem

One button has two tooltips, both shown on hover:

- **help card** (`.dh-tip`): name, what, how. Bound to the button with `interestfor`
- **shortcut** (`.keybinding-tip`): bound to a `<span class="keybinding-wrap">` around the button with
  `data-popover-hover` (skill `key-span-tooltip-vanilla`)

They overlap, and the card covered the shortcut whenever the card opened second.

## Why `z-index` does not help

An open popover is in the **top layer** of the browser. Elements there are stacked only by the order in which they were
opened: last opened is on top. `z-index` has no effect between them, and neither does the order in the html.

So the only way to raise a popover is to close it and open it again.

## Solution

### 1. The shortcut is `popover="manual"`

Two `hint` popovers close each other, so both could never be visible. The card stays `hint`, the shortcut is `manual`:

```html
<span class="dh-key">
  <span class="keybinding-wrap" popovertarget="key-save" popovertargetaction="hide" data-popover-hover>
    <button type="button" interestfor="tip-save" data-keybinding="save::mod+s">Save</button>
  </span>
  <span id="key-save" popover="manual" data-popover class="bottomright keybinding-tip"></span>
</span>

<div id="tip-save" popover="hint" data-popover class="bottom gcp-popover-card dh-tip">...</div>
```

The shortcut stands directly after its wrap: step 3 relies on it (`previousElementSibling`).

### 2. Every card says when it opened

`toggle` is a native event of popovers, fired after the state changed. It works no matter what opened the card: hover,
keyboard focus or code.

```ts
card.addEventListener("toggle", (event) => {
  if ((event as ToggleEvent).newState === "open") {
    raiseKeyTips();
  }
});
```

### 3. Shortcuts visible at that moment are opened again

```ts
function raiseKeyTips(): void {
  for (const tip of root.querySelectorAll<HTMLElement>(".keybinding-tip:popover-open")) {
    closePopover(tip); // tip.hidePopover()
    openPopover(tip, tip.previousElementSibling as HTMLElement); // tip.showPopover({ source: wrap })
  }
}
```

- `source` is needed: `popover.css` places the popover next to the element which opened it. Without it the shortcut
  loses its button and lands in a wrong place.
- Closing and opening happen in the same task, so nothing is painted in between and there is no blink.

Both orders are covered:

| Opened first | Opened second | What happens                                                 |
| ------------ | ------------- | ------------------------------------------------------------ |
| card         | shortcut      | shortcut is on top already, nothing to do                    |
| shortcut     | card          | `toggle` of the card, shortcut is opened again, lands on top |

## Disabled buttons

Done together with it, because tooltips were missing there. A disabled button doesn't react to the mouse, so
`interestfor` never opens the card. The element around it does the work:

1. css lets the mouse through to the element around:

   ```css
   .dh-key {
     display: inline-flex;

     button:disabled {
       pointer-events: none;
     }
   }
   ```

2. every button has a `.dh-key` around it, also one without a shortcut
3. `explainDisabled()` listens for `mouseenter` / `mouseleave` on `.dh-key` and, only when the button is disabled, opens
   the same card after 300 ms with `openPopover(card, around)`

The card is the same element, so its `toggle` listener raises the shortcut here too. Nothing extra to write.

## Test

`dollhouse/tests/e2e/skeleton.e2e.ts`, "tooltip and shortcut are shown on hover". Being visible is not enough, a covered
element is visible for Playwright too. It asks what is really on top in the middle of the shortcut:

```ts
const onTop = () =>
  key.evaluate((tip) => {
    const { x, y, width, height } = tip.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2) === tip;
  });
await expect.poll(onTop).toBe(true);
```

Checked for an active button (Save) and a disabled one (Redo).

## To use it in another project

1. Shortcut `popover="manual"`, help card `popover="hint"`.
2. `toggle` listener on every help card.
3. On `open`: `hidePopover()` + `showPopover({ source })` for every open shortcut.
4. Disabled buttons: `pointer-events: none` + hover handled by the element around.

Limit: only help cards created by `tooltip()` raise the shortcut. Any other popover opened later (menu, confirmation,
toast) still covers it. That is intended: these matter more than a hint.
