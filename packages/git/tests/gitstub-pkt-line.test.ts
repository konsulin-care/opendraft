import { describe, it, expect } from 'vitest';
import {
  encodePktLine,
  encodeFlushPkt,
  encodePktLines,
  decodePktLines,
} from '../src/gitstub/pkt-line.js';
import type { PktLinePacket } from '../src/gitstub/pkt-line.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Render a decoded packet as text, using null for flush packets.
 * @param packet - Decoded pkt-line packet.
 * @returns Decoded payload text or null for a flush packet.
 */
function packetText(packet: PktLinePacket): string | null {
  return packet.kind === 'flush' ? null : decoder.decode(packet.data);
}

describe('pkt-line encoding', () => {
  it('prefixes data with a four hex digit length including the header', () => {
    expect(decoder.decode(encodePktLine('hello\n'))).toBe('000ahello\n');
    expect(decoder.decode(encodePktLine('# service=git-upload-pack\n'))).toBe(
      '001e# service=git-upload-pack\n',
    );
    expect(encodePktLine('')).toEqual(encoder.encode('0004'));
  });

  it('encodes the flush packet as 0000', () => {
    expect(encodeFlushPkt()).toEqual(encoder.encode('0000'));
  });

  it('joins packets and flush markers into one buffer', () => {
    const body = encodePktLines(['# service=git-upload-pack\n', null, 'a\n']);

    expect(decoder.decode(body)).toBe(
      '001e# service=git-upload-pack\n00000006a\n',
    );
  });
});

describe('pkt-line decoding', () => {
  it('round-trips data packets and flush packets', () => {
    const packets = decodePktLines(
      encodePktLines(['# service=git-upload-pack\n', null, 'sha HEAD\n', null]),
    );

    expect(packets.map(packetText)).toEqual([
      '# service=git-upload-pack\n',
      null,
      'sha HEAD\n',
      null,
    ]);
  });

  it('preserves multi-byte payloads byte for byte', () => {
    const payload = 'héllo ✓\n';
    const [packet] = decodePktLines(encodePktLine(payload));

    expect(packet.kind).toBe('data');
    expect(decoder.decode(packet.kind === 'data' ? packet.data : new Uint8Array())).toBe(
      payload,
    );
  });

  it('returns an empty list for an empty stream', () => {
    expect(decodePktLines(new Uint8Array())).toEqual([]);
  });

  it('rejects a malformed length prefix', () => {
    expect(() => decodePktLines('zzzzhello')).toThrow(/malformed/i);
    expect(() => decodePktLines('00')).toThrow(/malformed/i);
    expect(() => decodePktLines('0003x')).toThrow(/malformed/i);
    expect(() => decodePktLines('0008abc')).toThrow(/malformed/i);
  });
});
