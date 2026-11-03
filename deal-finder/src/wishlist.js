import fs from 'node:fs/promises';
import { z } from 'zod';

export const WishItem = z.object({
  name: z.string().min(1),
  maxPrice: z.number().positive().optional(),
  // Search terms. If omitted, the name is searched. Several keywords = several searches.
  keywords: z.array(z.string()).default([]),
  exclude: z.array(z.string()).default([]),
  sources: z.array(z.enum(['amazon', 'marketplace'])).default(['amazon', 'marketplace']),
  locationSlug: z.string().optional(), // Marketplace city slug, e.g. "austin"
  maxDistanceKm: z.number().positive().default(50),
});
export const Wishlist = z.object({ items: z.array(WishItem).min(1), top: z.number().int().positive().default(5) });

export async function loadWishlist(file) {
  return Wishlist.parse(JSON.parse(await fs.readFile(file, 'utf8')));
}
