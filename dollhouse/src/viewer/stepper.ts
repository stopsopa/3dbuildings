/*
 * Small control in the corner of the viewer: takes the top floor off and puts it back. Plain buttons, the viewer has no
 * tooltips, their names are read by screen readers.
 * All names lie on each other and only one is seen, so it is as wide as the longest one and never changes its size.
 */
export function createStepper(document: Document, onStep: (by: 1 | -1) => void) {
  const element = document.createElement("div");
  // looks the same for a visitor and in the tuner
  element.className = "dh-peel no-gcp-css";
  element.dataset["testid"] = "peel";
  const button = (testId: string, name: string, sign: string, by: 1 | -1) => {
    const made = document.createElement("button");
    made.type = "button";
    made.dataset["testid"] = testId;
    made.setAttribute("aria-label", name);
    made.textContent = sign;
    made.addEventListener("click", () => onStep(by));
    return made;
  };
  const off = button("peel-off", "Take the top off", "\u25B2", 1);
  const back = button("peel-back", "Put it back", "\u25BC", -1);
  const label = document.createElement("output");
  label.dataset["testid"] = "peel-label";
  const names = document.createElement("div");
  names.className = "dh-peel-names";
  names.append(label);
  element.append(off, names, back);
  let known = "";
  return {
    element,
    /** top: name of what is on top now. all: every name which can be there */
    show(top: string, all: readonly string[], canTakeOff: boolean, canPutBack: boolean): void {
      label.textContent = top;
      if (known !== all.join()) {
        known = all.join();
        const others = all.map((name) => {
          const space = document.createElement("span");
          space.setAttribute("aria-hidden", "true");
          space.textContent = name;
          return space;
        });
        names.replaceChildren(label, ...others);
      }
      off.disabled = !canTakeOff;
      back.disabled = !canPutBack;
    },
  };
}
