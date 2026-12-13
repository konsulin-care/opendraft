import git from 'isomorphic-git';
import type { CallbackFsClient, FsClient } from 'isomorphic-git';
import { encodePktLines } from './pkt-line.js';

/** Git smart HTTP service negotiated through the info/refs endpoint. */
export type GitService = 'git-upload-pack' | 'git-receive-pack';

/** Object id used to advertise an empty repository. */
export const ZERO_OID = '0000000000000000000000000000000000000000';

/** Agent string reported in advertisement capabilities. */
export const GITSTUB_AGENT = 'gitstub/1';

/** Upload-pack capabilities advertised before the client begins negotiation. */
const UPLOAD_PACK_CAPABILITIES = [
  'multi_ack_detailed',
  'side-band-64k',
  'thin-pack',
  'ofs-delta',
  'shallow',
  'no-progress',
];

/** Receive-pack capabilities advertised before the client pushes. */
const RECEIVE_PACK_CAPABILITIES = [
  'report-status',
  'delete-refs',
  'side-band-64k',
];

/** Inputs for building a smart HTTP info/refs advertisement. */
export interface InfoRefsOptions {
  /** Repository filesystem holding the bare repository. */
  fs: FsClient;
  /** Bare git directory of the repository. */
  gitdir: string;
  /** Service requested by the client. */
  service: GitService;
  /** Agent reported in capabilities (default: `gitstub/1`). */
  agent?: string;
}

/** Content type and body of an info/refs response. */
export interface InfoRefsAdvertisement {
  /** Value for the `Content-Type` response header. */
  contentType: string;
  /** Packed pkt-line advertisement body. */
  body: Uint8Array;
}

/** Promise-based file reader used to inspect the HEAD file. */
interface ReadFs {
  readFile: (filepath: string, encoding: 'utf8') => Promise<string>;
}

/**
 * Adapt either flavour of isomorphic-git filesystem to promise reads.
 * @param fs - Repository filesystem, promise or callback based.
 * @returns Promise-based file reader.
 */
function toReadFs(fs: FsClient): ReadFs {
  if ('promises' in fs) {
    return fs.promises as unknown as ReadFs;
  }

  const callbackFs = fs as CallbackFsClient;
  return {
    readFile: (filepath, encoding) =>
      new Promise<string>((resolve, reject) => {
        callbackFs.readFile(
          filepath,
          encoding,
          (error: unknown, contents: string) =>
            error ? reject(error) : resolve(contents),
        );
      }),
  };
}

/**
 * Build the `Content-Type` value for an info/refs response.
 * @param service - Requested smart HTTP service.
 * @returns Advertisement content type.
 */
export function advertisementContentType(service: GitService): string {
  return `application/x-${service}-advertisement`;
}

/**
 * Assemble the capability string for the first advertised ref.
 * @param service - Requested smart HTTP service.
 * @param branch - Branch HEAD points at, used for the upload-pack symref.
 * @param agent - Agent string reported to the client.
 * @returns Space separated capability list.
 */
function capabilitiesFor(
  service: GitService,
  branch: string | undefined,
  agent: string,
): string {
  const capabilities =
    service === 'git-upload-pack'
      ? [...UPLOAD_PACK_CAPABILITIES]
      : [...RECEIVE_PACK_CAPABILITIES];

  if (service === 'git-upload-pack' && branch) {
    capabilities.push(`symref=HEAD:refs/heads/${branch}`);
  }

  capabilities.push(`agent=${agent}`);
  return capabilities.join(' ');
}

/**
 * Read the branch HEAD points at, including an unborn branch.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @returns Short branch name or undefined when HEAD is detached.
 */
async function readHeadBranch(
  fs: FsClient,
  gitdir: string,
): Promise<string | undefined> {
  try {
    const branch = await git.currentBranch({ fs, gitdir, fullname: false });
    if (branch) {
      return branch;
    }
  } catch {
    // Fall through to inspecting HEAD directly for unborn branches.
  }

  try {
    const head = await toReadFs(fs).readFile(`${gitdir}/HEAD`, 'utf8');
    const match = /^ref:\s*refs\/heads\/(\S+)\s*$/.exec(head.trim());
    return match ? match[1] : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Resolve HEAD to a commit oid.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @returns Committed oid or undefined when HEAD is unborn.
 */
async function resolveHeadOid(
  fs: FsClient,
  gitdir: string,
): Promise<string | undefined> {
  try {
    return await git.resolveRef({ fs, gitdir, ref: 'HEAD' });
  } catch {
    return undefined;
  }
}

/** A ref advertised by info/refs. */
interface AdvertisedRef {
  /** Full ref name such as `refs/heads/main`. */
  name: string;
  /** Commit oid the ref points at. */
  oid: string;
}

/**
 * List branch and tag refs, branches first and each group sorted.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @returns Advertised refs in advertisement order.
 */
async function listRefs(
  fs: FsClient,
  gitdir: string,
): Promise<AdvertisedRef[]> {
  const branches = (await git.listBranches({ fs, gitdir })).sort();
  const tags = (await git.listTags({ fs, gitdir })).sort();
  const refs: AdvertisedRef[] = [];

  for (const branch of branches) {
    const name = `refs/heads/${branch}`;
    refs.push({ name, oid: await git.resolveRef({ fs, gitdir, ref: name }) });
  }
  for (const tag of tags) {
    const name = `refs/tags/${tag}`;
    refs.push({ name, oid: await git.resolveRef({ fs, gitdir, ref: name }) });
  }

  return refs;
}

/**
 * Build the smart HTTP version 1 info/refs advertisement for a repository.
 *
 * Upload-pack advertises HEAD first with the symref capability, then every
 * branch and tag. Receive-pack advertises refs without a HEAD line. An empty
 * repository advertises a single zero-oid `capabilities^{}` line.
 * @param options - Repository, service and optional agent.
 * @returns Advertisement content type and pkt-line encoded body.
 */
export async function buildInfoRefsAdvertisement(
  options: InfoRefsOptions,
): Promise<InfoRefsAdvertisement> {
  const { fs, gitdir, service } = options;
  const agent = options.agent ?? GITSTUB_AGENT;
  const branch = await readHeadBranch(fs, gitdir);
  const capabilities = capabilitiesFor(service, branch, agent);
  const refs = await listRefs(fs, gitdir);

  const bodyLines: Array<string | null> = [
    `# service=${service}\n`,
    null,
  ];

  if (refs.length === 0) {
    bodyLines.push(`${ZERO_OID} capabilities^{}\0${capabilities}\n`);
  } else if (service === 'git-upload-pack') {
    const head = (await resolveHeadOid(fs, gitdir)) ?? refs[0].oid;
    bodyLines.push(`${head} HEAD\0${capabilities}\n`);
    bodyLines.push(...refs.map((ref) => `${ref.oid} ${ref.name}\n`));
  } else {
    bodyLines.push(
      `${refs[0].oid} ${refs[0].name}\0${capabilities}\n`,
      ...refs.slice(1).map((ref) => `${ref.oid} ${ref.name}\n`),
    );
  }

  bodyLines.push(null);

  return {
    contentType: advertisementContentType(service),
    body: encodePktLines(bodyLines),
  };
}
