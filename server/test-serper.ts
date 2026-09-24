import { findWebsiteFromSearch } from './src/services/leadScrape.service';

async function run() {
  const key = process.env.SERPER_API_KEY;
  const name = "Salaryse Technologies";
  const regNo = "INA000023047";
  const query = `"${name}" "${regNo}"`;
  
  const resp = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': key as string, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, num: 10 }),
  });
  
  const data = await resp.json();
  console.log(JSON.stringify(data.organic || data, null, 2));
}

run().catch(console.error);
