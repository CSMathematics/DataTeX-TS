// Store hundredths so decimal input and later point totals are exact.
export function parsePoints(value: string) {
  const text = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const points = Number(text);
  return points <= 10_000 ? Math.round(points * 100) : null;
}

export function pointsText(hundredths: number | null | undefined, greek = true) {
  if (hundredths == null) return "";
  const text = (hundredths / 100).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return greek ? text.replace(".", ",") : text;
}
