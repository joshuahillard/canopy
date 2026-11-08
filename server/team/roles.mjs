export const ROLES = ["owner", "admin", "member", "viewer"];

const ALLOWED = {
  startSession: ["owner", "admin", "member"],
  readAllSessions: ["owner", "admin"],
  readAudit: ["owner", "admin"],
};

export function roleFor(groups, roleMap, noGroupFallback = false) {
  const list = (Array.isArray(groups) ? groups : [groups]).filter((g) => typeof g === "string");
  let best = -1;
  for (const g of list) {
    if (!Object.hasOwn(roleMap, g)) continue;
    const i = ROLES.indexOf(roleMap[g]);
    if (i !== -1 && (best === -1 || i < best)) best = i;
  }
  if (best !== -1) return ROLES[best];
  return noGroupFallback ? "viewer" : null;
}

export const can = (role, action) => !!role && (ALLOWED[action]?.includes(role) ?? false);
