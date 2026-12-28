<script setup>
// Immer sichtbarer Kurzstatus in der Kopfzeile, führt zur Status-Übersicht.
import { computed, ref, onBeforeUnmount } from 'vue'
import { syncState } from '../sync.js'
import { vorZeit } from '../utils/format.js'

const jetzt = ref(Date.now())
const timer = setInterval(() => (jetzt.value = Date.now()), 30000)
onBeforeUnmount(() => clearInterval(timer))

const s = computed(() => {
  if (!syncState.verbunden) return { cls: 'lokal', text: '📴 nur lokal', titel: 'Nicht mit Google Drive verbunden' }
  if (syncState.laeuft) return { cls: '', text: '🔄 läuft', titel: 'Abgleich läuft' }
  if (syncState.offen) return { cls: 'offen', text: `⏳ ${syncState.offen} offen`, titel: `${syncState.offen} Änderung(en) noch nicht in der Cloud` }
  if (!syncState.letzter) return { cls: 'offen', text: '☁ Status', titel: 'Noch kein Abgleich' }
  return { cls: '', text: `☁ ${vorZeit(syncState.letzter, Math.max(jetzt.value, Date.now()))}`, titel: 'Letzter Abgleich mit der Cloud' }
})
</script>

<template>
  <router-link to="/status" class="status-knopf" :class="s.cls" :title="`${s.titel} – Status-Übersicht öffnen`">{{ s.text }}</router-link>
</template>
