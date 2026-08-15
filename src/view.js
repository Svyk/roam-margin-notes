export const SIDE = "side";
export const OUTLINE = "outline";

export function normalizeViewType(value) {
  if (value == null) return "";
  if (typeof value !== "string") return "";
  if (value.startsWith(":")) return value.slice(1);
  return value;
}

export function isSideView(value) {
  return normalizeViewType(value) === SIDE;
}

export function getBlockViewInfo(roamAlphaAPI, uid) {
  if (!roamAlphaAPI || !uid) return { viewType: "", childCount: 0 };
  const selector = "[:block/view-type :block/children]";
  const eid = `[:block/uid "${uid}"]`;
  let pulled = null;
  try {
    if (typeof roamAlphaAPI.data?.pull === "function") {
      pulled = roamAlphaAPI.data.pull(selector, eid);
    }
  } catch { /* fall through */ }
  if (pulled == null) {
    try {
      if (typeof roamAlphaAPI.pull === "function") {
        pulled = roamAlphaAPI.pull(selector, eid);
      }
    } catch { /* fall through */ }
  }
  if (!pulled) return { viewType: "", childCount: 0 };
  const viewType = normalizeViewType(pulled[":block/view-type"]);
  const childCount = Array.isArray(pulled[":block/children"])
    ? pulled[":block/children"].length
    : 0;
  return { viewType, childCount };
}

export async function setBlockViewType(roamAlphaAPI, uid, viewType) {
  await roamAlphaAPI.data.block.update({
    block: { uid, "block-view-type": viewType },
  });
}

export async function ensureChild(roamAlphaAPI, parentUid) {
  if (!roamAlphaAPI || !parentUid) return null;
  const info = getBlockViewInfo(roamAlphaAPI, parentUid);
  if (info.childCount > 0) return null;
  const childUid = roamAlphaAPI.util.generateUID();
  await roamAlphaAPI.data.block.create({
    location: { "parent-uid": parentUid, order: "last" },
    block: { uid: childUid, string: "" },
  });
  return childUid;
}