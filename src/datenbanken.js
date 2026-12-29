// Mehrere Datenbanken in einer App: gleiche Maske, aber getrennte Einträge, Kataloge, Papierkorb,
// Sicherungen und ein eigener Ordner in Google Drive.
//
// Die Datenbank "burgen" ist die ursprüngliche. Ihre Speicherorte (IndexedDB "burgen", localStorage-Schlüssel ohne
// Vorsatz, Drive-Kennungen ohne Zusatz) dürfen sich nie ändern – sonst wären die vorhandenen Burgen nicht mehr auffindbar.
//
// Geöffnet ist immer genau eine Datenbank. Beim Wechsel wird die Seite neu geladen (composables/datenbankWechsel.js),
// deshalb ist "aktiv" für die ganze Laufzeit fest und kein Abgleich kann in die falsche Datenbank schreiben.
//
// Selbst angelegte Datenbanken verteilt Google Drive an die anderen Geräte: Der Ordner jeder Datenbank trägt
// Kennung, Symbol und Vorlage als Eigenschaft (google/drive.js → datenbankenAbgleichen).
import { reactive } from 'vue'
import { slug } from './katalogSeed.js'

export const BURGEN = 'burgen'

const FEST = [
  { id: BURGEN, name: 'Burgen', symbol: '🏰', vorlage: 'burgen' },
  { id: 'bauwerke', name: 'Besondere Bauwerke', symbol: '⛪', vorlage: 'bauwerke' },
]

// Startwerte der Auswahllisten für neue Datenbanken (katalogSeed.js)
export const VORLAGEN = [
  { key: 'bauwerke', label: 'wie Besondere Bauwerke' },
  { key: 'burgen', label: 'wie Burgen' },
  { key: 'leer', label: 'leer (nur Länder, Regionen und Ähnliches)' },
]
export const SYMBOLE = ['🏛️', '⛪', '🏰', '🗼', '🌉', '⛲', '🗿', '🏭', '🏠', '🌳', '⛰️', '📌']

const gueltig = (d) => d && /^[a-z0-9-]+$/.test(d.id || '') && !!d.name

function laden() {
  let liste = []
  try {
    liste = JSON.parse(localStorage.getItem('datenbanken') || '[]').filter(gueltig)
  } catch {
    /* ungültig → nur die festen */
  }
  const fest = FEST.map((f) => ({ ...f, ...(f.id === BURGEN ? {} : liste.find((d) => d.id === f.id)) }))
  return [...fest, ...liste.filter((d) => !FEST.some((f) => f.id === d.id))]
}

// { id, name, symbol, vorlage, offen: noch nicht nach Drive übertragen, ausgeblendet: nur auf diesem Gerät }
export const datenbanken = reactive(laden())
const speichern = () => localStorage.setItem('datenbanken', JSON.stringify(datenbanken))

// Die Wahl gilt je Fenster (sessionStorage); ein neues Fenster öffnet die zuletzt benutzte
const gewaehlt = sessionStorage.getItem('datenbank') || localStorage.getItem('datenbank')
export const aktiv = datenbanken.find((d) => d.id === gewaehlt) || datenbanken[0]
sessionStorage.setItem('datenbank', aktiv.id)

export const istBurgen = aktiv.id === BURGEN

// Ein zweites Fenster hat die Liste geändert: übernehmen, damit dieses sie nicht mit altem Stand überschreibt
window.addEventListener('storage', (e) => {
  if (e.key !== 'datenbanken') return
  for (const n of laden()) {
    const d = datenbanken.find((x) => x.id === n.id)
    if (d) Object.assign(d, n)
    else datenbanken.push(n)
  }
})

export function aktivSetzen(id) {
  sessionStorage.setItem('datenbank', id)
  localStorage.setItem('datenbank', id)
}

// ---------- Speicherorte ----------

const schluesselFuer = (id, k) => (id === BURGEN ? k : `db.${id}.${k}`)
export const dbSchluessel = (k) => schluesselFuer(aktiv.id, k) // localStorage-Schlüssel, der nur für die geöffnete Datenbank gilt
export const indexedDbName = (id) => (id === BURGEN ? 'burgen' : `burgen-${id}`)
export const driveKennung = (art, id = aktiv.id) => (id === BURGEN ? art : `${art}:${id}`)
export const sicherungsOrdner = () => (istBurgen ? 'Burgen-Sicherung' : `Sicherung-${aktiv.id}`)

export function driveIdsVergessen() {
  for (const d of datenbanken) localStorage.removeItem(schluesselFuer(d.id, 'google.ids'))
}

// Kurzstand je Datenbank, damit der Umschalter auch bei geschlossenen Datenbanken zeigt, was noch nicht in der Cloud ist
export const kurzstandMerken = (stand) => localStorage.setItem(dbSchluessel('kurzstand'), JSON.stringify(stand))
export function kurzstand(id) {
  try {
    return JSON.parse(localStorage.getItem(schluesselFuer(id, 'kurzstand')) || 'null')
  } catch {
    return null
  }
}

// ---------- Bezeichnungen ----------

export const WORT = istBurgen
  ? {
      eins: 'Burg', viele: 'Burgen', vielen: 'Burgen', neu: 'Neue Burg', naechste: 'nächste Burg', naechsten: 'der nächsten Burg',
      nom: 'Die Burg', akk: 'die Burg', dat: 'der Burg', gen: 'der Burg', diese: 'Diese Burg', sie: 'sie', richtige: 'die richtige Burg', art: 'Burgtyp', arten: 'Burgtypen',
    }
  : {
      eins: 'Eintrag', viele: 'Einträge', vielen: 'Einträgen', neu: 'Neuer Eintrag', naechste: 'nächster Eintrag', naechsten: 'dem nächsten Eintrag',
      nom: 'Der Eintrag', akk: 'den Eintrag', dat: 'dem Eintrag', gen: 'des Eintrags', diese: 'Dieser Eintrag', sie: 'er', richtige: 'der richtige Artikel', art: 'Art', arten: 'Arten',
    }
export const anzahlWort = (n) => `${n} ${n === 1 ? WORT.eins : WORT.viele}`

export const appTitel = () => (istBurgen ? 'Burgen-Erfassung' : aktiv.name)
// Für Dateinamen von Exporten und Sicherungen, z. B. "Besondere_Bauwerke"
export const dateiName = () => aktiv.name.replace(/[^\wäöüÄÖÜß-]+/g, '_').replace(/^_+|_+$/g, '') || aktiv.id

// ---------- Verwaltung ----------

const sauber = (name) => String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40)
function namePruefen(name, id) {
  if (!name) throw new Error('Bitte einen Namen eingeben.')
  if (datenbanken.some((d) => d.id !== id && d.name.toLowerCase() === name.toLowerCase())) throw new Error(`Eine Datenbank „${name}“ gibt es schon.`)
}

export function datenbankAnlegen({ name, symbol, vorlage }) {
  const n = sauber(name)
  namePruefen(n)
  // Zufallsteil: zwei Geräte könnten ohne Netz eine Datenbank mit gleichem Namen anlegen
  const id = `${slug(n).slice(0, 24).replace(/-+$/, '')}-${Math.random().toString(36).slice(2, 6)}`
  datenbanken.push({ id, name: n, symbol: symbol || SYMBOLE[0], vorlage: vorlage || 'bauwerke', offen: true })
  speichern()
  return id
}

export function datenbankAendern(id, { name, symbol }) {
  const d = datenbanken.find((x) => x.id === id)
  if (!d || id === BURGEN) return
  const n = sauber(name)
  namePruefen(n, id)
  Object.assign(d, { name: n, symbol, offen: true })
  speichern()
}

export function datenbankAusblenden(id, aus) {
  const d = datenbanken.find((x) => x.id === id)
  if (!d || id === aktiv.id) return
  d.ausgeblendet = aus
  speichern()
}

// ---------- Abgleich der Liste mit Google Drive ----------

export const nichtUebertragen = () => datenbanken.filter((d) => d.offen).map((d) => ({ ...d }))

// Nur abhaken, wenn seit dem Lesen nicht erneut umbenannt wurde
export function alsUebertragenMerken(stand) {
  const d = datenbanken.find((x) => x.id === stand.id)
  if (d && d.name === stand.name && d.symbol === stand.symbol) d.offen = false
  speichern()
}

// Gibt die Namen der Datenbanken zurück, die auf diesem Gerät neu dazugekommen sind
export function ausDriveUebernehmen(liste) {
  const neu = []
  let geaendert = false
  for (const r of liste) {
    const { id, name, symbol, vorlage } = r
    if (!gueltig(r) || id === BURGEN) continue
    const d = datenbanken.find((x) => x.id === id)
    if (!d) {
      datenbanken.push({ id, name, symbol: symbol || SYMBOLE[0], vorlage: vorlage || 'bauwerke' })
      neu.push(name)
      geaendert = true
    } else if (!d.offen && (d.name !== name || (symbol && d.symbol !== symbol))) {
      Object.assign(d, { name, symbol: symbol || d.symbol })
      geaendert = true
    }
  }
  if (geaendert) speichern()
  return neu
}
