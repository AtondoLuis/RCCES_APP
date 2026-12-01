import { load } from "cheerio";

import * as Romcal from "romcal";
import { Seasons } from "romcal";

export type LiturgicalDay = {
  celebration: string;
  subtitle: string | null;
  source: string;
  sourceUrl: string;
};

export function isLiturgicalDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number(date.slice(0, 4)) >= 1900
    && Number.isFinite(Date.parse(`${date}T12:00:00Z`))
    && new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) === date;
}

export function getLiturgicalColor(date: string): string | null {
  if (!isLiturgicalDate(date)) return null;
  const year = Number(date.slice(0, 4));
  const calendarFor = (Romcal as unknown as {
    calendarFor: (options: { year: number; country: string; locale: string }, skipIsoConversion?: boolean) => Array<{
      key: string;
      moment: { format: (pattern: string) => string };
      data?: { meta?: { liturgicalColor?: string | { key?: string } } };
    }>;
  }).calendarFor;
  const day = calendarFor({ year, country: "mexico", locale: "es" }, true)
    .find((entry) => entry.moment.format("YYYY-MM-DD") === date);
  // Romcal 1.3.0 marks the Feast of Saint Andrew as white; the Roman liturgical norm is red for apostles.
  if (day?.key === "saintAndrewTheApostle") return "RED";
  const color = day?.data?.meta?.liturgicalColor;
  if (typeof color === "string") return color.toUpperCase();
  if (color && typeof color === "object" && "key" in color && typeof color.key === "string") {
    return color.key.toUpperCase();
  }
  return null;
}

const weekdays = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

function roman(number: number): string {
  let result = "";
  for (const [value, symbol] of [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const) {
    while (number >= value) { result += symbol; number -= value; }
  }
  return result;
}

export function baseLiturgicalDay(date: string): string | null {
  const year = Number(date.slice(0, 4));
  const weekday = weekdays[new Date(`${date}T12:00:00Z`).getUTCDay()];
  // Use the Proper of Time before sanctoral celebrations replace its ferias.
  const seasons = [
    () => Seasons.laterOrdinaryTime(year),
    () => Seasons.earlyOrdinaryTime(year, "o", false),
    () => Seasons.advent(year),
    () => Seasons.lent(year),
    () => Seasons.eastertide(year),
    () => Seasons.christmastide(year, "o", false),
    () => Seasons.christmastide(year - 1, "o", false),
  ];
  for (const season of seasons) {
    const day = season().find((entry) => entry.moment.format("YYYY-MM-DD") === date);
    if (!day) continue;
    const week = Number(day.name.match(/(\d+)(?:st|nd|rd|th) (?:week|Sunday)/i)?.[1]);
    const seasonName = /Ordinary Time$/.test(day.name) ? "del tiempo ordinario"
      : /Advent$/.test(day.name) ? "de Adviento"
      : /Lent$/.test(day.name) ? "de Cuaresma"
      : /Easter$/.test(day.name) ? "de Pascua" : null;
    if (week > 0 && seasonName) {
      return weekday === "Domingo" ? `${roman(week)} Domingo ${seasonName}`
        : `${weekday} de la ${roman(week)} semana ${seasonName}`;
    }
    const octave = day.name.match(/(\d+)(?:st|nd|rd|th) day in the Octave of Christmas/);
    if (octave) return `${roman(Number(octave[1]))} día de la Octava de Navidad`;
    if (/^Easter /.test(day.name)) return `${weekday} de la Octava de Pascua`;
    if (/Holy Week$/.test(day.name)) return `${weekday} de Semana Santa`;
    if (/after Ash Wednesday$/.test(day.name)) return `${weekday} después de Ceniza`;
    if (/before Epiphany$/.test(day.name)) return `${weekday} antes de la Epifanía`;
    if (/after Epiphany$/.test(day.name)) return `${weekday} después de la Epifanía`;
    if (/Christmastide$/.test(day.name)) return `${weekday} del tiempo de Navidad`;
    return null;
  }
  return null;
}

export function parseEwtnLiturgy(html: string, date: string): LiturgicalDay {
  const $ = load(html);
  const sourceUrl = `https://www.ewtn.com/es/lecturas/${date}`;
  if ($('link[rel="canonical"]').attr("href") !== sourceUrl) throw new Error("Liturgical date mismatch");
  const title = $('[data-component="daily-readings-page-title"]').first().text().replace(/\s+/g, " ").trim();
  if (!title || title.length > 300) throw new Error("Missing liturgical title");
  const name = title.replace(/^Octava de la Natividad:\s*/i, "");
  const isTemporal = /^(?:[IVXLCDM]+\s+)?Domingo\b/i.test(name)
    || /^(?:Lunes|Martes|Miércoles|Jueves|Viernes|Sábado)\b/i.test(name);
  const isSanctoral = /\((?:Memoria(?: Libre| Opcional)?|Fiesta|Solemnidad)\)/i.test(name)
    || /^(?:San(?:ta|to|tos|tas)?\b|Beato|Beata|Nuestra Señora|Solemnidad|Fiesta|Memoria|Inmaculada|Asunción)/i.test(name);
  const base = !isTemporal && isSanctoral ? baseLiturgicalDay(date) : null;
  return {
    celebration: base ?? title,
    subtitle: base && base !== name ? name : null,
    source: "EWTN",
    sourceUrl,
  };
}

export type DailyReading = { reference: string | null; text: string; refrain?: string; ending?: string };
export type DailyReadings = {
  firstReading: DailyReading | null;
  psalm: DailyReading | null;
  secondReading: DailyReading | null;
  gospel: DailyReading | null;
  source: "CEM" | "EWTN";
  sourceUrl: string;
  diocesanSourceUrl: string;
  liturgicalColor: string | null;
};

function readingSectionKey(value: string): keyof Pick<DailyReadings, "firstReading" | "psalm" | "secondReading" | "gospel"> | null {
  const normalized = value.replace(/\s+/g, " ").trim().toLocaleLowerCase("es");
  if (/^(primera lectura|lectura 1)$/.test(normalized)) return "firstReading";
  if (/^(segunda lectura|lectura 2)$/.test(normalized)) return "secondReading";
  if (/^(salmo(?: responsorial)?)$/.test(normalized)) return "psalm";
  if (/^evangelio$/.test(normalized)) return "gospel";
  return null;
}

export function parseEwtnReadings(html: string, date: string): DailyReadings {
  const $ = load(html);
  const sourceUrl = `https://www.ewtn.com/es/lecturas/${date}`;
  const canonical = $('link[rel="canonical"]').attr("href");
  if (canonical) {
    try {
      const canonicalUrl = new URL(canonical);
      if (!canonicalUrl.hostname.endsWith("ewtn.com") || !canonicalUrl.pathname.endsWith(date)) {
        throw new Error("Liturgical date mismatch");
      }
    } catch {
      throw new Error("Invalid EWTN canonical URL");
    }
  }

  const result: DailyReadings = {
    firstReading: null,
    psalm: null,
    secondReading: null,
    gospel: null,
    source: "EWTN",
    sourceUrl,
    diocesanSourceUrl: "https://iglesiatijuana.org/web/",
    liturgicalColor: getLiturgicalColor(date),
  };
  const main = $("main").first();
  const root = main.length ? main : $("body");
  const blocks = root.find("h1,h2,h3,h4,h5,p,li").toArray();
  let active: keyof Pick<DailyReadings, "firstReading" | "psalm" | "secondReading" | "gospel"> | null = null;
  const values: Record<string, { reference: string | null; parts: string[] }> = {};
  for (const block of blocks) {
    const node = $(block);
    const text = node.text().replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (/^h[1-5]$/.test(block.tagName.toLowerCase())) {
      const key = readingSectionKey(text);
      if (key) {
        active = key;
        values[key] ??= { reference: null, parts: [] };
        continue;
      }
      if (active && !values[active]?.reference && /\d/.test(text) && text.length < 120) {
        values[active].reference = text;
      }
      continue;
    }
    if (active) values[active].parts.push(text);
  }
  for (const key of ["firstReading", "psalm", "secondReading", "gospel"] as const) {
    const item = values[key];
    if (item && item.parts.length) {
      let paragraphs = item.parts.join("\n\n").split(/\n\n+/);
      const endingIndex = paragraphs.findIndex((paragraph) => /^PALABRA (?:DEL SEÑOR|DE DIOS)\b/i.test(paragraph.trim()));
      const ending = endingIndex >= 0 ? paragraphs[endingIndex].trim() : undefined;
      if (endingIndex >= 0) paragraphs = paragraphs.slice(0, endingIndex);
      let text = paragraphs.join("\n\n").slice(0, 16000);
      const reading: DailyReading = { reference: item.reference, text, ...(ending ? { ending } : {}) };
      if (key === "psalm") {
        const paragraphs = text.split(/\n\n+/);
        const refrainIndex = paragraphs.findIndex((paragraph) => /^R\.\s*\S/i.test(paragraph.trim()));
        if (refrainIndex >= 0) {
          reading.refrain = paragraphs[refrainIndex].trim().replace(/^R\.\s*/i, "");
          paragraphs.splice(refrainIndex, 1);
          text = paragraphs.join("\n\n").trim();
          reading.text = text;
        }
      }
      result[key] = reading;
    }
  }
  if (!result.firstReading || !result.psalm || !result.gospel) {
    throw new Error("Incomplete daily readings from EWTN");
  }
  return result;
}

const CEM_MISAL_URL = "https://sistemas.cem.org.mx/Controller/Misal/get_misal.php";

function cemTextLines(html: string): string[] {
  const normalizedHtml = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<br\b[^>]*>/gi, "\n")
    .replace(/<\/(?:p|div|h[1-6]|li|article|section|tr|td|main|header|footer|ul|ol)>/gi, "\n");
  return load("<body>" + normalizedHtml + "</body>").text()
    .replace(/\u00a0/g, " ")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function cemSection(lines: string[], label: RegExp, nextLabels: RegExp[]): DailyReading | null {
  const start = lines.findIndex((line) => label.test(line.trim()));
  if (start < 0) return null;
  let end = lines.length;
  let ending: string | undefined;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (nextLabels.some((next) => next.test(line))) {
      end = index;
      break;
    }
    // Keep the response line with the reading, while preventing the rest of the Mass from leaking in.
    if (/^PALABRA DEL SEÑOR\b/i.test(line) || /^PALABRA DE DIOS\b/i.test(line)) {
      end = index;
      ending = line;
      break;
    }
  }
  const sectionLines = lines.slice(start + 1, end);
  const referenceIndex = sectionLines.findIndex((line) => /^(?:Del|De la|De los|De las|Del santo|Del libro|Del salmo)\b/i.test(line));
  const reference = referenceIndex >= 0 ? sectionLines[referenceIndex] : null;
  let textLines = sectionLines.filter((_, index) => index !== referenceIndex);
  let refrain: string | undefined;
  if (label.source.includes("SALMO")) {
    const refrainIndex = textLines.findIndex((line) => /^R\.\s*\S/i.test(line));
    if (refrainIndex >= 0) {
      refrain = textLines[refrainIndex].trim().replace(/^R\.\s*/i, "");
      textLines = textLines.filter((_, index) => index !== refrainIndex);
    }
  }
  const text = textLines.join("\n\n").trim();
  return text ? { reference, text: text.slice(0, 16000), ...(refrain ? { refrain } : {}), ...(ending ? { ending } : {}) } : null;
}
export function parseCemMisalReadings(html: string, date: string): DailyReadings {
  const lines = cemTextLines(html);
  const dateMarker = date + " 00:00:00";
  const markerIndex = lines.findIndex((line) => line.includes(dateMarker));
  if (markerIndex < 0) throw new Error("Date not available in CEM Misal");

  let endIndex = lines.length;
  for (let index = markerIndex + 1; index < lines.length; index += 1) {
    if (/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}.*\d{4}-\d{2}-\d{2}\s+00:00:00/.test(lines[index])) {
      endIndex = index;
      break;
    }
  }
  const block = lines.slice(markerIndex, endIndex);
  const firstLabel = /^PRIMERA LECTURA$/i;
  const psalmLabel = /^SALMO RESPONSORIAL$/i;
  const secondLabel = /^SEGUNDA LECTURA$/i;
  const gospelLabel = /^EVANGELIO$/i;
  const readingLabels = [firstLabel, psalmLabel, secondLabel, gospelLabel];
  const readings: DailyReadings = {
    firstReading: cemSection(block, firstLabel, [psalmLabel, secondLabel, gospelLabel]),
    psalm: cemSection(block, psalmLabel, [secondLabel, gospelLabel, /^ACLAMACIÓN ANTES DEL EVANGELIO\b/i]),
    secondReading: cemSection(block, secondLabel, [gospelLabel]),
    gospel: cemSection(block, gospelLabel, readingLabels.filter((label) => label !== gospelLabel).concat([/^ORACIÓN DE LOS FIELES$/i, /^LITURGIA EUCARÍSTICA$/i])),
    source: "CEM",
    sourceUrl: CEM_MISAL_URL,
    diocesanSourceUrl: "https://iglesiatijuana.org/web/",
    liturgicalColor: null,
  };
  const rankAndColor = block.slice(0, 14).join(" ");
  const color = rankAndColor.match(/(?:Solemnidad|Fiesta|Memoria(?: obligatoria)?|Feria)\.?\s*(Blanco|Rojo|Verde|Morado|Rosa|Negro)/i)?.[1];
  const colors: Record<string, string> = { blanco: "WHITE", rojo: "RED", verde: "GREEN", morado: "PURPLE", rosa: "ROSE", negro: "BLACK" };
  if (color) readings.liturgicalColor = colors[color.toLowerCase()] ?? null;

  if (!readings.firstReading || !readings.psalm || !readings.gospel) {
    throw new Error("Incomplete daily readings from CEM Misal");
  }
  return readings;
}

export async function getDailyReadings(date: string): Promise<DailyReadings> {
  try {
    const cemResponse = await fetch(CEM_MISAL_URL, {
      headers: { Accept: "text/html" },
      signal: AbortSignal.timeout(10000),
      next: { revalidate: 3600 },
    });
    if (cemResponse.ok) {
      try {
        return parseCemMisalReadings(await cemResponse.text(), date);
      } catch {
        // Some dates are not available in the current CEM Misal response; use EWTN below.
      }
    }
  } catch {
    // Keep the readings available from the fallback source if CEM is temporarily unreachable.
  }

  const response = await fetch("https://www.ewtn.com/es/lecturas/" + date, {
    headers: { Accept: "text/html" },
    signal: AbortSignal.timeout(10000),
    next: { revalidate: 86400 },
  });
  if (!response.ok) throw new Error("Liturgical readings unavailable");
  return parseEwtnReadings(await response.text(), date);
}

export async function getLiturgy(date: string): Promise<LiturgicalDay> {
  const response = await fetch(`https://www.ewtn.com/es/lecturas/${date}`, {
    headers: { Accept: "text/html" },
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 86400 },
  });
  if (!response.ok) throw new Error("Liturgical source unavailable");
  return parseEwtnLiturgy(await response.text(), date);
}
