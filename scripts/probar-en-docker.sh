#!/bin/bash
# Lo corre la etapa `prueba` del Dockerfile. Sale con error si falla cualquiera.
#   probar-en-docker.sh [app|actualizacion]   (sin nada, las dos)
Xvfb :99 -screen 0 1280x900x24 &>/dev/null &
export DISPLAY=:99
wineboot -i &>/dev/null
# El PowerShell de Wine no hace nada y devuelve siempre 0. El instalador le pregunta
# si la app está abierta, entiende que sí y se rinde. Sin él, usa `tasklist`.
wineserver -k
rm -f "$WINEPREFIX"/drive_c/windows/{system32,syswow64}/WindowsPowerShell/v1.0/powershell.exe

SETUP=mando-print-agent-windows-x64-setup.exe
fallos=0
if [ "$1" != actualizacion ]; then
  echo '── La app empaquetada'
  timeout 150 node tests/e2e/app.mjs "release/win-unpacked/Mando Print Agent.exe" || fallos=1
  wineserver -k
fi
if [ "$1" != app ]; then
  echo '── Las actualizaciones'
  timeout 400 node tests/e2e/actualizacion.mjs publicada/$SETUP release/$SETUP release-siguiente || fallos=1
fi
exit $fallos
