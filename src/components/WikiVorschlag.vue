<script setup>
// Schlägt Wikipedia-Artikel vor. Am PC läuft die Suche von selbst, am Handy auf Knopfdruck.
// Der Link kommt erst mit der Bestätigung ins Feld "Wikipedia".
import { ref, watch, onBeforeUnmount } from 'vue'
import { WORT, dbSchluessel } from '../datenbanken.js'
import { sucheArtikel } from '../wikipedia.js'
import { hasCoords } from '../fields.js'
import { istHandy } from '../kompakt.js'
import { toast } from '../composables/toast.js'

const props = defineProps({ burg: { type: Object, required: true } })
const emit = defineEmits(['anzahl'])

const treffer = ref([])
const meldung = ref('')
const sucht = ref(false)
const NEIN = dbSchluessel(`wiki.nein.${props.burg.id}`) // "keiner passt" gemerkt → nicht erneut von selbst suchen
let nr = 0
let timer

watch(treffer, (t) => emit('anzahl', t.length))

async function suchen(vonHand) {
  const n = ++nr
  if (vonHand) localStorage.removeItem(NEIN)
  if (!props.burg.name?.trim() && !hasCoords(props.burg)) {
    if (vonHand) meldung.value = 'Für die Suche wird ein Name oder eine Position gebraucht.'
    return
  }
  sucht.value = true
  meldung.value = ''
  try {
    const t = await sucheArtikel(props.burg)
    if (n !== nr || props.burg.wikipedia) return
    treffer.value = t
    if (!t.length) meldung.value = 'Kein passender Wikipedia-Artikel gefunden.'
  } catch {
    if (n === nr) meldung.value = 'Wikipedia ist gerade nicht erreichbar.'
  } finally {
    if (n === nr) sucht.value = false
  }
}

watch(
  () => [props.burg.name, props.burg.lat, props.burg.lon, props.burg.wikipedia],
  () => {
    clearTimeout(timer)
    nr++
    sucht.value = false
    treffer.value = []
    meldung.value = ''
    if (props.burg.wikipedia || istHandy() || !navigator.onLine || localStorage.getItem(NEIN)) return
    timer = setTimeout(() => suchen(false), 1200)
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  clearTimeout(timer)
  nr++
  emit('anzahl', 0)
})

function bestaetigen(t) {
  props.burg.wikipedia = t.url
  toast('Wikipedia-Link eingetragen – bitte noch speichern.', 4000)
}
function keiner() {
  localStorage.setItem(NEIN, '1')
  treffer.value = []
  meldung.value = 'Vorschläge verworfen.'
}
const entfernung = (m) => (m == null ? '' : m < 1000 ? `${m} m entfernt` : `${(m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} km entfernt`)
</script>

<template>
  <div v-if="!burg.wikipedia" class="wiki">
    <template v-if="treffer.length">
      <p class="wiki-kopf"><strong>Ist das {{ WORT.richtige }}?</strong> <span class="hint">Eingetragen wird der Link erst nach deiner Bestätigung.</span></p>
      <div v-for="t in treffer" :key="t.url" class="wiki-treffer">
        <img v-if="t.bild" :src="t.bild" alt="" />
        <div class="wiki-text">
          <strong>{{ t.titel }}</strong> <span class="hint">{{ entfernung(t.abstand) }}</span>
          <p>{{ t.text }}</p>
          <div class="row">
            <button type="button" class="btn small primary" @click="bestaetigen(t)">✓ Ja, eintragen</button>
            <a :href="t.url" target="_blank" rel="noopener" class="btn small">↗ Artikel ansehen</a>
          </div>
        </div>
      </div>
      <button type="button" class="btn small" @click="keiner">✕ Keiner davon passt</button>
    </template>
    <p v-else class="row wiki-leer">
      <button type="button" class="btn small" :disabled="sucht" @click="suchen(true)">{{ sucht ? '⏳ Suche …' : '🔎 Wikipedia-Artikel suchen' }}</button>
      <span class="hint">{{ meldung }}</span>
    </p>
  </div>
</template>
