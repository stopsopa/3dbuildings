/*
 * Order of the lists on the left: things of one sort stand together, without headings. What is not named here comes
 * last, by its name.
 */
const ORDER: readonly string[] = [
  // to play with
  ...["prop.ball", "prop.basketball", "prop.soccer-ball", "prop.basketball-hoop", "prop.swing"],
  // on wheels, big ones first
  ...["prop.car", "prop.sedan", "prop.combi", "prop.van", "prop.motorcycle", "prop.bicycle"],
  // what grows
  ...["prop.tree", "prop.tree-small", "prop.tree-cherry", "prop.tree-weeping-birch", "prop.tree-conifer", "prop.bush"],
  // who lives there
  ...["living.figure", "living.cat"],
  // around the house
  ...["prop.bin", "prop.shed", "prop.tank", "hose.garden", "street.road"],

  // furniture: to sit, tables, to sleep, to keep things, kitchen, bathroom, warm and nice
  ...["furniture.sofa", "furniture.armchair", "furniture.chair"],
  ...["furniture.table", "furniture.dining-set", "furniture.coffee-table"],
  ...["furniture.bed", "furniture.bedside-table"],
  ...["furniture.wardrobe", "furniture.chest-of-drawers", "furniture.cupboard", "furniture.wall-cupboard"],
  ...["furniture.bookshelf", "furniture.shelf"],
  ...["furniture.kitchen-run", "furniture.kitchen-island"],
  ...["furniture.bath", "furniture.shower", "furniture.washbasin", "furniture.toilet"],
  ...["furniture.tv", "furniture.fireplace", "furniture.rug", "furniture.picture", "furniture.mirror"],
];

export const ORDERED: readonly string[] = ORDER;

const placeOf = (id: string): number => {
  const index = ORDER.indexOf(id);
  return index < 0 ? ORDER.length : index;
};

export const byCategory = (a: { id: string; label: string }, b: { id: string; label: string }): number =>
  placeOf(a.id) - placeOf(b.id) || a.label.localeCompare(b.label);
