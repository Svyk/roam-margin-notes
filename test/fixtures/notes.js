// Small note-tree builders for the core tests. Neutral text only.
export const b = (uid, string, children = [], order) => {
  const node = { uid, string, children };
  if (order !== undefined) node.order = order;
  return node;
};

// Children get order 0..n-1 in the given order.
export const ob = (uid, string, children = []) => ({ uid, string, children: children.map((c, i) => ({ ...c, order: i })) });

export const contractNote = () => ob("n1", "Their second argument assumes what it sets out to prove", [
  ob("c1", "contradicts:: ((hl1))"),
  ob("c2", "supports:: ((hl2)) ((hl3))"),
  ob("c3", "see also::", [ob("c3a", "((hl4))")]),
  ob("c4", "questions:: ((blk5))", [ob("c4q", "quote:: the exact highlighted words")]),
]);
