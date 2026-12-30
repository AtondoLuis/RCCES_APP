import * as Romcal from "romcal";
import { isLiturgicalDate } from "@/lib/liturgy";
type Day = {
  moment: { format: (format: string) => string };
  key: string;
  type: string;
  data?: { meta?: { liturgicalColor?: string | { key: string } } };
};
const colors: Record<string, string> = {
  WHITE: "Blanco",
  RED: "Rojo",
  PURPLE: "Morado",
  VIOLET: "Morado",
  GREEN: "Verde",
  ROSE: "Rosa",
  PINK: "Rosa",
  BLACK: "Negro",
};
export function GET(request: Request) {
  const month = new URL(request.url).searchParams.get("month") ?? "";
  const year = Number(month.slice(0, 4));
  if (!isLiturgicalDate(month + "-01") || year < 2000 || year > 2100)
    return Response.json([], { status: 400 });
  const calendar = (
    Romcal as unknown as { calendarFor: (o: object, raw: boolean) => Day[] }
  ).calendarFor({ year, country: "mexico", locale: "es" }, true);
  return Response.json(
    calendar.flatMap((d) => {
      const date = d.moment.format("YYYY-MM-DD");
      if (!date.startsWith(month)) return [];
      const c = d.data?.meta?.liturgicalColor;
      const key =
        d.key === "saintAndrewTheApostle"
          ? "RED"
          : typeof c === "string"
            ? c
            : c?.key;
      return [
        {
          date,
          color: colors[key ?? ""] ?? "",
          rank:
            d.type === "SOLEMNITY"
              ? "Solemnidad"
              : d.type === "FEAST"
                ? "Fiesta"
                : "",
        },
      ];
    }),
    { headers: { "Cache-Control": "private, max-age=86400" } },
  );
}
