<script setup>
// Immer sichtbarer Kurzstatus in der Kopfzeile, führt zur Status-Übersicht.
import { computed, ref, onBeforeUnmount } from 'vue'
import { syncState, aktualitaet } from '../sync.js'
import { kurzZeit } from '../utils/format.js'

const jetzt = ref(Date.now())
const timer = setInterval(() => (jetzt.value = Date.now()), 30000)
onBeforeUnmount(() => clearInterval(timer))

const s = computed(() => {
  if (!syncState.verbunden) return { cls: 'lokal', text: '📴 nur lokal', titel: 'Nicht mit Google Drive verbunden' }
  if (syncState.laeuft) return { cls: '', text: '🔄 läuft', titel: 'Abgleich läuft' }
  if (syncState.offen) return { cls: 'offen', text: `⏳ ${syncState.offen} nicht in Cloud`, titel: `${syncState.offen} Änderung(en) noch nicht in der Cloud` }
  if (aktualitaet(Math.max(jetzt.value, Date.now())) === 'aktuell') return { cls: 'gut', text: '✓ aktuell', titel: 'Abgeglichen mit der Cloud' }
  return { cls: 'offen', text: syncState.letzter ? `⚠ Stand ${kurzZeit(syncState.letzter)}` : '⚠ nie abgeglichen', titel: 'Vielleicht gibt es Neueres von einem anderen Gerät' }
})
</script>

<template>
  <router-link to="/status" class="status-knopf" :class="s.cls" :title="`${s.titel} – Status-Übersicht öffnen`">{{ s.text }}</router-link>
</template>
