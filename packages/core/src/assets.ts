/** Registry entry of every model, texture and sound: one JSON file per asset in assets/registry, binaries stay outside the repository. */
import { z } from 'zod';

/** low = cheap phone, mid = good phone, high = computer. */
export const TIERS = ['low', 'mid', 'high'] as const;
export type Tier = (typeof TIERS)[number];

const file = z.object({
  path: z.string().regex(/^[a-z0-9][a-z0-9/_.-]*$/, 'relative path, lower case'),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  triangles: z.number().int().nonnegative().optional(),
});
export const assetEntry = z.object({
  code: z.string().regex(/^[a-z][a-z0-9-]{2,60}$/),
  kind: z.enum([
    'vehicle',
    'landmark',
    'building',
    'prop',
    'plant',
    'person',
    'animal',
    'material',
    'sound',
    'music',
    'voice',
    'ui',
  ]),
  name: z.object({ uz: z.string(), ru: z.string().optional(), en: z.string().optional() }),
  /** Levels of detail from near to far, for every quality tier. */
  files: z.object({ low: z.array(file).min(1), mid: z.array(file).min(1), high: z.array(file).min(1) }),
  /** Length, width, height in metres. */
  size: z.tuple([z.number(), z.number(), z.number()]).optional(),
  /** Landmarks: where it stands and which OSM buildings it replaces. */
  place: z
    .object({ lon: z.number(), lat: z.number(), yaw: z.number(), replaces: z.array(z.string()).default([]) })
    .optional(),
  source: z
    .array(z.object({ title: z.string(), author: z.string(), url: z.url().optional(), date: z.iso.date() }))
    .min(1),
});
export type AssetEntry = z.infer<typeof assetEntry>;
