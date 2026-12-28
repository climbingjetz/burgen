// Ermittelt Land, Region, Landkreis und Gemeinde aus Koordinaten über Nominatim (OpenStreetMap).
// Übertragen werden nur die Koordinaten. Nutzungsregeln: höchstens 1 Anfrage pro Sekunde, Ergebnisse
// zwischenspeichern, Quelle nennen – https://operations.osmfoundation.org/policies/nominatim/
const URL_REVERSE = 'https://nominatim.openstreetmap.org/reverse'
const ABSTAND = 1100 // ms

export const LAGE_FELDER = ['land', 'region', 'landkreis', 'gemeinde']

const cache = new Map()
let kette = Promise.resolve()
let letzte = 0

export function ausAdresse(a) {
  if (!a?.country_code) return null
  const land = a.country_code.toUpperCase()
  const ort = a.city || a.town || a.village || a.municipality || ''
  // Kreisfreie Städte haben in Deutschland keinen Landkreis
  const landkreis = a.county || (land === 'DE' && (a.city || a.town) ? `${a.city || a.town} (kreisfreie Stadt)` : '')
  return { land, regionen: [a['ISO3166-2-lvl4'], a['ISO3166-2-lvl6']].filter(Boolean), landkreis, gemeinde: ort }
}

async function abfragen(lat, lon) {
  const warte = letzte + ABSTAND - Date.now()
  if (warte > 0) await new Promise((r) => setTimeout(r, warte))
  letzte = Date.now()
  // zoom=10: Gemeindegrenzen statt des nächstgelegenen Gebäudes – sonst droht nahe der Grenze der falsche Kreis
  const r = await fetch(`${URL_REVERSE}?format=jsonv2&zoom=10&addressdetails=1&accept-language=de&lat=${lat}&lon=${lon}`, { signal: AbortSignal.timeout(15000) })
  if (!r.ok) throw new Error(`Ortsdienst antwortet nicht (${r.status}).`)
  return ausAdresse((await r.json()).address)
}

// Gibt { land, regionen, landkreis, gemeinde } zurück, null wenn dort nichts gefunden wird
export function lageErmitteln(lat, lon) {
  const key = `${Number(lat).toFixed(5)},${Number(lon).toFixed(5)}`
  if (cache.has(key)) return Promise.resolve(cache.get(key))
  const [la, lo] = key.split(',')
  const p = kette.then(async () => {
    if (!cache.has(key)) cache.set(key, await abfragen(la, lo))
    return cache.get(key)
  })
  kette = p.catch(() => {})
  return p
}

// Trägt die Lage in die Burg ein: leere Felder und solche, die noch den automatischen Wert (auto) haben.
// Von Hand eingetragene Werte bleiben stehen und werden als "abweichend" gemeldet (außer mit ueberschreiben).
export function lageAnwenden(burg, lage, katalog, auto = {}, ueberschreiben = false) {
  const gibt = (kat, key) => katalog.some((e) => e.katalog === kat && e.schluessel === key)
  const land = gibt('LAND', lage.land) ? lage.land : ''
  const werte = {
    land,
    region: land ? lage.regionen.find((r) => gibt('REGION', r)) || '' : '',
    landkreis: lage.landkreis,
    gemeinde: lage.gemeinde,
  }
  const gesetzt = []
  const abweichend = []
  for (const k of LAGE_FELDER) {
    const alt = burg[k] || ''
    const neu = werte[k]
    if (alt === neu) {
      if (neu) auto[k] = neu
      continue
    }
    if (k === 'region' && burg.land !== land) continue // Region nur passend zum Land
    if (!alt || alt === auto[k] || (ueberschreiben && neu)) {
      burg[k] = neu
      auto[k] = neu
      if (neu) gesetzt.push(k)
    } else if (neu) abweichend.push(k)
  }
  return { gesetzt, abweichend }
}
