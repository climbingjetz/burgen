// Eigene Felder einer Datenbank (nicht für "Burgen"). Sie erscheinen im Formular als Bereich "Eigene Felder".
//
// Ein Feld: { key: 'e_…', label, type, pos, geaendert, weg }
//   weg = true → ausgeblendet; die eingetragenen Werte bleiben erhalten und kommen beim Wiederherstellen zurück.
// Auswahlfelder haben einen Katalog, dessen Schlüssel dem Feldschlüssel entspricht.
// Abgleich: Die Liste steht im Blatt "Meta" (felderConfig), je Feld gewinnt die zuletzt geänderte Fassung.
// fields.js liest die Liste beim Start. Nach Änderungen wird die Seite deshalb neu geladen.
import { reactive, ref } from 'vue'
import { dbSchluessel, istBurgen } from './datenbanken.js'
import { slug } from './katalogSeed.js'

export const FELDTYPEN = [
  { key: 'text', label: 'Text' },
  { key: 'textarea', label: 'Langer Text' },
  { key: 'number', label: 'Zahl' },
  { key: 'date', label: 'Datum' },
  { key: 'kat', label: 'Auswahl (ein Wert)' },
  { key: 'katMulti', label: 'Auswahl (mehrere Werte)' },
  { key: 'url', label: 'Link' },
  { key: 'rating', label: 'Bewertung (Sterne)' },
]
const EIGEN = /^e_[a-z0-9]+$/
export const istEigen = (key) => EIGEN.test(key)
export const eigeneSchluessel = (o) => Object.keys(o || {}).filter(istEigen)

export function felderAus(text) {
  try {
    const l = JSON.parse(text || '[]')
    return Array.isArray(l) ? l.filter((f) => f && istEigen(f.key) && f.label && FELDTYPEN.some((t) => t.key === f.type)) : []
  } catch {
    return []
  }
}

export const eigeneFelder = reactive(istBurgen ? [] : felderAus(localStorage.getItem(dbSchluessel('felder'))))
export const felderNeu = ref(false) // Felder von einem anderen Gerät übernommen, Seite noch nicht neu geladen

// Immer gleich aufgebaut, damit sich zwei Stände als Text vergleichen lassen
export const felderJson = () =>
  eigeneFelder.length
    ? JSON.stringify([...eigeneFelder].sort((a, b) => (a.key < b.key ? -1 : 1)).map(({ key, label, type, pos, geaendert, weg }) => ({ key, label, type, pos, geaendert, weg: !!weg })))
    : ''
export const felderStand = (felder = eigeneFelder) => felder.reduce((m, f) => (f.geaendert > m ? f.geaendert : m), '')
const speichern = () => localStorage.setItem(dbSchluessel('felder'), felderJson())

const nachPos = (a, b) => a.pos - b.pos || (a.key < b.key ? -1 : 1)
export const sichtbareFelder = () => eigeneFelder.filter((f) => !f.weg).sort(nachPos)

// Beschreibung für fields.js. "spalte" ist der lesbare Spaltenname in CSV, GeoJSON und QGIS.
export function feldDefinitionen() {
  const vergeben = new Set()
  return sichtbareFelder().map(({ key, label, type }) => {
    const basis = `eigen_${slug(label).replace(/-/g, '_')}`
    let spalte = basis
    for (let i = 2; vergeben.has(spalte); i++) spalte = `${basis}_${i}`
    vergeben.add(spalte)
    return { key, label, type, spalte, ...(type.startsWith('kat') ? { katalog: key } : {}) }
  })
}

// Stand aus Google Drive oder einer Sicherung dazunehmen. Gibt true zurück, wenn sich hier etwas geändert hat.
export function felderUebernehmen(text) {
  if (istBurgen) return false
  let neu = false
  for (const r of felderAus(text)) {
    const f = eigeneFelder.find((x) => x.key === r.key)
    if (f && (f.geaendert || '') >= (r.geaendert || '')) continue
    if (f) Object.assign(f, r)
    else eigeneFelder.push(r)
    neu = true
  }
  if (neu) {
    speichern()
    felderNeu.value = true
  }
  return neu
}

// ---------- Bearbeiten ----------

const sauber = (label) => String(label || '').replace(/\s+/g, ' ').trim().slice(0, 60)
function labelPruefen(label, key) {
  if (!label) throw new Error('Bitte einen Namen für das Feld eingeben.')
  if (sichtbareFelder().some((f) => f.key !== key && f.label.toLowerCase() === label.toLowerCase())) throw new Error(`Ein Feld „${label}“ gibt es schon.`)
}
function aendern(key, werte) {
  Object.assign(eigeneFelder.find((f) => f.key === key), werte, { geaendert: new Date().toISOString() })
  speichern()
}

export function feldAnlegen({ label, type }) {
  const l = sauber(label)
  labelPruefen(l)
  const key = `e_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  eigeneFelder.push({ key, label: l, type, pos: Math.max(0, ...eigeneFelder.map((f) => f.pos || 0)) + 1, geaendert: new Date().toISOString(), weg: false })
  speichern()
  return key
}
export function feldUmbenennen(key, label) {
  const l = sauber(label)
  labelPruefen(l, key)
  aendern(key, { label: l })
}
export function feldEntfernen(key, weg) {
  if (!weg) labelPruefen(eigeneFelder.find((f) => f.key === key).label, key)
  aendern(key, { weg })
}
export function feldVerschieben(key, d) {
  const l = sichtbareFelder()
  const i = l.findIndex((f) => f.key === key)
  if (!l[i + d]) return
  ;[l[i], l[i + d]] = [l[i + d], l[i]]
  l.forEach((f, n) => f.pos !== n + 1 && aendern(f.key, { pos: n + 1 }))
}
