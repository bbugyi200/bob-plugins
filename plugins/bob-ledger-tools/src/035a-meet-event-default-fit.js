// --- Empty-length se<X> fits before the next event ------------------------
// Mirror of bob-cli's default-fit rule: when the duration digits are
// absent and the default 25 minutes would run into an open Event Task,
// rewrite the expansion to the fit draft and raise
// `pomodoro_fits_before_event`. Counted triggers keep today's warning.
// Shared contract: bob-cli's tests/fixtures/meet_event_run/vectors.json.

const EVENT_RUN_DEFAULT_UNITS = 5;

function eventRunStartFitToken(count, offsetUnits = 0, laterUnits = 0) {
  if (laterUnits) return `se${count}+${laterUnits}`;
  return offsetUnits ? `se${count}-${offsetUnits}` : `se${count}`;
}

function eventRunDefaultFitTarget(event) {
  if (event.buffer && event.buffer.beforeMin > 0) {
    return `${event.title}'s ${eventBufferPartLabel(event.buffer, "before")} buffer (${event.timeRange})`;
  }
  return eventRunWithBufferLabel(event.title, event.timeRange, event.buffer);
}

function eventRunDefaultFitNotice(name, span, event, minutes, full) {
  const session = typeof name === "string" && name.trim() ? name.trim() : "session";
  const target = eventRunDefaultFitTarget(event);
  return {
    code: "pomodoro_fits_before_event",
    message: `⇥ ${session} ${eventRunHhmm(span.start)}-${eventRunHhmm(span.end)} fits before ${target} · ${minutes}m, not 25m · ${full} for the full 25m`,
  };
}

// Crossings use `old = null` so a restart still fits even when the previous
// span already occupied the event. Null when the duration was typed, no
// conflict exists, or no positive count ends at the occupied start.
function eventRunDefaultFitPlan(lines, lineIndex, span, trigger) {
  if (!trigger || trigger.durationTyped || !span) return null;
  const crossed = eventRunNewCrossings(lines, lineIndex, span, null);
  if (crossed.length === 0) return null;
  const event = crossed[0];
  const target = eventRunFitTarget(event, "start");
  if (target == null) return null;
  const units = Math.floor(eventRunMinutesAhead(span.start, target) / STEP_MINUTES);
  if (units < 1) return null;
  return {
    units,
    event,
    full: eventRunStartFitToken(
      EVENT_RUN_DEFAULT_UNITS,
      trigger.offsetMultiplier,
      trigger.laterMultiplier,
    ),
  };
}
