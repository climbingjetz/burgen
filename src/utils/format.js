// kleine Anzeige-Helfer
export function mb(bytes) {
  if (!bytes) return '0 MB'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`
}

// Eingetippte Adresse → öffnbarer Link ("www.burg.de" bekommt https://, andere Protokolle werden nicht geöffnet)
export function linkZiel(v) {
  const s = String(v || '').trim()
  if (!s || /\s/.test(s)) return ''
  if (/^https?:\/\//i.test(s)) return s
  return /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s) ? '' : 'https://' + s.replace(/^\/+/, '')
}

export function vorZeit(iso, jetzt = Date.now()) {
  if (!iso) return 'noch nie'
  const min = Math.floor((jetzt - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'gerade eben'
  if (min < 60) return `vor ${min} Min.`
  if (min < 48 * 60) return `vor ${Math.floor(min / 60)} Std.`
  return `vor ${Math.floor(min / 1440)} Tagen`
}

// heute: "14:05", sonst "24.12."
export function kurzZeit(iso) {
  const d = new Date(iso)
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
}
