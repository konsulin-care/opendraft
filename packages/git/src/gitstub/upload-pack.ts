import git from 'isomorphic-git';
import type { FsClient } from 'isomorphic-git';
import { decodePktLines, encodePktLine, encodePktLines, encodeFlushPkt } from './pkt-line.js';

/** Content type of an upload-pack result. */
const UPLOAD_PACK_RESULT = 'application/x-git-upload-pack-result';

/** Maximum packfile bytes carried by one side-band-64k packet. */
const SIDE_BAND_CHUNK_SIZE = 65_515;

/** Inputs for answering a stateless-rpc upload-pack request. */
export interface UploadPackOptions {
  /** Repository filesystem holding the bare repository. */
  fs: FsClient;
  /** Bare git directory of the repository. */
  gitdir: string;
  /** Pkt-line encoded request body. */
  body: Uint8Array;
}

/** Content type and body of an upload-pack response. */
export interface UploadPackResult {
  /** Value for the `Content-Type` response header. */
  contentType: string;
  /** Pkt-line encoded response body including the packfile. */
  body: Uint8Array;
}

/** Parsed client negotiation request. */
interface ParsedUploadPackRequest {
  /** Commit oids the client wants. */
  wants: string[];
  /** Commit oids the client already has. */
  haves: string[];
  /** Requested history depth, or null for the full history. */
  depth: number | null;
  /** Whether the client asked for a side-band-64k multiplexed packfile. */
  sideBand: boolean;
}

/** A commit queued for reachability traversal. */
interface CommitQueueItem {
  /** Commit oid. */
  oid: string;
  /** Distance from the nearest wanted commit. */
  depth: number;
}

/**
 * Read the object id from a `want` or `have` line.
 * @param line - Trimmed request line without the command prefix.
 * @returns First whitespace separated token.
 */
function firstToken(line: string): string {
  return line.split(/\s+/)[0] ?? '';
}

/**
 * Parse the pkt-line upload-pack negotiation request.
 * @param body - Raw request body.
 * @returns Wants, haves, requested depth and side-band flag.
 */
function parseRequest(body: Uint8Array): ParsedUploadPackRequest {
  const decoder = new TextDecoder();
  const request: ParsedUploadPackRequest = {
    wants: [],
    haves: [],
    depth: null,
    sideBand: false,
  };

  for (const packet of decodePktLines(body)) {
    if (packet.kind === 'flush') {
      continue;
    }
    const line = decoder.decode(packet.data).trim();

    if (line.startsWith('want ')) {
      const rest = line.slice('want '.length);
      const oid = firstToken(rest);
      if (oid) {
        request.wants.push(oid);
      }
      if (request.wants.length === 1 && rest.includes('side-band-64k')) {
        request.sideBand = true;
      }
      continue;
    }

    if (line.startsWith('have ')) {
      const oid = firstToken(line.slice('have '.length));
      if (oid) {
        request.haves.push(oid);
      }
      continue;
    }

    if (line.startsWith('deepen ')) {
      const depth = Number.parseInt(firstToken(line.slice('deepen '.length)), 10);
      if (Number.isFinite(depth) && depth > 0) {
        request.depth = depth;
      }
    }
  }

  return request;
}

/**
 * Recursively collect the oids of a tree and every tree and blob below it.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param treeOid - Root tree oid.
 * @param objects - Accumulated object oid set, mutated in place.
 */
async function collectTreeObjects(
  fs: FsClient,
  gitdir: string,
  treeOid: string,
  objects: Set<string>,
): Promise<void> {
  if (objects.has(treeOid)) {
    return;
  }
  objects.add(treeOid);

  const { tree } = await git.readTree({ fs, gitdir, oid: treeOid });
  for (const entry of tree) {
    if (entry.type === 'tree') {
      await collectTreeObjects(fs, gitdir, entry.oid, objects);
    } else if (entry.type === 'blob') {
      objects.add(entry.oid);
    }
  }
}

/**
 * Walk commits reachable from the wants, bounded by depth and stopped at haves.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param request - Parsed client request.
 * @returns Included commit oids, their root trees and shallow boundary oids.
 */
async function collectObjects(
  fs: FsClient,
  gitdir: string,
  request: ParsedUploadPackRequest,
): Promise<{ objects: Set<string>; shallow: string[] }> {
  const haveSet = new Set(request.haves);
  const visited = new Set<string>();
  const commits: string[] = [];
  const rootTrees: string[] = [];
  const shallow: string[] = [];
  const queue: CommitQueueItem[] = request.wants.map((oid) => ({ oid, depth: 0 }));

  while (queue.length > 0) {
    const item = queue.shift();
    if (!item || visited.has(item.oid) || haveSet.has(item.oid)) {
      continue;
    }
    visited.add(item.oid);

    const { commit } = await git.readCommit({ fs, gitdir, oid: item.oid });
    commits.push(item.oid);
    rootTrees.push(commit.tree);

    const parents = commit.parent ?? [];
    const atDepthLimit =
      request.depth !== null && item.depth + 1 >= request.depth;

    if (atDepthLimit) {
      if (request.depth !== null && parents.some((parent) => !haveSet.has(parent))) {
        shallow.push(item.oid);
      }
      continue;
    }

    for (const parent of parents) {
      if (!visited.has(parent) && !haveSet.has(parent)) {
        queue.push({ oid: parent, depth: item.depth + 1 });
      }
    }
  }

  const objects = new Set<string>(commits);
  for (const treeOid of rootTrees) {
    await collectTreeObjects(fs, gitdir, treeOid, objects);
  }

  return { objects, shallow };
}

/**
 * Concatenate byte arrays into one buffer.
 * @param parts - Buffers in output order.
 * @returns Combined buffer.
 */
function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

/**
 * Wrap packfile bytes in side-band-64k band 1 packets.
 * @param packfile - Packfile bytes.
 * @returns Concatenated pkt-line packets.
 */
function sideBandPackets(packfile: Uint8Array): Uint8Array[] {
  const packets: Uint8Array[] = [];
  for (let offset = 0; offset < packfile.length; offset += SIDE_BAND_CHUNK_SIZE) {
    const chunk = packfile.subarray(
      offset,
      Math.min(offset + SIDE_BAND_CHUNK_SIZE, packfile.length),
    );
    const payload = new Uint8Array(chunk.length + 1);
    payload[0] = 1;
    payload.set(chunk, 1);
    packets.push(encodePktLine(payload));
  }
  return packets;
}

/**
 * Answer a stateless-rpc git-upload-pack request.
 *
 * The response starts with optional shallow boundary lines, then a NAK packet,
 * then the packfile either raw or multiplexed over side-band-64k, and ends with
 * a flush packet.
 * @param options - Repository filesystem, gitdir and request body.
 * @returns Upload-pack result content type and body.
 */
export async function handleUploadPack(
  options: UploadPackOptions,
): Promise<UploadPackResult> {
  const { fs, gitdir, body } = options;
  const request = parseRequest(body);
  const { objects, shallow } = await collectObjects(fs, gitdir, request);

  const { packfile } = await git.packObjects({
    fs,
    gitdir,
    oids: [...objects],
    write: false,
  });
  if (!packfile) {
    throw new Error('isomorphic-git did not produce a packfile');
  }

  const prelude: Array<string | null> = [];
  if (request.depth !== null) {
    prelude.push(...shallow.map((oid) => `shallow ${oid}\n`));
    prelude.push(null);
  }
  prelude.push('NAK\n');

  const parts: Uint8Array[] = [encodePktLines(prelude)];
  if (request.sideBand) {
    parts.push(...sideBandPackets(packfile));
  } else {
    parts.push(packfile);
  }
  parts.push(encodeFlushPkt());

  return {
    contentType: UPLOAD_PACK_RESULT,
    body: concatBytes(parts),
  };
}
