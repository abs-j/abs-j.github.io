import http from 'node:http';

const node = (id, title, amount, city) => ({
  id: String(id), marketplace_listing_title: title,
  listing_price: { amount: String(amount), currency: 'USD' },
  location: { reverse_geocode: { city, state: 'TX' } },
  primary_listing_photo: { image: { uri: `http://img.test/${id}.jpg` } },
  marketplace_listing_seller: { name: `Seller ${id}` }, creation_time: 1762000000,
});
const ITEMS = [[111, 'Digital Bathroom Scale', 25, 'Austin'], [222, 'Etekcity Body Weight Scale', 12, 'Round Rock'], [333, 'Smart Scale Bluetooth', 40, 'Cedar Park']];

/** mode: 'graphql' | 'changed' (graphql shape renamed, DOM still fine) */
export function startFixture(mode = 'graphql') {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/api/graphql/') {
      const body = mode === 'graphql'
        ? { data: { marketplace_search: { feed_units: { edges: ITEMS.map((i) => ({ node: { listing: node(...i) } })) } } } }
        : { data: { feed: [{ headline: 'renamed', cost: 1 }] } };
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify(body));
    }
    if (u.pathname.startsWith('/marketplace/') && u.pathname.endsWith('/search')) {
      res.setHeader('content-type', 'text/html');
      return res.end(`<html><body><h1>Results</h1>${ITEMS.map(([id, t, p, c]) =>
        `<a href="/marketplace/item/${id}/"><img src="http://img.test/${id}.jpg"><div>$${p}</div><div>${t}</div><div>${c}, TX</div></a>`).join('')}
        <script>fetch('/api/graphql/',{method:'POST'})</script></body></html>`);
    }
    if (u.pathname === '/s') {
      res.setHeader('content-type', 'text/html');
      return res.end(`<html><body>
        <div data-component-type="s-search-result" data-asin="B0ABCDEF12"><h2><a href="/dp/B0ABCDEF12">Amazon Basics Digital Scale</a></h2>
          <span class="a-price"><span class="a-offscreen">$14.99</span></span><span class="a-price a-text-price"><span class="a-offscreen">$39.99</span></span><img class="s-image" src="http://img.test/a.jpg"></div>
        <div data-component-type="s-search-result" data-asin=""><h2>ad</h2></div></body></html>`);
    }
    res.statusCode = 404;
    res.end('nope');
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({
    srv, base: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((r) => srv.close(r)),
  })));
}
