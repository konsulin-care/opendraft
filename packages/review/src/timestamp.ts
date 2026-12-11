/** Pad a number to at least two digits. */
function pad(value: number): string {
  return value.toString().padStart(2, '0');
}

/**
 * Format a date as a UTC `YYYYMMDD-HHmmss` timestamp.
 *
 * @param date - Date to format.
 * @returns Compact UTC timestamp.
 */
export function formatUtcTimestamp(date: Date): string {
  const year = date.getUTCFullYear().toString().padStart(4, '0');
  const month = pad(date.getUTCMonth() + 1);
  const day = pad(date.getUTCDate());
  const hours = pad(date.getUTCHours());
  const minutes = pad(date.getUTCMinutes());
  const seconds = pad(date.getUTCSeconds());
  return `${year}${month}${day}-${hours}${minutes}${seconds}`;
}
