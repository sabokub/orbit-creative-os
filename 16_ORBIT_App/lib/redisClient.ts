import "server-only";
import { Redis } from "@upstash/redis";

/**
 * One Redis configuration for all ORBIT server modules.
 * Vercel Marketplace generates resource-prefixed environment variables.
 * Prefer the current named connection; preserve legacy fallbacks without
 * assuming that two resources contain the same keys.
 */
export function resolveRedisConfig(): { url: string; token: string } | null {
  const candidates = [
    {
      url: process.env.UPSTASH_KV_AUREOLIN_KITE_KV_REST_API_URL,
      token: process.env.UPSTASH_KV_AUREOLIN_KITE_KV_REST_API_TOKEN,
    },
    {
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    },
    {
      url: process.env.KV_REST_API_URL,
      token: process.env.KV_REST_API_TOKEN,
    },
  ];
  for (const candidate of candidates) {
    if (candidate.url?.startsWith("https://") && candidate.token) {
      return { url: candidate.url, token: candidate.token };
    }
  }
  return null;
}

export function isRedisConfigured(): boolean {
  return resolveRedisConfig() !== null;
}

export function getRedisClient(): Redis {
  const config = resolveRedisConfig();
  if (!config) {
    throw new Error("Aucune configuration Redis REST valide disponible pour ORBIT.");
  }
  return new Redis(config);
}
