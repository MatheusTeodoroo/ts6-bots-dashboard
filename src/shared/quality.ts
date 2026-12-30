/** Qualidade das transmissões de tela. */
export type Quality = 'normal' | 'high' | 'max' | 'original'

export interface QualityProfile {
  width: number
  height: number
  /** Quadros por segundo do vídeo enviado. */
  fps: number
  /** Teto e ponto de partida do codificador, em bits por segundo (por espectador). */
  bitrate: number
  startBitrate: number
  /** Captura de sites: cada quadro é copiado pelo processo principal, por isso o limite é menor que o do vídeo. */
  siteFps: number
}

export const QUALITY: Record<Quality, QualityProfile> = {
  normal: { width: 1280, height: 720, fps: 30, siteFps: 15, bitrate: 3_000_000, startBitrate: 1_500_000 },
  high: { width: 1920, height: 1080, fps: 30, siteFps: 20, bitrate: 6_000_000, startBitrate: 3_000_000 },
  max: { width: 1920, height: 1080, fps: 60, siteFps: 30, bitrate: 10_000_000, startBitrate: 4_000_000 },
  // Segue o vídeo (resolução e quadros); os números são só o teto.
  original: { width: 2560, height: 1440, fps: 60, siteFps: 30, bitrate: 16_000_000, startBitrate: 6_000_000 }
}

export const QUALITY_LABEL: Record<Quality, string> = {
  normal: 'Normal · 720p, ~3 Mbps',
  high: 'Alta · 1080p, ~6 Mbps',
  max: 'Máxima · 1080p 60 fps, ~10 Mbps',
  original: 'Original do vídeo · até 1440p 60 fps, ~16 Mbps'
}
