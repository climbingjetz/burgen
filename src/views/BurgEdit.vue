<script setup>
import { ref, watch, nextTick, onBeforeUnmount } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import { WORT } from '../datenbanken.js'
import { SECTIONS, emptyBurg, hasCoords } from '../fields.js'
import { getBurg, getBilder, saveBurg, deleteBurg, newId } from '../store.js'
import { useKatalog } from '../composables/useKatalog.js'
import { toast } from '../composables/toast.js'
import { exportiere } from '../utils/export.js'
import { autoSync } from '../sync.js'
import KatSelect from '../components/KatSelect.vue'
import GpsButton from '../components/GpsButton.vue'
import MapPicker from '../components/MapPicker.vue'
import BilderEditor from '../components/BilderEditor.vue'
import FeldEingabe from '../components/FeldEingabe.vue'
import CloudChip from '../components/CloudChip.vue'
import DateienEditor from '../components/DateienEditor.vue'
import Abschnitt from '../components/Abschnitt.vue'
import WikiVorschlag from '../components/WikiVorschlag.vue'
import { alleAbschnitte, abschnittSetzen } from '../composables/abschnitte.js'
import { lageErmitteln, lageAnwenden } from '../lage.js'
import { useQgisExport } from '../composables/useQgisExport.js'

const route = useRoute()
const router = useRouter()
const { entries, label } = useKatalog()

const burg = ref(null)
const bilder = ref([])
const istNeu = ref(false)
const dirty = ref(false)
const fehler = ref('')
const bildBusy = ref(false)
const speichert = ref(false)
let bereit = false
let eigene = false // wurde von Hand etwas geändert (nicht nur die automatische Lage)?
let automatik = false

async function load() {
  bereit = false
  fehler.value = ''
  if (route.params.id === 'neu') {
    burg.value = emptyBurg(await newId())
    bilder.value = []
    istNeu.value = true
  } else {
    const b = await getBurg(route.params.id)
    if (!b) return router.replace('/')
    burg.value = { ...emptyBurg(b.id), ...b }
    bilder.value = await getBilder(b.id)
    istNeu.value = false
  }
  dirty.value = false
  eigene = false
  lageLeeren()
  await nextTick()
  bereit = true
  if (hasCoords(burg.value) && !burg.value.landkreis) lagePruefen()
}
// ---------- Landkreis usw. aus den Koordinaten ----------
const lageInfo = ref({ text: '', abweichung: null })
let autoWerte = {}
let lageNr = 0
let lageTimer
function lageLeeren() {
  clearTimeout(lageTimer)
  lageNr++
  autoWerte = {}
  lageInfo.value = { text: '', abweichung: null }
}
async function lagePruefen() {
  const nr = ++lageNr
  const b = burg.value
  if (!hasCoords(b)) return (lageInfo.value = { text: '', abweichung: null })
  if (!navigator.onLine) return (lageInfo.value = { text: 'Offline – Landkreis und Ort werden später aus den Koordinaten ergänzt.', abweichung: null })
  lageInfo.value = { text: 'Ermittle Landkreis …', abweichung: null }
  try {
    const lage = await lageErmitteln(b.lat, b.lon)
    if (nr !== lageNr) return
    if (!lage) return (lageInfo.value = { text: 'Zu diesen Koordinaten wurde kein Ort gefunden.', abweichung: null })
    automatik = true
    const { gesetzt, abweichend } = lageAnwenden(b, lage, entries.value, autoWerte)
    await nextTick()
    automatik = false
    const ort = [lage.gemeinde, lage.landkreis].filter(Boolean).join(', ')
    if (gesetzt.length) toast(`Lage aus den Koordinaten ergänzt: ${ort}`, 4000)
    lageInfo.value = { text: `Laut Koordinaten: ${ort || '–'}`, abweichung: abweichend.length ? lage : null }
  } catch {
    if (nr === lageNr) lageInfo.value = { text: 'Landkreis konnte gerade nicht ermittelt werden.', abweichung: null }
  }
}
function lageUebernehmen() {
  lageAnwenden(burg.value, lageInfo.value.abweichung, entries.value, autoWerte, true)
  lageInfo.value.abweichung = null
}
watch(() => [burg.value?.lat, burg.value?.lon], () => {
  if (!bereit) return
  clearTimeout(lageTimer)
  lageNr++
  lageTimer = setTimeout(lagePruefen, 1000)
})
onBeforeUnmount(lageLeeren)

// ---------- klappbare Bereiche ----------
const TITEL = SECTIONS.flatMap((s) => (s.special === 'bilder' ? [s.title, 'Dateien'] : [s.title])).concat('Export & Verwaltung')
const wikiAnzahl = ref(0)
function kurzinfo(s) {
  const b = burg.value
  if (s.special === 'geo') return hasCoords(b) ? `${b.lat}, ${b.lon}` : 'keine Koordinaten'
  if (s.special === 'bilder') return bilder.value.length ? `${bilder.value.length} von 4` : 'keine'
  const n = s.fields.filter((f) => (Array.isArray(b[f.key]) ? b[f.key].length : b[f.key])).length
  return `${n} von ${s.fields.length} ausgefüllt`
}

watch(() => route.params.id, (id) => id && load(), { immediate: true })
watch([burg, bilder], () => {
  if (!bereit) return
  dirty.value = true
  if (!automatik) eigene = true
}, { deep: true })

// Region zurücksetzen, wenn sie nicht zum gewählten Land passt
watch(
  () => burg.value?.land,
  (land) => {
    if (!bereit || !land || !burg.value.region) return
    const r = entries.value.find((e) => e.katalog === 'REGION' && e.schluessel === burg.value.region)
    if (r?.parent && r.parent !== land) burg.value.region = ''
  },
)

onBeforeRouteLeave(() => {
  if (dirty.value && eigene && !confirm('Es gibt ungespeicherte Änderungen. Wirklich verlassen?')) return false
})

async function speichern() {
  if (!burg.value.name?.trim()) {
    fehler.value = 'Bitte einen Namen eingeben.'
    abschnittSetzen('Identifikation', true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    return
  }
  if (bildBusy.value) return toast('Bitte warten – das Foto wird noch verarbeitet.')
  speichert.value = true
  let rec
  try {
    rec = await saveBurg(burg.value, bilder.value)
  } catch (e) {
    speichert.value = false
    return alert('Speichern fehlgeschlagen: ' + e.message)
  }
  speichert.value = false
  dirty.value = false
  toast('Auf dem Gerät gespeichert ✓')
  autoSync() // läuft im Hintergrund weiter – Fortschritt in der Statusleiste
  if (istNeu.value) router.replace(`/burg/${rec.id}`)
  else await load()
}

async function loeschen() {
  if (!confirm(`„${burg.value.name || burg.value.id}“ in den Papierkorb legen? Dort lässt ${WORT.sie} sich 14 Tage lang wiederherstellen.`)) return
  await deleteBurg(burg.value.id)
  dirty.value = false
  toast('In den Papierkorb gelegt')
  autoSync()
  router.replace('/')
}

function gpsUebernehmen(p) {
  Object.assign(burg.value, {
    lat: p.lat, lon: p.lon,
    hoehe: p.hoehe ?? burg.value.hoehe,
    genauigkeit: p.genauigkeit,
    koordQuelle: 'gps',
    gpsZeit: p.zeit,
  })
}

function kartePick(p) {
  Object.assign(burg.value, { lat: p.lat, lon: p.lon, genauigkeit: null, koordQuelle: 'karte', gpsZeit: new Date().toISOString() })
}

function fotoGps(b) {
  if (burg.value.lat != null && burg.value.lat !== '' && !confirm('Vorhandene Koordinaten durch die des Fotos ersetzen?')) return
  Object.assign(burg.value, {
    lat: b.lat, lon: b.lon,
    hoehe: b.hoehe ?? burg.value.hoehe,
    genauigkeit: null,
    koordQuelle: 'foto',
    gpsZeit: b.datum,
  })
}

function exp(fmt) {
  const ohne = exportiere(fmt, [burg.value], label)
  if (ohne) toast(`${WORT.diese} hat noch keine Koordinaten.`)
}

const { qgisText, qgisExport } = useQgisExport()
function qgis() {
  if (dirty.value || istNeu.value) return toast('Bitte zuerst speichern – exportiert wird der gespeicherte Stand.')
  qgisExport([burg.value], label)
}

const odtBusy = ref(false)
async function odt() {
  if (dirty.value || istNeu.value) return toast('Bitte zuerst speichern – exportiert wird der gespeicherte Stand.')
  odtBusy.value = true
  try {
    const { exportOdt } = await import('../utils/odt.js')
    await exportOdt([burg.value], label)
  } catch (e) {
    alert('Dokument konnte nicht erstellt werden: ' + e.message)
  } finally {
    odtBusy.value = false
  }
}

const pdfBusy = ref(false)
async function pdf() {
  pdfBusy.value = true
  try {
    const { exportPdf } = await import('../utils/pdf.js')
    await exportPdf([burg.value], label, { bilder: { [burg.value.id]: bilder.value } })
  } catch (e) {
    alert('PDF konnte nicht erstellt werden: ' + e.message)
  } finally {
    pdfBusy.value = false
  }
}

const zeit = (iso) => (iso ? new Date(iso).toLocaleString('de-DE') : '–')
</script>

<template>
  <div v-if="burg" class="page edit">
    <div class="page-head sticky">
      <router-link to="/" class="btn small">← Liste</router-link>
      <h1 class="ellipsis">{{ istNeu ? WORT.neu : burg.name || burg.id }}</h1>
      <button v-if="dirty || istNeu" class="btn primary" :disabled="bildBusy || speichert" @click="speichern">
        {{ bildBusy ? '⏳ Foto …' : speichert ? '⏳ Speichert …' : '💾 Speichern' }}
      </button>
      <button v-else class="btn gespeichert" disabled title="Alle Änderungen sind auf diesem Gerät gespeichert">✓ Gespeichert</button>
    </div>
    <p v-if="!istNeu" class="cloud-hinweis"><CloudChip :id="burg.id" /></p>

    <p v-if="fehler" class="fehler card">{{ fehler }}</p>

    <div class="klapp-alle">
      <button type="button" class="btn small" @click="alleAbschnitte(TITEL, true)">Alle aufklappen</button>
      <button type="button" class="btn small" @click="alleAbschnitte(TITEL, false)">Alle zuklappen</button>
    </div>

    <template v-for="s in SECTIONS" :key="s.title">
      <!-- Geodaten -->
      <Abschnitt v-if="s.special === 'geo'" v-slot="{ offen }" :titel="s.title" :info="kurzinfo(s)">
        <GpsButton @take="gpsUebernehmen" />
        <div class="grid">
          <div class="field">
            <span>Breitengrad (lat)</span>
            <input v-model.number="burg.lat" type="number" step="0.000001" min="-90" max="90" placeholder="z. B. 48.323456" />
          </div>
          <div class="field">
            <span>Längengrad (lon)</span>
            <input v-model.number="burg.lon" type="number" step="0.000001" min="-180" max="180" placeholder="z. B. 8.967123" />
          </div>
          <div class="field">
            <span>Höhe ü. NN (m)</span>
            <input v-model.number="burg.hoehe" type="number" />
          </div>
          <div class="field">
            <span>GPS-Genauigkeit (m)</span>
            <input v-model.number="burg.genauigkeit" type="number" />
          </div>
          <div class="field">
            <span>Koordinatenquelle</span>
            <KatSelect v-model="burg.koordQuelle" katalog="KOORDQUELLE" />
          </div>
          <div class="field">
            <span>Zeitpunkt</span>
            <input :value="zeit(burg.gpsZeit)" readonly />
          </div>
        </div>
        <MapPicker v-if="offen" :lat="burg.lat" :lon="burg.lon" @pick="kartePick" />
        <p class="hint">In die Karte klicken oder die Markierung ziehen, um die Position zu setzen. Oben rechts lässt sich auf Luftbild umschalten.</p>
      </Abschnitt>

      <!-- Bilder -->
      <template v-else-if="s.special === 'bilder'">
      <Abschnitt :titel="s.title" :info="kurzinfo(s)">
        <BilderEditor v-model="bilder" @busy="bildBusy = $event" @gps="fotoGps" />
      </Abschnitt>
      <Abschnitt titel="Dateien" info="Notizen, Sprachaufnahmen, Videos, Dokumente">
        <DateienEditor v-if="!istNeu" :burg-id="burg.id" />
        <p v-else class="hint">Bitte {{ WORT.akk }} zuerst speichern, dann können Dateien abgelegt werden.</p>
      </Abschnitt>
      </template>

      <!-- normale Feldgruppen -->
      <Abschnitt v-else :titel="s.title" :info="kurzinfo(s)" :hinweis="s.title === 'Links' && wikiAnzahl ? 'Wikipedia-Vorschlag' : ''">
        <p v-if="s.title === 'Lage' && lageInfo.text" class="hint lage-info">
          {{ lageInfo.text }} <span class="osm">© OpenStreetMap-Mitwirkende</span>
          <button v-if="lageInfo.abweichung" type="button" class="btn small" @click="lageUebernehmen">Übernehmen</button>
        </p>
        <WikiVorschlag v-if="s.title === 'Links'" :key="burg.id" :burg="burg" @anzahl="wikiAnzahl = $event" />
        <div class="grid">
          <div
            v-for="f in s.fields"
            :key="f.key"
            class="field"
            :class="{ wide: f.type === 'textarea' || f.type === 'katMulti' }"
          >
            <span>{{ f.label }}<b v-if="f.required" class="req">*</b></span>
            <FeldEingabe :f="f" :burg="burg" />
          </div>
        </div>
      </Abschnitt>
    </template>

    <Abschnitt titel="Export &amp; Verwaltung">
      <div class="row">
        <button class="btn primary" :disabled="pdfBusy" @click="pdf">📄 {{ pdfBusy ? 'PDF wird erstellt …' : 'PDF-Datenblatt' }}</button>
        <button class="btn" :disabled="odtBusy" title="Textdokument für LibreOffice, Word & Co. (bearbeitbar)" @click="odt">📝 {{ odtBusy ? 'Dokument wird erstellt …' : 'Textdokument (ODT)' }}</button>
        <button class="btn" @click="exp('gpx')">GPX</button>
        <button class="btn" @click="exp('csv')">CSV</button>
        <button class="btn" @click="exp('geojson')">GeoJSON</button>
        <button class="btn" :disabled="!!qgisText" title="GeoPackage mit Bildern und fertigem QGIS-Stil als ZIP" @click="qgis">{{ qgisText ? '⏳ ' + qgisText : '🗺 QGIS (ZIP)' }}</button>
        <span class="spacer"></span>
        <button v-if="!istNeu" class="btn danger" @click="loeschen">🗑 Löschen</button>
      </div>
      <p class="hint">
        ID {{ burg.id }} · erstellt {{ zeit(burg.erstellt) }} · geändert {{ zeit(burg.geaendert) }} · Version {{ burg.version }}
      </p>
    </Abschnitt>
  </div>
</template>
