ARG BUILD_ARCH=amd64
FROM ghcr.io/home-assistant/${BUILD_ARCH}-base:latest

RUN apk add --no-cache nodejs npm tzdata

WORKDIR /app
COPY package.json /app/
# --ignore-scripts: de seriele-poortmodule van resol-vbus is niet nodig (we gebruiken TCP)
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund

COPY bridge.js run.sh /app/
RUN chmod a+x /app/run.sh

CMD [ "/app/run.sh" ]
