FROM caddy:2-alpine

ARG PUBLIC_DOMAIN
ARG PORTAL_SIGNUP_URL=
WORKDIR /srv
COPY index.html landing.html landing.css landing.js gate.js i18n.js app.js config.js live.js notifications.js styles.css sw.js manifest.webmanifest termos-de-risco.html campeonato.html inscricao.html marca-tokai-invest.jpeg ./
COPY brand ./brand
COPY icons ./icons
COPY deploy/web/Caddyfile /etc/caddy/Caddyfile
RUN printf "window.TOKAI_API_URL = 'https://%s/api';\nwindow.TOKAI_PORTAL_SIGNUP_URL = '%s';\n" "$PUBLIC_DOMAIN" "$PORTAL_SIGNUP_URL" > /srv/config.js
