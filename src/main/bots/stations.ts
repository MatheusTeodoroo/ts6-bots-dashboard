import type { Station } from '@shared/radio'

/** Transforma o que foi digitado (link ou nome) numa emissora: primeiro a lista salva, depois o diretório aberto radio-browser.info. */
export async function findStation(input: string, saved: Station[]): Promise<Station> {
  const q = input.trim()
  if (!q) throw new Error('Informe o nome da rádio ou o link do stream')
  if (/^https?:\/\//i.test(q)) {
    return saved.find((s) => s.url === q) ?? { name: new URL(q).host, url: q }
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(q)) throw new Error('Só links http(s) são aceitos')

  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const wanted = plain(q)
  const mine = saved.find((s) => plain(s.name) === wanted) ?? (wanted.length >= 4 ? saved.find((s) => plain(s.name).startsWith(wanted)) : undefined)
  if (mine) return mine

  // Primeiro as brasileiras; se não houver, o mundo todo.
  for (const country of ['BR', '']) {
    const params = new URLSearchParams({ name: q, hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: '1' })
    if (country) params.set('countrycode', country)
    let res: Response
    try {
      res = await fetch(`https://de1.api.radio-browser.info/json/stations/search?${params}`, {
        headers: { 'User-Agent': 'ts6-bots-dashboard' }, signal: AbortSignal.timeout(10_000)
      })
    } catch { throw new Error('Não consegui consultar a lista de rádios. Cole o link do stream.') }
    if (!res.ok) throw new Error('A lista de rádios está fora do ar. Cole o link do stream.')
    const [first] = (await res.json()) as Array<{ name: string; url_resolved: string }>
    if (first && /^https?:\/\//i.test(first.url_resolved)) return { name: first.name.trim(), url: first.url_resolved }
  }
  throw new Error(`Nenhuma rádio encontrada para "${q}"`)
}
