<script setup>
// Gelöschte Burgen: wiederherstellen oder endgültig löschen. Nach 14 Tagen räumt die App selbst auf.
import { ref, watch, onMounted } from 'vue'
import { WORT } from '../datenbanken.js'
import { listPapierkorb, ausPapierkorb, endgueltigLoeschen, PAPIERKORB_TAGE } from '../store.js'
import { syncState, autoSync } from '../sync.js'
import { useKatalog } from '../composables/useKatalog.js'
import { toast } from '../composables/toast.js'

const { label } = useKatalog()
const liste = ref([])
const geladen = ref(false)
const busy = ref(false)

async function laden() {
  liste.value = await listPapierkorb()
  geladen.value = true
}
onMounted(laden)
watch(() => syncState.laeuft, (l) => !l && laden())

const name = (p) => p.burg.name || p.id
const zeit = (iso) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
function rest(p) {
  const tage = Math.ceil((new Date(p.zeit).getTime() + PAPIERKORB_TAGE * 86400000 - Date.now()) / 86400000)
  return tage <= 1 ? 'wird innerhalb eines Tages endgültig gelöscht' : `wird in ${tage} Tagen endgültig gelöscht`
}
const info = (p) => [label('ART', p.burg.art), p.burg.gemeinde, p.bilder.length ? `${p.bilder.length} Bild(er)` : ''].filter(Boolean).join(' · ')

async function tun(aktion, text) {
  busy.value = true
  try {
    await aktion()
    toast(text)
  } catch (e) {
    alert('Fehlgeschlagen: ' + e.message)
  } finally {
    busy.value = false
    await laden()
    autoSync()
  }
}
const zurueck = (p) => tun(() => ausPapierkorb(p.id), `„${name(p)}“ wiederhergestellt ✓`)
function weg(p) {
  if (confirm(`„${name(p)}“ mit allen Bildern und Dateien endgültig löschen? Das lässt sich in der App nicht rückgängig machen.`)) tun(() => endgueltigLoeschen(p.id), 'Endgültig gelöscht')
}
function leeren() {
  const ids = liste.value.map((p) => p.id)
  if (!confirm(`Alle ${ids.length} Einträge im Papierkorb endgültig löschen? Das lässt sich in der App nicht rückgängig machen.`)) return
  tun(async () => {
    for (const id of ids) await endgueltigLoeschen(id)
  }, 'Papierkorb geleert')
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <router-link to="/" class="btn small">← Liste</router-link>
      <h1>🗑 Papierkorb <small v-if="geladen">({{ liste.length }})</small></h1>
      <button v-if="liste.length" class="btn danger" :disabled="busy" @click="leeren">Papierkorb leeren</button>
    </div>
    <p class="hint">Gelöschte {{ WORT.viele }} bleiben {{ PAPIERKORB_TAGE }} Tage hier, auf allen Geräten. Danach löscht die App sie beim nächsten Öffnen endgültig.</p>
    <p v-if="geladen && !liste.length" class="leer card">Der Papierkorb ist leer.</p>
    <section v-for="p in liste" :key="p.id" class="card papierkorb-eintrag">
      <div class="papierkorb-text">
        <strong>{{ name(p) }}</strong>
        <span v-if="info(p)">{{ info(p) }}</span>
        <span class="hint">Gelöscht {{ zeit(p.zeit) }} · {{ rest(p) }}</span>
      </div>
      <div class="row">
        <button class="btn small primary" :disabled="busy" @click="zurueck(p)">↩ Wiederherstellen</button>
        <button class="btn small danger" :disabled="busy" @click="weg(p)">Endgültig löschen</button>
      </div>
    </section>
  </div>
</template>
