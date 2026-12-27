// Writes Muse's icon SVGs (light, dark, mono, small) next to this file.
// Run render.sh afterwards to turn them into AppIcon.iconset.
const out = import.meta.dir

let seed = 7
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const gaps = [184, 226, 262, 296]
const grooveLines: string[] = []
for (let r = 146; r <= 316; r += 2.6) {
  const gap = gaps.some((x) => Math.abs(x - r) < 3)
  grooveLines.push(
    gap
      ? `<circle r="${r.toFixed(1)}" stroke="#000" stroke-opacity=".55" stroke-width="3.2"/>`
      : `<circle r="${r.toFixed(1)}" stroke="#fff" stroke-opacity="${(0.025 + rnd() * 0.05).toFixed(3)}" stroke-width="1.4"/>`,
  )
}
grooveLines.push(`<circle r="312" stroke="#fff" stroke-opacity=".07" stroke-width="6"/>`)
grooveLines.push(`<circle r="140" stroke="#fff" stroke-opacity=".06" stroke-width="8"/>`)
const grooves = `<g transform="translate(512 512)" fill="none">${grooveLines.join("")}</g>`

const tile = `<rect x="100" y="100" width="824" height="824" rx="185"`
const M = `
    <g id="M">
      <rect x="463" y="474" width="7" height="76"/>
      <polygon points="463,474 487,474 520,552 506,552"/>
      <polygon points="506,552 513,552 556,474 549,474"/>
      <rect x="545" y="474" width="19" height="76"/>
      <rect x="452" y="470" width="35" height="6" rx="1"/>
      <rect x="545" y="470" width="30" height="6" rx="1"/>
      <rect x="452" y="548" width="29" height="6" rx="1"/>
      <rect x="535" y="548" width="40" height="6" rx="1"/>
    </g>`
const mPlace = `transform="translate(512 450) scale(.8) translate(-513 -512)"`

const defs = `
  <defs>
    <linearGradient id="tileLight" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e9e9e9"/></linearGradient>
    <linearGradient id="tileDark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2b2b"/><stop offset="1" stop-color="#0f0f0f"/></linearGradient>
    <linearGradient id="tileMono" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3a3a"/><stop offset="1" stop-color="#1c1c1c"/></linearGradient>
    <linearGradient id="tileEdge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="tileEdgeDk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".4" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <radialGradient id="vinylBody" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#1d1d1f"/><stop offset=".78" stop-color="#141416"/><stop offset=".97" stop-color="#0a0a0b"/><stop offset="1" stop-color="#1f1f22"/></radialGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".35" stop-color="#fff" stop-opacity=".04"/><stop offset="1" stop-color="#fff" stop-opacity=".10"/></linearGradient>
    <radialGradient id="label" cx=".38" cy=".3" r=".85"><stop offset="0" stop-color="#4f9bff"/><stop offset=".45" stop-color="#1772e6"/><stop offset="1" stop-color="#0848a0"/></radialGradient>
    <radialGradient id="labelMono" cx=".38" cy=".3" r=".85"><stop offset="0" stop-color="#f2f2f2"/><stop offset="1" stop-color="#bdbdbd"/></radialGradient>
    <radialGradient id="hole" cx=".5" cy=".35" r=".6"><stop offset="0" stop-color="#000"/><stop offset=".8" stop-color="#0b0b0b"/><stop offset="1" stop-color="#2a2a2a"/></radialGradient>
    <radialGradient id="glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#1f7bff" stop-opacity=".55"/><stop offset="1" stop-color="#1f7bff" stop-opacity="0"/></radialGradient>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="18"/></filter>
    <filter id="softer" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="40"/></filter>
    <filter id="drop" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="18" stdDeviation="20" flood-color="#000" flood-opacity=".28"/></filter>
    <clipPath id="disc"><circle cx="512" cy="512" r="322"/></clipPath>
    <clipPath id="tile">${tile}/></clipPath>${M}
  </defs>`

const record = `
  <g filter="url(#drop)">
    <circle cx="512" cy="512" r="322" fill="url(#vinylBody)"/>
    <g clip-path="url(#disc)">
      ${grooves}
      <g filter="url(#softer)" opacity=".55">
        <path d="M512 512 L 900 40 L 984 300 Z" fill="#fff" opacity=".35"/>
        <path d="M512 512 L 124 984 L 40 724 Z" fill="#fff" opacity=".35"/>
      </g>
      <g filter="url(#soft)">
        <path d="M512 512 L 930 150 L 970 240 Z" fill="#fff" opacity=".55"/>
        <path d="M512 512 L 94 874 L 54 784 Z" fill="#fff" opacity=".4"/>
      </g>
      <circle cx="512" cy="512" r="200" fill="url(#glow)" opacity=".18"/>
    </g>
    <circle cx="512" cy="512" r="320.5" fill="none" stroke="url(#rim)" stroke-width="3"/>
    <circle cx="512" cy="512" r="132" fill="#0a0a0a"/>
    <circle cx="512" cy="512" r="126" fill="url(#label)"/>
    <circle cx="512" cy="512" r="118" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width="2"/>
    <path d="M418 444 A 118 118 0 0 1 560 403" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="3" stroke-linecap="round"/>
    <use href="#M" fill="#fff" ${mPlace}/>
    <circle cx="512" cy="512" r="11" fill="url(#hole)"/>
    <rect x="482" y="552" width="60" height="4" rx="2" fill="#fff" fill-opacity=".45"/>
    <rect x="497" y="566" width="30" height="4" rx="2" fill="#fff" fill-opacity=".25"/>
  </g>`

const recordMono = `
  <circle cx="512" cy="512" r="322" fill="#0d0d0d" fill-opacity=".85"/>
  <g clip-path="url(#disc)">
    ${grooves}
    <g filter="url(#soft)">
      <path d="M512 512 L 930 150 L 970 240 Z" fill="#fff" opacity=".45"/>
      <path d="M512 512 L 94 874 L 54 784 Z" fill="#fff" opacity=".3"/>
    </g>
  </g>
  <circle cx="512" cy="512" r="320.5" fill="none" stroke="url(#rim)" stroke-width="3"/>
  <circle cx="512" cy="512" r="126" fill="url(#labelMono)"/>
  <use href="#M" fill="#1a1a1a" ${mPlace}/>
  <circle cx="512" cy="512" r="11" fill="#1a1a1a"/>
  <rect x="482" y="552" width="60" height="4" rx="2" fill="#1a1a1a" fill-opacity=".45"/>`

const recordSmall = `
  <circle cx="512" cy="512" r="330" fill="#141416"/>
  <g clip-path="url(#disc)">
    <g transform="translate(512 512)" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="14">
      <circle r="215"/><circle r="260"/><circle r="300"/>
    </g>
    <path d="M512 512 L 930 120 L 990 260 Z" fill="#fff" opacity=".22"/>
    <path d="M512 512 L 94 904 L 34 764 Z" fill="#fff" opacity=".16"/>
  </g>
  <circle cx="512" cy="512" r="170" fill="url(#label)"/>
  <circle cx="512" cy="512" r="34" fill="#0b0b0b"/>`

const svg = (title: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <title>${title}</title>${defs}${body}
</svg>
`

const files: Record<string, string> = {
  "muse-icon.svg": svg(
    "Muse, light",
    `
  ${tile} fill="url(#tileLight)"/>
  <rect x="101" y="101" width="822" height="822" rx="184" fill="none" stroke="url(#tileEdge)" stroke-width="2"/>${record}`,
  ),
  "muse-icon-dark.svg": svg(
    "Muse, dark",
    `
  ${tile} fill="url(#tileDark)"/>
  <g clip-path="url(#tile)"><circle cx="512" cy="540" r="420" fill="url(#glow)" opacity=".35"/></g>
  <rect x="101" y="101" width="822" height="822" rx="184" fill="none" stroke="url(#tileEdgeDk)" stroke-width="2"/>${record}`,
  ),
  "muse-icon-mono.svg": svg(
    "Muse, monochrome",
    `
  ${tile} fill="url(#tileMono)"/>
  <rect x="101" y="101" width="822" height="822" rx="184" fill="none" stroke="url(#tileEdgeDk)" stroke-width="2"/>${recordMono}`,
  ),
  "muse-icon-small.svg": svg(
    "Muse, 16 and 32 px",
    `
  ${tile} fill="url(#tileLight)"/>${recordSmall}`,
  ),
}
for (const [name, body] of Object.entries(files)) await Bun.write(`${out}/${name}`, body)
console.log(Object.keys(files).join("\n"))
