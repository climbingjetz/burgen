<script setup>
// Klappbarer Bereich im Formular. Der Inhalt bleibt auch zugeklappt bestehen (laufende Aufnahmen, Suchen).
import { computed } from 'vue'
import { istOffen, abschnittSetzen } from '../composables/abschnitte.js'

const props = defineProps({
  titel: { type: String, required: true },
  info: { type: String, default: '' }, // Kurzinfo, zugeklappt sichtbar
  hinweis: { type: String, default: '' }, // auffällige Marke, z. B. "Wikipedia-Vorschlag"
})
const offen = computed(() => istOffen(props.titel))
</script>

<template>
  <section class="card abschnitt" :class="{ zu: !offen }">
    <h2>
      <button type="button" class="abschnitt-kopf" :aria-expanded="offen" @click="abschnittSetzen(titel, !offen)">
        <span class="pfeil">▸</span>
        <span class="abschnitt-titel">{{ titel }}</span>
        <span v-if="hinweis" class="abschnitt-hinweis">{{ hinweis }}</span>
        <span v-if="!offen && info" class="abschnitt-info">{{ info }}</span>
      </button>
    </h2>
    <div v-show="offen" class="abschnitt-inhalt"><slot :offen="offen" /></div>
  </section>
</template>
