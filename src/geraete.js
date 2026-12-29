// Kennung dieses Geräts und Stand der anderen Geräte (stehen im Blatt "Meta" der Google-Tabelle).
export function geraetId() {
  let id = localStorage.getItem('geraet.id')
  if (!id) {
    id = Math.random().toString(36).slice(2, 10)
    localStorage.setItem('geraet.id', id)
  }
  return id
}

function vorgabe() {
  const u = navigator.userAgent
  if (/iPhone/.test(u)) return 'iPhone'
  if (/iPad/.test(u)) return 'iPad'
  if (/Android/.test(u)) return /Mobile/.test(u) ? 'Handy (Android)' : 'Tablet (Android)'
  if (/Windows/.test(u)) return 'PC (Windows)'
  if (/Mac/.test(u)) return 'Mac'
  return 'PC'
}
export const geraetName = () => localStorage.getItem('geraet.name') || vorgabe()
export const setGeraetName = (n) => localStorage.setItem('geraet.name', n.trim())

// Kurze Kennung für den Inhalt der Cloud. Zwei Geräte mit gleicher Kennung haben denselben Stand abgeglichen.
export function standKennung(burgen, dateien, meta) {
  const text = [
    ...burgen.map((b) => `${b.id}@${b.geloescht || b.geaendert}`).sort(),
    ...dateien.map((d) => `${d.id}@${d.geaendert}`).sort(),
    meta.katalogGeaendert || '',
    meta.kompaktGeaendert || '',
    ...(meta.felderConfig ? [meta.felderConfig] : []),
  ].join('|')
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0
  return `${burgen.length}-${h.toString(36)}`
}

export function geraeteAusMeta(meta) {
  const ich = geraetId()
  return Object.entries(meta)
    .filter(([k]) => k.startsWith('geraet.'))
    .map(([k, v]) => {
      try {
        const id = k.slice(7)
        return { ...JSON.parse(v), id, ich: id === ich }
      } catch {
        return null
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.ich - a.ich || (b.zeit || '').localeCompare(a.zeit || ''))
}
