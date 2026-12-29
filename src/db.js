import Dexie from 'dexie'
import { aktiv, istBurgen, indexedDbName, BURGEN } from './datenbanken.js'

// Lokale Datenbank im Browser (IndexedDB). Funktioniert offline und wird
// mit Google Drive (Tabelle + Bilderordner) abgeglichen.
// Jede Datenbank der App (Burgen, Besondere Bauwerke …) hat eine eigene IndexedDB mit demselben Aufbau.
// Die Tabelle heißt überall "burgen", auch wenn andere Bauwerke darin stehen.
function oeffnen(name) {
  const d = new Dexie(name)

  d.version(1).stores({
    burgen: 'id, name, status, art, land, geaendert',
    bilder: 'id, burgId',
    katalog: '++id, katalog, &[katalog+schluessel]',
  })

  // v2: gelöschte Burgen merken, damit die Löschung beim Abgleich übertragen wird
  d.version(2).stores({
    geloescht: 'id',
  })

  // v3: Zusatzdateien je Burg (Notizen, Audio, Video, Dokumente …) und Geräte-Einstellungen
  //   dateien: { id, burgId, name, typ, groesse, blob|null, driveId, notiz, erstellt, geaendert, geloescht, uploadUrl }
  //            blob = null → Datei liegt nur in Drive (wird nach dem Hochladen lokal freigegeben)
  //   einstellungen: { key, value } – z. B. der gewählte Sicherungsordner
  d.version(3).stores({
    dateien: 'id, burgId',
    einstellungen: 'key',
  })

  // v4: Papierkorb – gelöschte Burgen samt Bildern und Dateien, bis sie endgültig gelöscht werden
  //   { id, zeit, burg, bilder: [], dateien: [] }
  d.version(4).stores({
    papierkorb: 'id',
  })
  return d
}

export const db = oeffnen(indexedDbName(aktiv.id))

// Geräte-Einstellungen (Sicherungsordner) gelten für alle Datenbanken und liegen in der ursprünglichen
export const geraetDb = istBurgen ? db : oeffnen(indexedDbName(BURGEN))
