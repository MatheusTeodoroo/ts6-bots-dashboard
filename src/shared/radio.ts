/** Uma emissora: nome e o link direto do stream. */
export interface Station { name: string; url: string }

/** Música que a rádio diz estar tocando. */
export interface SongInfo { title: string; artist: string; album?: string; year?: number; cover?: string }

/** Lista inicial; o usuário edita pelo painel (fica nas configurações do app). */
export const DEFAULT_STATIONS: Station[] = [{ name: 'Antena 1', url: 'https://www.antena1.com.br/stream/stream/1' }]

/** De quantos em quantos segundos o apelido troca. Abaixo de 10 s o servidor pode tratar como flood. */
export const NICK_SECONDS = { min: 10, max: 600, fallback: 30 }
export const nickSeconds = (v?: number): number => Math.min(NICK_SECONDS.max, Math.max(NICK_SECONDS.min, Math.round(v || NICK_SECONDS.fallback)))

/** Apelido com a música: "{nome}: {música} - {artista}", cortado no limite de 30 caracteres do TeamSpeak. */
export function songNick(botName: string, song: SongInfo): string {
  return `${botName}: ${[song.title, song.artist].filter(Boolean).join(' - ')}`.slice(0, 30).trim()
}

/** Apelido do bot no servidor: "{nome} - {rádio}", dentro do limite de 30 caracteres do TeamSpeak. */
export function radioNick(botName: string, station?: Station): string {
  return (station ? `${botName} - ${station.name}` : botName).slice(0, 30).trim()
}
