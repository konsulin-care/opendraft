import { describe, it, expect } from 'vitest';
import git from 'isomorphic-git';
import { MemoryFS } from '../src/memory-fs.js';
import { seedRepo } from '../src/gitstub/seed.js';
import { buildInfoRefsAdvertisement } from '../src/gitstub/info-refs.js';
import { decodePktLines } from '../src/gitstub/pkt-line.js';
import type { PktLinePacket } from '../src/gitstub/pkt-line.js';
import type { RepoSpec } from '../src/gitstub/types.js';

const GITDIR = '/repos/demo-lab/reader-public.git';
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };
const ZERO_OID = '0000000000000000000000000000000000000000';
const decoder = new TextDecoder();

/**
 * Render a decoded packet as text, using null for flush packets.
 * @param packet - Decoded pkt-line packet.
 * @returns Decoded payload text or null for a flush packet.
 */
function packetText(packet: PktLinePacket): string | null {
  return packet.kind === 'flush' ? null : decoder.decode(packet.data);
}

/**
 * Decode an advertisement body into text packets.
 * @param body - Advertisement body.
 * @returns Packet payloads with null for flush markers.
 */
function bodyLines(body: Uint8Array): Array<string | null> {
  return decodePktLines(body).map(packetText);
}

/**
 * Build a repository spec with two branches and one tag.
 * @returns Repository specification.
 */
function buildSpec(): RepoSpec {
  return {
    defaultBranch: 'main',
    commits: [
      {
        id: 'c1',
        branch: 'main',
        message: 'Initial commit',
        author: AUTHOR,
        timestamp: 1_700_000_000,
        files: { 'README.md': '# Demo\n' },
      },
    ],
    tags: { v1: 'c1' },
  };
}

describe('upload-pack advertisement', () => {
  it('serves the service header and every branch and tag with HEAD first', async () => {
    const fs = new MemoryFS();
    const seeded = await seedRepo(fs, GITDIR, buildSpec());
    const head = seeded.branchOids.main;

    const advertisement = await buildInfoRefsAdvertisement({
      fs,
      gitdir: GITDIR,
      service: 'git-upload-pack',
    });

    expect(advertisement.contentType).toBe(
      'application/x-git-upload-pack-advertisement',
    );
    expect(bodyLines(advertisement.body)).toEqual([
      '# service=git-upload-pack\n',
      null,
      `${head} HEAD\0multi_ack_detailed side-band-64k thin-pack ofs-delta shallow no-progress symref=HEAD:refs/heads/main agent=gitstub/1\n`,
      `${head} refs/heads/main\n`,
      `${seeded.commitOids.c1} refs/tags/v1\n`,
      null,
    ]);
  });
});

describe('upload-pack branch ordering', () => {
  it('lists branches in sorted order after HEAD', async () => {
    const fs = new MemoryFS();
    const spec = buildSpec();
    spec.commits.push({
      id: 'f1',
      branch: 'feature',
      message: 'Feature',
      author: AUTHOR,
      timestamp: 1_700_000_100,
      files: { 'feature.txt': 'feature\n' },
    });
    const seeded = await seedRepo(fs, GITDIR, spec);

    const advertisement = await buildInfoRefsAdvertisement({
      fs,
      gitdir: GITDIR,
      service: 'git-upload-pack',
    });
    const lines = bodyLines(advertisement.body);

    expect(lines[3]).toBe(
      `${seeded.branchOids.feature} refs/heads/feature\n`,
    );
    expect(lines[4]).toBe(`${seeded.branchOids.main} refs/heads/main\n`);
  });
});

describe('receive-pack advertisement', () => {
  it('lists refs with report-status and delete-refs without a HEAD line', async () => {
    const fs = new MemoryFS();
    const seeded = await seedRepo(fs, GITDIR, buildSpec());

    const advertisement = await buildInfoRefsAdvertisement({
      fs,
      gitdir: GITDIR,
      service: 'git-receive-pack',
    });

    expect(advertisement.contentType).toBe(
      'application/x-git-receive-pack-advertisement',
    );
    expect(bodyLines(advertisement.body)).toEqual([
      '# service=git-receive-pack\n',
      null,
      `${seeded.branchOids.main} refs/heads/main\0report-status delete-refs side-band-64k agent=gitstub/1\n`,
      `${seeded.commitOids.c1} refs/tags/v1\n`,
      null,
    ]);
  });
});

describe('receive-pack empty repository', () => {
  it('advertises capabilities^{} with the zero oid for an empty repository', async () => {
    const fs = new MemoryFS();
    await git.init({ fs, gitdir: GITDIR, bare: true, defaultBranch: 'main' });

    const advertisement = await buildInfoRefsAdvertisement({
      fs,
      gitdir: GITDIR,
      service: 'git-receive-pack',
    });

    expect(bodyLines(advertisement.body)).toEqual([
      '# service=git-receive-pack\n',
      null,
      `${ZERO_OID} capabilities^{}\0report-status delete-refs side-band-64k agent=gitstub/1\n`,
      null,
    ]);
  });
});

describe('upload-pack empty repository', () => {
  it('still advertises symref for an empty upload-pack repository', async () => {
    const fs = new MemoryFS();
    await git.init({ fs, gitdir: GITDIR, bare: true, defaultBranch: 'main' });

    const advertisement = await buildInfoRefsAdvertisement({
      fs,
      gitdir: GITDIR,
      service: 'git-upload-pack',
    });

    expect(bodyLines(advertisement.body)).toEqual([
      '# service=git-upload-pack\n',
      null,
      `${ZERO_OID} capabilities^{}\0multi_ack_detailed side-band-64k thin-pack ofs-delta shallow no-progress symref=HEAD:refs/heads/main agent=gitstub/1\n`,
      null,
    ]);
  });
});
