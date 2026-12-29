<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { WORT, anzahlWort, aktiv } from '../datenbanken.js'
import { listBurgen, getHauptbilder, listPapierkorb } from '../store.js'
import { STATUS, EIGENE, hasCoords } from '../fields.js'
import { useKatalog } from '../composables/useKatalog.js'
import { exportiere } from '../utils/export.js'
import { toast } from '../composables/toast.js'
import KatSelect from '../components/KatSelect.vue'
import CloudChip from '../components/CloudChip.vue'
import { syncState, cloud } from '../sync.js'
import { useQgisExport } from '../composables/useQgisExport.js'
const { qgisText, qgisExport } = useQgisExport()

const { label } = useKatalog()
const burgen = ref([])
const thumbs = ref({})
const geladen = ref(false)
const q = ref('')
const fStatus = ref('')
const fArt = ref('')
const fLand = ref('')
const auswahl = ref([])
const papierkorb = ref(0)
const nurOffene = ref(false)
const nichtInCloud = (b) => syncState.verbunden && !!cloud[b.id] && !!(cloud[b.id].daten || cloud[b.id].hoch || cloud[b.id].dateien)
const offene = computed(() => burgen.value.filter(nichtInCloud).length)
watch(offene, (n) => !n && (nurOffene.value = false))

async function laden() {
  burgen.value = await listBurgen()
  papierkorb.value = (await listPapierkorb()).length
  const map = {}
  for (const b of await getHauptbilder()) map[b.burgId] = URL.createObjectURL(b.blob)
  Object.values(thumbs.value).forEach((u) => URL.revokeObjectURL(u))
  thumbs.value = map
  geladen.value = true
}
onMounted(laden)
// nach einem Abgleich neu laden (neue Burgen / heruntergeladene Bilder von anderen Geräten)
watch(() => syncState.laeuft, (l) => !l && laden())
onBeforeUnmount(() => Object.values(thumbs.value).forEach((u) => URL.revokeObjectURL(u)))

const gefiltert = computed(() => {
  const s = q.value.trim().toLowerCase()
  return burgen.value.filter(
    (b) =>
      (!s || [b.name, b.altNamen, b.gemeinde, b.landkreis, b.tags, b.id, ...EIGENE.filter((f) => ['text', 'textarea'].includes(f.type)).map((f) => b[f.key])].join(' ').toLowerCase().includes(s)) &&
      (!nurOffene.value || nichtInCloud(b)) &&
      (!fStatus.value || b.status === fStatus.value) &&
      (!fArt.value || b.art === fArt.value) &&
      (!fLand.value || b.land === fLand.value),
  )
})

const exportListe = computed(() =>
  auswahl.value.length ? gefiltert.value.filter((b) => auswahl.value.includes(b.id)) : gefiltert.value,
)

const alleGewaehlt = computed(
  () => gefiltert.value.length > 0 && gefiltert.value.every((b) => auswahl.value.includes(b.id)),
)
function alleUmschalten() {
  auswahl.value = alleGewaehlt.value ? [] : gefiltert.value.map((b) => b.id)
}

function exp(fmt) {
  if (!exportListe.value.length) return toast('Keine Datensätze zum Exportieren.')
  const ohne = exportiere(fmt, exportListe.value, label)
  if (ohne) toast(`Ohne Koordinaten ausgelassen: ${anzahlWort(ohne)}`, 4000)
}

const odtBusy = ref(false)
async function odt() {
  if (!exportListe.value.length) return toast('Keine Datensätze zum Exportieren.')
  if (exportListe.value.length > 25 && !confirm(`${anzahlWort(exportListe.value.length)} in ein Dokument exportieren? Das kann etwas dauern.`)) return
  odtBusy.value = true
  try {
    const { exportOdt } = await import('../utils/odt.js')
    await exportOdt(exportListe.value, label)
  } catch (e) {
    alert('Dokument konnte nicht erstellt werden: ' + e.message)
  } finally {
    odtBusy.value = false
  }
}

const pdfBusy = ref(false)
async function pdf() {
  const list = exportListe.value
  if (!list.length) return toast('Keine Datensätze zum Exportieren.')
  if (list.length > 25 && !confirm(`PDF mit ${list.length} ${WORT.vielen} erstellen? Das kann etwas dauern.`)) return
  pdfBusy.value = true
  try {
    const { exportPdf } = await import('../utils/pdf.js')
    await exportPdf(list, label)
  } catch (e) {
    alert('PDF konnte nicht erstellt werden: ' + e.message)
  } finally {
    pdfBusy.value = false
  }
}

const statusLabel = (k) => STATUS.find((s) => s.key === k)?.label || k
const ort = (b) => [b.gemeinde, label('REGION', b.region), label('LAND', b.land)].filter(Boolean).join(', ')
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h1>{{ aktiv.name }} <small v-if="geladen">({{ gefiltert.length }}<template v-if="gefiltert.length !== burgen.length"> von {{ burgen.length }}</template>)</small></h1>
      <div class="row">
        <router-link to="/papierkorb" class="btn" :title="`Gelöschte ${WORT.viele}`">🗑 Papierkorb<template v-if="papierkorb"> ({{ papierkorb }})</template></router-link>
        <router-link to="/feld" class="btn">📍 Feld-Erfassung</router-link>
        <router-link to="/burg/neu" class="btn primary">+ {{ WORT.neu }}</router-link>
      </div>
    </div>

    <div class="filter card">
      <input v-model="q" type="search" placeholder="Suchen: Name, Ort, Schlagwort …" />
      <KatSelect v-model="fArt" katalog="ART" :placeholder="`Alle ${WORT.arten}`" />
      <KatSelect v-model="fLand" katalog="LAND" placeholder="Alle Länder" />
      <select v-model="fStatus">
        <option value="">Alle Status</option>
        <option v-for="s in STATUS" :key="s.key" :value="s.key">{{ s.label }}</option>
      </select>
    </div>

    <button v-if="offene" type="button" class="chip offene-filter" :class="{ on: nurOffene }" @click="nurOffene = !nurOffene">
      ⏳ {{ offene }} nicht vollständig in der Cloud – {{ nurOffene ? 'alle zeigen' : 'nur diese zeigen' }}
    </button>

    <div v-if="burgen.length" class="exportbar">
      <label class="check"><input type="checkbox" :checked="alleGewaehlt" @change="alleUmschalten" /> alle</label>
      <span class="hint">
        Export: {{ auswahl.length ? `${exportListe.length} ausgewählte` : `alle ${exportListe.length} angezeigten` }}
      </span>
      <button class="btn small" :disabled="pdfBusy" @click="pdf">{{ pdfBusy ? 'PDF …' : 'PDF' }}</button>
      <button class="btn small" :disabled="odtBusy" title="Textdokument für LibreOffice, Word & Co." @click="odt">{{ odtBusy ? 'ODT …' : 'ODT' }}</button>
      <button class="btn small" @click="exp('csv')">CSV</button>
      <button class="btn small" @click="exp('gpx')">GPX</button>
      <button class="btn small" @click="exp('geojson')">GeoJSON</button>
      <button class="btn small" :disabled="!!qgisText" title="GeoPackage mit Bildern und fertigem QGIS-Stil als ZIP" @click="qgisExport(exportListe, label)">{{ qgisText ? '⏳ ' + qgisText : '🗺 QGIS (ZIP)' }}</button>
    </div>

    <p v-if="geladen && !burgen.length" class="leer card">
      Noch keine {{ WORT.viele }} erfasst. Leg mit <strong>+ {{ WORT.neu }}</strong> los oder nutze im Gelände die
      <strong>Feld-Erfassung</strong>.
    </p>

    <ul class="burgliste">
      <li v-for="b in gefiltert" :key="b.id" class="burg-item">
        <input v-model="auswahl" type="checkbox" :value="b.id" class="sel" />
        <router-link :to="`/burg/${b.id}`" class="burg-link">
          <div class="thumb">
            <img v-if="thumbs[b.id]" :src="thumbs[b.id]" alt="" loading="lazy" />
            <span v-else>{{ aktiv.symbol }}</span>
          </div>
          <div class="burg-info">
            <strong>{{ b.name || '(ohne Namen)' }}</strong>
            <span>{{ [label('ART', b.art), label('ZUSTAND', b.zustand)].filter(Boolean).join(' · ') }}</span>
            <span class="hint">{{ ort(b) }}</span>
          </div>
          <div class="burg-meta">
            <span class="status" :class="b.status">{{ statusLabel(b.status) }}</span>
            <span v-if="!hasCoords(b)" class="warn" title="Keine Koordinaten">⚠ GPS</span>
            <CloudChip :id="b.id" kurz />
          </div>
        </router-link>
      </li>
    </ul>
  </div>
</template>
