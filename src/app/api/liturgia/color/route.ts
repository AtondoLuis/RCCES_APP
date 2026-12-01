import { getDailyReadings, getLiturgicalColor, isLiturgicalDate } from "@/lib/liturgy";

export async function GET(request: Request) {
  const date = new URL(request.url).searchParams.get("date") ?? "";
  if (!isLiturgicalDate(date)) {
    return Response.json({ error: "Fecha inválida. Usa YYYY-MM-DD." }, { status: 400 });
  }
  try {
    const readings = await getDailyReadings(date);
    return Response.json({ color: readings.liturgicalColor ?? getLiturgicalColor(date) });
  } catch {
    return Response.json({ color: getLiturgicalColor(date) });
  }
}
