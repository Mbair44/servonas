export type JobScheduleSnapshot = {
  starts_at: string | null;
  ends_at: string | null;
  arrival_window_start: string | null;
  arrival_window_end: string | null;
  schedule_commitment: string | null;
};

type SubmittedSchedule = {
  starts_at: Date | null;
  ends_at: Date | null;
  arrival_window_start: Date | null;
  arrival_window_end: Date | null;
  schedule_commitment: string;
};

const timeFields = ["starts_at", "ends_at", "arrival_window_start", "arrival_window_end"] as const;

/** The edit form displays local minutes. Keep the stored instant when those
 * minutes are unchanged, including seconds and ambiguous DST instants. */
export function compareJobEditSchedule(
  stored: JobScheduleSnapshot | undefined,
  submitted: SubmittedSchedule,
  storedTechnicians: string[],
  submittedTechnicians: string[],
  timeZone: string,
) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const normalized = (value: Date | null) => value ? formatter.format(value) : null;
  const times = Object.fromEntries(timeFields.map(field => {
    const original = stored?.[field] ? new Date(stored[field]!) : null;
    const incoming = submitted[field];
    const unchanged = Boolean(stored) && normalized(original) === normalized(incoming);
    return [field, { unchanged, value: unchanged ? stored![field] : incoming?.toISOString() ?? null }];
  })) as Record<typeof timeFields[number], { unchanged: boolean; value: string | null }>;
  const sameAssignments = storedTechnicians.length === submittedTechnicians.length &&
    storedTechnicians[0] === submittedTechnicians[0] &&
    storedTechnicians.every(id => submittedTechnicians.includes(id));
  const scheduleChanged = !stored || timeFields.some(field => !times[field].unchanged) ||
    (stored.schedule_commitment ?? "fixed") !== submitted.schedule_commitment;
  const assignmentChanged = !stored || !sameAssignments;
  return {
    scheduleChanged, assignmentChanged,
    needsAvailabilityCheck: scheduleChanged || assignmentChanged,
    values: Object.fromEntries(timeFields.map(field => [field, times[field].value])) as Record<typeof timeFields[number], string | null>,
  };
}
