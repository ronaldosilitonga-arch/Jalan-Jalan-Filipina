const fs = require('fs');
const path = require('path');

const CHANNEL_HANDLE = '@jalanjalanfilipina';
// Optional: paste your "UC..." Channel ID here if you want to skip handle lookup
const FALLBACK_CHANNEL_ID = '';
const OUTPUT_FILE = path.join(__dirname, '..', 'videos.json');

function decodeXml(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function detectDestination(text) {
  const t = text.toLowerCase();
  if (t.includes('clark') || t.includes('pampanga') || t.includes('angeles')) return 'clark';
  if (t.includes('baguio')) return 'baguio';
  if (t.includes('manila') || t.includes('makati') || t.includes('bgc') || t.includes('intramuros')) return 'manila';
  if (t.includes('tagaytay') || t.includes('taal')) return 'tagaytay';
  if (t.includes('zambales') || t.includes('subic')) return 'zambales';
  if (t.includes('la union') || t.includes('elyu')) return 'la-union';
  return 'philippines';
}

function detectFormat(text) {
  return /#shorts?\b/i.test(text) ? 'shorts' : 'video';
}

async function resolveChannelId() {
  if (FALLBACK_CHANNEL_ID) return FALLBACK_CHANNEL_ID;

  const res = await fetch(`https://www.youtube.com/${CHANNEL_HANDLE}`, {
    headers: { 'User-Agent': 'Mozilla/5.0' }
  });
  const html = await res.text();
  const match =
    html.match(/"externalId":"(UC[\w-]+)"/) ||
    html.match(/youtube\.com\/channel\/(UC[\w-]+)/);

  if (!match) {
    throw new Error(`Could not resolve Channel ID for ${CHANNEL_HANDLE}. Set FALLBACK_CHANNEL_ID in scripts/sync.js.`);
  }
  return match[1];
}

async function fetchRssVideos(channelId) {
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
  const res = await fetch(feedUrl);
  if (!res.ok) throw new Error(`Failed to fetch RSS feed: ${res.status}`);

  const xml = await res.text();
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];

  return entries.map((entry) => {
    const id = (entry.match(/<yt:videoId>(.*?)<\/yt:videoId>/) || [])[1] || '';
    const rawTitle = (entry.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '';
    const published = (entry.match(/<published>(.*?)<\/published>/) || [])[1] || '';
    const rawDesc = (entry.match(/<media:description>([\s\S]*?)<\/media:description>/) || [])[1] || '';

    const title = decodeXml(rawTitle);
    const description = decodeXml(rawDesc);
    const combinedText = `${title} ${description}`;

    return {
      id,
      title: {
        id: title,
        en: title
      },
      destination: detectDestination(combinedText),
      format: detectFormat(combinedText),
      duration: '',
      publishedAt: published.slice(0, 10),
      description: description.slice(0, 280)
    };
  }).filter((v) => v.id);
}

async function main() {
  let existing = [];
  if (fs.existsSync(OUTPUT_FILE)) {
    try {
      existing = JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf8'));
    } catch {
      existing = [];
    }
  }

  const existingMap = new Map(existing.map((item) => [item.id, item]));
  const channelId = await resolveChannelId();
  const latestVideos = await fetchRssVideos(channelId);

  for (const video of latestVideos) {
    if (existingMap.has(video.id)) {
      // Keep your manual edits (custom English title, destination, notes) intact
      const saved = existingMap.get(video.id);
      existingMap.set(video.id, {
        ...video,
        ...saved,
        title: {
          id: saved.title?.id || video.title.id,
          en: saved.title?.en || video.title.en
        }
      });
    } else {
      existingMap.set(video.id, video);
    }
  }

  const merged = Array.from(existingMap.values()).sort((a, b) =>
    (b.publishedAt || '').localeCompare(a.publishedAt || '')
  );

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(merged, null, 2) + '\n', 'utf8');
  console.log(`Synced ${merged.length} videos to videos.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
