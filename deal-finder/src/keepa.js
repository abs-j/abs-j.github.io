/** Amazon price-tracker data (Keepa). Optional: needs KEEPA_API_KEY. avg90 is in cents, -1 = no data. */
export async function keepaTypical(asin, key) {
  if (!key) return null;
  try {
    const res = await fetch(`https://api.keepa.com/product?key=${key}&domain=1&asin=${asin}&stats=90`);
    if (!res.ok) return null;
    const avg = (await res.json()).products?.[0]?.stats?.avg90;
    const cents = [avg?.[1], avg?.[0]].find((v) => v > 0); // new 3rd-party, then Amazon
    return cents ? cents / 100 : null;
  } catch {
    return null;
  }
}
