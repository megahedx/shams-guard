FROM docker.io/nodered/node-red:4.1
RUN npm install --no-audit --no-fund node-red-contrib-coap@0.9.0
COPY flows.json launch.js settings.js /app/
ENTRYPOINT ["sh","-ec","node /app/launch.js && exec node node_modules/node-red/red.js --userDir /tmp/shams --settings /app/settings.js"]
