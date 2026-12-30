const zone = "America/Tijuana";
export function parishDay(instant: string | Date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(instant));
}
export function expiry(day: string) {
  // Read the offset at local evening, after either daylight-saving transition.
  const anchor = new Date(day + "T23:59:59Z");
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(anchor),
  );
  return new Date(anchor.getTime() + (23 - hour) * 3600000).toISOString();
}
export function shift(day: string, n: number) {
  return new Date(Date.parse(day + "T12:00:00Z") + n * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function attendance(rows: { status: string; is_justified: boolean }[]) {
  const present = rows.filter((x) => x.status === "present").length;
  const recorded = rows.filter(
    (x) => x.status === "present" || (x.status === "absent" && !x.is_justified),
  );
  return {
    present,
    recorded,
    attendancePercent: recorded.length
      ? Math.round((present * 100) / recorded.length)
      : null,
  };
}

// A calendar file stays on the device. No external calendar access is requested.
export function massCalendar(id: string, day: string, time: string) {
  const local =
    day.replaceAll("-", "") + "T" + time.slice(0, 5).replace(":", "") + "00";
  const stamp =
    new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//RCCES//Portal//ES",
    "BEGIN:VEVENT",
    "UID:" + id + "@rcces.notfinity.com",
    "DTSTAMP:" + stamp,
    "DTSTART;TZID=America/Tijuana:" + local,
    "SUMMARY:Servicio RCCES",
    "URL:https://rcces.notfinity.com/portal",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:-P1D",
    "DESCRIPTION:Revisa tu servicio en RCCES",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
