// // TEMPORARY LOCAL VERSION - NO DATABASE NEEDED
// const express = require('express');
// const { nanoid } = require('nanoid');
// const escapeHtml = require('escape-html');
// const bodyParser = require('body-parser');

// // In-memory storage (only for local testing - resets when server restarts)
// const pastes = new Map(); // id -> { content, expires_at, max_views, views }

// const app = express();
// app.use(bodyParser.json());
// app.set('view engine', 'ejs');
// app.use(express.static('public'));

// // Health check
// app.get('/api/healthz', (req, res) => {
//   res.status(200).json({ ok: true });
// });

// // Create paste
// app.post('/api/pastes', (req, res) => {
//   const { content, ttl_seconds, max_views } = req.body;

//   if (!content || typeof content !== 'string' || content.trim() === '') {
//     return res.status(400).json({ error: 'Content is required and must be a non-empty string' });
//   }
//   if (ttl_seconds && (!Number.isInteger(ttl_seconds) || ttl_seconds < 1)) {
//     return res.status(400).json({ error: 'ttl_seconds must be an integer >= 1' });
//   }
//   if (max_views && (!Number.isInteger(max_views) || max_views < 1)) {
//     return res.status(400).json({ error: 'max_views must be an integer >= 1' });
//   }

//   const id = nanoid(8);
//   const expiresAt = ttl_seconds ? Date.now() + ttl_seconds * 1000 : null;

//   pastes.set(id, {
//     content,
//     expires_at: expiresAt,
//     max_views: max_views || null,
//     views: 0
//   });

//   const url = `http://localhost:3000/p/${id}`;
//   res.status(201).json({ id, url });
// });

// // Helper: get current time (supports test mode)
// function getCurrentTime(req) {
//   if (process.env.TEST_MODE === '1') {
//     const testNow = req.headers['x-test-now-ms'];
//     return testNow ? Number(testNow) : Date.now();
//   }
//   return Date.now();
// }

// // API: Get paste
// app.get('/api/pastes/:id', (req, res) => {
//   const paste = pastes.get(req.params.id);
//   if (!paste) return res.status(404).json({ error: 'Paste not found' });

//   const now = getCurrentTime(req);
//   if (paste.expires_at && now > paste.expires_at) {
//     pastes.delete(req.params.id);
//     return res.status(404).json({ error: 'Paste expired' });
//   }

//   if (paste.max_views) {
//     paste.views += 1;
//     if (paste.views > paste.max_views) {
//       pastes.delete(req.params.id);
//       return res.status(404).json({ error: 'View limit exceeded' });
//     }
//   }

//   res.json({
//     content: paste.content,
//     remaining_views: paste.max_views ? paste.max_views - paste.views : null,
//     expires_at: paste.expires_at ? new Date(paste.expires_at).toISOString() : null
//   });
// });

// // HTML: View paste
// app.get('/p/:id', (req, res) => {
//   const paste = pastes.get(req.params.id);
//   if (!paste) return res.status(404).send('<h1>404 - Paste not found or expired</h1>');

//   const now = getCurrentTime(req);
//   if (paste.expires_at && now > paste.expires_at) {
//     pastes.delete(req.params.id);
//     return res.status(404).send('<h1>404 - Paste expired</h1>');
//   }

//   if (paste.max_views) {
//     paste.views += 1;
//     if (paste.views > paste.max_views) {
//       pastes.delete(req.params.id);
//       return res.status(404).send('<h1>404 - View limit exceeded</h1>');
//     }
//   }

//   res.render('view', { content: escapeHtml(paste.content) });
// });

// // Home page
// app.get('/', (req, res) => {
//   res.render('create');
// });

// const port = 3000;
// app.listen(port, () => {
//   console.log(`Server running at http://localhost:${port}`);
//   console.log(`Open your browser and go to http://localhost:${port}`);
// });



require('dotenv').config();
const express = require('express');
const { kv } = require('@vercel/kv');
const { nanoid } = require('nanoid');
const escapeHtml = require('escape-html');
const bodyParser = require('body-parser');

const app = express();
app.use(bodyParser.json());
app.set('view engine', 'ejs');
app.use(express.static('public'));

// Health check - pings KV to confirm connection
app.get('/api/healthz', async (req, res) => {
  try {
    await kv.ping();
    res.status(200).json({ ok: true });
  } catch (error) {
    console.error('KV health check failed:', error);
    res.status(500).json({ ok: false });
  }
});

// Create paste
app.post('/api/pastes', async (req, res) => {
  const { content, ttl_seconds, max_views } = req.body;

  if (!content || typeof content !== 'string' || content.trim() === '') {
    return res.status(400).json({ error: 'Content is required and must be a non-empty string' });
  }
  if (ttl_seconds !== undefined && (!Number.isInteger(ttl_seconds) || ttl_seconds < 1)) {
    return res.status(400).json({ error: 'ttl_seconds must be an integer >= 1' });
  }
  if (max_views !== undefined && (!Number.isInteger(max_views) || max_views < 1)) {
    return res.status(400).json({ error: 'max_views must be an integer >= 1' });
  }

  const id = nanoid(10); // Slightly longer for better uniqueness
  const pasteKey = `paste:${id}`;
  const viewsKey = `views:${id}`;

  const expiresAt = ttl_seconds ? Date.now() + ttl_seconds * 1000 : null;

  // Store paste data
  await kv.hset(pasteKey, {
    content,
    expires_at: expiresAt,
    max_views: max_views || null,
  });

  // Set TTL if needed
  if (ttl_seconds) {
    await kv.expire(pasteKey, ttl_seconds);
    await kv.expire(viewsKey, ttl_seconds);
  }

  // Initialize view counter if max_views is set
  if (max_views) {
    await kv.set(viewsKey, 0);
  }

  // Build correct URL (works locally and on Vercel)
  const protocol = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers.host || 'localhost:3000';
  const url = `${protocol}://${host}/p/${id}`;

  res.status(201).json({ id, url });
});

// Helper: Get current time (supports test mode)
function getCurrentTime(req) {
  if (process.env.TEST_MODE === '1') {
    const header = req.headers['x-test-now-ms'];
    if (header) return Number(header);
  }
  return Date.now();
}

// Shared function to delete paste (cleanup)
async function deletePaste(id) {
  const pasteKey = `paste:${id}`;
  const viewsKey = `views:${id}`;
  await kv.del(pasteKey);
  await kv.del(viewsKey);
}

// API: Fetch paste
app.get('/api/pastes/:id', async (req, res) => {
  const { id } = req.params;
  const pasteKey = `paste:${id}`;
  const viewsKey = `views:${id}`;

  const now = getCurrentTime(req);
  const paste = await kv.hgetall(pasteKey);

  if (!paste || !paste.content) {
    return res.status(404).json({ error: 'Paste not found' });
  }

  const { content, expires_at, max_views } = paste;

  // Check expiry
  if (expires_at && now > Number(expires_at)) {
    await deletePaste(id);
    return res.status(404).json({ error: 'Paste expired' });
  }

  let currentViews = 0;
  let remainingViews = null;

  if (max_views) {
    currentViews = await kv.incr(viewsKey); // Atomic increment
    if (currentViews > Number(max_views)) {
      await deletePaste(id);
      return res.status(404).json({ error: 'View limit exceeded' });
    }
    remainingViews = Number(max_views) - currentViews;
  }

  res.json({
    content,
    remaining_views: remainingViews,
    expires_at: expires_at ? new Date(Number(expires_at)).toISOString() : null,
  });
});

// HTML: View paste
app.get('/p/:id', async (req, res) => {
  const { id } = req.params;
  const pasteKey = `paste:${id}`;
  const viewsKey = `views:${id}`;

  const now = getCurrentTime(req);
  const paste = await kv.hgetall(pasteKey);

  if (!paste || !paste.content) {
    return res.status(404).render('view', { content: null });
  }

  const { content, expires_at, max_views } = paste;

  if (expires_at && now > Number(expires_at)) {
    await deletePaste(id);
    return res.status(404).render('view', { content: null });
  }

  if (max_views) {
    const currentViews = await kv.incr(viewsKey);
    if (currentViews > Number(max_views)) {
      await deletePaste(id);
      return res.status(404).render('view', { content: null });
    }
  }

  res.render('view', { content: escapeHtml(content) });
});

// Home page
app.get('/', (req, res) => {
  res.render('create');
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Server running on port ${port}`);
  
  console.log(`Visit: http://localhost:${port}`);
});