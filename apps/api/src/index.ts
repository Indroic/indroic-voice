import { createApiServer, loadConfigFromEnv } from "./server.js";

const config = loadConfigFromEnv();

if (!config.apiToken) {
  console.warn(
    "[indroic-voice-api] ADVERTENCIA: INDROIC_API_TOKEN está vacío. Las rutas protegidas devolverán 401 hasta configurarlo."
  );
}

const server = createApiServer(config);
server.listen(config.port, config.host, () => {
  console.log(
    `[indroic-voice-api] Escuchando en http://${config.host}:${config.port} (modo=${config.hermes.mode})`
  );
});
