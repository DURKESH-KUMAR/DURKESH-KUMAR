// Draws the GitHub stats card (light + dark) from public GitHub data. No dependencies.
// Usage: node scripts/stats.mjs <github-user> <output-dir>
import { mkdirSync, writeFileSync } from "node:fs";

const [user, out = "dist"] = process.argv.slice(2);
if (!user) throw new Error("Usage: node scripts/stats.mjs <github-user> <output-dir>");

const headers = { "User-Agent": "profile-stats" };
const apiHeaders = process.env.GITHUB_TOKEN
  ? { ...headers, Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
  : headers;

async function get(url, h = headers) {
  const res = await fetch(url, { headers: h });
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return res;
}

// One entry per day, read from the public contribution calendar.
async function yearOfDays(year) {
  const html = await (await get(
    `https://github.com/users/${user}/contributions?from=${year}-01-01&to=${year}-12-31`)).text();
  const counts = new Map();
  for (const [, id, text] of html.matchAll(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>([^<]*)</g)) {
    counts.set(id, Number((text.match(/^\s*([\d,]+) contribution/)?.[1] ?? "0").replace(/,/g, "")));
  }
  const days = [];
  for (const [tag] of html.matchAll(/<td[^>]*data-date=[^>]*>/g)) {
    const date = tag.match(/data-date="([^"]+)"/)[1];
    const id = tag.match(/\bid="([^"]+)"/)[1];
    if (!counts.has(id)) throw new Error(`No count for ${date}: GitHub's calendar markup may have changed`);
    if (date.startsWith(`${year}-`)) days.push({ date, count: counts.get(id) });
  }
  if (days.length < 365) throw new Error(`Only ${days.length} days found for ${year}`);
  return days;
}

const profile = await (await get(`https://api.github.com/users/${user}`, apiHeaders)).json();
const today = new Date().toISOString().slice(0, 10);
const thisYear = Number(today.slice(0, 4));
const years = [];
for (let y = Number(profile.created_at.slice(0, 4)); y <= thisYear; y++) years.push(y);

const days = (await Promise.all(years.map(yearOfDays))).flat()
  .filter(d => d.date <= today)
  .sort((a, b) => a.date.localeCompare(b.date));

const sum = list => list.reduce((n, d) => n + d.count, 0);
let longest = 0, run = 0;
for (const d of days) { run = d.count ? run + 1 : 0; longest = Math.max(longest, run); }

const byYear = years.slice(-5).map(y => ({
  label: String(y), value: sum(days.filter(d => d.date.startsWith(`${y}-`))) }));
const byMonth = Array.from({ length: 12 }, (_, i) => {
  const m = new Date(Date.UTC(thisYear, Number(today.slice(5, 7)) - 12 + i, 1));
  const key = m.toISOString().slice(0, 7);
  return {
    label: m.toLocaleString("en", { month: "short", timeZone: "UTC" })[0],
    name: m.toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" }),
    value: sum(days.filter(d => d.date.startsWith(key))),
  };
});

const tiles = [
  [sum(days), "contributions"],
  [sum(days.slice(-365)), "in the last 365 days"],
  [days.filter(d => d.count).length, "active days"],
  [longest, "day longest streak"],
  [profile.public_repos, "public repos"],
];

const themes = {
  "stats-dark": { bg: "#0d1117", line: "#30363d", ink: "#f0f6fc", muted: "#9198a1", bar: "#d9772b" },
  stats: { bg: "#ffffff", line: "#d1d9e0", ink: "#1f2328", muted: "#59636e", bar: "#b8541a" },
};

function bars(data, { x, width, base, height, thick, labelAll }, c) {
  const max = Math.max(1, ...data.map(d => d.value));
  const slot = width / data.length;
  return data.map((d, i) => {
    const cx = x + slot * (i + 0.5), h = d.value ? Math.max(4, (d.value / max) * height) : 0;
    const l = cx - thick / 2, r = cx + thick / 2, t = base - h, q = Math.min(4, h);
    const mark = h ? `<path fill="${c.bar}" d="M${l} ${base}V${t + q}Q${l} ${t} ${l + q} ${t}H${r - q}Q${r} ${t} ${r} ${t + q}V${base}Z"><title>${d.name ?? d.label}: ${d.value}</title></path>` : "";
    const value = labelAll || d.value === max
      ? `<text x="${cx}" y="${t - 8}" text-anchor="middle" font-size="16" font-weight="600" fill="${c.ink}">${d.value}</text>` : "";
    return `${mark}${value}<text x="${cx}" y="${base + 23}" text-anchor="middle" font-size="16" fill="${c.muted}">${d.label}</text>`;
  }).join("\n") + `\n<path d="M${x} ${base}.5H${x + width}" stroke="${c.line}"/>`;
}

function card(c) {
  const w = 846 / tiles.length;
  const tileSvg = tiles.map(([n, label], i) => {
    const cx = w * (i + 0.5);
    return `<text x="${cx}" y="62" text-anchor="middle" font-size="38" font-weight="600" fill="${c.ink}">${n.toLocaleString("en")}</text>
<text x="${cx}" y="88" text-anchor="middle" font-size="15" fill="${c.muted}">${label}</text>`;
  }).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 846 372" width="846" height="372" role="img" aria-label="${tiles.map(t => t.join(" ")).join(", ")}" font-family="'Segoe UI','Helvetica Neue',Arial,sans-serif">
<rect x=".5" y=".5" width="845" height="371" rx="12" fill="${c.bg}" stroke="${c.line}"/>
${tileSvg}
<path d="M28 116.5H818" stroke="${c.line}"/>
<text x="28" y="150" font-size="17" font-weight="600" fill="${c.ink}">Contributions per year</text>
${bars(byYear, { x: 28, width: 340, base: 328, height: 130, thick: 24, labelAll: true }, c)}
<text x="418" y="150" font-size="17" font-weight="600" fill="${c.ink}">Per month, last 12 months</text>
${bars(byMonth, { x: 418, width: 400, base: 328, height: 130, thick: 20, labelAll: false }, c)}
</svg>
`;
}

mkdirSync(out, { recursive: true });
for (const [name, colors] of Object.entries(themes)) writeFileSync(`${out}/${name}.svg`, card(colors));
console.log(tiles.map(t => t.join(" ")).join(" | "), byYear, byMonth.map(m => m.value).join(","));
