// Speicherschicht. Alle Zugriffe der Oberfläche laufen über diese Funktionen,
// damit später Google Sheets/Drive angebunden werden kann, ohne die Views zu ändern.
import { db } from './db.js'
import { seedEntries, slug } from './katalogSeed.js'
import { ALL_FIELDS } from './fields.js'
import { felderJson, felderUebernehmen, istEigen } from './eigeneFelder.js'
import { aktiv, istBurgen, dbSchluessel, BURGEN } from './datenbanken.js'

export async function initStore() {
  if ((await db.katalog.count()) === 0) await db.katalog.bulkAdd(seedEntries(aktiv.vorlage))
  // Browser bitten, die Daten nicht automatisch zu löschen
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {})
}

const pad = (n) => String(n).padStart(2, '0')

// Lesbare, sortierbare ID, z. B. B-20261124-153012
export async function newId() {
  let d = new Date()
  for (;;) {
    const id = `B-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
    if (!(await db.burgen.get(id))) return id
    d = new Date(d.getTime() + 1000)
  }
}

const rid = () => Math.random().toString(36).slice(2, 10)
const num = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v))

// ---------- Burgen ----------

export const listBurgen = () => db.burgen.orderBy('name').toArray()
export const getBurg = (id) => db.burgen.get(id)

export async function getBilder(burgId) {
  const list = await db.bilder.where('burgId').equals(burgId).toArray()
  return list.sort((a, b) => a.pos - b.pos)
}

// Hauptbilder für die Liste (Bilder, die noch aus Drive geladen werden, haben noch keinen blob)
export const getHauptbilder = () => db.bilder.filter((b) => b.pos === 1 && !!b.blob).toArray()

export async function saveBurg(burg, bilder = []) {
  const now = new Date().toISOString()
  const rec = JSON.parse(JSON.stringify(burg)) // reaktive Proxys entfernen
  for (const f of ALL_FIELDS) if (f.type === 'number') rec[f.key] = num(rec[f.key])
  rec.name = (rec.name || '').trim()
  rec.erstellt = rec.erstellt || now
  rec.geaendert = now
  rec.version = (rec.version || 0) + 1

  const imgs = bilder.map((b, i) => ({
    id: b.id || `${rec.id}-${rid()}`,
    burgId: rec.id,
    pos: i + 1,
    dateiname: `${pad(i + 1)}.jpg`,
    blob: b.blob,
    driveId: b.driveId || '',
    caption: b.caption || '',
    datum: b.datum || '',
    lat: b.lat ?? null,
    lon: b.lon ?? null,
    hoehe: b.hoehe ?? null,
  }))

  await db.transaction('rw', db.burgen, db.bilder, async () => {
    // Läuft gerade ein Upload, kann ein Bild inzwischen eine driveId bekommen haben – nicht verlieren
    const vorher = new Map((await db.bilder.where('burgId').equals(rec.id).toArray()).map((b) => [b.id, b]))
    for (const b of imgs) {
      const v = vorher.get(b.id)
      if (!b.driveId && v?.driveId) b.driveId = v.driveId
      if (!b.blob && v?.blob) b.blob = v.blob // inzwischen aus Drive geladen
      if (!b.blob) b.blob = null
    }
    const alt = await db.burgen.get(rec.id)
    if (alt?.cloudStand) rec.cloudStand = alt.cloudStand
    if (alt?.driveOrdner && !rec.driveOrdner) rec.driveOrdner = alt.driveOrdner
    await db.burgen.put(rec)
    await db.bilder.where('burgId').equals(rec.id).delete()
    if (imgs.length) await db.bilder.bulkPut(imgs)
  })
  return rec
}

// Löschen = in den Papierkorb legen. "geloescht" merkt die Löschung für den Abgleich vor.
export async function deleteBurg(id) {
  const zeit = new Date().toISOString()
  await inPapierkorb(id, zeit, (b) => db.geloescht.put({ id, zeit, driveOrdner: b.driveOrdner || '' }))
}

// ---------- Papierkorb ----------

export const PAPIERKORB_TAGE = 14

export async function inPapierkorb(id, zeit, zusatz = async () => {}) {
  await db.transaction('rw', db.burgen, db.bilder, db.geloescht, db.dateien, db.papierkorb, async () => {
    const burg = await db.burgen.get(id)
    if (!burg) return
    const bilder = await db.bilder.where('burgId').equals(id).toArray()
    const dateien = (await db.dateien.where('burgId').equals(id).toArray()).filter((d) => !d.geloescht)
    await db.papierkorb.put({ id, zeit, burg, bilder, dateien })
    await zusatz(burg)
    await db.burgen.delete(id)
    await db.bilder.where('burgId').equals(id).delete()
    await db.dateien.where('burgId').equals(id).delete()
  })
}

export const listPapierkorb = async () => (await db.papierkorb.toArray()).sort((a, b) => b.zeit.localeCompare(a.zeit))

export async function ausPapierkorb(id) {
  await db.transaction('rw', db.burgen, db.bilder, db.geloescht, db.dateien, db.papierkorb, async () => {
    const p = await db.papierkorb.get(id)
    if (!p) return
    // Neuer Zeitstempel: die wiederhergestellte Fassung ist damit neuer als die Löschung und gilt auf allen Geräten
    const { cloudStand, ...burg } = p.burg
    await db.burgen.put({ ...burg, geaendert: new Date().toISOString(), version: (burg.version || 0) + 1 })
    if (p.bilder.length) await db.bilder.bulkPut(p.bilder)
    if (p.dateien.length) await db.dateien.bulkPut(p.dateien)
    await db.geloescht.delete(id)
    await db.papierkorb.delete(id)
  })
}

export async function endgueltigLoeschen(id) {
  await db.transaction('rw', db.geloescht, db.papierkorb, async () => {
    const p = await db.papierkorb.get(id)
    if (!p) return
    await db.geloescht.put({ id, zeit: p.zeit, driveOrdner: p.burg.driveOrdner || '', endgueltig: true })
    await db.papierkorb.delete(id)
  })
}

// Einträge, deren Frist abgelaufen ist, endgültig löschen
export async function papierkorbAufraeumen() {
  const grenze = new Date(Date.now() - PAPIERKORB_TAGE * 86400000).toISOString()
  for (const p of await db.papierkorb.toArray()) if (p.zeit < grenze) await endgueltigLoeschen(p.id)
}

// ---------- Zusatzdateien je Burg ----------
// Liegen zuerst auf dem Gerät, werden beim Abgleich nach Drive hochgeladen und danach lokal freigegeben.

export async function getDateien(burgId) {
  const l = await db.dateien.where('burgId').equals(burgId).toArray()
  return l.filter((d) => !d.geloescht).sort((a, b) => (a.erstellt || '').localeCompare(b.erstellt || ''))
}

export async function addDatei(burgId, blob, name, notiz = '') {
  const jetzt = new Date().toISOString()
  const d = {
    id: `${burgId}-D${Date.now().toString(36)}${rid().slice(0, 4)}`,
    burgId,
    name: (name || 'Datei').replace(/[\\/:*?"<>|]+/g, '_'),
    typ: blob.type || 'application/octet-stream',
    groesse: blob.size || 0,
    blob,
    driveId: '',
    notiz,
    erstellt: jetzt,
    geaendert: jetzt,
    geloescht: '',
    uploadUrl: '',
  }
  await db.dateien.put(d)
  return d
}

export const updateDatei = (id, changes) => db.dateien.update(id, { ...changes, geaendert: new Date().toISOString() })

// Löschen wird beim nächsten Abgleich nach Drive übertragen (Papierkorb)
export async function deleteDatei(id) {
  const d = await db.dateien.get(id)
  if (!d) return
  const jetzt = new Date().toISOString()
  await db.dateien.update(id, { geloescht: jetzt, geaendert: jetzt, blob: null })
}

// ---------- Kataloge ----------

// Zeitstempel der letzten Katalogänderung (entscheidet beim Abgleich, welche Seite gewinnt)
export const katalogStand = () => localStorage.getItem(dbSchluessel('katalog.geaendert')) || ''
export const setKatalogStand = (iso) => localStorage.setItem(dbSchluessel('katalog.geaendert'), iso)
const katalogGeaendert = () => setKatalogStand(new Date().toISOString())

export async function addKatalogEntry(katalog, wert, parent = '') {
  katalogGeaendert()
  const existing = await db.katalog.where('katalog').equals(katalog).toArray()
  let schluessel = slug(wert)
  const base = schluessel
  for (let i = 2; existing.some((e) => e.schluessel === schluessel); i++) schluessel = `${base}-${i}`
  const sort = existing.reduce((m, e) => Math.max(m, e.sort || 0), 0) + 10
  return db.katalog.add({ katalog, schluessel, wert: wert.trim(), sort, aktiv: true, parent })
}

export const updateKatalogEntry = (id, changes) => (katalogGeaendert(), db.katalog.update(id, changes))
export const deleteKatalogEntry = (id) => (katalogGeaendert(), db.katalog.delete(id))

// Wie oft wird jeder Schlüssel eines Katalogs in den Burgen verwendet?
export async function katalogUsage(katalog) {
  const fields = ALL_FIELDS.filter((f) => f.katalog === katalog)
  const count = {}
  const add = (k) => k && (count[k] = (count[k] || 0) + 1)
  await db.burgen.each((b) => {
    for (const f of fields) {
      const v = b[f.key]
      if (Array.isArray(v)) v.forEach(add)
      else add(v)
    }
  })
  return count
}

// ---------- Datensicherung ----------

const blobToDataUrl = (blob) =>
  new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result)
    r.onerror = rej
    r.readAsDataURL(blob)
  })

export async function exportBackup() {
  const [burgen, katalog, bilder] = await Promise.all([db.burgen.toArray(), db.katalog.toArray(), db.bilder.toArray()])
  const bilderOut = []
  for (const b of bilder) {
    const { blob, ...rest } = b
    if (blob) bilderOut.push({ ...rest, data: await blobToDataUrl(blob) })
  }
  return { format: 'burgen-sicherung', version: 1, datenbank: aktiv.id, datenbankName: aktiv.name, exportiert: new Date().toISOString(), felder: felderJson(), burgen, katalog, bilder: bilderOut }
}

// Name der Datenbank, aus der eine Sicherungsdatei stammt, wenn es nicht die geöffnete ist (ältere Dateien stammen aus "Burgen")
export function fremdeSicherung(data) {
  const id = data?.datenbank || BURGEN
  return id === aktiv.id ? '' : data?.datenbankName || (istBurgen ? id : 'Burgen')
}

// Auswahlwerte eigener Felder, die es zum Zeitpunkt der Sicherung noch nicht gab, beim Wiederherstellen nicht verlieren
export async function katalogMitEigenen(katalog) {
  const da = new Set(katalog.map((k) => k.katalog))
  const fehlen = (await db.katalog.toArray()).filter((k) => istEigen(k.katalog) && !da.has(k.katalog))
  return [...katalog, ...fehlen].map(({ id, ...e }) => e)
}

export async function importBackup(data) {
  if (data?.format !== 'burgen-sicherung') throw new Error('Das ist keine Sicherungsdatei dieser App.')
  const bilder = []
  for (const b of data.bilder || []) {
    const { data: url, ...rest } = b
    bilder.push({ ...rest, blob: await (await fetch(url)).blob() })
  }
  const katalog = await katalogMitEigenen(data.katalog)
  await db.transaction('rw', db.burgen, db.bilder, db.katalog, db.geloescht, db.papierkorb, async () => {
    await db.papierkorb.bulkDelete(data.burgen.map((b) => b.id))
    await Promise.all([db.burgen.clear(), db.bilder.clear(), db.katalog.clear(), db.geloescht.clear()])
    await db.katalog.bulkAdd(katalog)
    await db.burgen.bulkAdd(data.burgen)
    await db.bilder.bulkAdd(bilder)
  })
  felderUebernehmen(data.felder)
}
