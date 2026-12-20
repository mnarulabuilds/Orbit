FROM node:24-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    xvfb xauth x11vnc novnc websockify openbox dbus-x11 fonts-dejavu-core libgtk-3-0t64 libnss3 libasound2t64 libgbm1 libxss1 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts --no-audit && npx --no-install install-electron
COPY . .
RUN npm run build && chown root:root node_modules/electron/dist/chrome-sandbox && chmod 4755 node_modules/electron/dist/chrome-sandbox
COPY desktop.sh .
USER 1000
EXPOSE 6080
CMD ["xvfb-run", "-a", "-s", "-screen 0 1440x900x24 -nolisten tcp", "sh", "desktop.sh"]
