import pino from 'pino';

export interface LoggerOptions {
  level: string;
  pretty?: boolean;
}

export function createLogger({ level, pretty = false }: LoggerOptions) {
  return pino({
    level,
    base: { service: 'ai-knowledge-inbox' },
    timestamp: pino.stdTimeFunctions.isoTime,
    transport: pretty
      ? {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname,service',
          },
        }
      : undefined,
  });
}

export type Logger = ReturnType<typeof createLogger>;
