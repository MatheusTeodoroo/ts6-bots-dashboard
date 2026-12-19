@echo off
rem Instala as duas ferramentas externas que os bots usam: yt-dlp (links do YouTube) e ffmpeg (audio/video).
echo Instalando yt-dlp e ffmpeg com o winget...
winget install --id yt-dlp.yt-dlp -e --accept-source-agreements --accept-package-agreements
winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
echo.
echo Pronto. Feche e abra o TS6 Bots Dashboard de novo para ele enxergar as ferramentas.
pause
