import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { json } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';

function members(pages) {
  const people = new Map();
  for (const page of pages) {
    for (const user of page) {
      if (user.type !== 'User') continue;
      const { id, login, contributions } = user;
      assert(Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(contributions));
      assert.match(login, /^[a-zA-Z0-9-]+$/, 'Invalid login');
      people.set(id, { id, login, contributions });
    }
  }
  assert(people.size, 'No contributors found. Keeping the published gallery.');
  return [...people.values()].toSorted((a, b) => b.contributions - a.contributions || a.id - b.id);
}

function layout(count) {
  const [size, gap] = count > 150 ? [24, 2] : count > 50 ? [48, 3] : [64, 5];
  const step = size + gap;
  const columns = Math.min(count, Math.floor((830 - gap) / step));
  const width = columns * step + gap;
  const height = Math.ceil(count / columns) * step + gap;
  return { size, gap, step, columns, width, height };
}

function avatarUrl(id, pixels) {
  return `https://avatars.githubusercontent.com/u/${id}?s=${pixels}`;
}

async function avatar(user, pixels, request) {
  const response = await request(avatarUrl(user.id, pixels), {
    signal: AbortSignal.timeout(15_000),
    redirect: 'error',
  });
  assert(response.ok, `Avatar for ${user.login} returned ${response.status}`);
  const mime = response.headers.get('content-type')?.split(';')[0];
  assert(
    ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mime),
    'Invalid avatar type',
  );
  const bytes = Buffer.from(await response.arrayBuffer());
  assert(bytes.length > 0 && bytes.length < 1_000_000, 'Invalid avatar size');
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

export async function gallery(pages, request = fetch) {
  const users = members(pages);
  const { size, gap, step, columns, width, height } = layout(users.length);
  const r = size / 2;
  const clip = `<defs><clipPath id="circle"><circle cx="${r}" cy="${r}" r="${r}"/></clipPath></defs>`;
  const images = [];
  for (let i = 0; i < users.length; i += 6) {
    const batch = users.slice(i, i + 6);
    images.push(...(await Promise.all(batch.map((user) => avatar(user, size * 2, request)))));
  }
  const portraits = users.map(({ login }, i) => {
    const x = gap + (i % columns) * step;
    const y = gap + Math.floor(i / columns) * step;
    const portrait = `<title>@${login}</title><image width="${size}" height="${size}" clip-path="url(#circle)" href="${images[i]}"/>`;
    return `  <g transform="translate(${x} ${y})">${portrait}</g>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <title>Tailfin contributors</title>
  ${clip}
${portraits.join('\n')}
</svg>
`;
  return { svg, count: users.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { svg, count } = await gallery(await json(process.stdin));
  const dir = process.argv[2] ?? 'exports/contributors';
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'contributors.svg'), svg);
  console.log(`Rendered ${count} contributors in ${dir}`);
}
