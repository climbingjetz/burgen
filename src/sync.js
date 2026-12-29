// Abgleich zwischen lokaler Datenbank (Browser) und Google Drive.
// Regel: Je Burg gewinnt die zuletzt geänderte Fassung (Feld "geaendert").
// Gelöschte Burgen bleiben mit allen Daten in der Tabelle stehen und sind dort als "geloescht" markiert (Papierkorb).
// Erst beim endgültigen Löschen bleibt nur noch id + Name + Zeitpunkt übrig und der Ordner geht in den Drive-Papierkorb.
// Vor jedem Schreiben wird geprüft, ob inzwischen ein anderes Gerät geschrieben hat – dann beginnt der Abgleich neu.
//
// Ablauf in zwei Phasen, damit schlechtes Netz nichts kaputt macht:
//   1. Daten  – Tabelle (klein, schnell). Danach sind alle Texte/Koordinaten in der Cloud.
//   2. Bilder – einzeln, mit Fortschritt. Jedes fertige Bild wird sofort lokal vermerkt;
//               bricht das Netz ab, geht es beim nächsten Versuch mit dem nächsten Bild weiter.
//               Bilder werden nur bei ausreichendem Netz übertragen (Einstellung unter "Daten").
//
// Lokale Zusatzfelder (werden nicht in die Tabelle geschrieben):
//   burg.cloudStand  – "geaendert"-Stand, der zuletzt vollständig in der Tabelle gelandet ist
//   bild.driveId     – leer = Bild ist noch nicht in Drive
//   bild.blob = null – Bild liegt in Drive, ist auf diesem Gerät aber noch nicht heruntergeladen
import { reactive, ref } from 'vue'
import { db } from './db.js'
import { getBilder, katalogStand, setKatalogStand, inPapierkorb, papierkorbAufraeumen } from './store.js'
import { loadKatalog } from './composables/useKatalog.js'
import { kompakt, kompaktStand, kompaktSpeichern } from './kompakt.js'
import { NEUE_FELDER } from './google/tabelle.js'
import { eigeneSchluessel, eigeneFelder, istEigen, felderJson, felderStand, felderUebernehmen, felderAus } from './eigeneFelder.js'
import { dbSchluessel, istBurgen, kurzstandMerken } from './datenbanken.js'
import { geraetId, geraetName, standKennung, geraeteAusMeta } from './geraete.js'

export const syncState = reactive({
  laeuft: false,
  phase: '', // 'daten' | 'bilder'
  aktuell: '', // was gerade passiert, z. B. "Burg Eltz – Bild 2 von 3"
  aktuellId: '', // Burg, an der gerade gearbeitet wird
  bild: { fertig: 0, gesamt: 0, prozent: 0, bytesFertig: 0, bytesGesamt: 0 },
  offen: 0, // Summe für das Abzeichen in der Navigation
  offenDaten: 0, // Burgen, deren Daten noch nicht in der Cloud sind
  offenSonst: 0, // Löschungen, Kataloge, Kompakt-Einstellungen
  bilderHoch: 0,
  bytesHoch: 0,
  bilderRunter: 0,
  dateienHoch: 0, // Zusatzdateien, die noch nicht in Drive sind
  bytesDateien: 0,
  wartet: '', // Grund, warum Bilder gerade nicht übertragen werden
  pauseBis: 0,
  brauchtAnmeldung: false,
  verbunden: localStorage.getItem('google.verbunden') === '1',
  letzter: localStorage.getItem(dbSchluessel('sync.letzter')) || '',
  fehler: '',
  log: [],
})

// Cloud-Zustand je Burg: { daten: bool (Daten fehlen in der Cloud), hoch: n, runter: n }
export const cloud = reactive({})

// ---------- Netz-Regel für Bilder ----------

export const NETZ_REGELN = [
  { key: 'gut', label: 'Nur bei gutem Netz (empfohlen)', hint: 'Kein Upload bei 2G/3G oder Datensparmodus' },
  { key: 'wlan', label: 'Nur im WLAN', hint: 'Spart mobiles Datenvolumen' },
  { key: 'immer', label: 'Immer', hint: 'Auch bei schwachem Mobilfunk' },
]
export const netzRegel = ref(localStorage.getItem('sync.bilderNetz') || 'gut')
export function setNetzRegel(k) {
  netzRegel.value = k
  localStorage.setItem('sync.bilderNetz', k)
  syncState.pauseBis = 0
  pauseStufe = 0
}

const TYPEN = { wifi: 'WLAN', ethernet: 'Kabel', cellular: 'Mobilfunk', bluetooth: 'Bluetooth', none: 'kein Netz' }

// Was der Browser über die Verbindung verrät (Android/Chrome: viel, iPhone/Safari: fast nichts)
export function netzInfo() {
  const c = navigator.connection
  if (!navigator.onLine) return { online: false, text: 'offline' }
  if (!c) return { online: true, text: 'online (Netzqualität nicht ermittelbar)' }
  const teile = [TYPEN[c.type] || '', c.effectiveType ? c.effectiveType.toUpperCase() : '', c.downlink ? `≈ ${c.downlink} Mbit/s` : '']
  if (c.saveData) teile.push('Datensparmodus')
  return { online: true, typ: c.type, eff: c.effectiveType, text: teile.filter(Boolean).join(' · ') || 'online' }
}

export function bilderErlaubt() {
  if (!navigator.onLine) return { ok: false, grund: 'offline' }
  const c = navigator.connection
  if (netzRegel.value === 'immer' || !c) return { ok: true }
  if (netzRegel.value === 'wlan') {
    if (c.type && !['wifi', 'ethernet'].includes(c.type)) return { ok: false, grund: 'wartet auf WLAN' }
    return { ok: true }
  }
  if (c.saveData) return { ok: false, grund: 'Datensparmodus ist an' }
  if (['slow-2g', '2g', '3g'].includes(c.effectiveType)) return { ok: false, grund: `Netz zu schwach (${c.effectiveType.toUpperCase()})` }
  return { ok: true }
}

// Nach einem Netzabbruch wird mit wachsendem Abstand neu versucht
const PAUSEN = [1, 2, 5, 10, 15] // Minuten
let pauseStufe = 0
function pausieren() {
  const min = PAUSEN[Math.min(pauseStufe, PAUSEN.length - 1)]
  pauseStufe++
  syncState.pauseBis = Date.now() + min * 60000
  const uhr = new Date(syncState.pauseBis).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
  syncState.wartet = `Netz zu schwach – neuer Versuch um ${uhr}`
}

// ---------- Zählen ----------

export async function zaehleOffen() {
  const [burgen, bilder, dateien] = await Promise.all([db.burgen.toArray(), db.bilder.toArray(), db.dateien.toArray()])
  const neu = {}
  for (const b of burgen) neu[b.id] = { daten: b.cloudStand !== b.geaendert, hoch: 0, runter: 0, dateien: 0 }
  let dHoch = 0
  let dBytes = 0
  let dLoeschen = 0
  for (const d of dateien) {
    if (d.geloescht) {
      dLoeschen++
    } else if (d.blob && !d.driveId && neu[d.burgId]) {
      neu[d.burgId].dateien++
      dHoch++
      dBytes += d.blob.size || 0
    }
  }
  syncState.dateienHoch = dHoch
  syncState.bytesDateien = dBytes
  let bytes = 0
  let hoch = 0
  let runter = 0
  for (const b of bilder) {
    const c = neu[b.burgId]
    if (!c) continue
    if (b.blob && !b.driveId) {
      c.hoch++
      hoch++
      bytes += b.blob.size || 0
    } else if (!b.blob && b.driveId) {
      c.runter++
      runter++
    }
  }
  for (const k of Object.keys(cloud)) if (!neu[k]) delete cloud[k]
  Object.assign(cloud, neu)

  const l = syncState.letzter
  syncState.offenDaten = Object.values(neu).filter((c) => c.daten).length
  syncState.offenSonst = (await db.geloescht.count()) + dLoeschen + (katalogStand() > (l || '') ? 1 : 0) + (kompaktStand() > (l || '') ? 1 : 0) + (felderStand() > (l || '') ? 1 : 0)
  syncState.bilderHoch = hoch
  syncState.bytesHoch = bytes
  syncState.bilderRunter = runter
  syncState.offen = syncState.offenDaten + syncState.offenSonst + hoch + dHoch
  syncState.verbunden = localStorage.getItem('google.verbunden') === '1'
  if (!hoch && !runter && !dHoch) syncState.wartet = ''
  kurzstandMerken({ anzahl: burgen.length, offen: syncState.offen })
  return syncState.offen
}

// Hat dieses Gerät den aktuellen Stand der Cloud? 'lokal' | 'offen' | 'aktuell' | 'veraltet'
const FRISCH = 10 * 60000
export function aktualitaet(jetzt = Date.now()) {
  if (!syncState.verbunden) return 'lokal'
  if (syncState.offen) return 'offen'
  return syncState.letzter && jetzt - new Date(syncState.letzter) < FRISCH ? 'aktuell' : 'veraltet'
}

export const hatArbeit = () => syncState.offen > 0 || syncState.bilderRunter > 0

// Im Papierkorb liegt, was gelöscht ist und noch Daten hat (endgültig gelöschte Zeilen haben kein "erstellt")
const imPapierkorb = (r) => !!r?.geloescht && !!r.erstellt

// Ein anderes Gerät hat während des Abgleichs geschrieben
class Konflikt extends Error {
  constructor() {
    super('Ein anderes Gerät hat gleichzeitig abgeglichen – beginne neu.')
    this.konflikt = true
  }
}

const ohne = (obj, ...keys) => {
  const o = { ...obj }
  keys.forEach((k) => delete o[k])
  return o
}

// ---------- Abgleich ----------

// auto: im Hintergrund (kein Anmelde-Popup); erzwingen: Bilder auch bei schwachem Netz übertragen
export async function synchronisiere(remote, { auto = false, erzwingen = false } = {}) {
  if (syncState.laeuft) return null
  syncState.laeuft = true
  syncState.phase = 'daten'
  syncState.aktuell = 'Verbinde mit Google Drive …'
  syncState.aktuellId = ''
  syncState.fehler = ''
  syncState.log = []
  Object.assign(syncState.bild, { fertig: 0, gesamt: 0, prozent: 0, bytesFertig: 0, bytesGesamt: 0 })
  const log = (t) => syncState.log.push(t)
  const stat = { hoch: 0, runter: 0, geloescht: 0, bilderHoch: 0, bilderRunter: 0 }
  remote.interaktiv?.(!auto)

  try {
    await papierkorbAufraeumen()
    log('Verbinde mit Google Drive …')
    await remote.init()
    syncState.aktuell = 'Lade Tabelle …'
    log('Lade Tabelle …')
    const R = await remote.laden()

    let gelesen = R.meta.letzterAbgleich || ''
    const inhalt = (burgen, bilder, katalog, dateien, meta) =>
      JSON.stringify([
        [...burgen].sort((a, b) => a.id.localeCompare(b.id)),
        [...bilder].sort((a, b) => a.id.localeCompare(b.id)),
        katalog,
        [...dateien].sort((a, b) => a.id.localeCompare(b.id)),
        meta.katalogGeaendert || '', meta.kompaktGeaendert || '', meta.felderConfig || '',
      ])
    const vorher = inhalt(R.burgen, R.bilder, R.katalog, R.dateien || [], R.meta)

    const remoteBurgen = new Map(R.burgen.map((b) => [b.id, b]))
    const remoteBilder = new Map()
    for (const b of R.bilder) {
      if (!remoteBilder.has(b.burgId)) remoteBilder.set(b.burgId, [])
      remoteBilder.get(b.burgId).push(b)
    }
    const lokal = new Map((await db.burgen.toArray()).map((b) => [b.id, b]))
    const graeber = new Map((await db.geloescht.toArray()).map((g) => [g.id, g]))
    const ids = new Set([...remoteBurgen.keys(), ...lokal.keys(), ...graeber.keys()])

    for (const id of ids) {
      const l = lokal.get(id)
      const r = remoteBurgen.get(id)
      const grab = graeber.get(id)

      // Neue Felder, die eine ältere App-Version auf einer der beiden Seiten nicht kannte, von der anderen übernehmen
      if (l && r && !r.geloescht) {
        const fehlt = {}
        for (const k of new Set([...NEUE_FELDER, ...eigeneSchluessel(l), ...eigeneSchluessel(r)])) {
          if (r[k] === undefined && l[k] !== undefined) r[k] = l[k]
          else if (l[k] === undefined && r[k] !== undefined) l[k] = fehlt[k] = r[k]
        }
        if (Object.keys(fehlt).length) await db.burgen.update(id, fehlt)
      }

      // 1) lokal gelöscht – außer ein anderes Gerät hat die Burg danach noch geändert oder wiederhergestellt
      const ueberholt = grab && !l && r && !r.geloescht && (r.geaendert || '') > grab.zeit
      if (ueberholt) {
        await db.geloescht.delete(id)
        await db.papierkorb.delete(id)
      }
      if (grab && !l && !ueberholt) {
        if (r && grab.endgueltig && (!r.geloescht || imPapierkorb(r)) && (r.geloescht || '') <= grab.zeit) {
          syncState.aktuell = `Lösche endgültig: ${r.name}`
          const ordner = r.driveOrdner || grab.driveOrdner
          if (ordner) await remote.papierkorb(ordner)
          remoteBurgen.set(id, { id, name: r.name, geloescht: r.geloescht || grab.zeit, geaendert: r.geloescht || grab.zeit })
          remoteBilder.delete(id)
          stat.geloescht++
          log(`Endgültig gelöscht: ${r.name}`)
        } else if (r && !r.geloescht) {
          remoteBurgen.set(id, { ...r, geloescht: grab.zeit, geaendert: grab.zeit })
          stat.geloescht++
          log(`In den Papierkorb gelegt: ${r.name}`)
        }
        continue
      }

      // 2) in Drive gelöscht (und lokal seitdem nicht geändert)
      if (r?.geloescht && (!l || (l.geaendert || '') <= r.geloescht)) {
        if (l) {
          await inPapierkorb(id, r.geloescht)
          stat.geloescht++
          log(`Lokal gelöscht: ${l.name}`)
        }
        continue
      }

      // 3) lokal neuer → Daten hochladen (Bilder folgen in Phase 2)
      if (l && (!r || r.geloescht || (l.geaendert || '') > (r.geaendert || ''))) {
        syncState.aktuell = `Daten: ${l.name}`
        syncState.aktuellId = id
        log(`Hochladen: ${l.name}`)
        const ordner = await remote.burgOrdner(l, (r && !r.geloescht && r.driveOrdner) || l.driveOrdner)
        // sofort merken – sonst entstünde nach einem Abbruch ein zweiter Ordner
        if (l.driveOrdner !== ordner) await db.burgen.update(id, { driveOrdner: ordner })
        const bilder = await getBilder(id)
        const alt = new Map((remoteBilder.get(id) || []).map((b) => [b.id, b]))
        for (const b of bilder) {
          const rb = alt.get(b.id)
          if (b.driveId && (!rb || rb.dateiname !== b.dateiname)) {
            try {
              await remote.umbenennen(b.driveId, b.dateiname)
            } catch (e) {
              if (e.status !== 404) throw e
              b.driveId = '' // Datei fehlt in Drive → neu hochladen
              await db.bilder.update(b.id, { driveId: '' })
            }
          }
          alt.delete(b.id)
        }
        const behalten = new Set(bilder.map((b) => b.driveId).filter(Boolean))
        for (const rest of alt.values()) if (rest.driveId && !behalten.has(rest.driveId)) await remote.papierkorb(rest.driveId)

        remoteBurgen.set(id, { ...ohne(l, 'cloudStand'), driveOrdner: ordner, geloescht: '' })
        remoteBilder.set(id, bilder.map((b) => ohne(b, 'blob')))
        stat.hoch++
        continue
      }

      // 4) Drive neuer → Daten übernehmen, fehlende Bilder als Platzhalter (werden in Phase 2 geladen)
      if (r && (!l || (r.geaendert || '') > (l.geaendert || ''))) {
        if (!grab && (await db.geloescht.get(id))) continue // gerade eben hier gelöscht – kommt beim nächsten Abgleich dran
        log(`Herunterladen: ${r.name}`)
        const vorhanden = new Map((await getBilder(id)).map((b) => [b.id, b]))
        const remoteRows = (remoteBilder.get(id) || []).sort((a, b) => a.pos - b.pos)
        const neu = remoteRows
          .filter((rb) => rb.driveId || vorhanden.get(rb.id)?.blob)
          .map((rb) => ({ ...rb, blob: vorhanden.get(rb.id)?.blob || null }))
        // Bilder, die auf diesem Gerät aufgenommen, aber noch nicht hochgeladen wurden, nicht verwerfen
        const remoteIds = new Set(remoteRows.map((b) => b.id))
        const eigene = [...vorhanden.values()].filter((b) => b.blob && !b.driveId && !remoteIds.has(b.id))
        const rec = { ...ohne(r, 'geloescht'), cloudStand: r.geaendert }
        if (eigene.length) {
          for (const b of eigene.slice(0, Math.max(0, 4 - neu.length))) neu.push(b)
          neu.forEach((b, i) => Object.assign(b, { pos: i + 1, dateiname: `${String(i + 1).padStart(2, '0')}.jpg` }))
          rec.geaendert = new Date().toISOString() // zusammengeführte Fassung muss wieder hoch
          log(`⚠ ${r.name}: in Drive geändert – eigene, noch nicht hochgeladene Bilder wurden behalten`)
        }
        await db.transaction('rw', db.burgen, db.bilder, async () => {
          await db.burgen.put(rec)
          await db.bilder.where('burgId').equals(id).delete()
          if (neu.length) await db.bilder.bulkPut(neu)
        })
        stat.runter++
        continue
      }

      // 5) gleicher Stand → Bild-Kennungen ergänzen (z. B. nachträglich hochgeladene Bilder)
      if (l && r) {
        const rows = remoteBilder.get(id) || []
        const lokB = new Map((await getBilder(id)).map((b) => [b.id, b]))
        for (const row of rows) {
          const lb = lokB.get(row.id)
          if (!row.driveId && lb?.driveId) row.driveId = lb.driveId
          else if (row.driveId && !lb) await db.bilder.put({ ...row, blob: null })
          else if (row.driveId && lb && !lb.driveId && !lb.blob) await db.bilder.update(lb.id, { driveId: row.driveId })
        }
      }
    }

    await papierkorbAbgleichen(remoteBurgen, remoteBilder, R.dateien || [])

    // Kataloge: die zuletzt geänderte Seite gewinnt komplett. Ausnahme: Auswahlwerte eigener Felder, die die andere Seite
    // noch gar nicht kennt. Sonst ginge die Auswahl verloren, wenn zwei Geräte gleichzeitig Felder anlegen.
    const nurVon = (liste, bekannt) => liste.filter((k) => istEigen(k.katalog) && !bekannt.some((f) => f.key === k.katalog))
    const lokalStand = katalogStand()
    const remoteStand = R.meta.katalogGeaendert || ''
    let katalog
    if (!R.katalog.length || lokalStand > remoteStand) {
      const dazu = nurVon(R.katalog, eigeneFelder).map((k) => ({ ...k, parent: k.parent || '' }))
      if (dazu.length) {
        await db.katalog.bulkAdd(dazu)
        await loadKatalog()
      }
      katalog = (await db.katalog.toArray()).map((k) => ohne(k, 'id'))
      if (!lokalStand) setKatalogStand(new Date().toISOString())
      if (R.katalog.length) log('Kataloge hochgeladen')
    } else if (remoteStand > lokalStand) {
      const dazu = nurVon((await db.katalog.toArray()).map((k) => ohne(k, 'id')), felderAus(R.meta.felderConfig))
      katalog = [...R.katalog, ...dazu]
      await db.transaction('rw', db.katalog, async () => {
        await db.katalog.clear()
        await db.katalog.bulkAdd(katalog.map((k) => ({ ...k, parent: k.parent || '' })))
      })
      setKatalogStand(dazu.length ? new Date().toISOString() : remoteStand)
      await loadKatalog()
      log('Kataloge aus Drive übernommen')
    } else {
      katalog = R.katalog
    }

    // Kompaktmodus-Einstellungen: neuere Seite gewinnt
    const kLokal = kompaktStand()
    const kRemote = R.meta.kompaktGeaendert || ''
    if (kRemote > kLokal && R.meta.kompaktConfig) {
      try {
        kompaktSpeichern(JSON.parse(R.meta.kompaktConfig), kRemote)
        log('Kompaktmodus-Einstellungen aus Drive übernommen')
      } catch {
        log('⚠ Kompaktmodus-Einstellungen in Drive sind ungültig')
      }
    }
    const kStand = kompaktStand()

    // Eigene Felder: Feld für Feld zusammenführen
    if (felderUebernehmen(R.meta.felderConfig)) log('Eigene Felder aus Drive übernommen')

    // Zusatzdateien: Metadaten abgleichen (Inhalte folgen in Phase 2)
    const remoteDateien = await dateienAbgleichen(remote, R.dateien || [], remoteBurgen, log)

    const jetzt = new Date().toISOString()
    let geschrieben = false
    const schreibeTabelle = async () => {
      const meta = {
        katalogGeaendert: katalogStand(),
        kompaktGeaendert: kStand || kRemote,
        ...(istBurgen ? {} : { felderConfig: felderJson() }),
      }
      // Eintrag dieses Geräts für die Status-Übersicht; Einträge anderer Geräte bleiben erhalten
      const geraete = Object.fromEntries(Object.entries(R.meta).filter(([k]) => k.startsWith('geraet.')))
      const lokalB = await db.bilder.toArray()
      const lokalD = await db.dateien.toArray()
      const eintrag = {
        name: geraetName(),
        zeit: new Date().toISOString(),
        stand: standKennung([...remoteBurgen.values()], [...remoteDateien.values()], meta),
        hoch: lokalB.filter((b) => b.blob && !b.driveId).length + lokalD.filter((d) => d.blob && !d.driveId && !d.geloescht).length,
        runter: lokalB.filter((b) => !b.blob && b.driveId).length,
      }
      // Nichts Neues? Dann auch nichts schreiben – so kommen sich die Geräte nicht in die Quere.
      const alt = geraeteAusMeta(R.meta).find((g) => g.ich)
      const gleich = alt && ['name', 'stand', 'hoch', 'runter'].every((k) => alt[k] === eintrag[k]) && Date.now() - new Date(alt.zeit) < 3600000
      if (auto && !geschrieben && gleich && inhalt(remoteBurgen.values(), [...remoteBilder.values()].flat(), katalog, remoteDateien.values(), meta) === vorher) return
      if ((await remote.letzterAbgleich()) !== gelesen) throw new Konflikt()
      geraete[`geraet.${geraetId()}`] = JSON.stringify(eintrag)
      const stempel = new Date().toISOString()
      await remote.speichern({
        burgen: [...remoteBurgen.values()].sort((a, b) => String(a.name).localeCompare(String(b.name), 'de')),
        bilder: [...remoteBilder.values()].flat().sort((a, b) => a.burgId.localeCompare(b.burgId) || a.pos - b.pos),
        katalog,
        dateien: [...remoteDateien.values()].sort((a, b) => a.burgId.localeCompare(b.burgId) || (a.erstellt || '').localeCompare(b.erstellt || '')),
        meta: {
          ...meta,
          ...geraete,
          kompaktConfig: kStand ? JSON.stringify({ felder: kompakt.felder, startAufHandy: kompakt.startAufHandy }) : R.meta.kompaktConfig || '',
          letzterAbgleich: stempel,
          format: '1',
        },
      })
      gelesen = stempel
      geschrieben = true
    }

    syncState.aktuell = 'Schreibe Tabelle …'
    syncState.aktuellId = ''
    log('Schreibe Tabelle …')
    await schreibeTabelle()

    // vermerken, welcher Stand jeder Burg jetzt in der Cloud ist
    for (const [id, r] of remoteBurgen) {
      if (r.geloescht) continue
      const l = await db.burgen.get(id)
      if (l && l.geaendert === r.geaendert && l.cloudStand !== r.geaendert) await db.burgen.update(id, { cloudStand: r.geaendert })
    }
    // nur die übertragenen Löschungen abhaken; inzwischen neu hinzugekommene bleiben vorgemerkt
    for (const g of graeber.values()) {
      const jetztG = await db.geloescht.get(g.id)
      if (jetztG && jetztG.zeit === g.zeit && !!jetztG.endgueltig === !!g.endgueltig) await db.geloescht.delete(g.id)
    }
    syncState.letzter = jetzt
    localStorage.setItem(dbSchluessel('sync.letzter'), jetzt)
    syncState.brauchtAnmeldung = false
    await zaehleOffen()

    // Liste der Datenbanken (selbst angelegte, Umbenennungen) mit den anderen Geräten abgleichen
    try {
      for (const name of (await remote.datenbankenAbgleichen?.()) || []) log(`Neue Datenbank von einem anderen Gerät: ${name}`)
    } catch (e) {
      if (e.anmeldung) throw e
      log('⚠ Liste der Datenbanken konnte nicht abgeglichen werden – wird nachgeholt')
    }

    // ---------- Phase 2: Bilder ----------
    const hoch = (await db.bilder.toArray()).filter((b) => b.blob && !b.driveId && remoteBurgen.has(b.burgId))
    const runter = (await db.bilder.toArray()).filter((b) => !b.blob && b.driveId)
    const dateienHoch = (await db.dateien.toArray()).filter((d) => d.blob && !d.driveId && !d.geloescht && remoteBurgen.has(d.burgId))
    if (hoch.length || runter.length || dateienHoch.length) {
      const regel = bilderErlaubt()
      const pausiert = syncState.pauseBis > Date.now()
      if (!erzwingen && (!regel.ok || pausiert)) {
        if (!regel.ok) syncState.wartet = regel.grund
        log(`Bilder warten: ${regel.ok ? syncState.wartet : regel.grund}`)
      } else {
        syncState.wartet = ''
        syncState.phase = 'bilder'
        await bilderUebertragen(remote, hoch, runter, remoteBilder, schreibeTabelle, stat, log, dateienHoch, remoteDateien)
      }
    }

    log(`Fertig: ${stat.hoch} hochgeladen, ${stat.runter} heruntergeladen, ${stat.geloescht} gelöscht, ${stat.bilderHoch + stat.bilderRunter} Bilder übertragen.`)
    return stat
  } catch (e) {
    if (e.konflikt) {
      nochmal = true
      log(e.message)
      return null
    }
    if (e.anmeldung) {
      syncState.brauchtAnmeldung = true
      syncState.fehler = 'Google-Anmeldung abgelaufen – bitte neu anmelden.'
    } else if (e.netz) {
      pausieren()
      syncState.fehler = auto ? '' : e.message
    } else {
      syncState.fehler = e.message
    }
    log('✗ ' + e.message)
    throw e
  } finally {
    remote.interaktiv?.(true)
    syncState.laeuft = false
    syncState.phase = ''
    syncState.aktuell = ''
    syncState.aktuellId = ''
    await zaehleOffen()
    if (nochmal) {
      nochmal = false
      setTimeout(() => autoSync(), 300)
    }
  }
}

// Zusatzdateien: Metadaten zwischen Gerät und Tabelle abgleichen.
// Gibt die Zeilen zurück, die in die Tabelle geschrieben werden.
// Hält den Papierkorb dieses Geräts auf dem Stand der Cloud.
async function papierkorbAbgleichen(remoteBurgen, remoteBilder, remoteDateien) {
  const lokal = new Map((await db.papierkorb.toArray()).map((p) => [p.id, p]))
  const vorgemerkt = new Set((await db.geloescht.toArray()).map((g) => g.id))
  for (const [id, r] of remoteBurgen) {
    const p = lokal.get(id)
    if (!imPapierkorb(r)) {
      if (p && !vorgemerkt.has(id)) await db.papierkorb.delete(id) // wiederhergestellt oder endgültig gelöscht
    } else if (!p && !vorgemerkt.has(id) && !(await db.burgen.get(id))) {
      await db.papierkorb.put({
        id,
        zeit: r.geloescht,
        burg: ohne(r, 'geloescht'),
        bilder: (remoteBilder.get(id) || []).filter((b) => b.driveId).map((b) => ({ ...b, blob: null })),
        dateien: remoteDateien.filter((d) => d.burgId === id && d.driveId && !d.geloescht).map((d) => ({ ...d, blob: null, uploadUrl: '' })),
      })
    }
  }
}

async function dateienAbgleichen(remote, remoteListe, remoteBurgen, log) {
  const lebend = (burgId) => {
    const r = remoteBurgen.get(burgId)
    return r && (!r.geloescht || imPapierkorb(r)) // Dateien im Papierkorb behalten ihren Eintrag
  }
  const remoteD = new Map(remoteListe.filter((d) => d.id && !d.geloescht && lebend(d.burgId)).map((d) => [d.id, d]))
  const lokal = await db.dateien.toArray()
  const lokalIds = new Set(lokal.map((d) => d.id))
  const meta = (d) => ohne(d, 'blob', 'uploadUrl')

  for (const l of lokal) {
    const r = remoteD.get(l.id)
    // lokal gelöscht → in Drive in den Papierkorb
    if (l.geloescht) {
      const driveId = l.driveId || r?.driveId
      if (driveId) await remote.papierkorb(driveId)
      remoteD.delete(l.id)
      await db.dateien.delete(l.id)
      log(`Datei gelöscht: ${l.name}`)
      continue
    }
    // Burg gibt es nicht mehr
    if (!lebend(l.burgId) && !(await db.burgen.get(l.burgId))) {
      await db.dateien.delete(l.id)
      continue
    }
    if (!r) {
      if (l.driveId || !l.blob) {
        // war schon in Drive (oder nur als Verweis da) und fehlt jetzt → anderswo gelöscht
        await db.dateien.delete(l.id)
        log(`Datei auf anderem Gerät gelöscht: ${l.name}`)
      } else {
        remoteD.set(l.id, meta(l)) // neu von diesem Gerät, Inhalt folgt
      }
      continue
    }
    // beide vorhanden: neuere Beschreibung gewinnt, Drive-Kennung ergänzen
    const driveId = l.driveId || r.driveId || ''
    if ((l.geaendert || '') > (r.geaendert || '')) {
      if (driveId && l.name !== r.name) {
        try {
          await remote.umbenennen(driveId, l.name)
        } catch (e) {
          if (e.status !== 404) throw e
        }
      }
      remoteD.set(l.id, { ...meta(l), driveId })
    }
    else if ((r.geaendert || '') > (l.geaendert || '')) await db.dateien.update(l.id, { name: r.name, notiz: r.notiz, geaendert: r.geaendert, driveId })
    else if (!r.driveId && driveId) r.driveId = driveId
    if (!l.driveId && r.driveId) {
      // ein anderes Gerät hat den Inhalt hochgeladen
      await db.dateien.update(l.id, l.blob ? { driveId: r.driveId, blob: null, uploadUrl: '' } : { driveId: r.driveId })
    }
  }
  // neue Dateien von anderen Geräten: nur als Verweis (Inhalt liegt in Drive)
  for (const r of remoteD.values()) {
    if (!lokalIds.has(r.id) && (await db.burgen.get(r.burgId))) await db.dateien.put({ ...r, blob: null, uploadUrl: '' })
  }
  return remoteD
}

async function bilderUebertragen(remote, hoch, runter, remoteBilder, schreibeTabelle, stat, log, dateien = [], remoteDateien = new Map()) {
  hoch.sort((a, b) => a.burgId.localeCompare(b.burgId) || a.pos - b.pos)
  dateien.sort((a, b) => (a.blob.size || 0) - (b.blob.size || 0)) // kleine zuerst (Notizen, Audio), Videos zuletzt
  const B = syncState.bild
  B.gesamt = hoch.length + runter.length + dateien.length
  B.bytesGesamt = hoch.reduce((s, b) => s + (b.blob.size || 0), 0) + dateien.reduce((s, d) => s + (d.blob.size || 0), 0)
  let tabelleNeu = false
  try {
    for (const b of hoch) {
      const burg = await db.burgen.get(b.burgId)
      const aktuell = await db.bilder.get(b.id)
      if (!burg || !aktuell?.blob || aktuell.driveId) {
        B.fertig++
        continue
      }
      const anzahl = hoch.filter((x) => x.burgId === b.burgId).length
      const nr = hoch.filter((x) => x.burgId === b.burgId).indexOf(b) + 1
      syncState.aktuell = `${burg.name} – Bild ${nr} von ${anzahl}`
      syncState.aktuellId = burg.id
      B.prozent = 0
      let ordner = burg.driveOrdner
      if (!ordner) {
        ordner = await remote.burgOrdner(burg)
        await db.burgen.update(burg.id, { driveOrdner: ordner })
      }
      const basis = B.bytesFertig
      const groesse = aktuell.blob.size || 1
      const driveId = await remote.hochladen(aktuell.blob, aktuell.dateiname, ordner, (geladen, gesamt) => {
        B.prozent = Math.round((geladen / gesamt) * 100)
        B.bytesFertig = basis + Math.round((geladen / gesamt) * groesse)
      })
      B.bytesFertig = basis + groesse
      // Bild könnte während des Uploads gelöscht oder ersetzt worden sein
      if (await db.bilder.get(b.id)) await db.bilder.update(b.id, { driveId })
      else await remote.papierkorb(driveId)
      const row = (remoteBilder.get(b.burgId) || []).find((x) => x.id === b.id)
      if (row) {
        row.driveId = driveId
        tabelleNeu = true
      }
      B.fertig++
      stat.bilderHoch++
      await zaehleOffen()
    }
    for (const d of dateien) {
      const burg = await db.burgen.get(d.burgId)
      const aktuell = await db.dateien.get(d.id)
      if (!burg || !aktuell?.blob || aktuell.driveId || aktuell.geloescht) {
        B.fertig++
        continue
      }
      syncState.aktuell = `${burg.name} – ${aktuell.name}`
      syncState.aktuellId = burg.id
      B.prozent = 0
      let ordner = burg.driveOrdner
      if (!ordner) {
        ordner = await remote.burgOrdner(burg)
        await db.burgen.update(burg.id, { driveOrdner: ordner })
      }
      const unter = await remote.dateienOrdner(ordner)
      const basis = B.bytesFertig
      const groesse = aktuell.blob.size || 1
      const driveId = await remote.hochladenFortsetzbar(aktuell.blob, aktuell.name, unter, {
        sitzung: aktuell.uploadUrl,
        onSitzung: (url) => db.dateien.update(d.id, { uploadUrl: url }),
        onProgress: (geladen, gesamt) => {
          B.prozent = Math.round((geladen / gesamt) * 100)
          B.bytesFertig = basis + Math.round((geladen / gesamt) * groesse)
        },
      })
      B.bytesFertig = basis + groesse
      const nach = await db.dateien.get(d.id)
      if (nach && !nach.geloescht) {
        // in Drive angekommen → lokale Kopie freigeben (Drive ist der Hauptspeicher)
        await db.dateien.update(d.id, { driveId, blob: null, uploadUrl: '' })
        const row = remoteDateien.get(d.id)
        if (row) row.driveId = driveId
        else remoteDateien.set(d.id, { ...ohne(nach, 'blob', 'uploadUrl'), driveId })
        tabelleNeu = true
      } else {
        await remote.papierkorb(driveId)
      }
      B.fertig++
      stat.dateienHoch = (stat.dateienHoch || 0) + 1
      await zaehleOffen()
    }
    for (const b of runter) {
      const burg = await db.burgen.get(b.burgId)
      syncState.aktuell = `Lade Bild: ${burg?.name || b.burgId}`
      syncState.aktuellId = b.burgId
      B.prozent = 0
      try {
        const blob = await remote.herunterladen(b.driveId)
        const cur = await db.bilder.get(b.id)
        if (cur && !cur.blob) await db.bilder.update(b.id, { blob })
        tabelleNeu = true // Geräte-Eintrag in der Tabelle auf den neuen Stand bringen
        stat.bilderRunter++
      } catch (e) {
        if (e.netz || e.anmeldung) throw e
        log(`⚠ Bild ${b.dateiname} von ${burg?.name || b.burgId} fehlt in Drive`)
      }
      B.fertig++
      await zaehleOffen()
    }
    pauseStufe = 0
    syncState.pauseBis = 0
  } finally {
    if (tabelleNeu) {
      syncState.aktuell = 'Schreibe Tabelle …'
      try {
        await schreibeTabelle()
      } catch (e) {
        if (e.konflikt) nochmal = true
        log('⚠ Tabelle konnte nicht aktualisiert werden – wird beim nächsten Abgleich nachgeholt')
      }
    }
  }
}

// ---------- automatischer Abgleich ----------

let remoteInstanz
export async function driveRemote() {
  if (!remoteInstanz) {
    const { DriveRemote } = await import('./google/drive.js')
    remoteInstanz = new DriveRemote()
  }
  return remoteInstanz
}

let nochmal = false

// Still im Hintergrund abgleichen – nur wenn angemeldet und online. Läuft schon einer, danach erneut.
export async function autoSync({ erzwingen = false } = {}) {
  await zaehleOffen()
  if (!syncState.verbunden || !navigator.onLine) return
  if (syncState.laeuft) {
    nochmal = true
    return
  }
  const { hatGueltigesToken, ladeGoogle } = await import('./google/auth.js')
  if (!hatGueltigesToken()) {
    // Ohne Anmeldung kommt auch nichts Neues von anderen Geräten an – immer melden
    syncState.brauchtAnmeldung = true
    ladeGoogle().catch(() => {}) // vorladen, damit das Anmeldefenster nicht blockiert wird
    return
  }
  try {
    await synchronisiere(await driveRemote(), { auto: true, erzwingen })
  } catch {
    /* Fehler wird in syncState angezeigt */
  }
}

// Bei Klick: ggf. neu anmelden (Popup erlaubt) und sofort alles übertragen
export async function jetztHochladen() {
  const { anmelden, hatGueltigesToken } = await import('./google/auth.js')
  if (!hatGueltigesToken()) await anmelden()
  syncState.brauchtAnmeldung = false
  syncState.pauseBis = 0
  pauseStufe = 0
  if (syncState.laeuft) return
  return synchronisiere(await driveRemote(), { erzwingen: true })
}

// Vergleicht dieses Gerät Burg für Burg mit der Cloud, ohne etwas zu ändern (für die Status-Übersicht).
export async function pruefeCloud({ interaktiv = false } = {}) {
  const { anmelden, hatGueltigesToken } = await import('./google/auth.js')
  if (!hatGueltigesToken()) {
    if (!interaktiv) return null
    await anmelden()
    syncState.brauchtAnmeldung = false
  }
  const remote = await driveRemote()
  await remote.init()
  const R = await remote.laden()
  const [burgen, graeber, bilder, dateien] = await Promise.all([db.burgen.toArray(), db.geloescht.toArray(), db.bilder.toArray(), db.dateien.toArray()])
  const lokal = new Map(burgen.map((b) => [b.id, b]))
  const fern = new Map(R.burgen.map((b) => [b.id, b]))
  const geloescht = new Set(graeber.map((g) => g.id))
  const e = { zeit: new Date().toISOString(), gleich: 0, nurHier: [], nurCloud: [] }
  for (const id of new Set([...lokal.keys(), ...fern.keys()])) {
    const l = lokal.get(id)
    const r = fern.get(id)
    const name = l?.name || r?.name || id
    if (!l) {
      if (!r.geloescht) (geloescht.has(id) ? e.nurHier : e.nurCloud).push({ id, name })
    } else if (!r) e.nurHier.push({ id, name })
    else if (r.geloescht) ((l.geaendert || '') > r.geloescht ? e.nurHier : e.nurCloud).push({ id, name })
    else if ((l.geaendert || '') > (r.geaendert || '')) e.nurHier.push({ id, name })
    else if ((l.geaendert || '') < (r.geaendert || '')) e.nurCloud.push({ id, name })
    else e.gleich++
  }
  // Kataloge und Kompakt-Einstellungen
  const fFern = felderStand(felderAus(R.meta.felderConfig))
  e.einstellungenHier = katalogStand() > (R.meta.katalogGeaendert || '') || kompaktStand() > (R.meta.kompaktGeaendert || '') || felderStand() > fFern
  e.einstellungenCloud = katalogStand() < (R.meta.katalogGeaendert || '') || kompaktStand() < (R.meta.kompaktGeaendert || '') || (!istBurgen && felderStand() < fFern)
  // Bilder und Dateien, die in der Tabelle stehen, deren Inhalt aber noch auf einem anderen Gerät wartet
  const lebt = (id) => fern.has(id) && !fern.get(id).geloescht
  const hierB = new Set(bilder.filter((b) => b.blob).map((b) => b.id))
  const hierD = new Set(dateien.filter((d) => d.blob).map((d) => d.id))
  e.andereBilder = R.bilder.filter((b) => b.id && lebt(b.burgId) && !b.driveId && !hierB.has(b.id)).length
  e.andereDateien = (R.dateien || []).filter((d) => d.id && lebt(d.burgId) && !d.driveId && !d.geloescht && !hierD.has(d.id)).length
  const alleD = new Set(dateien.map((d) => d.id))
  e.dateienCloud = (R.dateien || []).filter((d) => d.id && lebt(d.burgId) && !d.geloescht && !alleD.has(d.id)).length
  const stand = standKennung(R.burgen, R.dateien || [], R.meta)
  e.geraete = geraeteAusMeta(R.meta).map((g) => ({ ...g, aktuell: g.stand === stand }))
  return e
}

// Wiederholt automatisch, sobald Netz da ist / besser wird / die App wieder sichtbar ist
const NACHSEHEN = 3 * 60000
let gestartet = false
export function starteAutomatik() {
  if (gestartet) return
  gestartet = true
  const versuch = () => {
    if (syncState.laeuft || document.hidden || syncState.pauseBis > Date.now()) return
    // auch ohne eigene Änderungen regelmäßig nachsehen, ob es Neues von anderen Geräten gibt
    if (!syncState.letzter || Date.now() - new Date(syncState.letzter) > NACHSEHEN) return autoSync()
    if (!hatArbeit()) return
    // nur Bilder offen, aber Netz reicht nicht → gar nicht erst verbinden
    if (!syncState.offenDaten && !syncState.offenSonst && !bilderErlaubt().ok) return
    autoSync()
  }
  window.addEventListener('online', () => {
    syncState.pauseBis = 0
    versuch()
  })
  window.addEventListener('offline', () => zaehleOffen())
  navigator.connection?.addEventListener?.('change', () => {
    if (bilderErlaubt().ok) syncState.pauseBis = 0
    versuch()
  })
  document.addEventListener('visibilitychange', () => !document.hidden && versuch())
  setInterval(versuch, 60000)
}
