function successorOfferCloseCancelLogOutcome(singleResult) {
  if (!singleResult || singleResult.valid !== true) return "none";
  if (Number(singleResult.loggedCount || 0) <= 0) return "none";
  if (Number(singleResult.fallbackLoggedCount || 0) > 0) return "fallback";
  if (Number(singleResult.createdLogCount || 0) > 0) return "created";
  return "written";
}

// Shared stamp for successor offer-close Cancel writes (bob-cli-rv.7). One
// clock read per gesture, shared across every Cancel Log entry that gesture
// writes. Prefers an explicit `context.stamp`; otherwise samples the plugin
// clock once so an older caller still writes a stamped entry.
function successorOfferCloseStamp(context) {
  const candidate = context && typeof context.stamp === "string" ? context.stamp : "";
  if (typeof isTaskLogStamp === "function" && isTaskLogStamp(candidate)) {
    return candidate;
  }
  try {
    if (typeof formatTaskLogStamp === "function") {
      return formatTaskLogStamp(new Date());
    }
  } catch (_error) {}
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}
