# Arma el instalador de Windows sin GitHub Actions y sin depender de la máquina:
#
#   docker build --target instalador --output release .
#
# Hace falta porque un Windows con Control inteligente de aplicaciones bloquea los
# .exe sin firma que electron-builder ejecuta mientras arma el instalador.
FROM electronuserland/builder:22-wine AS armar
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig*.json *.config.ts .env.example ./
COPY build build
COPY src src
COPY electron electron
COPY ui ui
# serialport ya trae su binario de Windows: desde Linux no se puede recompilar.
RUN npm run electron:build \
 && npx electron-builder --win --x64 -c electron-builder.config.ts --publish never -c.npmRebuild=false

FROM scratch AS instalador
COPY --from=armar /app/release/mando-print-agent-windows-x64-setup.exe /
COPY --from=armar /app/release/mando-print-agent-windows-x64-setup.exe.blockmap /
COPY --from=armar /app/release/latest.yml /

# La app empaquetada y las dos actualizaciones, con instaladores de verdad sobre Wine:
#
#   docker build --target prueba -t mando-print-agent-prueba . && docker run --rm --init --shm-size=1g mando-print-agent-prueba
#
# Wine no es Windows: no prueba impresoras instaladas ni la firma.
FROM armar AS prueba
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends xvfb && rm -rf /var/lib/apt/lists/*
# Se compila de nuevo: el agente lleva su versión adentro y Mando la recibe al conectar.
RUN cp package.json package-lock.json /tmp/ \
 && npm version 99.0.0 --no-git-tag-version \
 && npm run electron:build \
 && npx electron-builder --win --x64 -c electron-builder.config.ts --publish never -c.npmRebuild=false \
      -c.directories.output=release-siguiente \
 && rm -rf release-siguiente/win-unpacked && mv /tmp/package.json /tmp/package-lock.json .
ADD https://github.com/Davs07/mando-print-agent/releases/latest/download/mando-print-agent-windows-x64-setup.exe /app/publicada/
COPY tests tests
COPY scripts scripts
ENV CI=1 USER=root WINEPREFIX=/root/.wine WINEDEBUG=-all
CMD ["bash", "scripts/probar-en-docker.sh"]
