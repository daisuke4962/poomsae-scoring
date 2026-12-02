import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYoutubeId, parseYoutubeStart, videoOf } from './youtube.ts';

const ID = 'dQw4w9WgXcQ';

test('reads the ID from every usual kind of link', () => {
  for (const link of [
    ID,
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s`,
    `https://m.youtube.com/watch?feature=share&v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abcdef`,
    `youtu.be/${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}?rel=0`,
    `https://www.youtube.com/live/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `  https://youtu.be/${ID}  `,
  ]) assert.equal(parseYoutubeId(link), ID, link);
});

test('gives nothing for anything else', () => {
  for (const s of [
    '',
    'hello',
    `${ID}x`,
    `https://example.com/watch?v=${ID}`,
    `https://vimeo.com/123456789`,
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/@somechannel',
    'https://www.youtube.com/playlist?list=PL1234567890',
  ]) assert.equal(parseYoutubeId(s), '', s);
});

test('reads the start time a link carries', () => {
  assert.equal(parseYoutubeStart(`https://youtu.be/${ID}?t=90`), 90);
  assert.equal(parseYoutubeStart(`https://youtu.be/${ID}?si=x&t=95s`), 95);
  assert.equal(parseYoutubeStart(`https://www.youtube.com/watch?v=${ID}&t=1m30s`), 90);
  assert.equal(parseYoutubeStart(`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`), 3723);
  assert.equal(parseYoutubeStart(`https://www.youtube.com/embed/${ID}?start=12`), 12);
  assert.equal(parseYoutubeStart(`https://youtu.be/${ID}`), 0);
  assert.equal(parseYoutubeStart(ID), 0);
  assert.equal(parseYoutubeStart(`https://youtu.be/${ID}?t=abc`), 0);
});

test('a link becomes a video, anything else nothing', () => {
  assert.deepEqual(videoOf(`https://youtu.be/${ID}?t=30`), { id: ID, start: 30 });
  assert.deepEqual(videoOf(ID), { id: ID, start: 0 });
  assert.equal(videoOf(''), null);
  assert.equal(videoOf(undefined), null);
  assert.equal(videoOf('https://example.com/'), null);
});
