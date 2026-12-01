import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  mapEmbedServerRow,
  validateDotColor,
  validateEmbedServerInput,
  validateEmbedUrlTemplate,
  type EmbedServerRow,
} from './embedServers';

test('validateEmbedUrlTemplate accepts valid HTTPS templates with placeholders', () => {
  const movie = validateEmbedUrlTemplate('https://vidsrc.sh/embed/movie/{id}');
  assert.equal(movie.ok, true);
  if (movie.ok) {
    assert.equal(movie.hostname, 'vidsrc.sh');
    assert.equal(movie.value, 'https://vidsrc.sh/embed/movie/{id}');
  }

  const tv = validateEmbedUrlTemplate('https://embed.example.com/tv/{tmdbId}/{season}/{episode}?auto=1');
  assert.equal(tv.ok, true);
});

test('validateEmbedUrlTemplate rejects insecure schemes, credentials, and local/private hosts', () => {
  assert.equal(validateEmbedUrlTemplate('http://vidsrc.sh/embed/movie/{id}').ok, false);
  assert.equal(validateEmbedUrlTemplate('javascript:alert(1)').ok, false);
  assert.equal(validateEmbedUrlTemplate('https://user:pass@vidsrc.sh/embed/movie/{id}').ok, false);
  assert.equal(validateEmbedUrlTemplate('https://localhost:3000/embed/{id}').ok, false);
  assert.equal(validateEmbedUrlTemplate('https://127.0.0.1/embed/{id}').ok, false);
  assert.equal(validateEmbedUrlTemplate('https://192.168.1.10/embed/{id}').ok, false);
  assert.equal(validateEmbedUrlTemplate('https://172.16.0.5/embed/{id}').ok, false);
});

test('validateDotColor normalizes valid hex and falls back on invalid values', () => {
  assert.equal(validateDotColor('#F5C400'), '#F5C400');
  assert.equal(validateDotColor('#abc'), '#abc');
  assert.equal(validateDotColor('red'), '#38BDF8');
  assert.equal(validateDotColor('javascript:1'), '#38BDF8');
});

test('validateEmbedServerInput validates new servers and partial updates cleanly', () => {
  const invalidEmpty = validateEmbedServerInput({ name: 'Test Mirror', movieUrlTemplate: '', tvUrlTemplate: '' });
  assert.equal(invalidEmpty.ok, false);

  const created = validateEmbedServerInput({
    name: 'Nova Mirror',
    badge: '4K',
    dotColor: '#22C55E',
    movieUrlTemplate: 'https://nova.example.com/movie/{id}',
    tvUrlTemplate: 'https://nova.example.com/tv/{id}/{season}/{episode}',
    enabled: true,
    order: 5,
  });
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.data.name, 'Nova Mirror');
    assert.equal(created.data.badge, '4K');
    assert.equal(created.data.dotColor, '#22C55E');
    assert.equal(created.data.isEnabled, 1);
    assert.equal(created.data.sortOrder, 5);
  }

  const existingRow = {
    id: 'server_2_movietvapi',
    name: 'Mirage · Mirror',
    badge: '1080p',
    dot_color: '#38BDF8',
    movie_url_template: 'https://movietvapi.stream/embed/movie/{id}',
    tv_url_template: 'https://movietvapi.stream/embed/tv/{id}/{season}/{episode}',
    is_enabled: 1,
    sort_order: 1,
  };

  const toggled = validateEmbedServerInput({ enabled: false }, existingRow);
  assert.equal(toggled.ok, true);
  if (toggled.ok) {
    assert.equal(toggled.data.isEnabled, 0);
    assert.equal(toggled.data.name, 'Mirage · Mirror');
  }

  const mapped = mapEmbedServerRow(existingRow);
  assert.equal(mapped.type, 'embed');
  assert.equal(mapped.enabled, true);
  assert.equal(mapped.dotColor, '#38BDF8');
});

test('embed_servers SQLite schema supports insert, update, disable, and delete cleanly', () => {
  const memDb = new DatabaseSync(':memory:');
  const migrationSql = fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0001_initial.sql'), 'utf-8');
  memDb.exec(migrationSql);

  const now = Date.now();
  const valid = validateEmbedServerInput({
    name: 'Custom Mirror 1',
    badge: '4K / 1080p',
    dotColor: '#F5C400',
    movieUrlTemplate: 'https://custom.example.org/movie/{id}',
    tvUrlTemplate: 'https://custom.example.org/tv/{id}/{season}/{episode}',
    enabled: true,
    order: 1,
  });
  assert.equal(valid.ok, true);
  if (!valid.ok) return;

  memDb
    .prepare(
      `INSERT INTO embed_servers
       (id, name, badge, dot_color, movie_url_template, tv_url_template, is_enabled, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      'srv_test_1',
      valid.data.name,
      valid.data.badge,
      valid.data.dotColor,
      valid.data.movieUrlTemplate,
      valid.data.tvUrlTemplate,
      valid.data.isEnabled,
      valid.data.sortOrder,
      now,
      now
    );

  const publicRows = memDb
    .prepare('SELECT * FROM embed_servers WHERE is_enabled = 1 ORDER BY sort_order ASC')
    .all() as unknown as EmbedServerRow[];
  assert.equal(publicRows.length, 1);
  assert.equal(mapEmbedServerRow(publicRows[0]).name, 'Custom Mirror 1');

  const updatedInput = validateEmbedServerInput({ name: 'Custom Mirror Renamed', enabled: false }, publicRows[0]);
  assert.equal(updatedInput.ok, true);
  if (!updatedInput.ok) return;

  memDb
    .prepare(
      `UPDATE embed_servers
       SET name = ?, badge = ?, dot_color = ?, movie_url_template = ?, tv_url_template = ?, is_enabled = ?, sort_order = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      updatedInput.data.name,
      updatedInput.data.badge,
      updatedInput.data.dotColor,
      updatedInput.data.movieUrlTemplate,
      updatedInput.data.tvUrlTemplate,
      updatedInput.data.isEnabled,
      updatedInput.data.sortOrder,
      now + 1000,
      'srv_test_1'
    );

  const enabledAfterDisable = memDb
    .prepare('SELECT * FROM embed_servers WHERE is_enabled = 1')
    .all() as unknown as EmbedServerRow[];
  assert.equal(enabledAfterDisable.length, 0);

  const allAfterUpdate = memDb.prepare('SELECT * FROM embed_servers').all() as unknown as EmbedServerRow[];
  assert.equal(allAfterUpdate.length, 1);
  assert.equal(allAfterUpdate[0].name, 'Custom Mirror Renamed');

  const del = memDb.prepare('DELETE FROM embed_servers WHERE id = ?').run('srv_test_1');
  assert.equal(del.changes, 1);
  const afterDelete = memDb.prepare('SELECT * FROM embed_servers').all();
  assert.equal(afterDelete.length, 0);
});
