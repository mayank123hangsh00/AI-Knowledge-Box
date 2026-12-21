import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/connection.js';
import { KnowledgeRepository } from './db/repository.js';
import { createLogger } from './lib/logger.js';
import { createProviders } from './providers/index.js';

const config = loadConfig();
const logger = createLogger({
  level: config.LOG_LEVEL,
  pretty: config.LOG_PRETTY ?? config.NODE_ENV === 'development',
});

const db = openDatabase(config.resolvedDatabasePath);
const repository = new KnowledgeRepository(db);
const { embeddingProvider, llmProvider, llmConfigured, embeddingConfigured } = createProviders(config);
const aiConfigured = llmConfigured && embeddingConfigured;

if (!llmConfigured) {
  logger.warn(`${config.ai.llmMissingEnvVar} is not set; chat generation requires a key.`);
}
if (!embeddingConfigured) {
  logger.warn(
    `${config.ai.embeddingMissingEnvVar} is not set; Groq has no embeddings endpoint, so /ingest and /query require an embedding key.`,
  );
}

const app = createApp({
  config,
  logger,
  repository,
  embeddingProvider,
  llmProvider,
  aiConfigured,
  llmConfigured,
  embeddingConfigured,
});

const server = app.listen(config.PORT, () => {
  logger.info(
    {
      port: config.PORT,
      databasePath: config.resolvedDatabasePath,
      llmProvider: config.ai.llmProvider,
      embeddingProvider: config.ai.embeddingProvider,
      embeddingModel: embeddingProvider.model,
      llmModel: llmProvider.model,
      llmConfigured,
      embeddingConfigured,
      aiConfigured,
    },
    'server listening',
  );
});

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down server');

  server.close(() => {
    try {
      db.close();
    } catch (err) {
      logger.error({ err }, 'failed to close database cleanly');
    }
    process.exit(0);
  });

  setTimeout(() => {
    logger.warn('forced shutdown after timeout');
    process.exit(1);
  }, 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
