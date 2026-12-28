// Umwandlung zwischen App-Datensätzen und Tabellenzeilen im Google Sheet.
// Spalten werden über die Kopfzeile zugeordnet – neue Felder werden einfach angehängt.
import { ALL_FIELDS } from '../fields.js'

const TYP = Object.fromEntries(ALL_FIELDS.map((f) => [f.key, f.type]))

// Später ergänzte Felder stehen hinter allen alten Spalten. Ein Gerät mit alter App-Version schreibt nur die alten
// Spalten; die neuen bleiben dann stehen und können zur falschen Zeile gehören. "zusatzId" deckt das auf:
// Passt sie nicht zur "id", werden die neuen Felder dieser Zeile ignoriert.
export const NEUE_FELDER = ALL_FIELDS.filter((f) => f.neu).map((f) => f.key)
export const BURG_COLS = [
  'id', ...ALL_FIELDS.filter((f) => !f.neu).map((f) => f.key), 'driveOrdner', 'erstellt', 'geaendert', 'version', 'geloescht',
  ...NEUE_FELDER, 'zusatzId',
]
export const BILD_COLS = ['id', 'burgId', 'pos', 'dateiname', 'driveId', 'caption', 'datum', 'lat', 'lon', 'hoehe']
export const DATEI_COLS = ['id', 'burgId', 'name', 'typ', 'groesse', 'driveId', 'notiz', 'erstellt', 'geaendert', 'geloescht']
export const KAT_COLS = ['katalog', 'schluessel', 'wert', 'sort', 'aktiv', 'parent']

const zelle = (v) => (v == null ? '' : Array.isArray(v) ? v.join('|') : v)

export function zuZeilen(cols, list) {
  return [cols, ...list.map((o) => cols.map((c) => zelle(o[c])))]
}

function wertLesen(key, v) {
  const t = TYP[key]
  if (t === 'katMulti') return String(v ?? '').split('|').filter(Boolean)
  if (t === 'number' || ['pos', 'version', 'sort', 'lat', 'lon', 'hoehe', 'groesse'].includes(key)) {
    return v === '' || v == null || isNaN(Number(v)) ? null : Number(v)
  }
  if (t === 'rating') return Number(v) || 0
  if (key === 'aktiv') return v === true || v === 'TRUE' || v === 'true' || v === 1
  return v == null ? '' : String(v)
}

export function ausZeilen(values = []) {
  const [kopf, ...zeilen] = values
  if (!kopf) return []
  return zeilen
    .filter((z) => z.some((x) => x !== '' && x != null))
    .map((z) => Object.fromEntries(kopf.map((k, i) => [k, wertLesen(k, z[i])])))
}

export const burgZeilen = (burgen) => zuZeilen(BURG_COLS, burgen.map((b) => ({ ...b, zusatzId: b.id })))

export function burgenAusZeilen(values) {
  return ausZeilen(values)
    .filter((b) => b.id)
    .map(({ zusatzId, ...b }) => {
      if (zusatzId !== b.id) for (const k of NEUE_FELDER) delete b[k]
      return b
    })
}
