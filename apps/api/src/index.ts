import { buildApp } from "./app.js";

async function main() {
  const { app, config, services, dbHandle } = await buildApp();

  // Lightweight background job poll every 5s
  const timer = setInterval(() => {
    void services.ingestion.runPendingJobsOnce(25).catch((err) => {
      console.error("Background job runner error:", err);
    });
  }, 5000);

  const shutdown = async () => {
    clearInterval(timer);
    await app.close();
    dbHandle.close();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await app.listen({ port: config.port, host: config.host });
  console.log(`Donsa API listening on http://${config.host}:${config.port}`);
}

main().catch((err) => {
  console.error("Failed to start Donsa API:", err);
  process.exit(1);
});
