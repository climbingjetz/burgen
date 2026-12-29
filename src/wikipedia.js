// Sucht passende Artikel in der deutschen Wikipedia – über die Koordinaten und über den Namen.
// Es sind nur Vorschläge; eingetragen wird erst nach Bestätigung (WikiVorschlag.vue).
import { hasCoords } from './fields.js'
import { istBurgen } from './datenbanken.js'

const API = 'https://de.wikipedia.org/w/api.php'
const BURGWORT = /(^|[\s(-])(burg|schloss|burgruine|ruine|burgstall|festung|feste|veste|motte|turmhügel|kastell|wasserburg|wasserschloss|turmburg|höhlenburg)([\s),.-]|$)/i
const BURGTEXT = /(burg|burgruine|burgstall|schloss|festung|motte|turmhügel)(anlage)?([\s),.-]|$)/i

// Andere Datenbanken: Bauwerke aller Art, auch als Wortende (Gnadenkapelle, Rathaus)
const BAUWORT = /(kirche|kapelle|dom|münster|basilika|kathedrale|kloster|abtei|stift|turm|tor|rathaus|haus|palais|palast|schloss|burg|brücke|denkmal|brunnen|museum|halle|theater|bauwerk|gebäude)([\s),.-]|$)/i
const TITELWORT = istBurgen ? BURGWORT : BAUWORT
const TEXTWORT = istBurgen ? BURGTEXT : BAUWORT

const kern = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/(^|\s)(burg|burgruine|ruine|schloss|burgstall|festung|feste|veste|motte)(?=\s|$)/g, ' ')
    .replace(/[^a-z0-9äöüß]/g, '')

function meter(a, b) {
  const r = Math.PI / 180
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2
  return Math.round(12742000 * Math.asin(Math.sqrt(h)))
}

async function abfrage(parameter, erneut = true) {
  const p = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    prop: 'extracts|pageimages|coordinates|info', inprop: 'url',
    exintro: '1', explaintext: '1', exsentences: '2', exlimit: '10', piprop: 'thumbnail', pithumbsize: '160', colimit: '10',
    ...parameter,
  })
  const r = await fetch(`${API}?${p}`, { signal: AbortSignal.timeout(15000) })
  if (!r.ok) throw new Error(`Wikipedia antwortet nicht (${r.status}).`)
  const d = await r.json()
  if (d.error && erneut) {
    await new Promise((res) => setTimeout(res, 2000))
    return abfrage(parameter, false)
  }
  if (d.error) throw new Error('Wikipedia-Suche fehlgeschlagen.')
  return d.query?.pages || []
}

export function bewerten(burg, seiten) {
  const name = kern(burg.name)
  const ort = hasCoords(burg) ? { lat: Number(burg.lat), lon: Number(burg.lon) } : null
  return seiten
    .map((s) => {
      const c = s.coordinates?.[0]
      const abstand = ort && c ? meter(ort, c) : null
      const titel = kern(s.title)
      const gleich = !!name && titel === name
      const aehnlich = !gleich && name.length > 3 && titel.length > 3 && (titel.includes(name) || name.includes(titel))
      let punkte = gleich ? 3 : aehnlich ? 2 : 0
      if (TITELWORT.test(s.title)) punkte += 2
      else if (TEXTWORT.test(s.extract || '')) punkte += 1
      if (abstand != null) punkte += abstand < 300 ? 2 : abstand < 1000 ? 1 : 0
      if (abstand > 5000) punkte = 0 // gleicher Name, aber woanders
      return { titel: s.title, url: s.fullurl, text: s.extract || '', bild: s.thumbnail?.source || '', abstand, punkte }
    })
    .filter((s) => s.punkte >= 3)
    .sort((a, b) => b.punkte - a.punkte || (a.abstand ?? 1e9) - (b.abstand ?? 1e9))
    .slice(0, 3)
}

export async function sucheArtikel(burg) {
  const suchen = []
  if (hasCoords(burg)) suchen.push(abfrage({ generator: 'geosearch', ggscoord: `${burg.lat}|${burg.lon}`, ggsradius: '1500', ggslimit: '10' }))
  const name = String(burg.name || '').trim()
  if (name.length > 2 && !/^Unbenannt /.test(name)) suchen.push(abfrage({ generator: 'search', gsrsearch: name, gsrlimit: '10' }))
  const seiten = new Map()
  // Fällt eine der beiden Suchen aus (Wikipedia ist manchmal kurz überlastet), reicht die andere
  const erg = await Promise.allSettled(suchen)
  if (erg.length && erg.every((e) => e.status === 'rejected')) throw erg[0].reason
  for (const e of erg) for (const s of e.value || []) seiten.set(s.pageid, { ...seiten.get(s.pageid), ...s })
  return bewerten(burg, [...seiten.values()])
}
