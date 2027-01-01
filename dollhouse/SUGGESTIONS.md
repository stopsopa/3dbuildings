# SUGGESTIONS — review of PLAN.md

Each section: what is wrong (plain words) → what to do.

Items 1–63 and 65–67 are decided — see `SOLVED.md`. One item is open: it depends on what the user wants on the real site first.

---

## 64. There is no smaller finishing line before the very end

**Problem.** Thirteen stages, about 70 elements, ten themes, editor, tuner, 21 tour pages. Nothing usable on the real site is defined before all of it is done, and the host-side integration — the stated main requirement — would be tried for the first time at the end.

**Solution.** Name milestones at which the component is actually mounted in the real host project, so integration problems surface early:

| milestone | after stage | what the real site can do |
| --- | --- | --- |
| **M1 — embed** | 2 | show a simple house (walls, doors, windows, `generic` look) on a page; admin edits and saves through host's API |
| **M2 — whole house** | 6 | levels, roofs, garden, interior with reference elements; peel |
| **M3 — presentable** | 8 | icons with host events, full tuner — usable for real content in `generic` theme |
| **M4 — complete** | 13 | full catalogue, all themes |

Each milestone ends with a short check in the host project, not only on tour pages.
