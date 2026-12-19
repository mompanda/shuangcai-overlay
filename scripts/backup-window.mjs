// GitHub can create a scheduled run hours late. The four earlier events
// normally do nothing. Use the actual runner clock, not the nominal cron.
export function shouldRunBackup(status, now = Date.now()) {
  const start = new Date(now);
  start.setUTCHours(13, 37, 0, 0); // 21:37 in China
  const from = start.getTime();
  const until = from + 60 * 60 * 1000; // the normal 22:37 check takes over
  return now >= from && now < until && Date.parse(status.snapshotAt) < from;
}
