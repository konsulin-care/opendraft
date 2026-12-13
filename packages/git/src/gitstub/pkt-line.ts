/**
 * Git pkt-line framing used by the smart HTTP protocol version 1.
 *
 * Every packet is a four hex digit length followed by its payload. The length
 * includes the four header bytes. Four zeroes mark a flush packet and end a
 * ref advertisement.
 */

/** Four byte pkt-line header length. */
const HEADER_LENGTH = 4;

/** Largest length representable by a four hex digit header. */
const MAX_PACKET_LENGTH = 0xffff;

/** Flush packet emitted as `0000`. */
const FLUSH_TEXT = '0000';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** A data carrying pkt-line packet. */
export interface PktLineData {
  /** Discriminator for data packets. */
  kind: 'data';
  /** Raw payload without the length header. */
  data: Uint8Array;
}

/** A flush pkt-line packet marking the end of a section. */
export interface PktLineFlush {
  /** Discriminator for flush packets. */
  kind: 'flush';
}

/** Either a data packet or a flush packet. */
export type PktLinePacket = PktLineData | PktLineFlush;

/**
 * Convert text or bytes to bytes.
 * @param data - Text or raw bytes.
 * @returns Raw bytes.
 */
function toBytes(data: string | Uint8Array): Uint8Array {
  return typeof data === 'string' ? encoder.encode(data) : data;
}

/**
 * Frame a payload as a pkt-line.
 * @param data - Payload text or bytes.
 * @returns Four hex length header followed by the payload.
 * @throws Error when the payload is too long for a four hex header.
 */
export function encodePktLine(data: string | Uint8Array): Uint8Array {
  const payload = toBytes(data);
  const length = payload.length + HEADER_LENGTH;
  if (length > MAX_PACKET_LENGTH) {
    throw new Error(
      `pkt-line payload too large: ${payload.length} bytes exceeds ${MAX_PACKET_LENGTH - HEADER_LENGTH}`,
    );
  }

  const header = length.toString(16).padStart(HEADER_LENGTH, '0');
  const packet = new Uint8Array(length);
  for (let index = 0; index < HEADER_LENGTH; index += 1) {
    packet[index] = header.charCodeAt(index);
  }
  packet.set(payload, HEADER_LENGTH);
  return packet;
}

/**
 * Encode the flush packet that terminates a section.
 * @returns The four bytes `0000`.
 */
export function encodeFlushPkt(): Uint8Array {
  return encoder.encode(FLUSH_TEXT);
}

/**
 * Concatenate payloads and flush markers into a single pkt-line stream.
 * @param items - Payloads to encode; null emits a flush packet.
 * @returns Concatenated pkt-line bytes.
 */
export function encodePktLines(
  items: ReadonlyArray<string | Uint8Array | null>,
): Uint8Array {
  const packets = items.map((item) =>
    item === null ? encodeFlushPkt() : encodePktLine(item),
  );
  const total = packets.reduce((sum, packet) => sum + packet.length, 0);
  const stream = new Uint8Array(total);
  let offset = 0;
  for (const packet of packets) {
    stream.set(packet, offset);
    offset += packet.length;
  }
  return stream;
}

/**
 * Decode a complete pkt-line stream into packets and flush markers.
 * @param input - Stream text or bytes.
 * @returns Decoded packets in order.
 * @throws Error when a length header is malformed or a payload is truncated.
 */
export function decodePktLines(input: string | Uint8Array): PktLinePacket[] {
  const bytes = toBytes(input);
  const packets: PktLinePacket[] = [];
  let offset = 0;

  while (offset < bytes.length) {
    const headerEnd = offset + HEADER_LENGTH;
    if (headerEnd > bytes.length) {
      throw new Error(
        `Malformed pkt-line: truncated length header at offset ${offset}`,
      );
    }

    const header = decoder.decode(bytes.subarray(offset, headerEnd));
    if (!/^[0-9a-fA-F]{4}$/.test(header)) {
      throw new Error(`Malformed pkt-line length: ${JSON.stringify(header)}`);
    }

    const length = Number.parseInt(header, 16);
    offset = headerEnd;

    if (length === 0) {
      packets.push({ kind: 'flush' });
      continue;
    }
    if (length < HEADER_LENGTH) {
      throw new Error(`Malformed pkt-line length: ${JSON.stringify(header)}`);
    }

    const payloadEnd = offset + length - HEADER_LENGTH;
    if (payloadEnd > bytes.length) {
      throw new Error(
        `Malformed pkt-line: payload of ${length} bytes truncated at offset ${offset}`,
      );
    }

    packets.push({ kind: 'data', data: bytes.slice(offset, payloadEnd) });
    offset = payloadEnd;
  }

  return packets;
}
