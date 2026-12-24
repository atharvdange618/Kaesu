/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const assetlinksPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../site/.well-known/assetlinks.json',
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readFingerprints(): string[] {
  const parsed: unknown = JSON.parse(readFileSync(assetlinksPath, 'utf8'));
  if (!Array.isArray(parsed) || parsed.length !== 1 || !isRecord(parsed[0])) {
    throw new Error('assetlinks.json must contain one statement');
  }
  const statement = parsed[0];
  if (!Array.isArray(statement.relation) || !isRecord(statement.target)) {
    throw new Error('assetlinks.json statement is missing relation or target');
  }
  expect(statement.relation).toEqual(['delegate_permission/common.handle_all_urls']);
  expect(statement.target.namespace).toBe('android_app');
  expect(statement.target.package_name).toBe('com.atharvdange618.kaesu');
  const fingerprints: unknown = statement.target.sha256_cert_fingerprints;
  if (!Array.isArray(fingerprints)) {
    throw new Error('assetlinks.json fingerprints must be strings');
  }
  const values: string[] = [];
  for (const fingerprint of fingerprints) {
    if (typeof fingerprint !== 'string') {
      throw new Error('assetlinks.json fingerprints must be strings');
    }
    values.push(fingerprint);
  }
  return values;
}

describe('Android asset links', () => {
  it('keeps the v1.0.0 GitHub fingerprint and adds the Play and EAS fingerprints', () => {
    expect(readFingerprints()).toEqual([
      '4A:39:7C:5C:F3:3F:E7:DF:92:7F:F1:45:03:4C:C6:A5:78:92:29:7D:F0:90:A3:E5:12:22:93:94:45:FD:E7:99',
      '0C:F8:1A:11:20:97:39:FB:E9:7B:05:A7:41:77:9F:9E:90:8C:B3:BB:81:08:1B:EA:70:DC:B5:1E:41:98:BA:89',
      '5B:10:CD:E1:FA:E0:2F:02:DC:3A:1C:14:F9:F6:9A:06:DF:68:FF:A3:04:A1:DE:21:A6:18:CD:D3:20:EF:BB:54',
    ]);
  });
});
