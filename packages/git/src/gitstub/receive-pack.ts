import git from 'isomorphic-git';
import type { FsClient } from 'isomorphic-git';
import { encodeFlushPkt, encodePktLine, encodePktLines } from './pkt-line.js';

/** Content type of a receive-pack result. */
const RECEIVE_PACK_RESULT = 'application/x-git-receive-pack-result';

/** Reason reported when the pushed old oid does not match the current ref. */
const FETCH_FIRST = 'fetch first';

/** Reason reported when applying a command fails unexpectedly. */
const INTERNAL_ERROR = 'failed to update ref';

/** Side-band channel number used for progress and status text. */
const BAND_STATUS = 1;

const decoder = new TextDecoder();

/** One ref update requested by the client. */
export interface PushCommand {
  /** Oid the client expects the ref to point at, or the zero oid to create it. */
  oldOid: string;
  /** Oid the ref should point at, or the zero oid to delete it. */
  newOid: string;
  /** Full ref name such as `refs/heads/main`. */
  ref: string;
}

/** Parsed receive-pack request body. */
interface ParsedPushRequest {
  commands: PushCommand[];
  capabilities: string[];
  packfile: Uint8Array;
}

/** Inputs for answering a stateless-rpc receive-pack request. */
export interface ReceivePackOptions {
  fs: FsClient;
  gitdir: string;
  body: Uint8Array;
}

/** Content type and body of a receive-pack response. */
export interface ReceivePackResult {
  contentType: string;
  body: Uint8Array;
}

/** Promise-based filesystem subset used to stage and inspect packs. */
interface WriteFs {
  /** Write file contents. */
  writeFile: (filepath: string, data: Uint8Array) => Promise<void>;
  /** Create a directory, optionally recursively. */
  mkdir: (filepath: string, opts?: { recursive?: boolean }) => Promise<void>;
}

/**
 * Select the promise-based flavour of an isomorphic-git filesystem.
 * @param fs - Repository filesystem, promise or callback based.
 * @returns Promise-based write helpers.
 * @throws Error when the filesystem only exposes callback methods.
 */
function toWriteFs(fs: FsClient): WriteFs {
  if ('promises' in fs) {
    return fs.promises as unknown as WriteFs;
  }
  throw new Error('gitstub receive-pack requires a promise-based filesystem');
}

/**
 * Check whether an oid is the all-zero oid.
 * @param oid - Object id to test.
 * @returns True for the zero oid.
 */
function isZeroOid(oid: string): boolean {
  return /^0+$/.test(oid);
}

/**
 * Split the command section from the packfile bytes.
 * @param body - Raw request body.
 * @returns Parsed commands, capabilities and packfile bytes.
 */
function parseRequest(body: Uint8Array): ParsedPushRequest {
  const request: ParsedPushRequest = {
    commands: [],
    capabilities: [],
    packfile: new Uint8Array(),
  };
  let offset = 0;

  while (offset + 4 <= body.length) {
    const header = decoder.decode(body.subarray(offset, offset + 4));
    if (!/^[0-9a-fA-F]{4}$/.test(header)) {
      break;
    }

    const length = Number.parseInt(header, 16);
    offset += 4;
    if (length === 0) {
      request.packfile = body.slice(offset);
      return request;
    }
    if (length < 4) {
      break;
    }

    const payloadEnd = offset + length - 4;
    if (payloadEnd > body.length) {
      break;
    }
    const payload = body.subarray(offset, payloadEnd);
    offset = payloadEnd;

    const text = decoder.decode(payload);
    const [commandPart, capabilityPart] = text.split('\0', 2);
    if (request.commands.length === 0 && capabilityPart) {
      request.capabilities = capabilityPart.trim().split(/\s+/).filter(Boolean);
    }

    const line = commandPart.replace(/\n$/, '');
    const [oldOid, newOid, ref] = line.split(' ');
    if (oldOid && newOid && ref) {
      request.commands.push({ oldOid, newOid, ref });
    }
  }

  return request;
}

/**
 * Compute the lowercase hex SHA-1 of a buffer.
 * @param data - Bytes to hash.
 * @returns Hex digest used in the packfile name.
 */
async function sha1Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', Uint8Array.from(data));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Store an incoming packfile under `objects/pack` and index its objects.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param packfile - Raw packfile bytes received from the client.
 * @returns Relative packfile path that was written.
 */
async function storePackfile(
  fs: FsClient,
  gitdir: string,
  packfile: Uint8Array,
): Promise<string> {
  const hash = await sha1Hex(packfile);
  const filepath = `objects/pack/pack-${hash}.pack`;
  const writeFs = toWriteFs(fs);

  try {
    await writeFs.mkdir(`${gitdir}/objects/pack`, { recursive: true });
  } catch {
    // The directory already exists; ignore and continue.
  }
  await writeFs.writeFile(`${gitdir}/${filepath}`, packfile);
  await git.indexPack({ fs, dir: gitdir, gitdir, filepath });
  return filepath;
}

/**
 * Resolve the current oid of a ref.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param ref - Full ref name.
 * @returns Current oid, or null when the ref does not exist.
 */
async function resolveRefOid(
  fs: FsClient,
  gitdir: string,
  ref: string,
): Promise<string | null> {
  try {
    return await git.resolveRef({ fs, gitdir, ref });
  } catch {
    return null;
  }
}

/**
 * Apply one push command to the repository refs.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param command - Requested ref update.
 * @returns Null on success, otherwise the `ng` reason.
 */
async function applyCommand(
  fs: FsClient,
  gitdir: string,
  command: PushCommand,
): Promise<string | null> {
  const current = await resolveRefOid(fs, gitdir, command.ref);
  const expectsCreate = isZeroOid(command.oldOid);
  const currentMatches = expectsCreate ? current === null : current === command.oldOid;

  if (!currentMatches) {
    return FETCH_FIRST;
  }

  try {
    if (isZeroOid(command.newOid)) {
      await git.deleteRef({ fs, gitdir, ref: command.ref });
    } else {
      await git.writeRef({
        fs,
        gitdir,
        ref: command.ref,
        value: command.newOid,
        force: true,
      });
    }
  } catch {
    return INTERNAL_ERROR;
  }

  return null;
}

/** Maximum report bytes carried by one side-band-64k packet. */
const SIDE_BAND_CHUNK_SIZE = 65_515;

/**
 * Wrap a pkt-line status report in side-band-64k band 1 packets.
 *
 * The inner report is itself a pkt-line stream; side-band framing carries it
 * on channel 1 so the client can demultiplex it from progress messages.
 * @param report - Pkt-line encoded status report.
 * @returns Pkt-line encoded side-band stream ending with a flush packet.
 */
function sideBandReport(report: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let offset = 0; offset < report.length; offset += SIDE_BAND_CHUNK_SIZE) {
    const chunk = report.subarray(
      offset,
      Math.min(offset + SIDE_BAND_CHUNK_SIZE, report.length),
    );
    const payload = new Uint8Array(chunk.length + 1);
    payload[0] = BAND_STATUS;
    payload.set(chunk, 1);
    parts.push(encodePktLine(payload));
  }
  parts.push(encodeFlushPkt());

  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const body = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    body.set(part, offset);
    offset += part.length;
  }
  return body;
}

/**
 * Answer a stateless-rpc git-receive-pack request.
 *
 * The request carries pkt-line commands followed by an optional packfile. A
 * present pack is written to `objects/pack` and indexed before refs are
 * updated. The response reports `unpack ok` followed by one `ok` or `ng` line
 * per command, optionally multiplexed over side-band-64k band 1.
 * @param options - Repository filesystem, gitdir and request body.
 * @returns Receive-pack result content type and body.
 */
export async function handleReceivePack(
  options: ReceivePackOptions,
): Promise<ReceivePackResult> {
  const { fs, gitdir, body } = options;
  const request = parseRequest(body);
  const sideBand = request.capabilities.includes('side-band-64k');

  const lines: string[] = ['unpack ok\n'];
  if (request.packfile.length > 0) {
    try {
      await storePackfile(fs, gitdir, request.packfile);
    } catch {
      lines[0] = 'unpack error\n';
    }
  }

  const unpackFailed = lines[0] !== 'unpack ok\n';
  for (const command of request.commands) {
    const reason = unpackFailed ? INTERNAL_ERROR : await applyCommand(fs, gitdir, command);
    lines.push(reason === null ? `ok ${command.ref}\n` : `ng ${command.ref} ${reason}\n`);
  }

  const report = encodePktLines([...lines, null]);
  return {
    contentType: RECEIVE_PACK_RESULT,
    body: sideBand ? sideBandReport(report) : report,
  };
}
