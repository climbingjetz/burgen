<script setup>
// Name der geöffneten Datenbank in der Kopfzeile, öffnet die Auswahl zum Wechseln.
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { datenbanken, aktiv, kurzstand } from '../datenbanken.js'
import { useDatenbankWechsel, wechselt } from '../composables/datenbankWechsel.js'
import { syncState } from '../sync.js'
import { appVersion } from '../version.js'

const { wechseln } = useDatenbankWechsel()
const offen = ref(false)
const wurzel = ref(null)
const liste = computed(() =>
  datenbanken.filter((d) => !d.ausgeblendet || d.id === aktiv.id).map((d) => ({ ...d, ...(offen.value && d.id !== aktiv.id ? kurzstand(d.id) && { warten: kurzstand(d.id).offen } : {}) })),
)

const draussen = (e) => !wurzel.value?.contains(e.target) && (offen.value = false)
const taste = (e) => e.key === 'Escape' && (offen.value = false)
onMounted(() => {
  document.addEventListener('click', draussen)
  document.addEventListener('keydown', taste)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', draussen)
  document.removeEventListener('keydown', taste)
})

function waehlen(id) {
  offen.value = false
  if (id !== aktiv.id) wechseln(id)
}
</script>

<template>
  <div ref="wurzel" class="db-wahl">
    <button type="button" class="brand" :aria-expanded="offen" title="Datenbank wechseln" :disabled="wechselt" @click="offen = !offen">
      <span class="db-symbol">{{ aktiv.symbol }}</span>
      <span class="db-titel"><span class="db-name">{{ wechselt ? 'Wechsle …' : aktiv.name }}</span><small>Version {{ appVersion }}</small></span>
      <span class="db-pfeil">▾</span>
    </button>
    <div v-if="offen" class="db-menue">
      <button v-for="d in liste" :key="d.id" type="button" :class="{ on: d.id === aktiv.id }" @click="waehlen(d.id)">
        <span class="db-symbol">{{ d.symbol }}</span>
        <span class="db-titel">{{ d.name }}<small v-if="d.warten && syncState.verbunden">⏳ {{ d.warten }} nicht in der Cloud, zum Übertragen öffnen</small></span>
        <span v-if="d.id === aktiv.id">✓</span>
      </button>
      <router-link to="/verwaltung" @click="offen = false">⚙ Datenbanken verwalten</router-link>
    </div>
  </div>
</template>
